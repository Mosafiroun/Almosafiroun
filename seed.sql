-- Al-Musafirun First V2 — Initial Sample Data (no plaintext passwords!)
-- Admin user is created securely on first visit via the First-Run Setup screen.

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('company', 'المسافرون الأولى لحجز الفنادق والمواصلات'),
  ('vat_no', '310459827100003'),
  ('vat_rate', '15'),
  ('fee_rate', '2.5');

INSERT OR IGNORE INTO hotels (id, name, city, district, dist_m, rate, cost, total_rooms, sold_rooms, block_id, stop_sale) VALUES
  ('h1', 'فوكو مكة', 'مكة', 'شارع إبراهيم الخليل', 900, 450, 360, 14, 6, 'BLK-MK-101', 0),
  ('h2', 'أنجم مكة', 'مكة', 'جبل الكعبة', 150, 1120, 940, 18, 11, 'BLK-MK-102', 0),
  ('h3', 'روتانا جبل عمر', 'مكة', 'جبل عمر', 120, 1450, 1220, 12, 9, 'BLK-MK-103', 0),
  ('h4', 'كونراد جبل عمر', 'مكة', 'جبل عمر', 140, 1580, 1340, 10, 7, 'BLK-MK-104', 0),
  ('h5', 'موفنبيك هاجر مكة', 'مكة', 'أبراج البيت', 60, 1650, 1400, 15, 10, 'BLK-MK-105', 0),
  ('h6', 'أنوار المدينة موفنبيك', 'المدينة', 'المنطقة المركزية الشمالية', 70, 980, 810, 16, 8, 'BLK-MD-201', 0);

INSERT OR IGNORE INTO suppliers (id, name, type, balance_due, phone) VALUES
  ('s1', 'دار الضيافة للتعاقدات', 'فنادق مكة والمدينة', 14500, '+966500001001'),
  ('s2', 'أسطول قافلة النخبة', 'مواصلات (GMC / HIACE)', 2200, '+966500001002'),
  ('s3', 'مجموعة أبراج مكة', 'عقود ألوتمنت', 8900, '+966500001003');

INSERT OR IGNORE INTO visa_companies (id, name, license, active_cases) VALUES
  ('v1', 'شركة مناسك الأولى للتأشيرات', 'VS-44821', 14),
  ('v2', 'شركة ضيوف الرحمن للعمرة', 'VS-51209', 9);

INSERT OR IGNORE INTO bookings (id, kind, guest, phone, item, route, vehicle, check_in, check_out, trip_time, driver, tr_status, total, cost, paid, conf_no, status, supplier, checked_in, created_by) VALUES
  (1235, 'hotel', 'سعيد البلوشي (تجريبي)', '+966500000107', 'موفنبيك هاجر مكة', '', '', '2027-02-17', '2027-02-24', '', '', '', 15050, 13450, 15050, 'MOV-5510', 'PAID', 'مجموعة أبراج مكة', 0, 'system'),
  (1236, 'hotel', 'زايد أحمد (تجريبي)', '+966500000106', 'روتانا جبل عمر', '', '', '2027-02-10', '2027-02-14', '', '', '', 7265, 6400, 0, 'ROT-3189', 'CONFIRMED_NR', 'مجموعة أبراج مكة', 0, 'system'),
  (1237, 'hotel', 'نجاح العتيبي (تجريبي)', '+966500000105', 'كونراد جبل عمر', '', '', '2026-12-27', '2026-12-30', '', '', '', 5375, 4820, 5375, 'CON-7120', 'CONFIRMED_NR', 'دار الضيافة للتعاقدات', 1, 'system'),
  (1238, 'hotel', 'عمر الزهراني (تجريبي)', '+966500000104', 'روتانا جبل عمر', '', '', '2027-02-27', '2027-03-08', '', '', '', 37500, 34100, 25000, 'ROT-4418', 'CONFIRMED_NR', 'مجموعة أبراج مكة', 0, 'system'),
  (1239, 'hotel', 'ناصر الدوسري (تجريبي)', '+966500000103', 'أنجم مكة', '', '', '2026-12-27', '2027-02-12', '', '', '', 3025, 2650, 0, '', 'PRELIM', 'دار الضيافة للتعاقدات', 0, 'system'),
  (1240, 'hotel', 'عبدالله السالم (تجريبي)', '+966500000102', 'أنجم مكة', '', '', '2027-02-13', '2027-02-16', '', '', '', 12825, 11550, 6000, 'ANJ-9921', 'CONFIRMED_NR', 'مجموعة أبراج مكة', 0, 'system'),
  (1241, 'hotel', 'خالد إبراهيم (تجريبي)', '', 'فوكو مكة', '', '', '2027-01-02', '2027-01-06', '', '', '', 1125, 900, 0, '', 'PRELIM', 'دار الضيافة للتعاقدات', 0, 'system'),
  (1242, 'transport', 'زايد أحمد (تجريبي)', '+966500000106', 'كامري CAMRY — مطار جدة ⇄ مكة', 'مطار جدة ⇄ فندق مكة', 'كامري CAMRY', '2026-12-27', '', '16:30', 'خالد الحربي', 'ASSIGNED', 500, 350, 500, 'TR-1242', 'PAID', 'أسطول قافلة النخبة', 0, 'system');

INSERT OR IGNORE INTO trips (id, booking_id, guest, phone, route, vehicle, trip_date, trip_time, driver, tr_status) VALUES
  ('t-1238', 1238, 'عمر الزهراني (تجريبي)', '+966500000104', 'مطار جدة ⇄ فندق مكة', 'جيمس GMC', '2026-12-27', '16:30', '', 'UNASSIGNED'),
  ('t-1240', 1240, 'عبدالله السالم (تجريبي)', '+966500000102', 'فندق مكة ⇄ فندق المدينة', 'ستاريا STARIA', '2026-12-27', '19:00', 'ياسر الزهراني', 'EN_ROUTE');

INSERT OR IGNORE INTO receipts (id, type, party, booking_id, amount, method, note, receipt_date, created_by) VALUES
  ('RC-501', 'IN', 'سعيد البلوشي (تجريبي)', 1235, 15050, 'MADA', 'سداد كامل الحجز', '2026-12-27', 'system'),
  ('RC-502', 'OUT', 'دار الضيافة للتعاقدات', NULL, 4500, 'BANK', 'دفعة تحت الحساب', '2026-12-27', 'system');

INSERT OR IGNORE INTO expenses (id, title, category, amount, expense_date, created_by) VALUES
  ('EX-101', 'إعلانات وحملات واتساب', 'تسويق', 650, '2026-12-27', 'system');

INSERT OR IGNORE INTO audit_logs (username, action, details) VALUES
  ('system', 'INIT', 'تهيئة بيانات التشغيل التجريبية للنظام بنجاح.');
