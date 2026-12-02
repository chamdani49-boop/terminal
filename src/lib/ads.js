// ─────────────────────────────────────────────────────────────────────────
// ads.js — iklan pop-up (1–5 gambar, bisa digeser) yang diatur dari panel admin.
//
// Penyimpanan di D1 tabel `app_settings` (tanpa migrasi baru):
//   key 'popup_ad'        → {"enabled":bool,"interval_min":30,"count":2,"v":<unix>,
//                            "audience":{"free":bool,"tracker":bool,"full":bool},
//                            "links":["https://…"|"",…]}   ← tujuan klik per gambar (opsional)
//   key 'popup_ad_img_N'  → data URL gambar (N = 1..3), sudah dikecilkan di browser admin
//
// Publik (tanpa login, dibaca public/ad-popup.js):
//   GET /api/ads               → konfigurasi + URL gambar; enabled=false bila tipe user
//                                 pengunjung tidak termasuk target (free / tracker / full)
//   GET /api/ads/img?i=N&v=V   → bytes gambar (cache panjang; URL berubah tiap simpan)
// Admin:
//   GET/POST /api/admin/ads
//
// FAIL-SAFE: D1 error / belum ada data → iklan nonaktif (tidak mengganggu situs).
// ─────────────────────────────────────────────────────────────────────────
import { json, badRequest } from './util.js';
import { getSession } from './session.js';
import { getActiveSubscription } from './db.js';

const KEY = 'popup_ad';
const IMG_KEY = (n) => `popup_ad_img_${n}`;
const MAX_IMAGES = 5;
const INTERVALS = [10, 30, 60, 180, 300];            // menit: 10 mnt, 30 mnt, 1 jam, 3 jam, 5 jam
const MAX_DATA_URL_CHARS = 900000;                    // ±650 KB per gambar (batas baris D1 2 MB)
const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

const TIERS = ['free', 'tracker', 'full'];
const ALL_TIERS = { free: true, tracker: true, full: true };

