// ─────────────────────────────────────────────────────────────────────────
// analytics.js — statistik pengunjung (first-party, tanpa layanan pihak ketiga).
//
// Pencatatan: public/track.js mengirim POST /api/track
//   t='view' → 1 baris di `visits` (halaman dibuka) + perbarui `presence`
//   t='ping' → hanya perbarui `presence` (tiap 60 dtk saat tab terlihat)
// Worker menambahkan lokasi dari Cloudflare (request.cf: kota, provinsi, negara, ISP),
// perangkat dari User-Agent, dan email bila pengunjung login.
// TIDAK menyimpan alamat IP. Data > RETENTION_DAYS hari dihapus otomatis.
//
// Admin: GET /api/admin/analytics?days=N      → ringkasan
//        GET /api/admin/analytics/online      → siapa yang sedang online
//        GET /api/admin/analytics/contact?uid → nomor WhatsApp (dibuka saat tombol diklik)
//        GET /api/admin/analytics/export?days → CSV kunjungan mentah
// ─────────────────────────────────────────────────────────────────────────
import { json, badRequest } from './util.js';
import { getSession } from './session.js';

const ONLINE_SEC = 180;           // dianggap online bila aktif ≤ 3 menit terakhir
const RETENTION_DAYS = 180;
const MAX_BODY = 4096;
const WIB = "'+7 hours'";

let tablesReady = false;
async function ensureTables(env) {
  if (tablesReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL,
      vid TEXT NOT NULL, sid TEXT NOT NULL, uid TEXT, email TEXT, is_admin INTEGER NOT NULL DEFAULT 0,
      path TEXT, landing INTEGER NOT NULL DEFAULT 0, is_new INTEGER NOT NULL DEFAULT 0,
      source TEXT, medium TEXT, campaign TEXT, ref_host TEXT,
      country TEXT, region TEXT, city TEXT, isp TEXT,
      device TEXT, os TEXT, browser TEXT, pwa INTEGER NOT NULL DEFAULT 0)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_visits_ts ON visits(ts)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_visits_uid ON visits(uid)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS presence (
      vid TEXT PRIMARY KEY, last_seen INTEGER NOT NULL, first_seen INTEGER NOT NULL,
      uid TEXT, email TEXT, is_admin INTEGER NOT NULL DEFAULT 0, path TEXT, source TEXT,
      city TEXT, region TEXT, country TEXT, device TEXT, os TEXT, browser TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_presence_seen ON presence(last_seen)'),
  ]);
  tablesReady = true;
}

const clip = (v, n = 120) => (typeof v === 'string' ? v.trim().slice(0, n) : '') || null;
const nowSec = () => Math.floor(Date.now() / 1000);

