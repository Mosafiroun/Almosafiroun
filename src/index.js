import {
  SESSION_COOKIE,
  hashPassword,
  verifyPassword,
  getSessionSecret,
  createSessionToken,
  verifySessionToken,
  parseCookie,
  buildSessionCookie,
  buildClearCookie
} from './auth.js';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}

function bad(error, status = 400) {
  return json({ error }, status);
}

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

async function getAuthUser(request, env) {
  const token = parseCookie(request.headers.get('Cookie'), SESSION_COOKIE);
  if (!token) return null;
  return verifySessionToken(token, getSessionSecret(env));
}

async function writeAudit(env, username, action, details) {
  await env.DB.prepare(
    'INSERT INTO audit_logs (username, action, details) VALUES (?, ?, ?)'
  ).bind(username || 'system', action, details).run();
}

function isHttps(request) {
  return request.url.startsWith('https://');
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function hydrateState(env, user) {
  const [settingsRes, hotelsRes, suppliersRes, visaRes, bookingsRes, tripsRes, tasksRes, receiptsRes, expensesRes, auditRes, usersRes] = await env.DB.batch([
    env.DB.prepare('SELECT key, value FROM settings'),
    env.DB.prepare('SELECT * FROM hotels ORDER BY city, name'),
    env.DB.prepare('SELECT * FROM suppliers ORDER BY name'),
    env.DB.prepare('SELECT * FROM visa_companies ORDER BY name'),
    env.DB.prepare('SELECT * FROM bookings ORDER BY id DESC'),
    env.DB.prepare('SELECT * FROM trips ORDER BY trip_date ASC, trip_time ASC'),
    env.DB.prepare('SELECT * FROM task_states'),
    env.DB.prepare('SELECT * FROM receipts ORDER BY created_at DESC LIMIT 100'),
    env.DB.prepare('SELECT * FROM expenses ORDER BY created_at DESC LIMIT 100'),
    env.DB.prepare('SELECT id, username, action, details, created_at FROM audit_logs ORDER BY id DESC LIMIT 60'),
    env.DB.prepare('SELECT id, username, display_name, role, salary_label, is_active, created_at FROM users ORDER BY id ASC')
  ]);

  const settings = { company: 'المسافرون الأولى لحجز الفنادق والمواصلات', vat_no: '310459827100003', vat_rate: '15', fee_rate: '2.5' };
  for (const row of settingsRes.results || []) settings[row.key] = row.value;

  const taskStates = {};
  for (const row of tasksRes.results || []) taskStates[row.task_key] = row;

  return {
    user: { id: user.uid, username: user.u, displayName: user.name, role: user.role },
    settings: {
      company: settings.company,
      vatNo: settings.vat_no,
      vatRate: parseFloat(settings.vat_rate || '15'),
      feeRate: parseFloat(settings.fee_rate || '2.5')
    },
    hotels: hotelsRes.results || [],
    suppliers: suppliersRes.results || [],
    visaCompanies: visaRes.results || [],
    bookings: bookingsRes.results || [],
    trips: tripsRes.results || [],
    taskStates,
    receipts: receiptsRes.results || [],
    expenses: expensesRes.results || [],
    auditLogs: auditRes.results || [],
    users: usersRes.results || []
  };
}

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // ---- PUBLIC AUTH ROUTES (zero 401 console error on login load!) ----
  if (path === '/api/auth/session' && method === 'GET') {
    const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
    const needsSetup = (countRow?.cnt || 0) === 0;
    const user = await getAuthUser(request, env);
    if (!user) return json({ authenticated: false, needsSetup });
    return json({
      authenticated: true,
      needsSetup: false,
      user: { id: user.uid, username: user.u, displayName: user.name, role: user.role }
    });
  }

  if (path === '/api/auth/setup' && method === 'POST') {
    const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
    if ((countRow?.cnt || 0) > 0) return bad('تم إنشاء حساب المدير مسبقاً.', 403);
    const body = await readBody(request);
    const username = String(body.username || '').trim().toLowerCase();
    const displayName = String(body.displayName || '').trim() || 'مدير النظام';
    const password = String(body.password || '');
    if (!username || username.length < 3) return bad('اسم المستخدم يجب أن يكون 3 أحرف على الأقل.');
    if (password.length < 6) return bad('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');

    const { hash, salt } = await hashPassword(password);
    const res = await env.DB.prepare(
      'INSERT INTO users (username, display_name, role, salary_label, password_hash, password_salt) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(username, displayName, 'ADMIN', '—', hash, salt).run();
    const uid = res.meta?.last_row_id || 1;
    await writeAudit(env, username, 'SETUP', `إنشاء حساب المدير الأول (${displayName}).`);
    const token = await createSessionToken({ id: uid, username, display_name: displayName, role: 'ADMIN' }, getSessionSecret(env));
    return json(
      { ok: true, user: { id: uid, username, displayName, role: 'ADMIN' } },
      201,
      { 'Set-Cookie': buildSessionCookie(token, isHttps(request)) }
    );
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readBody(request);
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!username || !password) return bad('أدخل اسم المستخدم وكلمة المرور.');

    const userRow = await env.DB.prepare(
      'SELECT * FROM users WHERE username = ? AND is_active = 1'
    ).bind(username).first();
    if (!userRow) return bad('بيانات الدخول غير صحيحة.', 401);

    const ok = await verifyPassword(password, userRow.password_hash, userRow.password_salt);
    if (!ok) return bad('بيانات الدخول غير صحيحة.', 401);

    await writeAudit(env, userRow.username, 'LOGIN', `تسجيل دخول (${userRow.display_name}).`);
    const token = await createSessionToken(userRow, getSessionSecret(env));
    return json(
      {
        ok: true,
        user: { id: userRow.id, username: userRow.username, displayName: userRow.display_name, role: userRow.role }
      },
      200,
      { 'Set-Cookie': buildSessionCookie(token, isHttps(request)) }
    );
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const user = await getAuthUser(request, env);
    if (user) await writeAudit(env, user.u, 'LOGOUT', `تسجيل خروج (${user.name}).`);
    return json({ ok: true }, 200, { 'Set-Cookie': buildClearCookie() });
  }

  // ---- REQUIRE AUTH FOR ALL OTHER /api/* ROUTES ----
  const user = await getAuthUser(request, env);
  if (!user) return bad('يجب تسجيل الدخول أولاً.', 401);

  // ---- STATE ----
  if (path === '/api/state' && method === 'GET') {
    return json(await hydrateState(env, user));
  }

  // ---- CSV EXPORT ----
  if (path === '/api/bookings/export.csv' && method === 'GET') {
    const res = await env.DB.prepare('SELECT * FROM bookings ORDER BY id DESC').all();
    const header = ['ID', 'Kind', 'Guest', 'Phone', 'Item', 'CheckIn', 'CheckOut', 'Total', 'Cost', 'Paid', 'Status', 'ConfNo', 'Supplier'];
    const lines = [header.join(',')];
    for (const b of res.results || []) {
      lines.push([b.id, b.kind, b.guest, b.phone, b.item, b.check_in, b.check_out, b.total, b.cost, b.paid, b.status, b.conf_no, b.supplier].map(csvEscape).join(','));
    }
    return new Response('\uFEFF' + lines.join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="al-musafirun-bookings.csv"'
      }
    });
  }

  // ---- BOOKINGS CRUD ----
  if (path === '/api/bookings' && method === 'POST') {
    const b = await readBody(request);
    const kind = b.kind === 'transport' ? 'transport' : 'hotel';
    const guest = String(b.guest || '').trim();
    const item = String(b.item || '').trim();
    const total = Number(b.total || 0);
    if (!guest || !item || total <= 0) return bad('اسم العميل والخدمة والسعر مطلوبة.');

    const cost = Math.max(0, Number(b.cost || 0));
    const paid = Math.max(0, Math.min(total, Number(b.paid || 0)));
    const status = paid >= total ? 'PAID' : String(b.status || 'PRELIM');
    const checkIn = String(b.check_in || new Date().toISOString().slice(0, 10));

    // Check allotment when hotel booking matches a tracked hotel
    if (kind === 'hotel') {
      const hotel = await env.DB.prepare('SELECT * FROM hotels WHERE name = ?').bind(item).first();
      if (hotel) {
        if (hotel.stop_sale) return bad(`تم إيقاف البيع مؤقتاً (Stop Sale) على ${hotel.name}.`, 409);
        if (hotel.sold_rooms >= hotel.total_rooms) return bad(`لا توجد غرف متاحة حالياً في ${hotel.name}.`, 409);
        await env.DB.prepare('UPDATE hotels SET sold_rooms = sold_rooms + 1, updated_at = datetime(\'now\') WHERE id = ?').bind(hotel.id).run();
      }
    }

    const res = await env.DB.prepare(`
      INSERT INTO bookings (kind, guest, phone, item, route, vehicle, check_in, check_out, trip_time, driver, tr_status, total, cost, paid, conf_no, status, supplier, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      kind, guest, String(b.phone || '').trim(), item,
      String(b.route || ''), String(b.vehicle || ''),
      checkIn, String(b.check_out || ''), String(b.trip_time || '15:00'),
      String(b.driver || ''), kind === 'transport' ? (b.driver ? 'ASSIGNED' : 'UNASSIGNED') : '',
      total, cost, paid, String(b.conf_no || '').trim(), status,
      String(b.supplier || ''), String(b.notes || ''), user.u
    ).run();

    const newId = res.meta?.last_row_id;
    if (paid > 0) {
      await env.DB.prepare(
        'INSERT INTO receipts (id, type, party, booking_id, amount, method, note, receipt_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(`RC-${newId}-${Date.now().toString().slice(-4)}`, 'IN', guest, newId, paid, String(b.pay_method || 'MADA'), 'دفعة عند إنشاء الحجز', checkIn, user.u).run();
    }
    await writeAudit(env, user.u, 'BOOKING_CREATE', `إنشاء حجز #${newId} للعميل ${guest} بقيمة ${total} ريال.`);
    return json({ ok: true, id: newId }, 201);
  }

  if (path === '/api/bookings/bulk-status' && method === 'POST') {
    const body = await readBody(request);
    const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isFinite) : [];
    const status = String(body.status || '');
    if (!ids.length || !['PRELIM', 'CONFIRMED', 'CONFIRMED_NR', 'PAID', 'CANCELLED'].includes(status)) {
      return bad('بيانات الإجراء الجماعي غير صالحة.');
    }
    const stmts = ids.map((id) =>
      status === 'PAID'
        ? env.DB.prepare('UPDATE bookings SET status = ?, paid = total, updated_at = datetime(\'now\') WHERE id = ?').bind(status, id)
        : env.DB.prepare('UPDATE bookings SET status = ?, updated_at = datetime(\'now\') WHERE id = ?').bind(status, id)
    );
    await env.DB.batch(stmts);
    await writeAudit(env, user.u, 'BOOKING_BULK', `تحديث جماعي لـ ${ids.length} حجز إلى ${status}.`);
    return json({ ok: true, count: ids.length });
  }

  const bkPayMatch = path.match(/^\/api\/bookings\/(\d+)\/payments$/);
  if (bkPayMatch && method === 'POST') {
    const id = Number(bkPayMatch[1]);
    const body = await readBody(request);
    const amount = Number(body.amount || 0);
    if (amount <= 0) return bad('أدخل مبلغ دفعة صحيح.');
    const bk = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first();
    if (!bk) return bad('الحجز غير موجود.', 404);

    const newPaid = Math.min(bk.total, Number(bk.paid || 0) + amount);
    const newStatus = newPaid >= bk.total ? 'PAID' : bk.status;
    const rcId = `RC-${id}-${Date.now().toString().slice(-4)}`;
    const today = new Date().toISOString().slice(0, 10);

    await env.DB.batch([
      env.DB.prepare('UPDATE bookings SET paid = ?, status = ?, updated_at = datetime(\'now\') WHERE id = ?').bind(newPaid, newStatus, id),
      env.DB.prepare('INSERT INTO receipts (id, type, party, booking_id, amount, method, note, receipt_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(rcId, 'IN', bk.guest, id, amount, String(body.method || 'MADA'), String(body.note || 'تحصيل دفعة'), today, user.u)
    ]);
    await writeAudit(env, user.u, 'PAYMENT', `تحصيل ${amount} ريال للحجز #${id} (سند ${rcId}).`);
    return json({ ok: true, paid: newPaid, status: newStatus, receiptId: rcId });
  }

  const bkMatch = path.match(/^\/api\/bookings\/(\d+)$/);
  if (bkMatch && method === 'PATCH') {
    const id = Number(bkMatch[1]);
    const bk = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first();
    if (!bk) return bad('الحجز غير موجود.', 404);
    const b = await readBody(request);

    // Server-side driver conflict detection for transport bookings
    let warning = null;
    const nextDriver = b.driver !== undefined ? String(b.driver) : bk.driver;
    if (bk.kind === 'transport' && nextDriver && b.driver !== undefined) {
      const clash = await env.DB.prepare(
        'SELECT id, route FROM bookings WHERE kind = \'transport\' AND id != ? AND driver = ? AND check_in = ? AND trip_time = ? AND tr_status != \'DONE\''
      ).bind(id, nextDriver, bk.check_in, bk.trip_time).first();
      if (clash) warning = `تعارض جدول: السائق «${nextDriver}» مرتبط بالفعل بالحجز #${clash.id} (${clash.route}) في نفس التوقيت.`;
      else {
        const clashTrip = await env.DB.prepare(
          'SELECT booking_id, route FROM trips WHERE driver = ? AND trip_date = ? AND trip_time = ? AND tr_status != \'DONE\''
        ).bind(nextDriver, bk.check_in, bk.trip_time).first();
        if (clashTrip) warning = `تعارض جدول: السائق «${nextDriver}» مرتبط برحلة الحجز #${clashTrip.booking_id} (${clashTrip.route}) في نفس التوقيت.`;
      }
    }

    const fields = {
      phone: b.phone !== undefined ? String(b.phone).trim() : bk.phone,
      conf_no: b.conf_no !== undefined ? String(b.conf_no).trim() : bk.conf_no,
      status: b.status !== undefined ? String(b.status) : bk.status,
      checked_in: b.checked_in !== undefined ? (b.checked_in ? 1 : 0) : bk.checked_in,
      driver: nextDriver,
      tr_status: b.tr_status !== undefined ? String(b.tr_status) : (b.driver !== undefined ? (nextDriver ? 'ASSIGNED' : 'UNASSIGNED') : bk.tr_status),
      notes: b.notes !== undefined ? String(b.notes) : bk.notes
    };

    await env.DB.prepare(`
      UPDATE bookings SET phone = ?, conf_no = ?, status = ?, checked_in = ?, driver = ?, tr_status = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).bind(fields.phone, fields.conf_no, fields.status, fields.checked_in, fields.driver, fields.tr_status, fields.notes, id).run();

    await writeAudit(env, user.u, 'BOOKING_UPDATE', `تحديث بيانات الحجز #${id}.`);
    return json({ ok: true, warning });
  }

  if (bkMatch && method === 'DELETE') {
    if (user.role !== 'ADMIN') return bad('صلاحية الحذف للمدير فقط.', 403);
    const id = Number(bkMatch[1]);
    await env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(id).run();
    await writeAudit(env, user.u, 'BOOKING_DELETE', `حذف الحجز #${id}.`);
    return json({ ok: true });
  }

  // ---- TASKS SYNC (cross-device in D1!) ----
  const taskMatch = path.match(/^\/api\/tasks\/([^/]+)$/);
  if (taskMatch && method === 'PATCH') {
    const key = decodeURIComponent(taskMatch[1]);
    const body = await readBody(request);
    const state = body.state === 'SNOOZED' ? 'SNOOZED' : 'DONE';
    const snoozeUntil = state === 'SNOOZED' ? String(body.snoozeUntil || '') : '';
    await env.DB.prepare(
      'INSERT OR REPLACE INTO task_states (task_key, state, snooze_until, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime(\'now\'))'
    ).bind(key, state, snoozeUntil, user.u).run();
    await writeAudit(env, user.u, 'TASK_STATE', `تحديث المهمة ${key} إلى ${state}.`);
    return json({ ok: true });
  }

  // ---- HOTELS ----
  if (path === '/api/hotels' && method === 'POST') {
    const b = await readBody(request);
    const name = String(b.name || '').trim();
    if (!name) return bad('اسم الفندق مطلوب.');
    const id = 'h-' + Date.now();
    const rate = Math.max(0, Number(b.rate || 0));
    const cost = b.cost !== undefined ? Math.max(0, Number(b.cost)) : Math.round(rate * 0.8);
    await env.DB.prepare(
      'INSERT INTO hotels (id, name, city, district, dist_m, rate, cost, total_rooms, sold_rooms, block_id, stop_sale) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)'
    ).bind(
      id, name, String(b.city || 'مكة'), String(b.district || 'المنطقة المركزية'),
      parseInt(b.dist_m || 150, 10), rate, cost, parseInt(b.total_rooms || 10, 10),
      String(b.block_id || `BLK-${Date.now().toString().slice(-4)}`)
    ).run();
    await writeAudit(env, user.u, 'HOTEL_CREATE', `إضافة فندق: ${name}.`);
    return json({ ok: true, id }, 201);
  }

  const hMatch = path.match(/^\/api\/hotels\/([^/]+)$/);
  if (hMatch && method === 'PATCH') {
    const id = hMatch[1];
    const h = await env.DB.prepare('SELECT * FROM hotels WHERE id = ?').bind(id).first();
    if (!h) return bad('الفندق غير موجود.', 404);
    const b = await readBody(request);
    const totalRooms = b.total_rooms !== undefined ? Math.max(h.sold_rooms, parseInt(b.total_rooms, 10)) : h.total_rooms;
    const stopSale = b.stop_sale !== undefined ? (b.stop_sale ? 1 : 0) : h.stop_sale;
    const rate = b.rate !== undefined ? Math.max(0, Number(b.rate)) : h.rate;
    await env.DB.prepare(
      'UPDATE hotels SET total_rooms = ?, stop_sale = ?, rate = ?, updated_at = datetime(\'now\') WHERE id = ?'
    ).bind(totalRooms, stopSale, rate, id).run();
    await writeAudit(env, user.u, 'HOTEL_UPDATE', `تحديث فندق ${h.name} (غرف: ${totalRooms}, إيقاف بيع: ${stopSale ? 'نعم' : 'لا'}).`);
    return json({ ok: true });
  }

  // ---- TRIPS & DISPATCH CONFLICT CHECK ----
  const trMatch = path.match(/^\/api\/trips\/([^/]+)$/);
  if (trMatch && method === 'PATCH') {
    const id = trMatch[1];
    const t = await env.DB.prepare('SELECT * FROM trips WHERE id = ?').bind(id).first();
    if (!t) return bad('الرحلة غير موجودة.', 404);
    const b = await readBody(request);
    const nextDriver = b.driver !== undefined ? String(b.driver) : t.driver;
    const nextStatus = b.tr_status !== undefined ? String(b.tr_status) : (b.driver !== undefined ? (nextDriver ? 'ASSIGNED' : 'UNASSIGNED') : t.tr_status);

    let warning = null;
    if (nextDriver && b.driver !== undefined) {
      const clash = await env.DB.prepare(
        'SELECT booking_id, route FROM trips WHERE id != ? AND driver = ? AND trip_date = ? AND trip_time = ? AND tr_status != \'DONE\''
      ).bind(id, nextDriver, t.trip_date, t.trip_time).first();
      if (clash) warning = `تعارض جدول: السائق «${nextDriver}» مرتبط برحلة أخرى (#${clash.booking_id} - ${clash.route}) في نفس التوقيت.`;
      else {
        const clashBk = await env.DB.prepare(
          'SELECT id, route FROM bookings WHERE kind = \'transport\' AND driver = ? AND check_in = ? AND trip_time = ? AND tr_status != \'DONE\''
        ).bind(nextDriver, t.trip_date, t.trip_time).first();
        if (clashBk) warning = `تعارض جدول: السائق «${nextDriver}» مرتبط بالحجز #${clashBk.id} (${clashBk.route}) في نفس التوقيت.`;
      }
    }

    await env.DB.prepare(
      'UPDATE trips SET driver = ?, tr_status = ?, updated_at = datetime(\'now\') WHERE id = ?'
    ).bind(nextDriver, nextStatus, id).run();
    await writeAudit(env, user.u, 'DISPATCH', `تحديث الرحلة ${id}: سائق=${nextDriver || '—'}، حالة=${nextStatus}.`);
    return json({ ok: true, warning });
  }

  // ---- SUPPLIERS / RECEIPTS / EXPENSES ----
  if (path === '/api/suppliers' && method === 'POST') {
    const b = await readBody(request);
    const name = String(b.name || '').trim();
    if (!name) return bad('اسم المورد مطلوب.');
    const id = 's-' + Date.now();
    await env.DB.prepare('INSERT INTO suppliers (id, name, type, balance_due, phone) VALUES (?, ?, ?, ?, ?)')
      .bind(id, name, String(b.type || 'فنادق'), Number(b.balance_due || 0), String(b.phone || '')).run();
    await writeAudit(env, user.u, 'SUPPLIER_CREATE', `إضافة مورد: ${name}.`);
    return json({ ok: true, id }, 201);
  }

  if (path === '/api/receipts' && method === 'POST') {
    const b = await readBody(request);
    const amount = Number(b.amount || 0);
    const party = String(b.party || '').trim();
    if (!party || amount <= 0) return bad('الطرف والمبلغ مطلوبان.');
    const id = `RC-${Date.now().toString().slice(-6)}`;
    const type = b.type === 'OUT' ? 'OUT' : 'IN';
    await env.DB.prepare(
      'INSERT INTO receipts (id, type, party, booking_id, amount, method, note, receipt_date, created_by) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)'
    ).bind(id, type, party, amount, String(b.method || 'BANK'), String(b.note || ''), new Date().toISOString().slice(0, 10), user.u).run();
    await writeAudit(env, user.u, 'RECEIPT', `إصدار سند ${type === 'IN' ? 'قبض' : 'صرف'} ${id} بقيمة ${amount} ريال (${party}).`);
    return json({ ok: true, id }, 201);
  }

  if (path === '/api/expenses' && method === 'POST') {
    const b = await readBody(request);
    const title = String(b.title || '').trim();
    const amount = Number(b.amount || 0);
    if (!title || amount <= 0) return bad('البيان والمبلغ مطلوبان.');
    const id = `EX-${Date.now().toString().slice(-6)}`;
    await env.DB.prepare(
      'INSERT INTO expenses (id, title, category, amount, expense_date, created_by) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(id, title, String(b.category || 'عام'), amount, new Date().toISOString().slice(0, 10), user.u).run();
    await writeAudit(env, user.u, 'EXPENSE', `تسجيل مصروف: ${title} (${amount} ريال).`);
    return json({ ok: true, id }, 201);
  }

  // ---- USERS (ADMIN ONLY) ----
  if (path === '/api/users' && method === 'POST') {
    if (user.role !== 'ADMIN') return bad('صلاحية إضافة الموظفين للمدير فقط.', 403);
    const b = await readBody(request);
    const username = String(b.username || '').trim().toLowerCase();
    const displayName = String(b.displayName || '').trim();
    const password = String(b.password || '');
    const role = ['ADMIN', 'SALES', 'DISPATCH', 'FINANCE'].includes(b.role) ? b.role : 'SALES';
    if (!username || !displayName || password.length < 6) return bad('تحقق من اسم المستخدم، الاسم، وكلمة المرور (6+ أحرف).');
    const { hash, salt } = await hashPassword(password);
    try {
      await env.DB.prepare(
        'INSERT INTO users (username, display_name, role, salary_label, password_hash, password_salt) VALUES (?, ?, ?, ?, ?, ?)'
      ).bind(username, displayName, role, String(b.salary_label || '—'), hash, salt).run();
    } catch {
      return bad('اسم المستخدم مسجل مسبقاً.', 409);
    }
    await writeAudit(env, user.u, 'USER_CREATE', `إضافة موظف: ${displayName} (${role}).`);
    return json({ ok: true }, 201);
  }

  // ---- SETTINGS (ADMIN ONLY) ----
  if (path === '/api/settings' && method === 'PUT') {
    if (user.role !== 'ADMIN') return bad('صلاحية تعديل الإعدادات للمدير فقط.', 403);
    const b = await readBody(request);
    const updates = [
      ['company', String(b.company || 'المسافرون الأولى لحجز الفنادق والمواصلات').trim()],
      ['vat_no', String(b.vatNo || '').trim()],
      ['vat_rate', String(Number(b.vatRate ?? 15))],
      ['fee_rate', String(Number(b.feeRate ?? 2.5))]
    ];
    await env.DB.batch(updates.map(([k, v]) => env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(k, v)));
    await writeAudit(env, user.u, 'SETTINGS', 'تحديث إعدادات الشركة والضريبة.');
    return json({ ok: true });
  }

  // ---- BACKUP EXPORT ----
  if (path === '/api/backup' && method === 'GET') {
    if (user.role !== 'ADMIN') return bad('صلاحية النسخ الاحتياطي للمدير فقط.', 403);
    const state = await hydrateState(env, user);
    delete state.users; // Never export user hashes
    return new Response(JSON.stringify(state, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="al-musafirun-backup-${new Date().toISOString().slice(0, 10)}.json"`
      }
    });
  }

  return bad('المسار غير موجود.', 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env);
      } catch (err) {
        return json({ error: 'حدث خطأ داخلي في الخادم.', detail: String(err?.message || err) }, 500);
      }
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Al-Musafirun V2 API running. Configure [assets] in wrangler.toml.', { status: 200 });
  }
};
