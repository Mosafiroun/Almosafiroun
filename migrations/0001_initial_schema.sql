-- Al-Musafirun First V2 — D1 (SQLite) Relational Schema

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'SALES', -- ADMIN | SALES | DISPATCH | FINANCE
  salary_label TEXT DEFAULT '—',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hotels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL, -- مكة | المدينة
  district TEXT DEFAULT 'المنطقة المركزية',
  dist_m INTEGER NOT NULL DEFAULT 150,
  rate REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  total_rooms INTEGER NOT NULL DEFAULT 0,
  sold_rooms INTEGER NOT NULL DEFAULT 0,
  block_id TEXT DEFAULT '',
  stop_sale INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  balance_due REAL NOT NULL DEFAULT 0,
  phone TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS visa_companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  license TEXT NOT NULL,
  active_cases INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('hotel', 'transport')),
  guest TEXT NOT NULL,
  phone TEXT DEFAULT '',
  item TEXT NOT NULL,
  route TEXT DEFAULT '',
  vehicle TEXT DEFAULT '',
  check_in TEXT NOT NULL,
  check_out TEXT DEFAULT '',
  trip_time TEXT DEFAULT '15:00',
  driver TEXT DEFAULT '',
  tr_status TEXT DEFAULT 'UNASSIGNED',
  total REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  paid REAL NOT NULL DEFAULT 0,
  conf_no TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PRELIM', -- PRELIM | CONFIRMED | CONFIRMED_NR | PAID | CANCELLED
  supplier TEXT DEFAULT '',
  checked_in INTEGER NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  created_by TEXT DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_checkin ON bookings(check_in);
CREATE INDEX IF NOT EXISTS idx_bookings_kind ON bookings(kind);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  guest TEXT NOT NULL,
  phone TEXT DEFAULT '',
  route TEXT NOT NULL,
  vehicle TEXT NOT NULL,
  trip_date TEXT NOT NULL,
  trip_time TEXT NOT NULL DEFAULT '15:00',
  driver TEXT DEFAULT '',
  tr_status TEXT NOT NULL DEFAULT 'UNASSIGNED', -- UNASSIGNED | ASSIGNED | EN_ROUTE | DONE
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_trips_date_driver ON trips(trip_date, driver);

CREATE TABLE IF NOT EXISTS task_states (
  task_key TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK(state IN ('DONE', 'SNOOZED')),
  snooze_until TEXT DEFAULT '',
  updated_by TEXT DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('IN', 'OUT')),
  party TEXT NOT NULL,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  amount REAL NOT NULL,
  method TEXT DEFAULT 'MADA',
  note TEXT DEFAULT '',
  receipt_date TEXT NOT NULL,
  created_by TEXT DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT DEFAULT 'عام',
  amount REAL NOT NULL,
  expense_date TEXT NOT NULL,
  created_by TEXT DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