function isAdminEmail(env, email) {
  const list = (env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return !!email && list.includes(email.toLowerCase());
}

// ── Perangkat dari User-Agent ──
const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|whatsapp\/|telegrambot|curl|wget|python|axios|node-fetch/i;
export function parseUA(ua) {
  ua = ua || '';
  const tablet = /iPad|Tablet|SM-T|Tab(?!le)|Kindle|Silk|PlayBook/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const mobile = !tablet && /Mobi|iPhone|iPod|Android/i.test(ua);
  const device = tablet ? 'Tablet' : mobile ? 'HP' : 'PC';
  const os = /Android/i.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
    : /Windows/i.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/i.test(ua) ? 'macOS'
    : /CrOS/i.test(ua) ? 'ChromeOS'
    : /Linux/i.test(ua) ? 'Linux' : 'Lainnya';
  const browser = /FBAN|FBAV|FB_IAB/i.test(ua) ? 'Facebook (in-app)'
    : /Instagram/i.test(ua) ? 'Instagram (in-app)'
    : /musical_ly|BytedanceWebview|TikTok/i.test(ua) ? 'TikTok (in-app)'
    : /\bLine\//i.test(ua) ? 'LINE (in-app)'
    : /Telegram/i.test(ua) ? 'Telegram (in-app)'
    : /SamsungBrowser/i.test(ua) ? 'Samsung Internet'
    : /Edg\//i.test(ua) ? 'Edge'
    : /OPR\/|Opera/i.test(ua) ? 'Opera'
    : /Firefox|FxiOS/i.test(ua) ? 'Firefox'
    : /CriOS|Chrome/i.test(ua) ? 'Chrome'
    : /Safari/i.test(ua) ? 'Safari' : 'Lainnya';
  return { device, os, browser };
}

// ── Sumber trafik ──
// Urutan: UTM (utm_source) → klik-id iklan (gclid/fbclid/ttclid) → host referrer → aplikasi in-app → Langsung.
const HOST_RULES = [
  [/(^|\.)google\./, 'Google', 'organik'],
  [/(^|\.)(bing|yahoo|duckduckgo|yandex|ecosia|baidu)\./, 'Mesin pencari lain', 'organik'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'Facebook', 'sosial'],
  [/(^|\.)instagram\.com$/, 'Instagram', 'sosial'],
  [/(^|\.)threads\.net$/, 'Threads', 'sosial'],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'X / Twitter', 'sosial'],
  [/(^|\.)tiktok\.com$/, 'TikTok', 'sosial'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube', 'sosial'],
  [/(^|\.)linkedin\.com$|(^|\.)lnkd\.in$/, 'LinkedIn', 'sosial'],
  [/(^|\.)reddit\.com$/, 'Reddit', 'sosial'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'WhatsApp', 'chat'],
  [/(^|\.)(t\.me|telegram\.org|telegram\.me)$/, 'Telegram', 'chat'],
  [/(^|\.)line\.me$/, 'LINE', 'chat'],
  [/(^|\.)discord(app)?\.com$/, 'Discord', 'chat'],
  [/(^|\.)stockbit\.com$/, 'Stockbit', 'komunitas'],
  [/(^|\.)(lynk\.id)$/, 'Lynk.id', 'referral'],
  [/(^|\.)mayar\.(id|link|club)$/, 'Mayar', 'referral'],
];
const UTM_NAMES = {
  google: 'Google', fb: 'Facebook', facebook: 'Facebook', ig: 'Instagram', instagram: 'Instagram',
  wa: 'WhatsApp', whatsapp: 'WhatsApp', tg: 'Telegram', telegram: 'Telegram', tiktok: 'TikTok', tt: 'TikTok',
  stockbit: 'Stockbit', youtube: 'YouTube', yt: 'YouTube', twitter: 'X / Twitter', x: 'X / Twitter',
  threads: 'Threads', line: 'LINE', email: 'Email', newsletter: 'Email', linkedin: 'LinkedIn',
};
function titleCase(s) { return s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); }

export function classifySource({ utm_source, utm_medium, gclid, fbclid, ttclid, ref, ua, selfHost }) {
  const us = (utm_source || '').trim().toLowerCase();
  const um = (utm_medium || '').trim().toLowerCase();
  let host = '';
  try { host = ref ? new URL(ref).hostname.toLowerCase().replace(/^www\./, '') : ''; } catch { host = ''; }
  if (host && selfHost && (host === selfHost || host.endsWith('.' + selfHost))) host = '';   // navigasi internal
  const paid = /cpc|ppc|paid|ads?$|iklan|boost/.test(um);
  if (us) return { source: UTM_NAMES[us] || titleCase(us).slice(0, 40), medium: um || (paid ? 'iklan' : 'kampanye'), host };
  if (gclid) return { source: 'Google', medium: 'iklan', host };
  if (fbclid) return { source: /instagram/.test(host) ? 'Instagram' : 'Facebook', medium: host ? 'sosial' : 'iklan', host };
  if (ttclid) return { source: 'TikTok', medium: 'iklan', host };
  if (host) {
    for (const [re, name, med] of HOST_RULES) if (re.test(host)) return { source: name, medium: med, host };
    return { source: host.slice(0, 60), medium: 'referral', host };
  }
  const { browser } = parseUA(ua);
  if (/in-app/.test(browser)) return { source: browser.replace(' (in-app)', ''), medium: 'sosial', host: '' };
  return { source: 'Langsung / WA / bookmark', medium: 'langsung', host: '' };
}

