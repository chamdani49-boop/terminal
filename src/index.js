// ═════════════════════════════════════════════════════════════════════════
// Economstock Terminal — Worker entry
//
// Worker HANYA dijalankan untuk /api/* (lihat wrangler.toml run_worker_first)
// plus route bersih tanpa file (/login, /billing, /admin, /dashboard).
// Semua aset lain (index.html, data.json, dst) dilayani langsung oleh
// Cloudflare Static Assets tanpa melewati kode ini.
//
// Feature flag GATING_ENABLED ("true"/"false"): saat "true", halaman & data
// terproteksi memerlukan langganan aktif. Untuk meng-gate file statis
// (data.json dll), tambahkan path-nya ke run_worker_first di wrangler.toml.
// ═════════════════════════════════════════════════════════════════════════
import { json, redirect, serverError, now, b64urlEncode, hmacSign } from './lib/util.js';
import { getSession, clearSessionCookieHeader } from './lib/session.js';
import { googleStart, googleCallback, emailRequest, emailVerify } from './lib/auth.js';
import { checkout, webhook } from './lib/mayar.js';
import { webhook as lynkWebhook, lynkCheckout, getPaymentProvider } from './lib/lynk.js';
import { handleAdminApi } from './lib/admin.js';
import { getActiveSubscription, getReferralInfo, getUserById, markGuideSeen, getFeatureFlags, getPwaStatus, markPwaPromptShown, markPwaInstalled } from './lib/db.js';
import { getBillingConfig, publicBilling } from './lib/billing.js';
import { rateLimit, reportAbuse, trackDevice } from './lib/abuse.js';
import { TOS_VERSION, hasAcceptedCurrent, saveConsent } from './lib/legal.js';
import { getWhatsapp, saveWhatsapp, normalizeWhatsapp } from './lib/contact.js';
import { handleSmartMoneyApi } from './lib/smartmoney.js';
import { handleAdsPublic, handleBannerPublic } from './lib/ads.js';
import { handleTrack } from './lib/analytics.js';
import { handleChartApi } from './lib/chart.js';

// Path yang butuh langganan aktif saat gating menyala.
// /tracker.json butuh scope IN ('tracker','full'), path lain butuh 'full'.
const PROTECTED_PREFIXES = ['/data.json', '/valuation.json', '/valuation/', '/ohlc.json', '/macro.json', '/insights.json', '/headlines.json', '/dashboard', '/tracker.json', '/ihsg-ohlc.json', '/top-rec-stats.json'];

// Path yang bisa diakses user scope='tracker'. Whitelist minimal supaya
// halaman Tracker fungsional:
//   /dashboard    → HTML SPA (index.html) yg render page Tracker
//   /data.json    → ticker name + IHSG series utk chart Tracker
//   /tracker.json → data utama Tracker (rec list, firm, dll)
//   /ohlc.json    → OHLC harian per ticker. WAJIB untuk popup detail rec
//                   di Tracker (chart candlestick + zona TP/SL) dan chart
//                   di sub-tab Analisis. Tanpa ini, fetchOhlcForModal()
//                   dapat 402 → chart cuma render 1 candle sintesis
//                   "hari ini" dari DATA.live (broken UX). Ini data harga
//                   historis (bukan valuasi/consensus) → aman utk paket
//                   Tracker.
// Path lain di PROTECTED_PREFIXES (valuation/macro/insights/headlines)
// tidak accessible utk tracker-only → upgrade ke full.
const TRACKER_SCOPE_ALLOWED = ['/dashboard', '/data.json', '/tracker.json', '/ohlc.json', '/top-rec-stats.json'];

function assetFor(env, url, pathname, request) {
  const u = new URL(url.toString());
  u.pathname = pathname;
  return env.ASSETS.fetch(new Request(u.toString(), request));
}