// Link tujuan klik: hanya http(s) absolut atau path situs ("/billing"). Tolak javascript:, data:, //host, dll.
const LINK_RE = /^(?:https?:\/\/[^\s<>"']+|\/(?!\/)[^\s<>"']*)$/i;
const MAX_LINK = 500;
function cleanLink(v) {
  const t = typeof v === 'string' ? v.trim() : '';
  return t && t.length <= MAX_LINK && LINK_RE.test(t) ? t : '';
}

const nowSec = () => Math.floor(Date.now() / 1000);
const ensureTable = (env) => env.DB.prepare(
  'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER)'
).run();

export async function getAdConfig(env) {
  const out = { enabled: false, interval_min: 30, count: 0, v: 0, audience: { ...ALL_TIERS }, links: [] };
  try {
    await ensureTable(env);
    const row = await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind(KEY).first();
    if (row && row.value) {
      const c = JSON.parse(row.value);
      if (INTERVALS.includes(c.interval_min)) out.interval_min = c.interval_min;
      if (Number.isInteger(c.count) && c.count >= 0 && c.count <= MAX_IMAGES) out.count = c.count;
      if (Number.isFinite(c.v)) out.v = c.v;
      // Konfigurasi lama (sebelum ada target) tanpa 'audience' = semua user.
      if (c.audience && typeof c.audience === 'object') {
        out.audience = { free: c.audience.free === true, tracker: c.audience.tracker === true, full: c.audience.full === true };
      }
      out.links = Array.from({ length: out.count }, (_, i) => cleanLink(Array.isArray(c.links) ? c.links[i] : ''));
      out.enabled = c.enabled === true && out.count > 0;
    }
  } catch { /* default: nonaktif */ }
  return out;
}

function view(cfg) {
  const images = [];
  for (let i = 1; i <= cfg.count; i++) images.push(`/api/ads/img?i=${i}&v=${cfg.v}`);
  return { enabled: cfg.enabled, interval_min: cfg.interval_min, v: cfg.v, audience: cfg.audience, links: cfg.links, images };
}

// Tipe pengunjung untuk target iklan:
//   admin / langganan scope 'full' (termasuk trial & Full Akses) → 'full'
//   langganan scope 'tracker'                                  → 'tracker'
//   belum login / tanpa langganan aktif                         → 'free'
// FAIL-SAFE: error baca sesi/langganan → 'free'.
async function visitorTier(request, env) {
  try {
    const session = await getSession(request, env);
    if (!session) return 'free';
    const admins = (env.ADMIN_EMAILS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (admins.includes((session.email || '').toLowerCase())) return 'full';
    const sub = await getActiveSubscription(env, session.uid);
    if (!sub) return 'free';
    return sub.scope === 'tracker' ? 'tracker' : 'full';
  } catch { return 'free'; }
}

// ── Publik ──
export async function handleAdsPublic(request, env, url) {
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const cfg = await getAdConfig(env);

  if (url.pathname === '/api/ads') {
    // Hasil tergantung login → cache hanya di browser (private), bukan di CDN.
    if (cfg.enabled && !cfg.audience[await visitorTier(request, env)]) {
      return json({ ...view(cfg), enabled: false, images: [], links: [] }, 200, { 'Cache-Control': 'private, max-age=60' });
    }
    return json(view(cfg), 200, { 'Cache-Control': 'private, max-age=60' });
  }

  if (url.pathname === '/api/ads/img') {
    const i = parseInt(url.searchParams.get('i') || '', 10);
    if (!cfg.enabled || !(i >= 1 && i <= cfg.count)) return json({ error: 'Not found' }, 404);
    let row = null;
    try { row = await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind(IMG_KEY(i)).first(); } catch { /* 404 */ }
    const m = row && row.value ? DATA_URL_RE.exec(row.value) : null;
    if (!m) return json({ error: 'Not found' }, 404);
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': m[1],
        'Cache-Control': 'public, max-age=31536000, immutable',   // aman: URL memuat versi (v) yang berubah tiap simpan
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  return json({ error: 'Not found' }, 404);
}

// ── Admin ──
export async function handleAdsAdmin(request, env) {
  if (request.method === 'GET') return json({ ok: true, ads: view(await getAdConfig(env)) });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body;
  try { body = await request.json(); } catch { return badRequest('Body tidak valid'); }

  const interval = Number(body.interval_min);
  if (!INTERVALS.includes(interval)) return badRequest('Interval tidak valid');
  const list = Array.isArray(body.images) ? body.images : [];
  if (list.length > MAX_IMAGES) return badRequest(`Maksimal ${MAX_IMAGES} gambar`);
  const enabled = body.enabled === true;
  const a = body.audience && typeof body.audience === 'object' ? body.audience : null;
  if (!a) return badRequest('Target user wajib dipilih');
  const audience = { free: a.free === true, tracker: a.tracker === true, full: a.full === true };
  if (!TIERS.some((t) => audience[t])) return badRequest('Pilih minimal 1 target user');
  if (enabled && list.length === 0) return badRequest('Upload minimal 1 gambar sebelum mengaktifkan iklan');

  try {
    await ensureTable(env);
    // Baca gambar lama dulu: item {slot:N} = pertahankan gambar lama di slot N (mendukung urut ulang & hapus).
    const old = {};
    for (let n = 1; n <= MAX_IMAGES; n++) {
      const r = await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind(IMG_KEY(n)).first();
      if (r && r.value) old[n] = r.value;
    }
    const next = [], links = [];
    for (const it of list) {
      if (it && it.link != null && it.link !== '' && !cleanLink(it.link)) {
        return badRequest('Link tidak valid. Pakai https://… atau path seperti /billing');
      }
      links.push(cleanLink(it && it.link));
      if (it && Number.isInteger(it.slot)) {
        if (!old[it.slot]) return badRequest('Gambar lama tidak ditemukan, upload ulang');
        next.push(old[it.slot]);
      } else if (it && typeof it.data === 'string') {
        if (it.data.length > MAX_DATA_URL_CHARS) return badRequest('Gambar terlalu besar (maks ±650 KB setelah dikecilkan)');
        if (!DATA_URL_RE.test(it.data)) return badRequest('Format gambar harus JPEG, PNG, atau WebP');
        next.push(it.data);
      } else {
        return badRequest('Item gambar tidak valid');
      }
    }
    const ts = nowSec();
    const upsert = 'INSERT INTO app_settings (key, value, updated_at) VALUES (?,?,?) '
      + 'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at';
    for (let n = 1; n <= MAX_IMAGES; n++) {
      if (next[n - 1]) await env.DB.prepare(upsert).bind(IMG_KEY(n), next[n - 1], ts).run();
      else await env.DB.prepare('DELETE FROM app_settings WHERE key = ?').bind(IMG_KEY(n)).run();
    }
    const cfg = { enabled, interval_min: interval, count: next.length, v: ts, audience, links };
    await env.DB.prepare(upsert).bind(KEY, JSON.stringify(cfg), ts).run();
    return json({ ok: true, ads: view(await getAdConfig(env)) });
  } catch (e) {
    return json({ error: (e && e.message) || 'Gagal menyimpan' }, 500);
  }
}