// ── Publik: POST /api/track ──
export async function handleTrack(request, env, ctx) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!env.DB) return new Response(null, { status: 204 });
  const ua = request.headers.get('User-Agent') || '';
  if (BOT_RE.test(ua)) return new Response(null, { status: 204 });
  let b;
  try {
    const txt = await request.text();
    if (txt.length > MAX_BODY) return badRequest('Terlalu besar');
    b = JSON.parse(txt);
  } catch { return badRequest('Body tidak valid'); }
  const vid = clip(b.vid, 40), sid = clip(b.sid, 40);
  if (!vid || !sid || !/^[a-z0-9]{8,40}$/i.test(vid) || !/^[a-z0-9]{8,40}$/i.test(sid)) return badRequest('ID tidak valid');
  const t = b.t === 'ping' ? 'ping' : 'view';

  const work = (async () => {
    await ensureTables(env);
    let session = null;
    try { session = await getSession(request, env); } catch { session = null; }
    const uid = session ? session.uid : null, email = session ? (session.email || '').toLowerCase() : null;
    const admin = isAdminEmail(env, email) ? 1 : 0;
    const cf = request.cf || {};
    const city = clip(cf.city, 80), region = clip(cf.region, 80), country = clip(cf.country, 4);
    const { device, os, browser } = parseUA(ua);
    const path = clip(b.path, 160) || '/';
    // Sumber ditentukan di klien sekali per sesi (halaman pertama); halaman berikutnya memakai nilai yg sama.
    const src = classifySource({
      utm_source: b.us, utm_medium: b.um, gclid: b.gclid, fbclid: b.fbclid, ttclid: b.ttclid,
      ref: b.ref, ua, selfHost: new URL(request.url).hostname.replace(/^www\./, ''),
    });
    const ts = nowSec();
    const stmts = [];
    if (t === 'view') {
      stmts.push(env.DB.prepare(
        `INSERT INTO visits (ts, vid, sid, uid, email, is_admin, path, landing, is_new, source, medium, campaign, ref_host,
          country, region, city, isp, device, os, browser, pwa) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(ts, vid, sid, uid, email, admin, path, b.landing ? 1 : 0, b.isNew ? 1 : 0,
        src.source, src.medium, clip(b.uc, 80), clip(src.host, 80),
        country, region, city, clip(cf.asOrganization, 80), device, os, browser, b.pwa ? 1 : 0));
    }
    stmts.push(env.DB.prepare(
      `INSERT INTO presence (vid, last_seen, first_seen, uid, email, is_admin, path, source, city, region, country, device, os, browser)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(vid) DO UPDATE SET last_seen=excluded.last_seen, uid=COALESCE(excluded.uid, presence.uid),
         email=COALESCE(excluded.email, presence.email), is_admin=excluded.is_admin, path=excluded.path,
         source=CASE WHEN ? = 1 THEN excluded.source ELSE presence.source END,
         city=excluded.city, region=excluded.region, country=excluded.country,
         device=excluded.device, os=excluded.os, browser=excluded.browser`
    ).bind(vid, ts, ts, uid, email, admin, path, src.source, city, region, country, device, os, browser, b.landing ? 1 : 0));
    await env.DB.batch(stmts);
    // Pembersihan berkala (±1% request): data lama & presence basi.
    if (Math.random() < 0.01) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM visits WHERE ts < ?').bind(ts - RETENTION_DAYS * 86400),
        env.DB.prepare('DELETE FROM presence WHERE last_seen < ?').bind(ts - 30 * 86400),
      ]);
    }
  })().catch((e) => console.warn('[track]', e && e.message));

  if (ctx && ctx.waitUntil) ctx.waitUntil(work); else await work;
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

// ── Admin ──
function rows(r) { return (r && r.results) || []; }

export async function handleAnalyticsAdmin(request, env, url) {
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  if (!env.DB) return json({ ok: false, error: 'D1 belum di-binding' }, 200);
  await ensureTables(env);
  const p = url.pathname.replace(/^\/api\/admin\/analytics/, '');
  const ts = nowSec();
  const withAdmin = url.searchParams.get('admin') === '1';
  const adminCond = withAdmin ? '' : ' AND is_admin = 0';

  if (p === '/online') {
    const since = ts - ONLINE_SEC;
    const r = await env.DB.prepare(
      `SELECT vid, uid, email, path, source, city, region, country, device, os, browser, last_seen, first_seen
       FROM presence WHERE last_seen >= ?${adminCond} ORDER BY (email IS NULL), last_seen DESC LIMIT 500`
    ).bind(since).all();
    const list = rows(r);
    return json({ ok: true, now: ts, window_sec: ONLINE_SEC, count: list.length,
      logged_in: list.filter((x) => x.uid).length, list });
  }

  if (p === '/contact') {
    const uid = String(url.searchParams.get('uid') || '').trim();
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(uid)) return badRequest('uid tidak valid');
    let wa = null;
    try {
      const r = await env.DB.prepare('SELECT whatsapp FROM user_contacts WHERE user_id = ?').bind(uid).first();
      wa = r ? r.whatsapp : null;
    } catch { wa = null; }
    return json({ ok: true, whatsapp: wa }, 200, { 'Cache-Control': 'no-store' });
  }

  const days = Math.max(1, Math.min(RETENTION_DAYS, parseInt(url.searchParams.get('days') || '7', 10) || 7));
  // Rentang: hari ini (WIB) mundur `days` hari kalender.
  const wibMidnight = Math.floor((ts + 7 * 3600) / 86400) * 86400 - 7 * 3600;
  const from = wibMidnight - (days - 1) * 86400;
  const W = `ts >= ?${adminCond}`;

  if (p === '/export') {
    const r = await env.DB.prepare(
      `SELECT datetime(ts,'unixepoch',${WIB}) AS waktu_wib, email, path, source, medium, campaign, ref_host,
        city, region, country, isp, device, os, browser, landing, is_new, pwa, vid, sid
       FROM visits WHERE ${W} ORDER BY ts DESC LIMIT 100000`
    ).bind(from).all();
    const list = rows(r);
    const cols = ['waktu_wib', 'email', 'path', 'source', 'medium', 'campaign', 'ref_host', 'city', 'region', 'country', 'isp', 'device', 'os', 'browser', 'landing', 'is_new', 'pwa', 'vid', 'sid'];
    const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? '"' + s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : s; };
    const csv = '\uFEFF' + cols.join(',') + '\n' + list.map((x) => cols.map((c) => esc(x[c])).join(',')).join('\n');
    return new Response(csv, { status: 200, headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="pengunjung-${days}hari.csv"`,
      'Cache-Control': 'no-store',
    } });
  }

  if (p !== '' && p !== '/') return json({ error: 'Not found' }, 404);

  const q = (sql) => env.DB.prepare(sql).bind(from);
  const res = await env.DB.batch([
    q(`SELECT COUNT(*) pv, COUNT(DISTINCT vid) visitors, COUNT(DISTINCT sid) sessions, COUNT(DISTINCT uid) users,
        COUNT(DISTINCT CASE WHEN is_new = 1 THEN vid END) new_visitors FROM visits WHERE ${W}`),
    q(`SELECT source, MAX(medium) medium, COUNT(DISTINCT vid) v, COUNT(DISTINCT sid) s, COUNT(*) pv, COUNT(DISTINCT uid) u
        FROM visits WHERE ${W} GROUP BY source ORDER BY v DESC LIMIT 40`),
    q(`SELECT city, region, country, COUNT(DISTINCT vid) v, COUNT(DISTINCT uid) u FROM visits WHERE ${W}
        GROUP BY city, region, country ORDER BY v DESC LIMIT 60`),
    q(`SELECT region, country, COUNT(DISTINCT vid) v FROM visits WHERE ${W} GROUP BY region, country ORDER BY v DESC LIMIT 40`),
    q(`SELECT country, COUNT(DISTINCT vid) v FROM visits WHERE ${W} GROUP BY country ORDER BY v DESC LIMIT 30`),
    q(`SELECT path, COUNT(*) pv, COUNT(DISTINCT vid) v FROM visits WHERE ${W} GROUP BY path ORDER BY pv DESC LIMIT 30`),
    q(`SELECT path, COUNT(*) n FROM visits WHERE ${W} AND landing = 1 GROUP BY path ORDER BY n DESC LIMIT 15`),
    q(`SELECT device, COUNT(DISTINCT vid) v FROM visits WHERE ${W} GROUP BY device ORDER BY v DESC`),
    q(`SELECT os, COUNT(DISTINCT vid) v FROM visits WHERE ${W} GROUP BY os ORDER BY v DESC`),
    q(`SELECT browser, COUNT(DISTINCT vid) v FROM visits WHERE ${W} GROUP BY browser ORDER BY v DESC LIMIT 15`),
    q(`SELECT isp, COUNT(DISTINCT vid) v FROM visits WHERE ${W} AND isp IS NOT NULL GROUP BY isp ORDER BY v DESC LIMIT 15`),
    q(`SELECT campaign, MAX(source) source, COUNT(DISTINCT vid) v, COUNT(DISTINCT sid) s, COUNT(DISTINCT uid) u
        FROM visits WHERE ${W} AND campaign IS NOT NULL GROUP BY campaign ORDER BY v DESC LIMIT 30`),
    q(`SELECT ref_host, COUNT(DISTINCT vid) v FROM visits WHERE ${W} AND ref_host IS NOT NULL GROUP BY ref_host ORDER BY v DESC LIMIT 30`),
    q(`SELECT date(ts,'unixepoch',${WIB}) d, COUNT(DISTINCT vid) v, COUNT(DISTINCT sid) s, COUNT(*) pv, COUNT(DISTINCT uid) u
        FROM visits WHERE ${W} GROUP BY d ORDER BY d`),
    q(`SELECT CAST(strftime('%H',ts,'unixepoch',${WIB}) AS INTEGER) h, COUNT(DISTINCT vid) v, COUNT(*) pv
        FROM visits WHERE ${W} GROUP BY h ORDER BY h`),
    q(`SELECT CAST(strftime('%w',ts,'unixepoch',${WIB}) AS INTEGER) w, COUNT(DISTINCT vid) v FROM visits WHERE ${W} GROUP BY w ORDER BY w`),
    q(`SELECT uid, MAX(email) email, COUNT(*) pv, COUNT(DISTINCT sid) s, COUNT(DISTINCT date(ts,'unixepoch',${WIB})) days,
        MAX(ts) last, MAX(city) city, MAX(source) source FROM visits WHERE ${W} AND uid IS NOT NULL
        GROUP BY uid ORDER BY pv DESC LIMIT 200`),
    q(`SELECT COUNT(*) n, SUM(CASE WHEN c = 1 THEN 1 ELSE 0 END) one FROM (SELECT sid, COUNT(*) c FROM visits WHERE ${W} GROUP BY sid)`),
    q(`SELECT COUNT(DISTINCT vid) v FROM visits WHERE ${W} AND pwa = 1`),
    env.DB.prepare(`SELECT COUNT(*) n FROM presence WHERE last_seen >= ?${adminCond}`).bind(ts - ONLINE_SEC),
  ]);
  const [kpi, sources, cities, regions, countries, pages, landings, devices, oses, browsers, isps,
    campaigns, refs, daily, hourly, weekday, users, bounce, pwa, online] = res.map(rows);
  const k = kpi[0] || {};
  const b = bounce[0] || {};
  return json({
    ok: true, days, from, to: ts, include_admin: withAdmin,
    kpi: {
      online: (online[0] || {}).n || 0,
      pageviews: k.pv || 0, visitors: k.visitors || 0, sessions: k.sessions || 0, users: k.users || 0,
      new_visitors: k.new_visitors || 0,
      pages_per_session: k.sessions ? +(k.pv / k.sessions).toFixed(2) : 0,
      bounce_pct: b.n ? +((b.one || 0) * 100 / b.n).toFixed(1) : 0,
      pwa_visitors: (pwa[0] || {}).v || 0,
    },
    sources, cities, regions, countries, pages, landings, devices, oses, browsers, isps, campaigns, refs,
    daily, hourly, weekday, users,
  }, 200, { 'Cache-Control': 'no-store' });
}
