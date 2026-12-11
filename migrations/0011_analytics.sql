-- ════════════════════════════════════════════════════════════════════════
-- Migrasi 0011 — statistik pengunjung (Admin → tab Pengunjung)
-- Opsional: Worker membuat tabel ini otomatis (CREATE TABLE IF NOT EXISTS)
-- saat pertama kali ada kunjungan (src/lib/analytics.js).
-- Jalankan manual: wrangler d1 execute terminal-db --remote --file=migrations/0011_analytics.sql
-- ════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL,
  vid TEXT NOT NULL, sid TEXT NOT NULL, uid TEXT, email TEXT, is_admin INTEGER NOT NULL DEFAULT 0,
  path TEXT, landing INTEGER NOT NULL DEFAULT 0, is_new INTEGER NOT NULL DEFAULT 0,
  source TEXT, medium TEXT, campaign TEXT, ref_host TEXT,
  country TEXT, region TEXT, city TEXT, isp TEXT,
  device TEXT, os TEXT, browser TEXT, pwa INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_visits_ts ON visits(ts);
CREATE INDEX IF NOT EXISTS idx_visits_uid ON visits(uid);
CREATE TABLE IF NOT EXISTS presence (
  vid TEXT PRIMARY KEY, last_seen INTEGER NOT NULL, first_seen INTEGER NOT NULL,
  uid TEXT, email TEXT, is_admin INTEGER NOT NULL DEFAULT 0, path TEXT, source TEXT,
  city TEXT, region TEXT, country TEXT, device TEXT, os TEXT, browser TEXT
);
CREATE INDEX IF NOT EXISTS idx_presence_seen ON presence(last_seen);
