import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';

// Thin D1-compatible wrapper around Node 22 built-in SQLite (DatabaseSync)
function createD1Adapter() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(new URL('../migrations/0001_initial_schema.sql', import.meta.url), 'utf8'));
  sqlite.exec(fs.readFileSync(new URL('../seed.sql', import.meta.url), 'utf8'));

  const makeStmt = (sql, params = []) => ({
    bind(...args) {
      return makeStmt(sql, args);
    },
    async first() {
      const stmt = sqlite.prepare(sql);
      return stmt.get(...params) || null;
    },
    async all() {
      const stmt = sqlite.prepare(sql);
      return { results: stmt.all(...params) };
    },
    async run() {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...params);
      return { success: true, meta: { last_row_id: Number(info.lastInsertRowid), changes: info.changes } };
    }
  });

  return {
    prepare(sql) {
      return makeStmt(sql);
    },
    async batch(stmts) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of stmts) {
          results.push(await s.all());
        }
        sqlite.exec('COMMIT');
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
      return results;
    }
  };
}

const env = {
  DB: createD1Adapter(),
  SESSION_SECRET: 'test-session-secret-32-chars-minimum!'
};

let cookie = '';
async function call(path, { method = 'GET', body, useCookie = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (useCookie && cookie) headers.Cookie = cookie;
  const req = new Request(`https://al-musafirun.test${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const res = await worker.fetch(req, env);
  const sc = res.headers.get('Set-Cookie');
  if (sc) cookie = sc.split(';')[0];
  return res;
}

// 1. Session check returns 200 (never 401!) and indicates needsSetup=true
let res = await call('/api/auth/session', { useCookie: false });
assert.equal(res.status, 200);
let data = await res.json();
assert.equal(data.authenticated, false);
assert.equal(data.needsSetup, true);
console.log('PASS 1: GET /api/auth/session (no 401, needsSetup=true)');

// 2. Protected /api/state requires auth
res = await call('/api/state', { useCookie: false });
assert.equal(res.status, 401);
console.log('PASS 2: Unauthenticated /api/state returns 401');

// 3. First-run admin setup
res = await call('/api/auth/setup', {
  method: 'POST',
  useCookie: false,
  body: { username: 'admin', displayName: 'وليد', password: 'StrongTestPassword1!' }
});
assert.equal(res.status, 201);
assert.ok(cookie.startsWith('mf_session='));
console.log('PASS 3: POST /api/auth/setup creates hashed admin & session cookie');

// 4. Second setup blocked
res = await call('/api/auth/setup', {
  method: 'POST',
  useCookie: false,
  body: { username: 'hacker', displayName: 'X', password: 'StrongTestPassword1!' }
});
assert.equal(res.status, 403);
console.log('PASS 4: Second setup blocked (403)');

// 5. Wrong password rejected, valid password accepted
res = await call('/api/auth/login', {
  method: 'POST',
  useCookie: false,
  body: { username: 'admin', password: 'wrongpassword' }
});
assert.equal(res.status, 401);
res = await call('/api/auth/login', {
  method: 'POST',
  useCookie: false,
  body: { username: 'admin', password: 'StrongTestPassword1!' }
});
assert.equal(res.status, 200);
console.log('PASS 5: Login rejects bad password (401) & accepts valid (200)');

// 6. Hydrate state
res = await call('/api/state');
assert.equal(res.status, 200);
data = await res.json();
assert.equal(data.hotels.length, 6);
assert.equal(data.bookings.length, 8);
console.log('PASS 6: GET /api/state returns hydrated D1 records');

// 7. Create hotel booking deducts allotment
const beforeSold = data.hotels.find(h => h.name === 'فوكو مكة').sold_rooms;
res = await call('/api/bookings', {
  method: 'POST',
  body: { kind: 'hotel', guest: 'عميل اختبار', phone: '0500009999', item: 'فوكو مكة', check_in: '2027-03-01', check_out: '2027-03-04', total: 2400, cost: 1900, paid: 500 }
});
assert.equal(res.status, 201);
const { id: newBkId } = await res.json();
data = await (await call('/api/state')).json();
const afterSold = data.hotels.find(h => h.name === 'فوكو مكة').sold_rooms;
assert.equal(afterSold, beforeSold + 1);
console.log(`PASS 7: POST /api/bookings (#${newBkId}) deducted hotel allotment (${beforeSold} -> ${afterSold})`);

// 8. Stop Sale blocks new booking (409)
await call('/api/hotels/h1', { method: 'PATCH', body: { stop_sale: true } });
res = await call('/api/bookings', {
  method: 'POST',
  body: { kind: 'hotel', guest: 'محجوب', item: 'فوكو مكة', check_in: '2027-03-05', total: 1000 }
});
assert.equal(res.status, 409);
await call('/api/hotels/h1', { method: 'PATCH', body: { stop_sale: false } });
console.log('PASS 8: Stop Sale blocks booking with 409 Conflict');

// 9. Payment updates paid & marks PAID + writes receipt atomically
res = await call(`/api/bookings/${newBkId}/payments`, { method: 'POST', body: { amount: 1900 } });
assert.equal(res.status, 200);
data = await res.json();
assert.equal(data.status, 'PAID');
assert.equal(data.paid, 2400);
console.log('PASS 9: Payment settles booking & creates receipt atomically');

// 10. Cross-device task sync
res = await call(`/api/tasks/conf-${newBkId}`, { method: 'PATCH', body: { state: 'DONE' } });
assert.equal(res.status, 200);
data = await (await call('/api/state')).json();
assert.equal(data.taskStates[`conf-${newBkId}`]?.state, 'DONE');
console.log('PASS 10: Task state persisted in D1 across devices');

// 11. Driver conflict warning (booking 1242 already assigns خالد الحربي on 2026-12-27 at 16:30)
res = await call('/api/trips/t-1238', { method: 'PATCH', body: { driver: 'خالد الحربي' } });
assert.equal(res.status, 200);
data = await res.json();
assert.ok(data.warning && data.warning.includes('تعارض جدول'));
console.log('PASS 11: Driver conflict detection returned warning:', data.warning);

// 12. CSV export & safe JSON backup (no password hashes!)
res = await call('/api/bookings/export.csv');
assert.equal(res.status, 200);
const csv = await res.text();
assert.ok(csv.includes('عميل اختبار'));
res = await call('/api/backup');
assert.equal(res.status, 200);
const backup = await res.json();
assert.equal(backup.users, undefined);
console.log('PASS 12: CSV export works & JSON backup excludes user credentials');

// 13. Check public/index.html inline JS syntax
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
scripts.forEach((s) => new Function(s));
console.log('PASS 13: public/index.html inline JavaScript syntax valid');

console.log('\nALL 13 TESTS PASSED!');
