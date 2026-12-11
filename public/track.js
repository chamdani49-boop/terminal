/* ───────────────────────────────────────────────────────────────────────
 * Economstock Terminal — pencatat kunjungan (first-party, ringan).
 * Dibaca di Admin → tab Pengunjung. Tidak memakai cookie pihak ketiga & tidak
 * mengirim IP (lokasi kota diisi server dari jaringan Cloudflare).
 *
 *  - vid  : ID perangkat acak (localStorage) → hitung pengunjung unik & baru/kembali.
 *  - sid  : ID sesi (sessionStorage, habis 30 mnt tanpa aktivitas) → sesi & halaman pertama.
 *  - Sumber trafik ditentukan SEKALI per sesi dari halaman pertama:
 *      utm_source/utm_medium/utm_campaign, gclid/fbclid/ttclid, lalu document.referrer.
 *  - Kirim 'view' saat halaman dibuka & 'ping' tiap 60 dtk saat tab terlihat (status online).
 * Gagal kirim → diam saja (tidak mengganggu halaman).
 * ─────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';
  if (window.__esTrack) return;
  window.__esTrack = 1;
  if (/^\/admin(\/|$|\.html)/.test(location.pathname)) return;
  if (navigator.webdriver) return;

  var PING_MS = 60000, SESSION_IDLE_MS = 30 * 60000;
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

  function send(t) {
    var body = JSON.stringify({
      t: t, vid: vid, sid: sid, path: location.pathname, landing: t === 'view' && landing,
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
  setInterval(function () { if (!document.hidden) send('ping'); }, PING_MS);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) send('ping'); });
})();
