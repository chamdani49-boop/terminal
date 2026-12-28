/* ══════════════════════════════════════════════════════════════════════
 * Economstock Terminal — Menu navigasi di dropdown avatar akun.
 *
 * Mengisi #acctNav (di dalam #acctMenu) dengan daftar menu + sub-menu
 * halaman. Modul ini TIDAK mengubah logika menu inti: navigasi halaman
 * dilakukan dengan meng-klik .nav-tab yang sudah ada (jadi showPage,
 * plEnsure, vlEnsureCharts, overlay scope-tracker, dll tetap jalan persis
 * seperti klik menu biasa). Sub-menu meng-klik tombol tab yang sudah ada
 * di halaman tsb, atau scroll ke kartu/panel terkait.
 * ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // ── Awal default: Home di layar sempit (HP & tablet, lebar ≤ 1024px) ──
  // Buka terminal pertama kali dalam satu sesi tab (tanpa tautan dalam #go=…) → ke /home.
  // Refresh dan pindah halaman di sesi yang sama tidak dialihkan lagi. Layar lebar tetap di terminal.
  // Tanda sesi juga dipasang oleh home.html supaya kembali ke terminal tidak mental ke Home.
  try {
    if (window.matchMedia('(max-width:1024px)').matches && !location.hash &&
        !sessionStorage.getItem('es_home_boot')) {
      sessionStorage.setItem('es_home_boot', '1');
      location.replace('/home');
      return;
    }
  } catch (_) { /* abaikan, tetap tampilkan terminal */ }

  // type: 'click' → klik elemen selector · 'scroll' → scroll ke elemen
  var MENU = [
    { page: 'pasar', label: 'Pasar Live', ico: '📡', subs: [
      // pre = klik dulu tombol tampilan "Terminal" (panel-panel ini ada di sana)
      { label: 'Market Chart',   type: 'scroll', sel: '#plWinChartA',  pre: '#plSubTerminal' },
      { label: 'Heatmap Sektor', type: 'scroll', sel: '#plWinHeatmap', pre: '#plSubTerminal' },
      { label: 'Seasonality',    type: 'scroll', sel: '#plWinSeas',    pre: '#plSubTerminal' },
      { label: 'Headlines',      type: 'scroll', sel: '#plWinNews',    pre: '#plSubTerminal' }
      // Screening pindah ke menu Screener (tab "Screening"), lihat smartmoney.js openScreening().
    ]},
    { page: 'dashboard', label: 'Dashboard', ico: '📊', subs: [
      { label: 'Statistik Deskriptif', type: 'scroll', sel: '#statsCard' },
      { label: 'Grafik Harga',         type: 'scroll', sel: '#page-dashboard .card-chart' },
      { label: 'Rekomendasi Analis',   type: 'scroll', sel: '#page-dashboard .card-analyst' },
      { label: 'Price Target',         type: 'scroll', sel: '#page-dashboard .card-pt' },
      { label: 'Consensus Analyst',    type: 'scroll', sel: '#page-dashboard .card-consensus' },
      { label: 'Watchlist',            type: 'scroll', sel: '#page-dashboard .card-watchlist' },
      { label: 'Simulasi Investasi',   type: 'click',  sel: '#page-dashboard .btn-sim-open' }
    ]},
    { page: 'valuasi', label: 'Valuasi', ico: '💎', subs: [
      { label: 'Ringkasan',    type: 'click', sel: ".vl-tab[onclick*=\"'overview'\"]" },
      { label: 'Fundamental',  type: 'click', sel: ".vl-tab[onclick*=\"'fundamental'\"]" },
      { label: 'Dividen',      type: 'click', sel: ".vl-tab[onclick*=\"'dividen'\"]" },
      { label: 'Perbandingan', type: 'click', sel: ".vl-tab[onclick*=\"'metode'\"]" }
    ]},
    { page: 'consensus', label: 'Consensus', ico: '🔍', subs: [
      { label: 'Overview',  type: 'click', sel: '#cvTabOverview' },
      { label: 'Per Saham', type: 'click', sel: '#cvTabStock' },
      { label: 'Per Firm',  type: 'click', sel: '#cvTabFirm' }
    ]},
    { page: 'tracker', label: 'Tracker', ico: '📈', subs: [
      { label: 'Overview', type: 'click', sel: '#tr-subtabs .tr-subtab-btn[data-subtab="ringkasan"]' },
      { label: 'Live',     type: 'click', sel: '#tr-subtabs .tr-subtab-btn[data-subtab="live"]' },
      { label: 'Analisis', type: 'click', sel: '#tr-subtabs .tr-subtab-btn[data-subtab="analisis"]' },
      { label: 'Analis',   type: 'click', sel: '#tr-subtabs .tr-subtab-btn[data-subtab="analis"]' },
      { label: 'Performa', type: 'click', sel: '#tr-subtabs .tr-subtab-btn[data-subtab="perf"]' }
    ]}
  ];

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function navTabFor(page) {
    var tabs = document.querySelectorAll('.nav-tabs .nav-tab');
    for (var i = 0; i < tabs.length; i++) {
      if ((tabs[i].getAttribute('onclick') || '').indexOf("'" + page + "'") >= 0) return tabs[i];
    }
    return null;
  }

  function pageActive(page) {
    var el = document.getElementById('page-' + page);
    return !!(el && el.classList.contains('active'));
  }

  // Tinggi area sticky di atas konten (header + running ticker).
  function stickyOffset() {
    var off = 0;
    var tb = document.querySelector('.top-bar');
    if (tb) off = Math.max(off, tb.getBoundingClientRect().bottom);
    var tk = document.getElementById('stockTicker');
    if (tk) {
      var r = tk.getBoundingClientRect();
      if (r.height && getComputedStyle(tk).display !== 'none') off = Math.max(off, r.bottom);
    }
    return off + 10;
  }

  function scrollToEl(el) {
    var y = el.getBoundingClientRect().top + window.pageYOffset - stickyOffset();
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  }

  function closeMenu() {
    var menu = document.getElementById('acctMenu');
    var wrap = document.getElementById('acctWrap');
    if (menu) menu.classList.remove('open');
    if (wrap) wrap.classList.remove('menu-open');
  }

  function go(gi, si) {
    var g = MENU[gi];
    if (!g) return;
    closeMenu();

    if (!pageActive(g.page)) {
      var tab = navTabFor(g.page);
      if (tab) tab.click();
      else if (typeof window.showPage === 'function') window.showPage(g.page);
    }

    if (si == null) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    var sub = g.subs[si];
    if (!sub) return;
    // Beri waktu halaman ter-render (display:none → block) sebelum aksi sub-menu.
    setTimeout(function () {
      // Halaman terkunci (mis. scope-tracker) → overlay preview yg tampil; stop.
      if (!pageActive(g.page)) return;
      if (sub.pre) {
        var preEl = document.querySelector(sub.pre);
        if (preEl && !preEl.classList.contains('on')) preEl.click();
      }
      var el = document.querySelector(sub.sel);
      if (!el) return;
      if (sub.type === 'click') {
        el.click();
        if (sub.sel.indexOf('btn-sim-open') < 0) {
          var bar = el.closest('.vl-tabs, .cv-nav-bar, #tr-subtabs, .pl-head') || el;
          scrollToEl(bar);
        }
      } else {
        scrollToEl(el);
      }
    }, 60);
  }

  function render() {
    var box = document.getElementById('acctNav');
    if (!box) return;
    var html = '<div class="acct-nav-title">Menu</div>';
    MENU.forEach(function (g, gi) {
      html += '<div class="acct-nav-group' + (g.page === 'pasar' ? ' es-pc-only' : '') + '" data-page="' + esc(g.page) + '">' +
        '<div class="acct-nav-head">' +
          '<button type="button" class="acct-nav-page" data-g="' + gi + '">' +
            '<span class="acct-nav-ico" aria-hidden="true">' + g.ico + '</span>' + esc(g.label) +
          '</button>' +
          '<button type="button" class="acct-nav-tgl" data-tgl="' + esc(g.page) + '" aria-expanded="false" ' +
            'aria-label="Tampilkan/sembunyikan sub-menu ' + esc(g.label) + '" title="Tampilkan/sembunyikan sub-menu">' +
            '<span class="acct-nav-chev" aria-hidden="true"></span></button>' +
        '</div><div class="acct-nav-subs">';
      g.subs.forEach(function (s, si) {
        html += '<button type="button" class="acct-nav-sub" data-g="' + gi + '" data-s="' + si + '">' + esc(s.label) + '</button>';
      });
      html += '</div></div>';
    });
    box.innerHTML = html;

    box.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('button[data-tgl]');
      if (t) {
        e.preventDefault();
        e.stopPropagation();
        var pg = t.getAttribute('data-tgl');
        var grp = t.closest('.acct-nav-group');
        setOpen(pg, !(grp && grp.classList.contains('open')));
        return;
      }
      var b = e.target.closest && e.target.closest('button[data-g]');
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      var s = b.getAttribute('data-s');
      go(+b.getAttribute('data-g'), s == null ? null : +s);
    });
  }

  // Status buka/tutup sub-menu per halaman (diingat di browser).
  // Belum pernah diatur → default: hanya grup halaman yang sedang aktif terbuka.
  var OPEN_KEY = 'es_nav_open';
  function loadOpen() {
    try { return JSON.parse(localStorage.getItem(OPEN_KEY) || '{}') || {}; } catch (_) { return {}; }
  }
  function setOpen(page, open) {
    var st = loadOpen();
    st[page] = !!open;
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(st)); } catch (_) {}
    syncActive();
  }

  function syncActive() {
    var st = loadOpen();
    var groups = document.querySelectorAll('#acctNav .acct-nav-group');
    for (var i = 0; i < groups.length; i++) {
      var pg = groups[i].getAttribute('data-page');
      var act = pageActive(pg);
      var open = (pg in st) ? !!st[pg] : act;
      groups[i].classList.toggle('is-active', act);
      groups[i].classList.toggle('open', open);
      var tg = groups[i].querySelector('.acct-nav-tgl');
      if (tg) tg.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  }

  function init() {
    render();
    syncActive();
    var btn = document.getElementById('acctBtn');
    if (btn) btn.addEventListener('click', syncActive);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeMenu();
    });
  }

  // ── Tautan dalam dari halaman Home (public/home.html) ──
  // Format: /dashboard#go=<halaman>[/<label sub-menu>][&stock=<KODE>]
  // Contoh: #go=screening · #go=tracker · #go=dashboard&stock=BBCA
  // Memakai go() di atas (klik menu yang sudah ada), jadi efek samping halaman tetap jalan.
  // Tampilkan isi halaman (disembunyikan skrip awal di index.html selama menuju menu tujuan).
  function reveal(delay) {
    var f = window.__esGoReveal; if (typeof f !== 'function') return;
    if (delay) setTimeout(f, delay); else f();
  }
  // Tujuan khusus dari notifikasi (dipakai deepLink & lonceng terminal, lihat notif-bell.js):
  //   { firm }   → Tracker › Analis, halaman sekuritas/analis tsb
  //   { person } → Smart Money › Insider (saham `stock` bila ada) + popup orang tsb
  // Menunggu data/menu siap (maks ±15 dtk). true = ditangani di sini.
  function openSpecial(t) {
    var tries = 0;
    if (t.firm) {
      (function waitFirm() {
        var d = window.__TR_DATA__;
        var ok = typeof window.__TR_openFirm === 'function' && typeof window.__TR_switchTab === 'function' && d && !d.pending && d.byFirm;
        if (!ok) { if (tries++ < 75) setTimeout(waitFirm, 200); else reveal(); return; }
        var tab = navTabFor('tracker');
        if (tab && !pageActive('tracker')) tab.click();
        try { window.__TR_switchTab('analis'); } catch (_) {}
        try { window.__TR_openFirm(t.firm); } catch (_) {}
        // Halaman Analis memilih sekuritas bawaan saat pertama aktif → pastikan pilihan kita yang tampil.
        setTimeout(function () { try { window.__TR_openFirm(t.firm); } catch (_) {} }, 500);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        reveal(120);
      })();
      return true;
    }
    if (t.person) {
      (function waitPerson() {
        var sm = window.SmartMoney;
        if (sm && typeof sm.openPerson === 'function' && document.getElementById('page-smartmoney')) { sm.openPerson(t.person, t.stock); reveal(120); return; }
        if (tries++ < 75) setTimeout(waitPerson, 200); else reveal();
      })();
      return true;
    }
    return false;
  }
  window.__esOpenSpecial = openSpecial;
  function deepLink() {
    var m = /^#go=([^&]*)(&.*)?$/.exec(location.hash || '');
    if (!m) { reveal(); return; }
    var target, stock = null, extra = {};
    try {
      target = decodeURIComponent(m[1]);
      (m[2] || '').slice(1).split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) extra[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
      stock = extra.stock || null;
    } catch (_) { reveal(); return; }
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (_) {}
    var parts = target.split('/');
    var page = parts[0], subLabel = parts.slice(1).join('/');
    var tries = 0;
    if ((page === 'tracker' && extra.firm) || (page === 'smartmoney' && extra.person)) {
      if (openSpecial({ firm: page === 'tracker' ? extra.firm : null, person: page === 'smartmoney' ? extra.person : null, stock: stock })) return;
    }
    // Screening (dulu Pasar Live › Screening, tautan lama #go=pasar/Screening) kini di menu Screener.
    if (page === 'screening' || (page === 'pasar' && subLabel === 'Screening')) {
      (function waitScr() {
        var sm = window.SmartMoney;
        // tunggu menu Smart Money disuntik (setelah /api/me) supaya status akses sudah diketahui
        if (sm && typeof sm.openScreening === 'function' && document.getElementById('page-smartmoney')) { sm.openScreening(); reveal(60); return; }
        if (tries++ < 75) setTimeout(waitScr, 200); else reveal();
      })();
      return;
    }
    // Smart Money › sub-halaman (tautan dari bilah samping Home): #go=smartmoney/<label>
    var SMM_SUBS = { 'Broker Activity': ['broker'], 'Insider': ['insider'], 'Kepemilikan': ['holder'], 'Insider Activity': ['activity'], 'Screener': ['screener'], 'StockPro': ['screener', 'stk'] };
    if (page === 'smartmoney' && SMM_SUBS[subLabel]) {
      (function waitSmm() {
        var sm = window.SmartMoney;
        // tunggu menu Smart Money disuntik (setelah /api/me) supaya status akses sudah diketahui
        if (sm && typeof sm.openSub === 'function' && document.getElementById('page-smartmoney')) { sm.openSub(SMM_SUBS[subLabel][0], SMM_SUBS[subLabel][1]); reveal(60); return; }
        if (tries++ < 75) setTimeout(waitSmm, 200); else reveal();
      })();
      return;
    }
    (function wait() {
      var tab = navTabFor(page);
      var appReady = typeof window.showPage === 'function' && !!tab;
      var dataReady = true;
      if (stock) {
        try { dataReady = typeof window.selectStock === 'function' && typeof DATA !== 'undefined' && !!DATA && !!DATA.stock_info; }
        catch (_) { dataReady = false; }
      }
      if (!(appReady && dataReady)) {
        if (tries++ < 75) setTimeout(wait, 200);   // maks ±15 dtk (menu Smart Money disuntik setelah /api/me)
        else reveal();
        return;
      }
      if (stock) { try { window.selectStock(stock.toUpperCase()); } catch (_) {} reveal(30); return; }
      var gi = -1, si = null, i;
      for (i = 0; i < MENU.length; i++) if (MENU[i].page === page) { gi = i; break; }
      if (gi >= 0) {
        if (subLabel) {
          for (i = 0; i < MENU[gi].subs.length; i++) if (MENU[gi].subs[i].label === subLabel) { si = i; break; }
        }
        go(gi, si);
        reveal(si != null ? 260 : 30);   // sub-menu dijalankan go() ±beberapa ratus ms kemudian
      } else {
        tab.click();   // halaman tanpa grup menu (mis. Smart Money)
        reveal(60);
      }
    })();
  }

  // ── Home (layar sempit) + Pasar Live (layar lebar) ──
  // Layar sempit = lebar ≤ 1024px (HP & tablet). Layar lebar = di atasnya (PC/laptop).
  // Home dan Pasar Live bertukar tempat: di layar sempit Home menggantikan Pasar Live di
  // bilah menu (atas / bawah) dan di menu avatar; di layar lebar sebaliknya. Ikut berubah saat layar diputar.
  // Dipasang dari sini (bukan di index.html) dan hanya mengubah tampilan lewat CSS.
  // Akses halaman tetap dijaga server (src/index.js) dan paket user (lihat showPage di index.html).
  function injectDeviceCss() {
    if (document.getElementById('esDeviceCss')) return;
    var st = document.createElement('style');
    st.id = 'esDeviceCss';
    st.textContent =
      '@media (min-width:1025px){.es-mobile-only{display:none !important}}' +
      '@media (max-width:1024px){.es-pc-only{display:none !important}}' +
      // Tab Home tidak ikut meredup/bergembok pada paket Tracker (itu hanya untuk menu terkunci)
      'body.scope-tracker .nav-tabs .nav-tab.es-home-tab{opacity:1 !important}' +
      'body.scope-tracker .nav-tabs .nav-tab.es-home-tab::before{content:none !important}' +
      'body.scope-tracker .bottom-nav-item#bn-home{opacity:1 !important}' +
      // Layar sempit: Consensus tidak di bilah bawah, dibuka lewat menu avatar (bilah samping)
      '.bottom-nav #bn-consensus{display:none !important}';
    document.head.appendChild(st);
  }

  function goHome(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    location.href = '/home';
  }

  function setupDeviceMenus() {
    injectDeviceCss();

    // Pasar Live: hanya PC
    var pasarTab = navTabFor('pasar');
    if (pasarTab) pasarTab.classList.add('es-pc-only');
    var pasarBn = document.getElementById('bn-pasar');
    if (pasarBn) pasarBn.classList.add('es-pc-only');

    // Home: tab di bilah atas (tablet), paling kiri
    var tabs = document.querySelector('.nav-tabs');
    if (tabs && !tabs.querySelector('.es-home-tab')) {
      var t = document.createElement('div');
      t.className = 'nav-tab es-home-tab es-mobile-only';
      t.setAttribute('role', 'link');
      t.textContent = 'Home';
      t.addEventListener('click', goHome);
      tabs.insertBefore(t, tabs.firstChild);
    }
    // Home: tombol di bilah bawah (HP), paling kiri
    var bn = document.getElementById('bottomNav');
    if (bn && !document.getElementById('bn-home')) {
      var b = document.createElement('button');
      b.className = 'bottom-nav-item es-mobile-only';
      b.id = 'bn-home'; b.type = 'button';
      b.innerHTML = '<span class="bn-icon">🏠</span>Home';
      b.addEventListener('click', goHome);
      bn.insertBefore(b, bn.firstChild);
    }
    // Home: baris pertama di menu avatar (semua user)
    var box = document.getElementById('acctNav');
    if (box && !box.querySelector('[data-es-home]')) {
      var d = document.createElement('div');
      d.setAttribute('data-es-home', '1');
      d.className = 'es-mobile-only';
      d.innerHTML = '<button type="button" class="acct-nav-page" style="margin-bottom:6px">' +
        '<span class="acct-nav-ico" aria-hidden="true">🏠</span>Home</button>';
      d.firstChild.addEventListener('click', goHome);
      var title = box.querySelector('.acct-nav-title');
      if (title && title.nextSibling) box.insertBefore(d, title.nextSibling); else box.appendChild(d);
    }
  }

  function boot() { init(); setupDeviceMenus(); deepLink(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // Tombol Refresh di top bar (modul terpisah, public/refresh-btn.js). Dimuat dari sini
  // supaya index.html (area terkunci) tidak perlu diubah.
  if (!window.__esRefreshBtn && !document.querySelector('script[src^="/refresh-btn.js"]')) {
    var rs = document.createElement('script');
    rs.src = '/refresh-btn.js?v=20261117'; rs.defer = true;
    document.head.appendChild(rs);
  }
  // Tombol back/forward browser untuk pindah halaman (public/page-history.js).
  if (!window.__esPageHistory && !document.querySelector('script[src^="/page-history.js"]')) {
    var ph = document.createElement('script');
    ph.src = '/page-history.js?v=20261118a'; ph.defer = true;
    document.head.appendChild(ph);
  }
})();
