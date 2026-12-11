/* ───────────────────────────────────────────────────────────────────────
 * Economstock Terminal — pencatat kunjungan (first-party, ringan).
 * Dibaca di Admin → tab Pengunjung. Tidak memakai cookie pihak ketiga & tidak
 * mengirim IP (lokasi kota diisi server dari jaringan Cloudflare).
 *
 *  - vid  : ID perangkat acak (localStorage) → hitung pengunjung unik & baru/kembali.
 *  - sid  : ID sesi (sessionStorage, habis 30 mnt tanpa aktivitas) → sesi & halaman pertama.
 *  - Sumber trafik ditentukan SEKALI per sesi dari halaman pertama:
 *      utm_source/utm_medium/utm_campaign, gclid/fbclid/ttclid, lalu document.referrer.
 *  - Kirim 'view' saat halaman dibuka & 'ping' tiap 30 dtk saat tab terlihat (status online).
 *  - Dashboard: menu & sub-menu aktif dibaca dari halaman (mis. "Tracker › Live"); tiap pindah
 *    (bertahan ≥ 1 dtk) dikirim 'menu'. Home/Login/Billing tercatat sbg menu dgn nama halamannya.
 * Gagal kirim → diam saja (tidak mengganggu halaman).
 * ─────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';
  if (window.__esTrack) return;
  window.__esTrack = 1;
  if (/^\/admin(\/|$|\.html)/.test(location.pathname)) return;
  if (navigator.webdriver) return;

  var PING_MS = 30000, SESSION_IDLE_MS = 30 * 60000;
  function rid() {
    var a = new Uint8Array(12);
    try { crypto.getRandomValues(a); } catch (_) { for (var i = 0; i < a.length; i++) a[i] = Math.random() * 256 | 0; }
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (_) {} }

  var isNew = false;
  var vid = lsGet('es_vid');
  if (!vid) { vid = rid(); lsSet('es_vid', vid); isNew = true; }

  // Sesi baru bila belum ada atau idle > 30 menit.
  var now = Date.now();
  var sid = ssGet('es_sid'), last = +(lsGet('es_last') || 0);
  var landing = false;
  if (!sid || now - last > SESSION_IDLE_MS) { sid = rid(); ssSet('es_sid', sid); landing = true; }
  lsSet('es_last', String(now));

  var q = new URLSearchParams(location.search);
  var src;
  if (landing) {
    src = {
      us: q.get('utm_source') || '', um: q.get('utm_medium') || '', uc: q.get('utm_campaign') || '',
      gclid: q.get('gclid') ? 1 : 0, fbclid: q.get('fbclid') ? 1 : 0, ttclid: q.get('ttclid') ? 1 : 0,
      ref: document.referrer || ''
    };
    ssSet('es_src', JSON.stringify(src));
  } else {
    try { src = JSON.parse(ssGet('es_src') || '{}'); } catch (_) { src = {}; }
  }

  var pwa = false;
  try { pwa = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (_) {}

  // ── Menu aktif ──
  var PAGE_NAMES = { '/home': 'Home', '/home.html': 'Home', '/login': 'Login', '/login.html': 'Login', '/billing': 'Paket / Billing', '/billing.html': 'Paket / Billing' };
  var MENU_NAMES = { pasar: 'StockPro / Pasar Live', dashboard: 'Dashboard', valuasi: 'Valuasi', consensus: 'Consensus', tracker: 'Tracker', smartmoney: 'Smart Money', global: 'Global' };
  var isDash = !PAGE_NAMES[location.pathname] && !!document.querySelector && /^\/(dashboard|index\.html)?$/.test(location.pathname);
  // Dicatat lengkap "Menu › Sub-menu" (mis. "Tracker › Live"). Admin menjumlahkannya ke menu induk.
  function txt(el) { return el ? (el.textContent || '').replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40) : ''; }
  function currentMenu() {
    if (!isDash) return PAGE_NAMES[location.pathname] || '';
    var pg = document.querySelector('.page.active[id^="page-"]');
    if (!pg) return '';
    var key = pg.id.slice(5), name = MENU_NAMES[key] || (key.charAt(0).toUpperCase() + key.slice(1)), sub = '';
    if (key === 'smartmoney') sub = pg.getAttribute('data-smm-sub') || txt(pg.querySelector('.smm-subtabs button.on'));
    else if (key === 'tracker') sub = txt(pg.querySelector('#tr-subtabs .tr-subtab-btn.active'));
    else if (key === 'valuasi') sub = txt(pg.querySelector('.vl-tab.active'));
    else if (key === 'consensus') sub = txt(pg.querySelector('[id^="cvTab"].active'));
    else if (key === 'pasar') sub = txt(pg.querySelector('.pl-submenu-btn.on'));
    if (!sub) sub = txt(pg.querySelector('[role="tab"][aria-selected="true"]'));
    if (sub && key === 'smartmoney') sub = sub.charAt(0).toUpperCase() + sub.slice(1);
    return sub ? name + ' › ' + sub : name;
  }
  var curMenu = isDash ? '' : currentMenu();

  function send(t) {
    var body = JSON.stringify({
      t: t, vid: vid, sid: sid, path: location.pathname, menu: curMenu || undefined, landing: t === 'view' && landing,
      isNew: t === 'view' && isNew, pwa: pwa,
      us: src.us, um: src.um, uc: src.uc, gclid: src.gclid, fbclid: src.fbclid, ttclid: src.ttclid, ref: src.ref
    });
    lsSet('es_last', String(Date.now()));
    try {
      if (navigator.sendBeacon && navigator.sendBeacon('/api/track', new Blob([body], { type: 'text/plain' }))) return;
    } catch (_) {}
    try { fetch('/api/track', { method: 'POST', body: body, keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'text/plain' } }).catch(function () {}); } catch (_) {}
  }

  send('view');
  landing = false; isNew = false;
  // Dashboard: pantau menu aktif tiap 1 dtk; kirim bila berubah & bertahan ≥ 1 dtk (abaikan klik lewat).
  if (isDash) {
    var cand = '', candAt = 0;
    setInterval(function () {
      if (document.hidden) return;
      var m = currentMenu();
      if (!m || m === curMenu) { cand = ''; return; }
      if (m !== cand) { cand = m; candAt = Date.now(); return; }
      if (Date.now() - candAt >= 1000) { curMenu = m; cand = ''; send('menu'); }
    }, 1000);
  }
  setInterval(function () { if (!document.hidden) send('ping'); }, PING_MS);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) send('ping'); });
})();
