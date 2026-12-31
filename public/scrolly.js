/* ───────────────────────────────────────────────────────────────────────
 * Cerita Terminal (scrollytelling) — dibuka dari tombol di kartu Akses Cepat (public/home.html).
 *
 * Tiga bab: Dashboard, Valuasi, Tracker. Tiap bab = sampul + panggung (grafik) yang menempel
 * sambil kartu penjelasan digulir; grafik berganti mengikuti kartu yang aktif.
 *
 * Data: real-time dari file yang sama dengan terminal, MENGIKUTI PAKET user:
 *   Dashboard → /data.json            (terbuka bila !isLocked('dashboard'): admin / paket Full)
 *   Valuasi   → /valuation/index.json + /valuation/<KODE>.json  (admin / paket Full)
 *   Tracker   → /tracker.json         (admin / paket Tracker / paket Full)
 * Aturan kunci memakai isLocked() milik home.html (window.EsHome), jadi sama dengan menu Home.
 * Server tetap menjaga file-file ini (src/index.js PROTECTED_PREFIXES); bila server menolak (401/402/403)
 * bab itu turun ke CONTOH. Bab terkunci menampilkan penjelasan + angka CONTOH (diberi label jelas,
 * bukan data asli) dan ajakan upgrade. Tidak ada angka berbayar yang disimpan di file ini.
 *
 * Berdiri sendiri: tidak menyentuh index.html / menu inti. CSS memakai token tema home.html
 * (--card, --accent, --grad, …) sehingga ikut tema terang/gelap.
 * Buka: window.EsScrolly.open() atau /home#cerita.
 * ─────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';
  if (window.EsScrolly) return;

  var REDUCE = false;
  try { REDUCE = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var RELOAD_MS = 10 * 60000;   // buka lagi setelah 10 menit → data diambil ulang

  // ───────────── Util ─────────────
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { return v != null && v !== '' && isFinite(+v) ? +v : null; }
  function fmt(n, d) { return Number(n).toLocaleString('id-ID', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function sgn(v) { return v > 0 ? '+' : v < 0 ? '−' : ''; }
  // p = persen (12.3 = 12,3%)
  function pc(p, d) { return p == null ? '–' : sgn(p) + fmt(Math.abs(p), d == null ? 1 : d) + '%'; }
  function cls(v) { return v > 0 ? 'up' : v < 0 ? 'dn' : 'neu'; }
  function rp(v) {
    var a = Math.abs(v);
    if (a >= 1e12) return 'Rp' + fmt(v / 1e12, 2) + ' T';
    if (a >= 1e9) return 'Rp' + fmt(v / 1e9, 2) + ' M';
    if (a >= 1e6) return 'Rp' + fmt(v / 1e6, 1) + ' jt';
    return 'Rp' + fmt(v, 0);
  }
  function dIso(iso) {
    var p = String(iso || '').slice(0, 10).split('-');
    return p.length === 3 ? (+p[2]) + ' ' + MON[+p[1] - 1] + ' ' + p[0] : '';
  }
  function mIso(iso) { var p = String(iso || '').split('-'); return p.length >= 2 ? MON[+p[1] - 1] + ' ' + p[0].slice(2) : ''; }
  function stamp(ts) {
    var t = typeof ts === 'number' ? ts : Date.parse(ts);
    if (!isFinite(t)) return '';
    var d = new Date(t + 7 * 3600 * 1000);   // jam dinding WIB
    return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ', ' +
      ('0' + d.getUTCHours()).slice(-2) + '.' + ('0' + d.getUTCMinutes()).slice(-2) + ' WIB';
  }
  function getJSON(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) { var e = new Error(url + ' → ' + r.status); e.status = r.status; throw e; }
      return r.json();
    });
  }
  function isAuthErr(e) { return e && (e.status === 401 || e.status === 402 || e.status === 403); }
  function home() { return window.EsHome || null; }
  function locked(key) { var h = home(); return h && h.isLocked ? !!h.isLocked(key) : false; }
  // Angka yang dihitung naik saat grafik tampil.
  function cnt(v, d, suf, pre) {
    return '<b class="sty-n" data-v="' + v + '" data-d="' + (d || 0) + '" data-s="' + esc(suf || '') + '" data-p="' + esc(pre || '') + '">' +
      esc((pre || '') + fmt(v, d || 0) + (suf || '')) + '</b>';
  }

  // ───────────── CSS ─────────────
  var CSS = [
    '.sty{position:fixed;inset:0;z-index:10050;background:var(--bg);color:var(--text);overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;opacity:0;transform:translateY(16px);transition:opacity .28s ease,transform .28s ease;font-family:inherit}',
    '.sty.open{opacity:1;transform:none}',
    '.sty[hidden]{display:none}',
    'html.sty-lock,html.sty-lock body{overflow:hidden}',
    '.sty-bgfx{position:fixed;inset:0;pointer-events:none;background:radial-gradient(60vmax 60vmax at 0% 0%,color-mix(in srgb,var(--accent) 16%,transparent),transparent 60%),radial-gradient(55vmax 55vmax at 100% 60%,color-mix(in srgb,var(--accent2) 14%,transparent),transparent 60%)}',
    '.sty-in{position:relative;max-width:980px;margin:0 auto}',
    /* Bilah atas */
    '.sty-top{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--card) 82%,transparent);-webkit-backdrop-filter:blur(14px) saturate(150%);backdrop-filter:blur(14px) saturate(150%);border-bottom:1px solid var(--border);padding:8px 12px 0}',
    '.sty-row{display:flex;align-items:center;gap:8px}',
    '.sty-ttl{flex:1;min-width:0;font-weight:800;font-size:14px;letter-spacing:.3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sty-ttl small{display:block;font-size:10.5px;font-weight:600;color:var(--text2);letter-spacing:0}',
    '.sty-x{width:36px;height:36px;border-radius:50%;border:1px solid var(--border);background:var(--card);color:var(--text2);font-size:18px;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex:none;cursor:pointer}',
    '.sty-x:hover{color:var(--accent);border-color:var(--accent)}',
    '.sty-tabs{display:flex;gap:4px;margin:8px 0 8px;overflow-x:auto;scrollbar-width:none}',
    '.sty-tabs::-webkit-scrollbar{display:none}',
    '.sty-tab{flex:1 0 auto;font-size:12px;font-weight:700;color:var(--text2);padding:6px 10px;border-radius:999px;border:1px solid var(--border);background:var(--card);white-space:nowrap;cursor:pointer}',
    '.sty-tab.on{background:var(--grad);color:#fff;border-color:transparent;box-shadow:0 4px 12px rgba(109,40,217,.25)}',
    '[data-theme="dark"] .sty-tab.on{color:#1a0f3c}',
    '.sty-tab .lk{font-size:10px;margin-left:3px}',
    '.sty-prog{height:3px;margin:0 -12px;background:var(--bg3)}',
    '.sty-prog i{display:block;height:100%;width:0;background:var(--grad);transition:width .1s linear}',
    /* Pembuka & penutup */
    '.sty-hero{min-height:calc(100vh - 100px);min-height:calc(100dvh - 100px);display:flex;flex-direction:column;justify-content:center;gap:14px;padding:28px 18px}',
    '.sty-kick{font-size:11px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;color:var(--accent)}',
    '.sty-h1{font-family:"DM Serif Display",Georgia,serif;font-weight:400;font-size:34px;line-height:1.12;background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}',
    '.sty-lead{font-size:15px;line-height:1.6;color:var(--text2)}',
    '.sty-plan{background:color-mix(in srgb,var(--card) 88%,transparent);border:1px solid var(--border);border-radius:var(--radius-lg,20px);padding:14px;box-shadow:var(--shadow-card)}',
    '.sty-plan h4{font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;margin-bottom:8px}',
    '.sty-plan ul{list-style:none;display:flex;flex-direction:column;gap:6px}',
    '.sty-plan li{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600}',
    '.sty-plan li span{margin-left:auto;font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px}',
    '.sty-ok{background:var(--green-bg);color:var(--green)}',
    '.sty-demo{background:var(--bg2);color:var(--text2)}',
    '.sty-plan p{margin-top:10px;font-size:11.5px;line-height:1.5;color:var(--text3)}',
    '.sty-hint{display:flex;flex-direction:column;align-items:center;gap:4px;margin-top:8px;font-size:12px;font-weight:700;color:var(--text2)}',
    '.sty-hint i{width:18px;height:18px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);animation:styBob 1.6s ease-in-out infinite}',
    '@keyframes styBob{0%,100%{transform:translateY(0) rotate(45deg)}50%{transform:translateY(6px) rotate(45deg)}}',
    /* Sampul bab */
    '.sty-cover{min-height:70vh;min-height:70dvh;display:flex;flex-direction:column;justify-content:center;gap:12px;padding:40px 18px 24px}',
    '.sty-chno{font-size:11px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;color:var(--text3)}',
    '.sty-ch h2{display:flex;align-items:center;gap:10px;font-size:30px;font-weight:800;line-height:1.15;letter-spacing:-.3px}',
    '.sty-ch h2 .ic{width:52px;height:52px;border-radius:16px;background:var(--grad);display:inline-flex;align-items:center;justify-content:center;font-size:26px;box-shadow:0 8px 24px rgba(109,40,217,.3);flex:none}',
    '.sty-badge{align-self:flex-start;font-size:11.5px;font-weight:700;padding:5px 11px;border-radius:999px}',
    '.sty-lockbox{border:1px dashed var(--border);border-radius:14px;padding:12px 14px;font-size:12.5px;line-height:1.55;color:var(--text2);background:color-mix(in srgb,var(--card) 70%,transparent)}',
    '.sty-lockbox a{color:var(--accent);font-weight:700}',
    '.sty-pick{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:var(--text2)}',
    '.sty-pick select{flex:1;min-width:0;max-width:240px;padding:8px 10px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text);font:inherit;font-weight:700}',
    '.sty-asof{font-size:11px;color:var(--text3);font-weight:600}',
    /* Adegan: panggung menempel + kartu langkah */
    '.sty-scene{position:relative;padding:0 12px}',
    '.sty-stage{position:sticky;top:var(--sty-top,96px);z-index:5;height:46vh;height:46dvh;min-height:250px;margin:0 -12px;padding:8px 12px 12px;background:linear-gradient(var(--bg) 82%,transparent)}',
    '.sty-board{position:relative;height:100%;border-radius:20px;border:1px solid var(--border);background:color-mix(in srgb,var(--card) 90%,transparent);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:var(--shadow-card-lg);overflow:hidden}',
    '.sty-viz{position:absolute;inset:0;padding:14px;display:flex;flex-direction:column;gap:8px;animation:styIn .45s ease both}',
    '@keyframes styIn{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}',
    '.sty-vt{font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:var(--text2);display:flex;gap:8px;align-items:center}',
    '.sty-vt em{margin-left:auto;font-style:normal;font-weight:700;letter-spacing:0;text-transform:none;color:var(--text3)}',
    '.sty-vb{flex:1;min-height:0;position:relative}',
    '.sty-ribbon{position:absolute;top:10px;right:-34px;z-index:3;transform:rotate(35deg);background:var(--accent3);color:#fff;font-size:10px;font-weight:800;letter-spacing:1.5px;padding:3px 40px;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.2)}',
    '.sty-ribbon+.sty-viz .sty-vt{padding-right:44px}',
    '.sty-steps{position:relative;z-index:1;padding:4vh 0 34vh}',
    '.sty-step{min-height:62vh;min-height:62dvh;display:flex;align-items:flex-start}',
    '.sty-card{width:100%;background:color-mix(in srgb,var(--card) 94%,transparent);border:1px solid var(--border);border-radius:18px;padding:16px;box-shadow:var(--shadow-card);font-size:14px;line-height:1.62;color:var(--text);opacity:.45;transform:scale(.98);transition:opacity .3s,transform .3s,border-color .3s}',
    '.sty-step.on .sty-card{opacity:1;transform:none;border-color:var(--accent)}',
    '.sty-card h3{font-size:16px;font-weight:800;line-height:1.3;margin-bottom:6px}',
    '.sty-card p+p{margin-top:8px}',
    '.sty-card b{font-weight:800}',
    '.sty-card .up{color:var(--green)}.sty-card .dn{color:var(--red)}',
    '.sty-tip{margin-top:10px;padding:9px 11px;border-radius:12px;background:var(--bg2);font-size:12.5px;color:var(--text2);line-height:1.5}',
    '.sty-tip b{color:var(--accent)}',
    '.sty-tag{display:inline-block;margin-bottom:8px;font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase;padding:2px 8px;border-radius:999px;background:var(--bg2);color:var(--accent3)}',
    '.sty-cta{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}',
    '.sty-btn{display:inline-flex;align-items:center;gap:6px;padding:10px 14px;border-radius:999px;font-size:13px;font-weight:800;background:var(--grad);color:#fff;box-shadow:0 6px 18px rgba(109,40,217,.25);text-decoration:none;border:0;cursor:pointer;font-family:inherit}',
    '[data-theme="dark"] .sty-btn{color:#1a0f3c}',
    '.sty-btn.ghost{background:var(--card);color:var(--accent);border:1px solid var(--border);box-shadow:none}',
    '.sty-load{padding:20px 4px;font-size:13px;color:var(--text2);text-align:center}',
    '.sty-load i{display:inline-block;width:14px;height:14px;border-radius:50%;border:2px solid var(--border);border-top-color:var(--accent);vertical-align:-2px;margin-right:6px;animation:stySpin .8s linear infinite}',
    '@keyframes stySpin{to{transform:rotate(360deg)}}',
    '.sty-end{min-height:80vh;min-height:80dvh;display:flex;flex-direction:column;justify-content:center;gap:14px;padding:40px 18px calc(40px + env(safe-area-inset-bottom))}',
    '.sty-end .grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}',
    '.sty-end .grid3 a{display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 6px;border-radius:16px;border:1px solid var(--border);background:var(--card);font-size:12px;font-weight:800;text-align:center}',
    '.sty-end .grid3 a span{font-size:24px}',
    '.sty-disc{font-size:11px;line-height:1.5;color:var(--text3)}',
    /* Komponen grafik */
    '.sty-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}',
    '.sty-fade{opacity:0;animation:styFade .6s ease .9s forwards}',
    '@keyframes styFade{to{opacity:1}}',
    '.sty-kpis{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}',
    '.sty-kpi{padding:10px;border-radius:14px;background:var(--bg2);border:1px solid var(--border2);min-width:0}',
    '.sty-kpi .l{font-size:10.5px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.6px}',
    '.sty-kpi .v{display:block;font-family:"IBM Plex Mono",monospace;font-size:20px;font-weight:600;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sty-kpi .s{font-size:10.5px;color:var(--text3);font-weight:600}',
    '.sty-kpi.big{grid-column:1/-1}',
    '.sty-kpi.big .v{font-size:30px}',
    '.sty-bars{display:flex;flex-direction:column;gap:8px;justify-content:center;height:100%}',
    '.sty-bar{display:grid;grid-template-columns:minmax(64px,34%) 1fr auto;align-items:center;gap:8px;font-size:11.5px;font-weight:700}',
    '.sty-bar .n{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--text)}',
    '.sty-bar .n small{display:block;font-size:10px;color:var(--text3);font-weight:600}',
    '.sty-bar .t{height:14px;border-radius:999px;background:var(--bg2);overflow:hidden;position:relative}',
    '.sty-bar .t i{position:absolute;top:0;bottom:0;left:0;width:0;border-radius:999px;background:var(--grad);transition:width 1s cubic-bezier(.2,.8,.2,1)}',
    '.sty-bar .t i.up{background:var(--green)}.sty-bar .t i.dn{background:var(--red)}',
    '.sty-bar .t.c i{left:50%}.sty-bar .t.c i.dn{left:auto;right:50%}',
    '.sty-bar .t.c:after{content:"";position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:var(--text3)}',
    '.sty-bar .v{font-family:"IBM Plex Mono",monospace;font-size:11.5px;min-width:52px;text-align:right}',
    '.sty-stack{display:flex;height:26px;border-radius:999px;overflow:hidden;background:var(--bg2)}',
    '.sty-stack i{display:block;height:100%;width:0;transition:width 1s cubic-bezier(.2,.8,.2,1)}',
    '.sty-leg{display:flex;gap:10px;flex-wrap:wrap;font-size:11.5px;font-weight:700;color:var(--text2)}',
    '.sty-leg span{display:inline-flex;align-items:center;gap:5px}',
    '.sty-leg i{width:10px;height:10px;border-radius:3px;display:inline-block}',
    '.sty-cols{display:flex;align-items:flex-end;gap:6px;height:100%;padding-top:16px}',
    '.sty-col{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px;height:100%;min-width:0}',
    '.sty-col i{display:block;width:100%;height:0;border-radius:8px 8px 3px 3px;background:var(--grad);transition:height 1s cubic-bezier(.2,.8,.2,1)}',
    '.sty-col i.dn{background:var(--red)}.sty-col i.hi{background:var(--green)}',
    '.sty-col b{font-family:"IBM Plex Mono",monospace;font-size:11px;font-weight:600}',
    '.sty-col span{font-size:10px;font-weight:700;color:var(--text2);text-align:center;line-height:1.2;min-height:24px}',
    '.sty-mini{font-size:11px;color:var(--text2);line-height:1.45}',
    '.sty-mini b{color:var(--text)}',
    '@media (min-width:760px){',
    '  .sty-scene{display:grid;grid-template-columns:1fr 1.15fr;gap:22px;padding:0 18px}',
    '  .sty-stage{order:2;height:calc(100vh - var(--sty-top,96px) - 28px);margin:0;padding:14px 0;background:none}',
    '  .sty-steps{order:1;padding:20vh 0 40vh}',
    '  .sty-step{min-height:80vh;align-items:center}',
    '  .sty-cover,.sty-hero,.sty-end{padding-left:28px;padding-right:28px}',
    '}',
    '@media (prefers-reduced-motion:reduce){.sty,.sty-viz,.sty-fade,.sty-bar .t i,.sty-stack i,.sty-col i,.sty-card,.sty-hint i{animation:none!important;transition:none!important;opacity:1}}'
  ].join('\n');

  // ───────────── Komponen grafik (HTML/SVG) ─────────────
  function vizBox(title, sub, body) {
    return '<div class="sty-vt">' + esc(title) + (sub ? '<em>' + esc(sub) + '</em>' : '') + '</div><div class="sty-vb">' + body + '</div>';
  }
  // Grafik garis: pts = [{x:label, v:nilai}], opsi: ref (garis datar), ref2 (seri kedua), color
  function lineSvg(pts, o) {
    o = o || {};
    var W = 320, H = 170, pl = 6, pr = 46, pt = 12, pb = 20;
    if (!pts || pts.length < 2) return '<div class="sty-load">Data grafik belum cukup.</div>';
    var vals = pts.map(function (p) { return p.v; });
    if (o.ser2) o.ser2.forEach(function (p) { vals.push(p.v); });
    if (o.ref != null) vals.push(o.ref);
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    if (mx === mn) { mx += 1; mn -= 1; }
    var pad = (mx - mn) * 0.08; mn -= pad; mx += pad;
    var X = function (i, n) { return pl + (i / ((n || pts.length) - 1)) * (W - pl - pr); };
    var Y = function (v) { return pt + (1 - (v - mn) / (mx - mn)) * (H - pt - pb); };
    function path(arr) { return arr.map(function (p, i) { return (i ? 'L' : 'M') + X(i, arr.length).toFixed(1) + ' ' + Y(p.v).toFixed(1); }).join(' '); }
    var col = o.color || 'var(--accent)';
    var d = path(pts), last = pts[pts.length - 1];
    var area = d + ' L' + X(pts.length - 1).toFixed(1) + ' ' + (H - pb) + ' L' + pl + ' ' + (H - pb) + ' Z';
    var gid = 'g' + Math.random().toString(36).slice(2, 8), cid = 'c' + gid;
    var s = '<svg class="sty-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + col + '" stop-opacity=".32"/><stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient>' +
      '<clipPath id="' + cid + '"><rect x="0" y="0" height="' + H + '" width="' + (REDUCE ? W : 0) + '">' +
      (REDUCE ? '' : '<animate attributeName="width" from="0" to="' + W + '" dur="1.3s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines=".25 .8 .25 1"/>') +
      '</rect></clipPath></defs>';
    [0.25, 0.5, 0.75].forEach(function (f) { var y = pt + f * (H - pt - pb); s += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" stroke="var(--border2)" stroke-width="1" vector-effect="non-scaling-stroke"/>'; });
    if (o.zero != null) { var yz = Y(o.zero); s += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + yz + '" y2="' + yz + '" stroke="var(--text3)" stroke-dasharray="3 3" stroke-width="1" vector-effect="non-scaling-stroke"/>'; }
    s += '<g clip-path="url(#' + cid + ')"><path d="' + area + '" fill="url(#' + gid + ')"/>';
    if (o.ser2) s += '<path d="' + path(o.ser2) + '" fill="none" stroke="var(--text3)" stroke-width="2" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>';
    s += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></g>';
    if (o.ref != null) { var yr = Y(o.ref); s += '<line class="sty-fade" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + yr + '" y2="' + yr + '" stroke="var(--accent3)" stroke-dasharray="5 4" stroke-width="1.5" vector-effect="non-scaling-stroke"/>'; }
    s += '</svg>';
    // Label (HTML, supaya teks tidak ikut melar)
    var lab = '';
    function yl(v, txt, c) { lab += '<span style="position:absolute;right:0;top:' + (Y(v) / H * 100).toFixed(1) + '%;transform:translateY(-50%);font:600 10px \'IBM Plex Mono\',monospace;color:' + (c || 'var(--text3)') + ';background:var(--card);padding:0 3px;border-radius:4px">' + esc(txt) + '</span>'; }
    var f = o.fmt || function (v) { return fmt(v, 0); };
    yl(Math.max.apply(null, pts.map(function (p) { return p.v; })), f(Math.max.apply(null, pts.map(function (p) { return p.v; }))));
    yl(Math.min.apply(null, pts.map(function (p) { return p.v; })), f(Math.min.apply(null, pts.map(function (p) { return p.v; }))));
    if (o.ref != null) yl(o.ref, o.refLabel || f(o.ref), 'var(--accent3)');
    lab += '<span class="sty-fade" style="position:absolute;left:' + (X(pts.length - 1) / W * 100).toFixed(1) + '%;top:' + (Y(last.v) / H * 100).toFixed(1) + '%;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:' + col + ';box-shadow:0 0 0 4px color-mix(in srgb,' + col + ' 25%,transparent)"></span>';
    lab += '<span style="position:absolute;left:0;bottom:0;font-size:10px;font-weight:600;color:var(--text3)">' + esc(pts[0].x) + '</span>' +
      '<span style="position:absolute;right:' + (pr / W * 100).toFixed(1) + '%;bottom:0;font-size:10px;font-weight:600;color:var(--text3)">' + esc(last.x) + '</span>';
    return s + lab;
  }
  function kpis(items) {
    return '<div class="sty-kpis">' + items.map(function (k) {
      return '<div class="sty-kpi' + (k.big ? ' big' : '') + '"><div class="l">' + esc(k.l) + '</div><span class="v ' + (k.c || '') + '">' + k.v + '</span>' + (k.s ? '<div class="s">' + k.s + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }
  // Batang horizontal: items [{n, sub, v, w(0..1), c}], center=true → batang dua arah dari tengah
  function bars(items, center) {
    return '<div class="sty-bars">' + items.map(function (b) {
      var w = Math.max(0, Math.min(1, b.w)) * (center ? 50 : 100);
      return '<div class="sty-bar"><div class="n">' + esc(b.n) + (b.sub ? '<small>' + esc(b.sub) + '</small>' : '') + '</div>' +
        '<div class="t' + (center ? ' c' : '') + '"><i class="' + (b.c || '') + '" data-w="' + w.toFixed(1) + '%"></i></div><div class="v ' + (b.vc || '') + '">' + b.v + '</div></div>';
    }).join('') + '</div>';
  }
  function stack(parts) {
    var tot = parts.reduce(function (t, p) { return t + p.v; }, 0) || 1;
    return '<div class="sty-stack">' + parts.map(function (p) { return '<i style="background:' + p.col + '" data-w="' + (p.v / tot * 100).toFixed(2) + '%"></i>'; }).join('') + '</div>' +
      '<div class="sty-leg" style="margin-top:8px">' + parts.map(function (p) { return '<span><i style="background:' + p.col + '"></i>' + esc(p.l) + ' ' + fmt(p.v, 0) + ' (' + fmt(p.v / tot * 100, 0) + '%)</span>'; }).join('') + '</div>';
  }
  function cols(items) {
    var mx = Math.max.apply(null, items.map(function (c) { return Math.abs(c.v); }).concat([1]));
    return '<div class="sty-cols">' + items.map(function (c) {
      return '<div class="sty-col"><b>' + esc(c.t != null ? c.t : fmt(c.v, 0)) + '</b><i class="' + (c.c || '') + '" data-h="' + (Math.abs(c.v) / mx * 78).toFixed(1) + '%"></i><span>' + esc(c.l) + '</span></div>';
    }).join('') + '</div>';
  }
  function donut(parts, center) {
    var tot = parts.reduce(function (t, p) { return t + p.v; }, 0) || 1, R = 15.915, off = 25, s = '';
    parts.forEach(function (p) {
      var f = p.v / tot * 100;
      s += '<circle cx="21" cy="21" r="' + R + '" fill="none" stroke="' + p.col + '" stroke-width="6" stroke-dasharray="' + f.toFixed(2) + ' ' + (100 - f).toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '"/>';
      off -= f;
    });
    return '<div style="display:flex;align-items:center;gap:14px;height:100%">' +
      '<div style="position:relative;width:46%;max-width:170px;aspect-ratio:1;flex:none"><svg viewBox="0 0 42 42" style="width:100%;height:100%;transform:rotate(0)" class="sty-fadein"><circle cx="21" cy="21" r="' + R + '" fill="none" stroke="var(--bg2)" stroke-width="6"/>' + s + '</svg>' +
      '<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">' + center + '</div></div>' +
      '<div class="sty-leg" style="flex-direction:column;gap:8px">' + parts.map(function (p) { return '<span><i style="background:' + p.col + '"></i>' + esc(p.l) + '<b style="margin-left:4px;color:var(--text)">' + esc(p.t || fmt(p.v, 0)) + '</b></span>'; }).join('') + '</div></div>';
  }
  // Rentang min–max dengan penanda harga sekarang (dan target opsional)
  function rangeViz(lo, hi, marks) {
    var span = hi - lo || 1;
    var h = '<div style="position:relative;height:100%;display:flex;flex-direction:column;justify-content:center;gap:62px;padding:0 6px">' +
      '<div style="position:relative;height:12px;border-radius:999px;background:linear-gradient(90deg,var(--red),#9ca3af,var(--green))">';
    marks.forEach(function (m, i) {
      var x = Math.max(0, Math.min(100, (m.v - lo) / span * 100));
      var up = i % 2 === 0;
      h += '<div class="sty-fade" style="position:absolute;left:' + x.toFixed(1) + '%;top:50%;transform:translate(-50%,-50%);width:18px;height:18px;border-radius:50%;background:var(--card);border:3px solid ' + (m.col || 'var(--accent)') + ';animation-delay:' + (0.2 + i * 0.25) + 's"></div>' +
        '<div class="sty-fade" style="position:absolute;left:' + x.toFixed(1) + '%;' + (up ? 'bottom:22px' : 'top:22px') + ';transform:translateX(-' + (x > 75 ? 90 : x < 25 ? 10 : 50) + '%);white-space:nowrap;font-size:11px;font-weight:800;color:' + (m.col || 'var(--accent)') + ';animation-delay:' + (0.3 + i * 0.25) + 's">' + esc(m.l) + '<br><span style="font-family:\'IBM Plex Mono\',monospace;color:var(--text)">' + esc(m.t) + '</span></div>';
    });
    h += '</div><div style="display:flex;justify-content:space-between;font-size:10.5px;font-weight:700;color:var(--text2)"><span>' + esc(marks.lo || '') + '</span><span>' + esc(marks.hi || '') + '</span></div></div>';
    return h;
  }

  // ───────────── Data contoh (bab terkunci) — angka bulat buatan, BUKAN data asli ─────────────
  function sampleSeries(n, start, drift, wave, labelFn) {
    var out = [], v = start;
    for (var i = 0; i < n; i++) { v = v * (1 + drift + Math.sin(i / 3.2) * wave); out.push({ x: labelFn(i), v: Math.round(v) }); }
    return out;
  }
  function sampleMonths(n) { return function (i) { var m = (i % 12); return MON[m] + ' ' + (20 + Math.floor(i / 12)); }; }
  var SAMPLE_DASH = {
    real: false, asof: '',
    ihsg: { px: 7000, today: 0.5, ytd: 4.0, yoy: 6.0, series: sampleSeries(60, 6000, 0.003, 0.02, sampleMonths(60)) },
    s: { code: 'ABCD', name: 'Contoh Emiten Tbk.', sector: 'Contoh', px: 1000, today: 1.0, ytd: 8.0, yoy: 12.0, avgA: 10.0, stdA: 25.0, max: 1400, maxD: '', min: 700, minD: '', beta: 1.1 },
    cons: { total: 20, buy: 14, neutral: 5, sell: 1, target: 1200, high: 1500, low: 900, upside: 20.0,
      recent: [{ firm: 'Sekuritas A', tp: 1250, sugg: 'BUY' }, { firm: 'Sekuritas B', tp: 1150, sugg: 'BUY' }, { firm: 'Sekuritas C', tp: 1000, sugg: 'NEUTRAL' }, { firm: 'Sekuritas D', tp: 1350, sugg: 'BUY' }, { firm: 'Sekuritas E', tp: 900, sugg: 'SELL' }] },
    watch: { n: 10, top: [{ code: 'AAAA', chg: 3.0 }, { code: 'BBBB', chg: 2.0 }, { code: 'CCCC', chg: 1.0 }, { code: 'DDDD', chg: -1.0 }, { code: 'EEEE', chg: -2.0 }], up: 6, dn: 4 },
    sim: { months: 60, monthly: 1e6, invested: 60e6, value: 72e6, ret: 20.0, series: sampleSeries(60, 1e6, 0, 0, sampleMonths(60)).map(function (p, i) { return { x: p.x, v: (i + 1) * 1e6 * (1 + 0.2 * i / 59 + Math.sin(i / 4) * 0.04) }; }), inv: sampleSeries(60, 1, 0, 0, sampleMonths(60)).map(function (p, i) { return { x: p.x, v: (i + 1) * 1e6 }; }) },
    picks: []
  };
  // Harga contoh = titik terakhir grafik contoh, supaya teks dan grafik cocok.
  SAMPLE_DASH.ihsg.px = SAMPLE_DASH.ihsg.series[SAMPLE_DASH.ihsg.series.length - 1].v;
  (function (sm) { sm.value = sm.series[sm.series.length - 1].v; sm.ret = (sm.value / sm.invested - 1) * 100; })(SAMPLE_DASH.sim);
  var SAMPLE_VAL = {
    real: false, asof: '', count: 900, applicable: 850, finLatest: 'Q3', finCnt: 800,
    buckets: [{ l: '< −20%', v: 120 }, { l: '−20–0%', v: 150 }, { l: '0–20%', v: 160 }, { l: '20–50%', v: 170 }, { l: '50–100%', v: 140 }, { l: '> 100%', v: 110 }],
    up20: 420, rf: 6.5, erp: 7.5, tg: 3.5, years: 5, blend: { pbv: 50, per: 40, psr: 10 },
    f: { code: 'ABCD', px: 1000, pot: 60.0, coe: 13.0, beta: 1.1, dy: 4.0, mos: 35.0, sub: { pbv: 1550, per: 1700, psr: 1500 }, targets: [1120, 1240, 1360, 1480, 1600] },
    topWl: true, extreme: 40,
    top: [{ code: 'AAAA', pot: 300 }, { code: 'BBBB', pot: 250 }, { code: 'CCCC', pot: 200 }, { code: 'DDDD', pot: 180 }, { code: 'EEEE', pot: 150 }]
  };
  var SAMPLE_TRK = {
    real: false, asof: '', since: '', closed: 1000, open: 100, pending: 20, missed: 50, wins: 450, losses: 550, winrate: 45.0, pf: 1.2, avg: 0.3,
    best: 40, worst: -20, tp1: 450, tp2: 150, sl: 550, net: 300,
    equity: sampleSeries(20, 100, 0.01, 0.06, function (i) { return (i + 1) + ' Des'; }).map(function (p) { return { x: p.x, v: p.v - 100 }; }),
    safety: [{ level: 'TP1', ratio: 40, exp: 0.8, hit: 450, miss: 550 }, { level: 'TP2', ratio: 20, exp: 0.6, hit: 150, miss: 850 }],
    brackets: [{ name: 'STRONG', trades: 100, winrate: 55 }, { name: 'MODERATE', trades: 500, winrate: 45 }, { name: 'WEAK', trades: 400, winrate: 40 }],
    firms: [{ name: 'Sekuritas A', trades: 300, winrate: 60, net: 400 }, { name: 'Sekuritas B', trades: 250, winrate: 55, net: 300 }, { name: 'Sekuritas C', trades: 200, winrate: 50, net: 200 }, { name: 'Sekuritas D', trades: 150, winrate: 48, net: 120 }, { name: 'Sekuritas E', trades: 100, winrate: 45, net: 80 }],
    bias: { bull: 60, bear: 40, count: 100 }, floating: 1.0,
    openTop: [{ t: 'AAAA', f: 'Sekuritas A', e: 1000, tp1: 1100, sl: 950, lp: 1080, fp: 8.0 }, { t: 'BBBB', f: 'Sekuritas B', e: 500, tp1: 560, sl: 470, lp: 530, fp: 6.0 }, { t: 'CCCC', f: 'Sekuritas C', e: 2000, tp1: 2200, sl: 1900, lp: 2080, fp: 4.0 }]
  };

  // ───────────── Model dari data asli ─────────────
  function dashPicks(d) {
    var st = d.stats || {}, cs = d.consensus_summary || {};
    var wl = Array.isArray(d.watchlist) ? d.watchlist : [];
    var out = [];
    wl.forEach(function (c) { if (st[c] && cs[c] && out.indexOf(c) < 0) out.push(c); });
    Object.keys(cs).forEach(function (c) { if (st[c] && out.indexOf(c) < 0) out.push(c); });
    return out;
  }
  function buildDash(d, code) {
    var st = d.stats || {}, live = d.live || {}, ph = Array.isArray(d.price_history) ? d.price_history : [];
    var info = d.stock_info || {}, cs = d.consensus_summary || {}, slim = d.consensus_slim || {};
    var picks = dashPicks(d);
    if (!code || !st[code]) code = picks.indexOf('BBCA') >= 0 ? 'BBCA' : picks[0];
    var I = st.IHSG || {}, S = st[code] || {}, L = live[code] || {};
    var ihsgPx = num(live.IHSG && live.IHSG.price) || num(I.current);
    function pct100(f) { return num(f) == null ? null : f * 100; }
    var ihsgSeries = ph.slice(-60).filter(function (r) { return num(r.IHSG); }).map(function (r) { return { x: mIso(r.date), v: +r.IHSG }; });
    var px = num(L.price) || num(S.current);
    var C = cs[code] || {};
    var recent = (slim[code] || []).filter(function (r) { return num(r.target_price); }).slice(0, 6)
      .map(function (r) { return { firm: r.firm, tp: +r.target_price, sugg: String(r.suggestion || '').toUpperCase(), date: r.date }; });
    // Watchlist: perubahan hari ini
    var wl = (Array.isArray(d.watchlist) ? d.watchlist : []).map(function (c) {
      var x = live[c], s2 = st[c];
      var f = x && num(x.change_pct) != null ? +x.change_pct : (s2 && num(s2.change_pct_live) != null ? +s2.change_pct_live : null);
      return f == null ? null : { code: c, chg: f * 100 };
    }).filter(Boolean).sort(function (a, b) { return b.chg - a.chg; });
    var top = wl.length > 6 ? wl.slice(0, 3).concat(wl.slice(-3)) : wl;
    // Simulasi menabung: Rp1 jt tiap awal bulan, 60 bulan terakhir, harga bulanan price_history.
    var rows = ph.filter(function (r) { return num(r[code]) && +r[code] > 0; }).slice(-60);
    var units = 0, inv = 0, simS = [], invS = [], monthly = 1e6;
    rows.forEach(function (r) {
      units += monthly / +r[code]; inv += monthly;
      simS.push({ x: mIso(r.date), v: units * +r[code] }); invS.push({ x: mIso(r.date), v: inv });
    });
    var lastPx = px || (rows.length ? +rows[rows.length - 1][code] : 0);
    var value = units * lastPx;
    if (simS.length) simS[simS.length - 1].v = value;
    return {
      real: true, asof: d._meta && d._meta.generated_at, picks: picks, code: code,
      ihsg: { px: ihsgPx, today: pct100(I.change_pct_live), ytd: pct100(I.ytd), yoy: pct100(I.yoy), series: ihsgSeries },
      s: { code: code, name: (info[code] && info[code].name) || code, sector: info[code] && info[code].sector, px: px,
        today: pct100(num(L.change_pct) != null ? L.change_pct : S.change_pct_live), ytd: pct100(S.ytd), yoy: pct100(S.yoy),
        avgA: pct100(S.avg_annual), stdA: pct100(S.std_annual), max: num(S.max), maxD: S.max_date, min: num(S.min), minD: S.min_date, beta: num(S.beta) },
      cons: { total: +C.total || 0, buy: +C.buy || 0, neutral: +C.neutral || 0, sell: +C.sell || 0, target: num(C.target), high: num(C.high), low: num(C.low),
        upside: num(C.target) && px ? (C.target / px - 1) * 100 : null, recent: recent },
      watch: { n: wl.length, top: top, up: wl.filter(function (x) { return x.chg > 0; }).length, dn: wl.filter(function (x) { return x.chg < 0; }).length },
      sim: { months: rows.length, monthly: monthly, invested: inv, value: value, ret: inv ? (value / inv - 1) * 100 : null, series: simS, inv: invS }
    };
  }
  function buildVal(ix, one, code) {
    var list = ix.stocks || [];
    var ap = list.filter(function (s) { return s.applicable && num(s.potential_pct) != null; });
    var edges = [-Infinity, -20, 0, 20, 50, 100, Infinity], labels = ['< −20%', '−20–0%', '0–20%', '20–50%', '50–100%', '> 100%'];
    var buckets = labels.map(function (l) { return { l: l, v: 0 }; });
    ap.forEach(function (s) { var p = +s.potential_pct; for (var i = 0; i < 6; i++) if (p >= edges[i] && p < edges[i + 1]) { buckets[i].v++; break; } });
    var fq = {}; list.forEach(function (s) { if (s.fin_latest) fq[s.fin_latest] = (fq[s.fin_latest] || 0) + 1; });
    var fl = Object.keys(fq).sort(function (a, b) { return fq[b] - fq[a]; })[0];
    var A = ix.assumptions || {}, bw = A.blend_weights || {};
    var f = null;
    var v = one && one.valuation, fy = v && v.five_year;
    if (fy && fy.applicable) {
      var sm = fy.submodels || {};
      f = { code: code, px: num(fy.last_price) || num(v.last_price), pot: num(fy.potential_pct), coe: v.wacc && num(v.wacc.cost_of_equity) != null ? v.wacc.cost_of_equity * 100 : null,
        beta: v.wacc && num(v.wacc.beta), dy: num(fy.dividend_yield) != null ? fy.dividend_yield * 100 : null, mos: num(fy.margin_of_safety) != null ? fy.margin_of_safety * 100 : null,
        sub: { pbv: sm.pbv && sm.pbv.applicable ? num(sm.pbv.target_5y) : null, per: sm.per && sm.per.applicable ? num(sm.per.target_5y) : null, psr: sm.psr && sm.psr.applicable ? num(sm.psr.target_5y) : null },
        targets: (fy.price_targets || []).map(function (t) { return num(t.target_price); }).filter(function (x) { return x != null; }) };
    }
    var wl = (ST.raw && Array.isArray(ST.raw.watchlist)) ? ST.raw.watchlist : [];
    var inWl = ap.filter(function (s) { return wl.indexOf(s.code) >= 0; });
    var pool = inWl.length >= 5 ? inWl : ap.filter(function (s) { return s.potential_pct <= 300; });
    var top = pool.slice().sort(function (a, b) { return b.potential_pct - a.potential_pct; }).slice(0, 5).map(function (s) { return { code: s.code, pot: +s.potential_pct, name: s.name }; });
    var extreme = ap.filter(function (s) { return s.potential_pct > 300; }).length;
    return {
      real: true, asof: ix.generated_at, count: list.length, applicable: ap.length, finLatest: fl || '', finCnt: fl ? fq[fl] : 0,
      buckets: buckets, up20: ap.filter(function (s) { return s.potential_pct > 20; }).length,
      rf: num(A.risk_free) != null ? A.risk_free * 100 : null, erp: num(A.equity_risk_premium) != null ? A.equity_risk_premium * 100 : null,
      tg: num(A.terminal_growth) != null ? A.terminal_growth * 100 : null, years: A.projection_years || 5,
      blend: { pbv: (bw.pbv || 0) * 100, per: (bw.per || 0) * 100, psr: (bw.psr || 0) * 100 }, f: f, top: top, topWl: inWl.length >= 5, extreme: extreme
    };
  }
  function buildTrk(t) {
    var open = (t.openList || []).filter(function (x) { return num(x.floatingPct) != null; }).sort(function (a, b) { return b.floatingPct - a.floatingPct; }).slice(0, 3);
    var mb = t.marketBias || {};
    return {
      real: true, asof: t.updatedAt, since: t.since, closed: +t.totalClosed || 0, open: +t.open || 0, pending: +t.pendingCount || 0, missed: +t.missedCount || 0,
      wins: +t.wins || 0, losses: +t.losses || 0, winrate: num(t.winrate), pf: num(t.profitFactor), avg: num(t.avgReturn), best: num(t.bestPct), worst: num(t.worstPct),
      tp1: (t.tpCounts && +t.tpCounts.TP1) || 0, tp2: (t.tpCounts && +t.tpCounts.TP2) || 0, sl: +t.slCount || 0, net: num(t.netReturn),
      equity: (t.dailyEquity || []).map(function (e) { return { x: dIso(e.date).replace(/ \d{4}$/, ''), v: +e.cumulative }; }),
      safety: (t.safetyNet || []).map(function (s) { return { level: s.level, ratio: +s.safetyRatio, exp: +s.expectancy, hit: +s.hit, miss: +s.miss }; }),
      brackets: (t.scoreBrackets || []).map(function (b) { return { name: String(b.name || '').replace(/\s*\(.*\)/, ''), range: (String(b.name).match(/\((.*)\)/) || [])[1], trades: +b.trades, winrate: +b.winrate }; }),
      firms: (t.topFirms || []).slice(0, 5).map(function (f) { return { name: f.name, trades: +f.trades, winrate: +f.winrate, net: +f.net }; }),
      bias: { bull: +mb.bullish || 0, bear: +mb.bearish || 0, count: +mb.count || 0, win: mb.sample === 'recent_30d' ? '30d' : '48h' }, floating: num(t.openFloatingPct),
      openTop: open.map(function (x) { return { t: x.ticker, f: x.firm, e: x.entry, tp1: x.tp1, sl: x.sl, lp: x.lastPrice, fp: x.floatingPct }; })
    };
  }

  // ───────────── Isi bab: langkah = { t: judul, h: teks(m), v: grafik(m) } ─────────────
  function now(m) { return m.real ? 'Saat ini' : 'Contohnya'; }
  function shortFirm(n) { return String(n || '').replace(/^PT\.?\s+/i, '').replace(/\s+(Sekuritas|Securities)\s+Indonesia$/i, ' $1').replace(/\s+Tbk\.?$/i, ''); }

  var CH_DASH = {
    id: 'dashboard', no: 'Bab 1', ico: '📊', title: 'Dashboard', lk: 'dashboard', go: '/dashboard#go=dashboard',
    lead: 'Pusat data harga: kondisi IHSG, statistik tiap saham, pendapat analis, watchlist, sampai simulasi menabung saham.',
    steps: [
      { t: 'Mulai dari IHSG', v: function (m) {
          var I = m.ihsg;
          return vizBox('IHSG · 5 tahun (bulanan)', I.px ? fmt(I.px, 2) : '', lineSvg(I.series, { fmt: function (v) { return fmt(v, 0); } }));
        }, h: function (m) {
          var I = m.ihsg;
          return '<p>IHSG adalah indeks gabungan seluruh saham di BEI, jadi ini "suhu" pasar secara umum. ' + now(m) + ' IHSG di <b>' + (I.px ? fmt(I.px, 2) : '–') + '</b>' +
            (I.today != null ? ', <b class="' + cls(I.today) + '">' + pc(I.today, 2) + '</b> hari ini' : '') + '.</p>' +
            '<p>Sejak awal tahun (YTD) <b class="' + cls(I.ytd) + '">' + pc(I.ytd) + '</b>, dan dalam setahun terakhir <b class="' + cls(I.yoy) + '">' + pc(I.yoy) + '</b>.</p>' +
            '<div class="sty-tip">Grafik pergerakan tiap saham ada di sub-menu <b>Grafik Harga</b> pada Dashboard.</div>';
        } },
      { t: 'Statistik deskriptif: karakter sebuah saham', v: function (m) {
          var s = m.s;
          return vizBox(s.code + ' · statistik', s.sector || '', kpis([
            { l: 'Harga', v: s.px ? fmt(s.px, 0) : '–', s: s.today != null ? '<span class="' + cls(s.today) + '">' + pc(s.today, 2) + ' hari ini</span>' : '', big: true },
            { l: 'Return rata-rata / thn', v: cnt(s.avgA || 0, 1, '%'), c: cls(s.avgA) },
            { l: 'Volatilitas / thn', v: cnt(s.stdA || 0, 1, '%') },
            { l: 'YTD', v: pc(s.ytd), c: cls(s.ytd) },
            { l: 'Beta', v: s.beta != null ? fmt(s.beta, 2) : '–', s: 'vs IHSG' }
          ]));
        }, h: function (m) {
          var s = m.s;
          return '<p>Tiap saham punya "kepribadian". Dashboard menghitungnya dari riwayat harga bulanan. ' + now(m) + ', <b>' + esc(s.code) + '</b> (' + esc(s.name) + '):</p>' +
            '<p>Return rata-rata <b class="' + cls(s.avgA) + '">' + pc(s.avgA) + '</b> per tahun dengan volatilitas <b>' + pc(s.stdA).replace('+', '') + '</b>. Volatilitas adalah seberapa jauh harga biasanya berayun dari rata-ratanya: makin besar, makin naik-turun.</p>' +
            (s.beta != null ? '<p>Beta <b>' + fmt(s.beta, 2) + '</b> artinya bila IHSG bergerak 1%, saham ini rata-rata bergerak sekitar ' + fmt(s.beta, 2) + '%.</p>' : '');
        } },
      { t: 'Posisi harga di antara titik tertinggi & terendah', v: function (m) {
          var s = m.s;
          if (s.min == null || s.max == null || !s.px) return vizBox('Rentang harga', '', '<div class="sty-load">Data rentang tidak tersedia.</div>');
          var marks = [{ v: s.px, l: 'Sekarang', t: fmt(s.px, 0), col: 'var(--accent)' }];
          if (m.cons.target) marks.push({ v: Math.min(Math.max(m.cons.target, s.min), s.max), l: 'Target analis', t: fmt(m.cons.target, 0), col: 'var(--accent3)' });
          marks.lo = 'Terendah ' + fmt(s.min, 0) + (s.minD ? ' · ' + mIso(s.minD) : '');
          marks.hi = 'Tertinggi ' + fmt(s.max, 0) + (s.maxD ? ' · ' + mIso(s.maxD) : '');
          return vizBox(s.code + ' · rentang historis', '', rangeViz(s.min, s.max, marks));
        }, h: function (m) {
          var s = m.s;
          var fromMax = s.max && s.px ? (s.px / s.max - 1) * 100 : null;
          return '<p>Riwayat harga bulanan <b>' + esc(s.code) + '</b> mencatat titik tertinggi <b>' + (s.max != null ? fmt(s.max, 0) : '–') + '</b>' + (s.maxD ? ' (' + mIso(s.maxD) + ')' : '') +
            ' dan terendah <b>' + (s.min != null ? fmt(s.min, 0) : '–') + '</b>' + (s.minD ? ' (' + mIso(s.minD) + ')' : '') + '.</p>' +
            (fromMax != null ? '<p>Harga sekarang <b class="' + cls(fromMax) + '">' + pc(fromMax) + '</b> dari puncaknya. Ini membantu melihat apakah saham sedang dekat pucuk atau sudah jauh terkoreksi.</p>' : '');
        } },
      { t: 'Apa kata analis?', v: function (m) {
          var c = m.cons;
          if (!c.total) return vizBox('Rekomendasi analis', '', '<div class="sty-load">Belum ada rekomendasi analis untuk saham ini.</div>');
          return vizBox(m.s.code + ' · rekomendasi', c.total + ' laporan',
            '<div style="display:flex;flex-direction:column;justify-content:center;gap:16px;height:100%">' +
            stack([{ l: 'Buy', v: c.buy, col: 'var(--green)' }, { l: 'Neutral', v: c.neutral, col: '#9ca3af' }, { l: 'Sell', v: c.sell, col: 'var(--red)' }]) +
            kpis([{ l: 'Target rata-rata', v: c.target ? fmt(c.target, 0) : '–', s: c.upside != null ? '<span class="' + cls(c.upside) + '">' + pc(c.upside) + ' dari harga</span>' : '' },
              { l: 'Rentang target', v: (c.low ? fmt(c.low, 0) : '–') + '–' + (c.high ? fmt(c.high, 0) : '–'), s: 'terendah – tertinggi' }]) + '</div>');
        }, h: function (m) {
          var c = m.cons;
          if (!c.total) return '<p>Dashboard juga merangkum rekomendasi sekuritas. Saham ini belum punya laporan analis; pilih saham lain di atas bab ini.</p>';
          var buyPct = c.total ? c.buy / c.total * 100 : 0;
          return '<p>Dashboard merangkum laporan riset sekuritas. Untuk <b>' + esc(m.s.code) + '</b> ada <b>' + fmt(c.total, 0) + '</b> laporan: <b class="up">' + fmt(buyPct, 0) + '% Buy</b>, ' + fmt(c.neutral, 0) + ' Neutral, ' + fmt(c.sell, 0) + ' Sell.</p>' +
            '<p>Target harga rata-rata <b>' + (c.target ? fmt(c.target, 0) : '–') + '</b>' + (c.upside != null ? ', atau <b class="' + cls(c.upside) + '">' + pc(c.upside) + '</b> dari harga sekarang' : '') + '.</p>' +
            '<div class="sty-tip">Konsensus bukan jaminan. Lihat juga <b>rentang</b> target: rentang lebar berarti analis tidak sepakat.</div>';
        } },
      { t: 'Price Target per sekuritas', v: function (m) {
          var r = m.cons.recent, px = m.s.px;
          if (!r.length || !px) return vizBox('Price target terbaru', '', '<div class="sty-load">Belum ada price target.</div>');
          var mx = Math.max.apply(null, r.map(function (x) { return Math.abs(x.tp / px - 1); }).concat([0.05]));
          return vizBox('Price target terbaru vs harga', 'harga ' + fmt(px, 0), bars(r.map(function (x) {
            var u = (x.tp / px - 1) * 100;
            return { n: shortFirm(x.firm), sub: x.sugg + (x.date ? ' · ' + dIso(x.date) : ''), w: Math.abs(u / 100) / mx, c: u >= 0 ? 'up' : 'dn', v: fmt(x.tp, 0), vc: cls(u) };
          }), true));
        }, h: function (m) {
          var r = m.cons.recent;
          if (!r.length) return '<p>Menu <b>Price Target</b> menampilkan target tiap sekuritas. Saham ini belum punya data target.</p>';
          var hi = r.slice().sort(function (a, b) { return b.tp - a.tp; })[0];
          return '<p>Di menu <b>Price Target</b>, tiap target ditampilkan terpisah, lengkap dengan tanggal laporannya. Batang ke kanan berarti target di atas harga sekarang, ke kiri di bawahnya.</p>' +
            '<p>Dari ' + r.length + ' laporan terbaru, target tertinggi datang dari <b>' + esc(shortFirm(hi.firm)) + '</b> di <b>' + fmt(hi.tp, 0) + '</b>.</p>' +
            '<div class="sty-tip">Laporan lama bisa sudah basi. Prioritaskan target yang <b>tanggalnya paling baru</b>.</div>';
        } },
      { t: 'Watchlist: pantau banyak saham sekaligus', v: function (m) {
          var w = m.watch;
          if (!w.top.length) return vizBox('Watchlist hari ini', '', '<div class="sty-load">Data watchlist belum tersedia.</div>');
          var mx = Math.max.apply(null, w.top.map(function (x) { return Math.abs(x.chg); }).concat([0.5]));
          return vizBox('Watchlist · naik & turun hari ini', w.up + ' naik · ' + w.dn + ' turun', bars(w.top.map(function (x) {
            return { n: x.code, w: Math.abs(x.chg) / mx, c: x.chg >= 0 ? 'up' : 'dn', v: pc(x.chg, 2), vc: cls(x.chg) };
          }), true));
        }, h: function (m) {
          var w = m.watch;
          return '<p><b>Watchlist</b> berisi ' + fmt(w.n, 0) + ' saham pilihan yang dipantau bersama, lengkap dengan harga live dan perubahannya.</p>' +
            '<p>' + now(m) + ' <b class="up">' + w.up + ' naik</b> dan <b class="dn">' + w.dn + ' turun</b>. Grafik menampilkan yang paling kuat dan paling lemah.</p>';
        } },
      { t: 'Simulasi: bagaimana kalau menabung saham?', v: function (m) {
          var s = m.sim;
          if (!s.series.length) return vizBox('Simulasi menabung', '', '<div class="sty-load">Riwayat harga belum cukup.</div>');
          return vizBox('Rp1 jt/bulan di ' + m.s.code, s.months + ' bulan', lineSvg(s.series, { ser2: s.inv, color: s.ret >= 0 ? 'var(--green)' : 'var(--red)', fmt: function (v) { return rp(v); } }) +
            '<div class="sty-leg" style="position:absolute;left:0;top:0"><span><i style="background:' + (s.ret >= 0 ? 'var(--green)' : 'var(--red)') + '"></i>Nilai</span><span><i style="background:var(--text3)"></i>Modal disetor</span></div>');
        }, h: function (m) {
          var s = m.sim;
          if (!s.series.length) return '<p>Menu <b>Simulasi Investasi</b> menghitung hasil menabung rutin di sebuah saham.</p>';
          return '<p>Menu <b>Simulasi Investasi</b> menjawab pertanyaan "kalau dulu aku rutin beli, sekarang jadi berapa?"</p>' +
            '<p>Misalnya <b>Rp1 juta tiap bulan</b> di <b>' + esc(m.s.code) + '</b> selama ' + s.months + ' bulan terakhir: modal <b>' + rp(s.invested) + '</b> menjadi <b class="' + cls(s.ret) + '">' + rp(s.value) + '</b> (' + pc(s.ret) + ').</p>' +
            '<div class="sty-tip">Hitungan di sini memakai harga penutupan bulanan dan belum termasuk dividen, pajak, dan biaya transaksi. Di menu Simulasi kamu bisa mengatur sendiri nominal, tanggal mulai, dan perlakuan dividen.</div>';
        } }
    ]
  };

  var CH_VAL = {
    id: 'valuasi', no: 'Bab 2', ico: '🧮', title: 'Valuasi', lk: 'valuasi', go: '/dashboard#go=valuasi',
    lead: 'Menaksir harga wajar dari laporan keuangan: berapa potensi kenaikan sebuah saham dalam 5 tahun bila kinerjanya berlanjut.',
    steps: [
      { t: 'Semua emiten, dari laporan keuangan terbaru', v: function (m) {
          return vizBox('Cakupan valuasi', '', kpis([
            { l: 'Emiten dihitung', v: cnt(m.count), big: true, s: fmt(m.applicable, 0) + ' bisa divaluasi dengan model 5 tahun' },
            { l: 'Laporan terbaru', v: esc(m.finLatest || '–'), s: fmt(m.finCnt, 0) + ' emiten' },
            { l: 'Upside > 20%', v: cnt(m.up20), c: 'up', s: 'dari ' + fmt(m.applicable, 0) }
          ]));
        }, h: function (m) {
          return '<p>Valuasi membaca laporan keuangan tiap emiten (pendapatan, laba, ekuitas, dividen) lalu memproyeksikannya ke depan.</p>' +
            '<p>' + now(m) + ' ada <b>' + fmt(m.count, 0) + '</b> emiten, dan <b>' + fmt(m.applicable, 0) + '</b> di antaranya punya data cukup untuk dihitung. Laporan terbaru yang paling banyak dipakai: <b>' + esc(m.finLatest || '–') + '</b>.</p>';
        } },
      { t: 'Tiga cara melihat harga wajar', v: function (m) {
          var b = m.blend;
          return vizBox('Bobot model 5 tahun', '', donut([
            { l: 'PBV (harga/nilai buku)', v: b.pbv, t: fmt(b.pbv, 0) + '%', col: 'var(--accent)' },
            { l: 'PER (harga/laba)', v: b.per, t: fmt(b.per, 0) + '%', col: 'var(--accent2)' },
            { l: 'PSR (harga/penjualan)', v: b.psr, t: fmt(b.psr, 0) + '%', col: 'var(--accent3)' }
          ], '<b style="font-size:20px">' + m.years + ' th</b><span style="font-size:10px;color:var(--text2);font-weight:700">proyeksi</span>'));
        }, h: function (m) {
          var b = m.blend;
          return '<p>Model utama memproyeksikan <b>nilai buku, laba, dan penjualan per saham</b> ' + m.years + ' tahun ke depan, lalu mengalikannya dengan rasio valuasi rata-rata historis saham itu sendiri.</p>' +
            '<p>Hasil ketiganya digabung dengan bobot <b>PBV ' + fmt(b.pbv, 0) + '%</b>, <b>PER ' + fmt(b.per, 0) + '%</b>, dan <b>PSR ' + fmt(b.psr, 0) + '%</b>, ditambah imbal hasil dividen.</p>' +
            '<div class="sty-tip">Karena memakai rasio historis saham itu sendiri, saham yang biasa "mahal" tidak otomatis dianggap mahal.</div>';
        } },
      { t: 'Proyeksi harga per tahun', v: function (m) {
          var f = m.f;
          if (!f || !f.targets.length) return vizBox('Proyeksi harga', '', '<div class="sty-load">Saham ini tidak cocok dengan model 5 tahun.</div>');
          var items = [{ l: 'Kini', v: f.px, t: fmt(f.px, 0), c: '' }].concat(f.targets.map(function (t, i) { return { l: 'Th ' + (i + 1), v: t, t: fmt(t, 0), c: t >= f.px ? 'hi' : 'dn' }; }));
          return vizBox(f.code + ' · target per tahun', f.pot != null ? 'potensi ' + pc(f.pot) : '', cols(items));
        }, h: function (m) {
          var f = m.f;
          if (!f) return '<p>Untuk saham pilihan, model ini belum bisa dipakai (misalnya data laporan kurang).</p>';
          var t5 = f.targets[f.targets.length - 1];
          return '<p>Ambil <b>' + esc(f.code) + '</b>. Dari harga <b>' + fmt(f.px, 0) + '</b>, model menghasilkan target tahun ke-5 sekitar <b>' + (t5 ? fmt(t5, 0) : '–') + '</b>, atau potensi <b class="' + cls(f.pot) + '">' + pc(f.pot) + '</b>.</p>' +
            '<p>Rincian tiap model untuk tahun ke-5: PBV ' + (f.sub.pbv ? fmt(f.sub.pbv, 0) : '–') + ', PER ' + (f.sub.per ? fmt(f.sub.per, 0) : '–') + ', PSR ' + (f.sub.psr ? fmt(f.sub.psr, 0) : '–') +
            (f.dy != null ? ', dengan imbal hasil dividen ' + fmt(f.dy, 1) + '% per tahun' : '') + '.</p>';
        } },
      { t: 'Biaya modal: imbal hasil minimum', v: function (m) {
          var f = m.f || {};
          return vizBox('Cost of equity (CAPM)', f.code || '', kpis([
            { l: 'Bebas risiko (SBN)', v: m.rf != null ? fmt(m.rf, 1) + '%' : '–' },
            { l: 'Premi risiko pasar', v: m.erp != null ? fmt(m.erp, 1) + '%' : '–' },
            { l: 'Beta ' + (f.code || ''), v: f.beta != null ? fmt(f.beta, 2) : '–' },
            { l: 'Cost of equity', v: f.coe != null ? cnt(f.coe, 1, '%') : '–', c: 'up' },
            { l: 'Margin of safety', v: f.mos != null ? fmt(f.mos, 0) + '%' : '–', s: 'selisih harga wajar vs harga', big: true }
          ]));
        }, h: function (m) {
          var f = m.f || {};
          return '<p>Valuasi juga menghitung <b>cost of equity</b>: imbal hasil minimum yang wajar diminta pemegang saham. Rumusnya bunga bebas risiko + beta × premi risiko pasar.</p>' +
            '<p>' + (m.rf != null ? fmt(m.rf, 1) : '–') + '% + ' + (f.beta != null ? fmt(f.beta, 2) : 'beta') + ' × ' + (m.erp != null ? fmt(m.erp, 1) : '–') + '%, hasilnya sekitar <b>' + (f.coe != null ? fmt(f.coe, 1) + '%' : '–') + '</b>' + (f.code ? ' untuk ' + esc(f.code) : '') + '. Angka ini jadi tingkat diskonto di model DCF dan DDM.</p>' +
            '<div class="sty-tip"><b>Margin of safety</b> menunjukkan seberapa jauh harga sekarang di bawah harga wajar. Makin besar, makin lebar "bantalan" bila proyeksinya meleset.</div>';
        } },
      { t: 'Sebaran potensi seluruh pasar', v: function (m) {
          return vizBox('Jumlah emiten per potensi 5 th', fmt(m.applicable, 0) + ' emiten', cols(m.buckets.map(function (b, i) { return { l: b.l, v: b.v, c: i < 2 ? 'dn' : i > 2 ? 'hi' : '' }; })));
        }, h: function (m) {
          var neg = m.buckets[0].v + m.buckets[1].v;
          return '<p>Kalau semua emiten dijajarkan, terlihat peta pasar: <b class="up">' + fmt(m.up20, 0) + '</b> emiten punya potensi di atas 20%, sementara <b class="dn">' + fmt(neg, 0) + '</b> justru di bawah harga sekarang.</p>' +
            '<p>Di menu Valuasi, cari kode emiten untuk melihat rincian nilai wajar, potensi, dan margin of safety-nya.</p>';
        } },
      { t: 'Potensi tertinggi, dan kenapa harus dicek', v: function (m) {
          var mx = Math.max.apply(null, m.top.map(function (x) { return x.pot; }).concat([1]));
          return vizBox('Potensi 5 th tertinggi', m.topWl ? 'saham watchlist' : 'potensi ≤ 300%', bars(m.top.map(function (x) { return { n: x.code, w: x.pot / mx, c: 'up', v: pc(x.pot, 0), vc: 'up' }; })));
        }, h: function (m) {
          return '<p>Ini potensi tertinggi menurut model di antara ' + (m.topWl ? 'saham watchlist yang ramai diperdagangkan' : 'emiten dengan potensi hingga 300%') + '.</p>' +
            (m.extreme ? '<p>Secara keseluruhan ada <b>' + fmt(m.extreme, 0) + '</b> emiten dengan potensi di atas 300%. Angka sebesar itu sering muncul karena laba baru melonjak, harga sangat rendah, atau data historis pendek.</p>' : '') +
            '<div class="sty-tip">Gunakan potensi sebagai <b>titik awal riset</b>, lalu cek menu <b>Fundamental</b> dan <b>Dividen</b> di Valuasi sebelum mengambil keputusan.</div>';
        } }
    ]
  };

  var CH_TRK = {
    id: 'tracker', no: 'Bab 3', ico: '📈', title: 'Tracker', lk: 'tracker', go: '/dashboard#go=tracker',
    lead: 'Rapor rekomendasi trading sekuritas: tiap ide beli dicatat entry, target, dan stop loss-nya, lalu dipantau sampai selesai.',
    steps: [
      { t: 'Semua rekomendasi dicatat dan diuji', v: function (m) {
          return vizBox('Isi Tracker', m.since ? 'sejak ' + dIso(m.since) : '', kpis([
            { l: 'Selesai (TP / SL)', v: cnt(m.closed), big: true, s: 'rekomendasi yang sudah kena target atau stop loss' },
            { l: 'Masih berjalan', v: cnt(m.open) },
            { l: 'Menunggu entry', v: cnt(m.pending) },
            { l: 'Terlewat', v: cnt(m.missed), s: 'harga lari sebelum entry' },
            { l: 'Floating posisi jalan', v: pc(m.floating, 2), c: cls(m.floating) }
          ]));
        }, h: function (m) {
          return '<p>Sekuritas tiap hari menerbitkan ide trading: "beli di harga X, target Y, stop loss Z". Tracker mencatat semuanya' + (m.since ? ' sejak <b>' + dIso(m.since) + '</b>' : '') + ', lalu mencocokkan dengan harga sungguhan.</p>' +
            '<p>' + now(m) + ' sudah <b>' + fmt(m.closed, 0) + '</b> rekomendasi selesai, <b>' + fmt(m.open, 0) + '</b> masih berjalan, dan <b>' + fmt(m.pending, 0) + '</b> menunggu harga entry.</p>';
        } },
      { t: 'Winrate di bawah 50% tapi tetap untung?', v: function (m) {
          return vizBox('Hasil rekomendasi selesai', '', donut([
            { l: 'Menang (kena TP)', v: m.wins, col: 'var(--green)' },
            { l: 'Kalah (kena SL)', v: m.losses, col: 'var(--red)' }
          ], '<b style="font-size:20px">' + fmt(m.winrate || 0, 1) + '%</b><span style="font-size:10px;color:var(--text2);font-weight:700">winrate</span>') +
            '<div class="sty-kpis" style="position:absolute;left:0;right:0;bottom:0"><div class="sty-kpi"><div class="l">Profit factor</div><span class="v ' + ((m.pf || 0) >= 1 ? 'up' : 'dn') + '">' + (m.pf != null ? fmt(m.pf, 2) : '–') + '</span></div><div class="sty-kpi"><div class="l">Rata-rata / trade</div><span class="v ' + cls(m.avg) + '">' + pc(m.avg, 2) + '</span></div></div>');
        }, h: function (m) {
          return '<p><b>Winrate</b> adalah persentase rekomendasi yang kena target. ' + now(m) + ' <b>' + fmt(m.winrate || 0, 1) + '%</b>: ' + fmt(m.wins, 0) + ' menang, ' + fmt(m.losses, 0) + ' kalah.</p>' +
            '<p>Winrate saja menyesatkan. Yang penting <b>profit factor</b>: total untung dibagi total rugi. Nilai <b>' + (m.pf != null ? fmt(m.pf, 2) : '–') + '</b> ' + ((m.pf || 0) >= 1 ? 'berarti total untung lebih besar dari total rugi: rata-rata untung saat kena target lebih besar dari rata-rata rugi saat kena stop loss.' : 'berarti ruginya masih lebih besar dari untungnya.') + '</p>';
        } },
      { t: 'Kurva hasil bulan ini', v: function (m) {
          if (m.equity.length < 2) return vizBox('Akumulasi hasil harian', '', '<div class="sty-load">Belum cukup hari perdagangan bulan ini.</div>');
          var last = m.equity[m.equity.length - 1].v;
          return vizBox('Akumulasi % hasil per hari', pc(last, 1), lineSvg(m.equity, { zero: 0, color: last >= 0 ? 'var(--green)' : 'var(--red)', fmt: function (v) { return pc(v, 0); } }));
        }, h: function (m) {
          if (m.equity.length < 2) return '<p>Grafik ini menjumlahkan hasil (%) semua rekomendasi yang selesai tiap hari.</p>';
          var last = m.equity[m.equity.length - 1].v, peak = Math.max.apply(null, m.equity.map(function (e) { return e.v; }));
          return '<p>Grafik menjumlahkan persentase untung/rugi semua rekomendasi yang selesai, hari demi hari, sepanjang bulan berjalan.</p>' +
            '<p>Puncaknya <b class="' + cls(peak) + '">' + pc(peak, 0) + '</b>, dan posisi terakhir <b class="' + cls(last) + '">' + pc(last, 0) + '</b>. Turunnya kurva menandakan banyak stop loss tersentuh, biasanya saat pasar sedang melemah.</p>' +
            '<div class="sty-tip">Ini jumlah persen per rekomendasi, bukan hasil satu portofolio. Gunakan untuk melihat <b>arah</b> performa, bukan nilai uang.</div>';
        } },
      { t: 'Safety net: TP1 dulu atau tunggu TP2?', v: function (m) {
          return vizBox('Peluang kena target', '', bars(m.safety.map(function (s) {
            return { n: s.level, sub: fmt(s.hit, 0) + ' kena · ' + fmt(s.miss, 0) + ' tidak', w: s.ratio / 100, c: 'up', v: fmt(s.ratio, 1) + '%' };
          })) + '<div class="sty-mini" style="position:absolute;left:0;right:0;bottom:0">Expectancy: ' + m.safety.map(function (s) { return s.level + ' <b>' + fmt(s.exp, 2) + 'R</b>'; }).join(' · ') + '</div>');
        }, h: function (m) {
          var a = m.safety[0] || {}, b = m.safety[1] || {};
          return '<p>Banyak rekomendasi punya dua target. <b>TP1</b> lebih dekat sehingga lebih sering tercapai (' + fmt(a.ratio || 0, 1) + '%), sedangkan <b>TP2</b> lebih jauh tapi lebih jarang (' + fmt(b.ratio || 0, 1) + '%).</p>' +
            '<p><b>Expectancy</b> menggabungkan peluang kena dan besar untungnya, dalam satuan risiko (1R = jarak entry ke stop loss). ' + (a.exp >= b.exp ? 'Saat ini mengambil untung di TP1 secara rata-rata lebih menguntungkan.' : 'Saat ini menahan sampai TP2 secara rata-rata lebih menguntungkan.') + '</p>';
        } },
      { t: 'Skor rekomendasi', v: function (m) {
          return vizBox('Winrate per kelompok skor', '', cols(m.brackets.map(function (b) { return { l: b.name + (b.range ? ' ' + b.range : ''), v: b.winrate, t: fmt(b.winrate, 1) + '%', c: b.winrate >= 50 ? 'hi' : '' }; })));
        }, h: function (m) {
          var best = m.brackets.slice().sort(function (a, b) { return b.winrate - a.winrate; })[0] || {};
          return '<p>Tiap rekomendasi diberi <b>skor 0–100</b> dari kelengkapan dan kualitasnya: analis bersertifikat, ada TP2 dan horizon waktu, catatan lengkap, rasio untung-rugi minimal 2:1, dan winrate analisnya.</p>' +
            '<p>Kelompok dengan winrate tertinggi ' + (m.real ? 'saat ini' : 'pada contoh ini') + ': <b>' + esc(best.name || '–') + '</b> (' + fmt(best.winrate || 0, 1) + '% dari ' + fmt(best.trades || 0, 0) + ' trade). Skor membantu memilah ide yang layak diikuti.</p>';
        } },
      { t: 'Sekuritas dengan hasil terbaik', v: function (m) {
          var mx = Math.max.apply(null, m.firms.map(function (f) { return f.net; }).concat([1]));
          return vizBox('Top sekuritas · total hasil', '', bars(m.firms.map(function (f) { return { n: shortFirm(f.name), sub: fmt(f.trades, 0) + ' trade · WR ' + fmt(f.winrate, 1) + '%', w: f.net / mx, c: 'up', v: pc(f.net, 0), vc: 'up' }; })));
        }, h: function (m) {
          var f = m.firms[0] || {};
          return '<p>Di menu <b>Analisis</b> dan <b>Analis</b>, Tracker membuat peringkat sekuritas dan analisnya. Peringkat teratas ' + (m.real ? 'saat ini' : 'pada contoh ini') + ': <b>' + esc(shortFirm(f.name)) + '</b> dengan ' + fmt(f.trades || 0, 0) + ' trade dan winrate ' + fmt(f.winrate || 0, 1) + '%.</p>' +
            '<div class="sty-tip">Perhatikan <b>jumlah trade</b>. Hasil dari sedikit trade belum tentu bertahan.</div>';
        } },
      { t: 'Yang sedang berjalan sekarang', v: function (m) {
          return vizBox('Posisi berjalan · floating tertinggi', '', '<div style="display:flex;flex-direction:column;gap:12px;height:100%;justify-content:center">' +
            stack([{ l: 'Bullish', v: m.bias.bull, col: 'var(--green)' }, { l: 'Bearish', v: m.bias.bear, col: 'var(--red)' }]) +
            bars(m.openTop.map(function (o) { return { n: o.t, sub: shortFirm(o.f), w: Math.min(1, Math.abs(o.fp) / 25), c: o.fp >= 0 ? 'up' : 'dn', v: pc(o.fp, 1), vc: cls(o.fp) }; })) + '</div>');
        }, h: function (m) {
          var o = m.openTop[0];
          return '<p>Menu <b>Live</b> memantau rekomendasi yang masih jalan. Bilah atas adalah <b>bias pasar</b>: dari ' + fmt(m.bias.count, 0) + ' rekomendasi yang selesai ' + (m.bias.win === '30d' ? '30 hari' : '48 jam') + ' terakhir, ' + fmt(m.bias.bull, 0) + '% berakhir untung (bullish) dan ' + fmt(m.bias.bear, 0) + '% rugi (bearish).</p>' +
            (o ? '<p>Contoh posisi: <b>' + esc(o.t) + '</b> dari ' + esc(shortFirm(o.f)) + ', entry ' + fmt(o.e, 0) + ', target ' + (o.tp1 ? fmt(o.tp1, 0) : '–') + ', stop loss ' + (o.sl ? fmt(o.sl, 0) : '–') + '. Harga terakhir ' + fmt(o.lp, 0) + ' (<b class="' + cls(o.fp) + '">' + pc(o.fp, 1) + '</b>).</p>' : '');
        } }
    ]
  };
  var CHAPTERS = [CH_DASH, CH_VAL, CH_TRK];

  // ───────────── Pemuatan data per bab ─────────────
  var ST = { dash: null, val: null, trk: null, loadedAt: 0, code: null };
  function dataJson() {
    var h = home();
    if (h && h.dataReq) return h.dataReq;
    return getJSON('/data.json');
  }
  function loadDash() {
    if (locked('dashboard')) return Promise.resolve({ model: SAMPLE_DASH, why: 'lock' });
    return dataJson().then(function (d) { ST.raw = d; return { model: buildDash(d, ST.code) }; })
      .catch(function (e) { return { model: SAMPLE_DASH, why: isAuthErr(e) ? 'lock' : 'err' }; });
  }
  function loadVal() {
    if (locked('valuasi')) return Promise.resolve({ model: SAMPLE_VAL, why: 'lock' });
    // data.json (watchlist) dipakai untuk memilih saham likuid di langkah "potensi tertinggi".
    var dReq = locked('dashboard') ? Promise.resolve(null) : dataJson().catch(function () { return null; });
    return Promise.all([getJSON('/valuation/index.json'), dReq]).then(function (r) {
      var ix = r[0];
      if (r[1] && !ST.raw) ST.raw = r[1];
      ST.valIx = ix;
      var codes = (ix.stocks || []).filter(function (s) { return s.applicable; }).map(function (s) { return s.code; });
      var code = codes.indexOf(ST.code) >= 0 ? ST.code : (codes.indexOf('BBCA') >= 0 ? 'BBCA' : codes[0]);
      return valOne(code).then(function (one) { return { model: buildVal(ix, one, code) }; });
    }).catch(function (e) { return { model: SAMPLE_VAL, why: isAuthErr(e) ? 'lock' : 'err' }; });
  }
  function valOne(code) { return code ? getJSON('/valuation/' + encodeURIComponent(code) + '.json').catch(function () { return null; }) : Promise.resolve(null); }
  function loadTrk() {
    if (locked('tracker')) return Promise.resolve({ model: SAMPLE_TRK, why: 'lock' });
    return getJSON('/tracker.json').then(function (t) { return { model: buildTrk(t) }; })
      .catch(function (e) { return { model: SAMPLE_TRK, why: isAuthErr(e) ? 'lock' : 'err' }; });
  }

  // ───────────── DOM ─────────────
  var root = null, scroller = null, progEl = null, tabsEl = null, raf = 0, opened = false, lastFocus = null;
  var state = {};   // id → { model, why, stepsEl, boardEl, active }

  function planInfo() {
    var h = home(), a = h && h.access ? h.access() : null;
    if (!a || !a.known) return { name: 'Memeriksa paket…', known: false };
    if (a.admin) return { name: 'Admin', known: true };
    return { name: a.scope === 'full' ? 'Full Akses' : a.scope === 'tracker' ? 'Tracker' : 'Gratis', known: true };
  }
  function heroHtml() {
    var p = planInfo();
    var rows = CHAPTERS.map(function (c) {
      var lk = locked(c.lk);
      return '<li>' + c.ico + ' ' + esc(c.title) + '<span class="' + (lk ? 'sty-demo' : 'sty-ok') + '">' + (lk ? '🔒 Contoh' : 'Data asli') + '</span></li>';
    }).join('');
    return '<div class="sty-kick">Cerita Terminal</div>' +
      '<div class="sty-h1">Kenali Dashboard, Valuasi &amp; Tracker dalam beberapa menit</div>' +
      '<p class="sty-lead">Gulir pelan-pelan. Grafik berganti mengikuti penjelasan, dan angkanya diambil langsung dari data terminal saat ini.</p>' +
      '<div class="sty-plan"><h4>Paketmu: ' + esc(p.name) + '</h4><ul>' + rows + '</ul>' +
      '<p>Bab yang belum termasuk paketmu tetap bisa dibaca, dengan angka contoh yang diberi label. Data asli terbuka setelah berlangganan.</p></div>' +
      '<div class="sty-hint">Gulir untuk mulai<i></i></div>';
  }
  function coverHtml(c) {
    var s = state[c.id], m = s && s.model, why = s && s.why;
    var badge = !s ? '<span class="sty-badge sty-demo"><span class="sty-load" style="padding:0"><i></i></span>Memuat data…</span>'
      : why === 'lock' ? '<span class="sty-badge sty-demo">🔒 Angka contoh</span>'
      : why === 'err' ? '<span class="sty-badge sty-demo">⚠️ Data gagal dimuat · angka contoh</span>'
      : '<span class="sty-badge sty-ok">● Data asli' + (m.asof ? ' · ' + esc(stamp(m.asof)) : '') + '</span>';
    var extra = '';
    if (why === 'lock') extra = '<div class="sty-lockbox">Paketmu belum mencakup <b>' + esc(c.title) + '</b>. Penjelasan tetap lengkap, tapi angka &amp; grafik di bab ini <b>contoh, bukan data asli</b>. <a href="/billing">Lihat paket →</a></div>';
    else if (why === 'err') extra = '<div class="sty-lockbox">Data ' + esc(c.title) + ' belum bisa dimuat. <a href="#" data-retry="' + c.id + '">Coba lagi</a></div>';
    if (c.id === 'dashboard' && m && m.real && m.picks && m.picks.length > 1) {
      extra += '<label class="sty-pick">Saham contoh: <select data-pick="1" aria-label="Pilih saham untuk cerita">' +
        m.picks.map(function (k) { return '<option value="' + esc(k) + '"' + (k === m.code ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select></label>';
    }
    return '<div class="sty-chno">' + c.no + '</div><h2><span class="ic" aria-hidden="true">' + c.ico + '</span>' + esc(c.title) + '</h2>' +
      '<p class="sty-lead">' + esc(c.lead) + '</p>' + badge + extra;
  }
  function stepsHtml(c) {
    var s = state[c.id];
    if (!s) return '<div class="sty-step"><div class="sty-card"><div class="sty-load"><i></i>Memuat data ' + esc(c.title) + '…</div></div></div>';
    var m = s.model, lk = !m.real;
    var html = c.steps.map(function (st, i) {
      var body = '';
      try { body = st.h(m); } catch (e) { body = '<p>Bagian ini belum bisa ditampilkan.</p>'; }
      return '<div class="sty-step" data-i="' + i + '"><div class="sty-card">' + (lk ? '<span class="sty-tag">Contoh · bukan data asli</span>' : '') +
        '<h3>' + esc(st.t) + '</h3>' + body + '</div></div>';
    }).join('');
    var cta = lk && s.why === 'lock'
      ? '<a class="sty-btn" href="/billing">🔒 Buka data asli ' + esc(c.title) + '</a><a class="sty-btn ghost" href="' + c.go + '">Lihat menu</a>'
      : '<a class="sty-btn" href="' + c.go + '">Buka ' + esc(c.title) + ' →</a>';
    html += '<div class="sty-step" data-i="end"><div class="sty-card"><h3>' + (lk ? 'Mau lihat angka aslinya?' : 'Coba sendiri') + '</h3><p>' +
      (lk ? 'Semua grafik di bab ini akan memakai data terbaru setelah paketmu mencakup ' + esc(c.title) + '.' : 'Semua yang tadi ada di menu ' + esc(c.title) + ', lengkap dengan filter dan pilihan saham lain.') +
      '</p><div class="sty-cta">' + cta + '</div></div></div>';
    return html;
  }
  function vizHtml(c, i) {
    var s = state[c.id];
    if (!s) return '<div class="sty-viz"><div class="sty-load"><i></i>Memuat…</div></div>';
    var m = s.model, st = c.steps[i === 'end' ? c.steps.length - 1 : i], inner = '';
    try { inner = st.v(m); } catch (e) { inner = '<div class="sty-load">Grafik belum bisa ditampilkan.</div>'; }
    return (m.real ? '' : '<div class="sty-ribbon">CONTOH</div>') + '<div class="sty-viz">' + inner + '</div>';
  }
  function animate(el) {
    var go = function () {
      [].forEach.call(el.querySelectorAll('[data-w]'), function (x) { x.style.width = x.getAttribute('data-w'); });
      [].forEach.call(el.querySelectorAll('[data-h]'), function (x) { x.style.height = x.getAttribute('data-h'); });
    };
    if (REDUCE) go(); else requestAnimationFrame(function () { requestAnimationFrame(go); });
    [].forEach.call(el.querySelectorAll('.sty-n'), function (n) {
      var v = +n.getAttribute('data-v'), d = +n.getAttribute('data-d'), suf = n.getAttribute('data-s'), pre = n.getAttribute('data-p');
      if (REDUCE || !isFinite(v)) return;
      var t0 = performance.now(), dur = 900;
      (function tick(t) {
        var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        n.textContent = pre + fmt(v * e, d) + suf;
        if (k < 1 && document.body.contains(n)) requestAnimationFrame(tick);
      })(t0);
    });
  }
  function setViz(c, i, force) {
    var s = state[c.id];
    var board = root.querySelector('[data-board="' + c.id + '"]');
    if (!board) return;
    var key = s ? String(i) : 'load';
    if (!force && board.getAttribute('data-cur') === key) return;
    board.setAttribute('data-cur', key);
    board.innerHTML = vizHtml(c, i);
    animate(board);
  }
  function renderChapter(c) {
    var sec = root.querySelector('[data-ch="' + c.id + '"]');
    if (!sec) return;
    sec.querySelector('.sty-cover').innerHTML = coverHtml(c);
    sec.querySelector('.sty-steps').innerHTML = stepsHtml(c);
    var board = sec.querySelector('[data-board]');
    board.removeAttribute('data-cur');
    setViz(c, 0, true);
    updateTabs();
    onScroll();
  }
  function updateTabs() {
    if (!tabsEl) return;
    tabsEl.innerHTML = CHAPTERS.map(function (c) {
      return '<button type="button" class="sty-tab" data-jump="' + c.id + '">' + c.ico + ' ' + esc(c.title) + (locked(c.lk) ? '<span class="lk">🔒</span>' : '') + '</button>';
    }).join('');
    onScroll();
  }
  function build() {
    if (!document.getElementById('sty-css')) {
      var st = document.createElement('style'); st.id = 'sty-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    root = document.createElement('div');
    root.className = 'sty'; root.hidden = true;
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Cerita Terminal');
    root.innerHTML = '<div class="sty-bgfx" aria-hidden="true"></div><div class="sty-in">' +
      '<div class="sty-top"><div class="sty-row"><div class="sty-ttl">📖 Cerita Terminal<small>Dashboard · Valuasi · Tracker</small></div>' +
      '<button type="button" class="sty-x" data-close="1" aria-label="Tutup cerita">✕</button></div>' +
      '<div class="sty-tabs" role="navigation" aria-label="Bab"></div><div class="sty-prog" aria-hidden="true"><i></i></div></div>' +
      '<section class="sty-hero"></section>' +
      CHAPTERS.map(function (c) {
        return '<section class="sty-ch" data-ch="' + c.id + '"><div class="sty-cover"></div><div class="sty-scene">' +
          '<div class="sty-stage" aria-hidden="true"><div class="sty-board" data-board="' + c.id + '"></div></div>' +
          '<div class="sty-steps"></div></div></section>';
      }).join('') +
      '<section class="sty-end"><div class="sty-kick">Selesai</div><div class="sty-h1">Sekarang giliranmu menjelajah</div>' +
      '<p class="sty-lead">Buka menu yang paling kamu butuhkan. Cerita ini bisa dibuka lagi kapan saja dari tombol 📖 di Akses Cepat.</p>' +
      '<div class="grid3">' + CHAPTERS.map(function (c) { return '<a href="' + c.go + '"><span>' + c.ico + '</span>' + esc(c.title) + (locked(c.lk) ? ' 🔒' : '') + '</a>'; }).join('') + '</div>' +
      '<div class="sty-cta"><button type="button" class="sty-btn ghost" data-top="1">↑ Ulangi dari awal</button><button type="button" class="sty-btn" data-close="1">Kembali ke Home</button></div>' +
      '<p class="sty-disc">Semua angka bersifat informasi dan edukasi, bukan ajakan membeli atau menjual saham. Kinerja masa lalu tidak menjamin hasil di masa depan.</p></section>' +
      '</div>';
    document.body.appendChild(root);
    scroller = root;
    progEl = root.querySelector('.sty-prog i');
    tabsEl = root.querySelector('.sty-tabs');
    root.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; onScroll(); }); }, { passive: true });
    root.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-close]')) { e.preventDefault(); close(); return; }
      if (t.closest('[data-top]')) { scroller.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' }); return; }
      var j = t.closest('[data-jump]');
      if (j) { var sec = root.querySelector('[data-ch="' + j.getAttribute('data-jump') + '"]'); if (sec) scroller.scrollTo({ top: sec.offsetTop - topH() + 1, behavior: REDUCE ? 'auto' : 'smooth' }); return; }
      var r = t.closest('[data-retry]');
      if (r) { e.preventDefault(); reloadOne(r.getAttribute('data-retry')); return; }
    });
    root.addEventListener('change', function (e) {
      var sel = e.target.closest('select[data-pick]');
      if (sel) pickStock(sel.value);
    });
    window.addEventListener('resize', function () { setTopVar(); onScroll(); });
  }
  function topH() { var t = root.querySelector('.sty-top'); return t ? t.offsetHeight : 96; }
  function setTopVar() { root.style.setProperty('--sty-top', topH() + 'px'); }

  function onScroll() {
    if (!root || root.hidden) return;
    var max = scroller.scrollHeight - scroller.clientHeight;
    if (progEl) progEl.style.width = (max > 0 ? scroller.scrollTop / max * 100 : 0).toFixed(1) + '%';
    var vh = scroller.clientHeight, line = vh * (window.innerWidth >= 760 ? 0.62 : 0.78), curCh = null;
    CHAPTERS.forEach(function (c) {
      var sec = root.querySelector('[data-ch="' + c.id + '"]');
      if (!sec) return;
      var r = sec.getBoundingClientRect();
      if (r.top < vh * 0.5 && r.bottom > vh * 0.5) curCh = c.id;
      if (r.bottom < 0 || r.top > vh) return;
      var steps = sec.querySelectorAll('.sty-step'), act = null;
      // Pakai posisi kartu (bukan langkah): di layar lebar kartu berada di tengah langkah.
      [].forEach.call(steps, function (s) { var cd = s.firstElementChild || s; if (cd.getBoundingClientRect().top < line) act = s; });
      if (!act && steps.length) act = steps[0];
      [].forEach.call(steps, function (s) { s.classList.toggle('on', s === act); });
      if (act && act.hasAttribute('data-i')) {
        var i = act.getAttribute('data-i');
        setViz(c, i === 'end' ? 'end' : +i);
      }
    });
    if (tabsEl) [].forEach.call(tabsEl.children, function (b) { b.classList.toggle('on', b.getAttribute('data-jump') === curCh); });
  }

  function setModel(id, res) { state[id] = res; }
  function loadAll() {
    ST.loadedAt = Date.now();
    state = {};
    root.querySelector('.sty-hero').innerHTML = heroHtml();
    CHAPTERS.forEach(renderChapter);
    var h = home();
    var ready = h && h.ready ? h.ready : Promise.resolve();
    // Tunggu paket diketahui (/api/me) supaya kunci bab sama dengan menu Home.
    Promise.race([ready, new Promise(function (r) { setTimeout(r, 4000); })]).then(function () {
      root.querySelector('.sty-hero').innerHTML = heroHtml();
      updateTabs();
      loadDash().then(function (r) { setModel('dashboard', r); renderChapter(CH_DASH); });
      loadVal().then(function (r) { setModel('valuasi', r); renderChapter(CH_VAL); });
      loadTrk().then(function (r) { setModel('tracker', r); renderChapter(CH_TRK); });
    });
  }
  function reloadOne(id) {
    delete state[id];
    var c = CHAPTERS.filter(function (x) { return x.id === id; })[0];
    renderChapter(c);
    (id === 'dashboard' ? loadDash() : id === 'valuasi' ? loadVal() : loadTrk()).then(function (r) { setModel(id, r); renderChapter(c); });
  }
  function pickStock(code) {
    ST.code = code;
    if (ST.raw) { setModel('dashboard', { model: buildDash(ST.raw, code) }); renderChapter(CH_DASH); }
    // Bab Valuasi ikut memakai saham yang sama (bila bisa divaluasi).
    var vs = state.valuasi;
    if (vs && vs.model.real && ST.valIx) {
      var ok = (ST.valIx.stocks || []).some(function (s) { return s.code === code && s.applicable; });
      if (ok) valOne(code).then(function (one) { setModel('valuasi', { model: buildVal(ST.valIx, one, code) }); renderChapter(CH_VAL); });
    }
  }

  function onKey(e) {
    if (!opened) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {   // fokus tetap di dalam dialog
      var f = root.querySelectorAll('a[href],button,select');
      if (!f.length) return;
      var a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  }
  function open() {
    if (opened) return;
    if (!root) build();
    opened = true;
    lastFocus = document.activeElement;
    root.hidden = false;
    document.documentElement.classList.add('sty-lock');
    setTopVar();
    if (!ST.loadedAt || Date.now() - ST.loadedAt > RELOAD_MS) loadAll();
    else { root.querySelector('.sty-hero').innerHTML = heroHtml(); updateTabs(); }
    requestAnimationFrame(function () { root.classList.add('open'); setTopVar(); onScroll(); });
    var x = root.querySelector('.sty-x'); if (x) x.focus({ preventScroll: true });
    document.addEventListener('keydown', onKey);
    if (location.hash !== '#cerita') { try { history.pushState({ esStory: 1 }, '', '#cerita'); } catch (e) {} }
  }
  function hide() {
    if (!opened) return;
    opened = false;
    root.classList.remove('open');
    document.documentElement.classList.remove('sty-lock');
    document.removeEventListener('keydown', onKey);
    setTimeout(function () { if (!opened) root.hidden = true; }, REDUCE ? 0 : 280);
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
  }
  function close() {
    if (!opened) return;
    if (history.state && history.state.esStory) { history.back(); return; }   // popstate → hide()
    hide();
    if (location.hash === '#cerita') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} }
  }
  window.addEventListener('popstate', function () { if (opened && location.hash !== '#cerita') hide(); else if (!opened && location.hash === '#cerita') open(); });

  window.EsScrolly = { open: open, close: close };
  function boot() {
    [].forEach.call(document.querySelectorAll('[data-story-open]'), function (b) {
      b.addEventListener('click', function (e) { e.preventDefault(); open(); });
    });
    if (location.hash === '#cerita') open();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