// Ambil home.html dari Static Assets TANPA pernah meneruskan redirect ke browser.
// Assets (html_handling default) bisa membalas 307 /home.html → /home; karena /home
// dijalankan Worker lagi, itu jadi loop redirect. Di sini redirect diikuti secara
// internal, dan beberapa bentuk path dicoba (/home, /home.html).
async function serveHomeAsset(env, url, request) {
  const headers = { 'Cache-Control': 'no-cache, must-revalidate' };
  for (const start of ['/home', '/home.html']) {
    let path = start;
    for (let hop = 0; hop < 3; hop++) {
      const res = await assetFor(env, url, path, new Request(url.toString(), { method: 'GET', headers: request.headers }));
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('Location');
        if (!loc) break;
        const next = new URL(loc, url).pathname;
        if (next === path) break;
        path = next;
        continue;
      }
      if (res.status === 200) {
        const out = new Response(res.body, res);
        for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
        return out;
      }
      break;
    }
  }
  return new Response('Halaman Home tidak ditemukan.', { status: 404 });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // ───────────── API ─────────────
      if (path.startsWith('/api/')) {
        return await handleApi(request, env, url, ctx);
      }

      // ──────── Route bersih (tanpa .html) ────────
      if (path === '/login') return assetFor(env, url, '/login.html', request);
      if (path === '/billing') return assetFor(env, url, '/billing.html', request);
      if (path === '/dashboard') return assetFor(env, url, '/index.html', request);
      if (path === '/admin') return assetFor(env, url, '/admin.html', request);

      // Home (tampilan HP & tablet) — terbuka untuk semua user yang login. Dicek di server
      // supaya /home.html tidak bisa dibuka tanpa sesi. Isi menu & data menyesuaikan paket
      // user (lihat home.html); PC dialihkan ke /dashboard oleh skrip di home.html.
      if (path === '/home' || path === '/home.html') {
        const session = await getSession(request, env);
        if (!session) return redirect('/login', 302);
        return await serveHomeAsset(env, url, request);
      }

      // ──────── Gating + anti-abuse (opsional, default OFF) ────────
      if (env.GATING_ENABLED === 'true' && isProtected(path)) {
        const blocked = await guardProtected(request, env, ctx, path);
        if (blocked) return blocked;   // redirect billing / 402 / 429
      }

      // ──────── Cache privat untuk data JSON ter-gate ────────
      // Data ter-gate (data.json, valuation.json, dll) sebelumnya selalu
      // di-fetch ulang tanpa cache → dashboard & valuasi terasa lama saat
      // dibuka / saat pindah antar halaman. Tambah header cache PRIVAT
      // (per-browser, bukan CDN publik karena data berbayar) dengan
      // stale-while-revalidate: browser boleh memakai salinan lokal dulu
      // (muncul instan) sambil revalidasi versi baru di latar belakang.
      if (isProtected(path) && path.endsWith('.json')) {
        const assetRes = await env.ASSETS.fetch(request);
        const r = new Response(assetRes.body, assetRes);
        r.headers.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=600');
        return r;
      }

      // default: serahkan ke static assets
      return env.ASSETS.fetch(request);
    } catch (e) {
      return serverError(e && e.message ? e.message : 'error');
    }
  },
};

function isProtected(path) {
  return PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(p));
}

