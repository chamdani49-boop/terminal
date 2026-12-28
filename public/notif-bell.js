/* ───────────────────────────────────────────────────────────────────────
 * Economstock Terminal — lonceng notifikasi di bar atas terminal (/dashboard), LAYAR BESAR saja
 * (> 1024px; HP & tablet memakai lonceng di Home). Isi & aturannya sama dengan lonceng Home:
 *   stockpick (tracker-releases.json), konsensus & laporan keuangan (home-notif.json),
 *   insider (/api/smartmoney/insider-recent, hanya bila akun punya akses Smart Money).
 * Status "sudah dibaca" (localStorage es_notif_seen) dipakai bersama Home.
 * Klik notifikasi → menu terkait dibuka di halaman ini (tanpa muat ulang). Menu terkunci tetap
 * menampilkan preview + ajakan upgrade (dijaga terminal & server).
 * ─────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';
  if (window.__esBell) return;
  window.__esBell = 1;

  var DAYS = 14, PER_SRC = 15, MAX = 60, SEEN_KEY = 'es_notif_seen', REFRESH_MS = 5 * 60000;
  var NOTIF = { tracker: null, consensus: null, val: null, insider: null };
  var ACCESS = { known: false };
  var btn, pop, list, badge;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function cutoff() { return Date.now() - DAYS * 86400000; }
  function wibDate(iso) { return new Date(iso + 'T00:00:00+07:00').getTime(); }
  function listTickers(arr) { return arr.slice(0, 3).join(', ') + (arr.length > 3 ? ' +' + (arr.length - 3) + ' lainnya' : ''); }
  function getJson(url, opts) {
    return fetch(url, opts || { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });
  }

  // ── Akses (sama dengan Home) ──
  function computeAccess(p) {
    var sub = p.subscription, smm = p.smartmoney || {}, admin = !!p.is_admin;
    ACCESS = {
      known: true, admin: admin,
      scope: admin ? 'full' : (sub && sub.active ? (sub.scope || 'full') : 'none'),
      smmAllowed: admin || !!smm.allowed, smmMenu: admin || smm.menu !== false
    };
  }
  function isLocked(key) {
    if (!ACCESS.known || ACCESS.admin) return false;
    if (key === 'smartmoney') return !ACCESS.smmAllowed;
    if (key === 'tracker') return ACCESS.scope === 'none';
    return ACCESS.scope !== 'full';
  }
  function smmHidden() { return ACCESS.known && !ACCESS.smmMenu; }

  // ── Sumber notifikasi (sama dengan Home) ──
  function fromTracker(t) {
    return ((t && t.items) || []).map(function (g) {
      return { ts: Date.parse(g.at), hasTime: true, ico: '📈', go: { page: 'tracker', firm: g.firm }, lk: 'tracker',
        html: '<b>' + esc(g.firm) + '</b> merilis stockpick ' + esc(listTickers(g.tickers || [])) + ', <span class="esb-go">cek Tracker</span>' };
    });
  }
  function fromConsensus(arr) {
    var cut = cutoff();
    return (arr || []).filter(function (g) { return g && g.firm && g.tickers && g.tickers.length && /^\d{4}-\d{2}-\d{2}$/.test(g.date || '') && wibDate(g.date) >= cut; }).map(function (g) {
      var at = g.at ? Date.parse(g.at) : NaN, hasAt = isFinite(at);
      return { ts: hasAt ? at : wibDate(g.date), rd: g.date, hasTime: hasAt, ico: '🔍', lk: 'dashboard', go: { page: 'dashboard', stock: g.tickers[0] },
        html: '<b>' + esc(g.firm) + '</b> merilis consensus ' + esc(listTickers(g.tickers)) + ', <span class="esb-go">cek Dashboard</span>' };
    });
  }
  function finAtMs(v) { v = String(v || ''); return /(Z|[+-]\d\d:?\d\d)$/i.test(v) ? Date.parse(v) : Date.parse(v.replace(' ', 'T') + '+07:00'); }
  function fromValuation(arr) {
    return (arr || []).filter(function (s) { return s && s.code && s.fin_latest && s.fin_at; }).map(function (s) {
      return { ts: finAtMs(s.fin_at), hasTime: true, ico: '🧮', lk: 'valuasi', go: { page: 'valuasi' },
        html: '<b>' + esc(s.code) + '</b> merilis laporan keuangan ' + esc(s.fin_latest) + ', <span class="esb-go">cek valuasinya</span>' };
    });
  }
  function fmtRp(v) {
    v = Math.abs(+v || 0);
    if (v >= 1e12) return 'Rp ' + (v / 1e12).toFixed(2).replace('.', ',') + ' T';
    if (v >= 1e9) return 'Rp ' + (v / 1e9).toFixed(2).replace('.', ',') + ' M';
    if (v >= 1e6) return 'Rp ' + (v / 1e6).toFixed(1).replace('.', ',') + ' jt';
    return 'Rp ' + Math.round(v).toLocaleString('id-ID');
  }
  function fromInsider(d) {
    return ((d && d.items) || []).filter(function (g) { return g && g.c && /^\d{4}-\d{2}-\d{2}$/.test(g.d || ''); }).map(function (g) {
      var buy = g.a !== 'S', who = (g.n || []).join(', ') + (g.np > (g.n || []).length ? ' +' + (g.np - g.n.length) + ' lainnya' : '');
      var at = g.at ? Date.parse(g.at) : NaN, hasAt = isFinite(at);
      return { ts: hasAt ? at : wibDate(g.d), rd: g.d, hasTime: hasAt, ico: buy ? '🟢' : '🔴', lk: 'smartmoney', go: { page: 'smartmoney', person: (g.n || [])[0], stock: g.c },
        html: 'Insider <b>' + esc(g.c) + '</b> ' + (buy ? 'membeli' : 'menjual') + (who ? ' (' + esc(who) + ')' : '') +
          (g.v ? ' ' + esc(fmtRp(g.v)) : '') + ', <span class="esb-go">cek Smart Money</span>' };
    });
  }
  function fmtTime(n) {
    var o = { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' };
    if (n.hasTime) { o.hour = '2-digit'; o.minute = '2-digit'; }
    try { return new Date(n.ts).toLocaleString('id-ID', o) + (n.hasTime ? ' WIB' : ''); } catch (_) { return ''; }
  }
  function seen() { try { return +localStorage.getItem(SEEN_KEY) || 0; } catch (_) { return 0; } }
  function byRelease(a, b) { return a.rd !== b.rd ? (a.rd < b.rd ? 1 : -1) : b.ts - a.ts; }
  function items() {
    var cut = cutoff(), out = [];
    [NOTIF.tracker, NOTIF.consensus, NOTIF.val, smmHidden() ? [] : NOTIF.insider].forEach(function (l0) {
      var l = (l0 || []).filter(function (n) { return isFinite(n.ts) && n.ts >= cut; });
      var rel = l.length && l[0].rd;
      l = l.sort(rel ? byRelease : function (a, b) { return b.ts - a.ts; }).slice(0, PER_SRC);
      var cap = Infinity;
      l.forEach(function (n) { n.st = rel ? Math.min(n.ts, cap) : n.ts; cap = n.st; });
      out = out.concat(l);
    });
    return out.sort(function (a, b) { return b.st !== a.st ? b.st - a.st : (a.rd && b.rd && a.rd !== b.rd ? (a.rd < b.rd ? 1 : -1) : 0); }).slice(0, MAX);
  }
  var SHOWN = [];
  function render() {
    if (!list) return;
    var it = items(), s = seen();
    var loading = NOTIF.tracker === null || NOTIF.consensus === null || NOTIF.val === null || NOTIF.insider === null;
    var unread = it.filter(function (n) { return n.ts > s; }).length;
    badge.hidden = !unread || pop.classList.contains('open');
    badge.textContent = unread > 9 ? '9+' : String(unread);
    SHOWN = it;
    list.innerHTML = it.length ? it.map(function (n, i) {
      var lk = n.lk && isLocked(n.lk);
      return '<button type="button" class="esb-item' + (n.ts > s ? ' new' : '') + '" data-i="' + i + '"><span class="esb-ico" aria-hidden="true">' + n.ico + '</span>' +
        '<span class="esb-txt">' + n.html + (lk ? '<span class="esb-lock" title="Perlu upgrade paket">🔒</span>' : '') +
        '<span class="esb-time">' + esc(fmtTime(n)) + '</span></span></button>';
    }).join('') : '<div class="esb-empty">' + (loading ? 'Memuat…' : 'Belum ada notifikasi ' + DAYS + ' hari terakhir.') + '</div>';
  }

  // ── Buka menu tujuan di halaman ini ──
  function openTarget(go) {
    if (!go) return;
    var page = go.page;
    // Paket yang punya akses: langsung ke halaman analis / popup insider (lihat acct-nav.js openSpecial).
    if ((go.firm || go.person) && !isLocked(go.page) && typeof window.__esOpenSpecial === 'function') {
      if (window.__esOpenSpecial({ firm: page === 'tracker' ? go.firm : null, person: page === 'smartmoney' ? go.person : null, stock: go.stock })) return;
    }
    if (page === 'smartmoney') {
      var tab = document.querySelector('.nav-tabs .nav-tab.smm-nav');
      if (tab) { tab.click(); return; }
    }
    if (typeof window.showPage === 'function') window.showPage(page);
    if (go.stock && !isLocked('dashboard') && typeof window.selectStock === 'function') {
      try { window.selectStock(String(go.stock).toUpperCase()); } catch (_) {}
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ── Data ──
  function stamp(n) {
    var m = '';
    ((n && n.consensus) || []).forEach(function (g) { var t = g.at || g.date || ''; if (t > m) m = t; });
    ((n && n.val) || []).forEach(function (x) { var t = String(x.fin_at || ''); if (t > m) m = t; });
    return m;
  }
  function loadHomeNotif() {
    var v = Math.floor(Date.now() / 60000);
    var a = getJson('https://cdn.jsdelivr.net/gh/chamdani49-boop/terminal@main/public/home-notif.json?v=' + v, { credentials: 'omit', cache: 'no-store' }).catch(function () { return null; });
    var b = getJson('/home-notif.json').catch(function () { return null; });
    return Promise.all([a, b]).then(function (x) {
      var ok = x.filter(function (n) { return n && Array.isArray(n.consensus); });
      if (!ok.length) throw new Error('home-notif.json tidak terbaca');
      return ok.sort(function (p, q) { return stamp(q) < stamp(p) ? -1 : stamp(q) > stamp(p) ? 1 : 0; })[0];
    });
  }
  function load() {
    loadHomeNotif().then(function (n) { NOTIF.consensus = fromConsensus(n && n.consensus); NOTIF.val = fromValuation(n && n.val); })
      .catch(function () { NOTIF.consensus = NOTIF.consensus || []; NOTIF.val = NOTIF.val || []; }).then(render);
    getJson('/tracker-releases.json').then(function (t) { NOTIF.tracker = fromTracker(t); })
      .catch(function () { NOTIF.tracker = NOTIF.tracker || []; }).then(render);
    getJson('/api/smartmoney/insider-recent').then(function (d) { NOTIF.insider = fromInsider(d); })
      .catch(function () { NOTIF.insider = NOTIF.insider || []; }).then(render);
  }

  // ── Tampilan ──
  var CSS =
    '.esb-wrap{position:relative;flex:none;margin-left:4px}' +
    '@media (max-width:1024px){.esb-wrap{display:none!important}}' +
    '.esb-btn{position:relative;width:36px;height:36px;border-radius:50%;border:1px solid var(--border);background:var(--card);color:var(--text2);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:border-color .2s,color .2s}' +
    '.esb-btn:hover,.esb-btn[aria-expanded="true"]{color:var(--accent);border-color:var(--accent)}' +
    '.esb-badge{position:absolute;top:-3px;right:-3px;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:var(--red,#e11d48);color:#fff;font-size:10px;font-weight:700;line-height:16px;text-align:center}' +
    '.esb-badge[hidden]{display:none}' +
    '.esb-pop{position:absolute;top:calc(100% + 8px);right:0;width:380px;max-height:min(72vh,540px);display:none;flex-direction:column;background:var(--card);border:1px solid var(--border);border-radius:14px;box-shadow:0 18px 44px rgba(0,0,0,.35);z-index:1200;overflow:hidden}' +
    '.esb-pop.open{display:flex}' +
    '.esb-head{padding:12px 14px;font-weight:800;font-size:13.5px;color:var(--text);border-bottom:1px solid var(--border)}' +
    '.esb-list{overflow-y:auto}' +
    '.esb-item{display:flex;gap:10px;width:100%;text-align:left;padding:10px 14px;border:0;border-bottom:1px solid var(--border);background:transparent;color:var(--text);font:inherit;font-size:12.5px;line-height:1.45;cursor:pointer}' +
    '.esb-item:hover{background:var(--bg2)}' +
    '.esb-item.new{background:color-mix(in srgb,var(--accent) 8%,transparent)}' +
    '.esb-ico{flex:none;font-size:16px;line-height:1.2}' +
    '.esb-txt b{font-weight:700}' +
    '.esb-go{color:var(--accent);font-weight:600}' +
    '.esb-lock{margin-left:4px;font-size:10px}' +
    '.esb-time{display:block;margin-top:2px;font-size:11px;color:var(--text3)}' +
    '.esb-empty{padding:18px 14px;font-size:12.5px;color:var(--text2);text-align:center}';

  function mount() {
    var theme = document.getElementById('themeToggle');
    if (!theme || document.getElementById('esBellWrap')) return false;
    var st = document.createElement('style'); st.id = 'esBellCss'; st.textContent = CSS; document.head.appendChild(st);
    var w = document.createElement('div');
    w.className = 'esb-wrap'; w.id = 'esBellWrap';
    w.innerHTML =
      '<button class="esb-btn" id="esBellBtn" type="button" aria-label="Notifikasi" aria-haspopup="true" aria-expanded="false" title="Notifikasi">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>' +
        '<span class="esb-badge" id="esBellBadge" hidden></span></button>' +
      '<div class="esb-pop" id="esBellPop" role="dialog" aria-label="Notifikasi"><div class="esb-head">Notifikasi</div><div class="esb-list" id="esBellList"><div class="esb-empty">Memuat…</div></div></div>';
    theme.parentNode.insertBefore(w, theme);
    btn = w.querySelector('#esBellBtn'); pop = w.querySelector('#esBellPop'); list = w.querySelector('#esBellList'); badge = w.querySelector('#esBellBadge');

    function close() { pop.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); render(); }
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (pop.classList.contains('open')) { close(); return; }
      pop.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
      var it = items();
      if (it.length) { var mx = Math.max.apply(null, it.map(function (n) { return n.ts; })); try { localStorage.setItem(SEEN_KEY, String(mx)); } catch (_) {} }
      badge.hidden = true;
    });
    list.addEventListener('click', function (e) {
      var b = e.target.closest('.esb-item'); if (!b) return;
      var n = SHOWN[+b.getAttribute('data-i')];
      close();
      if (n) openTarget(n.go);
    });
    document.addEventListener('click', function (e) { if (pop.classList.contains('open') && !w.contains(e.target)) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop.classList.contains('open')) { close(); btn.focus(); } });
    return true;
  }

  function start() {
    if (!mount()) return;
    getJson('/api/me').then(function (p) { if (p && p.authenticated) computeAccess(p); }).catch(function () {}).then(render);
    load();
    // Perbarui berkala & saat tab kembali terlihat.
    setInterval(function () { if (!document.hidden) load(); }, REFRESH_MS);
    var last = Date.now();
    document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - last > 60000) { last = Date.now(); load(); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