function adminList(env) {
  return (env.ADMIN_EMAILS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
}

/**
 * Penjaga endpoint ter-proteksi: cek langganan + rate limit anti-scraping.
 * @returns {Promise<Response|null>} Response bila harus diblokir, null bila boleh lanjut.
 *
 * Alur (sesuai flowchart):
 *   1. Cek sesi + langganan aktif → kalau tidak: redirect /billing (halaman) atau 402 (data).
 *   2. Rate limit per-user pada endpoint data .json (lawan scraping). Admin dikecualikan.
 *      Melebihi limit → 429 + catat flag untuk review admin. FAIL-OPEN bila D1 error.
 */
async function guardProtected(request, env, ctx, path) {
  const session = await getSession(request, env);
  const isAdmin = !!(session && adminList(env).includes((session.email || '').toLowerCase()));

  // 1) Langganan aktif?
  let allowed = isAdmin;
  let sub = null;
  if (session && !isAdmin) {
    try {
      sub = await getActiveSubscription(env, session.uid);
      allowed = !!sub;
    } catch { allowed = false; }
    // Smart Money dibuka untuk semua user login → harga harian (/ohlc.json) ikut dibuka
    // untuk grafiknya. Data lain (data.json, valuasi, dst.) tetap butuh langganan.
    if (!allowed && path === '/ohlc.json') {
      try { const ff = await getFeatureFlags(env); allowed = ff.smartmoney_all !== false && ff.smartmoney_menu !== false; } catch { allowed = false; }
    }
  }
  if (!allowed) {
    const accept = request.headers.get('Accept') || '';
    if (accept.includes('text/html')) return redirect('/billing', 302);
    return json({ error: 'Langganan tidak aktif' }, 402);
  }

  // 1b) Scope check — user scope='tracker' HANYA boleh path di whitelist.
  //     Admin skip (super access). Non-whitelist path → 402 dgn hint
  //     upgrade_required supaya client bisa render CTA upgrade.
  if (sub && sub.scope === 'tracker') {
    const allowedForTracker = TRACKER_SCOPE_ALLOWED.some((p) => path === p || path.startsWith(p));
    if (!allowedForTracker) {
      const accept = request.headers.get('Accept') || '';
      if (accept.includes('text/html')) return redirect('/billing?upgrade=1', 302);
      return json({
        error: 'Paket kamu (Tracker) tidak termasuk fitur ini. Upgrade ke paket full.',
        upgrade_required: true,
        current_scope: 'tracker',
      }, 402);
    }
  }

  // 2) Rate limit — hanya user non-admin & hanya endpoint DATA (.json) yang
  //    jadi target scraping. Halaman /dashboard (HTML) tidak dihitung.
  if (session && !isAdmin && path.endsWith('.json')) {
    const limitPerMin = parseInt(env.RATE_LIMIT_PER_MIN || '120', 10) || 120;
    const rl = await rateLimit(env, { identity: session.uid, limit: limitPerMin });
    if (!rl.ok) {
      const ip = request.headers.get('CF-Connecting-IP') || '';
      const country = (request.cf && request.cf.country) || '';
      if (ctx && ctx.waitUntil) {
        ctx.waitUntil(reportAbuse(env, {
          userId: session.uid, email: session.email, ip, country,
          type: 'rate_limit', detail: `${rl.count} req/min > ${limitPerMin} (${path})`,
        }));
      }
      return json(
        { error: 'Terlalu banyak request. Coba lagi sebentar.' },
        429,
        { 'Retry-After': String(rl.retryAfter || 30) }
      );
    }
  }

  // 3) Fingerprint device/IP → deteksi akun dibagi. Cukup di /data.json
  //    (di-fetch tiap buka dashboard) supaya hemat write D1. Hanya FLAG +
  //    notif (tidak blokir). trackDevice sendiri fail-safe & throttled.
  if (session && !isAdmin && path === '/data.json' && ctx && ctx.waitUntil) {
    ctx.waitUntil(trackDevice(env, {
      userId: session.uid,
      email: session.email,
      ip: request.headers.get('CF-Connecting-IP') || '',
      country: (request.cf && request.cf.country) || '',
      ua: request.headers.get('User-Agent') || '',
    }));
  }
  return null;
}

// Akses menu Smart Money (Broker Activity, Insider, Kepemilikan).
//   admin                → selalu boleh, termasuk Screener & StockPro
//   flag smartmoney_all  → ON: semua user login · OFF: hanya pelanggan aktif (Tracker & Full)
//   full                 → Screener & StockPro (hanya admin / langganan scope 'full')
//   limit7               → akun tanpa langganan hanya bisa memilih 7 hari terakhir di Broker Activity
//                          (flag smartmoney_free_7d). Dibatasi di tampilan; Kalender flow tidak dibatasi.
//   menu                 → Smart Money aktif untuk user (flag smartmoney_menu). OFF: semua menu (termasuk Screener &
//                          StockPro) disembunyikan dan /api/smartmoney/* menolak non-admin (403). Admin selalu true.
//   broker               → sub-menu Broker Activity tampil (flag smartmoney_broker). Admin selalu true.
//                          Hanya disembunyikan di tampilan; data broker tetap dipakai Screener/StockPro.
async function smartMoneyAccess(env, session) {
  if (!session) return { allowed: false, full: false, admin: false, limit7: false, broker: false, menu: false };
  if (adminList(env).includes((session.email || '').toLowerCase())) return { allowed: true, full: true, admin: true, limit7: false, broker: true, menu: true };
  let flags = { smartmoney_all: true, smartmoney_free_7d: true, smartmoney_broker: true, smartmoney_menu: true };
  try { flags = await getFeatureFlags(env); } catch { /* default */ }
  let sub = null;
  try { sub = await getActiveSubscription(env, session.uid); } catch { sub = null; }
  return {
    allowed: flags.smartmoney_all !== false || !!sub,
    full: !!(sub && sub.scope !== 'tracker'),
    admin: false,
    limit7: !sub && flags.smartmoney_free_7d !== false,
    broker: flags.smartmoney_broker !== false,
    menu: flags.smartmoney_menu !== false,
  };
}

// Akses menu Chart (flag chart_access, diatur di admin › Pengaturan Fitur):
//   'admin'   → hanya admin (bawaan)
//   'tracker' → admin + pelanggan aktif (paket Tracker & Full)
//   'all'     → semua user yang login
async function chartAccess(env, session) {
  if (!session) return { allowed: false, admin: false, access: 'admin' };
  let flags = { chart_access: 'admin' };
  try { flags = await getFeatureFlags(env); } catch { /* default: admin saja */ }
  const access = flags.chart_access || 'admin';
  if (adminList(env).includes((session.email || '').toLowerCase())) return { allowed: true, admin: true, access };
  if (access === 'all') return { allowed: true, admin: false, access };
  if (access === 'tracker') {
    let sub = null;
    try { sub = await getActiveSubscription(env, session.uid); } catch { sub = null; }
    return { allowed: !!sub, admin: false, access };
  }
  return { allowed: false, admin: false, access };
}

async function hasActiveSub(request, env) {
  const session = await getSession(request, env);
  if (!session) return false;
  // Admin selalu boleh (untuk pengelolaan & pengujian, walau tanpa langganan).
  if (adminList(env).includes((session.email || '').toLowerCase())) return true;
  try {
    const sub = await getActiveSubscription(env, session.uid);
    return !!sub;
  } catch { return false; }
}

async function handleApi(request, env, url, ctx) {
  const path = url.pathname;
  const method = request.method;

  // ── Auth ──
  if (path === '/api/auth/google' && method === 'GET') return googleStart(request, env, url);
  if (path === '/api/auth/google/callback' && method === 'GET') return googleCallback(request, env, url);
  if (path === '/api/auth/email/request' && method === 'POST') return emailRequest(request, env);
  if (path === '/api/auth/email/verify' && method === 'POST') return emailVerify(request, env);
  if (path === '/api/auth/logout') {
    return redirect('/', 302, { 'Set-Cookie': clearSessionCookieHeader() });
  }

  // ── Profil & status langganan ──
  if (path === '/api/me' && method === 'GET') {
    const session = await getSession(request, env);
    if (!session) return json({ authenticated: false });
    const admins = (env.ADMIN_EMAILS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const isAdminUser = admins.includes((session.email || '').toLowerCase());
    // Admin = akses PERMANEN, tidak punya masa aktif → tidak usah cek langganan.
    let sub = null;
    if (!isAdminUser) {
      try {
        const s = await getActiveSubscription(env, session.uid);
        if (s) sub = { plan: s.plan, status: s.status, expires_at: s.expires_at, active: s.expires_at > now(), scope: s.scope || 'full' };
      } catch { /* D1 belum siap */ }
    }
    let tosAccepted = true;
    try { tosAccepted = await hasAcceptedCurrent(env, session.uid); } catch { tosAccepted = true; }
    // Nomor WhatsApp (diminta di pop up Ketentuan). FAIL-OPEN: D1 error → tidak diminta.
    let whatsapp = null, whatsappMissing = false;
    if (env.DB) {
      try { whatsapp = await getWhatsapp(env, session.uid); whatsappMissing = !whatsapp; }
      catch { whatsapp = null; whatsappMissing = false; }
    }
    let guideSeen = false;
    try { const u = await getUserById(env, session.uid); guideSeen = !!(u && u.guide_seen); } catch { guideSeen = false; }
    // Status popup PWA per akun. FAIL-SAFE: bila migration 0010 blm
    // dijalankan, keduanya false → popup diam-diam OFF.
    let pwa = { should_prompt: false, is_installed: false };
    try { pwa = await getPwaStatus(env, session.uid); } catch { /* ignore */ }
    return json({
      authenticated: true,
      email: session.email,
      name: session.name || null,
      is_admin: isAdminUser,
      permanent: isAdminUser,   // admin: permanen, tanpa masa aktif
      subscription: sub,
      tos_version: TOS_VERSION,
      tos_accepted: tosAccepted,
      whatsapp,                  // "62812..." atau null
      whatsapp_missing: whatsappMissing,  // true → pop up Ketentuan minta nomor WA
      guide_seen: guideSeen,    // panduan tur sudah dilihat (per email/akun)
      pwa,                       // { should_prompt, is_installed } — per email/akun
      smartmoney: await smartMoneyAccess(env, session),   // { allowed, full, admin, limit7, broker, menu }
    });
  }

  // ── Tandai panduan tur sudah dilihat (per email/akun) ──
  if (path === '/api/guide-seen' && method === 'POST') {
    const session = await getSession(request, env);
    if (!session) return json({ ok: false }, 401);
    try { await markGuideSeen(env, session.uid); } catch { /* fail-safe */ }
    return json({ ok: true });
  }

  // ── PWA popup: tandai sudah ditampilkan (reset window 7-hari) ──
  // Client memanggil ini SAAT popup benar-benar muncul di layar user.
  // Setelah 7 hari popup boleh muncul lagi (asal belum installed).
  if (path === '/api/pwa-shown' && method === 'POST') {
    const session = await getSession(request, env);
    if (!session) return json({ ok: false }, 401);
    try { await markPwaPromptShown(env, session.uid); } catch { /* fail-safe */ }
    return json({ ok: true });
  }

  // ── PWA popup: tandai user sudah pasang PWA ──
  // Client memanggil ini SAAT mendeteksi display-mode:standalone atau
  // event 'appinstalled' dari browser. Setelah ini popup TIDAK pernah
  // muncul lagi untuk akun ini, lintas-perangkat.
  if (path === '/api/pwa-installed' && method === 'POST') {
    const session = await getSession(request, env);
    if (!session) return json({ ok: false }, 401);
    try { await markPwaInstalled(env, session.uid); } catch { /* fail-safe */ }
    return json({ ok: true });
  }

  // ── Smart Money untuk user (bukan admin) ──
  // Data R2 yang sama dengan /api/admin/smartmoney*. Aturan akses: smartMoneyAccess().
  // /screener ikut dibuka karena radar Broker Activity memakainya; halaman Screener &
  // StockPro dikunci di tampilan untuk non-Full (seperti Dashboard untuk paket Tracker).
  if (path === '/api/smartmoney' || path.startsWith('/api/smartmoney/')) {
    if (method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    const session = await getSession(request, env);
    if (!session) return json({ error: 'Belum login' }, 401);
    const acc = await smartMoneyAccess(env, session);
    if (!acc.allowed) return json({ error: 'Smart Money hanya untuk pelanggan aktif.', upgrade_required: true }, 402);
    // Saklar admin "Tampilkan Menu Smart Money" OFF → seluruh data Smart Money (termasuk Screener,
    // StockPro, notifikasi insider) tidak dikirim ke user. Admin tetap bisa.
    // Menu Smart Money OFF: halaman Smart Money disembunyikan, tetapi StockPro tetap jalan untuk akun Full.
    // StockPro hanya butuh ringkasan (/screener), daftar kode (/index), dan data per saham (?code=);
    // bagian Broker & Insider di StockPro disembunyikan di tampilan (smartmoney-screener.js).
    if (!acc.admin && acc.menu === false) {
      const sub = path.replace(/^\/api\/smartmoney/, '');
      const stockProData = sub === '/screener' || sub === '/index' || (sub === '' && url.searchParams.has('code'));
      if (!(acc.full && stockProData)) return json({ error: 'Smart Money sedang dinonaktifkan.', hidden: true }, 403);
    }
    if (!acc.admin) {
      const limitPerMin = parseInt(env.RATE_LIMIT_PER_MIN || '120', 10) || 120;
      const rl = await rateLimit(env, { identity: session.uid, limit: limitPerMin });
      if (!rl.ok) return json({ error: 'Terlalu banyak request. Coba lagi sebentar.' }, 429, { 'Retry-After': String(rl.retryAfter || 30) });
    }
    return handleSmartMoneyApi(request, env, url);
  }

  // ── Chart (histori harian R2 chart/*.json) ──
  //   /api/chart/access → { allowed, admin, access }  (dipakai chart.js untuk memasang menu)
  //   /api/chart/index  → ringkasan chart/index.json
  //   /api/chart?code=  → histori 1 saham
  if (path === '/api/chart' || path.startsWith('/api/chart/')) {
    if (method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    const session = await getSession(request, env);
    if (!session) return json({ error: 'Belum login' }, 401);
    const acc = await chartAccess(env, session);
    if (path === '/api/chart/access') return json(acc, 200, { 'Cache-Control': 'private, no-store' });
    if (!acc.allowed) return json({ error: 'Menu Chart belum dibuka untuk akun ini.', locked: true }, 403);
    if (!acc.admin) {
      const limitPerMin = parseInt(env.RATE_LIMIT_PER_MIN || '120', 10) || 120;
      const rl = await rateLimit(env, { identity: session.uid, limit: limitPerMin });
      if (!rl.ok) return json({ error: 'Terlalu banyak request. Coba lagi sebentar.' }, 429, { 'Retry-After': String(rl.retryAfter || 30) });
    }
    return handleChartApi(request, env, url);
  }

  // ── Referral: kode ajakan + statistik (N orang · M hari) ──
  if (path === '/api/referral' && method === 'GET') {
    // Fitur ajak teman bisa dimatikan dari panel admin → kirim enabled:false
    // agar UI menyembunyikan kartu untuk semua pengunjung.
    const flags = await getFeatureFlags(env);
    if (!flags.referral) return json({ authenticated: false, enabled: false, code: null, link: null, count: 0, days: 0 });
    const session = await getSession(request, env);
    if (!session) return json({ authenticated: false, enabled: true });
    try {
      const info = await getReferralInfo(env, session.uid);
      const base = (env.APP_URL || '').replace(/\/$/, '');
      const link = info && info.code ? `${base}/login?ref=${encodeURIComponent(info.code)}` : null;
      return json({
        authenticated: true,
        enabled: true,
        code: (info && info.code) || null,
        link,
        count: (info && info.count) || 0,
        days: (info && info.days) || 0,
        per: (info && info.per) || 0,
      });
    } catch {
      // Migration belum jalan / D1 error → kembalikan kosong (UI sembunyikan).
      return json({ authenticated: true, enabled: true, code: null, link: null, count: 0, days: 0 });
    }
  }

  // ── Persetujuan Ketentuan & Privasi ──
  if (path === '/api/accept-terms' && method === 'POST') {
    const session = await getSession(request, env);
    if (!session) return json({ error: 'unauthenticated' }, 401);
    try {
      const ip = request.headers.get('CF-Connecting-IP') || '';
      // Body opsional { whatsapp }. Bila dikirim → wajib valid & disimpan.
      // (Pemanggilan lama dgn body '{}' tetap jalan: hanya simpan consent.)
      let body = {};
      try { body = await request.json(); } catch { body = {}; }
      if (body && body.whatsapp !== undefined) {
        const wa = normalizeWhatsapp(body.whatsapp);
        if (!wa) return json({ error: 'Nomor WhatsApp tidak valid. Contoh: 081234567890' }, 400);
        await saveWhatsapp(env, session.uid, wa);
      }
      const r = await saveConsent(env, session.uid, ip);
      return json({ ok: !!r.ok, version: TOS_VERSION });
    } catch (e) {
      return json({ error: (e && e.message) || 'gagal menyimpan persetujuan' }, 500);
    }
  }

  // ── Token akses feed live (Worker terminal-live, lintas-domain) ──
  // Hanya diberikan ke user dengan langganan aktif (atau admin). Token HMAC
  // singkat (15 mnt) yang diverifikasi Worker terminal-live tanpa perlu D1.
  if (path === '/api/live-token' && method === 'GET') {
    const session = await getSession(request, env);
    if (!session) return json({ error: 'unauthenticated' }, 401);
    const admins = (env.ADMIN_EMAILS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const isAdmin = admins.includes((session.email || '').toLowerCase());
    let allowed = isAdmin;
    if (!allowed) {
      try { allowed = !!(await getActiveSubscription(env, session.uid)); } catch { allowed = false; }
    }
    if (!allowed) return json({ error: 'no_sub' }, 402);
    const secret = env.LIVE_TOKEN_SECRET;
    if (!secret) return json({ error: 'LIVE_TOKEN_SECRET belum di-set di Worker terminal' }, 500);
    const exp = now() + 900; // 15 menit
    const payloadB64 = b64urlEncode(JSON.stringify({ scope: 'live', exp }));
    const sig = await hmacSign(secret, payloadB64);
    return json({ token: `${payloadB64}.${sig}`, exp });
  }

  // ── Checkout & webhook Mayar ──
  // Penyedia pembayaran dipilih admin di panel (sakelar Mayar / Lynk.id; lihat lynk.js).
  // Webhook KEDUANYA tetap aktif supaya transaksi yang sudah berjalan tetap diproses.
  if (path === '/api/checkout' && method === 'GET') {
    return (await getPaymentProvider(env)) === 'lynk' ? lynkCheckout(request, env, url) : checkout(request, env, url);
  }
  if (path === '/api/webhook/mayar' && method === 'POST') return webhook(request, env, ctx);
  if (path === '/api/webhook/lynk' && method === 'POST') return lynkWebhook(request, env);

  // ── Konfigurasi billing (publik, dibaca billing.html) ──
  if (path === '/api/billing-config' && method === 'GET') {
    const cfg = await getBillingConfig(env);
    return json(publicBilling(cfg), 200, { 'Cache-Control': 'public, max-age=30' });
  }

  // ── Iklan pop-up (publik: konfigurasi + gambar; diatur dari panel admin) ──
  if (path === '/api/ads' || path === '/api/ads/img') return handleAdsPublic(request, env, url);
  // ── Statistik pengunjung (beacon dari public/track.js) ──
  if (path === '/api/track') return handleTrack(request, env, ctx);
  // ── Banner Home (publik, semua user; tampil hanya bila ada gambar) ──
  if (path === '/api/banner' || path === '/api/banner/img') return handleBannerPublic(request, env, url);

  // ── Admin ──
  if (path.startsWith('/api/admin/')) return handleAdminApi(request, env, url);

  return json({ error: 'Not found' }, 404);
}
