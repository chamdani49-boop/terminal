/* ══════════════════════════════════════════════════════════════════════
 * Economstock Terminal — Menu "Smart Money" (admin + user login sesuai switch di panel admin)
 *
 * Melacak ke mana uang besar bergerak:
 *   1. Ringkasan & skor Smart Money (bahasa awam)
 *   2. Radar pasar: saham yang sedang dikumpulkan / dilepas
 *   3. Broker Flow: akumulasi net per broker vs harga (candle)
 *   4. Broker Action: top buyer / seller + meter akumulasi-distribusi
 *   5. Broker Distribution: diagram aliran pembeli → penjual (sankey)
 *   6. Insider: transaksi orang dalam (IDX / KSEI) + rekam jejak beli
 *
 * Modul ini BERDIRI SENDIRI (aturan protected-areas):
 *   - Halaman #page-smartmoney, tab nav, item bottom-nav, dan grup menu
 *     avatar DISUNTIKKAN lewat JS, hanya bila window.__ES_IS_ADMIN = true.
 *   - Navigasi memakai showPage() yang sudah ada, tanpa mengubahnya.
 *   - Tidak membaca / menulis data menu inti.
 *
 * HANYA DATA ASLI dari R2 (endpoint /api/smartmoney*). Tidak ada data
 * dummy: saham tanpa file di R2 menampilkan kotak kosong.
 * ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // ─────────────────────────── Konstanta ───────────────────────────
  var MON = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  var BUMN = { CC: 1, NI: 1, OD: 1, DX: 1 };
  var UNIVERSE = ['AVIA','BBRI','BBCA','BMRI','TLKM','ASII','ANTM','GOTO','ADRO','BRIS','AMMN','MDKA','INCO','UNVR','ICBP','PGAS'];
  var POPULAR = ['CC','XL','YP','PD','AK','BK','ZP','KZ','NI','DX','RX','KK','DP','SQ','XC','OD','MG','DR','YB','YJ','AT','LG','GR','EP','DH','CP','AZ','KI','NI','AG'];
  var LINE_COLORS = ['#8b5cf6','#14b8a6','#db2777','#f97316','#eab308','#3b82f6','#22c55e','#ef4444','#06b6d4','#a855f7','#84cc16','#f43f5e'];
  var TYPE_META = {
    F: { label: 'Asing',    color: '#ef4444' },
    B: { label: 'BUMN',     color: '#10b981' },
    D: { label: 'Domestik', color: '#8b5cf6' }
  };
  var PERIODS = [
    { k: '1W', label: '1W', n: 5 },
    { k: '1M', label: '1M', n: 21 },
    { k: '3M', label: '3M', n: 63 },
    { k: '6M', label: '6M', n: 126 },
    { k: 'YTD', label: 'YTD', n: 0 },
    { k: '1Y', label: '1Y', n: 252 }
  ];
  var PERIOD_TEXT = { '1W': '1 minggu', '1M': '1 bulan', '3M': '3 bulan', '6M': '6 bulan', 'YTD': 'sejak awal tahun', '1Y': '1 tahun' };

  // ─────────────────────────── Util ───────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function tickSize(p) { return p < 200 ? 1 : p < 500 ? 2 : p < 2000 ? 5 : p < 5000 ? 10 : 25; }
  function roundTick(p) { var t = tickSize(p); return Math.max(50, Math.round(p / t) * t); }

  function tradingDays(endIso, n) {
    var d = new Date(endIso + 'T00:00:00Z'), out = [];
    while (out.length < n) {
      var w = d.getUTCDay();
      if (w !== 0 && w !== 6) out.push(d.toISOString().slice(0, 10));
      d.setUTCDate(d.getUTCDate() - 1);
    }
    return out.reverse();
  }

  function nf(v, dec) {
    return Number(v).toLocaleString('id-ID', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
  }
  // Nilai rupiah ringkas: 2,2 M · 449,7 Jt · 1,3 T
  function fmtVal(v, withRp) {
    var a = Math.abs(v), s;
    if (a >= 1e12) s = nf(a / 1e12, 2) + ' T';
    else if (a >= 1e9) s = nf(a / 1e9, a >= 1e11 ? 0 : 1) + ' M';
    else if (a >= 1e6) s = nf(a / 1e6, 1) + ' Jt';
    else if (a >= 1e3) s = nf(a / 1e3, 0) + ' Rb';
    else s = nf(a, 0);
    return (v < 0 ? '−' : '') + (withRp ? 'Rp' : '') + s;
  }
  function fmtLot(v) {
    var a = Math.abs(v), s;
    if (a >= 1e9) s = nf(a / 1e9, 1) + ' M';
    else if (a >= 1e6) s = nf(a / 1e6, 1) + ' Jt';
    else if (a >= 1e3) s = nf(a / 1e3, 1) + ' Rb';
    else s = nf(a, 0);
    return (v < 0 ? '−' : '') + s;
  }
  function fmtPct(v, dec) {
    if (!isFinite(v)) return '-';
    return (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), dec == null ? 1 : dec) + '%';
  }
  function fmtDate(iso, long) {
    var p = iso.split('-');
    return p[2] + ' ' + MON[+p[1] - 1] + ' ' + (long ? p[0] : p[0].slice(2));
  }
  function signCls(v) { return v > 0 ? 'smm-up' : v < 0 ? 'smm-dn' : ''; }

  function brokerList() {
    var BC = window.BrokerCodes;
    if (BC && BC.LIST && BC.LIST.length) return BC.LIST;
    return POPULAR.map(function (c) { return { code: c, name: c, foreign: false }; });
  }
  function brokerType(b) { return BUMN[b.code] ? 'B' : b.foreign ? 'F' : 'D'; }
  function titleCase(s) {
    return String(s).toLowerCase().replace(/\b([a-z])/g, function (m) { return m.toUpperCase(); })
      .replace(/\bTbk\b\.?/i, 'Tbk');
  }

  // ── Agregasi ──
  // Faktor investor: all = semua, F = porsi investor asing, D = domestik.
  function invFac(b, inv) { return b.fx ? 1 : inv === 'F' ? b.f : inv === 'D' ? 1 - b.f : 1; }
  // Array harian sesuai filter investor. Data asli: fbv.. = porsi asing, dbv.. = domestik.
  function series(b, inv, k) { return b.fx && inv !== 'all' ? b[(inv === 'F' ? 'f' : 'd') + k] : b[k]; }

  function aggregate(G, t0, t1, inv) {
    return G.brokers.map(function (b) {
      var fac = invFac(b, inv), bv = 0, sv = 0, bl = 0, sl = 0;
      var BV = series(b, inv, 'bv'), SV = series(b, inv, 'sv'), BL = series(b, inv, 'bl'), SL = series(b, inv, 'sl');
      for (var t = t0; t <= t1; t++) { bv += BV[t]; sv += SV[t]; bl += BL[t]; sl += SL[t]; }
      bv *= fac; sv *= fac; bl *= fac; sl *= fac;
      return {
        code: b.code, name: b.name, type: b.type, bv: bv, sv: sv, bl: bl, sl: sl,
        net: bv - sv, netL: bl - sl,
        bAvg: bl > 0 ? bv / (bl * 100) : 0, sAvg: sl > 0 ? sv / (sl * 100) : 0
      };
    });
  }
  // Skor akumulasi (-1..1): konsentrasi 3 net buyer teratas vs 3 net seller teratas.
  function accScore(rows) {
    var nets = rows.map(function (x) { return x.net; }).sort(function (a, b) { return b - a; });
    var A = 0, D = 0;
    for (var i = 0; i < 3 && i < nets.length; i++) { if (nets[i] > 0) A += nets[i]; }
    for (var k = nets.length - 1; k >= nets.length - 3 && k >= 0; k--) { if (nets[k] < 0) D -= nets[k]; }
    return { score: A + D > 0 ? (A - D) / (A + D) : 0, A: A, D: D };
  }
  function accLabel(s) {
    if (s <= -0.35) return { k: 'bd', label: 'Distribusi Besar', short: 'Big Dist', emoji: '🔴' };
    if (s < -0.1) return { k: 'd', label: 'Distribusi', short: 'Dist', emoji: '🟠' };
    if (s <= 0.1) return { k: 'n', label: 'Netral', short: 'Neutral', emoji: '⚪' };
    if (s < 0.35) return { k: 'a', label: 'Akumulasi', short: 'Acc', emoji: '🟢' };
    return { k: 'ba', label: 'Akumulasi Besar', short: 'Big Acc', emoji: '🟢' };
  }
  function periodStart(G, key) {
    if (key === 'YTD') {
      for (var t = 0; t < G.nF; t++) if (G.days[G.off + t] >= G.end.slice(0, 4) + '-01-01') return t;
      return 0;
    }
    var p = PERIODS.filter(function (x) { return x.k === key; })[0] || PERIODS[2];
    return Math.max(0, G.nF - p.n);
  }
  function turnover(G, t0, t1) {
    var s = 0;
    G.brokers.forEach(function (b) { for (var t = t0; t <= t1; t++) s += b.bv[t]; });
    return s;
  }
  function insiderStats(G, fromIdx) {
    var buy = 0, sell = 0, nb = 0, ns = 0;
    G.trades.forEach(function (x) {
      if (x.idx < fromIdx) return;
      if (x.action === 'BUY') { buy += x.value; nb++; } else { sell += x.value; ns++; }
    });
    return { buy: buy, sell: sell, net: buy - sell, nb: nb, ns: ns };
  }
  // Skor Smart Money 0-100 = bandar (45%) + asing (30%) + insider (25%)
  function smartScore(G, t0, t1) {
    if (t1 == null) t1 = G.nF - 1;
    var rows = aggregate(G, t0, t1, 'all');
    var acc = accScore(rows).score;
    var fNet = G.hasForeign ? aggregate(G, t0, t1, 'F').reduce(function (a, x) { return a + x.net; }, 0) : 0;
    var tv = turnover(G, t0, t1) || 1;
    var fComp = Math.tanh(fNet / tv * 25);
    var ins = insiderStats(G, G.nP - 126);
    var iComp = ins.buy + ins.sell > 0 ? (ins.buy - ins.sell) / (ins.buy + ins.sell) : 0;
    var score = 50 + 50 * (0.45 * acc + 0.30 * fComp + 0.25 * iComp);
    return { score: clamp(Math.round(score), 0, 100), acc: acc, fNet: fNet, fComp: fComp, ins: ins, iComp: iComp, rows: rows, turnover: tv };
  }
  function scoreLabel(s) {
    if (s >= 65) return { k: 'ba', label: 'Uang besar MASUK', desc: 'Bandar, asing, dan orang dalam kompak cenderung membeli.' };
    if (s >= 55) return { k: 'a', label: 'Cenderung masuk', desc: 'Lebih banyak tanda pembelian oleh pemain besar daripada penjualan.' };
    if (s > 45) return { k: 'n', label: 'Netral, wait and see', desc: 'Pemain besar belum menunjukkan arah yang jelas.' };
    if (s > 35) return { k: 'd', label: 'Cenderung keluar', desc: 'Lebih banyak tanda penjualan oleh pemain besar.' };
    return { k: 'bd', label: 'Uang besar KELUAR', desc: 'Bandar, asing, dan orang dalam cenderung melepas saham.' };
  }

  // ─────────────────────────── CSS ───────────────────────────
  var CSS = [
    '#page-smartmoney{padding:18px 20px 40px}',
    /* overflow:hidden bawaan .page mematikan position:sticky; clip tetap mencegah scroll samping */
    '#page-smartmoney{overflow:visible!important;overflow-x:clip!important}',
    '.smm-wrap{max-width:1400px;margin:0 auto;display:flex;flex-direction:column;gap:16px}',
    '.smm-card{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow-card);padding:16px;min-width:0}',
    '.smm-head{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:flex-end;justify-content:space-between}',
    '.smm-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.smm-title h2{font-size:22px;font-weight:800;color:var(--text);letter-spacing:-.01em}',
    '.smm-badge{font-size:10px;font-weight:800;letter-spacing:.06em;padding:3px 8px;border-radius:999px;text-transform:uppercase}',
    '.smm-badge.adm{background:var(--grad);color:#fff}',
    '.smm-badge.none{background:var(--yellow-bg);color:var(--yellow);border:1px solid var(--yellow)}',
    '.smm-sub{color:var(--text2);font-size:13px;margin-top:4px;max-width:640px;line-height:1.5}',
    '.smm-pick{display:flex;flex-direction:column;gap:8px;align-items:flex-end}',
    '.smm-pick-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end}',
    '.smm-input{font:inherit;font-family:"IBM Plex Mono",monospace;font-weight:700;text-transform:uppercase;width:120px;padding:8px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg2);color:var(--text);font-size:14px}',
    '.smm-input:focus{outline:2px solid var(--accent);outline-offset:1px}',
    '.smm-btn,.smm-seg button,.smm-sel{font:inherit;font-size:12px;font-weight:700;padding:6px 12px;border-radius:999px;border:1px solid var(--border);background:var(--card);color:var(--text2);cursor:pointer;transition:all .15s}',
    '.smm-btn:hover,.smm-seg button:hover{color:var(--accent);border-color:var(--accent)}',
    '.smm-btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}',
    '[data-theme="dark"] .smm-btn.primary{color:#1a0f3c}',
    '.smm-sel{padding:6px 10px;border-radius:10px;appearance:auto}',
    '.smm-seg{display:inline-flex;gap:4px;flex-wrap:wrap}',
    '.smm-seg button.on{background:var(--green-bg);color:var(--green);border-color:var(--green)}',
    '.smm-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}',
    '.smm-toolbar .lbl{font-size:11px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.05em}',
    '.smm-h3{display:flex;align-items:center;gap:6px;font-size:16px;font-weight:800;color:var(--text);margin-bottom:4px}',
    '.smm-h3 small{font-size:11px;font-weight:600;color:var(--text3)}',
    '.smm-desc{font-size:12px;color:var(--text2);line-height:1.5;margin-bottom:12px}',
    '.smm-tip{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;border:1px solid var(--border);color:var(--text3);font-size:11px;font-weight:800;cursor:pointer;background:var(--bg2);flex-shrink:0;font-style:normal}',
    '.smm-tip:hover{color:var(--accent);border-color:var(--accent)}',
    '#smmPop{position:fixed;z-index:9999;max-width:300px;background:var(--text);color:var(--card);font-size:12px;line-height:1.5;padding:10px 12px;border-radius:10px;box-shadow:var(--shadow-card-lg);pointer-events:none;opacity:0;transition:opacity .12s}',
    '#smmPop.show{opacity:1}',
    '.smm-up{color:var(--green)!important}.smm-dn{color:var(--red)!important}',
    '.mono-n{font-family:"IBM Plex Mono",monospace;font-variant-numeric:tabular-nums}',
    /* summary */
    '.smm-sum{display:grid;grid-template-columns:minmax(280px,1.2fr) repeat(3,minmax(0,1fr));gap:12px}',
    '.smm-verdict{display:flex;gap:16px;align-items:center;position:relative;overflow:hidden}',
    '.smm-verdict::before{content:"";position:absolute;inset:0;opacity:.10;pointer-events:none}',
    '.smm-verdict.k-ba::before,.smm-verdict.k-a::before{background:var(--green)}',
    '.smm-verdict.k-bd::before,.smm-verdict.k-d::before{background:var(--red)}',
    '.smm-verdict.k-n::before{background:var(--text3)}',
    '.smm-gauge{width:150px;flex-shrink:0}',
    '.smm-verdict h4{font-size:11px;font-weight:800;color:var(--text3);text-transform:uppercase;letter-spacing:.06em}',
    '.smm-verdict .big{font-size:20px;font-weight:800;margin:2px 0 4px;color:var(--text)}',
    '.smm-verdict p{font-size:12px;color:var(--text2);line-height:1.5}',
    '.smm-verdict ul{margin:8px 0 0;padding:0;list-style:none;font-size:12px;color:var(--text2);display:flex;flex-direction:column;gap:3px}',
    '.smm-kpi h4{font-size:11px;font-weight:800;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;display:flex;align-items:center;gap:6px}',
    '.smm-kpi .v{font-size:22px;font-weight:800;margin:6px 0 2px;font-family:"IBM Plex Mono",monospace}',
    '.smm-kpi .pill{display:inline-block;font-size:11px;font-weight:800;padding:2px 8px;border-radius:999px;margin-bottom:6px}',
    '.pill.k-ba,.pill.k-a{background:var(--green-bg);color:var(--green)}',
    '.pill.k-bd,.pill.k-d{background:var(--red-bg);color:var(--red)}',
    '.pill.k-n{background:var(--bg2);color:var(--text2)}',
    '.smm-kpi p{font-size:12px;color:var(--text2);line-height:1.5}',
    '.smm-kpi b{color:var(--text)}',
    /* radar */
    '.smm-radar-cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}',
    '.smm-radar-col h5{font-size:12px;font-weight:800;margin-bottom:6px;color:var(--text2)}',
    '.smm-rrow{display:grid;grid-template-columns:56px 1fr 92px 64px;gap:8px;align-items:center;padding:6px 8px;border-radius:8px;cursor:pointer;font-size:12px}',
    '.smm-rrow:hover{background:var(--bg2)}',
    '.smm-rrow.on{background:var(--bg2);outline:1px solid var(--accent)}',
    '.smm-rrow .c{font-family:"IBM Plex Mono",monospace;font-weight:800;color:var(--accent)}',
    '.smm-rbar{height:8px;border-radius:4px;background:var(--bg3);overflow:hidden}',
    '.smm-rbar i{display:block;height:100%;border-radius:4px}',
    '.smm-rrow .n{text-align:right;font-family:"IBM Plex Mono",monospace;font-size:11px}',
    '.smm-rhead{display:grid;grid-template-columns:56px 1fr 92px 64px;gap:8px;padding:0 8px 4px;font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase}',
    '.smm-rhead span:nth-child(n+3){text-align:right}',
    /* grid */
    '.smm-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(360px,1fr);gap:16px;align-items:start}',
    '.smm-chart{position:relative;height:420px;margin-top:8px}',
    '.smm-legend{display:flex;flex-direction:column;justify-content:center;gap:2px;min-height:48px;margin-top:8px;font-size:11.5px;background:var(--bg2);border:1px solid var(--border2);border-radius:10px;padding:6px 10px}',
    '.smm-legend .d{font-weight:800;color:var(--text)}',
    /* Ringkasan · Value × Volume */
    '.smm-st-mtxt{font-size:12.5px;line-height:1.45;color:var(--text2);margin:4px 0 6px}.smm-st-mtxt b{color:var(--text)}',
    '.smm-st-map{display:block;width:100%;overflow:visible}',
    '.smm-st-map text{font-family:"IBM Plex Mono",monospace;font-size:9.5px;font-weight:600;fill:var(--text3)}',
    '.smm-st-map .q1{fill:var(--st-disb)}.smm-st-map .q4{fill:var(--st-accb)}',
    '.smm-st-map .ax{stroke:var(--border);stroke-width:1}.smm-st-map .pxl{stroke:var(--text3);stroke-dasharray:3 3}',
    '.smm-st-map .qt.d{fill:var(--st-dis)}.smm-st-map .qt.a{fill:var(--st-acc)}.smm-st-map .ql{fill:var(--text2)}',
    '.smm-st-map .bb circle{stroke-width:2;fill-opacity:.22}.smm-st-map .bb.a circle{fill:var(--st-acc);stroke:var(--st-acc)}.smm-st-map .bb.d circle{fill:var(--st-dis);stroke:var(--st-dis)}',
    '.smm-st-map .bc{fill:var(--text);font-weight:800;font-size:9.5px;paint-order:stroke;stroke:var(--bg2);stroke-width:2.5px}.smm-st-map .bv{fill:var(--text2);paint-order:stroke;stroke:var(--bg2);stroke-width:3px}.smm-st-map .bc2{fill:var(--text);font-weight:800}',
    '.smm-st-tbl{display:flex;flex-direction:column;margin-top:6px}',
    '.smm-st-tr{display:grid;grid-template-columns:58px minmax(0,1.5fr) minmax(0,1fr) 62px 78px;gap:8px;align-items:center;padding:6px 2px;border-top:1px solid var(--border2);font-family:"IBM Plex Mono",monospace;font-size:12px}',
    '.smm-st-tr.h{border-top:0;padding-top:0;font-family:inherit;font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--text3)}',
    '.smm-st-tr>span:nth-child(n+2){text-align:right}',
    '.smm-st-tr .c{display:flex;align-items:center;gap:5px;font-weight:800;color:var(--text)}.smm-st-tr .c i{width:7px;height:7px;border-radius:50%;flex-shrink:0}',
    '.smm-st-tr .v{display:flex;flex-direction:column;align-items:flex-end;gap:3px}.smm-st-tr.a .v b{color:var(--st-acc)}.smm-st-tr.d .v b{color:var(--st-dis)}',
    '.smm-st-tr .v em{display:block;width:100%;height:4px;border-radius:2px;background:var(--bg3);overflow:hidden;direction:rtl}.smm-st-tr .v em i{display:block;height:100%;border-radius:2px}',
    '.smm-st-tr.a .v em i{background:var(--st-acc)}.smm-st-tr.d .v em i{background:var(--st-dis)}',
    '.smm-st-tr .l,.smm-st-tr .p{color:var(--text2)}.smm-st-tr .vs{font-weight:700;white-space:nowrap}',
    '@container (max-width:460px){.smm-st-tr{grid-template-columns:42px minmax(0,1.2fr) minmax(0,1fr) 46px 64px;gap:5px;font-size:10.5px}.smm-st-tr.h{font-size:8.5px;letter-spacing:.02em}}',
    /* Broker Distribution · Orbit */
    '.smm-ob,.smm-vx,.smm-bs{display:flex;flex-direction:column;gap:10px;margin-top:10px;container-type:inline-size}',
    '.smm-st-tbl.m-value .smm-st-tr,.smm-st-tbl.m-volume .smm-st-tr{grid-template-columns:58px minmax(0,1fr) 62px 78px}',
    '@container (max-width:460px){.smm-st-tbl.m-value .smm-st-tr,.smm-st-tbl.m-volume .smm-st-tr{grid-template-columns:46px minmax(0,1fr) 50px 66px}}',
    '.smm-ob-top{display:flex;justify-content:space-between;align-items:flex-end;gap:10px;flex-wrap:wrap}',
    '.smm-ob-kick{font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text3)}',
    '.smm-ob-title{font-size:22px;font-weight:800;color:var(--text);line-height:1.2}',
    '.smm-ob-top .smm-sel{max-width:180px}',
    '.smm-vx-px{text-align:right;font-family:"IBM Plex Mono",monospace}.smm-vx-px small{display:block;font-size:10px;color:var(--text3);font-family:inherit}.smm-vx-px b{font-size:20px;color:var(--text)}',
    '.smm-vx-rng{font-size:13px;font-weight:700;color:var(--text2);margin-top:2px}',
    '.smm-vx-head{font-size:14.5px;line-height:1.4;color:var(--text2);margin-top:4px}.smm-vx-head b{color:var(--text)}',
    '.smm-ob-box{background:var(--bg2);border:1px solid var(--border2);border-radius:14px;padding:10px 12px;min-width:0}',
    '.smm-ob-bar{display:flex;height:14px;border-radius:5px;overflow:hidden;margin-top:8px;background:var(--bg3);gap:2px}',
    '.smm-ob-bar i{display:block;height:100%}',
    '.smm-ob .f{--c:#ef4444}.smm-ob .s{--c:#2dd4bf}.smm-ob .d{--c:#8b5cf6}.smm-ob .b{--c:#10b981}',
    '.smm-ob-bar i{background:var(--c)}.smm-ob-bar i.s{background:repeating-linear-gradient(135deg,var(--c) 0 5px,rgba(45,212,191,.55) 5px 9px)}',
    '.smm-ob-leg{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:6px;font-size:11.5px;font-weight:700;color:var(--text2)}',
    '.smm-ob-leg span{display:inline-flex;align-items:center;gap:5px;color:var(--c)}.smm-ob-leg i{width:9px;height:9px;border-radius:3px;background:var(--c)}',
    '.smm-ob-head{font-size:15px;font-weight:800;line-height:1.35;color:var(--text);margin-top:8px;text-wrap:balance}',
    '.smm-ob-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}',
    '@container (min-width:720px){.smm-ob-grid{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr)}}',
    '.smm-ob-svg{display:block;width:100%;overflow:visible}',
    '.smm-ob-svg .ring{fill:none;stroke:var(--border);stroke-dasharray:2 4}',
    '.smm-ob-svg .ctr{fill:none;stroke:var(--st-acc,#2dd4bf);stroke-opacity:.35;stroke-width:6}.smm-ob-svg .ctr2{fill:var(--card);stroke:#2dd4bf;stroke-width:2.5}',
    '.smm-ob-svg text{font-family:"IBM Plex Mono",monospace}',
    '.smm-ob-svg .cc{font-size:17px;font-weight:800;fill:var(--text)}.smm-ob-svg .cv{font-size:9.5px;font-weight:700;fill:var(--text2)}',
    '.smm-ob-svg .c{font-size:11px;font-weight:800;fill:var(--text)}.smm-ob-svg .sl{font-size:8px;fill:var(--text3)}',
    '.smm-ob-svg .v{font-size:9.5px;font-weight:700;fill:var(--text2);paint-order:stroke;stroke:var(--bg2);stroke-width:3px}',
    '.smm-ob-svg .sat{cursor:pointer}.smm-ob-svg .sat.self{cursor:default}.smm-ob-svg .sat:hover circle{fill-opacity:.32}',
    '.smm-ob-list{display:flex;flex-direction:column;gap:6px;margin-top:8px}',
    '.smm-ob-row{display:grid;grid-template-columns:72px minmax(0,1fr) 70px 36px;gap:8px;align-items:center;font-size:12px}',
    '.smm-ob-row .c{display:flex;align-items:center;gap:4px}.smm-ob-row .c small{font-size:9px;color:var(--text3)}',
    '.smm-ob-row .t{height:10px;border-radius:4px;background:var(--bg3);overflow:hidden}.smm-ob-row .t i{display:block;height:100%;border-radius:4px}',
    '.smm-ob-row.rest .t{background:none;height:auto;font-size:11px;color:var(--text3)}',
    '.smm-ob-row .n,.smm-ob-row .p{text-align:right;font-family:"IBM Plex Mono",monospace;font-weight:700}.smm-ob-row .p{color:var(--text3)}',
    '@container (max-width:380px){.smm-ob-title{font-size:19px}.smm-ob-row{grid-template-columns:62px minmax(0,1fr) 62px 32px;gap:6px;font-size:11px}.smm-ob-top .smm-sel{max-width:none;width:100%}}',
    '.smm-obf-hd{display:flex;justify-content:space-between;font-weight:800;font-size:13px;margin:8px 0 6px}',
    '.smm-obf{display:block;width:100%;overflow:visible}',
    '.smm-obf .gh{fill:var(--text3);opacity:.07}',
    '.smm-obf .mn{opacity:.62;transition:opacity .15s;cursor:default}.smm-obf .mn:hover{opacity:.9}',
    '.smm-obf .sel{cursor:pointer}.smm-obf .sel:hover rect:first-child{opacity:.75}',
    '.smm-obf .lb{fill:var(--card);opacity:.9}',
    '.smm-obf text{font-family:"IBM Plex Mono",monospace;font-size:11.5px}.smm-obf .cd{font-weight:800}.smm-obf .vl{font-weight:700;fill:var(--text)}',
    /* Popup (sheet) */
    '.smm-noscroll,.smm-noscroll body{overflow:hidden}',
    '.smm-sheet-bg{position:fixed;inset:0;z-index:10000;background:rgba(10,6,24,.55);display:flex;align-items:center;justify-content:center;opacity:0;pointer-events:none;transition:opacity .18s;-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px)}',
    '.smm-sheet-bg.open{opacity:1;pointer-events:auto}',
    '.smm-sheet{position:relative;width:min(560px,calc(100vw - 32px));max-height:min(86vh,820px);display:flex;flex-direction:column;background:var(--card);color:var(--text);border:1px solid var(--border);border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.35);transform:translateY(12px);transition:transform .2s}',
    '.smm-sheet.smm-sheet-sm{width:min(440px,calc(100vw - 32px))}.smm-sheet.smm-sheet-lg{width:min(860px,calc(100vw - 32px))}',
    '.smm-sheet-bg.open .smm-sheet{transform:none}',
    '.nav-tab.smm-nav.smm-locked{opacity:.55}.nav-tab.smm-nav.smm-locked::before{content:"🔒 ";font-size:11px;opacity:.85;margin-right:2px}',
    '.smm-sheet-bg.anchored{background:rgba(10,6,24,.25);-webkit-backdrop-filter:none;backdrop-filter:none}',
    '.smm-sheet-bg.anchored .smm-sheet{position:fixed;margin:0}',
    '.smm-dp-free{margin:8px 2px 0;font-size:11.5px;line-height:1.45;color:var(--text3)}',
    '.smm-uppop{position:fixed;inset:0;z-index:10050;background:rgba(8,5,25,.72);display:flex;align-items:center;justify-content:center;padding:20px;opacity:0;transition:opacity .2s}',
    '.smm-uppop.show{opacity:1}',
    '.smm-uppop-box{background:var(--card);color:var(--text);border:1px solid var(--border);border-radius:16px;max-width:400px;width:100%;padding:26px 24px;text-align:center;box-shadow:0 16px 60px rgba(0,0,0,.45)}',
    '.smm-uppop-box .e{font-size:38px;margin-bottom:8px}.smm-uppop-box .t{font-size:17px;font-weight:800;margin-bottom:8px;line-height:1.25}',
    '.smm-uppop-box .b{font-size:13.5px;color:var(--text2);line-height:1.55;margin-bottom:18px}',
    '.smm-uppop-box .r{display:flex;gap:10px}.smm-uppop-box .r button{flex:1;font:inherit;cursor:pointer;border:0;border-radius:10px;font-size:14px;font-weight:800;padding:11px 16px;background:var(--accent);color:#fff}',
    '.smm-uppop-box .r button.alt{background:transparent;color:var(--text);border:1px solid var(--border)}.smm-uppop-box .r button:hover{filter:brightness(1.08)}',
    '.smm-sheet-grip{display:none;width:44px;height:5px;border-radius:3px;background:var(--border);margin:8px auto 0;flex-shrink:0}',
    '.smm-sheet-in{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:16px 18px 18px}',
    '.smm-sh-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:12px}',
    '.smm-sh-title{font-size:17px;font-weight:800;line-height:1.3}.smm-sh-sub{font-size:12px;color:var(--text3);margin-top:2px}',
    '.smm-sh-x{flex-shrink:0;width:32px;height:32px;border-radius:50%;border:1px solid var(--border);background:var(--bg2);color:var(--text2);font-size:20px;line-height:1;cursor:pointer}',
    '.smm-sh-x:hover{color:var(--accent);border-color:var(--accent)}',
    '.smm-sh-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}',
    '.smm-sh-search{position:relative;flex:1 1 180px;min-width:0}.smm-sh-search .smm-input{width:100%}',
    '.smm-sh-foot{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-top:14px;padding-top:12px;border-top:1px solid var(--border2)}',
    '.smm-datebtn{font:inherit;font-size:12.5px;font-weight:700;display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:8px 12px;border-radius:999px;border:1px solid var(--border);background:var(--bg2);color:var(--green);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.smm-datebtn span{overflow:hidden;text-overflow:ellipsis}.smm-datebtn:hover{border-color:var(--green)}',
    '.smm-datebar2{display:flex;align-items:center;gap:6px;margin:8px 0 10px}',
    '.smm-datebar2 .smm-datebtn{flex:1 1 auto;justify-content:center;min-width:0}',
    '.smm-datebar2 .smm-sel{flex-shrink:0}',
    '.smm-dnav{flex-shrink:0;width:34px;height:34px;border-radius:50%;border:1px solid var(--border);background:var(--card);color:var(--green);font-size:18px;cursor:pointer}',
    '.smm-dnav:disabled{opacity:.3;cursor:default}',
    '.smm-cdate{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%}',
    '.smm-cdate .smm-datebtn{padding:6px 11px;font-size:12px;min-width:0}',
    '.smm-cdate b.p{font-weight:800}',
    '.smm-cdate.own .smm-datebtn{border-color:var(--green);background:var(--green-bg)}',
    '.smm-cdx{flex-shrink:0;width:30px;height:30px;border-radius:50%;border:1px solid var(--border);background:var(--card);color:var(--text2);font-size:15px;line-height:1;cursor:pointer}',
    '.smm-cdx:hover{border-color:var(--green);color:var(--green)}.smm-cdx[hidden]{display:none}',
    '.smm-cols3 .smm-cdate,.smm-flowrow>#smmVxvCard .smm-cdate{flex:1 1 100%}.smm-cols3 .smm-cdate .smm-datebtn,.smm-flowrow>#smmVxvCard .smm-cdate .smm-datebtn{flex:1 1 auto;justify-content:center}',
    /* pilihan tanggal */
    '.smm-dp-list{display:flex;flex-direction:column}',
    '.smm-dp-opt{display:flex;justify-content:space-between;align-items:center;font:inherit;font-size:14px;font-weight:600;color:var(--text);background:none;border:0;border-radius:10px;padding:11px 6px;cursor:pointer;text-align:left}',
    '.smm-dp-opt:hover{background:var(--bg2)}',
    '.smm-dp-opt i{width:20px;height:20px;border-radius:50%;border:2px solid var(--text3);flex-shrink:0;position:relative}',
    '.smm-dp-opt.on i{border-color:var(--green);background:var(--green)}',
    '.smm-dp-opt.on i:after{content:"";position:absolute;left:5px;top:2px;width:5px;height:9px;border:solid var(--card);border-width:0 2px 2px 0;transform:rotate(45deg)}',
    '.smm-dp-row{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:10px;padding-top:12px;border-top:1px solid var(--border2)}',
    '.smm-dp-f .l{display:block;font-size:13px;font-weight:800;margin-bottom:6px}',
    '.smm-dp-step{display:flex;align-items:center;border-bottom:1px solid var(--border);padding-bottom:4px}',
    '.smm-dp-step button{width:30px;height:30px;border:0;background:none;color:var(--text2);font-size:18px;cursor:pointer;flex-shrink:0}',
    '.smm-dp-step button:disabled{opacity:.3;cursor:default}',
    '.smm-dp-d{position:relative;flex:1;text-align:center;font-size:14px;cursor:pointer}',
    '.smm-dp-in{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}',
    '.smm-dp-in::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%;cursor:pointer}',
    '.smm-dp-apply{display:block;width:100%;margin-top:16px;padding:13px;border:0;border-radius:12px;background:var(--green);color:#fff;font:inherit;font-size:15px;font-weight:800;cursor:pointer}',
    '[data-theme="dark"] .smm-dp-apply{color:#06281a}',
    /* popup broker */
    '.smm-bx-kpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:12px}',
    '.smm-bx-kpi>div{background:var(--bg2);border:1px solid var(--border2);border-radius:10px;padding:8px 10px;min-width:0}',
    '.smm-bx-kpi span{display:block;font-size:10.5px;color:var(--text3);font-weight:700}.smm-bx-kpi b{display:block;font-family:"IBM Plex Mono",monospace;font-size:13.5px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.smm-bx-kpi b small{font-size:10px;color:var(--text3)}',
    '.smm-bx-tabs{display:none;margin-bottom:10px}',
    '.smm-bp-tabs{margin-bottom:10px}',
    '.smm-bx-h.pl,.smm-bx-r.pl{grid-template-columns:minmax(0,.95fr) minmax(0,1.2fr) minmax(0,.9fr) minmax(0,.9fr) minmax(0,1.05fr);gap:4px}',
    '.smm-bx-r.pl{align-items:start}.smm-bx-r.pl em{display:block;font-style:normal;font-size:10px;font-weight:700;color:var(--text3);margin-top:1px;white-space:nowrap}',
    '.smm-bx-r.pl .v em.smm-up{color:var(--green)}.smm-bx-r.pl .v em.smm-dn{color:var(--red)}',
    '.smm-bx-r.pl>span{overflow:hidden;text-overflow:ellipsis}',
    '@media (max-width:480px){.smm-bx-h.pl,.smm-bx-r.pl{font-size:10.5px;gap:3px}.smm-bx-r.pl em{font-size:9px}}',
    '.smm-bx-cols{display:grid;grid-template-columns:1fr 1fr;gap:14px}',
    '.smm-bx-col{min-width:0}',
    '.smm-bx-h,.smm-bx-r{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,.9fr) minmax(0,.8fr);gap:6px;align-items:center}',
    '.smm-bx-h{font-size:10.5px;font-weight:800;color:var(--text3);text-transform:uppercase;letter-spacing:.04em;padding:6px 6px 4px}',
    '.smm-bx-h span:nth-child(n+2),.smm-bx-r span:nth-child(n+2){text-align:right}',
    '.smm-bx-r{position:relative;width:100%;font:inherit;font-family:"IBM Plex Mono",monospace;font-size:12px;color:var(--text2);background:none;border:0;border-top:1px solid var(--border2);padding:8px 6px;cursor:pointer;text-align:left;overflow:hidden}',
    '.smm-bx-r:hover{background:var(--bg2)}',
    '.smm-bx-r .c{font-weight:800;color:var(--text);display:flex;align-items:center;gap:6px}.smm-bx-r .c small{font-size:9.5px;color:var(--text3);width:16px;text-align:right}',
    '.smm-bx-r .v{font-weight:800}.smm-bx-col.b .smm-bx-r .v{color:var(--green)}.smm-bx-col.s .smm-bx-r .v{color:var(--red)}',
    '.smm-bx-r i{position:absolute;left:0;bottom:0;height:2px;border-radius:2px}.smm-bx-col.b .smm-bx-r i{background:var(--green)}.smm-bx-col.s .smm-bx-r i{background:var(--red)}',
    '.smm-bx-col .smm-st-lbl span{letter-spacing:0;text-transform:none}',
    /* popup nama */
    '.smm-pp-sugg{margin-top:4px;background:var(--card);border:1px solid var(--border);border-radius:10px;box-shadow:var(--shadow-card-lg);max-height:240px;overflow:auto}',
    '.smm-pp-sugg button{display:block;width:100%;text-align:left;font:inherit;font-size:13px;font-weight:600;color:var(--text);background:none;border:0;padding:9px 12px;cursor:pointer}',
    '.smm-pp-sugg button:hover{background:var(--bg2);color:var(--accent)}',
    '.smm-pp-tabs{margin-bottom:8px}',
    '#smmPpQ{text-transform:none}',
    '.smm-pp-list{display:flex;flex-direction:column}',
    '.smm-pp-st,.smm-pp-tx,.smm-pp-h{display:grid;align-items:center;gap:8px;width:100%;font:inherit;font-size:12.5px;color:var(--text2);background:none;border:0;border-top:1px solid var(--border2);padding:9px 6px;cursor:pointer;text-align:left}',
    '.smm-pp-st:hover,.smm-pp-tx:hover,.smm-pp-h:hover{background:var(--bg2)}',
    '.smm-pp-st{grid-template-columns:minmax(0,1.2fr) minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr)}',
    '.smm-pp-st .c{font-weight:800;color:var(--text);display:flex;flex-direction:column;min-width:0}.smm-pp-st .c small{font-weight:600;font-size:10.5px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.smm-pp-st .bars{display:flex;flex-direction:column;gap:3px}.smm-pp-st .bars i{display:block;height:5px;border-radius:3px;min-width:2px}.smm-pp-st .bars i.b{background:var(--green)}.smm-pp-st .bars i.s{background:var(--red)}',
    '.smm-pp-st .n{display:flex;flex-direction:column;align-items:flex-end;font-family:"IBM Plex Mono",monospace;font-size:11.5px}',
    '.smm-pp-st .d{text-align:right;font-size:11px;color:var(--text3)}',
    '.smm-pp-tx{grid-template-columns:72px 54px 44px minmax(0,1fr) 74px}',
    '.smm-pp-tx .c{font-weight:800;color:var(--text)}.smm-pp-tx .a{font-size:11px;font-weight:800;border-radius:6px;padding:2px 0;text-align:center}',
    '.smm-pp-tx .a.b{background:var(--green-bg);color:var(--green)}.smm-pp-tx .a.s{background:var(--red-bg);color:var(--red)}',
    '.smm-pp-tx .n{font-family:"IBM Plex Mono",monospace;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.smm-pp-tx .v{text-align:right;font-family:"IBM Plex Mono",monospace;font-weight:800}',
    '.smm-pp-h{grid-template-columns:60px minmax(0,1fr) 70px}.smm-pp-h .c{font-weight:800;color:var(--text)}.smm-pp-h b{text-align:right;font-family:"IBM Plex Mono",monospace;color:var(--text)}',
    '.bk[data-act]{cursor:pointer}.bk[data-act]:hover{text-decoration:underline}',
    '[data-act="bkpop"]{cursor:pointer}',
    '@media (max-width:640px){',
      '.smm-sheet-bg{align-items:flex-end}',
      '.smm-sheet,.smm-sheet.smm-sheet-sm,.smm-sheet.smm-sheet-lg{width:100%;max-height:92vh;border-radius:18px 18px 0 0;border-bottom:0;transform:translateY(40px)}',
      '.smm-sheet-grip{display:block}',
      '.smm-sheet-in{padding:10px 14px calc(16px + env(safe-area-inset-bottom))}',
      '.smm-bx-kpi{grid-template-columns:1fr 1fr}',
      '.smm-bx-tabs{display:flex}.smm-bx-tabs button{flex:1}',
      '.smm-bx-cols{grid-template-columns:1fr}.smm-bx-cols.side-b .smm-bx-col.s,.smm-bx-cols.side-s .smm-bx-col.b{display:none}',
      '.smm-pp-st{grid-template-columns:minmax(0,1fr) minmax(0,.9fr) auto}.smm-pp-st .d{grid-column:1/-1;text-align:left;margin-top:-4px}',
      '.smm-pp-tx{grid-template-columns:62px 48px 40px minmax(0,1fr) 64px;font-size:11.5px;gap:6px}',
      '.smm-datebar2{flex-wrap:wrap}.smm-datebar2 .smm-datebtn{order:2;flex:1 1 calc(100% - 84px)}.smm-datebar2 .smm-dnav[data-act="dprev"]{order:1}.smm-datebar2 .smm-dnav[data-act="dnext"]{order:3}.smm-datebar2 .smm-sel{order:4;width:100%}',
    '}',
    /* Broker Summary */
    '.smm-bs .smm-totals{margin-top:10px}',
    '.smm-bst th.s{cursor:pointer}.smm-bst th.s:hover,.smm-bst th.on{color:var(--accent)}',
    '.smm-bst td.cd{cursor:pointer}.smm-bst td.cd.on{background:var(--bg3)}',
    '#smmBSumCard .smm-datebar{margin-top:8px}#smmBSumCard .smm-actsel{margin-bottom:10px}',
    '.smm-bst-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:0 -4px;padding:0 4px}',
    '.smm-bst{width:100%;min-width:560px;border-collapse:collapse;font-family:"IBM Plex Mono",monospace;font-size:11.5px}',
    '.smm-bst th{font-family:inherit;font-size:10.5px;font-weight:800;color:var(--text3);text-align:right;padding:6px 5px;border-bottom:1px solid var(--border2);white-space:nowrap}',
    '.smm-bst td{text-align:right;padding:7px 5px;white-space:nowrap;border-bottom:1px solid var(--border2)}',
    '.smm-bst tr:last-child td{border-bottom:0}',
    '.smm-bst .cd{text-align:left}.smm-bst td.cd{font-weight:800}',
    '.smm-bst th.cd:first-child,.smm-bst td.cd:first-child{position:sticky;left:0;background:var(--bg2);z-index:1}',
    '.smm-bst .sep{padding-right:12px}',
    '.smm-bst td.b{color:var(--green)}.smm-bst td.s{color:var(--red)}',
    '.smm-bst-box .smm-more{margin-top:8px}',
    '.smm-cardnote{font-size:12px;line-height:1.5;color:var(--text2);background:var(--bg2);border:1px dashed var(--border);border-radius:10px;padding:8px 10px}.smm-cardnote b{color:var(--text)}',
    '.smm-bs-meter{position:relative;height:10px;border-radius:5px;margin-top:10px;background:linear-gradient(90deg,var(--st-dis),var(--bg3) 50%,var(--st-acc))}',
    '.smm-bs-meter i{position:absolute;top:-4px;width:4px;height:18px;margin-left:-2px;border-radius:2px;background:var(--text);box-shadow:0 0 0 2px var(--bg2)}',
    '.smm-bs .smm-meter-lbl{margin-top:4px}',
    '.smm-bs-head,.smm-bs-shead{font-size:15px;font-weight:800;line-height:1.35;color:var(--text);margin:8px 0 10px;text-wrap:balance}',
    '.smm-bs-shead{margin:6px 0 0}',
    '.smm-bs-th{display:grid;grid-template-columns:1fr auto 1fr;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text3);margin-bottom:6px}',
    '.smm-bs-th span:nth-child(2){text-align:center}.smm-bs-th span:last-child{text-align:right}',
    '.smm-bs-row{display:grid;grid-template-columns:52px minmax(0,1fr) 44px 44px minmax(0,1fr) 52px;align-items:center;gap:4px;font-size:11.5px;padding:3px 0}',
    '.smm-bs-row .nv{font-family:"IBM Plex Mono",monospace;font-weight:700;font-size:11px}.smm-bs-row .nv.d{color:var(--st-dis)}.smm-bs-row .nv.a{color:var(--st-acc);text-align:right}',
    '.smm-bs-row .br{display:flex;height:9px}.smm-bs-row .br.l{justify-content:flex-end}',
    '.smm-bs-row .br i{display:block;height:100%;border-radius:4px}.smm-bs-row .br.l i{background:var(--st-dis)}.smm-bs-row .br.r i{background:var(--st-acc)}',
    '.smm-bs-row .cd{display:flex;align-items:center;gap:4px;font-weight:800;color:var(--text)}.smm-bs-row .cd.l{justify-content:flex-end}',
    '.smm-bs .dt{display:inline-block;width:6px;height:6px;border-radius:50%;flex-shrink:0}',
    '.smm-bs-leg{display:flex;gap:12px;flex-wrap:wrap;margin-top:8px;font-size:11px;color:var(--text2)}.smm-bs-leg i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}',
    '.smm-bs-ord{display:flex;flex-direction:column;gap:8px;margin-top:10px}',
    '.smm-bs-orow{display:grid;grid-template-columns:50px minmax(0,1fr) 64px;align-items:center;gap:8px;font-size:12px}',
    '.smm-bs-orow .cd{display:flex;align-items:center;gap:5px;font-weight:800;color:var(--text)}',
    '.smm-bs-orow .tr{position:relative;height:4px;border-radius:2px;background:var(--bg3)}.smm-bs-orow .tr i{display:block;height:100%;border-radius:2px;background:var(--st-acc)}',
    '.smm-bs-orow .tr em{position:absolute;top:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:var(--st-acc);box-shadow:0 0 0 2px var(--bg2)}',
    '.smm-bs-orow .nv{text-align:right;font-family:"IBM Plex Mono",monospace;font-weight:700;font-size:11.5px;color:var(--text)}',
    '@container (max-width:360px){.smm-bs-row{grid-template-columns:46px minmax(0,1fr) 38px 38px minmax(0,1fr) 46px;font-size:10.5px}.smm-bs-row .nv{font-size:10px}}',
    /* Broker Flow · Ringkasan */
    '#smmFlowCard [hidden]{display:none!important}',
    '.smm-st,.smm-vx,.smm-ob,.smm-bs{--st-acc:#0d9488;--st-dis:#ea580c;--st-accb:rgba(13,148,136,.10);--st-disb:rgba(234,88,12,.10);--st-accl:rgba(13,148,136,.35);--st-disl:rgba(234,88,12,.35);container-type:inline-size;display:flex;flex-direction:column;gap:10px;margin-top:10px}',
    '.smm-cols3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;align-items:stretch}',
    '@media (max-width:1180px){.smm-cols3{grid-template-columns:repeat(2,minmax(0,1fr))}.smm-cols3>#smmCalCard{grid-column:1/-1}}',
    '@media (max-width:760px){.smm-cols3{grid-template-columns:minmax(0,1fr)}}',
    '.smm-cols3>.smm-card{min-width:0;display:flex;flex-direction:column}',
    '.smm-cols3>.smm-card>.smm-bs,.smm-cols3>.smm-card>.smm-ob,.smm-cols3>.smm-card>.smm-vx{flex:1 1 auto}',
    '.smm-cols3>.smm-card>.smm-bs>:last-child,.smm-cols3>.smm-card>.smm-ob>:last-child,.smm-cols3>.smm-card>.smm-vx>:last-child{flex:1 1 auto}',
    '.smm-cols3 .smm-ob-grid{align-content:start}',
    '.smm-flowrow>#smmVxvCard{min-width:0;display:flex;flex-direction:column}',
    '.smm-flowrow>#smmVxvCard>.smm-vx{flex:1 1 auto}.smm-flowrow>#smmVxvCard>.smm-vx>:last-child{flex:1 1 auto}',
    '[data-theme="dark"] .smm-st,[data-theme="dark"] .smm-vx,[data-theme="dark"] .smm-ob,[data-theme="dark"] .smm-bs{--st-acc:#2dd4bf;--st-dis:#fb923c;--st-accb:rgba(45,212,191,.12);--st-disb:rgba(251,146,60,.12);--st-accl:rgba(45,212,191,.38);--st-disl:rgba(251,146,60,.38)}',
    '.smm-st-top{display:flex;justify-content:space-between;align-items:flex-end;gap:10px;flex-wrap:wrap}',
    '.smm-st-top .cd{font-size:11px;font-weight:800;letter-spacing:.1em;color:var(--text3)}',
    '.smm-st-top .px{font-family:"IBM Plex Mono",monospace;font-size:28px;font-weight:800;line-height:1.05;color:var(--text)}',
    '.smm-st-top .ch{text-align:right;font-family:"IBM Plex Mono",monospace;font-size:13px;font-weight:800}',
    '.smm-st-top .ch small{display:block;font-family:inherit;font-size:11px;font-weight:600;color:var(--text3);margin-top:2px}',
    '.smm-st-hero{background:var(--bg2);border:1px solid var(--border2);border-radius:14px;padding:12px 14px;border-left:3px solid var(--text3)}',
    '.smm-st-hero.a{border-left-color:var(--st-acc)}.smm-st-hero.d{border-left-color:var(--st-dis)}',
    '.smm-st-kick,.smm-st-lbl{font-size:10.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--text3)}',
    '.smm-st-head{font-size:18px;font-weight:800;line-height:1.3;color:var(--text);margin:4px 0 10px;text-wrap:balance}',
    '.smm-st-camps{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
    '.smm-st-camp{border-radius:10px;padding:8px 10px;min-width:0}',
    '.smm-st-camp.a{background:var(--st-accb);border:1px solid var(--st-accl)}.smm-st-camp.d{background:var(--st-disb);border:1px solid var(--st-disl)}',
    '.smm-st-camp .l{font-size:11px;font-weight:700;color:var(--text2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.smm-st-camp .l b{color:var(--text)}',
    '.smm-st-camp .v{font-family:"IBM Plex Mono",monospace;font-size:20px;font-weight:800;margin-top:2px}',
    '.smm-st-camp.a .v{color:var(--st-acc)}.smm-st-camp.d .v{color:var(--st-dis)}',
    '.smm-st-body{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}',
    '.smm-st-box{background:var(--bg2);border:1px solid var(--border2);border-radius:14px;padding:10px 12px;min-width:0}',
    '.smm-st-lbl{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0 2px}',
    '.smm-st-lbl span{display:inline-flex;align-items:center;gap:5px;letter-spacing:0;text-transform:none;font-weight:700}',
    '.smm-st-lbl i.a,.smm-st-lbl i.d{display:inline-block;width:9px;height:9px;border-radius:3px}.smm-st-lbl i.a{background:var(--st-acc)}.smm-st-lbl i.d{background:var(--st-dis);margin-left:6px}',
    '.smm-st-read{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:11.5px;color:var(--text2);min-height:18px}',
    '.smm-st-read b{color:var(--text)}.smm-st-read .a b{color:var(--st-acc)}.smm-st-read .d b{color:var(--st-dis)}',
    '.smm-st-plots{position:relative;touch-action:pan-y;cursor:crosshair;-webkit-user-select:none;user-select:none}',
    '.smm-st-plots svg{display:block;width:100%;overflow:visible}',
    '.smm-st-plots text{font-family:"IBM Plex Mono",monospace;font-size:10px;font-weight:600}',
    '.smm-st-plots .pl{fill:none;stroke:var(--text);stroke-width:1.8;stroke-linejoin:round}',
    '.smm-st-plots .pa{fill:url(#smmStGp)}.smm-st-plots .gp0{stop-color:var(--text);stop-opacity:.16}.smm-st-plots .gp1{stop-color:var(--text);stop-opacity:0}',
    '.smm-st-plots .pk{fill:var(--text2)}.smm-st-plots .pt{fill:var(--text2)}',
    '.smm-st-plots .ld{fill:var(--card);stroke:var(--text);stroke-width:2}',
    '.smm-st-plots .tl{stroke:var(--text3);stroke-width:1;stroke-dasharray:3 3}.smm-st-plots .tt{fill:var(--text);font-weight:700}',
    '.smm-st-plots .zl{stroke:var(--text3);stroke-width:1;stroke-dasharray:2 3;opacity:.7}',
    '.smm-st-plots .al{fill:none;stroke:var(--st-acc);stroke-width:2}.smm-st-plots .dl{fill:none;stroke:var(--st-dis);stroke-width:2}',
    '.smm-st-plots .aa{fill:url(#smmStGa)}.smm-st-plots .da{fill:url(#smmStGd)}',
    '.smm-st-plots .ga0{stop-color:var(--st-acc);stop-opacity:.38}.smm-st-plots .ga1{stop-color:var(--st-acc);stop-opacity:.04}',
    '.smm-st-plots .gd0{stop-color:var(--st-dis);stop-opacity:.38}.smm-st-plots .gd1{stop-color:var(--st-dis);stop-opacity:.04}',
    '.smm-st-plots .na,.smm-st-plots .nd,.smm-st-plots .pt,.smm-st-plots .tt{paint-order:stroke;stroke:var(--bg2);stroke-width:3px;stroke-linejoin:round}',
    '.smm-st-plots .na{fill:var(--st-acc)}.smm-st-plots .nd{fill:var(--st-dis)}.smm-st-plots .xt{fill:var(--text3)}',
    '.smm-st-x{position:absolute;top:22px;bottom:22px;width:0;border-left:1px solid var(--accent);pointer-events:none;display:none}',
    '.smm-st-note{margin:10px 0 0;font-size:11px;line-height:1.45;color:var(--text3)}',
    '.smm-st-bars{display:flex;flex-direction:column;gap:7px;margin-top:8px}',
    '.smm-st-bar{display:grid;grid-template-columns:52px minmax(0,1fr) 78px;align-items:center;gap:8px;font-size:12px}',
    '.smm-st-bar .c{display:flex;align-items:center;gap:5px;font-weight:800;color:var(--text)}.smm-st-bar .c i{width:7px;height:7px;border-radius:50%;flex-shrink:0}',
    '.smm-st-bar .t{height:12px;border-radius:4px;background:var(--bg3);overflow:hidden}.smm-st-bar .t i{display:block;height:100%;border-radius:4px}',
    '.smm-st-bar.a .t i{background:var(--st-acc)}.smm-st-bar.d .t i{background:var(--st-dis)}',
    '.smm-st-bar .n{text-align:right;font-family:"IBM Plex Mono",monospace;font-weight:700;font-size:11.5px}.smm-st-bar.a .n{color:var(--st-acc)}.smm-st-bar.d .n{color:var(--st-dis)}',
    '@container (min-width:640px){.smm-st-head{font-size:20px}.smm-st-camp .v{font-size:22px}}',
    '@container (max-width:360px){.smm-st-top .px{font-size:24px}.smm-st-head{font-size:16px}.smm-st-camp .v{font-size:17px}.smm-st-bar{grid-template-columns:46px minmax(0,1fr) 70px}}',
    '.smm-legend .row{display:flex;gap:10px;flex-wrap:wrap}',
    '.smm-legend .row span{white-space:nowrap}',
    '.smm-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center}',
    '.smm-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 8px 5px 10px;border-radius:8px;font-size:12px;font-weight:800;cursor:pointer;border:1px solid transparent;user-select:none}',
    '.smm-chip .dot{width:8px;height:8px;border-radius:50%}',
    '.smm-chip .x{opacity:.55;font-size:14px;line-height:1;padding:0 2px}',
    '.smm-chip .x:hover{opacity:1}',
    '.smm-chip.t-F{background:var(--red-bg)}.smm-chip.t-B,.smm-chip.t-D{background:var(--green-bg)}',
    '.smm-chip.t-D{background:color-mix(in srgb,#8b5cf6 14%,transparent)}',
    '.smm-chip.price{background:var(--bg2);color:var(--text)}',
    '.smm-chip.off{opacity:.4;text-decoration:line-through}',
    '.smm-chip.flash{animation:smmFlash 1s}',
    '@keyframes smmFlash{0%,100%{box-shadow:none}30%{box-shadow:0 0 0 3px var(--accent)}}',
    '.smm-add{position:relative}',
    '.smm-add>button{width:30px;height:30px;border-radius:50%;border:1px dashed var(--border);background:var(--card);color:var(--text2);font-size:18px;cursor:pointer}',
    '.smm-addmenu{position:absolute;bottom:36px;left:0;z-index:20;background:var(--card);border:1px solid var(--border);border-radius:10px;box-shadow:var(--shadow-card-lg);padding:6px;width:260px;max-height:300px;overflow:auto;display:none}',
    '.smm-addmenu.open{display:block}',
    '.smm-addmenu button{display:grid;grid-template-columns:34px 1fr auto;gap:6px;width:100%;text-align:left;padding:6px;border:0;background:none;color:var(--text);font:inherit;font-size:12px;border-radius:6px;cursor:pointer}',
    '.smm-addmenu button:hover{background:var(--bg2)}',
    '.bk{font-family:"IBM Plex Mono",monospace;font-weight:800}',
    '.bk.t-F{color:#ef4444}.bk.t-B{color:#10b981}.bk.t-D{color:#8b5cf6}',
    '[data-theme="dark"] .bk.t-F{color:#fb7185}[data-theme="dark"] .bk.t-B{color:#34d399}[data-theme="dark"] .bk.t-D{color:#c4a3ff}',
    '.smm-insight{margin-top:12px;padding:10px 12px;border-radius:10px;background:var(--bg2);font-size:12px;line-height:1.6;color:var(--text2)}',
    '.smm-insight b{color:var(--text)}',
    '.smm-pricetog{margin-left:auto}',
    /* action */
    '.smm-datebar{display:flex;align-items:center;justify-content:center;gap:10px;padding:8px;border:1px solid var(--border2);border-radius:10px 10px 0 0;font-weight:800;color:var(--green)}',
    '.smm-datebar button{border:0;background:none;color:var(--green);font-size:18px;cursor:pointer;padding:0 6px}',
    '.smm-datebar button:disabled{opacity:.3;cursor:default}',
    '.smm-datebar input{font:inherit;font-size:12px;border:1px solid var(--border2);border-radius:6px;padding:2px 6px;background:var(--bg2);color:var(--text)}',
    '.smm-actsel{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--border2);border-top:0;border-radius:0 0 10px 10px;margin-bottom:14px}',
    '.smm-actsel select{font:inherit;font-size:12px;font-weight:700;border:0;background:transparent;color:var(--text);padding:8px}',
    '.smm-actsel select+select{border-left:1px solid var(--border2)}',
    '.smm-meter{position:relative;height:12px;border-radius:999px;background:linear-gradient(90deg,#ef4444 0%,#f87171 35%,#9ca3af 50%,#34d399 65%,#10b981 100%);margin:10px 0 4px}',
    '.smm-meter i{position:absolute;top:-4px;width:6px;height:20px;border-radius:3px;background:#7c3aed;box-shadow:0 0 0 2px var(--card);transform:translateX(-50%);transition:left .4s}',
    '.smm-meter-lbl{display:flex;justify-content:space-between;font-size:11px;color:var(--text3)}',
    '.smm-meter-txt{font-size:12px;color:var(--text2);margin:8px 0 12px;line-height:1.5}',
    '.smm-tbl{width:100%;border-collapse:collapse;font-size:12px}',
    '.smm-tbl th{font-size:11px;color:var(--text3);font-weight:700;text-align:right;padding:6px 4px;border-bottom:1px solid var(--border2);white-space:nowrap;user-select:none}',
    '.smm-tbl th.s{cursor:pointer}.smm-tbl th.s:hover{color:var(--accent)}',
    '.smm-tbl th.on{color:var(--accent)}',
    '.smm-tbl th:first-child,.smm-tbl th:nth-child(5){text-align:left}',
    '.smm-tbl td{padding:6px 4px;text-align:right;font-family:"IBM Plex Mono",monospace;font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.smm-tbl td.bkc{text-align:left;cursor:pointer}',
    '.smm-tbl td.bkc:hover{text-decoration:underline}',
    '.smm-tbl td:nth-child(5){border-left:1px solid var(--border2);padding-left:8px}',
    '.smm-tbl .b{color:var(--green)}.smm-tbl .s{color:var(--red)}',
    '.smm-tbl tr:hover td{background:var(--bg2)}',
    '.smm-more{display:block;margin:8px auto 0}',
    '.smm-totals{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}',
    '.smm-totals div{background:var(--bg2);border-radius:8px;padding:8px;font-size:11px;color:var(--text3)}',
    '.smm-totals b{display:block;font-size:13px;color:var(--text);font-family:"IBM Plex Mono",monospace;margin-top:2px}',
    /* sankey */
    '.smm-sk-legend{display:flex;gap:14px;justify-content:center;font-size:12px;color:var(--text2);margin-top:8px;flex-wrap:wrap}',
    '.smm-sk-legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:-1px}',
    '#smmTT{position:fixed;z-index:9999;pointer-events:none;background:var(--card);border:1px solid var(--border);border-radius:10px;box-shadow:var(--shadow-card-lg);padding:8px 10px;font-size:12px;color:var(--text);display:none;max-width:280px;line-height:1.5}',
    /* insider */
    '.smm-ins-top{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(260px,1fr);gap:16px}',
    '.smm-ins-chart{position:relative;height:320px;border-radius:12px;overflow:hidden}',
    '.smm-ins-side{display:flex;flex-direction:column;gap:12px}',
    '.smm-box{background:var(--bg2);border-radius:12px;padding:12px}',
    '.smm-box h5{font-size:11px;font-weight:800;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;display:flex;justify-content:space-between;gap:6px}',
    '.smm-box h5 small{text-transform:none;letter-spacing:0;font-weight:600}',
    '.smm-rec-big{font-size:28px;font-weight:800;font-family:"IBM Plex Mono",monospace}',
    '.smm-rec-row{display:grid;grid-template-columns:70px 1fr 70px;gap:8px;align-items:center;font-size:12px;margin-top:6px}',
    '.smm-rec-row .bar{height:8px;border-radius:4px;background:var(--bg4);overflow:hidden}',
    '.smm-rec-row .bar i{display:block;height:100%;background:#2dd4bf;border-radius:4px}',
    '.smm-rec-row span:last-child{text-align:right;color:var(--text2);font-size:11px}',
    '.smm-ana{display:grid;grid-template-columns:1fr auto;gap:4px 10px;font-size:12px}',
    '.smm-ana span:nth-child(odd){color:var(--text2)}',
    '.smm-ana span:nth-child(even){text-align:right;font-weight:800;font-family:"IBM Plex Mono",monospace}',
    '.smm-months{display:grid;grid-template-columns:repeat(12,1fr);gap:4px;margin-top:6px}',
    '.smm-months div{height:26px;border-radius:5px;background:var(--bg4);display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--text3);cursor:default}',
    '.smm-months.lbl div{height:auto;background:none}',
    '.smm-ins-mid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px}',
    '.smm-ins-filter{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:16px 0 8px}',
    '.smm-ins-filter .grow{flex:1}',
    '.smm-ftag{font-size:11px;font-weight:700;background:var(--accent);color:#fff;border-radius:999px;padding:4px 10px;cursor:pointer}',
    '.smm-tbl-wrap{overflow-x:auto}',
    '.smm-itbl td,.smm-itbl th{text-align:left;padding:8px 6px}',
    '.smm-itbl td{font-family:inherit}',
    '.smm-itbl .num{font-family:"IBM Plex Mono",monospace;text-align:right}',
    '.smm-itbl th.num{text-align:right}',
    '.smm-itbl tbody tr{cursor:pointer}',
    '.smm-itbl .nm{color:#8b5cf6;font-weight:700}',
    '[data-theme="dark"] .smm-itbl .nm{color:#c4a3ff}',
    '.smm-itbl .nm:hover{text-decoration:underline}',
    '.smm-itbl .sm{display:block;font-size:11px;color:var(--text3);font-family:"IBM Plex Mono",monospace}',
    '.smm-role{display:inline-block;margin-left:6px;font-size:10px;font-weight:700;padding:1px 6px;border-radius:5px;border:1px solid #c4b5fd;background:#f5f3ff;color:#6d28d9}',
    '[data-theme="dark"] .smm-role{background:rgba(196,163,255,.15);color:#c4a3ff;border-color:#6d28d9}',
    '.smm-act{font-weight:800}.smm-act.BUY{color:var(--green)}.smm-act.SELL{color:var(--red)}',
    '.smm-src{font-size:10px;font-weight:800;padding:1px 6px;border-radius:4px;background:var(--bg2);color:var(--text2)}',
    '.smm-itbl tr.hl td{background:color-mix(in srgb,var(--accent) 12%,transparent)}',
    /* glossary */
    '.smm-gloss{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}',
    '.smm-gloss div{background:var(--bg2);border-radius:10px;padding:10px 12px;font-size:12px;line-height:1.5;color:var(--text2)}',
    '.smm-gloss b{display:block;color:var(--text);margin-bottom:2px}',
    '.smm-nav .smm-nav-ico{margin-right:2px}',
    '@media (max-width:1279px){.smm-nav .smm-nav-lbl{display:none}.smm-nav .smm-nav-ico{margin:0}}',
    // Layar lebar (tulisan "Smart Money" tampil): ikon 💰 disembunyikan, sama seperti tab Tracker.
    '@media (min-width:1280px){.smm-nav .smm-nav-ico{display:none}}',
    '.smm-toast{position:fixed;left:50%;bottom:80px;transform:translateX(-50%);background:var(--text);color:var(--card);padding:8px 14px;border-radius:999px;font-size:12px;font-weight:700;z-index:9999;opacity:0;transition:opacity .2s;pointer-events:none}',
    '.smm-toast.show{opacity:1}',
    /* responsive */
    /* ── Layout 2 halaman (Broker Activity / Insider) ── */
    '.smm-wrap{gap:14px}',
    '.smm-head{display:block}',
    '.smm-head .smm-sub{margin-top:2px}',
    '.smm-bar{position:sticky;top:var(--smm-top,0px);z-index:40;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;margin:0 -4px;background:color-mix(in srgb,var(--bg) 88%,transparent);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid var(--border2);border-radius:14px}',
    '.smm-bar-pick{display:flex;gap:6px;align-items:center}',
    '.smm-bar-act{display:none;gap:6px;align-items:center;min-width:0}',
    '.smm-bar-act .smm-input{width:240px;text-transform:none}',
    '#page-smartmoney[data-smm-sub="activity"] .smm-bar-act{display:flex}',
    '.smm-subtabs{display:inline-flex;gap:4px;padding:4px;background:var(--bg2);border-radius:12px}',
    '.smm-subtabs button{font:inherit;font-size:14px;font-weight:800;padding:9px 18px;border:0;border-radius:9px;background:transparent;color:var(--text2);cursor:pointer;white-space:nowrap;transition:all .15s}',
    '.smm-subtabs button:hover{color:var(--accent)}',
    '.smm-subtabs button.on{background:var(--card);color:var(--accent);box-shadow:0 2px 8px rgba(0,0,0,.08)}',
    '.smm-subtabs .s{display:none}',
    '.smm-scroll{display:flex;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}',
    '.smm-scroll::-webkit-scrollbar{display:none}',
    '.smm-filters{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}',
    '.smm-filters .smm-seg{gap:4px}',
    '.smm-filters .smm-gdate{flex:0 1 auto;min-width:0}',
    '.smm-gdate b.p{font-weight:800}@media (max-width:640px){#smmGDate.has-p .r{display:none}}',
    '.smm-filters .smm-seg button{flex-shrink:0;min-width:48px}',
    '.smm-pg{display:flex;flex-direction:column;gap:16px}',
    '.smm-pg[hidden]{display:none!important}',
    '.smm-searchwrap{position:relative;display:flex;min-width:0}',
    '#smmDrop{position:absolute;top:calc(100% + 6px);left:0;width:max(100%,380px);max-width:calc(100vw - 24px);background:var(--card);border:1px solid var(--border);border-radius:var(--radius);max-height:320px;overflow-y:auto;z-index:300;display:none;box-shadow:var(--shadow-card-lg);text-align:left}',
    '#smmDrop.open{display:block}',
    '#smmDrop .search-item{padding:10px 14px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .15s}',
    '#smmDrop .search-item:hover{background:var(--bg2)}',
    '#smmDrop .search-item .code{font-family:"IBM Plex Mono",monospace;font-weight:700;font-size:14px;color:var(--accent);width:60px;flex-shrink:0}',
    '#smmDrop .search-item .sname{font-size:13px;color:var(--text);font-weight:500;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}',
    '#smmDrop .search-item .sector{font-size:11px;color:var(--text2);margin-left:auto;flex-shrink:0;background:var(--bg2);padding:3px 10px;border-radius:999px;font-weight:600}',
    '#smmDrop .search-item .sector:empty{display:none}',
    '.smm-drop-h{padding:8px 14px 4px;font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--text3);border-top:1px solid var(--border2)}',
    '@media (max-width:640px){#smmDrop{width:100%}#smmDrop .search-item .sector{display:none}}',
    '.smm-flowrow{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(330px,1fr);gap:16px;align-items:stretch}',
    '.smm-calcard{display:flex;flex-direction:column;gap:8px}',
    '.smm-calcard:empty{display:none}',
    '.smm-calhead{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.smm-calm{font-size:16px;font-weight:800;color:var(--text)}',
    '.smm-calnav{width:34px;height:34px;padding:0;font-size:18px;line-height:1}.smm-calnav:disabled{opacity:.3;cursor:default}',
    '.smm-calgrp{width:100%}',
    '.smm-calkpi{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
    '.smm-calkpi>div{display:flex;flex-direction:column;gap:2px;background:var(--bg2);border:1px solid var(--border2);border-radius:12px;padding:8px 12px;min-width:0}',
    '.smm-calkpi>div.g{background:linear-gradient(135deg,var(--green-bg),var(--bg2) 75%)}.smm-calkpi>div.r{background:linear-gradient(135deg,var(--red-bg),var(--bg2) 75%)}',
    '.smm-calkpi span{font-size:11px;color:var(--text3);font-weight:600}.smm-calkpi small{font-size:10.5px;color:var(--text3);font-family:"IBM Plex Mono",monospace}',
    '.smm-calkpi b{font-family:"IBM Plex Mono",monospace;font-size:16px;color:var(--text);line-height:1.25}.smm-calkpi b em{font-style:normal;color:var(--text3)}',
    '.smm-calsplit{display:block;height:5px;border-radius:3px;background:var(--red);overflow:hidden;margin-top:5px}.smm-calsplit i{display:block;height:100%;background:var(--green)}',
    '.smm-calext{display:flex;flex-wrap:wrap;gap:6px}.smm-calext span{font-size:11px;padding:4px 10px;border-radius:999px;color:var(--text2);background:var(--bg2)}',
    '.smm-calext .g{background:var(--green-bg)}.smm-calext .r{background:var(--red-bg)}.smm-calext b{font-family:"IBM Plex Mono",monospace}.smm-calext .g b{color:var(--green)}.smm-calext .r b{color:var(--red)}',
    '.smm-cal{flex:1;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));grid-template-rows:auto;grid-auto-rows:minmax(72px,1fr);gap:6px}',
    '.smm-cc .mt small:first-child::after{content:" lot";color:var(--text3)}',
    '.smm-ch{text-align:center;font-size:10.5px;font-weight:800;color:var(--text3);letter-spacing:.08em;text-transform:uppercase;align-self:end;padding-bottom:2px}',
    '.smm-cc{position:relative;display:flex;flex-direction:column;justify-content:space-between;gap:2px;padding:7px 8px 7px;border-radius:12px;border:1px solid var(--border2);background:var(--bg2);font:inherit;text-align:left;min-width:0;overflow:hidden;color:var(--text)}',
    'button.smm-cc{cursor:pointer;transition:transform .12s,box-shadow .15s}button.smm-cc:hover{transform:translateY(-2px);box-shadow:0 6px 16px rgba(0,0,0,.2)}',
    '.smm-cc .top{display:flex;justify-content:space-between;align-items:center}',
    '.smm-cc .dn{font-size:11px;font-weight:700;color:var(--text3);font-family:"IBM Plex Mono",monospace}',
    '.smm-cc .ar{font-style:normal;font-size:8px;width:16px;height:16px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center}',
    '.smm-cc .nv{font-family:"IBM Plex Mono",monospace;font-size:clamp(11px,1.05vw,14px);font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-.02em}',
    '.smm-cc .mt{display:flex;justify-content:space-between;gap:4px;min-width:0}',
    '.smm-cc .mt small{font-family:"IBM Plex Mono",monospace;font-size:9.5px;color:var(--text2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.smm-cc .mt .px{color:var(--text3)}',
    '.smm-cc .bar{display:block;height:3px;border-radius:2px;background:color-mix(in srgb,var(--text3) 22%,transparent);overflow:hidden}.smm-cc .bar i{display:block;height:100%;width:var(--w);border-radius:2px}',
    '.smm-cc.g{background:color-mix(in srgb,#16a34a calc(var(--a) * 55%),var(--bg2));border-color:color-mix(in srgb,#22c55e calc(var(--a) * 90% + 10%),var(--border2))}',
    '.smm-cc.r{background:color-mix(in srgb,#dc2626 calc(var(--a) * 55%),var(--bg2));border-color:color-mix(in srgb,#ef4444 calc(var(--a) * 90% + 10%),var(--border2))}',
    '.smm-cc.g .nv{color:#15803d}.smm-cc.r .nv{color:#b91c1c}.smm-cc.g .ar{background:var(--green-bg);color:var(--green)}.smm-cc.r .ar{background:var(--red-bg);color:var(--red)}',
    '.smm-cc.g .bar i{background:var(--green)}.smm-cc.r .bar i{background:var(--red)}',
    '.smm-cc.hot.g{box-shadow:inset 0 0 0 1px color-mix(in srgb,#22c55e 60%,transparent)}.smm-cc.hot.r{box-shadow:inset 0 0 0 1px color-mix(in srgb,#ef4444 60%,transparent)}',
    '[data-theme="dark"] .smm-cc.g .nv{color:#4ade80}[data-theme="dark"] .smm-cc.r .nv{color:#fda4af}[data-theme="dark"] .smm-cc .mt small{color:#d4cdee}[data-theme="dark"] .smm-cc .mt .px{color:#a99fcf}',
    '.smm-cc .nt{font-size:9.5px;color:var(--text3);margin:auto 0;text-align:center;line-height:1.3}',
    '.smm-cc.out{opacity:.25;background:transparent;border-style:dashed}.smm-cc.fut{opacity:.4;background:transparent;border-style:dashed}',
    '.smm-cc.off,.smm-cc.zero{background:repeating-linear-gradient(135deg,transparent 0 6px,color-mix(in srgb,var(--text3) 9%,transparent) 6px 7px),var(--bg2)}',
    '.smm-cc.sel{outline:2px solid var(--accent);outline-offset:1px;box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 22%,transparent)}',
    // Layar lebar / PC (>=1100px): kartu kalender ditarik setinggi kolom sebelahnya, jadi baris sel dulu ikut
    // melar (tinggi & sempit) dan teks terpotong. Sekarang tinggi sel mengikuti isi, baris tanpa data (belum
    // ada / libur) dipadatkan, isi sel ditumpuk, huruf mengikuti lebar kartu (container query). Sisa ruang di
    // bawah diisi visual tambahan (.smm-calfill) HANYA bila muat. HP/tablet tidak berubah.
    '.smm-calfill{display:none}',
    '@media (min-width:1100px){',
    '.smm-calcard{container-type:inline-size}',
    '.smm-cal{flex:0 0 auto;grid-auto-rows:auto;align-content:start}',
    '.smm-cc{justify-content:flex-start;gap:4px;padding:8px 9px;min-height:96px}',
    '.smm-cc.out,.smm-cc.fut,.smm-cc.off,.smm-cc.zero{min-height:44px}',
    '.smm-cc .nv{font-size:clamp(10px,2.6cqw,14px)}',
    '.smm-cc .mt{flex-direction:column;justify-content:flex-start;gap:1px}',
    '.smm-cc .mt small{font-size:clamp(8.5px,1.9cqw,10.5px)}',
    '.smm-cc .bar{margin-top:auto}',
    '.smm-calfill{display:flex;flex-direction:column;gap:10px;flex:1 1 auto;min-height:0;overflow:hidden}',
    '.smm-cf[hidden]{display:none}',
    '.smm-cf{background:var(--bg2);border:1px solid var(--border2);border-radius:12px;padding:10px 12px;flex:none}',
    '.smm-cft{font-size:11.5px;font-weight:800;color:var(--text);margin-bottom:8px}.smm-cft small{display:block;font-size:10.5px;font-weight:600;color:var(--text3);margin-top:1px}',
    '.smm-wk{display:grid;grid-template-columns:62px minmax(0,1fr) auto;align-items:center;gap:8px;padding:3px 0;font-size:11px}',
    '.smm-wk .d{color:var(--text2);font-weight:700;white-space:nowrap}.smm-wk b{font-family:"IBM Plex Mono",monospace;font-size:11px;white-space:nowrap}',
    '.smm-wk .tr,.smm-wd .tr{position:relative;background:color-mix(in srgb,var(--text3) 14%,transparent);border-radius:4px}',
    '.smm-wk .tr{height:9px}.smm-wk .tr::before,.smm-wd .tr::before{content:"";position:absolute;background:color-mix(in srgb,var(--text3) 55%,transparent)}',
    '.smm-wk .tr::before{left:50%;top:-2px;bottom:-2px;width:1px}',
    '.smm-wk .tr i{position:absolute;top:0;bottom:0;border-radius:4px}.smm-wk .tr i.p{left:50%;background:var(--green)}.smm-wk .tr i.n{right:50%;background:var(--red)}',
    '.smm-wd{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;text-align:center}',
    '.smm-wd .c{display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0}',
    '.smm-wd .tr{width:100%;max-width:34px;height:64px}.smm-wd .tr::before{left:0;right:0;top:50%;height:1px}',
    '.smm-wd .tr i{position:absolute;left:0;right:0;border-radius:3px}.smm-wd .tr i.p{bottom:50%;background:var(--green)}.smm-wd .tr i.n{top:50%;background:var(--red)}',
    '.smm-wd b{font-family:"IBM Plex Mono",monospace;font-size:10px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}.smm-wd em{font-style:normal;font-size:10px;font-weight:800;color:var(--text3);text-transform:uppercase;letter-spacing:.05em}',
    '.smm-cfn{font-size:11px;color:var(--text2);margin-top:8px;line-height:1.4}.smm-cfn b{color:var(--text)}',
    '}',
    '.smm-callg{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;font-size:10.5px;color:var(--text3)}.smm-callg>span{display:inline-flex;align-items:center;gap:2px}',
    '.smm-callg i{display:inline-block;width:14px;height:10px;border-radius:3px}.smm-callg small{margin-left:auto}',
    '.smm-callg i.r{background:#dc2626}.smm-callg i.r2{background:color-mix(in srgb,#dc2626 40%,var(--bg2))}.smm-callg i.n{background:var(--bg2);border:1px solid var(--border2)}.smm-callg i.g2{background:color-mix(in srgb,#16a34a 40%,var(--bg2))}.smm-callg i.g{background:#16a34a}',
    '#page-smartmoney[data-smm-sub="screener"] #smmActive{display:none!important}',
    '.smm-empty{display:none;text-align:center;padding:28px 16px;font-size:13px;color:var(--text2);line-height:1.7}',
    '.smm-pg.is-empty>.smm-empty{display:block}',
    '.smm-pg{transition:opacity .25s ease}#page-smartmoney.smm-loading .smm-pg{opacity:0;pointer-events:none}',
    '.smm-badge[hidden]{display:none}',
    '.smm-pg.is-empty>*:not(.smm-empty):not(#smmRadarCard):not(#smmBkProfile):not(#smmPersonCard){display:none!important}',
    '.smm-badge.real{background:var(--green-bg);color:var(--green);border:1px solid var(--green)}',
    '.smm-sum{grid-template-columns:minmax(300px,1.35fr) repeat(3,minmax(0,1fr))}',
    '.smm-ins-sum{display:grid;grid-template-columns:minmax(300px,1.4fr) repeat(3,minmax(0,1fr));gap:12px}',
    '.smm-ins-sum .smm-verdict .big{font-size:22px}',
    '.smm-kpi{display:flex;flex-direction:column}',
    '.smm-kpi .pill{align-self:flex-start}',
    '.smm-kpi-link{cursor:pointer;transition:transform .15s,border-color .15s}',
    '.smm-kpi-link:hover{border-color:var(--accent);transform:translateY(-2px)}',
    '.smm-go{margin-top:auto;padding-top:8px;font-size:12px;font-weight:800;color:var(--accent)}',
    '.smm-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}',
    '.smm-chart{height:440px}',
    '.smm-ins-chart{height:270px}',
    '.smm-hocols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:stretch}',
    '.smm-hocol{display:flex;flex-direction:column;gap:16px;min-width:0}',
    '.smm-fill{flex:1 1 auto}',
    '.smm-ins-mid>.smm-box{display:flex;flex-direction:column}',
    '.smm-ins-foot{margin-top:auto;padding-top:10px;border-top:1px dashed var(--border2)}',
    '.smm-ins-row{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;align-items:stretch}',
    '.smm-ins-sidewrap{position:relative;min-height:240px}',
    '.smm-ins-side2{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden}',
    '.smm-ins-list{flex:1 1 auto;min-height:0;overflow-y:auto;margin:0 -6px;padding:0 6px;scrollbar-width:thin}',
    '.smm-ins-mid{grid-template-columns:repeat(3,minmax(0,1fr))!important;align-items:stretch}',
    '#smmInsYear{grid-column:1/-1!important;order:4}',
    '.smm-ins-mid .smm-desc,.smm-ins-mid .smm-note{margin-top:auto}',
    '.smm-ins-legend{font-size:12px}',
    '.smm-ins-mid{grid-template-columns:repeat(3,minmax(0,1fr));margin-top:0}',
    '#smmInsYear{grid-column:span 2}',
    '.smm-box{background:var(--card);border:1px solid var(--border);box-shadow:var(--shadow-card);padding:14px}',
    '.smm-glossary summary{cursor:pointer;font-weight:800;font-size:14px;color:var(--text);list-style:none}',
    '.smm-glossary summary::-webkit-details-marker{display:none}',
    '.smm-glossary summary::after{content:"▾";float:right;color:var(--text3)}',
    '.smm-glossary[open] summary{margin-bottom:12px}',
    '.smm-glossary[open] summary::after{content:"▴"}',
    '.smm-icards{display:none;flex-direction:column;gap:8px}',
    '.smm-icard{border:1px solid var(--border2);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:5px;font-size:12px;cursor:pointer}',
    '.smm-icard.hl{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,transparent)}',
    '.smm-icard .r1{display:flex;align-items:center;gap:8px}',
    '.smm-icard .r1 .d{margin-left:auto;color:var(--text3);font-size:11px}',
    '.smm-icard .r2 .nm{color:var(--accent);font-weight:700}',
    '.smm-icard .r3{display:flex;justify-content:space-between;gap:8px;color:var(--text2);font-family:"IBM Plex Mono",monospace;font-size:11px}',
    '.smm-icard .r4{display:flex;gap:4px;flex-wrap:wrap}',
    '.smm-ins-filter{margin:4px 0 10px}',
    /* ── Pencarian, filter aktif, profil ── */
    '.smm-input.smm-search{width:240px;text-transform:none;font-family:inherit;font-weight:700}',
    '.smm-input.smm-search::placeholder{font-weight:500;color:var(--text3)}',
    '.smm-active{display:flex;gap:6px;flex-wrap:wrap}',
    '.smm-active[hidden]{display:none}',
    '.smm-ftag2{display:inline-flex;align-items:center;gap:6px;padding:6px 6px 6px 12px;border-radius:999px;background:color-mix(in srgb,var(--accent) 14%,transparent);border:1px solid var(--accent);color:var(--text);font-size:12px;cursor:pointer}',
    '.smm-ftag2 .x{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:var(--card);color:var(--text2);font-size:14px;line-height:1}',
    '.smm-ftag2 .x:hover{color:var(--red)}',
    '.smm-profile{border:1.5px solid var(--accent);background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 7%,var(--card)),var(--card) 60%)}',
    '.smm-profile[hidden]{display:none}',
    '.smm-bkkpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:8px}',
    '.smm-bkkpi div{background:var(--bg2);border-radius:10px;padding:8px 10px;font-size:11px;color:var(--text3)}',
    '.smm-bkkpi b{display:block;font-size:14px;color:var(--text);font-family:"IBM Plex Mono",monospace;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.smm-bkkpi b small{font-size:11px;color:var(--text3)}',
    '.smm-dvhead,.smm-dvrow{display:grid;grid-template-columns:56px minmax(0,1fr) 84px 110px 56px;gap:8px;align-items:center;padding:5px 8px;font-size:12px}',
    '.smm-dvhead{font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase}',
    '.smm-dvhead span:nth-child(2){text-align:center}.smm-dvhead span:nth-child(n+3){text-align:right}',
    '.smm-dvrow{border-radius:8px;cursor:pointer}.smm-dvrow:hover{background:var(--bg2)}.smm-dvrow.on{outline:1px solid var(--accent);background:var(--bg2)}',
    '.smm-dvrow .c{font-family:"IBM Plex Mono",monospace;font-weight:800;color:var(--accent)}',
    '.smm-dvrow .n{text-align:right;font-family:"IBM Plex Mono",monospace;font-size:11px;white-space:nowrap}',
    '.smm-dvrow .dv{position:relative;height:12px;background:linear-gradient(90deg,transparent calc(50% - 1px),var(--border) calc(50% - 1px),var(--border) calc(50% + 1px),transparent calc(50% + 1px))}',
    '.smm-dvrow .dv i{position:absolute;top:1px;height:10px;border-radius:3px}',
    '.smm-dvrow .dv i.p{left:50%;background:var(--green)}.smm-dvrow .dv i.n{right:50%;background:var(--red)}',
    '.smm-pchips{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}',
    '.smm-pchip{font:inherit;font-size:11px;padding:5px 10px;border-radius:999px;border:1px solid var(--border);background:var(--card);color:var(--text2);cursor:pointer}',
    '.smm-pchip b{color:var(--accent);font-family:"IBM Plex Mono",monospace}',
    '.smm-pchip.on,.smm-pchip:hover{border-color:var(--accent)}',
    '.smm-ptbl tbody tr{cursor:pointer}.smm-ptbl tr.hl td{background:color-mix(in srgb,var(--accent) 10%,transparent)}',
    '.smm-ptbl td,.smm-ptbl th{text-align:left}',
    '.smm-name{font:inherit;font-weight:700;color:var(--accent);background:none;border:0;padding:0;cursor:pointer;text-align:left}',
    '.smm-name:hover{text-decoration:underline}',
    '.smm-plain{font-weight:600;color:var(--text2)}',
    '.smm-new{font-size:9px;font-weight:800;padding:1px 5px;border-radius:4px;background:var(--yellow-bg);color:var(--yellow);vertical-align:1px}',
    '.smm-mute{color:var(--text3)}',
    '.smm-tbl td.bkc.on{background:color-mix(in srgb,var(--accent) 18%,transparent);border-radius:4px}',
    /* ── Kepemilikan ── */
    '.smm-months-seg{gap:4px;margin:4px 0 10px}',
    '.smm-months-seg button{flex-shrink:0;min-width:54px;border-radius:8px}',
    '.smm-hobar{display:flex;height:22px;border-radius:8px;overflow:hidden;gap:2px;background:var(--bg2)}',
    '.smm-hobar i{display:block;height:100%;min-width:2px;cursor:default;transition:filter .15s}',
    '.smm-hobar i:hover{filter:brightness(1.15)}',
    '.smm-hotbl td,.smm-hotbl th{text-align:right}',
    '.smm-hotbl td:first-child,.smm-hotbl th:first-child{text-align:left}',
    '.smm-hotbl td.nmcol{white-space:normal;min-width:180px;font-family:inherit}',
    '.smm-hotbl td.tx{font-family:inherit;color:var(--text2)}',
    '.smm-hotbl tfoot td{font-weight:800;border-top:1px solid var(--border2);padding-top:8px}',
    '.smm-hotbl .sm{display:block;font-size:10px}',
    '.smm-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:1px}',
    '.smm-spark{display:block;margin-left:auto}',
    '.smm-comp-top{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid var(--border2);border-radius:10px 10px 0 0;font-size:12px;font-weight:700}',
    '.smm-comp-top b{font-family:"IBM Plex Mono",monospace;font-size:14px}',
    '.smm-comp-splits{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--border2);border-top:0;border-radius:0 0 10px 10px;margin-bottom:12px}',
    '.smm-split{padding:10px 12px}.smm-split+.smm-split{border-left:1px solid var(--border2)}',
    '.smm-split .hd,.smm-split .ft{display:flex;justify-content:space-between;font-size:12px;gap:6px}',
    '.smm-split .ft{font-size:11px;color:var(--text3);font-family:"IBM Plex Mono",monospace}',
    '.smm-split .br{display:flex;gap:2px;height:8px;border-radius:4px;overflow:hidden;margin:6px 0;background:var(--bg3)}',
    '.smm-split .br i{display:block;height:100%}',
    '.smm-cats{display:flex;flex-direction:column;gap:10px}',
    '.smm-cat .hd{display:flex;justify-content:space-between;gap:8px;font-size:12px;margin-bottom:4px}',
    '.smm-cat .hd i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}',
    '.smm-cat .hd small{color:var(--text3);margin-left:4px;font-family:"IBM Plex Mono",monospace}',
    '.smm-cat .br{height:6px;border-radius:3px;background:var(--bg3);overflow:hidden}',
    '.smm-cat .br i{display:block;height:100%;border-radius:3px}',
    '.smm-hokpi{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}',
    '.smm-hokpi div{display:flex;justify-content:space-between;align-items:center;border:1px solid var(--border2);border-radius:8px;padding:6px 10px;font-size:12px}',
    '.smm-hokpi b{font-family:"IBM Plex Mono",monospace}',
    '.smm-stack{display:grid;grid-template-columns:34px minmax(0,1fr);gap:6px;height:260px}',
    '.smm-stack .ax{display:flex;flex-direction:column;justify-content:space-between;font-size:10px;color:var(--text3);padding-bottom:18px;text-align:right}',
    '.smm-stack .cols{display:flex;gap:4px;align-items:stretch}',
    '.smm-stack .col{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0;cursor:default}',
    '.smm-stack .stk{flex:1;width:100%;display:flex;flex-direction:column;border-radius:4px 4px 0 0;overflow:hidden;background:var(--bg3)}',
    '.smm-stack .stk i{display:block;width:100%}',
    '.smm-stack .col:hover .stk{filter:brightness(1.12)}',
    '.smm-stack .col span{font-size:9px;color:var(--text3);white-space:nowrap;overflow:hidden;max-width:100%;text-align:center}',
    '.smm-hsec+.smm-hsec{margin-top:14px;padding-top:12px;border-top:1px solid var(--border2)}',
    '.smm-hhead,.smm-hrow{display:grid;grid-template-columns:minmax(0,1fr) 80px 76px;gap:8px;align-items:center}',
    '.smm-hhead{font-size:12px;font-weight:800;color:var(--text);margin-bottom:6px}',
    '.smm-hhead span:nth-child(n+2){text-align:right;font-size:11px;color:var(--text3);font-weight:700}',
    '.smm-hrow{padding:6px 0;font-size:12px;border-bottom:1px dashed var(--border2)}',
    '.smm-hrow span:nth-child(n+2),.smm-hrow b{text-align:right}',
    '.smm-tag{display:inline-block;font-size:10px;font-weight:700;padding:1px 6px;border-radius:5px;border:1px solid var(--border);color:var(--text2);margin-left:4px}',
    '.smm-tag.ctl{border-color:#60a5fa;color:#2563eb;background:rgba(96,165,250,.12)}',
    '.smm-tag.dir{border-color:#34d399;color:#059669;background:rgba(52,211,153,.12)}',
    '.smm-tag.kom{border-color:#c4b5fd;color:#7c3aed;background:rgba(196,181,253,.15)}',
    '.smm-tag.trs{border-color:#fbbf24;color:#b45309;background:rgba(251,191,36,.12)}',
    '[data-theme="dark"] .smm-tag.ctl{color:#93c5fd}[data-theme="dark"] .smm-tag.dir{color:#6ee7b7}[data-theme="dark"] .smm-tag.kom{color:#c4b5fd}[data-theme="dark"] .smm-tag.trs{color:#fcd34d}',
    '.smm-ubo{padding:6px 0;font-size:12px;border-bottom:1px dashed var(--border2)}',
    '.smm-ubo .via{display:flex;justify-content:space-between;gap:8px;color:var(--text2);margin-top:2px;padding-left:6px}',
    '.smm-ubo small{color:var(--text3)}',
    '.smm-cbig b{font-size:26px;font-family:"IBM Plex Mono",monospace}.smm-cbig small{color:var(--text3);margin-left:4px}',
    '.smm-cbars{display:flex;align-items:flex-end;gap:3px;height:110px;margin-top:10px}',
    '.smm-cbars i{flex:1;border-radius:3px 3px 0 0;min-height:4px;opacity:.85;cursor:default}',
    '.smm-cbars i:hover{opacity:1}',
    '.smm-cax{display:flex;justify-content:space-between;font-size:10px;color:var(--text3);margin-top:4px}',
    '.smm-clist{margin-top:10px;max-height:300px;overflow:auto}',
    '.smm-crow{display:flex;justify-content:space-between;padding:7px 2px;font-size:12px;border-bottom:1px solid var(--border2)}',
    '.smm-kv{display:grid;grid-template-columns:140px 1fr;gap:10px;padding:7px 0;font-size:12px;border-bottom:1px solid var(--border2)}',
    '.smm-kv span:first-child{color:var(--text2)}.smm-kv span:last-child{text-align:right;font-weight:700;line-height:1.6}',
    '.smm-kv .smm-name{text-align:right}',
    /* ── Kepemilikan v2 ── */
    '.smm-pill{display:inline-flex;align-items:center;font-family:"IBM Plex Mono",monospace;font-size:10.5px;font-weight:800;padding:2px 7px;border-radius:999px;white-space:nowrap;background:var(--bg2);color:var(--text3)}',
    '.smm-pill.u{background:var(--green-bg);color:var(--green)}.smm-pill.d{background:var(--red-bg);color:var(--red)}',
    '.smm-hov{display:flex;gap:14px;align-items:flex-start}',
    '.smm-hov-ico{font-size:30px;line-height:1;width:54px;height:54px;border-radius:16px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--card) 70%,transparent);border:1px solid var(--border2);flex-shrink:0}',
    '.smm-hov-b{min-width:0;flex:1}',
    '.smm-hof{list-style:none;margin:10px 0 6px;padding:0;display:flex;flex-direction:column;gap:5px}',
    '.smm-hof li{display:grid;grid-template-columns:20px 70px 1fr auto;gap:8px;align-items:center;font-size:12px;padding:5px 8px;border-radius:9px;background:color-mix(in srgb,var(--card) 60%,transparent)}',
    '.smm-hof li i{font-style:normal;width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;background:var(--bg3);color:var(--text2)}',
    '.smm-hof li.g i{background:var(--green-bg);color:var(--green)}.smm-hof li.b i{background:var(--yellow-bg);color:var(--yellow)}',
    '.smm-hof li span{color:var(--text2)}.smm-hof li b{font-family:"IBM Plex Mono",monospace;color:var(--text)}',
    '.smm-kpi .smm-pill,.smm-hof .smm-pill{align-self:flex-start;justify-self:end}',
    '.smm-hok .sp{margin:8px 0 2px}.smm-hok .sp svg{width:100%;height:30px}',
    '.smm-hok-r{display:flex;align-items:center;gap:10px;margin-top:8px}.smm-hok-r .v{margin:0}.smm-hok-r .v.sm{font-size:17px}.smm-hok-r small{display:block;font-size:11px}',
    '.smm-ring{flex-shrink:0}',
    '.smm-hobar{height:28px;border-radius:10px}',
    '.smm-hleg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:11.5px;color:var(--text2);margin:8px 0 4px}',
    '.smm-hleg i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:5px}.smm-hleg b{color:var(--text);font-family:"IBM Plex Mono",monospace}',
    '.smm-hchips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 4px}',
    '.smm-hchips .c{font-size:11.5px;font-weight:800;padding:4px 10px;border-radius:999px;background:var(--bg2);color:var(--text2)}',
    '.smm-hchips .c.u{background:var(--green-bg);color:var(--green)}.smm-hchips .c.d{background:var(--red-bg);color:var(--red)}.smm-hchips .c.p{background:var(--yellow-bg);color:var(--yellow)}.smm-hchips .c.x{background:var(--red-bg);color:var(--red);opacity:.8}.smm-hchips .c.n{font-weight:600}',
    '.smm-hms{display:flex;flex-direction:column;gap:6px;margin-top:6px}',
    '.smm-hm{display:grid;grid-template-columns:30px minmax(0,1fr) 120px 100px;gap:12px;align-items:center;padding:10px 12px;border-radius:12px;border:1px solid var(--border2);background:var(--bg2);border-left:4px solid var(--c)}',
    '.smm-hm.up{background:linear-gradient(90deg,var(--green-bg),var(--bg2) 55%)}.smm-hm.dn{background:linear-gradient(90deg,var(--red-bg),var(--bg2) 55%)}.smm-hm.gone{opacity:.7;border-style:dashed}',
    '.smm-hm .rk{width:26px;height:26px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#fff;background:var(--c)}',
    '.smm-hm .t{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px}',
    '.smm-hm .pb{height:6px;border-radius:3px;background:var(--bg3);margin:6px 0 5px;overflow:hidden}.smm-hm .pb i{display:block;height:100%;border-radius:3px;background:var(--c)}',
    '.smm-hm .mt{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11px;color:var(--text3);font-family:"IBM Plex Mono",monospace}.smm-hm .mt em{font-style:normal}',
    '.smm-scl{cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px;text-decoration-color:color-mix(in srgb,var(--accent) 60%,transparent)}.smm-scl:hover{color:var(--accent)}',
    '.smm-hchips .c.i{cursor:pointer;color:var(--accent);border-color:color-mix(in srgb,var(--accent) 45%,transparent)}.smm-hchips .c.i:hover{background:color-mix(in srgb,var(--accent) 12%,transparent)}',
    '.smm-scp{display:flex;flex-direction:column;gap:12px;font-size:13px;line-height:1.55;color:var(--text2)}.smm-scp b{color:var(--text)}',
    '.smm-scp-k{display:grid;grid-template-columns:1fr 1fr;gap:10px}.smm-scp-k>div{border:1px solid var(--border);border-radius:14px;padding:12px;background:var(--bg2)}',
    '.smm-scp-k .h{font-weight:800;color:var(--text);font-size:14px;margin-bottom:4px;display:flex;align-items:center;gap:6px}.smm-scp-k .h i{font-style:normal;font-size:18px}',
    '.smm-scp-k small{display:block;margin-top:6px;font-size:11.5px;color:var(--text3)}',
    '.smm-scp-box{border-radius:12px;padding:10px 12px;background:color-mix(in srgb,var(--accent) 9%,var(--card));border:1px solid color-mix(in srgb,var(--accent) 25%,transparent)}',
    '.smm-scp ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px}',
    '.smm-scp .ex{font-family:"IBM Plex Mono",monospace;font-size:12px;color:var(--text)}',
    '@media(max-width:480px){.smm-scp-k{grid-template-columns:1fr}}',
    '.smm-hm .pc{display:flex;flex-direction:column;align-items:flex-end;gap:3px}.smm-hm .pc b{font-family:"IBM Plex Mono",monospace;font-size:17px;color:var(--text)}.smm-hm .pc small{font-size:10.5px;color:var(--text3)}',
    '.smm-hm .sk{display:flex;flex-direction:column;align-items:flex-end;gap:2px}.smm-hm .sk small{font-size:9.5px;color:var(--text3)}',
    '.smm-htot{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;margin-top:8px;padding:10px 14px;border-radius:12px;background:color-mix(in srgb,var(--accent) 10%,var(--card));border:1px solid color-mix(in srgb,var(--accent) 30%,transparent);font-size:12px;font-family:"IBM Plex Mono",monospace;color:var(--text2)}',
    '.smm-htot>b:first-child{font-family:inherit;color:var(--text);margin-right:auto}.smm-htot span b{color:var(--accent);font-size:14px}',
    '.smm-hcomp{display:grid;grid-template-columns:150px minmax(0,1fr);gap:16px;align-items:center;margin:4px 0 12px}',
    '.smm-donut .c1{font-size:11px;font-weight:800;fill:var(--text);font-family:"IBM Plex Mono",monospace}.smm-donut .c2{font-size:7px;fill:var(--text3)}',
    '.smm-donut circle[data-smm-tip]{cursor:default;transition:stroke-width .15s}.smm-donut circle[data-smm-tip]:hover{stroke-width:17}',
    '.smm-hcomp .lg{display:flex;flex-direction:column;gap:4px;min-width:0}',
    '.smm-hcomp .r{display:grid;grid-template-columns:10px minmax(0,1fr) auto auto;gap:8px;align-items:center;font-size:12px;padding:4px 6px;border-radius:8px}',
    '.smm-hcomp .r:hover{background:var(--bg2)}.smm-hcomp .r i{width:10px;height:10px;border-radius:3px}',
    '.smm-hcomp .r .l{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}.smm-hcomp .r .l small{margin-left:6px;color:var(--text3);font-family:"IBM Plex Mono",monospace;font-size:10.5px}',
    '.smm-hcomp .r b{font-family:"IBM Plex Mono",monospace}',
    '.smm-vs{padding:10px 12px;border-radius:12px;background:var(--bg2);margin-bottom:8px}',
    '.smm-vs .hd,.smm-vs .ft{display:flex;justify-content:space-between;gap:8px;font-size:12px}.smm-vs .hd{font-weight:700;color:var(--text)}',
    '.smm-vs .ft{font-size:11px;color:var(--text3);font-family:"IBM Plex Mono",monospace}',
    '.smm-vs .br{display:flex;height:10px;border-radius:5px;overflow:hidden;margin:6px 0;gap:2px}.smm-vs .br i{display:block;height:100%}',
    '.smm-hl{display:block;width:100%;height:auto;overflow:visible}',
    '.smm-hl .gl{stroke:var(--border2);stroke-dasharray:3 4;vector-effect:non-scaling-stroke}',
    '.smm-hl text{font-family:"IBM Plex Mono",monospace;font-size:10px;fill:var(--text3)}.smm-hl .lv{font-weight:800;font-size:11px}',
    '.smm-hct{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;margin:4px 0 6px}.smm-hct small{font-size:11px}',
    '.smm-hct2{font-size:10.5px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.05em;margin:8px 0 2px}',
    '.smm-hd{display:flex;gap:3px;align-items:stretch;background:linear-gradient(transparent calc(50% - .5px),var(--border) calc(50% - .5px),var(--border) calc(50% + .5px),transparent calc(50% + .5px))}',
    '.smm-hd span{flex:1;position:relative;cursor:default}.smm-hd i{position:absolute;left:12%;right:12%;border-radius:2px}',
    '.smm-hd i.u{bottom:50%;background:var(--green)}.smm-hd i.d{top:50%;background:var(--red)}.smm-hd i.z{top:calc(50% - .5px);background:var(--text3)}',
    '.smm-hmon{display:flex;gap:3px;font-size:9.5px;color:var(--text3);margin-top:3px}.smm-hmon span{flex:1;text-align:center}',
    '.smm-hcats{display:flex;flex-direction:column;gap:4px}',
    '.smm-hcats .r{display:grid;grid-template-columns:minmax(0,1fr) 110px 62px 74px;gap:10px;align-items:center;padding:6px 8px;border-radius:9px;background:var(--bg2);font-size:12px}',
    '.smm-hcats .r .l{display:flex;align-items:center;gap:7px;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.smm-hcats .r .l i{width:10px;height:10px;border-radius:3px;flex-shrink:0}',
    '.smm-hcats .r b{text-align:right;font-family:"IBM Plex Mono",monospace}.smm-hcats .r .smm-pill{justify-self:end}.smm-hcats .r svg{width:110px}',
    '.smm-hmap{display:flex;height:34px;border-radius:10px;overflow:hidden;gap:2px;background:var(--bg2);margin-bottom:4px}.smm-hmap i{display:block;height:100%;min-width:2px}',
    '.smm-hhead2{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12.5px;font-weight:800;color:var(--text);margin-bottom:6px}.smm-hhead2 span:last-child{font-size:10.5px;color:var(--text3);font-weight:700}',
    '.smm-hh{padding:7px 0;border-bottom:1px dashed var(--border2)}',
    '.smm-hh .t{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:12.5px;float:left;max-width:62%}',
    '.smm-hh .v{display:flex;justify-content:flex-end;gap:14px;font-size:12px;align-items:baseline}.smm-hh .v span{color:var(--text3);font-size:11px}',
    '.smm-hh .pb{clear:both;height:5px;border-radius:3px;background:var(--bg3);margin-top:6px;overflow:hidden}.smm-hh .pb i{display:block;height:100%;background:var(--c);border-radius:3px}',
    '.smm-hp{display:grid;grid-template-columns:32px minmax(0,1fr) auto;gap:10px;align-items:center;padding:7px 0;border-bottom:1px dashed var(--border2)}',
    '.smm-hp .t{display:flex;flex-direction:column;min-width:0;font-size:12.5px}.smm-hp .t small{font-size:10.5px;color:var(--text3)}',
    '.smm-hp .v{display:flex;flex-direction:column;align-items:flex-end;font-size:11px;color:var(--text3)}.smm-hp .v b{font-size:12.5px;color:var(--text)}',
    '.smm-av{width:32px;height:32px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;flex-shrink:0;background:var(--bg3);color:var(--text)}',
    '.smm-av.dir{background:rgba(52,211,153,.18);color:#059669}.smm-av.kom{background:rgba(196,181,253,.22);color:#7c3aed}',
    '[data-theme="dark"] .smm-av.dir{color:#6ee7b7}[data-theme="dark"] .smm-av.kom{color:#c4b5fd}',
    '.smm-chain{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 0;border-bottom:1px dashed var(--border2);font-size:12px}',
    '.smm-chain .nd{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:10px;background:var(--bg2);border:1px solid var(--border2);min-width:0}',
    '.smm-chain .nd i{font-style:normal}.smm-chain .nd small{display:block;font-size:10px;color:var(--text3);margin-left:4px}',
    '.smm-chain .nd.s{background:color-mix(in srgb,var(--accent) 12%,var(--card));border-color:color-mix(in srgb,var(--accent) 40%,transparent)}.smm-chain .nd.s em{font-style:normal;font-family:"IBM Plex Mono",monospace;font-weight:800;color:var(--accent)}',
    '.smm-chain .ar{color:var(--text3);font-weight:800}',
    '.smm-ckv{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.smm-ckv span{font-size:11.5px;padding:4px 10px;border-radius:999px;background:var(--bg2);color:var(--text2)}.smm-ckv b{font-family:"IBM Plex Mono",monospace}',
    '.smm-cbig{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.smm-clist2{margin-top:10px;display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;max-height:none}',
    '.smm-crow2{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:center;font-size:11.5px;padding:6px 8px;border-radius:8px;background:var(--bg2)}.smm-crow2 span{color:var(--text2)}',
    '.smm-h3 small{font-size:11px;font-weight:600;color:var(--text3)}',
    '.smm-brole{padding:8px 0;border-bottom:1px dashed var(--border2)}.smm-brole>small{display:block;font-size:10.5px;color:var(--text3);font-weight:700;text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px}',
    '.smm-brole>div{display:flex;flex-wrap:wrap;gap:6px}',
    '.smm-bp{display:inline-flex;align-items:center;gap:8px;padding:4px 12px 4px 4px;border-radius:999px;background:var(--bg2);border:1px solid var(--border2);font-size:12.5px}.smm-bp .smm-av{width:26px;height:26px;font-size:10px}',
    '.smm-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px}',
    '.smm-tiles .tl{display:grid;grid-template-columns:auto 1fr;grid-template-rows:auto auto;column-gap:10px;align-items:center;padding:10px 12px;border-radius:12px;background:var(--bg2);border:1px solid var(--border2);min-width:0}',
    '.smm-tiles .tl>i,.smm-tiles .tl>svg{grid-row:1/3;font-style:normal;font-size:20px}',
    '.smm-tiles .tl span{font-size:10.5px;color:var(--text3);font-weight:700}.smm-tiles .tl b{font-size:13px;color:var(--text);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.smm-uw{margin-top:10px}.smm-uw>small{display:block;font-size:10.5px;color:var(--text3);font-weight:700;margin-bottom:6px}',
    '.smm-uw>div{display:flex;flex-wrap:wrap;gap:6px}.smm-uw span{font-size:12px;font-weight:700;padding:5px 10px;border-radius:8px;background:var(--bg2);border:1px solid var(--border2);color:var(--text)}',
    '@media (max-width:640px){',
      '.smm-hm{grid-template-columns:26px minmax(0,1fr) auto;gap:8px;padding:9px 10px}.smm-hm .sk{display:none}.smm-hm .pc b{font-size:15px}',
      '.smm-hcomp{grid-template-columns:1fr;justify-items:center}.smm-hcomp .lg{width:100%}',
      '.smm-hcats .r{grid-template-columns:minmax(0,1fr) 54px auto}.smm-hcats .r svg{display:none}',
      '.smm-hov{flex-direction:column}.smm-hof li{grid-template-columns:20px 64px 1fr auto}',
      '.smm-clist2{grid-template-columns:1fr}.smm-tiles{grid-template-columns:1fr 1fr}.smm-hh .t{max-width:58%}',
    '}',
    /* Tablet */
    '@media (max-width:1099px){',
      '.smm-input.smm-search{width:200px}',
      '.smm-sum{grid-template-columns:repeat(3,minmax(0,1fr))}.smm-sum .smm-verdict{grid-column:1/-1}',
      '.smm-ins-sum{grid-template-columns:repeat(3,minmax(0,1fr))}.smm-ins-sum .smm-verdict{grid-column:1/-1}',
      '.smm-grid{grid-template-columns:1fr}',
      '.smm-flowrow{grid-template-columns:1fr}.smm-cal{grid-auto-rows:minmax(74px,auto)}.smm-cc .nv{font-size:14px}',
      '.smm-ins-row{grid-template-columns:minmax(0,1fr) 280px}',
      '.smm-hocols{display:flex;flex-direction:column}.smm-hocol{display:contents}',
      '#smmHoCompCard{order:1}#smmHoChartCard{order:2}#smmHoHoldersCard{order:3}#smmHoCountCard{order:4}#smmHoBoard{order:5}#smmHoCompany{order:6}',
      '.smm-ins-chart{height:250px}',
      '.smm-chart{height:400px}',
    '}',
    /* HP */
    '@media (max-width:640px){',
      '#page-smartmoney{padding:10px 10px 96px}',
      '.smm-wrap{gap:12px}',
      '.smm-title h2{font-size:19px}.smm-sub{font-size:12px}',
      '.smm-bar{padding:8px;gap:6px;margin:0;border-radius:12px}',
      '.smm-input{width:76px;padding:8px;font-size:13px}',
      '.smm-bar .smm-btn{padding:8px 10px}',
      '.smm-subtabs button{padding:8px 10px;font-size:13px}',
      '.smm-subtabs .l{display:none}.smm-subtabs .s{display:inline}',
      '.smm-filters{flex-wrap:nowrap}.smm-filters .smm-gdate{flex:1;justify-content:center}.smm-filters .smm-seg{flex:1;min-width:0}.smm-filters .smm-seg button{min-width:42px;padding:7px 10px}',
      '.smm-filters .smm-sel{flex-shrink:0;max-width:130px}',
      '.smm-card{padding:12px;border-radius:12px}',
      '.smm-sum,.smm-ins-sum{grid-template-columns:1fr 1fr;gap:8px}',
      '.smm-sum .smm-kpi:nth-child(2){grid-column:1/-1}',
      '.smm-ins-sum .smm-kpi:last-child{grid-column:1/-1}',
      '.smm-kpi .v{font-size:17px}.smm-kpi p{font-size:11px}',
      '.smm-verdict{flex-direction:row;align-items:center;gap:10px}.smm-gauge{width:110px}.smm-verdict .big{font-size:17px}.smm-verdict ul{font-size:11px}',
      '.smm-chart{height:320px}.smm-ins-chart{height:220px}',
      '.smm-cal{gap:4px;grid-auto-rows:minmax(60px,auto)}.smm-cc{padding:5px 5px 6px;border-radius:9px}.smm-cc .nv{font-size:11px}.smm-cc .mt .px{display:none}.smm-cc .mt small{font-size:8.5px}.smm-cc .ar{display:none}.smm-cc .nt{font-size:8.5px}.smm-callg small{display:none}',
      '.smm-legend{font-size:10.5px;min-height:44px;padding:5px 8px}',
      '.smm-radar-cols{grid-template-columns:1fr}',
      '.smm-rrow,.smm-rhead{grid-template-columns:50px 1fr 78px 56px}',
      '.smm-ins-mid{grid-template-columns:1fr!important}',
      '.smm-ins-row{grid-template-columns:1fr}.smm-ins-sidewrap{min-height:0}.smm-ins-side2{position:static;max-height:360px}',
      '.smm-ins-desk{display:none}.smm-icards{display:flex}',
      '.smm-tbl{font-size:11px}.smm-tbl td,.smm-tbl th{padding:6px 3px}',
      '.smm-totals{grid-template-columns:1fr 1fr 1fr;gap:6px}.smm-totals b{font-size:11px}',
      '.smm-seg button,.smm-btn,.smm-sel{min-height:34px}',
      '.smm-h3{font-size:15px;flex-wrap:wrap}.smm-h3 small{flex-basis:100%;order:3}',
      '.smm-bar{flex-wrap:wrap}.smm-bar-pick,.smm-bar-act{flex:1 1 100%}.smm-searchwrap{flex:1}.smm-input.smm-search{flex:1;width:auto;min-width:0}.smm-bar-act .smm-input{width:auto}',
      '.smm-subtabs{flex:1 1 100%;display:flex}.smm-subtabs button{flex:1}',
      '.smm-bkkpi{grid-template-columns:1fr 1fr}',
      '.smm-dvhead,.smm-dvrow{grid-template-columns:50px minmax(0,1fr) 78px}.smm-dvrow .hm2,.smm-dvhead .hm2{display:none}',
      '.smm-hotbl .hm,.smm-ptbl .hm{display:none}',
      '.smm-hotbl td.nmcol{min-width:140px}',
      '.smm-comp-splits{grid-template-columns:1fr}.smm-split+.smm-split{border-left:0;border-top:1px solid var(--border2)}',
      '.smm-stack{height:220px}.smm-stack .cols{gap:2px}.smm-stack .col span{font-size:8px}.smm-stack .col:nth-child(even) span{visibility:hidden}',
      '.smm-hhead,.smm-hrow{grid-template-columns:minmax(0,1fr) 64px 64px}',
      '.smm-kv{grid-template-columns:110px 1fr}',
    '}',
    '@media (min-width:641px) and (max-width:900px){.smm-ins-mid{grid-template-columns:repeat(2,minmax(0,1fr))!important}#smmInsAna1{grid-column:1/-1}}',
    // ── Bilah lengket ringkas saat di-scroll (semua ukuran layar) ──
    '#smmBarSentry{height:0}',
    '.smm-bar,.smm-bar .smm-input,.smm-bar .smm-btn,.smm-subtabs,.smm-subtabs button{transition:padding .18s ease,font-size .18s ease,gap .18s ease,border-radius .18s ease}',
    '#smmBar.smm-compact{padding:4px 8px;gap:8px;border-radius:10px;box-shadow:0 6px 18px rgba(0,0,0,.18)}',
    '#smmBar.smm-compact .smm-input.smm-search{padding:5px 10px;font-size:12px;width:200px;min-height:0}',
    '#smmBar.smm-compact .smm-btn{padding:5px 10px;font-size:12px;min-height:0}',
    '#smmBar.smm-compact .smm-subtabs{padding:2px;border-radius:9px;gap:2px}',
    '#smmBar.smm-compact .smm-subtabs button{padding:5px 12px;font-size:12px;min-height:0}',
    '@media (max-width:640px){',
      '#smmBar.smm-compact{flex-wrap:nowrap;padding:4px 6px;gap:6px}',
      '#smmBar.smm-compact .smm-bar-pick{flex:1 1 auto;min-width:0}',
      '#smmBar.smm-compact .smm-input.smm-search{width:auto}',
      '#smmBar.smm-compact .smm-subtabs{flex:0 0 auto;display:inline-flex}',
      '#smmBar.smm-compact .smm-subtabs button{flex:0 0 auto;padding:5px 8px;font-size:14px}',
      '#smmBar.smm-compact .smm-subtabs button>span{display:none}',
    '}',
    // Screener punya pencarian sendiri → bilah Smart Money tidak ditampilkan di sana.
    '#page-smartmoney[data-smm-sub="screener"] #smmBar,#page-smartmoney[data-smm-sub="screener"] #smmBarSentry{display:none!important}',
    // Detail transaksi yang dibuka di bawah barisnya (popup nama › Transaksi)
    '.smm-pp-tx.open{background:var(--bg2);border-radius:10px 10px 0 0}',
    '.smm-pp-txd{background:var(--bg2);border:1px solid var(--border2);border-top:0;border-radius:0 0 10px 10px;padding:8px 12px 12px;margin:0 0 6px}',
    '.smm-pp-txd .r{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px dashed var(--border2);font-size:12.5px}',
    '.smm-pp-txd .r span{color:var(--text3)}',
    '.smm-pp-txd .r b{font-weight:700;text-align:right;color:var(--text);font-family:"IBM Plex Mono",monospace;font-size:12px}',
    '.smm-pp-txd .r b span{color:inherit}.smm-pp-txd .r b .smm-up{color:var(--green)}.smm-pp-txd .r b .smm-dn{color:var(--red)}',
    '.smm-pp-txd .r .bk{color:var(--accent);cursor:pointer}',
    '.smm-pp-txd .nt{font-size:11px;color:var(--text3);margin-top:8px}',
    '.smm-pp-txd .smm-btn{width:100%;margin-top:10px}',
    // Investor Network + pilihan bulan (popup nama)
    '.smm-net-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:18px 0 8px}',
    '.smm-net-mrow{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px 0 10px}',
    '.smm-net-mrow::-webkit-scrollbar{display:none}',
    '.smm-net-mrow button{flex:0 0 auto;min-width:54px;padding:7px 10px;border-radius:9px;border:1px solid var(--border);background:var(--bg2);color:var(--text2);font:inherit;font-size:12px;font-weight:700;cursor:pointer}',
    '.smm-net-mrow button.on{border-color:var(--green,#4ade80);color:var(--green,#4ade80);background:transparent}',
    '.smm-nh{display:grid;grid-template-columns:62px minmax(0,1fr) 78px;align-items:center;gap:8px;width:100%;padding:9px 2px;border:0;border-bottom:1px solid var(--border2);background:none;color:var(--text);font:inherit;text-align:left;cursor:pointer}',
    '.smm-nh .c{font-weight:800}',
    '.smm-nh .p{text-align:right;font-family:"IBM Plex Mono",monospace;font-size:12px;color:var(--text2)}',
    '.smm-nh .p b{color:var(--text)}.smm-nh .p b.smm-up{color:var(--green)}.smm-nh .p b.smm-dn{color:var(--red)}',
    '.smm-nh .d{text-align:right;font-family:"IBM Plex Mono",monospace;font-size:12px;font-weight:700}',
    '.smm-net{position:relative;margin-top:12px;border:1px solid var(--border);border-radius:14px;background:var(--bg2);overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none;cursor:grab}',
    '.smm-net:active{cursor:grabbing}',
    '.smm-net .cring{transition:stroke-dashoffset .45s cubic-bezier(.2,.8,.2,1)}',
    '@media (prefers-reduced-motion:reduce){.smm-net .cring{transition:none}}',
    '.smm-net-all{position:absolute;top:8px;left:8px;z-index:2;border:1px solid var(--border);background:var(--card);color:var(--text);font:inherit;font-size:12px;font-weight:800;padding:6px 11px;border-radius:999px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.15)}',
    '.smm-net-all[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#fff}',
    '.smm-net.zoomed{cursor:grab}',
    '.smm-net-zb{position:absolute;top:8px;right:8px;z-index:3;display:flex;flex-direction:column;gap:4px}',
    '.smm-net-zb button{width:30px;height:30px;border-radius:8px;border:1px solid var(--border);background:var(--card);color:var(--text);font:inherit;font-size:16px;font-weight:800;line-height:1;cursor:pointer}',
    '.smm-net-mo{font-size:12px;font-weight:800;color:var(--green,#4ade80)}',
    '.smm-pp-mrow{margin:-2px 0 10px}',
    '.smm-mp .all{display:block;margin:12px auto 0;border:1px solid var(--border);background:var(--bg2);color:var(--text);font:inherit;font-size:13px;font-weight:700;border-radius:10px;padding:8px 14px;cursor:pointer}',
    '.smm-net svg{display:block;width:100%;height:auto}',
    '.smm-net .nd{cursor:pointer}',
    '.smm-net text{font-family:inherit;pointer-events:none}',
    '.smm-net-tip{position:absolute;z-index:2;left:8px;right:8px;max-height:46%;overflow-y:auto;background:var(--card);border:1px solid var(--border);border-radius:12px;padding:10px 12px;box-shadow:0 10px 26px rgba(0,0,0,.4);font-size:12px}',
    '.smm-net-tip h5{margin:0 0 4px;font-size:13px;font-weight:800;display:flex;justify-content:space-between;align-items:flex-start;gap:8px;line-height:1.3}',
    '.smm-net-tip h5 button{border:0;background:none;color:var(--text3);font-size:16px;line-height:1;cursor:pointer;padding:0}',
    '.smm-net-tip .tp{font-size:11px;color:var(--text3);margin-bottom:6px}',
    '.smm-net-tip .r{display:flex;justify-content:space-between;gap:10px;padding:3px 0}',
    '.smm-net-tip .r span{display:inline-flex;align-items:center;gap:6px;min-width:0}',
    '.smm-net-tip .r i{display:inline-block;width:7px;height:7px;border-radius:50%;flex:none}',
    '.smm-net-tip .r b{font-family:"IBM Plex Mono",monospace;font-weight:700}',
    '.smm-net-tip .go{margin-top:8px;width:100%}',
    '.smm-net-lg{display:flex;justify-content:center;gap:18px;font-size:12px;color:var(--text2);padding:8px 0 4px}',
    '.smm-net-lg i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:middle}',
    '.smm-mp-bg{position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center}',
    '.smm-mp{width:min(480px,100%);background:var(--card);color:var(--text);border:1px solid var(--border);border-radius:18px 18px 0 0;padding:8px 16px 20px}',
    '@media (min-width:641px){.smm-mp-bg{align-items:center}.smm-mp{border-radius:18px}}',
    '.smm-mp .gr{width:40px;height:4px;border-radius:2px;background:var(--border);margin:4px auto 10px}',
    '.smm-mp .hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}',
    '.smm-mp .hd b{font-size:15px}',
    '.smm-mp .hd button{border:0;background:none;font:inherit;font-weight:700;font-size:14px;cursor:pointer;padding:6px}',
    '.smm-mp .cx{color:var(--red,#fb7185)}.smm-mp .ok{color:var(--green,#4ade80)}.smm-mp .ok:disabled{opacity:.4;cursor:default}',
    '.smm-mp .wh{position:relative;display:grid;grid-template-columns:1.4fr 1fr;gap:8px}',
    '.smm-mp .band{position:absolute;left:0;right:0;top:80px;height:40px;border-radius:10px;background:var(--bg2);pointer-events:none}',
    '.smm-mp .col{position:relative;height:200px;overflow-y:auto;scroll-snap-type:y mandatory;scrollbar-width:none;-webkit-mask-image:linear-gradient(transparent,#000 30%,#000 70%,transparent);mask-image:linear-gradient(transparent,#000 30%,#000 70%,transparent)}',
    '.smm-mp .col::-webkit-scrollbar{display:none}',
    '.smm-mp .col div{height:40px;line-height:40px;text-align:center;scroll-snap-align:center;font-size:17px;font-weight:700;color:var(--text3);cursor:pointer}',
    '.smm-mp .col div.on{color:var(--text)}.smm-mp .col div.na{opacity:.45}',
    '.smm-mp .col div.pad{scroll-snap-align:none;cursor:default}',
    '.smm-mp .nt{min-height:18px;text-align:center;font-size:12px;color:var(--text3);margin-top:10px}',
    // Insider Activity: feed kartu; pencarian ada di halamannya sendiri.
    '#page-smartmoney[data-smm-sub="activity"] .smm-bar-pick,#page-smartmoney[data-smm-sub="activity"] #smmActive{display:none!important}',
    // Lebar penuh seperti halaman Smart Money lain; kartu tersusun dalam grid (1 kolom di HP, 2–4 di layar besar).
    '.smm-act-wrap{max-width:none;margin:0}',
    '#smmActList{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:12px;align-items:start}',
    '#smmActList>.smm-card{grid-column:1/-1}',
    '#smmActList.tbl{display:block}',
    '.smm-at-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:14px;background:var(--card)}',
    '.smm-at{width:100%;border-collapse:collapse;font-size:12.5px;min-width:1100px}',
    '.smm-at th{position:sticky;top:0;background:var(--bg2);text-align:left;font-weight:700;color:var(--text);padding:10px;border-bottom:1px solid var(--border);white-space:nowrap;vertical-align:bottom}',
    '.smm-at th small,.smm-at td small{display:block;font-weight:500;color:var(--text3);font-size:11px;margin-top:2px}',
    '.smm-at td{padding:10px;border-bottom:1px solid var(--border2);vertical-align:middle;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--text)}',
    '.smm-at tbody tr:hover td{background:color-mix(in srgb,var(--accent) 6%,transparent)}',
    '.smm-at tbody tr:last-child td{border-bottom:0}',
    '.smm-at .n{text-align:right}',
    '.smm-at td.ar{color:var(--text3);text-align:center;padding:10px 2px}',
    '.smm-at td.dt small{white-space:nowrap}',
    '.smm-at .tk{font-weight:800;cursor:pointer}',
    '.smm-at .tk:hover{color:var(--accent)}',
    '.smm-at td.nmc{white-space:normal;min-width:180px;max-width:280px}',
    '.smm-at .nm{color:var(--accent);font-weight:600;cursor:pointer}',
    '.smm-at .rb{display:inline-block;margin-left:6px;font-size:10px;font-weight:700;padding:1px 6px;border-radius:5px;border:1px solid var(--green,#059669);color:var(--green,#059669);vertical-align:1px}',
    '.smm-at .bk{color:var(--accent);font-weight:700;cursor:pointer}',
    '.smm-at .ty{font-weight:800}.smm-at .ty.d{color:var(--accent)}.smm-at .ty.f{color:var(--red)}',
    '.smm-at td.tj{white-space:normal;min-width:120px;max-width:200px;color:var(--text2)}',
    '.smm-at .mu{color:var(--text3)}',
    '.smm-act-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:4px 0 8px}',
    '.smm-act-bar .smm-input{flex:1 1 200px;min-width:0}',
    '.smm-act-side{display:inline-flex;gap:4px}',
    '.smm-act-side .smm-btn.on{background:var(--grad);color:#fff;border-color:transparent}',
    '.smm-act-tag{display:inline-block;font-size:10px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;padding:2px 9px;border-radius:999px;background:var(--bg2);border:1px solid var(--border);color:var(--text2)}',
    '.smm-fc{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:14px 14px 12px;margin:0;min-width:0}',
    '.smm-fc .fh{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:11.5px;color:var(--text3);font-weight:600}',
    '.smm-fc .fh b{color:var(--text2);font-weight:800}',
    '.smm-fc .fl{font-size:14.5px;margin-bottom:6px;font-weight:700}',
    '.smm-fc .fl .tk{color:var(--green,#059669);cursor:pointer}',
    // Baris label | nilai sejajar (seperti tabel kecil), nilai panjang turun ke baris berikut tanpa keluar kartu.
    '.smm-fc .fr{display:grid;grid-template-columns:112px minmax(0,1fr);gap:8px;font-size:13px;line-height:1.5;color:var(--text);padding:3px 0;border-top:1px dashed var(--border2)}',
    '.smm-fc .fr:first-of-type{border-top:0}',
    '.smm-fc .fr .k{font-weight:600;color:var(--text2)}',
    '.smm-fc .fr .v{min-width:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}',
    '.smm-fc .fr .nm{color:var(--accent);font-weight:700;cursor:pointer}',
    '.smm-fc .fr .bk{color:var(--accent);font-weight:700;cursor:pointer}',
    '.smm-fc .fr .ro{color:var(--text3);font-size:11.5px;margin-left:6px}',
    '@media (max-width:480px){.smm-tbl .lot{display:none}.smm-tbl td:nth-child(5){padding-left:6px}}',
    '@media (max-width:360px){.smm-sum,.smm-ins-sum{grid-template-columns:1fr}.smm-verdict{flex-direction:column;align-items:flex-start}}'
  ].join('\n');

  // ─────────────────────────── Data asli (R2 via Worker) ───────────────────────────
  // /api/smartmoney?code=KODE → { broker, insider } (lihat src/lib/smartmoney.js).
  // Format file yang diunggah upload_smartmoney.py:
  //   broker:  { code, updated, days:[iso], ohlc?:[[iso,o,h,l,c]],
  //              brokers:[{ code, bv:[], sv:[], bl:[], sl:[], fbv?:[], fsv?:[], fbl?:[], fsl?:[] }] }
  //            bv/sv = nilai beli/jual (Rp), bl/sl = lot beli/jual, f* = porsi investor asing.
  //   insider: { code, updated, sharesOut?, trades:[{ date, name, role, action:'BUY'|'SELL', shares,
  //              price, prev?, cur?, prevPct?, curPct?, value?, src, broker?, type?, tujuan? }] }
  // Saham tanpa data asli → dataset kosong (lihat emptyData), halaman menampilkan kotak kosong.
  var _real = {};          // code → dataset asli | false (tidak ada) | Promise (sedang dimuat)
  var _index = null;       // daftar kode yang punya data asli
  var _ohlcAll = null;     // cache /ohlc.json (fallback harga)

  // Saham tanpa data asli → dataset KOSONG (tidak ada data dummy). Halaman menampilkan kotak kosong.
  var _empty = {};
  function emptyData(code) {
    return _empty[code] || (_empty[code] = { code: code, days: [], ohlc: [], off: 0, brokers: [], insiders: [], trades: [], sharesOut: 1,
      nP: 0, nF: 0, end: '', real: false, none: true, hasForeign: false, hasBroker: false, hasInsider: false });
  }
  function getData(code) { return _real[code] && !_real[code].then ? _real[code] : emptyData(code); }

  // Semua data Smart Money diambil langsung dari server, tanpa Cache Storage browser, supaya semua perangkat
  // dan semua user melihat data yang sama. Server mengirim no-store. Gagal → null.
  function fetchJsonNet(url) {
    return fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : null; });
  }
  function cachedJson(url) {
    var parse = function (t) { try { return t ? JSON.parse(t) : null; } catch (_) { return null; } };
    return fetchJsonNet(url).then(parse).catch(function () { return null; });
  }
  function loadOhlc() {
    if (_ohlcAll) return _ohlcAll;
    _ohlcAll = fetch('/ohlc.json', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    return _ohlcAll;
  }
  function loadIndex() {
    return cachedJson('/api/smartmoney/index')
      .then(function (j) {
        var codes = j && j.ok && j.index && Array.isArray(j.index.codes) ? j.index.codes : [];
        _index = codes.map(function (c) { return String(c).toUpperCase(); }).filter(function (c) { return /^[A-Z0-9]{2,6}$/.test(c); });
        return _index;
      })
      .catch(function () { _index = []; return _index; });
  }
  // Ambil data mentah 1 saham dari R2. Bila file broker tidak memuat harga, harga diambil dari
  // /ohlc.json lalu DISISIPKAN ke data mentah supaya data bisa disimpan di cache lokal tanpa
  // perlu memuat ulang /ohlc.json (±3,5 MB).
  var _rawOf = {}, _rawStr = {};
  function fetchRaw(code) {
    return cachedJson('/api/smartmoney?code=' + encodeURIComponent(code))
      .then(function (j) {
        if (!j || !j.ok || (!j.broker && !j.insider && !j.holder)) return null;
        var needPx = !(j.broker && Array.isArray(j.broker.ohlc) && j.broker.ohlc.length);
        if (!needPx) return j;
        return loadOhlc().then(function (all) {
          var T = all && all.tickers && all.tickers[code];
          if (T && Array.isArray(T.candles) && T.candles.length) {
            var b = {}; Object.keys(j.broker || {}).forEach(function (k) { b[k] = j.broker[k]; });
            b.ohlc = T.candles;
            var o = {}; Object.keys(j).forEach(function (k) { o[k] = j[k]; }); o.broker = b;
            return o;
          }
          return j;
        });
      })
      .catch(function () { return null; });
  }
  function buildData(code, j) {
    try {
      var g = adapt(code, j.broker, j.insider, null, j.holder);
      if (g) { g.holder = adaptHolder(code, j.holder, g); g.hasHolder = !!g.holder; }
      return g || false;
    } catch (e) { console.warn('[smartmoney] data ' + code + ' tidak valid:', e); return false; }
  }
  function keepRaw(code, j) { _rawOf[code] = j; try { _rawStr[code] = JSON.stringify(j); } catch (_) { _rawStr[code] = null; } }
  function loadReal(code) {
    if (_real[code] !== undefined) return Promise.resolve(_real[code]);
    var p = fetchRaw(code).then(function (j) {
      var g = j ? buildData(code, j) : false;
      if (g) keepRaw(code, j);
      _real[code] = g; return g;
    });
    _real[code] = p;
    return p;
  }

  // ── Cache lokal (pola cache-first seperti Dashboard/Tracker) ──
  // Saham terakhir yang dibuka + daftar indeks disimpan di localStorage. Saat halaman dibuka lagi,
  // isi langsung tampil dari cache, lalu diperbarui diam-diam dari server (tanpa layar loading).
  var SMM_CACHE_KEY = 'smm.cache.v1', SMM_CACHE_MAX_AGE = 3 * 864e5, SMM_CACHE_MAX_LEN = 2000000;
  function readCache() {
    try {
      var w = JSON.parse(localStorage.getItem(SMM_CACHE_KEY) || 'null');
      if (!w || !w.ts || !w.code || !w.raw || Date.now() - w.ts > SMM_CACHE_MAX_AGE) return null;
      return w;
    } catch (_) { try { localStorage.removeItem(SMM_CACHE_KEY); } catch (__) {} return null; }
  }
  function writeCache(code) {
    var raw = _rawOf[code]; if (!raw) return;
    setTimeout(function () {
      try {
        var str = JSON.stringify({ ts: Date.now(), code: code, index: _index || [], raw: raw });
        if (str.length > SMM_CACHE_MAX_LEN) { localStorage.removeItem(SMM_CACHE_KEY); return; }
        localStorage.setItem(SMM_CACHE_KEY, str);
      } catch (_) { try { localStorage.removeItem(SMM_CACHE_KEY); } catch (__) {} }
    }, 80);
  }
  // Perbarui data saham dari server di belakang layar; render ulang hanya bila datanya berubah.
  function revalidate(code) {
    return fetchRaw(code).then(function (j) {
      if (!j) return;
      var str = null; try { str = JSON.stringify(j); } catch (_) {}
      if (str && str === _rawStr[code]) { writeCache(code); return; }
      var g = buildData(code, j); if (!g) return;
      _real[code] = g; keepRaw(code, j); writeCache(code);
      if (S.code === code) { if (S.actEnd > g.nF - 1 || S.actEnd < 0) actPresetDefault(g); renderAll(); }
    });
  }

  function isoOf(x) {
    if (typeof x === 'number') return new Date((x < 1e12 ? x * 1000 : x)).toISOString().slice(0, 10);
    var s = String(x || '').trim();
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);          // dd/mm/yyyy
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return null;
  }
  function num(v) { var n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }

  // Sebelum harga harian tersedia, isi hari-hari itu dari harga bulanan (price_history di data.json,
  // sumber grafik IHSG/TLKM di Dashboard). Nilainya interpolasi linear antar penutupan bulan.
  // Hari isian diberi approx=true supaya tidak dipakai untuk return atau statistik.
  function fillHistPx(code, px) {
    var ph = (typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.price_history)) ? DATA.price_history : null;
    var ks = Object.keys(px).sort(), first = ks[0], last = ks[ks.length - 1];
    if (!ph || !first) return px;
    var from = new Date(Date.parse(last) - 760 * 864e5).toISOString().slice(0, 10);   // cukup untuk rentang 2Y
    var anc = [];
    ph.forEach(function (r) {
      var v = r && r[code], d = r && r.date;
      if (typeof v !== 'number' || !(v > 0) || typeof d !== 'string') return;
      var me = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).toISOString().slice(0, 10);   // akhir bulan
      if (me < first) anc.push({ d: me, c: v });
    });
    if (!anc.length) return px;
    anc.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    anc.push({ d: first, c: px[first].close });
    var out = Object.assign({}, px), k = 0, t1 = Date.parse(first);
    for (var t = Math.max(Date.parse(anc[0].d), Date.parse(from)); t < t1; t += 864e5) {
      var dt = new Date(t), wd = dt.getUTCDay();
      if (wd === 0 || wd === 6) continue;
      var iso = dt.toISOString().slice(0, 10);
      while (k + 1 < anc.length && anc[k + 1].d <= iso) k++;
      var a = anc[k], b = anc[Math.min(k + 1, anc.length - 1)], span = Date.parse(b.d) - Date.parse(a.d);
      var c = Math.round(span > 0 ? a.c + (b.c - a.c) * (t - Date.parse(a.d)) / span : a.c);
      out[iso] = { open: c, high: c, low: c, close: c, approx: true };
    }
    return out;
  }
  function adapt(code, B, I, ohlcAll, H) {
    // 1) harga: dari file broker, atau /ohlc.json
    var px = {};
    if (B && Array.isArray(B.ohlc)) B.ohlc.forEach(function (r) { var d = isoOf(r[0]); if (d) px[d] = { open: num(r[1]), high: num(r[2]), low: num(r[3]), close: num(r[4]) }; });
    else if (ohlcAll && ohlcAll.tickers && ohlcAll.tickers[code] && Array.isArray(ohlcAll.tickers[code].candles)) {
      ohlcAll.tickers[code].candles.forEach(function (c) { var d = isoOf(c[0]); if (d) px[d] = { open: num(c[1]), high: num(c[2]), low: num(c[3]), close: num(c[4]) }; });
    }
    px = fillHistPx(code, px);
    var bDays = B && Array.isArray(B.days) ? B.days.map(isoOf) : [];
    var set = {};
    Object.keys(px).forEach(function (d) { set[d] = 1; });
    bDays.forEach(function (d) { if (d) set[d] = 1; });
    var days = Object.keys(set).sort();
    if (!days.length && I && Array.isArray(I.trades)) I.trades.forEach(function (t) { var d = isoOf(t.date); if (d) set[d] = 1; }), days = Object.keys(set).sort();
    if (!days.length && H) days = [isoOf(H.updated) || new Date().toISOString().slice(0, 10)];
    if (!days.length) return false;

    // 2) broker → array harian sejajar dengan days (hari tanpa data = 0)
    var dIdx = {}; days.forEach(function (d, i) { dIdx[d] = i; });
    var first = bDays.filter(Boolean).sort()[0];
    var off = first ? dIdx[first] : days.length;
    var nF = days.length - off;
    var meta = {};
    brokerList().forEach(function (b) { meta[b.code] = b; });
    var brokers = [], hasForeign = false;
    (B && Array.isArray(B.brokers) ? B.brokers : []).forEach(function (raw) {
      var cd = String(raw.code || '').toUpperCase(); if (!cd) return;
      var m = meta[cd] || { code: cd, name: raw.name || cd, foreign: !!raw.foreign };
      var b = { code: cd, name: titleCase(m.name), type: brokerType(m), f: 0, fx: false };
      var keys = ['bv', 'sv', 'bl', 'sl'], fx = ['fbv', 'fsv', 'fbl', 'fsl'].every(function (k) { return Array.isArray(raw[k]); });
      keys.forEach(function (k) {
        b[k] = new Float64Array(nF);
        if (fx) { b['f' + k] = new Float64Array(nF); b['d' + k] = new Float64Array(nF); }
      });
      bDays.forEach(function (d, i) {
        var t = dIdx[d] - off; if (!(t >= 0 && t < nF)) return;
        keys.forEach(function (k) {
          var v = num(raw[k] && raw[k][i]);
          b[k][t] += v;
          if (fx) { var f = num(raw['f' + k][i]); b['f' + k][t] += f; b['d' + k][t] += Math.max(0, v - f); }
        });
      });
      if (fx) { b.fx = true; hasForeign = true; }
      ['bf', 'sf'].forEach(function (k) {
        if (!Array.isArray(raw[k])) return;
        b[k] = new Float64Array(nF);
        bDays.forEach(function (d, i) { var t = dIdx[d] - off; if (t >= 0 && t < nF) b[k][t] += num(raw[k][i]); });
      });
      brokers.push(b);
    });

    // 3) harga yang bolong: isi dari harga kemarin, atau dari rata-rata transaksi broker
    var ohlc = [], prev = null;
    days.forEach(function (d, i) {
      var c = px[d];
      if (!c || !c.close) {
        var t = i - off, v = 0, l = 0;
        if (t >= 0) brokers.forEach(function (b) { v += b.bv[t]; l += b.bl[t]; });
        var avg = l > 0 ? v / (l * 100) : (prev ? prev.close : 0);
        c = { open: avg, high: avg, low: avg, close: avg };
      }
      c = { time: d, open: c.open || c.close, high: Math.max(c.high, c.open, c.close), low: Math.min(c.low || c.close, c.open, c.close), close: c.close, approx: !!c.approx };
      ohlc.push(c); prev = c;
    });

    // 4) insider
    var trades = [], people = {};
    var sharesOut = I && num(I.sharesOut) || 0;
    (I && Array.isArray(I.trades) ? I.trades : []).forEach(function (r) {
      var d = isoOf(r.date); if (!d) return;
      var act = String(r.action || '').toUpperCase().indexOf('S') === 0 || /JUAL/i.test(r.action) ? 'SELL' : 'BUY';
      var idx = -1;
      for (var k = days.length - 1; k >= 0; k--) { if (days[k] <= d) { idx = k; break; } }
      var sh = Math.abs(num(r.shares)), price = num(r.price) || (idx >= 0 ? ohlc[idx].close : 0);
      var prevS = r.prev != null ? num(r.prev) : null, curS = r.cur != null ? num(r.cur) : null;
      if (prevS == null && curS != null) prevS = act === 'BUY' ? curS - sh : curS + sh;
      if (curS == null && prevS != null) curS = act === 'BUY' ? prevS + sh : prevS - sh;
      var prevPct = r.prevPct != null ? num(r.prevPct) : (sharesOut && prevS != null ? prevS / sharesOut * 100 : 0);
      var curPct = r.curPct != null ? num(r.curPct) : (sharesOut && curS != null ? curS / sharesOut * 100 : 0);
      var t = {
        idx: idx, date: d, mdate: idx >= 0 ? days[idx] : d, name: String(r.name || '-').trim(), role: String(r.role || '').trim() || '-',
        action: act, shares: sh, prev: prevS || 0, cur: curS || 0, prevPct: prevPct, curPct: curPct,
        price: price, value: num(r.value) || sh * price,
        src: String(r.src || '').toUpperCase() === 'KSEI' ? 'KSEI' : 'IDX',
        broker: r.broker ? String(r.broker).toUpperCase() : '-',
        type: String(r.type || 'D').toUpperCase().charAt(0) === 'A' ? 'A' : 'D',
        tujuan: r.tujuan ? String(r.tujuan) : '-'
      };
      trades.push(t);
    });
    trades.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    trades.forEach(function (t) { people[t.name] = { name: t.name, role: t.role, type: t.type, hold: t.cur, pct: t.curPct }; });

    return {
      code: code, days: days, ohlc: ohlc, off: off, brokers: brokers,
      insiders: Object.keys(people).map(function (k) { return people[k]; }).sort(function (a, b) { return b.pct - a.pct; }),
      trades: trades, sharesOut: sharesOut || 1,
      nP: days.length, nF: nF, end: days[days.length - 1],
      real: true, hasForeign: hasForeign, hasBroker: brokers.length > 0 && nF > 0, hasInsider: trades.length > 0,
      updated: (B && B.updated) || (I && I.updated) || days[days.length - 1]
    };
  }

  // ─────────────────────────── Data kepemilikan (holder) ───────────────────────────
  // File R2 holder/{KODE}.json (diunggah upload_smartmoney.py):
  //   { code, updated, sharesOut?,
  //     profile:{ sector, subSector, industry, subIndustry, listingDate, ipoPrice, ipoAmount, ipoShares, freeFloat, underwriters:[] },
  //     board:[{ board:'direksi'|'komisaris', role, name, shares?, pct? }],
  //     shareholders:[{ name, shares, pct, tag? }],          // daftar pemegang terkini (termasuk Masyarakat)
  //     ubo:[{ name, via, vehicle?, pct }],
  //     movement:[{ month:'YYYY-MM', name, type, shares, scripless?, scrip?, pct }],   // pemegang > 1% (KSEI)
  //     composition:[{ month, cat:'ID'|'CP'|'MF'|'IB'|'IS'|'SC'|'PF'|'FD'|'OT'|'SCRIP', local, foreign }],
  //     holders:[{ date, count }] }                            // jumlah pemegang saham
  var CATS = [
    { k: 'CP', label: 'Korporasi', color: '#10b981' },
    { k: 'MF', label: 'Reksa Dana', color: '#14b8a6' },
    { k: 'IB', label: 'Institusi Keuangan', color: '#ef4444' },
    { k: 'ID', label: 'Individu (ritel)', color: '#3b82f6' },
    { k: 'IS', label: 'Asuransi', color: '#f59e0b' },
    { k: 'PF', label: 'Dana Pensiun', color: '#a855f7' },
    { k: 'SC', label: 'Perusahaan Efek', color: '#ec4899' },
    { k: 'FD', label: 'Yayasan', color: '#84cc16' },
    { k: 'OT', label: 'Lainnya', color: '#9ca3af' }
  ];
  var CAT_BY = {}; CATS.forEach(function (c) { CAT_BY[c.k] = c; });
  function lastDay(ym) { var p = ym.split('-'); return new Date(Date.UTC(+p[0], +p[1], 0)).toISOString().slice(0, 10); }
  function monthLabel(ym, long) { var p = ym.split('-'); return MON[+p[1] - 1] + (long ? ' ' + p[0] : ' ' + p[0].slice(2)); }

  function adaptHolder(code, H, g) {
    if (!H) return null;
    var so = num(H.sharesOut) || (g && g.sharesOut > 1 ? g.sharesOut : 0);
    var mv = {}, comp = {}, mset = {};
    (H.movement || []).forEach(function (x) {
      var m = String(x.month || '').slice(0, 7); if (!/^\d{4}-\d{2}$/.test(m)) return;
      mset[m] = 1;
      var sh = num(x.shares), sl = x.scripless != null ? num(x.scripless) : sh, sc = x.scrip != null ? num(x.scrip) : Math.max(0, sh - sl);
      (mv[m] = mv[m] || []).push({ name: String(x.name || '-').trim(), type: String(x.type || '-'), shares: sh, scripless: sl, scrip: sc, pct: num(x.pct) || (so ? sh / so * 100 : 0) });
    });
    (H.composition || []).forEach(function (x) {
      var m = String(x.month || '').slice(0, 7); if (!/^\d{4}-\d{2}$/.test(m)) return;
      mset[m] = 1;
      var c = comp[m] = comp[m] || { local: {}, foreign: {}, scrip: 0 };
      var k = String(x.cat || 'OT').toUpperCase();
      if (k === 'SCRIP') c.scrip += num(x.local) + num(x.foreign);
      else { if (!CAT_BY[k]) k = 'OT'; c.local[k] = (c.local[k] || 0) + num(x.local); c.foreign[k] = (c.foreign[k] || 0) + num(x.foreign); }
    });
    var months = Object.keys(mset).sort();
    var count = (H.holders || []).map(function (x) { return { date: isoOf(x.date), count: num(x.count) }; }).filter(function (x) { return x.date && x.count; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var hs = (H.shareholders || []).map(function (x) { return { name: String(x.name || '-').trim(), shares: num(x.shares), pct: num(x.pct), tag: x.tag || '' }; })
      .sort(function (a, b) { return b.pct - a.pct; });
    if (!so) { var hs1 = hs.filter(function (x) { return x.pct > 0 && x.shares > 0; })[0]; if (hs1) so = hs1.shares / hs1.pct * 100; }
    var P = H.profile || {};
    return {
      code: code, real: true, updated: H.updated || (months.length ? lastDay(months[months.length - 1]) : ''), sharesOut: so || 1,
      price: g && g.ohlc && g.ohlc.length ? g.ohlc[g.nP - 1].close : 0,
      months: months, mv: mv, comp: comp, count: count, holders: hs,
      board: (H.board || []).map(function (x) { return { board: /komis/i.test(x.board || x.role || '') ? 'komisaris' : 'direksi', role: x.role || '', name: String(x.name || '-').trim(), shares: num(x.shares), pct: x.pct != null ? num(x.pct) : (so && x.shares ? num(x.shares) / so * 100 : 0) }; }),
      ubo: (H.ubo || []).map(function (x) { return { name: String(x.name || '-').trim(), via: x.via || '', vehicle: x.vehicle || '', pct: num(x.pct) }; }),
      profile: {
        sector: P.sector || '', subSector: P.subSector || '', industry: P.industry || '', subIndustry: P.subIndustry || '',
        listingDate: isoOf(P.listingDate) || '', ipoPrice: num(P.ipoPrice), ipoAmount: num(P.ipoAmount), ipoShares: num(P.ipoShares),
        freeFloat: P.freeFloat != null ? num(P.freeFloat) : null, underwriters: Array.isArray(P.underwriters) ? P.underwriters : []
      }
    };
  }
  function getHolder(code) {
    var g = getData(code);
    return g.real ? g.holder || null : null;
  }

  // ─────────────────────────── State ───────────────────────────
  var S = {
    code: 'AVIA', period: '7d', pFrom: null, pTo: null, inv: 'all', sub: 'broker',
    metric: 'value', priceMode: 'candle', showPrice: true, flowView: (function () { try { localStorage.removeItem('smm_flowview'); } catch (_) {} return 'story'; })(),
    chips: [], hidden: {}, colors: {},
    cr: {},   // tanggal khusus per kartu: { flow|vxv|orbit|radar: { k, from, to } }. Kosong = ikut tanggal global.
    actEnd: 0, actStart: 0, actPreset: '7d', actMode: 'net', actSort: { side: 'b', key: 'val' }, actAll: false,
    skMetric: 'value', skFocus: null, bsView: 'sum', bsAll: false, obMetric: 'value', obFocus: null, obView: 'orbit', vxv: 'both',
    insSrc: 'ALL', insAct: 'ALL', insName: null, insRange: '6M', insHl: null,
    cal: { grp: 'sm', ym: null, end: null },
    broker: null, person: null, personAll: false, hoMonth: null, hoSide: 'all', hoChart: 'lf'
  };
  var root = null, flowChart = null, flowSeries = {}, insChart = null, insSeries = null;
  var _built = false;

  function G() { return getData(S.code); }
  function universe() { return _index && _index.length ? _index.slice(0, 40) : UNIVERSE; }
  function colorFor(code) {
    if (!S.colors[code]) {
      var used = {}; Object.keys(S.colors).forEach(function (k) { used[S.colors[k]] = 1; });
      var c = LINE_COLORS.filter(function (x) { return !used[x]; })[0] || LINE_COLORS[Object.keys(S.colors).length % LINE_COLORS.length];
      S.colors[code] = c;
    }
    return S.colors[code];
  }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function bkTag(code, type, name) {
    return '<span class="bk t-' + type + '" data-act="bkpop" data-v="' + esc(code) + '" role="button" tabindex="0" data-smm-tip="' + esc(code + ' · ' + name + ' (' + TYPE_META[type].label + ')') + '">' + esc(code) + '</span>';
  }
  function tip(text) { return '<i class="smm-tip" data-smm-tip="' + esc(text) + '">i</i>'; }
  function toast(msg) {
    var t = document.getElementById('smmToast');
    if (!t) { t = document.createElement('div'); t.id = 'smmToast'; t.className = 'smm-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  function defaultChips() {
    var g = G();
    var rows = aggregate(g, periodStart(g, '3M'), g.nF - 1, 'all').sort(function (a, b) { return b.net - a.net; });
    S.chips = rows.slice(0, 3).map(function (x) { return x.code; }).concat(rows.slice(-2).reverse().map(function (x) { return x.code; }));
    S.hidden = {}; S.colors = {};
    S.chips.forEach(colorFor);
  }

  // ─────────────────────────── Skeleton ───────────────────────────
  function skeleton() {
    var codes = [];
    try { if (typeof DATA !== 'undefined' && DATA && DATA.stock_list) codes = DATA.stock_list.map(function (s) { return s.code; }); } catch (_) {}
    UNIVERSE.forEach(function (c) { if (codes.indexOf(c) < 0) codes.push(c); });
    return '' +
    '<div class="smm-wrap">' +
      // Bar lengket: pilih saham + pindah halaman
      '<div id="smmBarSentry" aria-hidden="true"></div>' +
      '<div class="smm-bar" id="smmBar">' +
        '<div class="smm-bar-pick">' +
          '<div class="smm-searchwrap"><input class="smm-input smm-search" id="smmCode" maxlength="80" autocomplete="off" placeholder="Saham, broker, atau nama" aria-label="Cari kode saham, kode broker, atau nama insider" enterkeyhint="search"><div class="search-drop smm-drop" id="smmDrop" role="listbox"></div></div>' +
          '<button class="smm-btn primary" data-act="load">Cari</button>' +
        '</div>' +
        '<div class="smm-bar-act">' +
          '<input class="smm-input smm-search" id="smmActQ" maxlength="40" autocomplete="off" placeholder="Saham atau investor" aria-label="Cari kode saham atau nama investor" enterkeyhint="search">' +
          '<span class="smm-act-side">' + [['all', 'Semua'], ['B', 'Beli'], ['S', 'Jual']].map(function (x) { return '<button type="button" class="smm-btn" data-act="actside" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</span>' +
        '</div>' +
        '<div class="smm-subtabs" role="tablist">' +
          '<button role="tab" data-act="sub" data-v="broker" aria-label="Broker Activity" title="Broker Activity">📊 <span class="l">Broker Activity</span><span class="s">Broker</span></button>' +
          '<button role="tab" data-act="sub" data-v="insider" aria-label="Insider" title="Insider">🕵️ <span>Insider</span></button>' +
          '<button role="tab" data-act="sub" data-v="activity" aria-label="Insider Activity" title="Insider Activity">📰 <span class="l">Insider Activity</span><span class="s">Aktivitas</span></button>' +
          '<button role="tab" data-act="sub" data-v="holder" aria-label="Kepemilikan" title="Kepemilikan">🏛️ <span class="l">Kepemilikan</span><span class="s">Pemilik</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="smm-active" id="smmActive" hidden></div>' +

      // ═════════ HALAMAN 1: BROKER ACTIVITY ═════════
      '<div class="smm-pg" id="smmPgBroker">' +
        '<div class="smm-card smm-empty">📭 <b>Belum ada data broker untuk saham ini.</b><br>Unggah lewat <code>upload_smartmoney.py</code>, atau pilih saham lain di daftar atas.</div>' +
        '<div class="smm-filters">' +
          '<button class="smm-datebtn smm-gdate" data-act="gdate" aria-haspopup="dialog" title="Tanggal untuk semua kartu di halaman ini">📅 <span id="smmGDate">3 bulan terakhir</span> ▾</button>' +
          '<select class="smm-sel" id="smmInv" aria-label="Jenis investor">' +
            '<option value="all">Semua Investor</option><option value="F">Investor Asing</option><option value="D">Investor Domestik</option>' +
          '</select>' +
        '</div>' +

        '<section class="smm-card smm-profile" id="smmBkProfile" hidden></section>' +
        '<section class="smm-sum" id="smmSummary"></section>' +

        // Broker Flow (lebar) + Value × Volume (samping)
        '<div class="smm-flowrow">' +
        '<section class="smm-card" id="smmFlowCard">' +
          '<div class="smm-h3">Broker Flow <small id="smmFlowSub"></small>' + tip('Arus beli dikurangi jual (net) broker yang ada di chip, dijumlah sejak awal rentang tanggal kartu ini. Ringkasan: broker dibagi dua kubu, Akumulator (net beli) dan Distributor (net jual), lalu ditampilkan grafik harga, net flow kumulatif tiap kubu, dan net per broker. Grafik: harga (candle atau garis) plus garis kumulatif tiap broker; garis naik = terus menimbun, turun = terus melepas. Value = rupiah, Volume = lot. Tambah atau hapus broker lewat chip di bawah kartu; chip yang sama dipakai kartu Value × Volume. Tanggal: tombol 📅 di kartu (default ikut tanggal semua kartu).') + '</div>' +
          '<div class="smm-toolbar">' +
            cdateBtn('flow') +
            '<div class="smm-seg" id="smmFlowView" role="tablist" aria-label="Tampilan Broker Flow"><button data-act="flowview" data-v="story">Ringkasan</button><button data-act="flowview" data-v="chart">Grafik</button></div>' +
            '<div class="smm-seg" id="smmMetric"><button data-act="metric" data-v="value">Value</button><button data-act="metric" data-v="volume">Volume</button></div>' +
            '<div class="smm-seg smm-pricetog" id="smmPriceMode"><button data-act="pmode" data-v="candle">Candle</button><button data-act="pmode" data-v="line">Garis</button></div>' +
          '</div>' +
          '<div class="smm-st" id="smmFlowStory"></div>' +
          '<div class="smm-legend" id="smmFlowLegend" aria-live="polite"></div>' +
          '<div class="smm-chart" id="smmFlowChart"></div>' +
          '<div class="smm-chips" id="smmChips"></div>' +
          '<div class="smm-insight" id="smmFlowInsight"></div>' +
        '</section>' +
        '<section class="smm-card" id="smmVxvCard">' +
          '<div class="smm-h3">Value × Volume ' + tip('Untuk broker yang ada di chip Broker Flow. Value = rupiah, Volume = lot, rata-rata = value ÷ (lot × 100). Peta posisi: kiri-kanan = net value (kanan = net beli), atas-bawah = harga rata-rata dibanding harga sekarang, besar bubble = volume. Tabel kolom vs harga: untuk net beli = harga sekarang dibanding rata-rata beli; untuk net jual = rata-rata jual dibanding harga sekarang. Positif berarti posisinya untung. Tanggal: tombol 📅 di kartu.') + '</div>' +
          '<div class="smm-toolbar">' + cdateBtn('vxv') + '<div class="smm-seg" id="smmVxvMode"><button data-act="vxv" data-v="value">Value</button><button data-act="vxv" data-v="volume">Volume</button><button data-act="vxv" data-v="both">Keduanya</button></div></div>' +
          '<div class="smm-vx" id="smmVxv"></div>' +
        '</section>' +
        '</div>' +

        // Kartu baru: Broker Summary · Lawan transaksi · Kalender flow harian
        '<div class="smm-cols3">' +
          '<section class="smm-card" id="smmBSumCard">' +
            '<div class="smm-h3">Broker Summary ' + tip('Pembeli dan penjual terbesar pada tanggal terpilih. Ganti tanggal lewat 📅, geser per hari dengan ‹ ›, atau ketuk tanggal di Kalender flow. Net = beli dikurangi jual per broker, Gross = total beli dan total jual. Meter Broker action (Big Dist sampai Big Acc) membandingkan kekuatan 9 pembeli teratas dengan 9 penjual teratas. Ringkasan = tarik-tambang per peringkat dan gaya order (lot per transaksi, bila file memuat frekuensi). Tabel = rincian per broker. Ketuk kode broker untuk melihat aktivitasnya di semua saham.') + '</div>' +
            '<div class="smm-datebar2">' +
              '<button class="smm-dnav" data-act="dprev" aria-label="Geser ke hari sebelumnya">‹</button>' +
              '<button class="smm-datebtn" data-act="actdate" aria-haspopup="dialog">📅 <span id="smmActDate"></span> ▾</button>' +
              '<button class="smm-dnav" data-act="dnext" aria-label="Geser ke hari berikutnya">›</button>' +
              '<select class="smm-sel" id="smmActMode" aria-label="Mode"><option value="net">Net</option><option value="gross">Gross</option></select>' +
            '</div>' +
            '<div class="smm-toolbar"><div class="smm-seg" id="smmBsView"><button data-act="bsview" data-v="sum">Ringkasan</button><button data-act="bsview" data-v="table">Tabel</button></div></div>' +
            '<div class="smm-bs" id="smmBSum"></div>' +
          '</section>' +
          '<section class="smm-card" id="smmOrbitCard">' +
            '<div class="smm-h3">Lawan Transaksi ' + tip('Dari siapa satu broker membeli, atau kepada siapa ia menjual. Pilih broker di daftar pilihan. Bar warna = porsi lawan asing, lokal, BUMN, dan broker itu sendiri. Orbit = lingkaran lawan (besar lingkaran dan tebal garis = nilai), Aliran = daftar porsi tiap lawan. Angka ini estimasi: bursa tidak mencatat pasangan pembeli-penjual, jadi beli si broker dibagi ke penjual sesuai porsi jual masing-masing pada rentang yang sama. Tanggal default ikut Broker Summary, atau pilih sendiri lewat 📅.') + '</div>' +
            '<div class="smm-toolbar">' + cdateBtn('orbit') + '<div class="smm-seg" id="smmObView"><button data-act="obview" data-v="orbit">Orbit</button><button data-act="obview" data-v="flow">Aliran</button></div><div class="smm-seg" id="smmObMetric"><button data-act="obmetric" data-v="value">Value</button><button data-act="obmetric" data-v="volume">Volume</button></div></div>' +
            '<div class="smm-ob" id="smmOrbit"></div>' +
          '</section>' +
          '<section class="smm-card smm-calcard" id="smmCalCard"></section>' +
        '</div>' +

        '<section class="smm-card" id="smmRadarCard">' +
          '<div class="smm-h3">📡 Radar Smart Money <small id="smmRadarSub"></small>' + tip('Saham pantauan diurutkan menurut Skor Smart Money (0-100) pada rentang tanggal kartu ini. Kiri: skor 50 ke atas (cenderung dikumpulkan). Kanan: di bawah 50 (cenderung dilepas). Panjang batang = jarak skor dari 50. Net asing = net beli investor asing, Harga = perubahan harga pada rentang itu. Ketuk baris untuk membuka saham.') + '</div>' +
          '<div class="smm-toolbar" style="margin-bottom:8px">' + cdateBtn('radar') + '</div>' +
          '<p class="smm-desc">Saham mana yang sedang <b>dikumpulkan</b> dan <b>dilepas</b> pemain besar? Batang makin panjang = sinyal makin kuat.</p>' +
          '<div class="smm-radar-cols" id="smmRadar"></div>' +
        '</section>' +

        '<details class="smm-card smm-glossary"><summary>📘 Cara membaca halaman ini</summary><div class="smm-gloss">' +
          '<div><b>Bandar / broker besar</b>Pihak dengan dana besar (institusi, dana kelola, asing) yang transaksinya bisa menggerakkan harga.</div>' +
          '<div><b>Akumulasi</b>Pemain besar mengumpulkan saham sedikit demi sedikit. Biasanya terjadi sebelum harga naik.</div>' +
          '<div><b>Distribusi</b>Pemain besar menjual bertahap ke banyak pembeli kecil. Sering terjadi sebelum harga turun.</div>' +
          '<div><b>Net buy / net sell</b>Total beli dikurangi total jual. Positif = lebih banyak membeli.</div>' +
          '<div><b>Avg (harga rata-rata)</b>Kalau harga sekarang di atas avg beli bandar, bandar sedang untung.</div>' +
          '<div><b>Warna kode broker</b><span class="bk t-F">Merah</span> = asing, <span class="bk t-B">Hijau</span> = BUMN, <span class="bk t-D">Ungu</span> = domestik swasta.</div>' +
          '<div><b>Bukan rekomendasi</b>Smart money adalah petunjuk, bukan kepastian. Gabungkan dengan analisis fundamental & teknikal.</div>' +
        '</div></details>' +
      '</div>' +

      // ═════════ HALAMAN 2: INSIDER ═════════
      '<div class="smm-pg" id="smmPgInsider" hidden>' +
        '<div class="smm-card smm-empty">📭 <b>Belum ada data transaksi orang dalam untuk saham ini.</b><br>Unggah lewat <code>upload_smartmoney.py</code> (folder <code>smartmoney/insider/</code>), atau pilih saham lain.</div>' +
        '<section class="smm-card smm-profile" id="smmPersonCard" hidden></section>' +
        '<section class="smm-ins-sum" id="smmInsSum"></section>' +

        // Baris atas: grafik (lebar) + daftar orang dalam setinggi grafik (scroll bila panjang)
        '<div class="smm-ins-row">' +
        '<section class="smm-card" id="smmInsiderCard">' +
          '<div class="smm-h3">Harga & transaksi orang dalam <small id="smmInsSub"></small>' + tip('Harga saham dengan penanda transaksi orang dalam (direksi, komisaris, pengendali) yang dilaporkan ke IDX atau KSEI: ▲ hijau = beli, ▼ merah = jual, makin besar panah = makin besar nilainya. Pilih rentang 6M, 1Y, atau 2Y. Ketuk nama di daftar Orang dalam untuk menyorot dan memfilter transaksinya.') + '</div>' +
          '<div class="smm-toolbar" style="margin-bottom:8px"><div class="smm-seg" id="smmInsRange"><button data-act="insrange" data-v="6M">6M</button><button data-act="insrange" data-v="1Y">1Y</button><button data-act="insrange" data-v="2Y">2Y</button></div>' +
          '<span class="lbl smm-ins-legend"><b class="smm-up">▲ Beli</b> <b class="smm-dn">▼ Jual</b> · panah besar = transaksi besar</span></div>' +
          '<div class="smm-ins-chart" id="smmInsChart"></div>' +
        '</section>' +
          '<div class="smm-ins-sidewrap"><div class="smm-box smm-ins-side2" id="smmInsHolders"></div></div>' +
        '</div>' +

        '<div class="smm-ins-mid">' +
          '<div class="smm-box" id="smmInsRecord"></div>' +
          '<div class="smm-box" id="smmInsAna2"></div>' +
          '<div class="smm-box" id="smmInsYear"></div>' +
          '<div class="smm-box" id="smmInsAna1"></div>' +
        '</div>' +

        '<section class="smm-card" id="smmInsListCard">' +
          '<div class="smm-h3">Daftar transaksi ' + tip('Semua laporan transaksi orang dalam, terbaru di atas. Filter sumber (IDX atau KSEI) dan aksi (beli atau jual). Sebelum → sesudah = porsi kepemilikan pelapor sebelum dan sesudah transaksi.') + '</div>' +
          '<div class="smm-ins-filter">' +
            '<div class="smm-seg" id="smmInsSrc"><button data-act="inssrc" data-v="ALL">Semua</button><button data-act="inssrc" data-v="IDX">IDX</button><button data-act="inssrc" data-v="KSEI">KSEI</button></div>' +
            '<select class="smm-sel" id="smmInsAct" aria-label="Aksi"><option value="ALL">Semua Aksi</option><option value="BUY">Beli</option><option value="SELL">Jual</option></select>' +
            '<span id="smmInsTag"></span>' +
          '</div>' +
          '<div class="smm-tbl-wrap smm-ins-desk"><table class="smm-tbl smm-itbl" id="smmInsTbl"></table></div>' +
          '<div class="smm-icards" id="smmInsCards"></div>' +
          '<button class="smm-btn smm-more" data-act="insall" id="smmInsMore"></button>' +
        '</section>' +

        '<details class="smm-card smm-glossary"><summary>📘 Cara membaca halaman ini</summary><div class="smm-gloss">' +
          '<div><b>Insider</b>Direksi, komisaris, dan pengendali. Mereka wajib melapor ke IDX / KSEI saat jual-beli saham perusahaannya.</div>' +
          '<div><b>Beli oleh insider</b>Sering dianggap tanda yakin pada prospek perusahaan. Jual bisa karena butuh dana, belum tentu sinyal buruk.</div>' +
          '<div><b>Buy record</b>Persentase pembelian insider yang harganya lebih tinggi 1 minggu / 1, 3, 6, 12 bulan kemudian.</div>' +
          '<div><b>Sebelum → Sesudah</b>Persentase kepemilikan insider sebelum dan sesudah transaksi.</div>' +
          '<div><b>Bukan rekomendasi</b>Gunakan sebagai petunjuk tambahan, bukan satu-satunya dasar keputusan.</div>' +
        '</div></details>' +
      '</div>' +

      // ═════════ HALAMAN 3: KEPEMILIKAN ═════════
      '<div class="smm-pg" id="smmPgHolder" hidden>' +
        '<div class="smm-card smm-empty">📭 <b>Belum ada data kepemilikan untuk saham ini.</b><br>Unggah lewat <code>upload_smartmoney.py</code> (folder <code>smartmoney/holder/</code>), atau pilih saham lain.</div>' +
        '<section class="smm-ins-sum" id="smmHoSum"></section>' +
        '<section class="smm-card" id="smmHoMoveCard">' +
          '<div class="smm-h3">Pergerakan pemegang &gt; 1% <small id="smmHoMoveSub"></small>' + tip('Pemegang saham di atas 1% per akhir bulan (data KSEI). Pilih bulan di deretan atas. Bar paling atas = peta porsi semua pemegang (abu-abu = publik dan pemegang di bawah 1%). Tiap baris: porsi bulan ini, perubahan porsi dibanding bulan sebelumnya (%), jumlah lembar dan nilainya, scripless dan scrip, serta tren 12 bulan. BARU = masuk daftar, keluar daftar = turun ke bawah 1%. Ketuk nama untuk melihat jejaknya di saham lain.') + '</div>' +
          '<div class="smm-scroll smm-seg smm-months-seg" id="smmHoMoveMonths"></div>' +
          '<div class="smm-hobar" id="smmHoBar"></div>' +
          '<div id="smmHoMoveTxt"></div>' +
          '<div id="smmHoMoveTbl"></div>' +
        '</section>' +
        // Dua kolom yang tingginya disamakan; kartu terakhir tiap kolom mengisi sisa ruang (tanpa bolong)
        '<div class="smm-hocols">' +
         '<div class="smm-hocol">' +
          '<section class="smm-card" id="smmHoCompCard">' +
            '<div class="smm-h3">Komposisi pemegang ' + tip('Pembagian saham scripless per jenis investor KSEI (korporasi, reksa dana, institusi keuangan, individu, dan lainnya) pada bulan terpilih, beserta perubahan dibanding bulan sebelumnya. Pilih Semua, Lokal, atau Asing. Di bawah donat: perbandingan scrip vs scripless (atau lokal vs asing) dan ritel vs institusi. Ritel = individu, institusi = selain individu.') + '</div>' +
            '<div class="smm-scroll smm-seg smm-months-seg" id="smmHoCompMonths"></div>' +
            '<div class="smm-seg" id="smmHoSide" style="margin:8px 0"><button data-act="hoside" data-v="all">Semua</button><button data-act="hoside" data-v="local">Lokal</button><button data-act="hoside" data-v="foreign">Asing</button></div>' +
            '<div id="smmHoComp"></div>' +
          '</section>' +
          '<section class="smm-card" id="smmHoHoldersCard"><div class="smm-h3">Pemegang saham terkini ' + tip('Pemegang saham terbaru menurut laporan emiten, termasuk direksi dan komisaris yang memegang saham, serta pemilik manfaat akhir (UBO). Bar atas = peta porsi (abu-abu = publik). Ketuk nama untuk melihat jejaknya di saham lain.') + '</div><div id="smmHoHolders"></div></section>' +
          '<section class="smm-card" id="smmHoBoard"></section>' +
         '</div>' +
         '<div class="smm-hocol">' +
          '<section class="smm-card" id="smmHoChartCard">' +
            '<div class="smm-h3">Tren kepemilikan 12 bulan ' + tip('Porsi kepemilikan scripless 12 bulan terakhir per akhir bulan. Lokal vs Asing: garis porsi asing (skala diperbesar agar perubahan kecil terlihat) dan perubahannya tiap bulan (%). Per kategori: tren tiap jenis investor, porsi sekarang, dan perubahan sejak awal periode.') + '</div>' +
            '<div class="smm-toolbar"><div class="smm-seg" id="smmHoChartMode"><button data-act="hochart" data-v="lf">Lokal vs Asing</button><button data-act="hochart" data-v="cat">Per kategori</button></div></div>' +
            '<div class="smm-hokpi" id="smmHoChartKpi"></div>' +
            '<div id="smmHoChart"></div>' +
          '</section>' +
          '<section class="smm-card" id="smmHoCountCard"><div class="smm-h3">Jumlah pemegang saham ' + tip('Jumlah investor yang memegang saham ini per akhir bulan, sampai 24 bulan. Hijau = bertambah dari bulan sebelumnya, merah = berkurang. Jumlah pemegang yang turun berarti saham terkumpul di lebih sedikit tangan, sering menyertai akumulasi.') + '</div><div id="smmHoCount"></div></section>' +
          '<section class="smm-card" id="smmHoCompany"></section>' +
         '</div>' +
        '</div>' +
        '<details class="smm-card smm-glossary"><summary>📘 Cara membaca halaman ini</summary><div class="smm-gloss">' +
          '<div><b>Scrip vs scripless</b>Scrip = saham warkat (kertas). Scripless = saham elektronik di KSEI. Data komposisi hanya mencakup scripless.</div>' +
          '<div><b>Perubahan %</b>Selisih langsung dua persentase kepemilikan. Dari 2,31% ke 2,33% = naik 0,02%.</div>' +
          '<div><b>Jumlah pemegang turun</b>Saham terkumpul di lebih sedikit tangan. Sering menyertai akumulasi oleh pemain besar.</div>' +
          '<div><b>Jumlah pemegang naik</b>Saham menyebar ke banyak investor kecil. Waspada kalau terjadi bersamaan dengan distribusi bandar.</div>' +
          '<div><b>Pengendali & UBO</b>Pengendali = pemegang yang menguasai perusahaan. UBO = orang di balik perusahaan pengendali.</div>' +
          '<div><b>Free float</b>Porsi saham yang beredar bebas di publik. Free float kecil membuat harga lebih mudah digerakkan.</div>' +
        '</div></details>' +
      '</div>' +

      // ═════════ HALAMAN 4: SCREENER (modul terpisah: smartmoney-screener.js) ═════════
      '<div class="smm-pg" id="smmPgScreener" hidden></div>' +

      // ═════════ HALAMAN 5: INSIDER ACTIVITY (feed transaksi insider, sementara admin saja) ═════════
      '<div class="smm-pg" id="smmPgActivity" hidden></div>' +

      // Disclaimer edukasi: tampil di semua sub-halaman Smart Money (Broker, Insider, Kepemilikan, Screener, StockPro)
      '<div class="dm-disclaimer" style="margin:8px 0 0;max-width:none">' + 'Konten ini murni informasi <b>edukasi</b> dan <b>bukan</b> ajakan/rekomendasi membeli atau menjual saham. <b>Data Economstock Terminal</b> adalah rangkuman ringkas yang dikumpulkan untuk keperluan analisis edukatif — kami <b>tidak menyalin, mereproduksi, maupun menyebarluaskan</b> laporan asli. <b>Hak cipta atas laporan penuh tetap milik sekuritas penerbitnya</b>. Selalu lakukan riset secara mandiri dan pastikan kamu memahami risikonya sebelum mengambil keputusan investasi.' + '</div>' +
    '</div>';
  }

  // ─────────────────────────── Ringkasan ───────────────────────────
  function gaugeSvg(score) {
    var cx = 75, cy = 75, R = 60, segs = ['#ef4444', '#f97316', '#9ca3af', '#34d399', '#10b981'];
    var parts = '';
    for (var i = 0; i < 5; i++) {
      var a0 = Math.PI * (1 - i / 5), a1 = Math.PI * (1 - (i + 1) / 5);
      var x0 = cx + R * Math.cos(a0), y0 = cy - R * Math.sin(a0), x1 = cx + R * Math.cos(a1), y1 = cy - R * Math.sin(a1);
      parts += '<path d="M' + x0.toFixed(1) + ' ' + y0.toFixed(1) + ' A' + R + ' ' + R + ' 0 0 1 ' + x1.toFixed(1) + ' ' + y1.toFixed(1) + '" stroke="' + segs[i] + '" stroke-width="14" fill="none"/>';
    }
    var ang = Math.PI * (1 - score / 100);
    var nx = cx + (R - 18) * Math.cos(ang), ny = cy - (R - 18) * Math.sin(ang);
    return '<svg class="smm-gauge" viewBox="0 0 150 92" role="img" aria-label="Skor ' + score + '">' + parts +
      '<line x1="' + cx + '" y1="' + cy + '" x2="' + nx.toFixed(1) + '" y2="' + ny.toFixed(1) + '" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="5" fill="var(--text)"/>' +
      '<text x="' + cx + '" y="' + (cy + 16) + '" text-anchor="middle" font-size="16" font-weight="800" fill="var(--text)" font-family="IBM Plex Mono,monospace">' + score + '</text></svg>';
  }

  function renderSummary() {
    if (!G().hasBroker) return;
    var g = G(), rr = PR(g), t0 = rr[0], t1 = rr[1];
    var sc = smartScore(g, t0, t1), lab = scoreLabel(sc.score), al = accLabel(sc.acc);
    var pTxt = periodText();
    var c0 = g.ohlc[g.off + t0].open, c1 = pxEnd(g, t1).close, chg = (c1 / c0 - 1) * 100;
    var rows = sc.rows.slice().sort(function (a, b) { return b.net - a.net; });
    var top = rows[0], bot = rows[rows.length - 1];
    var gain = top.bAvg ? (c1 / top.bAvg - 1) * 100 : 0;
    var fl = sc.fNet;
    var ins = sc.ins;
    var insLab = ins.nb + ins.ns === 0 ? { k: 'n', t: 'Tidak ada transaksi' } : ins.net > 0 ? { k: 'a', t: 'Orang dalam MEMBELI' } : { k: 'd', t: 'Orang dalam MENJUAL' };
    var bullets = [
      (sc.acc > 0.1 ? '✅' : sc.acc < -0.1 ? '⚠️' : '➖') + ' Bandar: <b>' + al.label + '</b>',
      (!g.hasForeign ? '➖ Asing: belum ada data' : (fl > 0 ? '✅' : '⚠️') + ' Asing: net ' + (fl > 0 ? 'beli' : 'jual') + ' <b>' + fmtVal(Math.abs(fl), true) + '</b>'),
      (ins.net > 0 ? '✅' : ins.net < 0 ? '⚠️' : '➖') + ' Insider 6 bln: ' + (ins.nb + ins.ns ? (ins.nb + 'x beli, ' + ins.ns + 'x jual') : 'tidak ada transaksi')
    ];
    document.getElementById('smmSummary').innerHTML =
      '<div class="smm-card smm-verdict k-' + lab.k + '">' + gaugeSvg(sc.score) +
        '<div><h4>Skor Smart Money · ' + esc(S.code) + ' · ' + esc(pTxt) + '</h4>' +
        '<div class="big">' + esc(lab.label) + '</div><p>' + esc(lab.desc) + '</p><ul>' + bullets.map(function (b) { return '<li>' + b + '</li>'; }).join('') + '</ul></div>' +
        '<span style="position:absolute;top:10px;right:10px">' + tip('Skor 0-100 dari tiga komponen: 45% pola bandar (3 net pembeli terbesar dibanding 3 net penjual terbesar), 30% arus dana asing dibanding total transaksi, dan 25% transaksi orang dalam 6 bulan terakhir. 50 = netral, 55 ke atas = cenderung masuk, 45 ke bawah = cenderung keluar. Periode ikut tombol tanggal semua kartu.') + '</span>' +
      '</div>' +
      '<div class="smm-card smm-kpi"><h4>🏦 Bandar ' + tip('Broker dengan net beli terbesar pada periode tanggal semua kartu, harga rata-rata belinya, dan untung atau ruginya terhadap harga terakhir. Di bawahnya: broker dengan net jual terbesar.') + '</h4>' +
        '<div class="v">' + bkTag(top.code, top.type, top.name) + ' <span class="smm-up" style="font-size:16px">' + fmtVal(top.net) + '</span></div>' +
        '<span class="pill k-' + al.k + '">' + al.emoji + ' ' + al.label + '</span>' +
        '<p>Penimbun terbesar: <b>' + esc(top.name) + '</b>, rata-rata beli <b>' + nf(top.bAvg) + '</b>. Harga sekarang ' + nf(c1) + ' → bandar ' + (gain >= 0 ? '<b class="smm-up">untung ' + fmtPct(gain) + '</b>' : '<b class="smm-dn">rugi ' + fmtPct(gain) + '</b>') + '.</p>' +
        '<p style="margin-top:4px">Pelepas terbesar: ' + bkTag(bot.code, bot.type, bot.name) + ' <span class="smm-dn">' + fmtVal(bot.net) + '</span></p>' +
      '</div>' +
      '<div class="smm-card smm-kpi"><h4>🌏 Investor Asing ' + tip('Net beli dikurangi jual investor asing pada periode tanggal semua kartu, dan besarnya dibanding total transaksi. Hanya tersedia bila file data memuat porsi investor asing.') + '</h4>' +
        (g.hasForeign ?
        '<div class="v ' + signCls(fl) + '">' + fmtVal(fl, true) + '</div>' +
        '<span class="pill k-' + (fl > 0 ? 'a' : 'd') + '">' + (fl > 0 ? '⬆ Net Buy' : '⬇ Net Sell') + '</span>' +
        '<p>Dalam ' + esc(pTxt) + ', asing ' + (fl > 0 ? '<b>memasukkan</b>' : '<b>menarik</b>') + ' dana ' + fmtVal(Math.abs(fl), true) + ' atau ' + nf(Math.abs(fl) / sc.turnover * 100, 1) + '% dari total transaksi ' + fmtVal(sc.turnover, true) + '.</p>'
        : '<div class="v">-</div><span class="pill k-n">Belum ada data</span><p>File data saham ini belum berisi porsi investor asing (kolom fbv/fsv/fbl/fsl).</p>') +
      '</div>' +
      '<div class="smm-card smm-kpi smm-kpi-link" data-act="sub" data-v="insider" role="button" tabindex="0"><h4>🕵️ Orang Dalam ' + tip('Nilai beli dikurangi jual oleh direksi, komisaris, dan pengendali dalam 6 bulan terakhir, berikut jumlah transaksinya. Ketuk kartu untuk membuka halaman Insider.') + '</h4>' +
        '<div class="v ' + signCls(ins.net) + '">' + fmtVal(ins.net, true) + '</div>' +
        '<span class="pill k-' + insLab.k + '">' + insLab.t + '</span>' +
        '<p>6 bulan: beli <b class="smm-up">' + ins.nb + 'x</b>, jual <b class="smm-dn">' + ins.ns + 'x</b>. Harga ' + esc(pTxt) + ': <b class="' + signCls(chg) + '">' + fmtPct(chg) + '</b>.</p>' +
        '<span class="smm-go">Lihat halaman Insider →</span>' +
      '</div>';
  }

  // ── Radar dari ringkasan Screener (1 file untuk semua saham), menggantikan 40 request per saham.
  // Skor = rumus smartScore yang sama: 3 broker net beli & jual teratas, net asing / transaksi, insider 6 bulan.
  // Ringkasan memuat net broker harian ±21 hari terakhir; rentang yang lebih panjang memakai total 6 bulan.
  var _sum = null, _sumP = null, _ohlcJ = null;
  function loadSum() {
    if (_sumP) return _sumP;
    return (_sumP = cachedJson('/api/smartmoney/screener').then(function (j) {
      _sum = j && j.stocks && Array.isArray(j.days) && j.days.length ? j : false; return _sum;
    }).catch(function () { _sum = false; return false; }));
  }
  function tsIso(x) { if (typeof x === 'string') return x.slice(0, 10); var ms = x > 1e12 ? x : x * 1000; return new Date(ms).toISOString().slice(0, 10); }
  function sumRangeDates() {
    var g = cardRefG('radar'), ad = g && g.hasBroker ? actDays(g) : [];
    if (ad && ad.length) { var rr = CR(g, 'radar'); return [ad[rr[0]], ad[Math.min(rr[1], ad.length - 1)]]; }
    var days = _sum.days, o = S.cr.radar, per = o ? o.k : S.period, from = o ? o.from : S.pFrom, to = o ? o.to : S.pTo;
    if (per === 'custom' && from) return [from, to || days[days.length - 1]];
    var r = presetRange(days, days.length - 1, per);
    return [days[r[0]], days[r[1]]];
  }
  function pxChg(code, d0, d1) {
    var T = _ohlcJ && _ohlcJ.tickers && _ohlcJ.tickers[code], cs = T && T.candles;
    if (!cs || !cs.length) return null;
    var op = null, cl = null;
    for (var i = cs.length - 1; i >= 0; i--) {
      var d = tsIso(cs[i][0]);
      if (cl == null && d <= d1) cl = +cs[i][4];
      if (d >= d0) op = +cs[i][1] || +cs[i][4]; else if (cl != null) break;
    }
    return op && cl ? (cl / op - 1) * 100 : null;
  }
  function sumScore(code, d0, d1) {
    var x = _sum.stocks[code]; if (!x || !x.bk || !x.bk.length) return null;
    var days = _sum.days, u = _sum.u || 1, G0 = x.g || {}, i0 = -1, i1 = -1, i;
    for (i = 0; i < days.length; i++) { if (days[i] >= d0 && i0 < 0) i0 = i; if (days[i] <= d1) i1 = i; }
    if (i0 < 0 || i1 < i0) return null;
    var fNet = 0, tv = 0, hasF = false;
    for (i = i0; i <= i1; i++) {
      var fb = (G0.fB && G0.fB[i]) || 0, fs = (G0.fS && G0.fS[i]) || 0;
      if (fb || fs) hasF = true;
      fNet += (fb - fs) * u; tv += (((G0.smB && G0.smB[i]) || 0) + ((G0.rtB && G0.rtB[i]) || 0)) * u;
    }
    var rows = x.bk.map(function (row) {
      var nv = row[1] || [], off = days.length - nv.length, net = 0;
      if (i0 >= off) { for (var t = i0; t <= i1; t++) net += (nv[t - off] || 0) * u; }
      else { var w = row[2] || [0, 0]; net = ((w[0] || 0) - (w[1] || 0)) * u; }
      return { net: net };
    });
    var acc = accScore(rows).score;
    var fComp = hasF ? Math.tanh(fNet / (tv || 1) * 25) : 0;
    var cut = days[Math.max(0, days.length - 126)], buy = 0, sell = 0;
    (x.ins || []).forEach(function (r) { if (r[0] < cut) return; var v = (r[4] || 0) * (r[5] || 0); if (r[3] === 'BUY') buy += v; else sell += v; });
    var iComp = buy + sell > 0 ? (buy - sell) / (buy + sell) : 0;
    return { code: code, score: clamp(Math.round(50 + 50 * (0.45 * acc + 0.30 * fComp + 0.25 * iComp)), 0, 100), fNet: hasF ? fNet : null, chg: pxChg(code, d0, d1) };
  }
  function renderRadarSum() {
    var rd = sumRangeDates(), list = universe().slice();
    if (list.indexOf(S.code) < 0) list.push(S.code);
    var data = list.map(function (c) { return sumScore(c, rd[0], rd[1]); }).filter(Boolean);
    var acc = data.filter(function (x) { return x.score >= 50; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 6);
    var dis = data.filter(function (x) { return x.score < 50; }).sort(function (a, b) { return a.score - b.score; }).slice(0, 6);
    radarHtml(acc, dis, data.length);
  }
  function renderRadar() {
    if (_sum) { renderRadarSum(); return; }
    var key = S.period;
    var list = universe().slice();
    if (list.indexOf(S.code) < 0) list.push(S.code);
    list = list.filter(function (c) { var d = getData(c); return d.hasBroker; });
    var data = list.map(function (c) {
      var g = getData(c); if (!g.hasBroker) return null;
      var rr = CR(g, 'radar'), t0 = rr[0];
      var sc = smartScore(g, t0, rr[1]);
      var chg = (pxEnd(g, rr[1]).close / g.ohlc[g.off + t0].open - 1) * 100;
      return { code: c, score: sc.score, acc: sc.acc, fNet: g.hasForeign ? sc.fNet : null, chg: chg };
    }).filter(Boolean);
    var acc = data.filter(function (x) { return x.score >= 50; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 6);
    var dis = data.filter(function (x) { return x.score < 50; }).sort(function (a, b) { return a.score - b.score; }).slice(0, 6);
    radarHtml(acc, dis, list.length);
  }
  function radarHtml(acc, dis, nList) {
    function rowsHtml(arr, good) {
      if (!arr.length) return '<div class="smm-desc">Tidak ada saham di kategori ini.</div>';
      return '<div class="smm-rhead"><span>Kode</span><span>Skor</span><span>Net asing</span><span>Harga</span></div>' + arr.map(function (x) {
        var w = Math.abs(x.score - 50) * 2;
        return '<div class="smm-rrow' + (x.code === S.code ? ' on' : '') + '" data-act="quick" data-v="' + x.code + '">' +
          '<span class="c">' + x.code + '</span>' +
          '<span style="display:flex;align-items:center;gap:6px"><span class="smm-rbar" style="flex:1"><i style="width:' + w.toFixed(0) + '%;background:' + (good ? 'var(--green)' : 'var(--red)') + '"></i></span><b class="mono-n" style="font-size:11px;width:22px;text-align:right">' + x.score + '</b></span>' +
          '<span class="n ' + signCls(x.fNet) + '">' + (x.fNet == null ? '-' : fmtVal(x.fNet)) + '</span>' +
          '<span class="n ' + signCls(x.chg) + '">' + (x.chg == null ? '-' : fmtPct(x.chg)) + '</span></div>';
      }).join('');
    }
    document.getElementById('smmRadarSub').textContent = '· ' + periodText('radar') + ' · ' + nList + ' saham pantauan';
    document.getElementById('smmRadar').innerHTML =
      '<div class="smm-radar-col"><h5>🟢 Sedang dikumpulkan</h5>' + rowsHtml(acc, true) + '</div>' +
      '<div class="smm-radar-col"><h5>🔴 Sedang dilepas</h5>' + rowsHtml(dis, false) + '</div>';
  }

  // ─────────────────────────── Broker Flow ───────────────────────────
  function chartTheme() {
    var d = isDark();
    return {
      text: cssVar('--text2') || (d ? '#c4b8e8' : '#6e6490'),
      grid: d ? 'rgba(255,255,255,.06)' : 'rgba(26,15,60,.06)',
      up: d ? '#4ade80' : '#059669', down: d ? '#fb7185' : '#e11d48',
      line: cssVar('--text') || (d ? '#f4f2ff' : '#1a0f3c')
    };
  }
  function timeKey(t) {
    if (t == null) return null;
    if (typeof t === 'string') return t;
    if (typeof t === 'object' && 'year' in t) return t.year + '-' + String(t.month).padStart(2, '0') + '-' + String(t.day).padStart(2, '0');
    if (typeof t === 'number') return new Date(t * 1000).toISOString().slice(0, 10);
    return null;
  }
  function tickFmt(t) {
    var k = timeKey(t); if (!k) return '';
    var p = k.split('-');
    return (+p[2]) + ' ' + MON[+p[1] - 1];
  }
  function baseChartOpts(th, extra) {
    var o = {
      autoSize: true,
      layout: { background: { type: 'solid', color: 'transparent' }, textColor: th.text, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: th.grid }, horzLines: { color: th.grid } },
      rightPriceScale: { visible: true, borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.08 } },
      timeScale: { borderVisible: false, tickMarkFormatter: tickFmt, rightOffset: 4 },
      crosshair: { mode: 0 },
      handleScroll: true, handleScale: true
    };
    for (var k in extra) o[k] = extra[k];
    return o;
  }

  var _flowCum = {}, _flowIdx = {};
  function cumSeries(g, code, t0, t1) {
    if (t1 == null) t1 = g.nF - 1;
    var b = g.brokers.filter(function (x) { return x.code === code; })[0];
    if (!b) return [];
    var fac = invFac(b, S.inv), acc = 0, out = [], map = {};
    var BV = series(b, S.inv, 'bv'), SV = series(b, S.inv, 'sv'), BL = series(b, S.inv, 'bl'), SL = series(b, S.inv, 'sl');
    for (var t = t0; t <= t1; t++) {
      acc += (S.metric === 'value' ? (BV[t] - SV[t]) : (BL[t] - SL[t])) * fac;
      var d = g.days[g.off + t];
      out.push({ time: d, value: acc });
      map[d] = acc;
    }
    _flowCum[code] = map;
    return out;
  }

  // Pas: batang pertama menempel di tepi kiri area grafik, batang terakhir di tepi kanan.
  function flowFit(n) {
    if (!flowChart || !n) return;
    try { flowChart.timeScale().setVisibleLogicalRange({ from: -0.5, to: n - 0.5 }); }
    catch (_) { try { flowChart.timeScale().fitContent(); } catch (__) {} }
  }
  function buildFlow() {
    if (!G().hasBroker) return;
    var el = document.getElementById('smmFlowChart');
    if (!el) return;
    var g = G(), rr = CR(g, 'flow'), t0 = rr[0], t1 = rr[1], story = S.flowView === 'story';
    document.getElementById('smmFlowSub').textContent = '· ' + S.code + ' · ' + fmtDate(g.days[g.off + t0]) + ' – ' + fmtDate(g.days[g.off + t1]) + ' · ' + (S.metric === 'value' ? 'nilai (Rp)' : 'volume (lot)') + (S.inv === 'F' ? ' · investor asing' : S.inv === 'D' ? ' · investor domestik' : '');
    document.getElementById('smmFlowStory').hidden = !story;
    ['smmFlowChart', 'smmFlowLegend', 'smmPriceMode'].forEach(function (id) { document.getElementById(id).hidden = story; });
    if (story) {
      if (flowChart) { try { flowChart.remove(); } catch (_) {} flowChart = null; }
      flowSeries = {}; _flowCum = {}; _flowIdx = {};
      renderFlowStory();
      return;
    }
    if (_storyRO) { _storyRO.disconnect(); _storyRO = null; }
    if (!window.LightweightCharts) { setTimeout(buildFlow, 300); return; }
    if (flowChart) { try { flowChart.remove(); } catch (_) {} flowChart = null; }
    flowSeries = {}; _flowCum = {}; _flowIdx = {};
    var th = chartTheme();
    // Grafik dikunci: tidak bisa digeser/di-zoom, dan rentangnya pas dari tanggal awal sampai tanggal
    // akhir yang dipilih (tanpa ruang kosong di kiri/kanan). Grafik Insider tetap bisa digeser.
    flowChart = LightweightCharts.createChart(el, baseChartOpts(th, {
      leftPriceScale: { visible: true, borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.08 } },
      timeScale: { borderVisible: false, tickMarkFormatter: tickFmt, rightOffset: 0, lockVisibleTimeRangeOnResize: true },
      handleScroll: false, handleScale: false,
      kineticScroll: { touch: false, mouse: false }
    }));
    var px = g.ohlc.slice(g.off + t0, t1 >= lastDataIdx(g) ? g.nP : g.off + t1 + 1);
    px.forEach(function (c, i) { _flowIdx[c.time] = c; });
    var ps;
    if (S.priceMode === 'candle') {
      ps = flowChart.addCandlestickSeries({
        priceScaleId: 'right', upColor: th.up, downColor: th.down, borderUpColor: th.up, borderDownColor: th.down,
        wickUpColor: th.up, wickDownColor: th.down, priceFormat: { type: 'price', precision: 0, minMove: 1 }, visible: S.showPrice
      });
      ps.setData(px);
    } else {
      ps = flowChart.addLineSeries({ priceScaleId: 'right', color: th.line, lineWidth: 2, priceFormat: { type: 'price', precision: 0, minMove: 1 }, visible: S.showPrice, priceLineVisible: false });
      ps.setData(px.map(function (c) { return { time: c.time, value: c.close }; }));
    }
    flowSeries.__price = ps;
    var fmt = S.metric === 'value' ? function (v) { return fmtVal(v); } : function (v) { return fmtLot(v); };
    S.chips.forEach(function (code) {
      var s = flowChart.addLineSeries({
        priceScaleId: 'left', color: colorFor(code), lineWidth: 2, title: code,
        priceFormat: { type: 'custom', formatter: fmt, minMove: 1 },
        priceLineVisible: false, lastValueVisible: true, visible: !S.hidden[code],
        crosshairMarkerRadius: 3
      });
      s.setData(cumSeries(g, code, t0, t1));
      flowSeries[code] = s;
    });
    // garis nol (acuan beli = jual)
    if (S.chips.length && flowSeries[S.chips[0]]) {
      flowSeries[S.chips[0]].createPriceLine({ price: 0, color: th.text, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
    }
    flowFit(px.length);
    flowChart.subscribeCrosshairMove(function (param) { flowLegend(timeKey(param && param.time)); });
    flowLegend(null);
  }

  // ─────────────── Broker Flow · tampilan Ringkasan (cerita) ───────────────
  // Kubu Akumulator = chip broker dengan net > 0, Distributor = net < 0.
  // Grafik dibuat sebagai SVG dengan lebar = lebar container (teks tidak ikut mengecil).
  var _story = null, _storyRO = null, _storyW = 0;
  function stSign(v, vol) {
    if (!isFinite(v)) return '-';
    return (v > 0 ? '+' : '') + (vol ? fmtLot(v) + ' lot' : fmtVal(v));
  }
  function stDay(k) { var p = k.split('-'); return (+p[2]) + ' ' + MON[+p[1] - 1]; }
  function flowStoryData() {
    var g = G(), rr = CR(g, 'flow'), t0 = rr[0], t1 = rr[1], vol = S.metric !== 'value';
    var by = {}, bmap = {};
    aggregate(g, t0, t1, S.inv).forEach(function (x) { by[x.code] = x; });
    g.brokers.forEach(function (b) { bmap[b.code] = b; });
    var list = S.chips.filter(function (c) { return !S.hidden[c] && by[c]; }).map(function (c) {
      var x = by[c], v = vol ? x.netL : x.net; return { code: c, name: x.name, type: x.type, v: v, nv: x.net, nl: x.netL, avg: v >= 0 ? x.bAvg : x.sAvg };
    }).sort(function (a, b) { return b.v - a.v; });
    var acc = list.filter(function (x) { return x.v > 0; }), dis = list.filter(function (x) { return x.v < 0; });
    var n = Math.max(0, t1 - t0 + 1), A = [], D = [], days = [], px = [], i;
    for (i = 0; i < n; i++) {
      A.push(0); D.push(0); days.push(g.days[g.off + t0 + i]);
      var c = g.ohlc[g.off + t0 + i];
      px.push(c ? c.close : (px.length ? px[px.length - 1] : 0));
    }
    function addCum(arr, code) {
      var b = bmap[code]; if (!b) return;
      var fac = invFac(b, S.inv), B = series(b, S.inv, vol ? 'bl' : 'bv'), Sx = series(b, S.inv, vol ? 'sl' : 'sv'), s = 0;
      for (var k = 0; k < n; k++) { s += ((B[t0 + k] || 0) - (Sx[t0 + k] || 0)) * fac; arr[k] += s; }
    }
    acc.forEach(function (x) { addCum(A, x.code); });
    dis.forEach(function (x) { addCum(D, x.code); });
    var sumA = acc.reduce(function (s, x) { return s + x.v; }, 0), sumD = dis.reduce(function (s, x) { return s + x.v; }, 0);
    var last = pxEnd(g, t1), first = g.ohlc[g.off + t0];
    var c0 = first ? first.open : px[0], c1 = last ? last.close : px[n - 1];
    // Titik balik: puncak / lembah net gabungan yang paling banyak "dikembalikan" sesudahnya
    var turn = -1;
    if (n >= 10) {
      var N = A.map(function (a, k) { return a + D[k]; }), iMax = 0, iMin = 0;
      N.forEach(function (v, k) { if (v > N[iMax]) iMax = k; if (v < N[iMin]) iMin = k; });
      var rng = N[iMax] - N[iMin], rMax = N[iMax] - N[n - 1], rMin = N[n - 1] - N[iMin];
      var cand = rMax >= rMin ? iMax : iMin, retr = Math.max(rMax, rMin);
      if (rng > 0 && retr > rng * 0.25 && cand > n * 0.08 && cand < n * 0.92) turn = cand;
    }
    // Jendela paling aktif tiap kubu (untuk catatan di grafik)
    var w = Math.max(3, Math.round(n / 6)), bestA = null, bestD = null;
    for (i = 0; i + w < n; i++) {
      var dA = A[i + w] - A[i], dD = D[i + w] - D[i];
      if (dA > 0 && (!bestA || dA > bestA.d)) bestA = { i: i, j: i + w, d: dA };
      if (dD < 0 && (!bestD || dD < bestD.d)) bestD = { i: i, j: i + w, d: dD };
    }
    if (bestA) bestA.txt = px[bestA.j] < px[bestA.i] ? 'Menyerap saat harga turun' : 'Akumulasi menguat';
    if (bestD) bestD.txt = px[bestD.j] > px[bestD.i] ? 'Melepas saat harga naik' : 'Tekanan jual';
    return { g: g, n: n, vol: vol, list: list, acc: acc, dis: dis, A: A, D: D, days: days, px: px, sumA: sumA, sumD: sumD,
      net: sumA + sumD, c0: c0, c1: c1, chg: c1 - c0, chgP: c0 ? (c1 / c0 - 1) * 100 : 0, turn: turn, bestA: bestA, bestD: bestD };
  }
  function flowStoryHead(d) {
    var per = periodText('flow'), big = Math.max(d.sumA, -d.sumD), down = d.chg < 0, net = stSign(d.net, d.vol);
    if (d.acc.length && d.dis.length && big > 0 && Math.abs(d.net) / big < 0.25)
      return { k: 'n', kick: 'Tarik-tambang ' + per, head: 'Dua kubu broker saling meniadakan: net hanya sekitar ' + net };
    if (d.net >= 0)
      return { k: 'a', kick: 'Akumulasi ' + per, head: down ? 'Kubu pembeli menampung saat harga turun: net ' + net + ' masuk' : 'Kenaikan harga ditopang kubu pembeli: net ' + net + ' masuk' };
    return { k: 'd', kick: 'Distribusi ' + per, head: down ? 'Kubu penjual menekan harga: net ' + net + ' keluar' : 'Harga naik, tapi kubu penjual melepas: net ' + net };
  }
  function renderFlowStory() {
    var box = document.getElementById('smmFlowStory'); if (!box) return;
    if (!G().hasBroker) { box.innerHTML = ''; return; }
    var d = flowStoryData(); _story = d;
    if (!d.list.length || d.n < 2) {
      box.innerHTML = '<div class="smm-cardnote">' + (d.n < 2 ? 'Rentang tanggal hanya 1 hari. Pilih minimal 2 hari lewat tombol 📅 tanggal untuk melihat grafik arus.' : 'Pilih minimal satu broker lewat chip di bawah untuk melihat ringkasan.') + '</div>';
      return;
    }
    var h = flowStoryHead(d), g = d.g;
    var rng = fmtDate(d.days[0]) + ' – ' + fmtDate(d.days[d.n - 1], true);
    var camp = function (cls, title, arr, sum) {
      return '<div class="smm-st-camp ' + cls + '"><div class="l">' + title + ' <b>' + (arr.length ? arr.map(function (x) { return esc(x.code); }).join('+') : '-') + '</b></div>' +
        '<div class="v">' + (arr.length ? stSign(sum, d.vol) : '-') + '</div></div>';
    };
    var max = d.list.reduce(function (m, x) { return Math.max(m, Math.abs(x.v)); }, 0) || 1;
    var bars = d.list.map(function (x) {
      return '<div class="smm-st-bar ' + (x.v >= 0 ? 'a' : 'd') + '" data-smm-tip="' + esc(x.code + ' · ' + x.name + ' (' + TYPE_META[x.type].label + ')') + '">' +
        '<span class="c"><i style="background:' + colorFor(x.code) + '"></i>' + esc(x.code) + '</span>' +
        '<span class="t"><i style="width:' + Math.max(2, Math.abs(x.v) / max * 100).toFixed(1) + '%"></i></span>' +
        '<span class="n">' + stSign(x.v, d.vol) + '</span></div>';
    }).join('');
    box.innerHTML =
      '<div class="smm-st-top"><div><div class="cd">' + esc(S.code) + '</div><div class="px">' + nf(d.c1) + '</div></div>' +
        '<div class="ch ' + signCls(d.chg) + '">' + (d.chg > 0 ? '+' : d.chg < 0 ? '−' : '') + nf(Math.abs(d.chg)) + ' (' + fmtPct(d.chgP, 2) + ')<small>' + rng + '</small></div></div>' +
      '<div class="smm-st-hero ' + h.k + '"><div class="smm-st-kick">' + esc(h.kick) + '</div><div class="smm-st-head">' + esc(h.head) + '</div>' +
        '<div class="smm-st-camps">' + camp('a', 'Akumulator', d.acc, d.sumA) + camp('d', 'Distributor', d.dis, d.sumD) + '</div></div>' +
      '<div class="smm-st-body">' +
        '<div class="smm-st-box smm-st-plotbox">' +
          '<div class="smm-st-read" id="smmStRead"></div>' +
          '<div class="smm-st-plots" id="smmStPlots"><div class="smm-st-lbl">Harga</div><svg id="smmStPx" aria-label="Grafik harga"></svg>' +
          '<div class="smm-st-lbl">Net flow kumulatif' + (S.inv !== 'all' ? ' (estimasi)' : '') + '<span><i class="a"></i>Akumulator <i class="d"></i>Distributor</span></div><svg id="smmStFl" aria-label="Grafik net flow kumulatif"></svg>' +
          '<div class="smm-st-x" aria-hidden="true"></div></div>' +
        '</div>' +
        '<div class="smm-st-box"><div class="smm-st-lbl">Net ' + (d.vol ? 'volume' : 'value') + ' per broker</div><div class="smm-st-bars">' + bars + '</div>' +
          '<p class="smm-st-note">Kumulatif net beli − jual broker yang dipilih (chip di bawah), periode ' + rng + (S.inv !== 'all' ? '. Porsi ' + (S.inv === 'F' ? 'asing' : 'domestik') + ' sebagian berupa estimasi.' : '.') + ' Pilih <b>Grafik</b> untuk candle & garis per broker.</p></div>' +
      '</div>';
    drawStoryPlots();
    var plots = document.getElementById('smmStPlots');
    plots.addEventListener('pointermove', storyHover);
    plots.addEventListener('pointerdown', storyHover);
    plots.addEventListener('pointerleave', function () { storyRead(-1); });
    if (window.ResizeObserver) {
      if (_storyRO) _storyRO.disconnect();
      _storyRO = new ResizeObserver(function () {
        var p = document.getElementById('smmStPlots');
        if (p && p.clientWidth && Math.abs(p.clientWidth - _storyW) > 4) drawStoryPlots();
      });
      _storyRO.observe(plots);
    }
  }
  var ST_PAD = { l: 6, r: 6 };
  function stX(i, W, n) { return ST_PAD.l + (n > 1 ? i / (n - 1) : 0.5) * (W - ST_PAD.l - ST_PAD.r); }
  function stPath(vals, W, y, n) { return vals.map(function (v, i) { return (i ? 'L' : 'M') + stX(i, W, n).toFixed(1) + ' ' + y(v).toFixed(1); }).join(''); }
  function stText(x, y, W, txt, cls) {
    var anc = x < W * 0.22 ? 'start' : x > W * 0.78 ? 'end' : 'middle';
    return '<text class="' + cls + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + anc + '">' + esc(txt) + '</text>';
  }
  function drawStoryPlots() {
    var d = _story, plots = document.getElementById('smmStPlots'); if (!d || !plots) return;
    var W = plots.clientWidth || 600, n = d.n; _storyW = plots.clientWidth;
    var narrow = W < 420;
    // ── Harga ──
    var H1 = narrow ? 118 : 132, pt = 20, pb = 18;
    var lo = Math.min.apply(null, d.px), hi = Math.max.apply(null, d.px); if (hi === lo) { hi += 1; lo -= 1; }
    var y1 = function (v) { return pt + (hi - v) / (hi - lo) * (H1 - pt - pb); };
    var iHi = d.px.indexOf(Math.max.apply(null, d.px)), iLo = d.px.indexOf(Math.min.apply(null, d.px));
    var line = stPath(d.px, W, y1, n);
    var s1 = '<defs><linearGradient id="smmStGp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="gp0"/><stop offset="1" class="gp1"/></linearGradient></defs>' +
      '<path class="pa" d="' + line + 'L' + stX(n - 1, W, n).toFixed(1) + ' ' + H1 + 'L' + stX(0, W, n).toFixed(1) + ' ' + H1 + 'Z"/>' +
      '<path class="pl" d="' + line + '"/>';
    if (d.turn >= 0) {
      var tx = stX(d.turn, W, n);
      s1 += '<line class="tl" x1="' + tx.toFixed(1) + '" x2="' + tx.toFixed(1) + '" y1="12" y2="' + H1 + '"/>' + stText(tx + (tx > W * 0.78 ? -4 : 4), 10, W, 'Titik balik ' + stDay(d.days[d.turn]), 'tt');
    }
    var xh = stX(iHi, W, n), xl = stX(iLo, W, n);
    s1 += '<circle class="pk" cx="' + xh.toFixed(1) + '" cy="' + y1(d.px[iHi]).toFixed(1) + '" r="2.6"/>' + stText(xh, (d.turn >= 0 && Math.abs(xh - stX(d.turn, W, n)) < 110 && y1(d.px[iHi]) - 6 < 24) ? y1(d.px[iHi]) + 14 : Math.max(10, y1(d.px[iHi]) - 6), W, 'Puncak ' + nf(d.px[iHi]), 'pt');
    s1 += '<circle class="pk" cx="' + xl.toFixed(1) + '" cy="' + y1(d.px[iLo]).toFixed(1) + '" r="2.6"/>' + stText(xl, Math.min(H1 - 2, y1(d.px[iLo]) + 13), W, 'Low ' + nf(d.px[iLo]), 'pt');
    s1 += '<circle class="ld" cx="' + stX(n - 1, W, n).toFixed(1) + '" cy="' + y1(d.px[n - 1]).toFixed(1) + '" r="4"/>';
    var sv1 = document.getElementById('smmStPx');
    sv1.setAttribute('viewBox', '0 0 ' + W + ' ' + H1); sv1.setAttribute('height', H1); sv1.innerHTML = s1;
    // ── Net flow kumulatif ──
    var H2 = narrow ? 128 : 142, ft = 14, fb = 22;
    var all = d.A.concat(d.D, [0]), fmin = Math.min.apply(null, all), fmax = Math.max.apply(null, all);
    if (fmax === fmin) { fmax += 1; fmin -= 1; }
    var y2 = function (v) { return ft + (fmax - v) / (fmax - fmin) * (H2 - ft - fb); }, y0 = y2(0);
    var area = function (arr) { var p = stPath(arr, W, y2, n); return { line: p, area: p + 'L' + stX(n - 1, W, n).toFixed(1) + ' ' + y0.toFixed(1) + 'L' + stX(0, W, n).toFixed(1) + ' ' + y0.toFixed(1) + 'Z' }; };
    var s2 = '<defs><linearGradient id="smmStGa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="ga0"/><stop offset="1" class="ga1"/></linearGradient>' +
      '<linearGradient id="smmStGd" x1="0" y1="1" x2="0" y2="0"><stop offset="0" class="gd0"/><stop offset="1" class="gd1"/></linearGradient></defs>';
    s2 += '<line class="zl" x1="' + ST_PAD.l + '" x2="' + (W - ST_PAD.r) + '" y1="' + y0.toFixed(1) + '" y2="' + y0.toFixed(1) + '"/>';
    if (d.acc.length) { var a = area(d.A); s2 += '<path class="aa" d="' + a.area + '"/><path class="al" d="' + a.line + '"/>'; }
    if (d.dis.length) { var b = area(d.D); s2 += '<path class="da" d="' + b.area + '"/><path class="dl" d="' + b.line + '"/>'; }
    if (d.turn >= 0) { var tx2 = stX(d.turn, W, n); s2 += '<line class="tl" x1="' + tx2.toFixed(1) + '" x2="' + tx2.toFixed(1) + '" y1="0" y2="' + (H2 - fb) + '"/>'; }
    if (d.bestA && d.acc.length) {
      var ma = Math.round((d.bestA.i + d.bestA.j) / 2);
      var aTop = Math.max.apply(null, d.A.slice(d.bestA.i, d.bestA.j + 1));
      s2 += stText(stX(ma, W, n), Math.max(10, y2(aTop) - 8), W, d.bestA.txt, 'na');
    }
    if (d.bestD && d.dis.length) {
      var md = Math.round((d.bestD.i + d.bestD.j) / 2);
      var dBot = Math.min.apply(null, d.D.slice(d.bestD.i, d.bestD.j + 1)), dy = y2(dBot) + 14;
      if (dy > H2 - fb - 2) dy = Math.min(y0, y2(Math.max.apply(null, d.D.slice(d.bestD.i, d.bestD.j + 1)))) - 6;
      s2 += stText(stX(md, W, n), dy, W, d.bestD.txt, 'nd');
    }
    var nt = narrow ? 4 : 6;
    for (var k = 0; k < nt; k++) {
      var ix = Math.round(k * (n - 1) / (nt - 1)), xx = stX(ix, W, n);
      s2 += '<text class="xt" x="' + xx.toFixed(1) + '" y="' + (H2 - 5) + '" text-anchor="' + (k === 0 ? 'start' : k === nt - 1 ? 'end' : 'middle') + '">' + stDay(d.days[ix]) + '</text>';
    }
    var sv2 = document.getElementById('smmStFl');
    sv2.setAttribute('viewBox', '0 0 ' + W + ' ' + H2); sv2.setAttribute('height', H2); sv2.innerHTML = s2;
    storyRead(-1);
  }
  // Peta posisi broker (Value × Volume): kanan-kiri = net value, atas-bawah = harga rata-rata,
  // besar bubble = volume. Rata-rata = value ÷ volume → siapa untung / tersangkut terhadap harga sekarang.
  function stVs(x, c1) { return x.avg > 0 ? (x.v >= 0 ? (c1 / x.avg - 1) * 100 : (x.avg / c1 - 1) * 100) : null; }
  // Rentang tanggal untuk kartu baru: kalau tanggal terpilih belum ada transaksi broker
  // (mis. harga sudah update tapi data broker belum), pakai hari terakhir yang ada transaksinya.
  function activeRange(g) {
    var r = actRange();
    var has = function (a, b) { return g.brokers.some(function (x) { for (var t = a; t <= b; t++) if (x.bv[t] || x.sv[t]) return true; return false; }); };
    if (has(r[0], r[1])) return { r: r, moved: false };
    for (var t = r[0] - 1; t >= 0; t--) if (has(t, t)) return { r: [t, t], moved: true, from: r };
    return { r: r, moved: false, none: true };
  }
  function movedNote(g, ar) {
    return ar.moved ? '<div class="smm-cardnote">' + esc(rangeText(g, ar.from)) + ' belum ada transaksi broker. Ditampilkan hari terakhir yang ada datanya: <b>' + esc(rangeText(g, ar.r)) + '</b>.</div>' : '';
  }
  function emptyNote(g, r) {
    return '<div class="smm-cardnote">Belum ada transaksi broker pada ' + esc(rangeText(g, r)) + '. Pilih tanggal lain di kalender atau Broker Action.</div>';
  }
  // ─────────────── Kartu Broker Summary ───────────────
  // Tanggal & mode (Net/Gross) ikut Broker Action. Top 9 pembeli vs top 9 penjual,
  // tarik-tambang berpasangan per peringkat, dan gaya order (lot per transaksi) bila
  // data frekuensi (bf/sf) tersedia di file broker.
  function renderBSum() {
    var box = document.getElementById('smmBSum'); if (!box) return;
    if (!G().hasBroker) { box.innerHTML = ''; return; }
    var g = G(), ar = activeRange(g), r = ar.r, rows = aggregate(g, r[0], r[1], S.inv), net = S.actMode === 'net';
    var B = (net ? rows.filter(function (x) { return x.net > 0; }).map(function (x) { return { x: x, v: x.net }; })
                 : rows.map(function (x) { return { x: x, v: x.bv }; })).filter(function (q) { return q.v > 0; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 9);
    var Sl = (net ? rows.filter(function (x) { return x.net < 0; }).map(function (x) { return { x: x, v: -x.net }; })
                  : rows.map(function (x) { return { x: x, v: x.sv }; })).filter(function (q) { return q.v > 0; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 9);
    if (!B.length && !Sl.length) { box.innerHTML = emptyNote(g, r); return; }
    var sb = B.reduce(function (s, q) { return s + q.v; }, 0), ss = Sl.reduce(function (s, q) { return s + q.v; }, 0);
    var diff = sb - ss, sc = sb + ss > 0 ? diff / (sb + ss) : 0, pct = Math.abs(diff) / (Math.max(sb, ss) || 1) * 100;
    var lab, who = diff >= 0 ? 'pembeli' : 'penjual';
    if (Math.abs(sc) < 0.1) lab = 'Netral: ' + who + ' unggul tipis';
    else if (Math.abs(sc) < 0.35) lab = (diff > 0 ? 'Akumulasi' : 'Distribusi') + ': ' + who + ' lebih kuat';
    else lab = (diff > 0 ? 'Akumulasi besar' : 'Distribusi besar') + ': ' + who + ' jauh lebih kuat';
    var head = lab + ', selisih ' + fmtVal(Math.abs(diff), true) + ' (' + nf(pct, 0) + '%).';
    // tarik-tambang
    var n = Math.max(B.length, Sl.length), mx = Math.max(B.length ? B[0].v : 0, Sl.length ? Sl[0].v : 0) || 1;
    var dot = function (t) { return '<i class="dt" style="background:' + TYPE_META[t].color + '"></i>'; };
    var tug = '';
    for (var i = 0; i < n; i++) {
      var s = Sl[i], b = B[i];
      tug += '<div class="smm-bs-row">' +
        '<span class="nv d">' + (s ? fmtVal(s.v) : '') + '</span>' +
        '<span class="br l">' + (s ? '<i style="width:' + Math.max(2, s.v / mx * 100).toFixed(1) + '%"></i>' : '') + '</span>' +
        '<span class="cd l">' + (s ? '<b data-act="bkpop" data-v="' + esc(s.x.code) + '" data-smm-tip="' + esc(s.x.code + ' · ' + s.x.name + ' (' + TYPE_META[s.x.type].label + ')') + '">' + esc(s.x.code) + '</b>' + dot(s.x.type) : '') + '</span>' +
        '<span class="cd r">' + (b ? dot(b.x.type) + '<b data-act="bkpop" data-v="' + esc(b.x.code) + '" data-smm-tip="' + esc(b.x.code + ' · ' + b.x.name + ' (' + TYPE_META[b.x.type].label + ')') + '">' + esc(b.x.code) + '</b>' : '') + '</span>' +
        '<span class="br r">' + (b ? '<i style="width:' + Math.max(2, b.v / mx * 100).toFixed(1) + '%"></i>' : '') + '</span>' +
        '<span class="nv a">' + (b ? fmtVal(b.v) : '') + '</span></div>';
    }
    // gaya order pembeli (butuh frekuensi)
    var style;
    var withF = g.brokers.some(function (x) { return x.bf; });
    if (withF) {
      var bmap = {}; g.brokers.forEach(function (x) { bmap[x.code] = x; });
      var ord = rows.filter(function (x) { return x.bv > 0 && bmap[x.code].bf; }).map(function (x) {
        var f = 0, F = bmap[x.code].bf; for (var t = r[0]; t <= r[1]; t++) f += F[t] || 0;
        return { x: x, f: f, lpt: f > 0 ? x.bl * invFac(bmap[x.code], S.inv) / f : 0 };
      }).filter(function (q) { return q.f > 0; }).sort(function (a, b) { return b.x.bv - a.x.bv; }).slice(0, 8);
      var lm = ord.reduce(function (m, q) { return Math.max(m, q.lpt); }, 0) || 1;
      var big = ord.slice().sort(function (a, b) { return b.lpt - a.lpt; });
      style = ord.length ? '<div class="smm-st-lbl">Gaya order pembeli</div>' +
        '<div class="smm-bs-shead">' + esc(big[0].x.code) + ' main tiket besar.' + (big.length > 1 ? ' ' + esc(big[big.length - 1].x.code) + ' memecah order jadi receh.' : '') + '</div>' +
        '<p class="smm-st-note" style="margin-top:2px">Rata-rata lot per transaksi (B.lot ÷ B.freq). Makin ke kanan, makin besar tiap order.</p>' +
        '<div class="smm-bs-ord">' + ord.map(function (q) {
          var w = q.lpt / lm * 100;
          return '<div class="smm-bs-orow"><span class="cd">' + dot(q.x.type) + '<b>' + esc(q.x.code) + '</b></span><span class="tr"><i style="width:' + w.toFixed(1) + '%"></i><em style="left:' + w.toFixed(1) + '%"></em></span><span class="nv">' + nf(q.lpt, 1) + ' lot</span></div>';
        }).join('') + '</div>' : '';
    } else {
      style = '<div class="smm-st-lbl">Gaya order pembeli</div><p class="smm-st-note" style="margin-top:4px">Belum tersedia: file broker belum memuat frekuensi transaksi (B.freq), jadi lot per transaksi belum bisa dihitung. Bagian ini muncul otomatis begitu frekuensi ada di data.</p>';
    }
    syncSeg('smmBsView', S.bsView);
    var top = '<div class="smm-ob-top"><div><div class="smm-ob-kick">' + esc(S.code) + ' · Broker Summary</div><div class="smm-vx-rng">' + esc(rangeText(g, r)) + ' · ' + (net ? 'Net' : 'Gross') + (S.inv === 'F' ? ' · Asing' : S.inv === 'D' ? ' · Domestik' : '') + '</div></div>' +
        '<div class="smm-vx-px"><small>Harga</small><b>' + nf(g.ohlc[g.off + r[1]] ? g.ohlc[g.off + r[1]].close : 0) + '</b></div></div>' + movedNote(g, ar);
    var tv = rows.reduce(function (a, x) { return a + x.bv; }, 0);
    var fNet = g.hasForeign ? aggregate(g, r[0], r[1], 'F').reduce(function (a, x) { return a + x.net; }, 0) : null;
    var cNow = g.ohlc[g.off + r[1]], cPrev = g.ohlc[g.off + r[0] - 1] || g.ohlc[g.off + r[0]];
    var chg = cNow && cPrev && cPrev.close ? (cNow.close / cPrev.close - 1) * 100 : 0;
    var totals = '<div class="smm-totals">' +
      '<div>Total transaksi<b>' + fmtVal(tv, true) + '</b></div>' +
      '<div>Net asing<b class="' + signCls(fNet) + '">' + (fNet == null ? '-' : fmtVal(fNet, true)) + '</b></div>' +
      '<div>Harga<b class="' + signCls(chg) + '">' + (cNow ? nf(cNow.close) : '-') + ' (' + fmtPct(chg) + ')</b></div></div>';
    var meter = '<div class="smm-bs-meter"><i style="left:' + ((sc + 1) / 2 * 100).toFixed(1) + '%"></i></div>' +
        '<div class="smm-meter-lbl"><span>Big Dist</span><span>Netral</span><span>Big Acc</span></div>';
    if (S.bsView === 'table') {
      var fm = {}; g.brokers.forEach(function (x) { fm[x.code] = x; });
      var fq = function (code, k) {
        var b = fm[code]; if (!b || !b[k] || S.inv !== 'all') return null;
        var f = 0; for (var t = r[0]; t <= r[1]; t++) f += b[k][t] || 0; return f;
      };
      var mk = function (x, side) {
        if (net) return side === 'b' ? { x: x, val: x.net, lot: x.netL, avg: x.bAvg, f: fq(x.code, 'bf') } : { x: x, val: -x.net, lot: -x.netL, avg: x.sAvg, f: fq(x.code, 'sf') };
        return side === 'b' ? { x: x, val: x.bv, lot: x.bl, avg: x.bAvg, f: fq(x.code, 'bf') } : { x: x, val: x.sv, lot: x.sl, avg: x.sAvg, f: fq(x.code, 'sf') };
      };
      var sk = function (side) { var k = S.actSort.side === side ? S.actSort.key : 'val'; return function (a, b) { return (b[k] || 0) - (a[k] || 0); }; };
      var by = (net ? rows.filter(function (x) { return x.net > 0; }) : rows.filter(function (x) { return x.bv > 0; })).map(function (x) { return mk(x, 'b'); }).sort(sk('b'));
      var sl = (net ? rows.filter(function (x) { return x.net < 0; }) : rows.filter(function (x) { return x.sv > 0; })).map(function (x) { return mk(x, 's'); }).sort(sk('s'));
      var th = function (side, key, label, cls) {
        var on = S.actSort.side === side && S.actSort.key === key || (key === 'val' && S.actSort.side !== side && S.actSort.key === 'val' && false);
        return '<th class="s' + (cls ? ' ' + cls : '') + (on ? ' on' : '') + '" data-act="actsort" data-side="' + side + '" data-key="' + key + '">' + label + (on ? ' ▾' : '') + '</th>';
      };
      var total = Math.max(by.length, sl.length), nn = S.bsAll ? total : Math.min(10, total);
      var fNum = function (v) { return v == null ? '-' : fmtLot(v).replace(' ', ''); };
      var half = function (q, cls) {
        if (!q) return '<td class="cd"></td><td></td><td></td><td></td><td class="sep"></td>';
        return '<td class="cd' + (q.x.code === S.broker ? ' on' : '') + '" data-act="bkpop" data-v="' + esc(q.x.code) + '"><span class="bk t-' + q.x.type + '" data-smm-tip="' + esc(q.x.code + ' · ' + q.x.name + ' (' + TYPE_META[q.x.type].label + ')') + '">' + esc(q.x.code) + '</span></td>' +
          '<td class="' + cls + '">' + fmtVal(q.val).replace(' ', '') + '</td><td class="' + cls + '">' + fmtLot(q.lot).replace(' ', '') + '</td><td class="' + cls + '">' + fNum(q.f) + '</td><td class="' + cls + ' sep">' + (q.avg > 0 ? nf(q.avg) : '-') + '</td>';
      };
      var body = '';
      for (var ii = 0; ii < nn; ii++) body += '<tr>' + half(by[ii], 'b') + half(sl[ii], 's') + '</tr>';
      var noF = !g.brokers.some(function (x) { return x.bf; });
      box.innerHTML = top +
        '<div class="smm-ob-box"><div class="smm-st-lbl">Broker action</div>' + meter + '<div class="smm-bs-head">' + esc(head) + '</div>' + totals + '</div>' +
        '<div class="smm-ob-box smm-bst-box"><div class="smm-bst-wrap"><table class="smm-bst">' +
          '<thead><tr><th class="cd">BY</th>' + th('b', 'val', 'B.val') + th('b', 'lot', 'B.lot') + th('b', 'f', 'B.freq') + th('b', 'avg', 'B.avg', 'sep') + '<th class="cd">SL</th>' + th('s', 'val', 'S.val') + th('s', 'lot', 'S.lot') + th('s', 'f', 'S.freq') + th('s', 'avg', 'S.avg', 'sep') + '</tr></thead>' +
          '<tbody>' + body + '</tbody></table></div>' +
          (total > 10 ? '<button class="smm-btn smm-more" data-act="bsall">' + (S.bsAll ? 'Tampilkan 10 teratas' : 'Lihat semua (' + total + ' broker)') + '</button>' : '') +
          '<p class="smm-st-note">' + (net ? 'Net = beli dikurangi jual per broker. ' : 'Gross = total beli & jual per broker. ') + 'Geser tabel ke samping untuk melihat sisi penjual.' +
          ' Ketuk judul kolom untuk mengurutkan, ketuk kode broker untuk melihat saham apa saja yang dibeli & dijualnya.' +
          (noF ? ' Kolom freq kosong karena data frekuensi transaksi belum ada di file broker.' : S.inv !== 'all' ? ' Freq hanya tersedia untuk Semua Investor.' : '') + '</p></div>';
      return;
    }
    box.innerHTML =
      top +
      '<div class="smm-ob-box"><div class="smm-st-lbl">Broker action</div>' + meter +
        '<div class="smm-bs-head">' + esc(head) + '</div>' +
        '<div class="smm-st-camps"><div class="smm-st-camp a"><div class="l">Top ' + B.length + ' beli</div><div class="v">' + fmtVal(sb) + '</div></div>' +
        '<div class="smm-st-camp d"><div class="l">Top ' + Sl.length + ' jual</div><div class="v">' + fmtVal(ss) + '</div></div></div>' + totals + '</div>' +
      '<div class="smm-ob-box"><div class="smm-bs-th"><span>Penjual</span><span>Tarik-tambang</span><span>Pembeli</span></div>' + tug +
        '<div class="smm-bs-leg"><span><i style="background:' + TYPE_META.B.color + '"></i>BUMN</span><span><i style="background:' + TYPE_META.D.color + '"></i>Domestik</span><span><i style="background:' + TYPE_META.F.color + '"></i>Asing</span></div>' +
        '<p class="smm-st-note">Baris berpasangan menurut peringkat nilai, bukan pasangan transaksi.</p></div>' +
      '<div class="smm-ob-box">' + style + '</div>';
  }

  // ═══════════════════ Popup (bottom sheet di HP, modal di PC) ═══════════════════
  // Satu lapis popup di atas halaman. Isi diganti oleh tiap fitur (tanggal, broker, nama).
  // Elemen ada di dalam root supaya klik tetap lewat onClick (data-act).
  var _sheetStack = [];
  function sheetEl() {
    var bg = document.getElementById('smmSheetBg');
    if (!bg) {
      bg = document.createElement('div'); bg.id = 'smmSheetBg'; bg.className = 'smm-sheet-bg';
      bg.innerHTML = '<div class="smm-sheet" role="dialog" aria-modal="true"><div class="smm-sheet-grip" aria-hidden="true"></div><div class="smm-sheet-in" id="smmSheetIn"></div></div>';
      root.appendChild(bg);
      bg.addEventListener('click', function (e) { if (e.target === bg) closeSheet(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && bg.classList.contains('open')) closeSheet(); });
      window.addEventListener('resize', function () {
        var t = _sheetStack[_sheetStack.length - 1];
        if (t && bg.classList.contains('open')) placeSheet(bg, bg.querySelector('.smm-sheet'), t.anchor);
      });
    }
    return bg;
  }
  // render: fungsi yang mengembalikan HTML. Dipanggil ulang dengan sheetRender().
  // opts.anchor: elemen pemicu. Di PC/tablet (>640px) popup ditempel di dekat elemen itu,
  // bukan di tengah layar. Di HP tetap bottom sheet.
  function openSheet(kind, render, opts) {
    var bg = sheetEl(), top = _sheetStack[_sheetStack.length - 1];
    if (!(opts && opts.stack) && top) _sheetStack = [];
    _sheetStack.push({ kind: kind, render: render, cls: (opts && opts.cls) || '', anchor: (opts && opts.anchor) || null });
    sheetRender();
    bg.classList.add('open');
    document.documentElement.classList.add('smm-noscroll');
  }
  function sheetRender() {
    var top = _sheetStack[_sheetStack.length - 1]; if (!top) return;
    var bg = sheetEl(), box = bg.querySelector('.smm-sheet');
    box.className = 'smm-sheet ' + top.cls;
    var inner = document.getElementById('smmSheetIn'), sc = inner.scrollTop;
    inner.innerHTML = top.render();
    inner.scrollTop = sc;
    placeSheet(bg, box, top.anchor);
  }
  function placeSheet(bg, box, anchor) {
    var mobile = window.matchMedia && window.matchMedia('(max-width:640px)').matches;
    var r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : null;
    if (mobile || !r || !r.width) {
      bg.classList.remove('anchored'); box.style.left = box.style.top = box.style.maxHeight = '';
      return;
    }
    bg.classList.add('anchored');
    var vw = window.innerWidth, vh = window.innerHeight, gap = 6, pad = 12;
    box.style.maxHeight = '';
    var w = box.offsetWidth, h = box.scrollHeight;
    var below = vh - r.bottom - gap - pad, above = r.top - gap - pad;
    var down = below >= Math.min(h, 420) || below >= above;
    var room = Math.max(220, down ? below : above);
    var hh = Math.min(h, room);
    box.style.maxHeight = room + 'px';
    box.style.left = Math.round(Math.max(pad, Math.min(r.left, vw - w - pad))) + 'px';
    box.style.top = Math.round(down ? Math.min(r.bottom + gap, vh - pad - hh) : Math.max(pad, r.top - gap - hh)) + 'px';
  }
  function closeSheet() {
    _sheetStack.pop();
    if (_sheetStack.length) { document.getElementById('smmSheetIn').scrollTop = 0; sheetRender(); return; }
    var bg = document.getElementById('smmSheetBg'); if (bg) bg.classList.remove('open');
    document.documentElement.classList.remove('smm-noscroll');
  }
  // Popup penjelasan Scripless & Scrip (dibuka dari label di daftar pemegang >1%)
  var _hoScrip = null;
  function renderScripPop() {
    var t = _hoScrip, now = '';
    if (t && t.sh > 0) {
      var pctSc = t.sc / t.sh * 100;
      now = '<div class="smm-scp-box"><b>Di ' + esc(t.code) + ' (' + esc(monthLabel(t.month, true)) + ')</b>, pemegang &gt;1% memegang ' +
        '<span class="ex">' + nf(t.sl) + '</span> lembar scripless dan <span class="ex">' + nf(t.sc) + '</span> lembar scrip' +
        (t.sc > 0 ? ' (' + nf(pctSc, 2) + '% masih berbentuk kertas).' : '. Artinya semua sudah elektronik.') + '</div>';
    }
    return sheetHead('📘 Scripless &amp; Scrip', 'Dua bentuk kepemilikan saham') +
      '<div class="smm-scp">' +
        '<div class="smm-scp-k">' +
          '<div><div class="h"><i>💳</i>Scripless</div>Saham <b>elektronik</b>, tercatat di rekening efek di KSEI. Bisa dijual-beli di bursa kapan saja.' +
            '<small>Hampir semua saham sekarang berbentuk ini.</small></div>' +
          '<div><div class="h"><i>📄</i>Scrip</div>Saham <b>warkat</b>, berupa sertifikat kertas fisik. Tidak bisa dijual di bursa sebelum dikonversi ke elektronik lewat sekuritas.' +
            '<small>Biasanya hanya tersisa di pemegang lama.</small></div>' +
        '</div>' +
        now +
        '<div><b>Cara membaca baris pemegang</b><ul>' +
          '<li><b>Total lembar</b> = Scripless + Scrip.</li>' +
          '<li>Angka <b class="smm-up">hijau</b> / <b class="smm-dn">merah</b> di samping Scripless = lembar elektronik bertambah / berkurang dibanding bulan sebelumnya. Contoh: <span class="ex">Scripless 46.294.861 +10.000</span> berarti bertambah 10.000 lembar.</li>' +
          '<li><b>Scrip 0</b> berarti seluruh saham pemegang itu sudah elektronik.</li>' +
        '</ul></div>' +
        '<div><b>Kenapa penting?</b><ul>' +
          '<li>Porsi scrip yang besar berarti sebagian saham tidak bisa langsung diperdagangkan.</li>' +
          '<li>Scrip berkurang sementara scripless bertambah (konversi) kadang menandakan pemegang sedang bersiap menjual.</li>' +
        '</ul></div>' +
      '</div>';
  }
  function sheetHead(title, sub) {
    return '<div class="smm-sh-head"><div><div class="smm-sh-title">' + title + '</div>' + (sub ? '<div class="smm-sh-sub">' + sub + '</div>' : '') + '</div>' +
      '<button class="smm-sh-x" data-act="shclose" aria-label="Tutup">×</button></div>';
  }

  // ═══════════════════ Pilihan tanggal ═══════════════════
  var DP_PRESETS = [
    ['latest', 'Terbaru'], ['prev', 'Hari sebelumnya'], ['7d', '7 hari terakhir'], ['tm', 'Bulan ini'], ['pm', 'Bulan lalu'],
    ['1m', '1 bulan terakhir'], ['3m', '3 bulan terakhir'], ['6m', '6 bulan terakhir'], ['ytd', 'Sejak awal tahun'], ['1y', '1 tahun terakhir']
  ];
  function dpLabel(k) { if (k === 'all') return 'Semua tanggal'; if (k === 'custom') return 'Pilih sendiri'; var p = DP_PRESETS.filter(function (x) { return x[0] === k; })[0]; return p ? p[1] : ''; }
  function isoAdd(iso, d, m) {
    var p = iso.split('-'), dt = new Date(Date.UTC(+p[0], +p[1] - 1 + (m || 0), +p[2] + (d || 0)));
    return dt.toISOString().slice(0, 10);
  }
  // days: daftar tanggal ISO urut naik. L = indeks hari "terbaru". → [awal, akhir] (indeks)
  function presetRange(days, L, k) {
    if (!days.length) return [0, 0];
    L = clamp(L == null ? days.length - 1 : L, 0, days.length - 1);
    var last = days[L], first = function (iso) { for (var i = 0; i <= L; i++) if (days[i] >= iso) return i; return L; };
    switch (k) {
      case 'prev': return [Math.max(0, L - 1), Math.max(0, L - 1)];
      case '7d': return [first(isoAdd(last, -6)), L];
      case 'tm': return [first(last.slice(0, 7) + '-01'), L];
      case 'pm': {
        var pm = isoAdd(last.slice(0, 7) + '-01', 0, -1).slice(0, 7), a = -1, b = -1;
        for (var i = 0; i <= L; i++) if (days[i].slice(0, 7) === pm) { if (a < 0) a = i; b = i; }
        return a < 0 ? [L, L] : [a, b];
      }
      case '1m': return [first(isoAdd(last, 1, -1)), L];
      case '3m': return [first(isoAdd(last, 1, -3)), L];
      case '6m': return [first(isoAdd(last, 1, -6)), L];
      case 'ytd': return [first(last.slice(0, 4) + '-01-01'), L];
      case '1y': return [first(isoAdd(last, 1, -12)), L];
      case 'all': return [0, L];
      default: return [L, L];
    }
  }
  // ── Akun gratis (login tanpa langganan): pilihan tanggal Broker Activity dibatasi 7 hari terakhir
  // (switch di panel admin). Kalender flow tidak dibatasi. Pembatasan ini di tampilan.
  function smmLimit7() { return window.__ES_IS_ADMIN !== true && !!(window.__ES_SMM && window.__ES_SMM.limit7); }
  function freeMinIdx(days, L) { return presetRange(days, L, '7d')[0]; }
  function showUpgradePop() {
    if (document.getElementById('smmUpPop')) return;
    var ov = document.createElement('div'); ov.id = 'smmUpPop'; ov.className = 'smm-uppop';
    ov.innerHTML = '<div class="smm-uppop-box" role="dialog" aria-modal="true" aria-labelledby="smmUpT">' +
      '<div class="e">🔒</div><div class="t" id="smmUpT">Rentang lebih dari 7 hari butuh langganan</div>' +
      '<div class="b">Akun gratis bisa melihat Broker Activity 7 hari terakhir. Berlangganan paket Tracker atau Full Akses untuk memilih rentang tanggal yang lebih panjang. Kalender flow tetap bisa dipakai.</div>' +
      '<div class="r"><button type="button" class="alt" data-up="close">Nanti Saja</button><button type="button" data-up="plans">Lihat Paket</button></div></div>';
    document.body.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add('show'); });
    var closeIt = function () { ov.classList.remove('show'); setTimeout(function () { try { ov.remove(); } catch (_) {} }, 200); };
    ov.addEventListener('click', function (e) {
      var b = e.target.closest('[data-up]');
      if (e.target === ov || (b && b.getAttribute('data-up') === 'close')) { closeIt(); return; }
      if (b && b.getAttribute('data-up') === 'plans') location.href = '/billing';
    });
  }
  var _dp = null;
  // o: { title, days, L, start, end, preset, all:bool, limit7:bool, onApply(start, end, preset) }
  // limit7: true = pemilih tanggal Broker Activity (dibatasi 7 hari untuk akun gratis).
  function openDatePick(o) {
    if (o.limit7 && smmLimit7()) o.minIdx = freeMinIdx(o.days, o.L);
    _dp = { o: o, s: o.start, e: o.end, k: o.preset || 'custom' };
    openSheet('date', renderDatePick, { stack: true, cls: 'smm-sheet-sm', anchor: o.anchor || _lastActEl });
  }
  function renderDatePick() {
    var d = _dp, days = d.o.days, list = (d.o.all ? [['all', 'Semua tanggal']] : []).concat(DP_PRESETS);
    var step = function (which, cur) {
      var iso = days[cur] || '';
      return '<div class="smm-dp-f"><span class="l">' + (which === 's' ? 'Mulai' : 'Sampai') + '</span><div class="smm-dp-step">' +
        '<button data-act="dpstep" data-v="' + which + ':-1" aria-label="Mundur 1 hari"' + (cur <= 0 ? ' disabled' : '') + '>‹</button>' +
        '<label class="smm-dp-d"><b>' + (iso ? fmtDate(iso) : '-') + '</b><input type="date" class="smm-dp-in" data-dp="' + which + '" value="' + iso + '" min="' + days[0] + '" max="' + days[days.length - 1] + '" aria-label="Pilih tanggal"></label>' +
        '<button data-act="dpstep" data-v="' + which + ':1" aria-label="Maju 1 hari"' + (cur >= days.length - 1 ? ' disabled' : '') + '>›</button></div></div>';
    };
    return sheetHead(esc(d.o.title || 'Pilih tanggal')) +
      '<div class="smm-dp-list" role="radiogroup">' + list.map(function (p) {
        var on = d.k === p[0], lk = d.o.minIdx != null && presetRange(days, d.o.L, p[0])[0] < d.o.minIdx;
        return '<button class="smm-dp-opt' + (on ? ' on' : '') + '" role="radio" aria-checked="' + on + '" data-act="dppre" data-v="' + p[0] + '"><span>' + p[1] + (lk ? ' 🔒' : '') + '</span><i></i></button>';
      }).join('') + '</div>' +
      (d.o.minIdx != null ? '<p class="smm-dp-free">Akun gratis: 7 hari terakhir. Rentang lebih panjang untuk paket Tracker &amp; Full Akses.</p>' : '') +
      '<div class="smm-dp-row">' + step('s', d.s) + step('e', d.e) + '</div>' +
      '<button class="smm-dp-apply" data-act="dpapply">Terapkan</button>';
  }
  function dpPreset(k) {
    var d = _dp, r = presetRange(d.o.days, d.o.L, k);
    if (d.o.minIdx != null && r[0] < d.o.minIdx) { showUpgradePop(); return; }
    d.k = k; d.s = r[0]; d.e = r[1]; sheetRender();
  }
  function dpStep(v) {
    var d = _dp, p = v.split(':'), n = d.o.days.length - 1;
    if (p[0] === 's') { d.s = clamp(d.s + +p[1], 0, n); if (d.s > d.e) d.e = d.s; }
    else { d.e = clamp(d.e + +p[1], 0, n); if (d.e < d.s) d.s = d.e; }
    d.k = 'custom'; sheetRender();
  }
  function dpPick(which, iso) {
    var d = _dp, days = d.o.days, idx = 0;
    for (var i = days.length - 1; i >= 0; i--) if (days[i] <= iso) { idx = i; break; }
    if (which === 's') { d.s = idx; if (d.s > d.e) d.e = d.s; } else { d.e = idx; if (d.e < d.s) d.s = d.e; }
    d.k = 'custom'; sheetRender();
  }
  function dpApply() {
    var d = _dp;
    if (d.o.minIdx != null && d.s < d.o.minIdx) { showUpgradePop(); return; }   // sheet tetap terbuka
    closeSheet(); d.o.onApply(d.s, d.e, d.k);
  }
  function rangeLabel(days, s, e, k) {
    var t = s === e ? fmtDate(days[e]) : fmtDate(days[s]) + ' – ' + fmtDate(days[e]);
    return (k && k !== 'custom' && k !== 'latest' ? dpLabel(k) + ' · ' : '') + t;
  }

  // ── Rentang global (tombol tanggal di bawah kotak cari). Semua kartu memakainya; Broker Summary
  // (dan Lawan Transaksi) ikut di-set saat rentang global dipilih, tapi tetap bisa diubah sendiri.
  // Rentang (indeks hari) utk satu spesifikasi periode: preset ('3m', 'latest', ...) atau 'custom' (from/to ISO).
  function specRange(g, per, from, to) {
    var days = actDays(g), n = days.length;
    if (!n) return [0, 0];
    if (per === 'custom' && from) {
      var e = n - 1, st;
      if (to) { e = -1; for (var i = n - 1; i >= 0; i--) if (days[i] <= to) { e = i; break; } if (e < 0) e = 0; }
      st = e; for (var k = 0; k <= e; k++) if (days[k] >= from) { st = k; break; }
      return [st, e];
    }
    return presetRange(days, lastDataIdx(g), per);
  }
  function PR(g) { return specRange(g, S.period, S.pFrom, S.pTo); }
  // Rentang utk satu kartu: tanggal khusus kartu bila ada, selain itu ikut tanggal global.
  function CR(g, key) { var o = S.cr[key]; return o ? specRange(g, o.k, o.from, o.to) : PR(g); }
  // Harga penutup akhir rentang: kalau rentang sampai hari terakhir, pakai harga terbaru.
  function pxEnd(g, t1) { return t1 >= lastDataIdx(g) ? g.ohlc[g.nP - 1] : g.ohlc[g.off + t1]; }
  function periodText(key) {
    var o = key ? S.cr[key] : null, per = o ? o.k : S.period;
    if (per === 'custom') { var g = G(), r = o ? specRange(g, o.k, o.from, o.to) : PR(g), d = actDays(g); return d.length ? 'periode ' + rangeText(g, r) : 'periode terpilih'; }
    return (dpLabel(per) || '3 bulan terakhir').toLowerCase();
  }
  function openGlobalDate() {
    var g = G(), days = actDays(g);
    if (!g.hasBroker || !days.length) { toast('Belum ada data broker untuk ' + S.code); return; }
    var r = PR(g);
    openDatePick({ title: 'Tanggal semua kartu', days: days, L: lastDataIdx(g), start: r[0], end: r[1], preset: S.period, limit7: true,
      onApply: function (a, b, k) {
        S.cr = {};   // tanggal global = semua kartu; hapus tanggal khusus per kartu
        S.period = k; S.pFrom = k === 'custom' ? days[a] : null; S.pTo = k === 'custom' ? days[b] : null;
        // trigger ke Broker Summary & Lawan Transaksi
        if (k === 'custom') { S.actStart = a; S.actEnd = b; } else { var q = presetRange(days, lastDataIdx(g), k); S.actStart = q[0]; S.actEnd = q[1]; }
        S.actPreset = k; S.skFocus = null; S.obFocus = null;
        syncControls(); renderBrokerProfile();
        if (G().hasBroker) { renderSummary(); renderFlowAll(); renderAction(); renderSankey(); }
        renderRadar();
        toast('Tanggal semua kartu: ' + rangeLabel(days, PR(g)[0], PR(g)[1], k));
      } });
  }

  // ── Tanggal khusus per kartu (Broker Flow, Lawan Transaksi, Value × Volume, Radar).
  // Default ikut tanggal global. Memilih tanggal di kartu hanya mengubah kartu itu;
  // tombol ↺ mengembalikannya ke tanggal global. Memilih tanggal global menghapus semuanya.
  var CARD_NAME = { flow: 'Broker Flow', orbit: 'Lawan Transaksi', vxv: 'Value × Volume', radar: 'Radar Smart Money' };
  function cdateBtn(key) {
    return '<span class="smm-cdate" id="smmCDw_' + key + '">' +
      '<button class="smm-datebtn smm-cdbtn" data-act="cdate" data-v="' + key + '" aria-haspopup="dialog" title="Tanggal khusus untuk kartu ini">📅 <span id="smmCD_' + key + '"></span> ▾</button>' +
      '<button class="smm-cdx" data-act="cdatex" data-v="' + key + '" id="smmCDx_' + key + '" aria-label="Kembali ikut tanggal global" title="Kembali ikut tanggal global" hidden>↺</button>' +
    '</span>';
  }
  // Saham acuan utk daftar tanggal. Radar tetap bisa dipakai walau saham aktif belum punya data broker.
  function cardRefG(key) {
    var g = G();
    if (!g.hasBroker && key === 'radar') {
      var cs = universe().filter(function (c) { return getData(c).hasBroker; });
      if (cs.length) return getData(cs[0]);
    }
    return g;
  }
  // Rentang yang sedang berlaku utk kartu (Lawan Transaksi default-nya ikut Broker Summary).
  function cardRange(g, key) {
    return key === 'orbit' && !S.cr.orbit ? activeRange(g).r : CR(g, key);
  }
  function syncCDates() {
    Object.keys(CARD_NAME).forEach(function (key) {
      var sp = document.getElementById('smmCD_' + key); if (!sp) return;
      var w = document.getElementById('smmCDw_' + key), x = document.getElementById('smmCDx_' + key);
      var g = cardRefG(key), days = actDays(g), o = S.cr[key];
      if (w) w.classList.toggle('own', !!o);
      if (x) x.hidden = !o;
      if (!g.hasBroker || !days.length) { sp.textContent = 'Tanggal'; return; }
      var r = cardRange(g, key), per = o ? o.k : (key === 'orbit' ? S.actPreset : S.period);
      var pl = per !== 'custom' && per !== 'latest' ? dpLabel(per) : '';
      var rt = r[0] === r[1] ? fmtDate(days[r[1]]) : fmtDate(days[r[0]]) + ' – ' + fmtDate(days[r[1]]);
      sp.innerHTML = (pl ? '<b class="p">' + esc(pl) + '</b>' : '') + '<span class="r">' + (pl ? ' · ' : '') + esc(rt) + '</span>';
      sp.classList.toggle('has-p', !!pl);
    });
  }
  function renderCard(key) {
    syncCDates();
    if (key === 'flow') { renderChips(); buildFlow(); renderFlowInsight(); }
    else if (key === 'vxv') renderVxv();
    else if (key === 'orbit') { S.obFocus = null; renderOrbit(); }
    else if (key === 'radar') renderRadar();
  }
  function openCardDate(key) {
    if (!CARD_NAME[key]) return;
    var g = cardRefG(key), days = actDays(g);
    if (!g.hasBroker || !days.length) { toast('Belum ada data broker untuk ' + S.code); return; }
    var r = cardRange(g, key), o = S.cr[key];
    openDatePick({ title: 'Tanggal ' + CARD_NAME[key], days: days, L: lastDataIdx(g), start: r[0], end: r[1], limit7: true,
      preset: o ? o.k : (key === 'orbit' ? S.actPreset : S.period),
      onApply: function (a, b, k) {
        S.cr[key] = { k: k, from: k === 'custom' ? days[a] : null, to: k === 'custom' ? days[b] : null };
        renderCard(key);
        toast(CARD_NAME[key] + ': ' + rangeLabel(days, a, b, k));
      } });
  }
  function clearCardDate(key) {
    if (!S.cr[key]) return;
    delete S.cr[key];
    renderCard(key);
    toast(CARD_NAME[key] + ': ikut tanggal global');
  }

  // Broker Summary: hari terakhir yang ada transaksi broker = "Terbaru"
  function lastDataIdx(g) {
    for (var t = g.nF - 1; t >= 0; t--) if (g.brokers.some(function (x) { return x.bv[t] || x.sv[t]; })) return t;
    return g.nF - 1;
  }
  function actDays(g) { return g.days.slice(g.off, g.off + g.nF); }
  function setActRange(s, e, k) { S.actStart = s; S.actEnd = e; S.actPreset = k || 'custom'; S.skFocus = null; renderAction(); renderSankey(); }
  function actPresetDefault(g) { var r = presetRange(actDays(g), lastDataIdx(g), '7d'); S.actStart = r[0]; S.actEnd = r[1]; S.actPreset = '7d'; }
  function openActDate() {
    var g = G(); if (!g.hasBroker) return;
    openDatePick({ title: 'Tanggal Broker Summary', days: actDays(g), L: lastDataIdx(g), start: actRange()[0], end: actRange()[1], preset: S.actPreset, limit7: true,
      onApply: setActRange });
  }

  // ═══════════════════ Popup broker: beli & jual di semua saham ═══════════════════
  var _bkIdx = {};   // broker → data indeks (Promise | objek | false)
  function loadBrokerIdx(code) {
    if (_bkIdx[code] !== undefined) return Promise.resolve(_bkIdx[code]);
    // Data broker selalu dari server (tanpa Cache Storage browser), supaya semua perangkat menampilkan data yang sama.
    return (_bkIdx[code] = fetchJsonNet('/api/smartmoney/broker?b=' + encodeURIComponent(code))
      .then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (_) { j = null; }
        _bkIdx[code] = j && j.s && Array.isArray(j.days) ? j : false; return _bkIdx[code];
      })
      .catch(function () { _bkIdx[code] = false; return false; }));
  }
  function loadedCodes() { return Object.keys(_real).filter(function (c) { return _real[c] && !_real[c].then; }); }
  // Data broker dari saham yang sudah dimuat di browser (cadangan bila indeks belum dibuat)
  function brokerLocal(code) {
    var set = {}, by = {};
    loadedCodes().forEach(function (c) { var g = getData(c); if (g.hasBroker) actDays(g).forEach(function (d) { set[d] = 1; }); });
    var days = Object.keys(set).sort(), gi = {}; days.forEach(function (d, i) { gi[d] = i; });
    loadedCodes().forEach(function (c) {
      var g = getData(c), b = g.brokers.filter(function (x) { return x.code === code; })[0]; if (!b) return;
      var rows = [];
      for (var t = 0; t < g.nF; t++) if (b.bv[t] || b.sv[t]) rows.push([gi[g.days[g.off + t]], b.bv[t], b.sv[t], b.bl[t], b.sl[t]]);
      if (rows.length) by[c] = rows;
    });
    return { local: true, u: 1, days: days, s: by };
  }
  var _bp = null;
  function openBroker(code, fromIso, toIso) {
    if (!smmBrokerOn()) return;   // Broker Activity disembunyikan admin → profil broker ikut disembunyikan
    code = String(code || '').toUpperCase();
    if (!/^[A-Z0-9]{2}$/.test(code)) return;
    var g = G(), r = activeRange(g).r;
    _bp = { code: code, mode: 'gross', tab: 'flow', side: 'b', all: false, data: null, px: null, k: S.actPreset || 'custom',
      from: fromIso || (g.hasBroker ? g.days[g.off + r[0]] : null), to: toIso || (g.hasBroker ? g.days[g.off + r[1]] : null) };
    openSheet('broker', renderBrokerPop, { cls: 'smm-sheet-lg' });
    loadBrokerIdx(code).then(function (j) {
      if (!_bp || _bp.code !== code) return;
      _bp.data = j || brokerLocal(code);
      sheetRender();
    });
  }
  function bpRange(D) {
    var days = D.days, s = 0, e = days.length - 1;
    if (!days.length) return [0, -1];
    if (_bp.to) { e = -1; for (var i = days.length - 1; i >= 0; i--) if (days[i] <= _bp.to) { e = i; break; } if (e < 0) e = days.length - 1; }
    if (_bp.from) { s = e; for (var k = 0; k <= e; k++) if (days[k] >= _bp.from) { s = k; break; } }
    return [s, e];
  }
  // ── Tab "Untung & Rugi": estimasi P&L broker per saham pada rentang terpilih ──
  // P&L = (total jual − total beli) + net lot × 100 × harga penutup di akhir rentang.
  // Artinya: arus kas dari transaksi periode ini, ditambah sisa posisi (net lot) dinilai pada harga akhir.
  // Net beli → untung bila harga akhir di atas rata-rata beli. Net jual → untung bila harga akhir
  // di bawah rata-rata jual (konsisten dgn kolom "vs harga" di Value × Volume).
  function bpLoadPx() {
    if (!_bp || _bp.px || _bp.pxBusy) return;
    _bp.pxBusy = true;
    loadOhlc().then(function (all) {
      if (!_bp) return;
      _bp.px = all && all.tickers ? all.tickers : {}; _bp.pxFail = !(all && all.tickers); _bp.pxBusy = false;
      var top = _sheetStack[_sheetStack.length - 1];
      if (top && top.kind === 'broker') sheetRender();
    });
  }
  // Harga penutup terakhir pada/sebelum tanggal iso (0 bila tidak ada data harga).
  function bpPriceAt(code, iso) {
    var T = _bp && _bp.px && _bp.px[code], c = T && T.candles, ts = Date.parse(iso + 'T00:00:00Z') / 1000 + 86399;
    if (c && c.length) { for (var i = c.length - 1; i >= 0; i--) if (c[i][0] <= ts) return +c[i][4] || 0; }
    var g = _real[code] && !_real[code].then ? _real[code] : null;
    if (g && g.ohlc && g.days) { for (var j = Math.min(g.days.length, g.ohlc.length) - 1; j >= 0; j--) if (g.days[j] <= iso) return g.ohlc[j] ? (+g.ohlc[j].close || 0) : 0; }
    return 0;
  }
  function renderBrokerPop() {
    var B = _bp, meta = brokerList().filter(function (b) { return b.code === B.code; })[0] || { code: B.code, name: B.code, foreign: false };
    var type = brokerType(meta), nm = titleCase(meta.name);
    var pick = '<div class="smm-sh-bar"><div class="smm-sh-search"><input class="smm-input" id="smmBpCode" list="smmBpList" value="' + esc(B.code) + '" maxlength="40" autocomplete="off" aria-label="Kode broker" placeholder="Kode broker">' +
      '<datalist id="smmBpList">' + brokerList().map(function (b) { return '<option value="' + esc(b.code) + '">' + esc(titleCase(b.name)) + '</option>'; }).join('') + '</datalist></div>';
    var head = sheetHead(bkTag(B.code, type, nm) + ' ' + esc(nm), TYPE_META[type].label + ' · beli & jual di semua saham');
    if (!B.data) return head + pick + '</div><div class="smm-cardnote">Memuat data broker ' + esc(B.code) + '…</div>';
    var D = B.data, u = D.u || 1, rg = bpRange(D);
    var days = D.days, stocks = [];
    Object.keys(D.s).forEach(function (c) {
      var bv = 0, sv = 0, bl = 0, sl = 0;
      D.s[c].forEach(function (x) { if (x[0] >= rg[0] && x[0] <= rg[1]) { bv += x[1] * u; sv += x[2] * u; bl += x[3]; sl += x[4]; } });
      if (bv || sv) stocks.push({ c: c, bv: bv, sv: sv, bl: bl, sl: sl, net: bv - sv, netL: bl - sl });
    });
    var net = B.mode === 'net', tb = 0, ts = 0;
    stocks.forEach(function (x) { tb += x.bv; ts += x.sv; });
    var buy = (net ? stocks.filter(function (x) { return x.net > 0; }).map(function (x) { return { c: x.c, v: x.net, l: x.netL, a: x.bl ? x.bv / (x.bl * 100) : 0 }; })
                   : stocks.filter(function (x) { return x.bv > 0; }).map(function (x) { return { c: x.c, v: x.bv, l: x.bl, a: x.bl ? x.bv / (x.bl * 100) : 0 }; })).sort(function (a, b) { return b.v - a.v; });
    var sell = (net ? stocks.filter(function (x) { return x.net < 0; }).map(function (x) { return { c: x.c, v: -x.net, l: -x.netL, a: x.sl ? x.sv / (x.sl * 100) : 0 }; })
                    : stocks.filter(function (x) { return x.sv > 0; }).map(function (x) { return { c: x.c, v: x.sv, l: x.sl, a: x.sl ? x.sv / (x.sl * 100) : 0 }; })).sort(function (a, b) { return b.v - a.v; });
    var N = B.all ? 1e9 : 15;
    var list = function (arr, cls, title) {
      var mx = arr.length ? arr[0].v : 1;
      return '<div class="smm-bx-col ' + cls + '"><div class="smm-st-lbl">' + title + ' <span>' + arr.length + ' saham</span></div>' +
        (arr.length ? '<div class="smm-bx-h"><span>Saham</span><span>Value</span><span>Lot</span><span>Avg</span></div>' + arr.slice(0, N).map(function (x, i) {
          return '<button class="smm-bx-r" data-act="bpstock" data-v="' + esc(x.c) + '" title="Buka ' + esc(x.c) + '"><span class="c"><small>' + (i + 1) + '</small>' + esc(x.c) + '</span>' +
            '<span class="v">' + fmtVal(x.v) + '</span><span>' + fmtLot(x.l) + '</span><span>' + (x.a ? nf(x.a) : '-') + '</span><i style="width:' + Math.max(2, x.v / mx * 100).toFixed(1) + '%"></i></button>';
        }).join('') : '<div class="smm-desc" style="padding:8px 0">Tidak ada.</div>') + '</div>';
    };
    var isPnl = B.tab === 'pnl', win = [], lose = [], noPx = 0, sumW = 0, sumL = 0, endIso = rg[1] >= 0 ? days[rg[1]] : null;
    if (isPnl && B.px && endIso) {
      stocks.forEach(function (x) {
        var px = bpPriceAt(x.c, endIso);
        if (!px) { noPx++; return; }
        var pnl = (x.sv - x.bv) + x.netL * 100 * px, base = x.netL >= 0 ? x.bv : x.sv;
        var o = { c: x.c, pnl: pnl, pct: base ? pnl / base * 100 : 0, netL: x.netL, px: px, aB: x.bl ? x.bv / (x.bl * 100) : 0, aS: x.sl ? x.sv / (x.sl * 100) : 0 };
        if (o.pnl > 0) { win.push(o); sumW += o.pnl; } else if (o.pnl < 0) { lose.push(o); sumL += o.pnl; }
      });
      win.sort(function (p1, p2) { return p2.pnl - p1.pnl; });
      lose.sort(function (p1, p2) { return p1.pnl - p2.pnl; });
    }
    var more = isPnl ? Math.max(win.length, lose.length) > 15 : Math.max(buy.length, sell.length) > 15;
    var dateTxt = rg[1] >= 0 ? rangeLabel(days, rg[0], rg[1], B.k) : '-';
    var plist = function (arr, cls, title) {
      var mx = arr.length ? Math.abs(arr[0].pnl) : 1;
      return '<div class="smm-bx-col ' + cls + '"><div class="smm-st-lbl">' + title + ' <span>' + arr.length + ' saham</span></div>' +
        (arr.length ? '<div class="smm-bx-h pl"><span>Saham</span><span>Est. P&amp;L</span><span>Avg beli</span><span>Avg jual</span><span>Harga</span></div>' + arr.slice(0, N).map(function (x, i) {
          var tt = 'Beli avg ' + (x.aB ? nf(x.aB) : '-') + ' · Jual avg ' + (x.aS ? nf(x.aS) : '-') + ' · Harga ' + nf(x.px) + ' · Net ' + (x.netL > 0 ? '+' : '') + fmtLot(x.netL) + ' lot · Buka ' + x.c;
          return '<button class="smm-bx-r pl" data-act="bpstock" data-v="' + esc(x.c) + '" title="' + esc(tt) + '"><span class="c"><small>' + (i + 1) + '</small>' + esc(x.c) + '</span>' +
            '<span class="v">' + fmtVal(x.pnl, true) + '<em class="' + signCls(x.pct) + '">' + fmtPct(x.pct) + '</em></span>' +
            '<span>' + (x.aB ? nf(x.aB) : '-') + '</span><span>' + (x.aS ? nf(x.aS) : '-') + '</span>' +
            '<span>' + nf(x.px) + '<em>' + (x.netL > 0 ? '+' : '') + fmtLot(x.netL) + ' lot</em></span>' +
            '<i style="width:' + Math.max(2, Math.abs(x.pnl) / mx * 100).toFixed(1) + '%"></i></button>';
        }).join('') : '<div class="smm-desc" style="padding:8px 0">Tidak ada.</div>') + '</div>';
    };
    var tabSeg = '<div class="smm-seg smm-bp-tabs" id="smmBpTab" role="tablist" aria-label="Tampilan profil broker"><button data-act="bptab" data-v="flow" class="' + (isPnl ? '' : 'on') + '">Beli &amp; Jual</button><button data-act="bptab" data-v="pnl" class="' + (isPnl ? 'on' : '') + '">Untung &amp; Rugi</button></div>';
    var body;
    if (!isPnl) {
      body = '<div class="smm-bx-kpi"><div><span>Total beli</span><b class="smm-up">' + fmtVal(tb, true) + '</b></div><div><span>Total jual</span><b class="smm-dn">' + fmtVal(ts, true) + '</b></div>' +
        '<div><span>Net</span><b class="' + signCls(tb - ts) + '">' + fmtVal(tb - ts, true) + '</b></div><div><span>Saham</span><b>' + stocks.length + '</b></div></div>' +
      '<div class="smm-seg smm-bx-tabs"><button data-act="bpside" data-v="b" class="' + (B.side === 'b' ? 'on' : '') + '">Beli (' + buy.length + ')</button><button data-act="bpside" data-v="s" class="' + (B.side === 's' ? 'on' : '') + '">Jual (' + sell.length + ')</button></div>' +
      '<div class="smm-bx-cols side-' + B.side + '">' + list(buy, 'b', net ? 'Net beli terbesar' : 'Beli terbesar') + list(sell, 's', net ? 'Net jual terbesar' : 'Jual terbesar') + '</div>';
    } else if (!B.px) {
      body = '<div class="smm-cardnote">Memuat harga saham…</div>';
    } else {
      body = (B.pxFail ? '<div class="smm-cardnote">Data harga belum bisa dimuat, jadi untung/rugi belum bisa dihitung.</div>' : '') +
      '<div class="smm-bx-kpi"><div><span>Estimasi untung / rugi</span><b class="' + signCls(sumW + sumL) + '">' + fmtVal(sumW + sumL, true) + '</b></div>' +
        '<div><span>Saham untung</span><b class="smm-up">' + win.length + ' <small>' + fmtVal(sumW, true) + '</small></b></div>' +
        '<div><span>Saham rugi</span><b class="smm-dn">' + lose.length + ' <small>' + fmtVal(sumL, true) + '</small></b></div>' +
        '<div><span>Tanpa data harga</span><b>' + noPx + '</b></div></div>' +
      '<div class="smm-seg smm-bx-tabs"><button data-act="bpside" data-v="b" class="' + (B.side === 'b' ? 'on' : '') + '">Untung (' + win.length + ')</button><button data-act="bpside" data-v="s" class="' + (B.side === 's' ? 'on' : '') + '">Rugi (' + lose.length + ')</button></div>' +
      '<div class="smm-bx-cols side-' + B.side + '">' + plist(win, 'b', 'Paling untung') + plist(lose, 's', 'Paling rugi') + '</div>';
    }
    return head + pick +
        '<button class="smm-datebtn" data-act="bpdate">📅 <span>' + esc(dateTxt) + '</span> ▾</button>' +
        (isPnl ? '' : '<div class="smm-seg" id="smmBpMode"><button data-act="bpmode" data-v="gross" class="' + (net ? '' : 'on') + '">Gross</button><button data-act="bpmode" data-v="net" class="' + (net ? 'on' : '') + '">Net</button></div>') + '</div>' +
      tabSeg +
      (D.local ? '<div class="smm-cardnote">Data broker di semua saham sedang diperbarui. Sementara ini dihitung dari <b>' + loadedCodes().length + ' saham yang sudah dibuka</b>. Coba lagi beberapa saat lagi.</div>' : '') +
      body +
      (more ? '<button class="smm-btn smm-more" data-act="bpall">' + (B.all ? 'Tampilkan 15 teratas' : 'Lihat semua') + '</button>' : '') +
      '<div class="smm-sh-foot">' + (G().hasBroker && G().brokers.some(function (b) { return b.code === B.code; }) ? '<button class="smm-btn" data-act="bpchip">+ Tambah ' + esc(B.code) + ' ke Broker Flow ' + esc(S.code) + '</button>' : '') +
        '<span class="smm-desc">' + (isPnl
          ? 'Estimasi = (jual − beli) + net lot × 100 × harga penutup ' + esc(endIso ? fmtDate(endIso) : '-') + '. Persen = estimasi ÷ nilai beli (net beli) atau nilai jual (net jual). Avg = value ÷ (lot × 100). Hanya dari transaksi pada tanggal terpilih; belum menghitung saham yang sudah dipegang sebelumnya dan biaya transaksi. Ketuk saham untuk membukanya.'
          : 'Ketuk saham untuk membukanya. Avg = value ÷ (lot × 100).') + '</span></div>';
  }
  function bpDate() {
    var D = _bp && _bp.data; if (!D || !D.days.length) return;
    var rg = bpRange(D);
    openDatePick({ title: 'Tanggal · broker ' + _bp.code, days: D.days, L: D.days.length - 1, start: rg[0], end: rg[1], preset: _bp.k, limit7: true,
      onApply: function (s, e, k) { _bp.from = D.days[s]; _bp.to = D.days[e]; _bp.k = k; sheetRender(); } });
  }

  // ═══════════════════ Popup nama: insider & kepemilikan di semua saham ═══════════════════
  var _people = null;   // Promise | objek | false
  function loadPeople() {
    if (_people !== null) return Promise.resolve(_people);
    return (_people = cachedJson('/api/smartmoney/people')
      .then(function (j) { _people = j && j.p ? j.p : false; return _people; })
      .catch(function () { _people = false; return false; }));
  }
  // Gabungan indeks (semua saham) + saham yang sudah dimuat (riwayat lengkap)
  function personData(name) {
    var N = normName(name), tx = [], hold = [], seen = {};
    // x = detail opsional { pv, cu, pp, cp, br, ty, sr, tj } untuk baris yang dibuka di tab Transaksi.
    var addTx = function (c, d, role, act, sh, pr, val, x) {
      var k = c + '|' + d + '|' + act + '|' + Math.round(sh) + '|' + Math.round(pr);
      if (seen[k]) return; seen[k] = 1;
      var o = { k: k, c: c, d: d, role: role, act: act, sh: sh, pr: pr, val: val || sh * pr };
      if (x) for (var f in x) o[f] = x[f];
      tx.push(o);
    };
    loadedCodes().forEach(function (c) {
      getData(c).trades.forEach(function (t) {
        if (normName(t.name) !== N) return;
        addTx(c, t.date, t.role, t.action === 'BUY' ? 'B' : 'S', t.shares, t.price, t.value,
          { pv: t.prev, cu: t.cur, pp: t.prevPct, cp: t.curPct, br: t.broker === '-' ? '' : t.broker, ty: t.type, sr: t.src, tj: t.tujuan === '-' ? '' : t.tujuan });
      });
      var H = getHolder(c); if (!H) return;
      var lm = H.months[H.months.length - 1];
      (H.mv[lm] || []).forEach(function (x) { if (normName(x.name) === N) hold.push({ c: c, role: 'Pemegang ' + (x.type || ''), pct: x.pct }); });
      H.board.forEach(function (b) { if (normName(b.name) === N) hold.push({ c: c, role: b.role || (b.board === 'komisaris' ? 'Komisaris' : 'Direksi'), pct: b.pct }); });
      H.ubo.forEach(function (u) { if (normName(u.name) === N) hold.push({ c: c, role: 'UBO via ' + u.via, pct: u.pct }); });
    });
    var P = _people && _people[N], disp = name;
    if (P) {
      disp = P.n || name;
      (P.t || []).forEach(function (t) {
        addTx(t[0], t[1], t[2], t[3], t[4], t[5], t[6], t.length > 7 ? { pv: t[7], cu: t[8], pp: t[9], cp: t[10], br: t[11], ty: t[12], sr: t[13], tj: t[14] } : null);
      });
      (P.h || []).forEach(function (h) { hold.push({ c: h[0], role: 'Pemegang ' + (h[3] || ''), pct: h[2] }); });
      (P.b || []).forEach(function (b) { hold.push({ c: b[0], role: b[1] || 'Direksi/Komisaris', pct: null }); });
      (P.o || []).forEach(function (o) { hold.push({ c: o[0], role: 'UBO via ' + o[1], pct: o[2] }); });
    }
    var hs = {}; hold = hold.filter(function (h) { var k = h.c + '|' + h.role; if (hs[k]) return false; hs[k] = 1; return true; });
    tx.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
    return { name: disp, tx: tx, hold: hold };
  }
  function allPersonNames() {
    var set = {};
    knownNames().forEach(function (n) { set[n] = n; });
    if (_people) Object.keys(_people).forEach(function (k) { set[k] = _people[k].n || k; });
    return set;
  }
  // ─────────────── Investor Network + pilihan bulan (popup nama) ───────────────
  // Sumber: R2 network/index.json (daftar bulan) dan network/YYYY-MM.json (pemegang >1% semua saham
  // pada bulan itu, plus % bulan sebelumnya). Untuk semua user yang punya akses Smart Money.
  // Graf: nama di tengah → saham yang dipegang (>1%) → pemegang >1% lain di saham-saham itu.
  var NET = { idx: null, files: {}, lay: {} };
  var MON_LONG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var NET_D = '#a78bfa', NET_A = '#f87171';
  function netRerender() {
    var t = _sheetStack[_sheetStack.length - 1];
    if (_pp && t && t.kind === 'person') sheetRender();
  }
  function netIndex() {
    if (NET.idx === null) {
      NET.idx = 'loading';
      cachedJson('/api/smartmoney/network').then(function (j) {
        NET.idx = j && Array.isArray(j.months) && j.months.length ? j.months.slice().sort() : false;
        netRerender();
      });
    }
    return NET.idx;
  }
  function netFile(m) {
    var f = NET.files[m];
    if (f === undefined) {
      NET.files[m] = 'loading';
      cachedJson('/api/smartmoney/network?m=' + encodeURIComponent(m)).then(function (j) {
        if (j && j.s && Array.isArray(j.names)) {
          j.ix = {}; j.names.forEach(function (n, i) { j.ix[normName(n)] = i; });
          NET.files[m] = j;
        } else NET.files[m] = false;
        netRerender();
      });
      return 'loading';
    }
    return f;
  }
  function netMonthLbl(m, long) { var p = m.split('-'); return (long ? MON_LONG[+p[1] - 1] : MON[+p[1] - 1]) + ' ' + p[0]; }
  function netCut(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  // Pemegang 1 nama pada bulan m: [{ c, pct, prev }] (pct null = keluar dari daftar >1%)
  function netHoldings(F, N) {
    var i = F.ix[N], out = [];
    if (i === undefined) return out;
    Object.keys(F.s).forEach(function (c) {
      F.s[c].forEach(function (r) { if (r[0] === i) out.push({ c: c, pct: r[1], prev: r[2] }); });
    });
    return out.sort(function (a, b) { return (b.pct == null ? -1 : b.pct) - (a.pct == null ? -1 : a.pct); });
  }

  // Simpul & garis graf (maks 10 saham; SEMUA pemegang lain yang masih memegang >1% di bulan itu).
  // Ukuran: simpul tengah (nama yang dibuka) paling besar. Semua saham yang dipegangnya sama kecil
  // (logo kecil + % kepemilikan). Pemegang lain = gelembung yang besarnya mengikuti % terbesarnya.
  var NET_RC = 14, NET_RS = 9;
  function netBubble(pct) { return clamp(3.5 + 7 * Math.sqrt((pct || 0) / 20), 4, 11); }
  var NET_FEW = 4;   // mode Ringkas: pemegang lain terbesar per saham (seperti Stockbit)
  function netGraph(F, N, hold, all) {
    var me = F.ix[N], nodes = [{ k: 'p' + me, t: 'c', i: me, label: F.names[me], r: NET_RC }], edges = [], at = {};
    at['p' + me] = 0;
    var stocks = hold.filter(function (h) { return h.pct != null; }).slice(0, 15);
    stocks.forEach(function (h) {
      var si = nodes.length; nodes.push({ k: 's' + h.c, t: 's', c: h.c, label: h.c, pct: h.pct, r: NET_RS });
      edges.push([0, si, 96]);
      var others = (F.s[h.c] || []).filter(function (r) { return r[1] != null && r[0] !== me; })
        .sort(function (a, b) { return b[1] - a[1]; });
      (all ? others : others.slice(0, NET_FEW)).forEach(function (r) {
        var k = 'p' + r[0], ni = at[k];
        if (ni === undefined) { ni = at[k] = nodes.length; nodes.push({ k: k, t: 'p', i: r[0], label: F.names[r[0]], pct: 0 }); }
        if (r[1] > nodes[ni].pct) nodes[ni].pct = r[1];
        edges.push([si, ni, 74]);
      });
    });
    nodes.forEach(function (nd) { if (nd.t === 'p') nd.r = netBubble(nd.pct); });
    return { nodes: nodes, edges: edges };
  }
  // Label nama panjang dipecah jadi maks 2 baris (dipakai untuk simpul tengah).
  function netWrap(t, n) {
    var w = String(t || '').toUpperCase().split(/\s+/), out = [''];
    w.forEach(function (x) {
      var cur = out[out.length - 1];
      if (!cur) out[out.length - 1] = x;
      else if ((cur + ' ' + x).length <= n) out[out.length - 1] = cur + ' ' + x;
      else out.push(x);
    });
    if (out.length > 2) out = [out[0], netCut(out.slice(1).join(' '), n)];
    return out;
  }
  // Kotak yang dipakai simpul + labelnya (unit viewBox), untuk mencegah label saling menimpa.
  function netBox(nd) {
    var fs = nd.t === 'c' ? 8.5 : 7, txt = nd.t === 'c' ? netWrap(nd.label, 18) : [nd.t === 's' ? nd.c : netCut(nd.label.toUpperCase(), 24)];
    var chars = txt.reduce(function (m, x) { return Math.max(m, x.length); }, 0);
    var lh = nd.t === 'c' ? txt.length * 10 + 6 : 18;
    return { w: Math.max(2 * nd.r, chars * fs * 0.68) + 12, h: 2 * nd.r + lh + 4, oy: lh / 2 };
  }
  // Tata letak AKAR (radial, rapi): nama di tengah → saham melingkar di cincin 1 (posisi DIKUNCI) → pemegang
  // tiap saham menyebar ke luar di sektor sahamnya sendiri. Perapian akhir hanya menggeser PEMEGANG ke arah luar
  // sepanjang akarnya, jadi bentuk akar tidak pernah rusak. Pemegang bersama di antara saham-sahamnya. Deterministik.
  function netLayout(G, W, H) {
    var BX = G.nodes.map(netBox), n = G.nodes.length, cx = W / 2, cy = H / 2, P = new Array(n), A = new Array(n), R = new Array(n);
    var stocks = [], par = {};
    G.nodes.forEach(function (nd, i) { if (nd.t === 's') stocks.push(i); });
    G.edges.forEach(function (e) { if (G.nodes[e[0]].t === 's') (par[e[1]] = par[e[1]] || []).push(e[0]); });
    var S = stocks.length || 1, w = 2 * Math.PI / S;
    var sw = stocks.reduce(function (m, si) { return Math.max(m, BX[si].w); }, 60);
    var R1 = Math.max(120, S * (sw + 24) / (2 * Math.PI));
    var put = function (i, a, r) { A[i] = a; R[i] = r; P[i] = [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
    P[0] = [cx, cy]; A[0] = 0; R[0] = 0;
    var ang = {};
    stocks.forEach(function (si, q) { var a = w * q - Math.PI / 2; ang[si] = a; put(si, a, R1); });
    var groups = {}, shared = [];
    G.nodes.forEach(function (nd, i) {
      if (nd.t !== 'p') return;
      var ps = par[i] || [];
      if (ps.length > 1) shared.push(i); else (groups[ps[0]] = groups[ps[0]] || []).push(i);
    });
    // Jarak yang dibutuhkan label di arah tertentu (kotak label horizontal yang diproyeksikan).
    var need = function (b, a, tang) { var c = Math.abs(Math.cos(a)), s2 = Math.abs(Math.sin(a)); return tang ? b.w * s2 + b.h * c : b.w * c + b.h * s2; };
    stocks.forEach(function (si) {
      var list = (groups[si] || []).sort(function (a, b) { return (G.nodes[b].pct || 0) - (G.nodes[a].pct || 0); });
      if (!list.length) return;
      var a0 = ang[si], span = w * 0.8, bw = { w: 0, h: 0 };
      list.forEach(function (ni) { bw.w = Math.max(bw.w, BX[ni].w); bw.h = Math.max(bw.h, BX[ni].h); });
      var step = need(bw, a0, false) * 0.75 + 8, k = 0, r = R1 + need(BX[si], a0, false) / 2 + step;
      while (k < list.length) {
        var cap = Math.max(1, Math.floor(span * r / (need(bw, a0, true) + 8)));
        var take = list.slice(k, k + cap);
        take.forEach(function (ni, t) { put(ni, take.length === 1 ? a0 : a0 - span / 2 + span * (t + 0.5) / take.length, r); });
        k += take.length; r += step;
      }
    });
    shared.forEach(function (ni) {
      var sx = 0, sy = 0; (par[ni] || []).forEach(function (si) { sx += Math.cos(ang[si]); sy += Math.sin(ang[si]); });
      put(ni, Math.atan2(sy, sx), R1 + 80);
    });
    for (var z = 0; z < n; z++) if (!P[z]) put(z, 0, R1);
    // Perapian: bila dua label bertabrakan, pemegang yang lebih jauh dari tengah digeser ke luar sepanjang akarnya.
    for (var pass = 0; pass < 900; pass++) {
      var hit = false;
      for (var i1 = 0; i1 < n; i1++) for (var j1 = i1 + 1; j1 < n; j1++) {
        var B1 = BX[i1], B2 = BX[j1], qx = P[i1][0] - P[j1][0], qy = (P[i1][1] + B1.oy) - (P[j1][1] + B2.oy);
        var px = (B1.w + B2.w) / 2 + 4 - Math.abs(qx), py = (B1.h + B2.h) / 2 + 4 - Math.abs(qy);
        if (px <= 0 || py <= 0) continue;
        var mi = G.nodes[i1].t === 'p', mj = G.nodes[j1].t === 'p';
        if (!mi && !mj) continue;   // tengah & saham tidak pernah digeser
        var mv = !mi ? j1 : !mj ? i1 : (R[i1] >= R[j1] ? i1 : j1);
        hit = true;
        put(mv, A[mv], R[mv] + Math.min(px, py) + 2);
      }
      if (!hit) break;
    }
    return P;
  }
  // Cincin bintik di simpul tengah berputar mengikuti zoom (zoom in = searah jarum jam, zoom out = sebaliknya).
  function netSpin(s) { return (-Math.log(s || 1) * 70).toFixed(1); }
  function netSvg(F, G, P, W, H, sel, z) {
    z = z || netFitZ();
    var col = function (nd) { return F.ty[nd.i] === 'A' ? NET_A : NET_D; };
    var hl = {}; if (sel != null) { hl[sel] = 1; G.edges.forEach(function (e) { if (e[0] === sel) hl[e[1]] = 1; if (e[1] === sel) hl[e[0]] = 1; }); }
    var dim = function (i) { return sel != null && i !== 0 && !hl[i] ? ' opacity=".28"' : ''; };
    var lines = G.edges.map(function (e) {
      var on = sel != null && (e[0] === sel || e[1] === sel);
      var x1 = P[e[0]][0], y1 = P[e[0]][1], x2 = P[e[1]][0], y2 = P[e[1]][1];
      var stroke = '" stroke="' + (on ? 'var(--accent)' : 'var(--text3)') + '" stroke-opacity="' + (on ? '.9' : e[0] === 0 ? '.55' : '.28') + '" stroke-width="' + (on ? '1.4' : e[0] === 0 ? '1.2' : '.7') + '" fill="none"';
      if (e[0] === 0) return '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + stroke + '/>';
      // Akar: kurva halus yang keluar searah saham → pemegang (titik kendali di perpanjangan garis tengah→saham).
      var c0 = P[0], dx = x1 - c0[0], dy = y1 - c0[1], L = Math.sqrt(dx * dx + dy * dy) || 1, ex = Math.hypot(x2 - x1, y2 - y1) * 0.45;
      var qx = x1 + dx / L * ex, qy = y1 + dy / L * ex;
      return '<path d="M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' Q' + qx.toFixed(1) + ' ' + qy.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1) + stroke + '/>';
    }).join('');
    var dots = G.nodes.map(function (nd, i) {
      var x = P[i][0].toFixed(1), y = P[i][1].toFixed(1), g = '<g class="nd" data-act="ppnode" data-v="' + i + '" role="button" aria-label="' + esc(nd.label) + '"' + dim(i) + '>';
      var R = nd.r || 6, yy = +y;
      if (nd.t === 's') {
        var li = R - 1;
        return g + '<circle cx="' + x + '" cy="' + y + '" r="' + (R + 8) + '" fill="transparent"/>' +
          '<clipPath id="smmNc' + i + '"><circle cx="' + x + '" cy="' + y + '" r="' + li + '"/></clipPath>' +
          '<circle cx="' + x + '" cy="' + y + '" r="' + R + '" fill="var(--card)" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + x + '" y="' + (yy + 2) + '" text-anchor="middle" font-size="5.5" font-weight="800" fill="var(--text2)">' + esc(nd.c.slice(0, 4)) + '</text>' +
          '<image href="/logos/' + encodeURIComponent(nd.c) + '.png" x="' + (x - li) + '" y="' + (yy - li) + '" width="' + 2 * li + '" height="' + 2 * li + '" clip-path="url(#smmNc' + i + ')" preserveAspectRatio="xMidYMid slice"/>' +
          '<text x="' + x + '" y="' + (yy + R + 9) + '" text-anchor="middle" font-size="7.5" font-weight="800" fill="var(--text)">' + esc(nd.c) + '</text>' +
          '<text x="' + x + '" y="' + (yy + R + 17) + '" text-anchor="middle" font-size="6.5" fill="var(--text3)">' + nf(nd.pct, 2) + '%</text></g>';
      }
      var c = col(nd), isC = nd.t === 'c';
      return g + '<circle cx="' + x + '" cy="' + y + '" r="' + (R + 8) + '" fill="transparent"/>' +
        (isC ? '<circle class="cring" cx="' + x + '" cy="' + y + '" r="' + (R + 5) + '" fill="none" stroke="' + c + '" stroke-opacity=".4" stroke-width="3" stroke-dasharray="3 3" stroke-dashoffset="' + netSpin(z.s) + '"/>' : '') +
        '<circle cx="' + x + '" cy="' + y + '" r="' + R + '" fill="' + c + '"' + (isC ? '' : ' fill-opacity=".9"') + '/>' +
        (isC
          ? netWrap(nd.label, 18).map(function (ln, j) { return '<text x="' + x + '" y="' + (yy + R + 15 + j * 10) + '" text-anchor="middle" font-size="8.5" font-weight="800" fill="var(--text)">' + esc(ln) + '</text>'; }).join('')
          : '<text x="' + x + '" y="' + (yy + R + 9) + '" text-anchor="middle" font-size="7" font-weight="600" fill="var(--text2)">' + esc(netCut(nd.label.toUpperCase(), 24)) + '</text>') +
        (!isC && nd.pct ? '<text x="' + x + '" y="' + (yy + R + 17) + '" text-anchor="middle" font-size="6.5" fill="var(--text3)">' + nf(nd.pct, 2) + '%</text>' : '') + '</g>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Investor network"><g class="zg" transform="translate(' + z.x.toFixed(1) + ' ' + z.y.toFixed(1) + ') scale(' + z.s.toFixed(3) + ')">' + lines + dots + '</g></svg>';
  }
  function netTip(F, G, P, W, H, sel) {
    var nd = G.nodes[sel]; if (!nd) return '';
    var rows = [], goBtn = '';
    if (nd.t === 's') {
      (F.s[nd.c] || []).filter(function (r) { return r[1] != null; }).forEach(function (r) {
        rows.push('<div class="r"><span><i style="background:' + (F.ty[r[0]] === 'A' ? NET_A : NET_D) + '"></i>' + esc(netCut(F.names[r[0]], 26)) + '</span><b>' + nf(r[1], 2) + '%</b></div>');
      });
      goBtn = '<button class="smm-btn go" data-act="ppstock" data-v="' + esc(nd.c) + '">Buka ' + esc(nd.c) + '</button>';
    } else {
      G.edges.forEach(function (e) {
        var o = e[0] === sel ? e[1] : e[1] === sel ? e[0] : -1; if (o < 0 || G.nodes[o].t !== 's') return;
        var c = G.nodes[o].c, r = (F.s[c] || []).filter(function (x) { return x[0] === nd.i; })[0];
        rows.push('<div class="r"><span>' + esc(c) + '</span><b>' + (r && r[1] != null ? nf(r[1], 2) + '%' : '-') + '</b></div>');
      });
      if (nd.t === 'p') goBtn = '<button class="smm-btn go" data-act="ppname" data-v="' + esc(nd.label) + '">Lihat profil</button>';
    }
    // Kartu di tepi bawah graf; bila simpul terpilih ada di bagian bawah, kartu pindah ke tepi atas.
    var low = P[sel][1] / H > 0.58;
    return '<div class="smm-net-tip" style="' + (low ? 'top' : 'bottom') + ':8px">' +
      '<h5><span>' + esc(nd.t === 's' ? nd.c : nd.label) + '</span><button data-act="ppnodex" aria-label="Tutup">×</button></h5>' +
      (nd.t !== 's' ? '<div class="tp">' + esc(F.cat[nd.i] || '') + (F.cat[nd.i] ? ' · ' : '') + (F.ty[nd.i] === 'A' ? 'Asing' : 'Domestik') + '</div>' : '') +
      rows.join('') + goBtn + '</div>';
  }
  function ppNetHtml(name) {
    var head = function (m, info) {
      return '<div class="smm-net-hd"><div class="smm-st-lbl" style="margin:0">Investor Network</div><span class="smm-net-mo">' + netMonthLbl(m) + '</span></div>' +
        (info ? '<div class="smm-desc" style="font-size:11.5px;margin:-2px 0 6px">' + info + '</div>' : '');
    };
    var note = function (t) { return '<div class="smm-desc" style="padding:12px 0">' + t + '</div>'; };
    var months = netIndex();
    if (months === 'loading') return '<div class="smm-st-lbl" style="margin-top:16px">Investor Network</div>' + note('Memuat data kepemilikan per bulan…');
    if (!months) return '<div class="smm-st-lbl" style="margin-top:16px">Investor Network</div>' + note('Data network belum tersedia.');
    // Bulan dari kontrol atas. Bila data KSEI bulan itu belum ada → bulan data terdekat sebelumnya.
    var want = _pp.nm, m = months[months.length - 1], info = '';
    if (want) {
      if (months.indexOf(want) >= 0) m = want;
      else {
        var before = months.filter(function (x) { return x <= want; });
        m = before.length ? before[before.length - 1] : months[0];
        info = 'Data kepemilikan KSEI ' + netMonthLbl(want, true) + ' belum ada, ditampilkan ' + netMonthLbl(m, true) + '.';
      }
    }
    var F = netFile(m);
    if (F === 'loading') return head(m, info) + note('Memuat kepemilikan ' + netMonthLbl(m, true) + '…');
    if (!F) return head(m, info) + note('Data ' + netMonthLbl(m, true) + ' gagal dimuat.');
    var N = normName(name), hold = netHoldings(F, N);
    if (!hold.length) return head(m, info) + note('Nama ini tidak tercatat sebagai pemegang >1% (KSEI) di ' + netMonthLbl(m, true) + '. Pilih bulan lain di atas.');
    var now = hold.filter(function (h) { return h.pct != null; });
    var rows = hold.map(function (h) {
      var d = (h.pct || 0) - (h.prev || 0), up = d > 0.0005, dn = d < -0.0005;
      return '<button class="smm-nh" data-act="ppstock" data-v="' + esc(h.c) + '"><span class="c">' + esc(h.c) + '</span>' +
        '<span class="p">' + nf(h.prev || 0, 2) + '% → <b class="' + (up ? 'smm-up' : dn ? 'smm-dn' : '') + '">' + (h.pct == null ? 'keluar' : nf(h.pct, 2) + '%') + '</b>' +
          (F.as && F.as[h.c] ? ' <small class="smm-net-as" title="Data KSEI saham ini terakhir ' + netMonthLbl(F.as[h.c], true) + '">· data ' + netMonthLbl(F.as[h.c]) + '</small>' : '') + '</span>' +
        '<span class="d ' + (up ? 'smm-up' : dn ? 'smm-dn' : '') + '">' + (up ? '↗ ' : dn ? '↘ ' : '') + nf(Math.abs(d), 2) + '%</span></button>';
    }).join('');
    var html = head(m, info) +
      '<div class="smm-desc" style="margin:2px 0 4px"><b>Kepemilikan &gt;1%</b> · ' + now.length + ' saham · ΔMoM dibanding data KSEI sebelumnya di tiap saham' +
        (F.as && hold.some(function (h) { return F.as[h.c]; }) ? '. Saham yang data ' + netMonthLbl(m) + ' belum terbit memakai data terakhirnya' : '') + '</div>' +
      '<div class="smm-pp-list">' + rows + '</div>';
    if (!now.length) return html + note('Tidak ada kepemilikan >1% di bulan ini, jadi network tidak ditampilkan.');
    // Ruang luas: tata letak dihitung di "dunia" yang makin lebar untuk graf ramai (titik lebih renggang),
    // lalu ditampilkan lewat jendela tetap (NET_W × NET_H) yang bisa digeser & di-zoom bebas.
    var nall = !!_pp.nall, G = netGraph(F, N, hold, nall), W = NET_W, H = NET_H, k = clamp(Math.sqrt(G.nodes.length / 16), 1, 3.2);
    var full = netGraph(F, N, hold, true).nodes.length, more = full - G.nodes.length;
    var key = N + '|' + m + '|' + (nall ? 'a' : 'r') + '|' + k.toFixed(2), P = NET.lay[key];
    if (!P || P.length !== G.nodes.length) P = NET.lay[key] = netLayout(G, W * k, H * k);
    NET_BB = netBounds(G, P);
    NET_FIT = netFit(NET_BB);
    if (_pp.nzKey !== key) { _pp.nzKey = key; _pp.nz = null; }
    var sel = _pp.nsel != null && _pp.nsel < G.nodes.length ? _pp.nsel : null;
    var z = _pp.nz = netZClamp(_pp.nz || netFitZ());
    setTimeout(netZoomBind, 0);
    return html + '<div class="smm-net" id="smmNet">' + netSvg(F, G, P, W, H, sel, z) +
      (nall || more > 0 ? '<button class="smm-net-all" data-act="ppnall" aria-pressed="' + nall + '">' + (nall ? 'Ringkas' : 'Semua (+' + more + ')') + '</button>' : '') +
      '<div class="smm-net-zb"><button data-act="ppnz" data-v="in" aria-label="Perbesar">+</button><button data-act="ppnz" data-v="out" aria-label="Perkecil">−</button><button data-act="ppnz" data-v="0" aria-label="Ukuran awal">↺</button></div>' +
      (sel != null ? netTip(F, G, P, W, H, sel) : '') + '</div>' +
      '<div class="smm-net-lg"><span><i style="background:' + NET_D + '"></i>Domestik</span><span><i style="background:' + NET_A + '"></i>Asing</span></div>' +
      '<div class="smm-desc" style="font-size:11px;margin-bottom:6px">Pemegang &gt;1% (KSEI) per ' + netMonthLbl(m, true) + '. Ringkas = ' + NET_FEW + ' pemegang terbesar di tiap saham; ketuk Semua untuk menampilkan seluruhnya. Ketuk titik untuk detail. Geser satu jari untuk menjelajah, cubit dua jari (atau tombol +/−) untuk zoom, ↺ untuk melihat seluruh graf. Domestik/Asing dari data KSEI bila tersedia; bila tidak, ditebak dari bentuk badan usaha.</div>';
  }
  // Zoom/geser graf HANYA di dalam kotak network (halaman tidak ikut membesar).
  // HP: cubit dua jari = zoom, satu jari = geser saat diperbesar. PC: Ctrl/⌘ + scroll = zoom, seret = geser.
  var NET_W = 360, NET_H = 460, NET_BB = { x1: 0, y1: 0, x2: 360, y2: 460 }, NET_FIT = { s: 1, x: 0, y: 0 };
  // Batas graf (simpul + label) di koordinat dunia.
  function netBounds(G, P) {
    var bb = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    G.nodes.forEach(function (nd, i) {
      var b = netBox(nd), x = P[i][0], y = P[i][1] + b.oy;
      bb.x1 = Math.min(bb.x1, x - b.w / 2); bb.x2 = Math.max(bb.x2, x + b.w / 2);
      bb.y1 = Math.min(bb.y1, y - b.h / 2); bb.y2 = Math.max(bb.y2, y + b.h / 2);
    });
    return isFinite(bb.x1) ? bb : { x1: 0, y1: 0, x2: NET_W, y2: NET_H };
  }
  // Tampilan awal = seluruh graf terlihat (zoom bisa < 1). Batas zoom relatif terhadap tampilan itu.
  function netFit(bb) {
    var pad = 18, bw = bb.x2 - bb.x1 + 2 * pad, bh = bb.y2 - bb.y1 + 2 * pad;
    var s = Math.min(NET_W / bw, NET_H / bh, 1.6);
    return { s: s, x: NET_W / 2 - (bb.x1 + bb.x2) / 2 * s, y: NET_H / 2 - (bb.y1 + bb.y2) / 2 * s };
  }
  function netFitZ() { return { s: NET_FIT.s, x: NET_FIT.x, y: NET_FIT.y }; }
  function netZMin() { return NET_FIT.s * 0.6; }
  function netZMax() { return Math.max(4, NET_FIT.s * 9); }
  // Geser bebas ke segala arah, asal sebagian graf tetap di jendela (tidak tersesat di ruang kosong).
  function netZClamp(z) {
    z.s = clamp(z.s, netZMin(), netZMax());
    var bb = NET_BB, m = 0.25;
    z.x = clamp(z.x, NET_W * m - bb.x2 * z.s, NET_W * (1 - m) - bb.x1 * z.s);
    z.y = clamp(z.y, NET_H * m - bb.y2 * z.s, NET_H * (1 - m) - bb.y1 * z.s);
    return z;
  }
  function netZoomStep(v) {
    var z = _pp.nz || netFitZ();
    if (v === '0') z = netFitZ();
    else {
      var ns = clamp(z.s * (v === 'in' ? 1.4 : 1 / 1.4), netZMin(), netZMax()), cx = NET_W / 2, cy = NET_H / 2;
      z.x = cx - (cx - z.x) / z.s * ns; z.y = cy - (cy - z.y) / z.s * ns; z.s = ns;
    }
    z = netZClamp(z);
    var el = document.getElementById('smmNet');
    if (el && el.__setZ) el.__setZ(z); else { _pp.nz = z; sheetRender(); }
  }
  function netZoomBind() {
    var el = document.getElementById('smmNet'); if (!el || el.__zb || !_pp) return;
    el.__zb = true;
    var svg = el.querySelector('svg'), g = svg && svg.querySelector('.zg'); if (!g) return;
    var z = _pp.nz = netZClamp(_pp.nz || netFitZ()), gest = null, moved = false, supUntil = 0;
    var apply = function () {
      netZClamp(z);
      g.setAttribute('transform', 'translate(' + z.x.toFixed(1) + ' ' + z.y.toFixed(1) + ') scale(' + z.s.toFixed(3) + ')');
      var ring = svg.querySelector('.cring'); if (ring) ring.setAttribute('stroke-dashoffset', netSpin(z.s));
      el.style.touchAction = 'none';   // di dalam kotak, 1 jari selalu menjelajah graf (halaman digulir dari luar kotak)
      el.classList.toggle('zoomed', z.s > NET_FIT.s * 1.01);
    };
    var vb = function (cx, cy) { var r = svg.getBoundingClientRect(); return [(cx - r.left) * NET_W / r.width, (cy - r.top) * NET_H / r.height]; };
    var k = function () { var r = svg.getBoundingClientRect(); return NET_W / (r.width || NET_W); };
    var mid = function (t) { return vb((t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2); };
    var dist = function (t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1; };
    el.addEventListener('touchstart', function (e) {
      moved = false;
      if (e.touches.length === 2) {
        e.preventDefault();   // cegah browser memperbesar seluruh halaman
        var m = mid(e.touches);
        gest = { t: 'pinch', d0: dist(e.touches), s0: z.s, wx: (m[0] - z.x) / z.s, wy: (m[1] - z.y) / z.s };
      } else if (e.touches.length === 1) {
        gest = { t: 'pan', cx: e.touches[0].clientX, cy: e.touches[0].clientY, x0: z.x, y0: z.y };
      } else gest = null;
    }, { passive: false });
    el.addEventListener('touchmove', function (e) {
      if (!gest) return;
      if (gest.t === 'pinch' && e.touches.length === 2) {
        e.preventDefault();
        var m = mid(e.touches), ns = clamp(gest.s0 * dist(e.touches) / gest.d0, netZMin(), netZMax());
        z.s = ns; z.x = m[0] - gest.wx * ns; z.y = m[1] - gest.wy * ns; moved = true; apply();
      } else if (gest.t === 'pan' && e.touches.length === 1) {
        e.preventDefault();
        var dx = (e.touches[0].clientX - gest.cx) * k(), dy = (e.touches[0].clientY - gest.cy) * k();
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        z.x = gest.x0 + dx; z.y = gest.y0 + dy; apply();
      }
    }, { passive: false });
    el.addEventListener('touchend', function (e) {
      if (e.touches.length === 0) { if (moved) supUntil = Date.now() + 400; gest = null; }
      else if (e.touches.length === 1 && gest && gest.t === 'pinch') gest = { t: 'pan', cx: e.touches[0].clientX, cy: e.touches[0].clientY, x0: z.x, y0: z.y };
    });
    el.addEventListener('gesturestart', function (e) { e.preventDefault(); });   // Safari iOS
    el.addEventListener('wheel', function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;   // scroll biasa tetap menggulir popup
      e.preventDefault();
      var p = vb(e.clientX, e.clientY), ns = clamp(z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), netZMin(), netZMax());
      z.x = p[0] - (p[0] - z.x) / z.s * ns; z.y = p[1] - (p[1] - z.y) / z.s * ns; z.s = ns; apply();
    }, { passive: false });
    el.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || e.target.closest('.smm-net-zb,.smm-net-tip')) return;
      var sx = e.clientX, sy = e.clientY, x0 = z.x, y0 = z.y; moved = false;
      var mv = function (ev) { var dx = (ev.clientX - sx) * k(), dy = (ev.clientY - sy) * k(); if (Math.abs(dx) + Math.abs(dy) > 4) moved = true; z.x = x0 + dx; z.y = y0 + dy; apply(); };
      var up = function () { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); if (moved) supUntil = Date.now() + 300; };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
    el.__setZ = function (t) { z.s = t.s; z.x = t.x; z.y = t.y; _pp.nz = z; apply(); };
    // Ketukan sesudah menggeser/mencubit bukan pilihan simpul.
    el.addEventListener('click', function (e) { if (Date.now() < supUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
    apply();
  }
  // Pemilih bulan & tahun (roda geser, seperti picker tanggal di HP)
  function openMonthPicker(months, cur, onDone, opts) {
    cur = cur || months[months.length - 1];
    var years = []; months.forEach(function (m) { var y = +m.slice(0, 4); if (years.indexOf(y) < 0) years.push(y); });
    var p = cur.split('-'), sm = +p[1] - 1, sy = Math.max(0, years.indexOf(+p[0]));
    var old = document.getElementById('smmMpBg'); if (old) old.remove();
    var bg = document.createElement('div'); bg.id = 'smmMpBg'; bg.className = 'smm-mp-bg';
    var pad = '<div class="pad"></div><div class="pad"></div>';
    bg.innerHTML = '<div class="smm-mp" role="dialog" aria-modal="true" aria-label="Pilih bulan"><div class="gr"></div>' +
      '<div class="hd"><button class="cx" data-mp="cancel">Batal</button><b>Pilih Bulan</b><button class="ok" data-mp="done">Selesai</button></div>' +
      '<div class="wh"><div class="band"></div>' +
      '<div class="col" data-col="m">' + pad + MON_LONG.map(function (x) { return '<div>' + x + '</div>'; }).join('') + pad + '</div>' +
      '<div class="col" data-col="y">' + pad + years.map(function (y) { return '<div>' + y + '</div>'; }).join('') + pad + '</div></div>' +
      '<div class="nt" id="smmMpNt"></div>' +
      (opts && opts.all ? '<button class="all" data-mp="all">' + esc(opts.all) + '</button>' : '') + '</div>';
    document.body.appendChild(bg);
    var cm = bg.querySelector('[data-col="m"]'), cy = bg.querySelector('[data-col="y"]'), ok = bg.querySelector('[data-mp="done"]'), nt = bg.querySelector('#smmMpNt');
    var IH = 40, sel = function () { return years[sy] + '-' + String(sm + 1).padStart(2, '0'); };
    var paint = function () {
      [].forEach.call(cm.querySelectorAll('div:not(.pad)'), function (d, i) {
        d.classList.toggle('on', i === sm);
        d.classList.toggle('na', months.indexOf(years[sy] + '-' + String(i + 1).padStart(2, '0')) < 0);
      });
      [].forEach.call(cy.querySelectorAll('div:not(.pad)'), function (d, i) { d.classList.toggle('on', i === sy); });
      var okM = months.indexOf(sel()) >= 0;
      ok.disabled = !okM;
      nt.textContent = okM ? '' : 'Belum ada data untuk ' + MON_LONG[sm] + ' ' + years[sy] + '. Tersedia ' + netMonthLbl(months[0]) + ' – ' + netMonthLbl(months[months.length - 1]) + '.';
    };
    var wire = function (col, get, set, max) {
      var t = null;
      col.scrollTop = get() * IH;
      col.addEventListener('scroll', function () {
        clearTimeout(t);
        t = setTimeout(function () { var i = clamp(Math.round(col.scrollTop / IH), 0, max); if (i !== get()) { set(i); paint(); } }, 80);
      });
      col.addEventListener('click', function (e) {
        var d = e.target.closest('div'); if (!d || d.classList.contains('pad') || d === col) return;
        var i = [].indexOf.call(col.querySelectorAll('div:not(.pad)'), d); if (i < 0) return;
        set(i); paint(); col.scrollTo({ top: i * IH, behavior: 'smooth' });
      });
    };
    wire(cm, function () { return sm; }, function (i) { sm = i; }, 11);
    wire(cy, function () { return sy; }, function (i) { sy = i; }, years.length - 1);
    var close = function () { bg.remove(); document.removeEventListener('keydown', onKey); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    bg.addEventListener('click', function (e) {
      if (e.target === bg) { close(); return; }
      var b = e.target.closest('[data-mp]'); if (!b) return;
      if (b.getAttribute('data-mp') === 'done') { if (ok.disabled) return; var v = sel(); close(); onDone(v); }
      else if (b.getAttribute('data-mp') === 'all') { close(); onDone(null); }
      else close();
    });
    paint();
  }
  var _pp = null;
  function openPerson(name) {
    _pp = { name: String(name || '').trim(), q: '', k: 'all', from: null, to: null, tab: 'stock', all: false, nm: null, nsel: null };
    openSheet('person', renderPersonPop, { cls: 'smm-sheet-lg' });
    loadPeople().then(function () { if (_pp) sheetRender(); });
  }
  function ppDays(tx) {
    if (!tx.length) return [];
    var a = tx[tx.length - 1].d, b = new Date().toISOString().slice(0, 10), out = [];
    if (tx[0].d > b) b = tx[0].d;
    for (var d = a; d <= b; d = isoAdd(d, 1)) { var w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w && w < 6) out.push(d); if (out.length > 4000) break; }
    return out;
  }
  function renderPersonPop() {
    var P = _pp, d = personData(P.name), loading = _people === null || (_people && _people.then);
    var all = allPersonNames(), q = normName(P.q);
    var sugg = q.length >= 2 ? Object.keys(all).filter(function (k) { return k.indexOf(q) >= 0 && k !== normName(P.name); }).slice(0, 8) : [];
    // Satu kontrol bulan (atas popup) menyaring transaksi DAN menentukan bulan kepemilikan/network.
    var tx = d.tx.filter(function (t) { return !P.nm || t.d.slice(0, 7) === P.nm; });
    var pm = ppMonths(d.tx);
    var buy = 0, sell = 0, nb = 0, ns = 0, by = {};
    tx.forEach(function (t) {
      if (t.act === 'B') { buy += t.val; nb++; } else { sell += t.val; ns++; }
      var s = by[t.c] = by[t.c] || { c: t.c, b: 0, s: 0, bs: 0, ss: 0, n: 0, last: '', role: t.role };
      if (t.act === 'B') { s.b += t.val; s.bs += t.sh; } else { s.s += t.val; s.ss += t.sh; }
      s.n++; if (t.d > s.last) s.last = t.d;
    });
    var stocks = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return (b.b + b.s) - (a.b + a.s); });
    var mx = stocks.reduce(function (m, x) { return Math.max(m, x.b, x.s); }, 0) || 1;
    var N = P.all ? 1e9 : 12;
    var stockRows = stocks.slice(0, N).map(function (x) {
      return '<button class="smm-pp-st" data-act="ppstock" data-v="' + esc(x.c) + '"><span class="c">' + esc(x.c) + '<small>' + esc(x.role) + '</small></span>' +
        '<span class="bars"><i class="b" style="width:' + (x.b / mx * 100).toFixed(1) + '%"></i><i class="s" style="width:' + (x.s / mx * 100).toFixed(1) + '%"></i></span>' +
        '<span class="n"><b class="smm-up">' + (x.b ? fmtVal(x.b) : '-') + '</b><b class="smm-dn">' + (x.s ? fmtVal(x.s) : '-') + '</b></span>' +
        '<span class="d">' + x.n + 'x · ' + fmtDate(x.last) + '</span></button>';
    }).join('');
    var txRows = tx.slice(0, N).map(function (t) {
      var open = P.txo === t.k;
      return '<button class="smm-pp-tx' + (open ? ' open' : '') + '" data-act="pptx" data-v="' + esc(t.k) + '" aria-expanded="' + open + '"><span class="d">' + fmtDate(t.d) + '</span><span class="c">' + esc(t.c) + '</span>' +
        '<span class="a ' + (t.act === 'B' ? 'b' : 's') + '">' + (t.act === 'B' ? 'Beli' : 'Jual') + '</span><span class="n">' + fmtLot(t.sh) + ' lbr @' + nf(t.pr) + '</span><span class="v ' + (t.act === 'B' ? 'smm-up' : 'smm-dn') + '">' + fmtVal(t.val) + '</span></button>' +
        (open ? ppTxDetail(t) : '');
    }).join('');
    var holdRows = d.hold.map(function (h) {
      return '<button class="smm-pp-h" data-act="ppstock" data-v="' + esc(h.c) + '"><span class="c">' + esc(h.c) + '</span><span>' + esc(h.role) + '</span><b>' + (h.pct != null && h.pct > 0 ? nf(h.pct, 2) + '%' : '') + '</b></button>';
    }).join('');
    var cnt = P.tab === 'stock' ? stocks.length : tx.length;
    return sheetHead('👤 ' + esc(d.name), Object.keys(by).length + ' saham ditransaksikan · ' + d.hold.length + ' kepemilikan/jabatan') +
      '<div class="smm-sh-bar"><div class="smm-sh-search"><input class="smm-input" id="smmPpQ" value="' + esc(P.q) + '" placeholder="Cari nama lain…" autocomplete="off" aria-label="Cari nama">' +
        (sugg.length ? '<div class="smm-pp-sugg">' + sugg.map(function (k) { return '<button data-act="ppname" data-v="' + esc(all[k]) + '">' + esc(all[k]) + '</button>'; }).join('') + '</div>' : '') + '</div>' +
        '<button class="smm-datebtn" data-act="ppmonth">📅 <span>' + (P.nm ? netMonthLbl(P.nm) : 'Semua bulan') + '</span> ▾</button></div>' +
      ppMonthTabs(pm, P.nm) +
      (loading ? '<div class="smm-cardnote">Memuat indeks nama semua saham…</div>' : !_people ? '<div class="smm-cardnote">Data nama di semua saham sedang diperbarui. Sementara ini hasil diambil dari <b>' + loadedCodes().length + ' saham yang sudah dibuka</b>. Coba lagi beberapa saat lagi.</div>' : '') +
      '<div class="smm-bx-kpi"><div><span>Total beli</span><b class="smm-up">' + fmtVal(buy, true) + ' <small>' + nb + 'x</small></b></div><div><span>Total jual</span><b class="smm-dn">' + fmtVal(sell, true) + ' <small>' + ns + 'x</small></b></div>' +
        '<div><span>Net</span><b class="' + signCls(buy - sell) + '">' + fmtVal(buy - sell, true) + '</b></div><div><span>Terakhir</span><b>' + (tx[0] ? fmtDate(tx[0].d) + ' · ' + esc(tx[0].c) : '-') + '</b></div></div>' +
      '<div class="smm-seg smm-pp-tabs"><button data-act="pptab" data-v="stock" class="' + (P.tab === 'stock' ? 'on' : '') + '">Per saham (' + stocks.length + ')</button><button data-act="pptab" data-v="tx" class="' + (P.tab === 'tx' ? 'on' : '') + '">Transaksi (' + tx.length + ')</button></div>' +
      (P.tab === 'stock'
        ? (stocks.length ? '<div class="smm-pp-list">' + stockRows + '</div>' : '<div class="smm-desc" style="padding:10px 0">Tidak ada transaksi insider pada rentang ini.</div>')
        : (tx.length ? '<div class="smm-pp-list">' + txRows + '</div>' : '<div class="smm-desc" style="padding:10px 0">Tidak ada transaksi insider pada rentang ini.</div>')) +
      (cnt > 12 ? '<button class="smm-btn smm-more" data-act="ppall">' + (P.all ? 'Tampilkan 12 teratas' : 'Lihat semua (' + cnt + ')') + '</button>' : '') +
      (holdRows ? '<div class="smm-st-lbl" style="margin-top:14px">Kepemilikan & jabatan terkini</div><div class="smm-pp-list">' + holdRows + '</div>' : '') +
      ppNetHtml(d.name) +
      '<div class="smm-sh-foot"><button class="smm-btn" data-act="ppfilter">Filter halaman Insider dengan nama ini</button><span class="smm-desc">Ketuk saham untuk membukanya.</span></div>';
  }
  // Bulan yang bisa dipilih di popup nama: bulan transaksi insider + bulan data kepemilikan (network).
  function ppMonths(txAll) {
    var set = {}, ni = netIndex();
    (txAll || []).forEach(function (t) { set[t.d.slice(0, 7)] = 1; });
    if (Array.isArray(ni)) ni.forEach(function (m) { set[m] = 1; });
    return Object.keys(set).filter(function (m) { return /^\d{4}-\d{2}$/.test(m); }).sort();
  }
  // Tab bulan: "Semua" + 12 bulan terakhir (bulan lebih lama lewat tombol 📅).
  function ppMonthTabs(months, cur) {
    var list = months.slice(-12);
    if (cur && list.indexOf(cur) < 0) list = list.concat([cur]).sort();
    setTimeout(function () {
      var row = document.getElementById('smmPpMrow'), on = row && row.querySelector('.on');
      if (on) row.scrollLeft = on.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2;
    }, 0);
    return '<div class="smm-net-mrow smm-pp-mrow" id="smmPpMrow" role="tablist" aria-label="Pilih bulan">' +
      '<button data-act="ppnetm" data-v="" class="' + (cur ? '' : 'on') + '">Semua</button>' +
      list.map(function (m, i) {
        var p = m.split('-');
        return '<button data-act="ppnetm" data-v="' + m + '" class="' + (m === cur ? 'on' : '') + '">' + MON[+p[1] - 1] + (p[1] === '01' || i === 0 ? ' ' + p[0].slice(2) : '') + '</button>';
      }).join('') + '</div>';
  }
  // Detail 1 transaksi (dibuka di bawah barisnya, tab Transaksi popup nama)
  function ppTxDetail(t) {
    var buy = t.act === 'B', cls = buy ? 'smm-up' : 'smm-dn', sg = buy ? '+' : '−';
    var has = function (v) { return v != null && v !== '' && isFinite(v); };
    var pct = function (v) { return has(v) ? ' (' + nf(v, 2) + '%)' : ''; };
    var dP = has(t.cp) && has(t.pp) ? Math.abs(t.cp - t.pp) : null;
    var row = function (k, v) { return '<div class="r"><span>' + k + '</span><b>' + v + '</b></div>'; };
    var full = has(t.pv) || has(t.cu) || t.br || t.sr;
    return '<div class="smm-pp-txd">' +
      row('Aksi', '<span class="' + cls + '">' + (buy ? 'Beli' : 'Jual') + '</span>' + (t.role && t.role !== '-' ? ' · ' + esc(t.role) : '')) +
      row('Perubahan', '<span class="' + cls + '">' + sg + nf(t.sh) + ' lbr' + (dP != null ? ' (' + sg + nf(dP, 4) + '%)' : '') + '</span>') +
      row('Sebelumnya', has(t.pv) ? nf(t.pv) + ' lbr' + pct(t.pp) : '-') +
      row('Sesudahnya', has(t.cu) ? '<span class="' + cls + '">' + nf(t.cu) + ' lbr' + pct(t.cp) + '</span>' : '-') +
      row('Harga', t.pr ? nf(t.pr) : '-') +
      row('Est. nilai', '<span class="' + cls + '">' + fmtVal(t.val, true) + '</span>') +
      row('Broker', t.br ? '<span class="bk" data-act="bkpop" data-v="' + esc(t.br) + '" role="button">' + esc(t.br) + '</span>' : '-') +
      row('Tipe investor', t.ty ? (t.ty === 'A' ? 'Asing' : 'Domestik') : '-') +
      (t.tj ? row('Tujuan', esc(t.tj)) : '') +
      row('Sumber', t.sr ? esc(t.sr) : '-') +
      (full ? '' : '<div class="nt">Detail sebelum/sesudah belum ada di indeks nama. Buka sahamnya untuk data lengkap.</div>') +
      '<button class="smm-btn" data-act="ppstock" data-v="' + esc(t.c) + '">Buka ' + esc(t.c) + '</button></div>';
  }
  function ppDate() {
    var d = personData(_pp.name), days = ppDays(d.tx);
    if (!days.length) { toast('Belum ada transaksi untuk nama ini'); return; }
    var s = 0, e = days.length - 1;
    if (_pp.from) for (var i = 0; i < days.length; i++) if (days[i] >= _pp.from) { s = i; break; }
    if (_pp.to) for (var k = days.length - 1; k >= 0; k--) if (days[k] <= _pp.to) { e = k; break; }
    openDatePick({ title: 'Tanggal transaksi', days: days, L: days.length - 1, start: s, end: e, preset: _pp.k, all: true,
      onApply: function (a, b, k) {
        if (k === 'all') { _pp.from = null; _pp.to = null; } else { _pp.from = days[a]; _pp.to = days[b]; }
        _pp.k = k; sheetRender();
      } });
  }

  // ─────────────── Kartu Value × Volume ───────────────
  // Broker = chip Broker Flow, periode = filter periode. Rata-rata = value ÷ volume,
  // dibandingkan dengan harga sekarang → siapa untung, siapa tersangkut.
  var _vxv = null;
  function vxvData() {
    var g = G(), rr = CR(g, 'vxv'), t0 = rr[0], t1 = rr[1], by = {}, useL = S.vxv === 'volume';
    aggregate(g, t0, t1, S.inv).forEach(function (x) { by[x.code] = x; });
    var list = S.chips.filter(function (c) { return !S.hidden[c] && by[c]; }).map(function (c) {
      var x = by[c], v = useL ? x.netL : x.net;
      return { code: c, name: x.name, type: x.type, v: v, nv: x.net, nl: x.netL, avg: v >= 0 ? x.bAvg : x.sAvg };
    }).sort(function (a, b) { return b.v - a.v; });
    var last = pxEnd(g, t1);
    return { list: list, c1: last ? last.close : 0, end: g.days[g.off + t1], rng: fmtDate(g.days[g.off + t0]) + ' – ' + fmtDate(g.days[g.off + t1], true) };
  }
  function renderVxv() {
    var box = document.getElementById('smmVxv'); if (!box) return;
    if (!G().hasBroker) { box.innerHTML = ''; return; }
    var d = vxvData(); _vxv = d;
    if (!d.list.length) { box.innerHTML = '<div class="smm-cardnote">Pilih minimal satu broker lewat chip di Broker Flow.</div>'; return; }
    var m = S.vxv, showV = m !== 'volume', showL = m !== 'value';
    var mx = d.list.reduce(function (a, x) { return Math.max(a, Math.abs(m === 'volume' ? x.nl : x.nv)); }, 0) || 1;
    var cell = function (x, val, txt) {
      return '<span class="v"><b>' + txt + '</b><em><i style="width:' + Math.max(3, Math.abs(val) / mx * 100).toFixed(1) + '%"></i></em></span>';
    };
    var trs = d.list.map(function (x) {
      var k = x.v >= 0 ? 'a' : 'd', vs = stVs(x, d.c1);
      var lot = (x.nl > 0 ? '+' : '') + fmtLot(x.nl);
      var html = '<div class="smm-st-tr ' + k + '" data-smm-tip="' + esc(x.code + ' · ' + x.name + ' (' + TYPE_META[x.type].label + ')') + '">' +
        '<span class="c" data-act="bkpop" data-v="' + esc(x.code) + '"><i style="background:' + colorFor(x.code) + '"></i>' + esc(x.code) + '</span>';
      if (m === 'both') html += cell(x, x.nv, stSign(x.nv, false)) + '<span class="l">' + lot + '</span>';
      else if (m === 'value') html += cell(x, x.nv, stSign(x.nv, false));
      else html += cell(x, x.nl, lot);
      return html + '<span class="p">' + (x.avg > 0 ? nf(x.avg) : '-') + '</span>' +
        '<span class="vs ' + (vs == null ? '' : vs >= 0 ? 'smm-up' : 'smm-dn') + '">' + (vs == null ? '-' : (x.v >= 0 ? '' : 'jual ') + fmtPct(vs)) + '</span></div>';
    }).join('');
    var head = '<div class="smm-st-tr h"><span>Broker</span>' + (m === 'both' ? '<span>Value</span><span>Volume</span>' : m === 'value' ? '<span>Net value</span>' : '<span>Net lot</span>') + '<span>Rata²</span><span>vs harga</span></div>';
    box.innerHTML =
      '<div class="smm-ob-top"><div><div class="smm-ob-kick">' + esc(S.code) + ' · Broker Flow</div><div class="smm-vx-rng">' + esc(d.rng) + '</div></div>' +
        '<div class="smm-vx-px"><small>Harga</small><b>' + nf(d.c1) + '</b></div></div>' +
      '<div class="smm-ob-box smm-st-hero"><div class="smm-st-kick">Kenapa dua angka lebih jujur</div><div class="smm-vx-head">' + storyMapText(d) + '</div>' +
        '<p class="smm-st-note" style="margin-top:6px">Value dibagi volume = harga rata-rata broker. Dibandingkan harga sekarang, kelihatan siapa yang untung dan siapa yang masih tersangkut.</p></div>' +
      '<div class="smm-ob-box"><div class="smm-st-lbl">Peta posisi broker</div><svg id="smmVxMap" class="smm-st-map" role="img" aria-label="Peta posisi broker"></svg>' +
        '<p class="smm-st-note">Posisi kiri–kanan = net ' + (m === 'volume' ? 'volume' : 'value') + '. Atas–bawah = harga rata-rata. Besar bubble = ' + (m === 'volume' ? 'value' : 'volume') + '. Hijau = net beli, oranye = net jual.</p></div>' +
      '<div class="smm-ob-box"><div class="smm-st-tbl m-' + m + '">' + head + trs + '</div>' +
        '<p class="smm-st-note">Broker pada chip Broker Flow. "vs harga" untuk net beli = harga sekarang dibanding rata-rata beli; untuk net jual = rata-rata jual dibanding harga sekarang.' + (S.inv !== 'all' ? ' Porsi ' + (S.inv === 'F' ? 'asing' : 'domestik') + ' sebagian berupa estimasi.' : '') + '</p></div>';
    drawVxvMap();
  }
  function drawVxvMap() {
    var d = _vxv, svg = document.getElementById('smmVxMap'); if (!d || !svg || !svg.parentNode.clientWidth) return;
    var byL = S.vxv === 'volume';
    var W = svg.parentNode.clientWidth - 24 || 300, H = W < 340 ? 220 : 240, pl = 8, pr = 8, pt = 24, pb = 30;
    var pts = d.list.filter(function (x) { return x.avg > 0; });
    var xv = function (x) { return byL ? x.nl : x.nv; }, sv = function (x) { return byL ? x.nv : x.nl; };
    var c1 = d.c1, mxV = pts.reduce(function (m, x) { return Math.max(m, Math.abs(xv(x))); }, 0) || 1;
    var mxS = pts.reduce(function (m, x) { return Math.max(m, Math.abs(sv(x))); }, 0) || 1;
    var ys = pts.map(function (x) { return x.avg; }).concat([c1]), lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys);
    var padY = (hi - lo) * 0.18 || c1 * 0.02; lo -= padY; hi += padY;
    var X = function (v) { return pl + (v / mxV * 0.86 + 1) / 2 * (W - pl - pr); };
    var Y = function (v) { return pt + (hi - v) / (hi - lo) * (H - pt - pb); };
    var x0 = X(0), yc = Y(c1), s = '';
    s += '<rect class="q1" x="' + x0.toFixed(1) + '" y="' + pt + '" width="' + (W - pr - x0).toFixed(1) + '" height="' + Math.max(0, yc - pt).toFixed(1) + '"/>';
    s += '<rect class="q4" x="' + x0.toFixed(1) + '" y="' + yc.toFixed(1) + '" width="' + (W - pr - x0).toFixed(1) + '" height="' + Math.max(0, H - pb - yc).toFixed(1) + '"/>';
    s += '<line class="ax" x1="' + x0.toFixed(1) + '" x2="' + x0.toFixed(1) + '" y1="' + pt + '" y2="' + (H - pb) + '"/>';
    s += '<line class="pxl" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + yc.toFixed(1) + '" y2="' + yc.toFixed(1) + '"/>';
    s += '<text class="ql" x="' + (pl + 2) + '" y="' + (yc - 5).toFixed(1) + '">Harga sekarang ' + nf(c1) + '</text>';
    s += '<text class="qt d" x="' + (W - pr - 2) + '" y="' + (pt - 8) + '" text-anchor="end">Beli mahal, nyangkut</text>';
    s += '<text class="qt" x="' + (pl + 2) + '" y="' + (pt - 8) + '">Jual di harga tinggi</text>';
    s += '<text class="qt a" x="' + (W - pr - 2) + '" y="' + (H - pb + 13) + '" text-anchor="end">Beli murah, untung</text>';
    s += '<text class="qt" x="' + (pl + 2) + '" y="' + (H - pb + 13) + '">Jual di harga rendah</text>';
    s += '<text class="xt" x="' + x0.toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle">Net ' + (byL ? 'volume' : 'value') + ' →</text>';
    pts.slice().sort(function (a, b) { return Math.abs(sv(b)) - Math.abs(sv(a)); }).forEach(function (x) {
      var cx = X(xv(x)), cy = Y(x.avg), r = 6 + (W < 340 ? 8 : 10) * Math.sqrt(Math.abs(sv(x)) / mxS), k = x.v >= 0 ? 'a' : 'd';
      var inside = r >= 11, lx = cx + (cx > W * 0.7 ? -r - 3 : r + 3), anc = cx > W * 0.7 ? 'end' : 'start';
      s += '<g class="bb ' + k + '" data-smm-tip="' + esc(x.code + ' · net ' + fmtVal(x.nv) + ' · ' + fmtLot(x.nl) + ' lot · rata-rata ' + nf(x.avg)) + '">' +
        '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r.toFixed(1) + '"/>' +
        '<text class="bc" x="' + (inside ? cx : lx).toFixed(1) + '" y="' + (cy + 3.5).toFixed(1) + '" text-anchor="' + (inside ? 'middle' : anc) + '">' + esc(x.code) + '</text></g>';
    });
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.innerHTML = s;
  }
  function storyMapText(d) {
    var buy = d.list.filter(function (x) { return x.v > 0 && x.avg > 0; });
    if (!buy.length) return 'Belum ada broker net beli di antara broker yang dipilih.';
    var big = buy.slice().sort(function (a, b) { return b.v - a.v; })[0];
    var stuck = buy.slice().sort(function (a, b) { return b.avg - a.avg; })[0], vs = stVs(stuck, d.c1);
    var t = '<b>' + (S.vxv === 'volume' ? 'Volume' : 'Value') + ' bilang ' + esc(big.code) + ' paling besar menimbun.</b> ';
    if (vs < 0) t += 'Dibagi volume, rata-rata beli <b>' + esc(stuck.code) + ' ' + nf(stuck.avg) + '</b> vs harga ' + nf(d.c1) + ' (<b class="smm-dn">' + fmtPct(vs) + '</b>): paling tersangkut.';
    else { var best = buy.slice().sort(function (a, b) { return a.avg - b.avg; })[0]; t += 'Dibagi volume, semua akumulator masih untung. <b>' + esc(best.code) + '</b> paling murah di <b>' + nf(best.avg) + '</b> (<b class="smm-up">' + fmtPct(stVs(best, d.c1)) + '</b>).'; }
    return t;
  }

  function storyHover(e) {
    var d = _story, el = e.currentTarget; if (!d || !el) return;
    var r = el.getBoundingClientRect(), W = r.width;
    var f = (e.clientX - r.left - ST_PAD.l) / (W - ST_PAD.l - ST_PAD.r);
    storyRead(clamp(Math.round(f * (d.n - 1)), 0, d.n - 1));
  }
  function storyRead(i) {
    var d = _story, rd = document.getElementById('smmStRead'), plots = document.getElementById('smmStPlots'); if (!d || !rd || !plots) return;
    var x = plots.querySelector('.smm-st-x'), live = i >= 0;
    if (!live) i = d.n - 1;
    if (x) { x.style.display = live ? 'block' : 'none'; x.style.left = stX(i, plots.clientWidth || 600, d.n).toFixed(1) + 'px'; }
    rd.innerHTML = '<b>' + fmtDate(d.days[i], true) + '</b><span>Harga <b>' + nf(d.px[i]) + '</b></span>' +
      (d.acc.length ? '<span class="a">Akum <b>' + stSign(d.A[i], d.vol) + '</b></span>' : '') +
      (d.dis.length ? '<span class="d">Dist <b>' + stSign(d.D[i], d.vol) + '</b></span>' : '');
  }

  function flowLegend(key) {
    var el = document.getElementById('smmFlowLegend');
    if (!el) return;
    if (!key || !_flowIdx[key]) key = G().end;
    var c = _flowIdx[key];
    if (!c) { el.innerHTML = ''; return; }
    var fmt = S.metric === 'value' ? fmtVal : fmtLot;
    var html = '<div class="d">' + fmtDate(key, true) + '</div>';
    if (S.showPrice) html += '<div class="row"><span>O ' + nf(c.open) + '</span><span>H ' + nf(c.high) + '</span><span>L ' + nf(c.low) + '</span><span>C <b class="' + (c.close >= c.open ? 'smm-up' : 'smm-dn') + '">' + nf(c.close) + '</b></span></div>';
    var row = S.chips.filter(function (k) { return !S.hidden[k]; }).map(function (k) {
      var v = _flowCum[k] ? _flowCum[k][key] : null;
      return '<span><b style="color:' + colorFor(k) + '">' + k + '</b> <span class="' + signCls(v) + '">' + (v == null ? '-' : fmt(v)) + '</span></span>';
    }).join('');
    if (row) html += '<div class="row">' + row + '</div>';
    el.innerHTML = html;
  }

  function renderChips() {
    if (!G().hasBroker) return;
    var g = G(), byCode = {};
    g.brokers.forEach(function (b) { byCode[b.code] = b; });
    var html = '<span class="smm-chip price' + (S.showPrice ? '' : ' off') + '" data-act="chipprice" data-smm-tip="Tampilkan / sembunyikan harga">' + (S.priceMode === 'candle' ? '🕯' : '〰') + ' Harga</span>';
    S.chips.forEach(function (code) {
      var b = byCode[code]; if (!b) return;
      html += '<span class="smm-chip t-' + b.type + (S.hidden[code] ? ' off' : '') + '" data-act="chip" data-v="' + code + '" data-smm-tip="' + esc(b.name + ' (' + TYPE_META[b.type].label + '). Klik untuk sembunyikan / tampilkan.') + '">' +
        '<span class="dot" style="background:' + colorFor(code) + '"></span>' + code +
        '<span class="x" data-act="chipx" data-v="' + code + '" aria-label="Hapus ' + code + '">×</span></span>';
    });
    var rr = CR(g, 'flow'), t0 = rr[0];
    var rows = aggregate(g, t0, rr[1], S.inv).filter(function (x) { return S.chips.indexOf(x.code) < 0; })
      .sort(function (a, b) { return Math.abs(b.net) - Math.abs(a.net); });
    html += '<span class="smm-add"><button data-act="addopen" aria-label="Tambah broker" data-smm-tip="Tambah broker ke grafik">+</button><div class="smm-addmenu" id="smmAddMenu">' +
      (rows.length ? rows.map(function (x) {
        return '<button data-act="chipadd" data-v="' + x.code + '"><span class="bk t-' + x.type + '">' + x.code + '</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(x.name) + '</span><span class="mono-n ' + signCls(x.net) + '">' + fmtVal(x.net) + '</span></button>';
      }).join('') : '<div class="smm-desc" style="padding:6px">Semua broker sudah ditampilkan.</div>') +
      '</div></span>';
    document.getElementById('smmChips').innerHTML = html;
  }

  function renderFlowInsight() {
    if (!G().hasBroker) return;
    var g = G(), rr = CR(g, 'flow'), t0 = rr[0], t1 = rr[1];
    var rows = aggregate(g, t0, t1, S.inv).sort(function (a, b) { return b.net - a.net; });
    var top = rows[0], bot = rows[rows.length - 1];
    var acc = accScore(rows).score;
    var c0 = g.ohlc[g.off + t0].open, c1 = pxEnd(g, t1).close, chg = (c1 / c0 - 1) * 100;
    var pattern;
    if (acc > 0.1 && chg < 0) pattern = '🧲 <b>Bandar menampung saat harga turun.</b> Ini pola akumulasi klasik: barang dikumpulkan di harga murah.';
    else if (acc > 0.1) pattern = '🚀 <b>Kenaikan harga ditopang pembelian bandar.</b> Tren lebih sehat karena didukung uang besar.';
    else if (acc < -0.1 && chg > 0) pattern = '⚠️ <b>Harga naik, tapi bandar justru jualan.</b> Waspada distribusi: barang dilepas ke pembeli ritel.';
    else if (acc < -0.1) pattern = '🔻 <b>Bandar keluar dan harga turun.</b> Tekanan jual dari pemain besar masih dominan.';
    else pattern = '⚖️ <b>Belum ada arah jelas.</b> Beli dan jual pemain besar relatif seimbang.';
    var lbl = S.metric === 'value' ? function (x) { return fmtVal(x, true); } : function (x) { return fmtLot(x) + ' lot'; };
    var vTop = S.metric === 'value' ? top.net : top.netL, vBot = S.metric === 'value' ? bot.net : bot.netL;
    document.getElementById('smmFlowInsight').innerHTML =
      '💡 Dalam ' + periodText('flow') + ', ' + bkTag(top.code, top.type, top.name) + ' <b>' + esc(top.name) + '</b> (' + TYPE_META[top.type].label + ') paling banyak menimbun: net beli <b class="smm-up">' + lbl(vTop) + '</b> di rata-rata <b>' + nf(top.bAvg) + '</b>. ' +
      bkTag(bot.code, bot.type, bot.name) + ' <b>' + esc(bot.name) + '</b> paling banyak melepas: net jual <b class="smm-dn">' + lbl(Math.abs(vBot)) + '</b>. Harga bergerak <b class="' + signCls(chg) + '">' + fmtPct(chg) + '</b>.<br>' + pattern;
  }

  // ─────────────────────────── Broker Action ───────────────────────────
  function actRange() { var e = Math.max(0, S.actEnd); return [clamp(Math.min(S.actStart, e), 0, e), e]; }
  function rangeText(g, r) {
    var a = g.days[g.off + r[0]], b = g.days[g.off + r[1]];
    return r[0] === r[1] ? fmtDate(b) : fmtDate(a) + ' – ' + fmtDate(b);
  }

  function renderAction() {
    if (!G().hasBroker) return;
    var g = G(), r = actRange();
    var day = g.days[g.off + S.actEnd];
    document.getElementById('smmActDate').textContent = rangeLabel(actDays(g), r[0], r[1], S.actPreset);
    root.querySelector('[data-act="dprev"]').disabled = r[0] <= 0;
    root.querySelector('[data-act="dnext"]').disabled = r[1] >= g.nF - 1;
    document.getElementById('smmActMode').value = S.actMode;
    renderCal();
    renderBSum();
  }

  // ─────────────────────────── Sankey ───────────────────────────
  // ─────────────────────────── Kalender flow harian ───────────────────────────
  // Heatmap net per hari bursa dalam 1 bulan. Kelompok: smart money (non-ritel), ritel, asing, atau 1 broker.
  // Ketuk tanggal → Broker Action & Distribution pindah ke hari itu (S.actEnd).
  var RETAIL = { YP: 1, XL: 1, PD: 1, XC: 1, KK: 1, CP: 1, EP: 1 };
  var CAL_MON = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  function calDay(g, grp, t) {
    var B = 0, Sv = 0, BL = 0, SL = 0;
    g.brokers.forEach(function (b) {
      var inv = grp === 'F' ? 'F' : S.inv;
      if (grp === 'sm' && RETAIL[b.code]) return;
      if (grp === 'rt' && !RETAIL[b.code]) return;
      if (grp.indexOf('b:') === 0 && 'b:' + b.code !== grp) return;
      if (grp === 'F' && !g.hasForeign && b.type !== 'F') return;
      var fac = grp === 'F' && !g.hasForeign ? 1 : invFac(b, inv);
      B += series(b, inv, 'bv')[t] * fac; Sv += series(b, inv, 'sv')[t] * fac;
      BL += series(b, inv, 'bl')[t] * fac; SL += series(b, inv, 'sl')[t] * fac;
    });
    var v = B - Sv;
    return { v: v, l: BL - SL, avg: v >= 0 ? (BL ? B / (BL * 100) : 0) : (SL ? Sv / (SL * 100) : 0) };
  }
  function renderCal() {
    var box = document.getElementById('smmCalCard'); if (!box) return;
    var g = G(); if (!g.hasBroker || !g.nF) { box.innerHTML = ''; return; }
    var C = S.cal, dIdx = {}, months = [];
    for (var t = 0; t < g.nF; t++) { var d = g.days[g.off + t]; dIdx[d] = t; var ym = d.slice(0, 7); if (months.indexOf(ym) < 0) months.push(ym); }
    var endYm = g.days[g.off + S.actEnd].slice(0, 7);
    if (C.end !== S.actEnd) { C.ym = endYm; C.end = S.actEnd; }      // ikut tanggal Broker Action
    if (!C.ym || months.indexOf(C.ym) < 0) C.ym = months[months.length - 1];
    var groups = [['sm', 'Smart money (non-ritel)'], ['rt', 'Ritel']];
    if (g.hasForeign) groups.push(['F', 'Investor asing']);
    g.brokers.slice().sort(function (a, b) { var ga = 0, gb = 0; for (var k = 0; k < g.nF; k++) { ga += a.bv[k] + a.sv[k]; gb += b.bv[k] + b.sv[k]; } return gb - ga; })
      .slice(0, 30).forEach(function (b) { groups.push(['b:' + b.code, b.code + ' · ' + b.name]); });
    if (!groups.some(function (x) { return x[0] === C.grp; })) C.grp = 'sm';
    var p = C.ym.split('-'), Y = +p[0], M = +p[1] - 1, mi = months.indexOf(C.ym);
    var rows = [], mx = 0, tot = 0, nb = 0, ns = 0;
    Object.keys(dIdx).forEach(function (d) { if (d.slice(0, 7) !== C.ym) return; var x = calDay(g, C.grp, dIdx[d]); x.d = d; x.t = dIdx[d]; rows.push(x); mx = Math.max(mx, Math.abs(x.v)); tot += x.v; if (x.v > 0) nb++; else if (x.v < 0) ns++; });
    var by = {}; rows.forEach(function (x) { by[x.d] = x; });
    var first = new Date(Date.UTC(Y, M, 1)), last = new Date(Date.UTC(Y, M + 1, 0));
    var dd = new Date(first); while (dd.getUTCDay() !== 1) dd.setUTCDate(dd.getUTCDate() - 1);
    var end = new Date(last); while (end.getUTCDay() !== 5) end.setUTCDate(end.getUTCDate() + (end.getUTCDay() === 6 ? -1 : end.getUTCDay() === 0 ? -2 : 1));
    var lastData = g.days[g.off + g.nF - 1], r = actRange(), cells = '';
    var weeks = [], wk = [];
    for (; dd <= end; dd.setUTCDate(dd.getUTCDate() + 1)) {
      var w = dd.getUTCDay(); if (w === 0 || w === 6) continue;
      var iso = dd.toISOString().slice(0, 10), x = by[iso], dn = '<span class="dn">' + dd.getUTCDate() + '</span>', c, inM = dd.getUTCMonth() === M;
      if (!inM) c = '<div class="smm-cc out">' + dn + '</div>';
      else if (!x) c = iso > lastData ? '<div class="smm-cc fut">' + dn + '</div>' : '<div class="smm-cc off">' + dn + '<span class="nt">Libur</span></div>';
      else if (!x.v && !x.l) c = '<div class="smm-cc zero' + (x.t >= r[0] && x.t <= r[1] ? ' sel' : '') + '">' + dn + '<span class="nt">Tidak ada transaksi</span></div>';
      else {
        var a = mx ? Math.abs(x.v) / mx : 0, sel = x.t >= r[0] && x.t <= r[1], k = x.v > 0 ? 'g' : 'r';
        c = '<button class="smm-cc ' + k + (sel ? ' sel' : '') + (a >= 0.66 ? ' hot' : '') + '" style="--a:' + (0.1 + a * 0.6).toFixed(2) + ';--w:' + Math.max(8, a * 100).toFixed(0) + '%" data-act="calday" data-v="' + x.t + '" ' +
          'data-smm-tip="' + esc(fmtDate(iso, true) + ' · net ' + fmtVal(x.v, true) + ' · ' + fmtLot(x.l) + ' lot · rata-rata ' + nf(x.avg) + ' · ketuk untuk lihat di Broker Action') + '">' +
          '<span class="top">' + dn + '<i class="ar"><svg viewBox="0 0 10 10" width="8" height="8"><path d="' + (k === 'g' ? 'M5 1.5 9 8.5H1z' : 'M5 8.5 1 1.5h8z') + '" fill="currentColor"/></svg></i></span>' +
          '<b class="nv">' + fmtVal(Math.abs(x.v)) + '</b>' +
          '<span class="mt"><small>' + fmtLot(Math.abs(x.l)) + '</small><small class="px">@' + nf(x.avg) + '</small></span>' +
          '<span class="bar"><i></i></span></button>';
      }
      wk.push({ c: c, live: inM });
      if (w === 5) { weeks.push(wk); wk = []; }
    }
    // minggu yang seluruhnya di luar bulan tidak ditampilkan
    cells = weeks.filter(function (z) { return z.some(function (q) { return q.live; }); }).map(function (z) { return z.map(function (q) { return q.c; }).join(''); }).join('');
    var nTot = nb + ns, totL = rows.reduce(function (s2, x) { return s2 + x.l; }, 0), bp = nTot ? nb / nTot * 100 : 0;
    var bestB = rows.filter(function (x) { return x.v > 0; }).sort(function (a2, b2) { return b2.v - a2.v; })[0];
    var bestS = rows.filter(function (x) { return x.v < 0; }).sort(function (a2, b2) { return a2.v - b2.v; })[0];
    var fillHtml = calFillHtml(rows);
    box.innerHTML =
      '<div class="smm-h3">📅 Kalender flow ' + tip('Net beli dikurangi jual per hari bursa untuk kelompok terpilih: smart money (non-ritel), ritel, investor asing, atau satu broker. Hijau = net beli, merah = net jual, makin pekat makin besar; garis bawah = kekuatan hari itu dibanding hari terbesar bulan ini. Isi kotak: net value, lot, dan harga rata-rata. Ketuk tanggal untuk membuka hari itu di Broker Summary dan Lawan Transaksi. Di layar lebar, bila ada ruang, tampil juga Net per minggu dan Pola per hari (rata-rata net tiap hari bursa).') + '</div>' +
      '<div class="smm-calhead">' +
        '<button class="smm-btn smm-calnav" data-act="calmon" data-v="-1" ' + (mi <= 0 ? 'disabled' : '') + ' aria-label="Bulan sebelumnya">‹</button>' +
        '<b class="smm-calm">' + CAL_MON[M] + ' ' + Y + '</b>' +
        '<button class="smm-btn smm-calnav" data-act="calmon" data-v="1" ' + (mi >= months.length - 1 ? 'disabled' : '') + ' aria-label="Bulan berikutnya">›</button>' +
      '</div>' +
      '<select class="smm-sel smm-calgrp" id="smmCalGrp" aria-label="Kelompok broker">' + groups.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === C.grp ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select>' +
      '<div class="smm-calkpi">' +
        '<div class="' + (tot > 0 ? 'g' : tot < 0 ? 'r' : '') + '"><span>Net bulan ini</span><b class="' + signCls(tot) + '">' + fmtVal(tot, true) + '</b><small>' + fmtLot(totL) + ' lot</small></div>' +
        '<div><span>Hari beli / jual</span><b><span class="smm-up">' + nb + '</span> <em>/</em> <span class="smm-dn">' + ns + '</span></b><span class="smm-calsplit" data-smm-tip="' + esc(nb + ' hari net beli, ' + ns + ' hari net jual') + '"><i style="width:' + bp.toFixed(1) + '%"></i></span></div>' +
      '</div>' +
      (bestB || bestS ? '<div class="smm-calext">' +
        (bestB ? '<span class="g">Beli terbesar <b>' + fmtVal(bestB.v) + '</b> · ' + fmtDate(bestB.d) + '</span>' : '') +
        (bestS ? '<span class="r">Jual terbesar <b>' + fmtVal(Math.abs(bestS.v)) + '</b> · ' + fmtDate(bestS.d) + '</span>' : '') + '</div>' : '') +
      '<div class="smm-cal">' + ['Sen', 'Sel', 'Rab', 'Kam', 'Jum'].map(function (x) { return '<div class="smm-ch">' + x + '</div>'; }).join('') + cells + '</div>' +
      fillHtml +
      '<div class="smm-callg"><span>Jual</span><span class="sc"><i class="r"></i><i class="r2"></i><i class="n"></i><i class="g2"></i><i class="g"></i></span><span>Beli</span><small>makin pekat = makin besar · garis bawah = kekuatan hari itu</small></div>';
    fitCalFill();
    watchCalFill();
  }
  // ── Isian bawah kartu Kalender (hanya layar lebar, hanya bila ada ruang kosong) ──
  // Dua visual yang TIDAK ada di kolom lain: net per minggu, dan pola rata-rata per hari bursa.
  function calFillHtml(rows) {
    var good = rows.filter(function (x) { return x.v || x.l; });
    if (good.length < 2) return '';
    var up = function (v) { return signCls(v); };
    // 1) Net per minggu (minggu Senin–Jumat, sama dengan baris kalender)
    var wkMap = {}, wkOrder = [];
    good.forEach(function (x) {
      var dt = new Date(x.d + 'T00:00:00Z'), dw = (dt.getUTCDay() + 6) % 7, mon = new Date(dt.getTime() - dw * 86400000).toISOString().slice(0, 10);
      if (!wkMap[mon]) { wkMap[mon] = { v: 0, a: x.d, b: x.d }; wkOrder.push(mon); }
      var w = wkMap[mon]; w.v += x.v; if (x.d < w.a) w.a = x.d; if (x.d > w.b) w.b = x.d;
    });
    var mxW = wkOrder.reduce(function (m, k) { return Math.max(m, Math.abs(wkMap[k].v)); }, 0) || 1;
    var wkHtml = '<div class="smm-cf"><div class="smm-cft">Net per minggu<small>jumlah net harian tiap pekan di bulan ini</small></div>' + wkOrder.map(function (k) {
      var w = wkMap[k], pct = Math.max(3, Math.abs(w.v) / mxW * 50).toFixed(1), lbl = w.a === w.b ? stDay(w.a) : (+w.a.slice(8)) + '–' + stDay(w.b);
      return '<div class="smm-wk"><span class="d">' + lbl + '</span><span class="tr"><i class="' + (w.v >= 0 ? 'p' : 'n') + '" style="width:' + pct + '%"></i></span><b class="' + up(w.v) + '">' + fmtVal(w.v, true) + '</b></div>';
    }).join('') + '</div>';
    // 2) Pola per hari bursa (rata-rata net Senin … Jumat)
    var wdHtml = '';
    if (good.length >= 8) {
      var N = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum'], acc = [0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0];
      good.forEach(function (x) { var dw = (new Date(x.d + 'T00:00:00Z').getUTCDay() + 6) % 7; if (dw < 5) { acc[dw] += x.v; cnt[dw]++; } });
      var avg = acc.map(function (v, i) { return cnt[i] ? v / cnt[i] : null; });
      var mxA = avg.reduce(function (m, v) { return v == null ? m : Math.max(m, Math.abs(v)); }, 0) || 1;
      var iBest = -1, iWorst = -1;
      avg.forEach(function (v, i) { if (v == null) return; if (iBest < 0 || v > avg[iBest]) iBest = i; if (iWorst < 0 || v < avg[iWorst]) iWorst = i; });
      wdHtml = '<div class="smm-cf"><div class="smm-cft">Pola per hari<small>rata-rata net tiap hari bursa</small></div><div class="smm-wd">' + avg.map(function (v, i) {
        if (v == null) return '<div class="c"><span class="tr"></span><b>-</b><em>' + N[i] + '</em></div>';
        var h = Math.max(4, Math.abs(v) / mxA * 50).toFixed(1);
        return '<div class="c"><span class="tr"><i class="' + (v >= 0 ? 'p' : 'n') + '" style="height:' + h + '%"></i></span><b class="' + up(v) + '">' + fmtVal(v, true) + '</b><em>' + N[i] + '</em></div>';
      }).join('') + '</div>' + (iBest >= 0 && iBest !== iWorst
        ? '<p class="smm-cfn">Rata-rata paling kuat di <b>' + N[iBest] + '</b> (' + fmtVal(avg[iBest], true) + '), paling lemah di <b>' + N[iWorst] + '</b> (' + fmtVal(avg[iWorst], true) + ').</p>' : '') + '</div>';
    }
    return '<div class="smm-calfill">' + wkHtml + wdHtml + '</div>';
  }
  // Tampilkan blok isian satu per satu selama masih muat di sisa ruang kartu.
  function fitCalFill() {
    var card = document.getElementById('smmCalCard'); if (!card) return;
    var fill = card.querySelector('.smm-calfill'); if (!fill) return;
    var blocks = Array.prototype.slice.call(fill.children);
    blocks.forEach(function (b) { b.hidden = true; });
    var free = fill.clientHeight, used = 0;
    blocks.forEach(function (b) {
      b.hidden = false;
      var h = b.offsetHeight + (used ? 10 : 0);
      if (used + h <= free) used += h; else b.hidden = true;
    });
  }
  var _calRO = null;
  function watchCalFill() {
    if (_calRO || typeof ResizeObserver === 'undefined') return;
    var host = document.querySelector('.smm-cols3'); if (!host) return;
    _calRO = new ResizeObserver(function () { window.requestAnimationFrame(fitCalFill); });
    _calRO.observe(host);
  }
  // ─────────────── Broker Distribution · Orbit "Siapa lawan X?" ───────────────
  // Data broker summary tidak memuat pasangan pembeli-penjual. Lawan transaksi diestimasi
  // proporsional: beli X dibagi ke tiap penjual sesuai porsi jualnya di hari/rentang itu
  // (cara yang sama dipakai pita Sankey, jadi angka kedua tampilan cocok).
  function obFocusOf(rows) {
    var vk = S.obMetric === 'value', bK = vk ? 'bv' : 'bl', sK = vk ? 'sv' : 'sl';
    var f = S.obFocus, side = 'b', code = null;
    if (f && f !== '*' && f.indexOf(':') === 1) { side = f.charAt(0); code = f.slice(2); }
    var key = side === 'b' ? bK : sK;
    var me = rows.filter(function (x) { return x.code === code && x[key] > 0; })[0];
    if (!me) { side = 'b'; key = bK; me = rows.slice().sort(function (a, b) { return b[bK] - a[bK]; })[0]; }
    return { side: side, me: me, key: key, opp: side === 'b' ? sK : bK };
  }
  function fracWord(p) {
    if (p >= 0.7) return 'Sebagian besar';
    if (p >= 0.5) return 'Lebih dari separuh';
    if (p >= 0.4) return 'Hampir separuh';
    if (p >= 0.3) return 'Sekitar sepertiga';
    if (p >= 0.2) return 'Sekitar seperempat';
    return 'Sebagian kecil';
  }
  function renderOrbit() {
    var box = document.getElementById('smmOrbit'); if (!box) return;
    if (!G().hasBroker) { box.innerHTML = ''; return; }
    var g = G(), ar = S.cr.orbit ? { r: CR(g, 'orbit'), moved: false } : activeRange(g), r = ar.r, rows = aggregate(g, r[0], r[1], S.inv), vk = S.obMetric === 'value';
    var fmt = vk ? fmtVal : function (v) { return fmtLot(v) + ' lot'; };
    var F = obFocusOf(rows);
    if (!F.me || !(F.me[F.key] > 0)) { box.innerHTML = emptyNote(g, r); return; }
    var X = F.me, mine = X[F.key], buyer = F.side === 'b';
    var T = rows.reduce(function (s, x) { return s + x[F.opp]; }, 0) || 1;
    var parts = rows.filter(function (x) { return x[F.opp] > 0; }).map(function (x) {
      return { code: x.code, name: x.name, type: x.type, v: mine * x[F.opp] / T, self: x.code === X.code };
    }).sort(function (a, b) { return b.v - a.v; });
    var comp = { self: 0, F: 0, D: 0, B: 0 };
    parts.forEach(function (p) { if (p.self) comp.self += p.v; else comp[p.type] += p.v; });
    var pct = function (v) { return v / mine; };
    var SEG = [['F', 'Asing', 'f'], ['self', X.code + ' sendiri', 's'], ['D', 'Lokal', 'd'], ['B', 'BUMN', 'b']];
    var bar = SEG.map(function (z) { var p = pct(comp[z[0]]) * 100; return p > 0.05 ? '<i class="' + z[2] + '" style="width:' + p.toFixed(2) + '%" data-smm-tip="' + esc(z[1] + ' ' + nf(p, 0) + '% · ' + fmt(comp[z[0]])) + '"></i>' : ''; }).join('');
    var leg = SEG.filter(function (z) { return comp[z[0]] > 0; }).map(function (z) { return '<span class="' + z[2] + '"><i></i>' + nf(pct(comp[z[0]]) * 100, 0) + '% ' + esc(z[1]) + '</span>'; }).join('');
    // kalimat utama
    var cats = [['F', 'broker asing'], ['D', 'broker lokal'], ['B', 'broker BUMN']].sort(function (a, b) { return comp[b[0]] - comp[a[0]]; });
    var top = cats[0], tp = pct(comp[top[0]]), sp = pct(comp.self);
    var head = fracWord(tp) + ' barang yang ' + (buyer ? 'dibeli ' + X.code + ' datang dari ' : 'dijual ' + X.code + ' ditampung ') + top[1];
    if (sp >= 0.08) head += ', dan sekitar 1 dari ' + Math.max(2, Math.round(1 / sp)) + ' ' + (vk ? 'rupiah' : 'lot') + ' bertemu ' + X.code + ' sendiri';
    head += '.';
    // orbit SVG
    var W = Math.max(280, box.clientWidth || 600), narrow = W < 460, H = narrow ? 290 : 330;
    var cx = W / 2, cy = H / 2 + 6, R = Math.min(W / 2 - 44, H / 2 - 40), cR = narrow ? 32 : 38;
    var self = parts.filter(function (p) { return p.self; })[0];
    var sats = parts.filter(function (p) { return !p.self; }).slice(0, narrow ? 5 : 6);
    var mx = sats.concat(self ? [self] : []).reduce(function (m, p) { return Math.max(m, p.v); }, 0) || 1;
    var nodes = (self ? [self] : []).concat(sats), n = nodes.length;
    var svg = '<circle class="ring" cx="' + cx + '" cy="' + cy + '" r="' + R.toFixed(1) + '"/>';
    var lines = '', dots = '';
    nodes.forEach(function (p, i) {
      var ang = -Math.PI / 2 + (self ? i : i + 0.5) * 2 * Math.PI / Math.max(n, 1);
      var x = cx + R * Math.cos(ang), y = cy + R * Math.sin(ang), a = p.v / mx;
      var nr = (narrow ? 12 : 14) + (narrow ? 9 : 12) * Math.sqrt(a), col = TYPE_META[p.type].color;
      var tip = esc(p.code + ' · ' + p.name + ' · ' + fmt(p.v) + ' (' + nf(pct(p.v) * 100, 0) + '%)' + (p.self ? ' · transaksi dengan diri sendiri' : ' · ketuk untuk lihat lawan ' + p.code));
      lines += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="' + col + '" stroke-width="' + (1.5 + 8 * a).toFixed(1) + '" stroke-opacity=".5"' + (p.self ? ' stroke-dasharray="4 4"' : '') + '/>';
      var below = y > cy + 4, ly = below ? y + nr + 13 : y - nr - 6;
      dots += '<g class="sat' + (p.self ? ' self' : '') + '"' + (p.self ? '' : ' data-act="obfocus" data-v="' + (buyer ? 's' : 'b') + ':' + esc(p.code) + '"') + ' data-smm-tip="' + tip + '">' +
        '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + nr.toFixed(1) + '" fill="' + col + '" fill-opacity=".16" stroke="' + col + '" stroke-width="2"' + (p.self ? ' stroke-dasharray="3 3"' : '') + '/>' +
        '<text class="c" x="' + x.toFixed(1) + '" y="' + (y + (p.self ? -1 : 4)).toFixed(1) + '" text-anchor="middle">' + esc(p.code) + '</text>' +
        (p.self ? '<text class="sl" x="' + x.toFixed(1) + '" y="' + (y + 10).toFixed(1) + '" text-anchor="middle">sendiri</text>' : '') +
        '<text class="v" x="' + x.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle">' + esc(fmt(p.v)) + '</text></g>';
    });
    svg += lines + dots +
      '<circle class="ctr" cx="' + cx + '" cy="' + cy + '" r="' + (cR + 7) + '"/><circle class="ctr2" cx="' + cx + '" cy="' + cy + '" r="' + cR + '"/>' +
      '<text class="cc" x="' + cx + '" y="' + (cy + 2) + '" text-anchor="middle">' + esc(X.code) + '</text>' +
      '<text class="cv" x="' + cx + '" y="' + (cy + 16) + '" text-anchor="middle">' + (buyer ? 'beli ' : 'jual ') + esc(fmt(mine)) + '</text>';
    // daftar lawan
    var list = parts.slice(0, 7), rest = parts.slice(7).reduce(function (s, p) { return s + p.v; }, 0);
    var lmx = list.length ? list[0].v : 1;
    var lst = list.map(function (p) {
      return '<div class="smm-ob-row"><span class="c">' + bkTag(p.code, p.type, p.name) + (p.self ? '<small>sendiri</small>' : '') + '</span>' +
        '<span class="t"><i style="width:' + Math.max(2, p.v / lmx * 100).toFixed(1) + '%;background:' + TYPE_META[p.type].color + '"></i></span>' +
        '<span class="n">' + fmt(p.v) + '</span><span class="p">' + nf(pct(p.v) * 100, 0) + '%</span></div>';
    }).join('') + (rest > 0 ? '<div class="smm-ob-row rest"><span class="c">…</span><span class="t">' + (parts.length - 7) + ' ' + (buyer ? 'penjual' : 'pembeli') + ' lainnya</span><span class="n">' + fmt(rest) + '</span><span class="p">' + nf(pct(rest) * 100, 0) + '%</span></div>' : '');
    var opts = function (key, pre) {
      return rows.filter(function (x) { return x[key] > 0; }).sort(function (a, b) { return b[key] - a[key]; }).slice(0, 20).map(function (x) {
        var v = pre + ':' + x.code; return '<option value="' + esc(v) + '"' + (x.code === X.code && pre === F.side ? ' selected' : '') + '>' + esc(x.code) + ' · ' + esc(fmt(x[key])) + '</option>';
      }).join('');
    };
    box.innerHTML =
      '<div class="smm-ob-top"><div><div class="smm-ob-kick">' + esc(S.code) + ' · ' + esc(rangeText(g, r)) + '</div>' +
        '<div class="smm-ob-title">' + (buyer ? 'Siapa lawan ' : 'Siapa penampung ') + esc(X.code) + '?</div></div>' +
        '<select class="smm-sel" id="smmObFocus" aria-label="Pilih broker"><optgroup label="Pembeli">' + opts(vk ? 'bv' : 'bl', 'b') + '</optgroup><optgroup label="Penjual">' + opts(vk ? 'sv' : 'sl', 's') + '</optgroup></select></div>' + movedNote(g, ar) +
      '<div class="smm-ob-box"><div class="smm-st-lbl">' + (buyer ? 'Beli ' : 'Jual ') + esc(X.code) + ' ' + esc(fmt(mine)) + ' bertemu siapa</div>' +
        '<div class="smm-ob-bar">' + bar + '</div><div class="smm-ob-leg">' + leg + '</div>' +
        '<div class="smm-ob-head">' + esc(head) + '</div></div>' +
      (S.obView === 'flow' ?
      '<div class="smm-ob-box"><div class="smm-st-lbl">Aliran lawan transaksi</div>' +
        obFlowSvg({ W: Math.max(260, (box.clientWidth || 600) - 26), buyer: buyer, X: X, mine: mine, fmt: fmt, parts: parts,
          others: rows.filter(function (x) { return x.code !== X.code && x[F.key] > 0; }).sort(function (a, b) { return b[F.key] - a[F.key]; }).slice(0, 6).map(function (x) { return { code: x.code, type: x.type, v: x[F.key] }; }) }) +
        '<div class="smm-sk-legend"><span><i style="background:' + TYPE_META.D.color + '"></i>Domestik</span><span><i style="background:' + TYPE_META.B.color + '"></i>BUMN</span><span><i style="background:' + TYPE_META.F.color + '"></i>Asing</span></div>' +
        '<p class="smm-st-note">Pita = perkiraan barang ' + esc(X.code) + (buyer ? ' dari tiap penjual' : ' ke tiap pembeli') + ' (dibagi sesuai porsi ' + (buyer ? 'jual' : 'beli') + ' masing-masing). Pita abu-abu = ' + (buyer ? 'pembeli' : 'penjual') + ' lain. Ketuk broker untuk pindah fokus. * = dengan diri sendiri.</p></div>' :
      '<div class="smm-ob-grid">' +
        '<div class="smm-ob-box"><div class="smm-st-lbl">Orbit lawan transaksi</div><svg class="smm-ob-svg" viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" role="img" aria-label="Orbit lawan transaksi ' + esc(X.code) + '">' + svg + '</svg>' +
          '<p class="smm-st-note">Ukuran lingkaran & tebal garis = nilai transaksi. Ketuk lingkaran untuk melihat lawan broker itu.</p></div>' +
        '<div class="smm-ob-box"><div class="smm-st-lbl">' + (buyer ? 'Penjual terbesar' : 'Pembeli terbesar') + '<span>% dari ' + esc(fmt(mine)) + '</span></div><div class="smm-ob-list">' + lst + '</div>' +
          '<p class="smm-st-note">Estimasi: transaksi ' + esc(X.code) + ' dibagi ke lawan sesuai porsi ' + (buyer ? 'jual' : 'beli') + ' masing-masing pada rentang yang sama. Data bursa tidak mencatat pasangan pembeli–penjual.</p></div>' +
      '</div>');
    _orbitW = box.clientWidth;
  }
  var _orbitW = 0;
  // Aliran (Sankey terfokus, gaya Broker Distribution): kolom fokus = broker terpilih (besar) + broker
  // sejenis lainnya (kecil, ketuk untuk pindah fokus); kolom lawan = lawan transaksi broker terpilih.
  function obFlowSvg(o) {
    var W = o.W, narrow = W < 460, H = narrow ? 420 : 470, nodeW = 10, gap = 6;
    var buyer = o.buyer, col = function (t) { return t === 'O' ? '#9ca3af' : TYPE_META[t].color; };
    var xL = 2, xR = W - 2 - nodeW, xF = buyer ? xL : xR, xC = buyer ? xR : xL;
    // kolom fokus
    var others = o.others, k = others.length, hF = k ? H * 0.42 : H, hO = k ? (H - hF - gap * k) / k : 0;
    var fNodes = [{ code: o.X.code, type: o.X.type, v: o.mine, y: 0, h: hF, focus: true }];
    others.forEach(function (x, i) { fNodes.push({ code: x.code, type: x.type, v: x.v, y: hF + gap + i * (hO + gap), h: hO }); });
    // kolom lawan
    var TOP = narrow ? 6 : 7, cp = o.parts.slice(0, TOP), rest = o.parts.slice(TOP).reduce(function (s, p) { return s + p.v; }, 0);
    if (rest > 0) cp.push({ code: 'Lain', name: (o.parts.length - TOP) + ' broker lainnya', type: 'O', v: rest });
    var minH = 18, tot = cp.reduce(function (s, p) { return s + p.v; }, 0) || 1, free = H - gap * (cp.length - 1);
    var nSmall = 0, sumBig = 0;
    cp.forEach(function (p) { if (p.v / tot * free < minH) nSmall++; else sumBig += p.v; });
    var scale = (free - nSmall * minH) / (sumBig || 1), y = 0;
    cp.forEach(function (p) { p.h = p.v / tot * free < minH ? minH : p.v * scale; p.y = y; y += p.h + gap; });
    // pita bayangan dari broker lain (estimasi proporsional)
    var ghost = '', main = '', defs = '';
    var xa = buyer ? xF + nodeW : xC + nodeW, xb = buyer ? xC : xF, xm = (xa + xb) / 2;
    var rib = function (y1, h1, y2, h2) {
      var A = buyer ? [y1, h1] : [y2, h2], B = buyer ? [y2, h2] : [y1, h1];
      return 'M' + xa + ' ' + A[0].toFixed(1) + ' C' + xm + ' ' + A[0].toFixed(1) + ' ' + xm + ' ' + B[0].toFixed(1) + ' ' + xb + ' ' + B[0].toFixed(1) +
        ' L' + xb + ' ' + (B[0] + B[1]).toFixed(1) + ' C' + xm + ' ' + (B[0] + B[1]).toFixed(1) + ' ' + xm + ' ' + (A[0] + A[1]).toFixed(1) + ' ' + xa + ' ' + (A[0] + A[1]).toFixed(1) + ' Z';
    };
    fNodes.slice(1).forEach(function (n) {
      var off = 0;
      cp.forEach(function (p, j) {
        var sh = p.v / tot, h1 = n.h * sh, h2 = Math.max(0.6, p.h * sh * 0.35), y2 = p.y + p.h * (j % 3) / 4;
        ghost += '<path class="gh" d="' + rib(n.y + off, h1, y2, h2) + '"/>'; off += h1;
      });
    });
    // pita utama dari broker fokus
    var off = 0;
    cp.forEach(function (p, j) {
      var h1 = p.v / tot * hF, gid = 'smmObG' + j;
      defs += '<linearGradient id="' + gid + '" gradientUnits="userSpaceOnUse" x1="' + xa + '" x2="' + xb + '"><stop offset="0" stop-color="' + col(buyer ? o.X.type : p.type) + '"/><stop offset="1" stop-color="' + col(buyer ? p.type : o.X.type) + '"/></linearGradient>';
      main += '<path class="mn" d="' + rib(off, h1, p.y, p.h) + '" fill="url(#' + gid + ')" data-smm-tip="' + esc((buyer ? o.X.code + ' beli dari ' + p.code : o.X.code + ' jual ke ' + p.code) + ' · ' + o.fmt(p.v) + ' (' + nf(p.v / o.mine * 100, 0) + '%)' + (p.self ? ' · dengan diri sendiri' : '')) + '"/>';
      off += h1;
    });
    // node
    var nodes = '';
    fNodes.forEach(function (n) {
      var c = col(n.type), lx = buyer ? xF + nodeW + 6 : xF - 6, anc = buyer ? 'start' : 'end';
      nodes += '<g' + (n.focus ? '' : ' class="sel" data-act="obfocus" data-v="' + (buyer ? 'b' : 's') + ':' + esc(n.code) + '" data-smm-tip="' + esc(n.code + ' · ' + (buyer ? 'beli ' : 'jual ') + o.fmt(n.v) + ' · ketuk untuk fokus') + '"') + '>' +
        '<rect x="' + xF + '" y="' + n.y.toFixed(1) + '" width="' + nodeW + '" height="' + Math.max(2, n.h).toFixed(1) + '" rx="3" fill="' + (n.focus ? c : 'var(--bg4,var(--bg3))') + '"/>';
      if (n.focus) {
        var lbl = n.code + '  ' + o.fmt(n.v), lw = lbl.length * 7 + 14, ty = n.y + n.h / 2;
        nodes += '<rect class="lb" x="' + (buyer ? lx : lx - lw) + '" y="' + (ty - 11) + '" width="' + lw + '" height="20" rx="5"/>' +
          '<text x="' + (buyer ? lx + 7 : lx - 7) + '" y="' + (ty + 4) + '" text-anchor="' + anc + '"><tspan class="cd" fill="' + c + '">' + esc(n.code) + '</tspan><tspan class="vl" dx="6">' + esc(o.fmt(n.v)) + '</tspan></text>';
      } else {
        nodes += '<text class="cd" x="' + lx + '" y="' + (n.y + n.h / 2 + 4).toFixed(1) + '" text-anchor="' + anc + '" fill="' + c + '">' + esc(n.code) + '</text>';
      }
      nodes += '</g>';
    });
    cp.forEach(function (p) {
      var c = col(p.type), lx = buyer ? xC - 6 : xC + nodeW + 6, anc = buyer ? 'end' : 'start';
      var lbl = o.fmt(p.v) + '  ' + p.code, lw = lbl.length * 6.6 + 12, ty = p.y + Math.min(p.h / 2, 60);
      var clickable = !p.self && p.code !== 'Lain';
      nodes += '<g' + (clickable ? ' class="sel" data-act="obfocus" data-v="' + (buyer ? 's' : 'b') + ':' + esc(p.code) + '"' : '') + ' data-smm-tip="' + esc(p.code + ' · ' + (p.name || '') + ' · ' + o.fmt(p.v) + (clickable ? ' · ketuk untuk lihat lawan ' + p.code : '')) + '">' +
        '<rect x="' + xC + '" y="' + p.y.toFixed(1) + '" width="' + nodeW + '" height="' + p.h.toFixed(1) + '" rx="3" fill="' + c + '"/>' +
        '<rect class="lb" x="' + (buyer ? lx - lw : lx) + '" y="' + (ty - 10) + '" width="' + lw + '" height="19" rx="5"/>' +
        '<text x="' + (buyer ? lx - 6 : lx + 6) + '" y="' + (ty + 4) + '" text-anchor="' + anc + '">' +
          (buyer ? '<tspan class="vl">' + esc(o.fmt(p.v)) + '</tspan><tspan class="cd" dx="5" fill="' + c + '">' + esc(p.self ? p.code + '*' : p.code) + '</tspan>'
                 : '<tspan class="cd" fill="' + c + '">' + esc(p.self ? p.code + '*' : p.code) + '</tspan><tspan class="vl" dx="5">' + esc(o.fmt(p.v)) + '</tspan>') +
        '</text></g>';
    });
    return '<div class="smm-obf-hd"><span class="smm-up">Pembeli</span><span class="smm-dn">Penjual</span></div>' +
      '<svg class="smm-obf" viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" role="img" aria-label="Aliran lawan transaksi ' + esc(o.X.code) + '"><defs>' + defs + '</defs>' + ghost + main + nodes + '</svg>';
  }


  function renderSankey() {
    if (!G().hasBroker) return;
    renderOrbit();
  }
  // ─────────────────────────── Insider ───────────────────────────
  var HORIZ = [[5, '1W later'], [21, '1M later'], [63, '3M later'], [126, '6M later'], [252, '1Y later']];
  function insFiltered(g, ignoreAct) {
    return g.trades.filter(function (t) {
      if (S.insSrc !== 'ALL' && t.src !== S.insSrc) return false;
      if (!ignoreAct && S.insAct !== 'ALL' && t.action !== S.insAct) return false;
      if (S.insName && t.name !== S.insName) return false;
      return true;
    });
  }
  function retAfter(g, t, h) {
    if (t.idx < 0 || t.idx + h >= g.nP) return null;
    var c = g.ohlc[t.idx + h];
    if (c.approx) return null;   // harga isian bulanan tidak dipakai untuk return
    return (c.close / t.price - 1) * 100;
  }

  function buildInsChart() {
    if (!G().hasInsider || !G().nP) return;
    var el = document.getElementById('smmInsChart');
    if (!el) return;
    if (!window.LightweightCharts) { setTimeout(buildInsChart, 300); return; }
    if (insChart) { try { insChart.remove(); } catch (_) {} insChart = null; }
    var g = G(), th = chartTheme();
    // Grafik dikunci (tidak bisa digeser/di-zoom). Rentang diatur tombol 6M/1Y/2Y dan klik pada tabel.
    insChart = LightweightCharts.createChart(el, baseChartOpts(th, {
      handleScroll: false, handleScale: false,
      kineticScroll: { touch: false, mouse: false }
    }));
    insSeries = insChart.addAreaSeries({
      lineColor: '#2dd4bf', topColor: 'rgba(45,212,191,.35)', bottomColor: 'rgba(45,212,191,0)', lineWidth: 2,
      priceFormat: { type: 'price', precision: 0, minMove: 1 }, priceLineVisible: false
    });
    insSeries.setData(g.ohlc.map(function (c) { return { time: c.time, value: c.close }; }));
    var list = insFiltered(g).filter(function (t) { return t.idx >= 0; }).sort(function (a, b) { return a.idx - b.idx; });
    var maxV = list.reduce(function (m, t) { return Math.max(m, t.value); }, 1);
    insSeries.setMarkers(list.map(function (t) {
      var buy = t.action === 'BUY';
      return {
        time: t.mdate, position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown',
        color: buy ? (isDark() ? '#4ade80' : '#10b981') : (isDark() ? '#fb7185' : '#e11d48'),
        size: 0.8 + 2.2 * Math.sqrt(t.value / maxV)
      };
    }));
    insRange();
    insChart.subscribeClick(function (param) {
      var k = timeKey(param && param.time); if (!k) return;
      var hit = insFiltered(g).filter(function (t) { return t.mdate === k; })[0];
      if (hit) { S.insHl = hit.date + '|' + hit.name; renderInsTable(); var row = root.querySelector('#smmInsTbl tr.hl'); if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    });
  }
  function insRange(centerIdx) {
    if (!insChart) return;
    if (!insChart) return;
    var g = G();
    if (centerIdx != null) {
      var a = Math.max(0, centerIdx - 40), b = Math.min(g.nP - 1, centerIdx + 40);
      insChart.timeScale().setVisibleRange({ from: g.days[a], to: g.days[b] });
      return;
    }
    if (S.insRange === '2Y') {   // 2 tahun kalender dari data terakhir (hari isian bulanan ikut tampil)
      var tgt = new Date(Date.parse(g.end) - 730 * 864e5).toISOString().slice(0, 10), i0 = 0;
      while (i0 < g.nP - 1 && g.days[i0] < tgt) i0++;
      insChart.timeScale().setVisibleRange({ from: g.days[i0], to: g.end });
      return;
    }
    var n = { '6M': 126, '1Y': 252 }[S.insRange] || g.nP;
    insChart.timeScale().setVisibleRange({ from: g.days[Math.max(0, g.nP - n)], to: g.end });
  }

  function renderInsSide() {
    if (!G().hasInsider || !G().nP) return;
    var g = G(), all = insFiltered(g, true), buys = all.filter(function (t) { return t.action === 'BUY'; }), sells = all.filter(function (t) { return t.action === 'SELL'; });
    // Buy record
    var rec = HORIZ.map(function (h) {
      var ok = 0, n = 0;
      buys.forEach(function (t) { var r = retAfter(g, t, h[0]); if (r != null) { n++; if (r > 0) ok++; } });
      return { label: h[1], ok: ok, n: n, pct: n ? ok / n * 100 : null };
    });
    var r3 = rec[2];
    document.getElementById('smmInsRecord').innerHTML =
      '<h5>Buy record <small>porsi pembelian yang kemudian naik</small> ' + tip('Dari semua pembelian orang dalam, berapa persen yang harganya lebih tinggi 1 minggu, 1, 3, 6, dan 12 bulan kemudian. Angka besar = hasil 3 bulan. Makin tinggi, makin bagus timing beli mereka.') + '</h5>' +
      '<div class="smm-rec-big ' + (r3.pct == null ? '' : r3.pct >= 50 ? 'smm-up' : 'smm-dn') + '">' + (r3.pct == null ? '-' : nf(r3.pct) + '%') + '</div>' +
      '<div style="font-size:11px;color:var(--text3)">naik 3 bulan kemudian · ' + r3.n + ' transaksi beli</div>' +
      rec.map(function (x) {
        return '<div class="smm-rec-row"><span>' + x.label + '</span><span class="bar"><i style="width:' + (x.pct || 0).toFixed(0) + '%"></i></span><span>' + (x.n ? nf(x.pct) + '% dari ' + x.n : '-') + '</span></div>';
      }).join('') + (function () {
        var ok = rec.filter(function (x) { return x.n; }), bestH = ok.slice().sort(function (a2, b2) { return b2.pct - a2.pct; })[0];
        return '<div class="smm-ana smm-ins-foot"><span>Horizon terbaik</span><span>' + (bestH ? esc(bestH.label) + ' · ' + nf(bestH.pct) + '%' : '-') + '</span>' +
          '<span>Rata-rata semua horizon</span><span>' + (ok.length ? nf(ok.reduce(function (a2, x) { return a2 + x.pct; }, 0) / ok.length) + '%' : '-') + '</span></div>';
      })();

    // Per bulan (12 bulan terakhir) + per tahun
    var end = new Date(g.end + 'T00:00:00Z'), months = [];
    for (var m = 11; m >= 0; m--) {
      var d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - m, 1));
      months.push(d.toISOString().slice(0, 7));
    }
    var mNet = {}; all.forEach(function (t) { var k = t.date.slice(0, 7); mNet[k] = (mNet[k] || 0) + (t.action === 'BUY' ? t.value : -t.value); });
    var maxM = months.reduce(function (a, k) { return Math.max(a, Math.abs(mNet[k] || 0)); }, 1);
    var years = {};
    all.forEach(function (t) { var y = t.date.slice(0, 4); years[y] = years[y] || { b: 0, s: 0 }; years[y][t.action === 'BUY' ? 'b' : 's'] += t.value; });
    var maxY = Object.keys(years).reduce(function (a, y) { return Math.max(a, years[y].b, years[y].s); }, 1);
    document.getElementById('smmInsYear').innerHTML =
      '<h5>Per bulan <small>12 bulan terakhir</small> ' + tip('Tiap kotak = satu bulan. Hijau = orang dalam net membeli, merah = net menjual, makin pekat makin besar nilainya. Arahkan kursor ke kotak untuk melihat angkanya.') + '</h5>' +
      '<div class="smm-months lbl">' + months.map(function (k) { return '<div>' + MON[+k.slice(5) - 1].charAt(0) + '</div>'; }).join('') + '</div>' +
      '<div class="smm-months">' + months.map(function (k) {
        var v = mNet[k] || 0, a = Math.abs(v) / maxM;
        var bg = v > 0 ? 'rgba(16,185,129,' + (0.25 + 0.75 * a).toFixed(2) + ')' : v < 0 ? 'rgba(239,68,68,' + (0.25 + 0.75 * a).toFixed(2) + ')' : '';
        return '<div data-smm-tip="' + esc(MON[+k.slice(5) - 1] + ' ' + k.slice(0, 4) + ': ' + (v ? (v > 0 ? 'net beli ' : 'net jual ') + fmtVal(Math.abs(v), true) : 'tidak ada transaksi')) + '"' + (bg ? ' style="background:' + bg + '"' : '') + '></div>';
      }).join('') + '</div>' +
      '<div style="display:flex;gap:12px;font-size:11px;color:var(--text3);margin:6px 0 10px"><span>🟩 Bulan net beli</span><span>🟥 Bulan net jual</span></div>' +
      '<h5>Per tahun <small>nilai beli vs jual</small> ' + tip('Total nilai beli (hijau) dan jual (merah) orang dalam per tahun.') + '</h5>' +
      Object.keys(years).sort().reverse().map(function (y) {
        var o = years[y];
        return '<div style="display:grid;grid-template-columns:38px 1fr;gap:6px;align-items:center;font-size:11px;margin-top:4px"><b>' + y + '</b><div>' +
          '<div style="display:flex;align-items:center;gap:6px"><span style="height:10px;border-radius:3px;background:#10b981;width:' + Math.max(1, o.b / maxY * 70).toFixed(0) + '%"></span><span class="mono-n">' + (o.b ? fmtVal(o.b, true) : '-') + '</span></div>' +
          '<div style="display:flex;align-items:center;gap:6px;margin-top:2px"><span style="height:10px;border-radius:3px;background:#ef4444;width:' + Math.max(1, o.s / maxY * 70).toFixed(0) + '%"></span><span class="mono-n">' + (o.s ? fmtVal(o.s, true) : '-') + '</span></div></div></div>';
      }).join('');

    // Analisis
    var first = all[0], last = all[all.length - 1];
    var daysAgo = last ? Math.round((new Date(g.end + 'T00:00:00Z') - new Date(last.date + 'T00:00:00Z')) / 864e5) + 1 : null;
    var bDays = {}, sDays = {}; buys.forEach(function (t) { bDays[t.date] = 1; }); sells.forEach(function (t) { sDays[t.date] = 1; });
    var r3s = buys.map(function (t) { return retAfter(g, t, 63); }).filter(function (x) { return x != null; });
    var avg3 = r3s.length ? r3s.reduce(function (a, x) { return a + x; }, 0) / r3s.length : null;
    var lastPx = g.ohlc[g.nP - 1].close;
    var best = null, worst = null;
    buys.forEach(function (t) {
      var toDate = (lastPx / t.price - 1) * 100;
      if (!best || toDate > best.r) best = { t: t, r: toDate };
      var r3x = retAfter(g, t, 63);
      if (r3x != null && (!worst || r3x < worst.r)) worst = { t: t, r: r3x };
    });
    var sFall = sells.map(function (t) { return retAfter(g, t, 21); }).filter(function (x) { return x != null; });
    var sFallPct = sFall.length ? sFall.filter(function (x) { return x < 0; }).length / sFall.length * 100 : null;
    document.getElementById('smmInsAna1').innerHTML = '<h5>Analisis ' + tip('Ringkasan semua laporan orang dalam yang sesuai filter: kapan pertama dan terakhir, jumlah hari beli dan jual, total nilai, dan rasio beli : jual.') + '</h5><div class="smm-ana">' +
      '<span>Transaksi pertama</span><span>' + (first ? fmtDate(first.date, true) : '-') + '</span>' +
      '<span>Transaksi terakhir</span><span>' + (last ? fmtDate(last.date, true) + ' · ' + daysAgo + 'h lalu' : '-') + '</span>' +
      '<span>Hari dengan beli</span><span>' + Object.keys(bDays).length + '</span>' +
      '<span>Hari dengan jual</span><span>' + Object.keys(sDays).length + '</span>' +
      '<span>Laporan tercatat</span><span>' + all.length + '</span>' +
      '<span>Orang dalam aktif</span><span>' + (S.insName ? 1 : g.insiders.filter(function (p) { return all.some(function (t) { return t.name === p.name; }); }).length) + '</span>' +
      (function () {
        var tb = 0, ts = 0; all.forEach(function (t) { if (t.action === 'BUY') tb += t.value; else ts += t.value; });
        return '<span>Total nilai beli</span><span class="smm-up">' + fmtVal(tb, true) + '</span>' +
          '<span>Total nilai jual</span><span class="smm-dn">' + fmtVal(ts, true) + '</span>' +
          '<span>Rata-rata per transaksi</span><span>' + (all.length ? fmtVal((tb + ts) / all.length, true) : '-') + '</span>' +
          '</div><div class="smm-ana smm-ins-foot"><span>Rasio nilai beli : jual</span><span class="' + (tb >= ts ? 'smm-up' : 'smm-dn') + '">' + (ts ? nf(tb / ts, 1) + 'x' : tb ? 'hanya beli' : '-') + '</span>' +
          '<span>Net beli − jual</span><span class="' + signCls(tb - ts) + '">' + fmtVal(tb - ts, true) + '</span>';
      })() +
      '</div>';
    function avgAfter(arr, n) { var v = arr.map(function (t) { return retAfter(g, t, n); }).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a2, x) { return a2 + x; }, 0) / v.length : null; }
    var avg1 = avgAfter(buys, 21), avg6 = avgAfter(buys, 126), sAvg1 = avgAfter(sells, 21);
    var bSh = 0, bVal = 0; buys.forEach(function (t) { bSh += t.shares; bVal += t.shares * t.price; });
    var bAvgPx = bSh ? bVal / bSh : 0, vsAvg = bAvgPx ? (lastPx / bAvgPx - 1) * 100 : null;
    document.getElementById('smmInsAna2').innerHTML = '<h5>Kualitas timing ' + tip('Seberapa tepat waktu orang dalam bertransaksi: rata-rata perubahan harga 1, 3, dan 6 bulan setelah beli, dan 1 bulan setelah jual (negatif = jual sebelum harga turun). Harga rata-rata beli dibanding harga terakhir.') + '</h5><div class="smm-ana">' +
      '<span>Rata-rata 1 bln setelah beli</span><span class="' + signCls(avg1) + '">' + (avg1 == null ? '-' : fmtPct(avg1)) + '</span>' +
      '<span>Rata-rata 3 bln setelah beli</span><span class="' + signCls(avg3) + '">' + (avg3 == null ? '-' : fmtPct(avg3)) + '</span>' +
      '<span>Rata-rata 6 bln setelah beli</span><span class="' + signCls(avg6) + '">' + (avg6 == null ? '-' : fmtPct(avg6)) + '</span>' +
      '<span>Rata-rata 1 bln setelah jual</span><span class="' + signCls(sAvg1 == null ? 0 : -sAvg1) + '">' + (sAvg1 == null ? '-' : fmtPct(sAvg1)) + '</span>' +
      '<span>Harga rata-rata beli</span><span>' + (bAvgPx ? nf(bAvgPx) + ' <small class="' + signCls(vsAvg) + '">(' + fmtPct(vsAvg) + ')</small>' : '-') + '</span>' +
      '<span>Beli naik 1 bln kemudian</span><span>' + (rec[1].pct == null ? '-' : nf(rec[1].pct) + '%') + '</span>' +
      '<span>Jual sebelum harga turun</span><span>' + (sFallPct == null ? '-' : nf(sFallPct) + '%') + '</span>' +
      '<span>Beli terbaik</span><span class="' + (best ? signCls(best.r) : '') + '">' + (best ? fmtDate(best.t.date) + ' · ' + fmtPct(best.r) : '-') + '</span>' +
      '<span>Beli terburuk (3 bln)</span><span class="' + (worst ? signCls(worst.r) : '') + '">' + (worst ? fmtDate(worst.t.date) + ' · ' + fmtPct(worst.r) : '-') + '</span>' +
      '</div><div class="smm-ins-foot" style="font-size:11px;color:var(--text3);line-height:1.5">Return dihitung dari harga transaksi sampai harga penutupan 1 minggu / 1, 3, 6, 12 bulan kemudian. Setelah jual: negatif = harga turun (jual tepat waktu). Harga rata-rata beli dibanding harga terakhir.</div>';

    // Pemegang (orang dalam)
    var y1 = g.nP - 252;
    document.getElementById('smmInsHolders').innerHTML = '<h5>Orang dalam <small>' + g.insiders.length + ' orang · klik untuk filter</small> ' + tip('Daftar orang dalam yang pernah melapor, jabatannya, porsi kepemilikannya, dan net beli dikurangi jual 12 bulan terakhir. Ketuk nama untuk memfilter grafik dan tabel; ketuk lagi untuk melepas filter.') + '</h5>' + '<div class="smm-ins-list">' +
      g.insiders.map(function (p) {
        var net = g.trades.filter(function (t) { return t.name === p.name && t.idx >= y1; }).reduce(function (a, t) { return a + (t.action === 'BUY' ? t.value : -t.value); }, 0);
        return '<div class="smm-rrow' + (S.insName === p.name ? ' on' : '') + '" style="grid-template-columns:1fr auto;padding:6px" data-act="insname" data-v="' + esc(p.name) + '">' +
          '<span><span class="nm" style="color:var(--accent);font-weight:700">' + esc(p.name) + '</span><span class="smm-role">' + esc(p.role) + '</span><span class="sm" style="display:block;font-size:11px;color:var(--text3)">Kepemilikan ' + nf(p.pct != null ? p.pct : p.hold / g.sharesOut * 100, 2) + '%</span></span>' +
          '<span class="n ' + signCls(net) + '" data-smm-tip="Net beli − jual 12 bulan terakhir">' + (net ? fmtVal(net, true) : '-') + '</span></div>';
      }).join('') + '</div>';
    var insPct = g.insiders.reduce(function (a2, p) { return a2 + (p.pct != null ? p.pct : p.hold / g.sharesOut * 100); }, 0);
    document.getElementById('smmInsHolders').innerHTML += '<div class="smm-ana smm-ins-foot">' +
      '<span>Total kepemilikan orang dalam</span><span>' + nf(insPct, 2) + '%</span>' +
      '<span>Jumlah orang dalam</span><span>' + g.insiders.length + '</span></div>';

    // Ringkasan atas halaman Insider
    var ins = insiderStats(g, g.nP - 126);
    var allT = g.trades, lastT = allT[allT.length - 1];
    var k = ins.nb + ins.ns === 0 ? 'n' : ins.net > 0 ? 'a' : 'd';
    var head = k === 'n' ? 'Belum ada transaksi' : k === 'a' ? 'Orang dalam MEMBELI' : 'Orang dalam MENJUAL';
    var v = k === 'n' ? 'Dalam 6 bulan terakhir tidak ada transaksi orang dalam yang dilaporkan.' :
      'Dalam 6 bulan terakhir: beli <b class="smm-up">' + ins.nb + 'x (' + fmtVal(ins.buy, true) + ')</b>, jual <b class="smm-dn">' + ins.ns + 'x (' + fmtVal(ins.sell, true) + ')</b>.';
    var r1 = rec[1];
    document.getElementById('smmInsSum').innerHTML =
      '<div class="smm-card smm-verdict k-' + (k === 'a' ? 'a' : k === 'd' ? 'd' : 'n') + '"><div>' +
        '<h4>Sinyal orang dalam · ' + esc(S.code) + ' · 6 bulan ' + tip('Arah transaksi orang dalam 6 bulan terakhir: MEMBELI bila nilai beli lebih besar dari jual, MENJUAL bila sebaliknya.') + '</h4>' +
        '<div class="big ' + signCls(ins.net) + '">' + head + '</div>' +
        '<p>' + v + '</p></div></div>' +
      '<div class="smm-card smm-kpi"><h4>Net 6 bulan ' + tip('Total nilai beli dikurangi jual orang dalam dalam 6 bulan terakhir.') + '</h4><div class="v ' + signCls(ins.net) + '">' + fmtVal(ins.net, true) + '</div><p>Nilai beli dikurangi jual.</p></div>' +
      '<div class="smm-card smm-kpi"><h4>Ketepatan beli ' + tip('Persentase pembelian orang dalam yang harganya lebih tinggi 1 bulan kemudian.') + '</h4><div class="v ' + (r1.pct == null ? '' : r1.pct >= 50 ? 'smm-up' : 'smm-dn') + '">' + (r1.pct == null ? '-' : nf(r1.pct) + '%') + '</div><p>Pembelian yang naik 1 bulan kemudian' + (r1.n ? ' (' + r1.ok + ' dari ' + r1.n + ')' : '') + '.</p></div>' +
      '<div class="smm-card smm-kpi"><h4>Transaksi terakhir ' + tip('Laporan transaksi orang dalam paling baru: tanggal, beli atau jual, nilai, dan nama pelapor.') + '</h4><div class="v" style="font-size:18px">' + (lastT ? fmtDate(lastT.date) : '-') + '</div>' +
        (lastT ? '<p><span class="smm-act ' + lastT.action + '">' + (lastT.action === 'BUY' ? 'BELI' : 'JUAL') + '</span> ' + fmtVal(lastT.value, true) + ' oleh <b>' + esc(lastT.name) + '</b></p>' : '') + '</div>';
    document.getElementById('smmInsSub').textContent = '· ' + S.code + ' · ' + g.trades.length + ' laporan';
    document.getElementById('smmInsTag').innerHTML = S.insName ? '<span class="smm-ftag" data-act="insclear">' + esc(S.insName) + ' ×</span>' : '';
  }

  function renderInsTable() {
    if (!G().hasInsider || !G().nP) return;
    var g = G(), full = insFiltered(g).slice().sort(function (a, b) { return b.idx - a.idx; });
    var list = S.insAll ? full : full.slice(0, 10);
    var more = document.getElementById('smmInsMore');
    if (more) { more.style.display = full.length > 10 ? '' : 'none'; more.textContent = S.insAll ? 'Tampilkan 10 terbaru' : 'Lihat semua (' + full.length + ' transaksi)'; }
    var html = '<thead><tr><th>Tanggal</th><th>Nama</th><th>Aksi<span class="sm" style="font-family:inherit">Est. nilai</span></th><th class="num">Perubahan<span class="sm">Lembar</span></th><th class="num">Sebelum<span class="sm">Lembar</span></th><th></th><th class="num">Sesudah<span class="sm">Lembar</span></th><th class="num">Harga</th><th>Broker</th><th>Tipe</th><th>Tujuan</th><th>Sumber</th></tr></thead><tbody>';
    if (!list.length) html += '<tr><td colspan="12" style="text-align:center;color:var(--text3);padding:20px">Tidak ada transaksi untuk filter ini.</td></tr>';
    list.forEach(function (t) {
      var key = t.date + '|' + t.name;
      var dPct = t.curPct - t.prevPct;
      html += '<tr data-act="insrow" data-v="' + t.idx + '" data-k="' + esc(key) + '"' + (S.insHl === key ? ' class="hl"' : '') + '>' +
        '<td>' + fmtDate(t.date) + '</td>' +
        '<td><span class="nm" data-act="person" role="button" title="Lihat semua transaksi nama ini" data-v="' + esc(t.name) + '">' + esc(t.name) + '</span><span class="smm-role">' + esc(t.role) + '</span></td>' +
        '<td><span class="smm-act ' + t.action + '">' + (t.action === 'BUY' ? 'BELI' : 'JUAL') + '</span><span class="sm ' + (t.action === 'BUY' ? 'smm-up' : 'smm-dn') + '">' + fmtVal(t.value, true) + '</span></td>' +
        '<td class="num ' + (t.action === 'BUY' ? 'smm-up' : 'smm-dn') + '">' + (dPct >= 0 ? '↗ ' : '↘ ') + nf(Math.abs(dPct), 4) + '%<span class="sm">' + nf(t.shares) + '</span></td>' +
        '<td class="num">' + nf(t.prevPct, 2) + '%<span class="sm">' + nf(t.prev) + '</span></td>' +
        '<td style="color:var(--text3)">→</td>' +
        '<td class="num ' + (t.action === 'BUY' ? 'smm-up' : 'smm-dn') + '">' + nf(t.curPct, 2) + '%<span class="sm">' + nf(t.cur) + '</span></td>' +
        '<td class="num">' + nf(t.price) + '</td>' +
        '<td>' + (t.broker === '-' ? '-' : '<span class="bk">' + esc(t.broker) + '</span>') + '</td>' +
        '<td><span style="color:var(--accent);font-weight:700" data-smm-tip="' + (t.type === 'D' ? 'Domestik' : 'Asing') + '">' + t.type + '</span></td>' +
        '<td>' + esc(t.tujuan) + '</td>' +
        '<td><span class="smm-src">' + t.src + '</span></td></tr>';
    });
    html += '</tbody>';
    document.getElementById('smmInsTbl').innerHTML = html;

    // Versi kartu untuk HP (tabel 12 kolom terlalu lebar)
    var cards = list.length ? '' : '<div class="smm-desc" style="text-align:center;padding:16px">Tidak ada transaksi untuk filter ini.</div>';
    list.forEach(function (t) {
      var key = t.date + '|' + t.name, buy = t.action === 'BUY';
      cards += '<div class="smm-icard' + (S.insHl === key ? ' hl' : '') + '" data-act="insrow" data-v="' + t.idx + '" data-k="' + esc(key) + '">' +
        '<div class="r1"><span class="smm-act ' + t.action + '">' + (buy ? '▲ BELI' : '▼ JUAL') + '</span><b class="' + (buy ? 'smm-up' : 'smm-dn') + '">' + fmtVal(t.value, true) + '</b><span class="d">' + fmtDate(t.date) + '</span></div>' +
        '<div class="r2"><span class="nm" data-act="person" role="button" data-v="' + esc(t.name) + '">' + esc(t.name) + '</span><span class="smm-role">' + esc(t.role) + '</span></div>' +
        '<div class="r3"><span>' + nf(t.shares) + ' lembar @ ' + nf(t.price) + '</span><span>' + nf(t.prevPct, 2) + '% → <b class="' + (buy ? 'smm-up' : 'smm-dn') + '">' + nf(t.curPct, 2) + '%</b></span></div>' +
        '<div class="r4"><span class="smm-src">' + t.src + '</span>' + (t.broker !== '-' ? '<span class="smm-src">Broker ' + esc(t.broker) + '</span>' : '') + (t.tujuan !== '-' ? '<span class="smm-src">' + esc(t.tujuan) + '</span>' : '') + '</div>' +
      '</div>';
    });
    document.getElementById('smmInsCards').innerHTML = cards;
  }

  function renderInsider() {
    if (S.sub !== 'insider') { _dirty.insider = true; return; }
    _dirty.insider = false;
    renderPersonProfile();
    var g = G(), empty = !g.hasInsider || !g.nP;
    document.getElementById('smmPgInsider').classList.toggle('is-empty', empty);
    if (empty) { if (insChart) { try { insChart.remove(); } catch (_) {} insChart = null; } return; }
    renderInsSide(); renderInsTable(); buildInsChart();
  }

  // ─────────────────────────── Kepemilikan (halaman 3) ───────────────────────────
  var HO_COLORS = ['#7c3aed', '#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#14b8a6', '#ef4444', '#84cc16', '#06b6d4', '#a855f7', '#f97316', '#22c55e'];
  function compStats(c) {
    var L = 0, F = 0;
    CATS.forEach(function (k) { L += c.local[k.k] || 0; F += c.foreign[k.k] || 0; });
    var ret = (c.local.ID || 0) + (c.foreign.ID || 0), sl = L + F;
    return { local: L, foreign: F, scripless: sl, scrip: c.scrip || 0, fPct: sl ? F / sl * 100 : 0, lPct: sl ? L / sl * 100 : 0, retail: ret, retPct: sl ? ret / sl * 100 : 0 };
  }
  function sideCats(c, side) {
    var out = {}, tot = 0;
    CATS.forEach(function (k) {
      var v = (side !== 'foreign' ? (c.local[k.k] || 0) : 0) + (side !== 'local' ? (c.foreign[k.k] || 0) : 0);
      out[k.k] = v; tot += v;
    });
    return { cats: out, total: tot };
  }
  function ppTxt(v, dec) {
    if (!isFinite(v) || Math.abs(v) < Math.pow(10, -(dec == null ? 2 : dec)) / 2) return '<span class="smm-mute">0</span>';
    return '<span class="' + signCls(v) + '">' + (v > 0 ? '▲ ' : '▼ ') + nf(Math.abs(v), dec == null ? 2 : dec) + '%</span>';
  }
  function pctTxt(v) { return v > 0 && v < 0.0001 ? '<0,0001%' : nf(v, v < 0.01 && v > 0 ? 4 : 2) + '%'; }
  function personBtn(name, extra) { return '<button class="smm-name" data-act="person" data-v="' + esc(name) + '">' + esc(name) + '</button>' + (extra || ''); }
  function spark(vals, w, h) {
    if (!vals.length) return '';
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), rg = mx - mn || 1;
    var pts = vals.map(function (v, i) { return (vals.length === 1 ? w / 2 : i / (vals.length - 1) * w).toFixed(1) + ',' + (h - 2 - (v - mn) / rg * (h - 4)).toFixed(1); }).join(' ');
    var up = vals[vals.length - 1] >= vals[0];
    return '<svg class="smm-spark" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '"><polyline points="' + pts + '" fill="none" stroke="' + (mx === mn ? 'var(--text3)' : up ? 'var(--green)' : 'var(--red)') + '" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  }

  function renderHolder() {
    if (S.sub !== 'holder') { _dirty.holder = true; return; }
    _dirty.holder = false;
    var H = getHolder(S.code), pg = document.getElementById('smmPgHolder');
    var empty = !H || (!H.months.length && !H.holders.length && !H.count.length);
    pg.classList.toggle('is-empty', empty);
    if (empty) return;
    if (!S.hoMonth || H.months.indexOf(S.hoMonth) < 0) S.hoMonth = H.months[H.months.length - 1] || null;
    renderHoSum(H); renderHoMove(H); renderHoComp(H); renderHoChart(H); renderHoHolders(H); renderHoCount(H); renderHoProfile(H);
    watchHoCols();
  }
  // Kartu Kepemilikan dibagi ke dua kolom menurut tinggi aslinya: tiap kartu masuk ke kolom yang
  // sedang lebih pendek (urutan tetap). Kalau selisih akhir kecil, kartu terakhir kolom pendek
  // dipanjangkan agar dasar kedua kolom rata. Di layar sempit (satu kolom) urutan CSS yang berlaku.
  var HO_ORDER = ['smmHoCompCard', 'smmHoChartCard', 'smmHoHoldersCard', 'smmHoCountCard', 'smmHoCompany', 'smmHoBoard'];
  var _hoRO = null, _hoRaf = 0;
  function balanceHoCols() {
    var wrap = root && root.querySelector('.smm-hocols'); if (!wrap) return;
    var cols = wrap.querySelectorAll('.smm-hocol'); if (cols.length !== 2) return;
    var cards = HO_ORDER.map(function (id) { return document.getElementById(id); }).filter(Boolean);
    cards.forEach(function (c) { c.classList.remove('smm-fill'); });
    if (getComputedStyle(wrap).display !== 'grid') return;
    // Coba semua pembagian (6 kartu = 64 kombinasi), urutan dalam kolom tetap; ambil selisih terkecil.
    var gap = 16, vis = cards.filter(function (c) { return c.offsetHeight; }), hs = vis.map(function (c) { return c.offsetHeight + gap; });
    var best = null, bestD = Infinity, h = [0, 0];
    for (var m = 0; m < (1 << vis.length); m++) {
      if (vis.length && (m & 1)) continue;                // kartu pertama selalu di kiri
      var a = 0, b = 0;
      for (var i = 0; i < vis.length; i++) { if (m & (1 << i)) b += hs[i]; else a += hs[i]; }
      if (Math.abs(a - b) < bestD - 0.5) { bestD = Math.abs(a - b); best = m; h = [a, b]; }
    }
    var plan = [[], []];
    vis.forEach(function (c, i) { plan[(best >> i) & 1].push(c); });
    plan.forEach(function (list, k) {
      list.forEach(function (c, i) { if (cols[k].children[i] !== c) cols[k].insertBefore(c, cols[k].children[i] || null); });
    });
    var short = h[0] <= h[1] ? 0 : 1, diff = Math.abs(h[0] - h[1]);
    if (diff > 0 && diff < 160 && plan[short].length) plan[short][plan[short].length - 1].classList.add('smm-fill');
  }
  function watchHoCols() {
    var go = function () { cancelAnimationFrame(_hoRaf); _hoRaf = requestAnimationFrame(balanceHoCols); };
    if (!_hoRO && window.ResizeObserver) {
      _hoRO = new ResizeObserver(go);
      HO_ORDER.forEach(function (id) { var c = document.getElementById(id); if (c) _hoRO.observe(c); });
      var w = root.querySelector('.smm-hocols'); if (w) _hoRO.observe(w);
    }
    go();
  }

  // ─────────────────────────── Kepemilikan: helper visual ───────────────────────────
  // Grafik garis/area kecil (SVG). pts = [{ l: label, v: nilai, tip: teks }]. Skala diperbesar ke
  // rentang data (bukan 0-100) supaya perubahan kecil terlihat.
  function hoLine(pts, o) {
    o = o || {};
    var W = o.w || 520, Hh = o.h || 150, P = { l: 8, r: o.yw || 54, t: 12, b: o.xl === false ? 6 : 20 };
    if (!pts.length) return '';
    var vs = pts.map(function (p) { return p.v; }), mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs);
    var pad = (mx - mn) * 0.18 || Math.abs(mx) * 0.02 || 1; mn -= pad; mx += pad;
    var iw = W - P.l - P.r, ih = Hh - P.t - P.b, n = pts.length;
    function X(i) { return P.l + (n === 1 ? iw / 2 : i / (n - 1) * iw); }
    function Y(v) { return P.t + (1 - (v - mn) / (mx - mn)) * ih; }
    var col = o.color || 'var(--accent)', id = 'g' + Math.random().toString(36).slice(2, 8);
    var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.v).toFixed(1); }).join(' ');
    var area = line + ' L' + X(n - 1).toFixed(1) + ' ' + (P.t + ih) + ' L' + X(0).toFixed(1) + ' ' + (P.t + ih) + ' Z';
    var grid = '', fmt = o.fmt || function (v) { return nf(v, 2); };
    var ly = Y(pts[pts.length - 1].v);
    for (var g = 0; g <= 2; g++) { var gv = mn + (mx - mn) * (g / 2), gy = Y(gv); if (Math.abs(gy - (ly - 7)) < 13) { grid += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '" class="gl"/>'; continue; } grid += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '" class="gl"/><text x="' + (W - P.r + 6) + '" y="' + (gy + 3.5).toFixed(1) + '" class="yl">' + esc(fmt(gv)) + '</text>'; }
    var xl = '';
    if (o.xl !== false) [0, Math.floor((n - 1) / 2), n - 1].filter(function (v, i, a) { return a.indexOf(v) === i; }).forEach(function (i) {
      xl += '<text x="' + X(i).toFixed(1) + '" y="' + (Hh - 4) + '" class="xl" text-anchor="' + (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') + '">' + esc(pts[i].l) + '</text>';
    });
    var hit = pts.map(function (p, i) {
      var x0 = i ? (X(i - 1) + X(i)) / 2 : P.l, x1 = i < n - 1 ? (X(i) + X(i + 1)) / 2 : W - P.r;
      return '<rect x="' + x0.toFixed(1) + '" y="' + P.t + '" width="' + Math.max(1, x1 - x0).toFixed(1) + '" height="' + ih + '" fill="transparent" data-smm-tip="' + esc(p.tip || (p.l + ': ' + fmt(p.v))) + '"/>';
    }).join('');
    var lp = pts[n - 1];
    return '<svg class="smm-hl" viewBox="0 0 ' + W + ' ' + Hh + '" role="img">' +
      '<defs><linearGradient id="' + id + '" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + col + '" stop-opacity=".35"/><stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient></defs>' +
      grid + '<path d="' + area + '" fill="url(#' + id + ')"/><path d="' + line + '" fill="none" stroke="' + col + '" stroke-width="2.2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
      pts.map(function (p, i) { return '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p.v).toFixed(1) + '" r="' + (i === n - 1 ? 4 : 2.4) + '" fill="' + (i === n - 1 ? col : 'var(--card)') + '" stroke="' + col + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/>'; }).join('') +
      '<text x="' + (W - P.r + 6) + '" y="' + (Y(lp.v) - 7).toFixed(1) + '" class="lv" style="fill:' + col + '">' + esc(fmt(lp.v)) + '</text>' +
      xl + hit + '</svg>';
  }
  // Batang perubahan (positif ke atas hijau, negatif ke bawah merah) di sekitar garis nol.
  function hoDeltas(ds, tips, h) {
    var mx = Math.max.apply(null, ds.map(function (d) { return Math.abs(d); })) || 1;
    return '<div class="smm-hd" style="height:' + (h || 54) + 'px">' + ds.map(function (d, i) {
      var p = Math.abs(d) / mx * 50;
      return '<span data-smm-tip="' + esc(tips[i]) + '"><i class="' + (d > 0 ? 'u' : d < 0 ? 'd' : 'z') + '" style="height:' + Math.max(d ? 3 : 1, p).toFixed(1) + '%"></i></span>';
    }).join('') + '</div>';
  }
  function hoDonut(segs, size, center, sub) {
    var R = 42, C = 2 * Math.PI * R, tot = segs.reduce(function (a, s) { return a + s.v; }, 0) || 1, off = 0;
    var arcs = segs.map(function (s) {
      var len = s.v / tot * C, a = '<circle r="' + R + '" cx="50" cy="50" fill="none" stroke="' + s.c + '" stroke-width="14" stroke-dasharray="' + Math.max(0, len - 0.6).toFixed(2) + ' ' + C.toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" data-smm-tip="' + esc(s.l + ': ' + nf(s.v / tot * 100, 2) + '%') + '"/>';
      off += len; return a;
    }).join('');
    return '<svg class="smm-donut" viewBox="0 0 100 100" width="' + size + '" height="' + size + '"><g transform="rotate(-90 50 50)"><circle r="' + R + '" cx="50" cy="50" fill="none" stroke="var(--bg3)" stroke-width="14"/>' + arcs + '</g>' +
      '<text x="50" y="48" text-anchor="middle" class="c1">' + esc(center) + '</text><text x="50" y="62" text-anchor="middle" class="c2">' + esc(sub || '') + '</text></svg>';
  }
  function hoRing(pct, col) {
    var R = 15, C = 2 * Math.PI * R, v = clamp(pct, 0, 100) / 100 * C;
    return '<svg class="smm-ring" viewBox="0 0 40 40" width="40" height="40"><circle r="' + R + '" cx="20" cy="20" fill="none" stroke="var(--bg3)" stroke-width="5"/>' +
      '<circle r="' + R + '" cx="20" cy="20" fill="none" stroke="' + (col || 'var(--accent)') + '" stroke-width="5" stroke-linecap="round" stroke-dasharray="' + v.toFixed(2) + ' ' + C.toFixed(2) + '" transform="rotate(-90 20 20)"/></svg>';
  }
  function hoPill(d, dec, unit) {
    dec = dec == null ? 2 : dec;
    if (d == null || !isFinite(d)) return '<span class="smm-pill n">baru</span>';
    if (Math.abs(d) < Math.pow(10, -dec) / 2) return '<span class="smm-pill n">tetap</span>';
    return '<span class="smm-pill ' + (d > 0 ? 'u' : 'd') + '">' + (d > 0 ? '▲ ' : '▼ ') + nf(Math.abs(d), dec) + (unit == null ? '%' : unit) + '</span>';
  }
  function initials(n) { var w = String(n || '').replace(/^(PT|BAPAK|IBU)\s+/i, '').split(/\s+/).filter(Boolean); return ((w[0] || '?').charAt(0) + (w[1] ? w[1].charAt(0) : '')).toUpperCase(); }
  function hoIsPublic(n) { return /^MASYARAKAT|^SAHAM TREASURY|^TREASURY/i.test(n); }

  function renderHoSum(H) {
    var m = H.months, last = m[m.length - 1], m3 = m[Math.max(0, m.length - 4)];
    var c1 = last && H.comp[last] ? compStats(H.comp[last]) : null, c3 = m3 && H.comp[m3] ? compStats(H.comp[m3]) : null;
    var cn = H.count, cl = cn[cn.length - 1], cp = cn[cn.length - 2], c3n = cn[Math.max(0, cn.length - 4)];
    var cChg3 = cl && c3n ? (cl.count / c3n.count - 1) * 100 : 0;
    var retD = c1 && c3 ? c1.retPct - c3.retPct : 0, fD = c1 && c3 ? c1.fPct - c3.fPct : 0;
    var big = last && H.mv[last] ? H.mv[last].reduce(function (a, x) { return a + x.pct; }, 0) : 0;
    var ff = H.profile && H.profile.freeFloat != null ? H.profile.freeFloat : Math.max(0, 100 - big);
    var k, head, desc, ico;
    if (cChg3 < -2 && retD <= 0.05) { k = 'a'; ico = '🧲'; head = 'Saham sedang dikumpulkan'; desc = 'Jumlah pemegang turun ' + nf(Math.abs(cChg3), 1) + '% dalam 3 bulan dan porsi ritel tidak naik. Barang berpindah dari banyak tangan kecil ke lebih sedikit pemain besar.'; }
    else if (cChg3 > 2 && retD >= -0.05) { k = 'd'; ico = '📤'; head = 'Saham menyebar ke ritel'; desc = 'Jumlah pemegang naik ' + nf(cChg3, 1) + '% dalam 3 bulan dan porsi ritel ikut naik. Waspada distribusi dari pemain besar ke ritel.'; }
    else { k = 'n'; ico = '⚖️'; head = 'Kepemilikan relatif stabil'; desc = 'Belum ada perpindahan besar antara ritel dan pemain besar dalam 3 bulan terakhir.'; }
    function chk(v, good) { return v === 0 || Math.abs(v) < 0.05 ? ['n', '➖'] : (good ? ['g', '✓'] : ['b', '!']); }
    var facts = [];
    if (c1) { var a1 = chk(fD, fD > 0); facts.push('<li class="' + a1[0] + '"><i>' + a1[1] + '</i><span>Asing</span><b>' + nf(c1.fPct, 2) + '%</b>' + hoPill(fD) + '</li>'); }
    if (c1) { var a2 = chk(retD, retD < 0); facts.push('<li class="' + a2[0] + '"><i>' + a2[1] + '</i><span>Ritel</span><b>' + nf(c1.retPct, 2) + '%</b>' + hoPill(retD) + '</li>'); }
    if (cl) { var a3 = chk(cChg3, cChg3 < 0); facts.push('<li class="' + a3[0] + '"><i>' + a3[1] + '</i><span>Pemegang</span><b>' + nf(cl.count) + '</b>' + hoPill(cChg3, 1, '%') + '</li>'); }
    var fSeries = m.slice(-12).filter(function (x) { return H.comp[x]; }).map(function (x) { return compStats(H.comp[x]).fPct; });
    var cSeries = cn.slice(-12).map(function (x) { return x.count; });
    document.getElementById('smmHoSum').innerHTML =
      '<div class="smm-card smm-verdict smm-hov k-' + k + '"><div class="smm-hov-ico">' + ico + '</div><div class="smm-hov-b"><h4>Sinyal kepemilikan · ' + esc(S.code) + (last ? ' · ' + monthLabel(last, true) : '') + '</h4>' +
        '<div class="big">' + head + '</div><p>' + desc + '</p><ul class="smm-hof">' + facts.join('') + '</ul><small class="smm-mute">Perubahan dibanding 3 bulan lalu.</small></div>' +
        '<span style="position:absolute;top:10px;right:10px">' + tip('Kesimpulan dari data KSEI bulanan, dibanding 3 bulan lalu. Jumlah pemegang turun dan porsi ritel turun = saham dikumpulkan (akumulasi). Jumlah pemegang naik dan porsi ritel naik = saham dibagikan ke ritel (distribusi). Selain itu dianggap netral.') + '</span></div>' +
      '<div class="smm-card smm-kpi smm-hok"><h4>🌏 Kepemilikan asing ' + tip('Porsi saham scripless yang dipegang investor asing pada akhir bulan terbaru (KSEI), dan perubahannya.') + '</h4>' +
        '<div class="v">' + (c1 ? nf(c1.fPct, 2) + '%' : '-') + '</div>' + (c1 ? hoPill(fD) + ' <small class="smm-mute">3 bln</small>' : '') +
        '<div class="sp">' + spark(fSeries, 140, 30) + '</div><p>' + (c1 ? 'Lokal ' + nf(c1.lPct, 2) + '%. Garis = tren 12 bulan.' : 'Belum ada data komposisi.') + '</p></div>' +
      '<div class="smm-card smm-kpi smm-hok"><h4>👥 Jumlah pemegang ' + tip('Jumlah investor yang memegang saham ini pada akhir bulan terbaru, dan perubahannya. Turun = saham terkumpul di lebih sedikit tangan.') + '</h4>' +
        '<div class="v">' + (cl ? nf(cl.count) : '-') + '</div>' + (cl && cp ? hoPill(cl.count - cp.count, 0, '') + ' <small class="smm-mute">dari bulan lalu</small>' : '') +
        '<div class="sp">' + spark(cSeries, 140, 30) + '</div><p>' + (cl ? fmtPct(cChg3) + ' dalam 3 bulan.' : '') + '</p></div>' +
      '<div class="smm-card smm-kpi smm-hok"><h4>🎯 Konsentrasi ' + tip('Total porsi pemegang di atas 1%. Free float = porsi yang beredar bebas di publik. Konsentrasi tinggi dan free float kecil membuat harga lebih mudah digerakkan.') + '</h4>' +
        '<div class="smm-hok-r">' + hoRing(big, '#7c3aed') + '<div><div class="v">' + nf(big, 2) + '%</div><small class="smm-mute">dipegang pemegang &gt;1%</small></div></div>' +
        '<div class="smm-hok-r">' + hoRing(ff, '#10b981') + '<div><div class="v sm">' + nf(ff, 2) + '%</div><small class="smm-mute">free float (publik)</small></div></div></div>';
  }

  function monthChips(H, act) {
    return H.months.slice(-12).map(function (m) {
      return '<button data-act="' + act + '" data-v="' + m + '" class="' + (m === S.hoMonth ? 'on' : '') + '">' + monthLabel(m) + '</button>';
    }).join('');
  }

  function renderHoMove(H) {
    var m = S.hoMonth, i = H.months.indexOf(m), pm = i > 0 ? H.months[i - 1] : null;
    var cur = (H.mv[m] || []).slice().sort(function (a, b) { return b.pct - a.pct; });
    var prev = {}; (pm ? H.mv[pm] || [] : []).forEach(function (x) { prev[x.name] = x; });
    var curNames = {}; cur.forEach(function (x) { curNames[x.name] = 1; });
    var gone = pm ? (H.mv[pm] || []).filter(function (x) { return !curNames[x.name]; }) : [];
    var px = H.price || 0, up = 0, dn = 0, nw = 0, tot = { pct: 0, val: 0, sh: 0, sl: 0, sc: 0 };
    var maxP = cur.length ? cur[0].pct : 1;
    var bar = '', left = 100, legend = '';
    cur.forEach(function (x, k) {
      var c = HO_COLORS[k % HO_COLORS.length]; left -= x.pct;
      bar += '<i style="width:' + x.pct.toFixed(3) + '%;background:' + c + '" data-smm-tip="' + esc(x.name + ': ' + nf(x.pct, 2) + '%') + '"></i>';
      if (k < 6) legend += '<span><i style="background:' + c + '"></i>' + esc(x.name.length > 26 ? x.name.slice(0, 24) + '…' : x.name) + ' <b>' + nf(x.pct, 1) + '%</b></span>';
    });
    if (left > 0) { bar += '<i style="width:' + left.toFixed(3) + '%;background:var(--bg4)" data-smm-tip="' + esc('Publik & pemegang < 1%: ' + nf(left, 2) + '%') + '"></i>'; legend += '<span><i style="background:var(--bg4)"></i>Publik &amp; &lt;1% <b>' + nf(left, 1) + '%</b></span>'; }
    var rows = cur.map(function (x, k) {
      var p = prev[x.name], d = p ? x.pct - p.pct : null, dSl = p ? x.scripless - p.scripless : 0, c = HO_COLORS[k % HO_COLORS.length];
      if (!p && pm) nw++; else if (d > 0.0005) up++; else if (d < -0.0005) dn++;
      var hist = H.months.slice(-12).map(function (mm) { var r = (H.mv[mm] || []).filter(function (y) { return y.name === x.name; })[0]; return r ? r.pct : 0; });
      var val = x.shares * px;
      tot.pct += x.pct; tot.val += val; tot.sh += x.shares; tot.sl += x.scripless; tot.sc += x.scrip;
      return '<div class="smm-hm' + (d != null && d > 0.0005 ? ' up' : d != null && d < -0.0005 ? ' dn' : '') + '" style="--c:' + c + '">' +
        '<span class="rk">' + (k + 1) + '</span>' +
        '<div class="mn"><div class="t">' + personBtn(x.name) + (!p && pm ? ' <span class="smm-new">BARU</span>' : '') + ' <span class="smm-tag">' + esc(x.type) + '</span></div>' +
          '<div class="pb"><i style="width:' + (x.pct / maxP * 100).toFixed(2) + '%"></i></div>' +
          '<div class="mt"><span>' + nf(x.shares) + ' lembar</span>' + (px ? '<span>≈ ' + fmtVal(val, true) + '</span>' : '') +
            '<span><b class="smm-scl" data-act="scripinfo" role="button" tabindex="0" data-smm-tip="Saham elektronik di KSEI. Ketuk untuk penjelasan.">Scripless</b> ' + nf(x.scripless) + (p && dSl ? ' <em class="' + signCls(dSl) + '">' + (dSl > 0 ? '+' : '−') + nf(Math.abs(dSl)) + '</em>' : '') + '</span>' +
            '<span><b class="smm-scl" data-act="scripinfo" role="button" tabindex="0" data-smm-tip="Saham warkat (sertifikat kertas). Ketuk untuk penjelasan.">Scrip</b> ' + nf(x.scrip) + '</span></div></div>' +
        '<div class="pc"><b>' + nf(x.pct, 2) + '%</b>' + (pm ? hoPill(d) : '') + (p && Math.abs(d) > 0.0005 ? '<small>dari ' + nf(p.pct, 2) + '%</small>' : '') + '</div>' +
        '<div class="sk">' + spark(hist, 92, 30) + '<small>12 bln</small></div></div>';
    }).join('');
    var goneRows = gone.map(function (x) {
      return '<div class="smm-hm gone" style="--c:var(--text3)"><span class="rk">×</span><div class="mn"><div class="t">' + personBtn(x.name) + ' <span class="smm-tag">' + esc(x.type) + '</span></div><div class="mt"><span>Bulan lalu ' + nf(x.shares) + ' lembar</span></div></div>' +
        '<div class="pc"><b>&lt;1%</b><span class="smm-pill d">keluar daftar</span><small>dari ' + nf(x.pct, 2) + '%</small></div><div class="sk"></div></div>';
    }).join('');
    var chips = m ? '<div class="smm-hchips">' +
      '<span class="c u">▲ ' + up + ' menambah</span><span class="c d">▼ ' + dn + ' mengurangi</span>' +
      (nw ? '<span class="c p">＋ ' + nw + ' masuk daftar</span>' : '') + (gone.length ? '<span class="c x">× ' + gone.length + ' keluar daftar</span>' : '') +
      '<span class="c n">Bulan ' + monthLabel(m, true) + (pm ? ' vs ' + monthLabel(pm, true) : '') + '</span>' +
      '<span class="c i" data-act="scripinfo" role="button" tabindex="0">ⓘ Apa itu Scripless &amp; Scrip?</span></div>' : '';
    _hoScrip = { code: S.code, month: m, sl: tot.sl, sc: tot.sc, sh: tot.sh };
    document.getElementById('smmHoMoveMonths').innerHTML = monthChips(H, 'homonth');
    document.getElementById('smmHoMoveSub').textContent = '· ' + S.code + ' · update ' + fmtDate(H.updated || lastDay(m || H.months[0]));
    document.getElementById('smmHoBar').innerHTML = bar;
    document.getElementById('smmHoMoveTxt').innerHTML = (legend ? '<div class="smm-hleg">' + legend + '</div>' : '') + chips;
    document.getElementById('smmHoMoveTbl').innerHTML = cur.length ?
      '<div class="smm-hms">' + rows + goneRows + '</div>' +
      '<div class="smm-htot"><b>TOTAL pemegang &gt;1%</b><span><b>' + nf(tot.pct, 2) + '%</b></span>' + (px ? '<span>≈ ' + fmtVal(tot.val, true) + '</span>' : '') +
        '<span>' + fmtLot(tot.sh) + ' lembar</span><span><b class="smm-scl" data-act="scripinfo" role="button" tabindex="0">Scripless</b> ' + fmtLot(tot.sl) + '</span><span><b class="smm-scl" data-act="scripinfo" role="button" tabindex="0">Scrip</b> ' + fmtLot(tot.sc) + '</span></div>'
      : '<div class="smm-desc" style="text-align:center;padding:16px">Belum ada data pemegang &gt;1% bulan ini.</div>';
  }

  function renderHoComp(H) {
    var m = S.hoMonth, i = H.months.indexOf(m), pm = i > 0 ? H.months[i - 1] : null;
    var box = document.getElementById('smmHoComp');
    document.getElementById('smmHoCompMonths').innerHTML = monthChips(H, 'homonth');
    syncSeg('smmHoSide', S.hoSide);
    var c = H.comp[m];
    if (!c) { box.innerHTML = '<div class="smm-desc" style="padding:12px">Belum ada data komposisi bulan ini.</div>'; return; }
    var st = compStats(c), sc = sideCats(c, S.hoSide), pc = pm && H.comp[pm] ? sideCats(H.comp[pm], S.hoSide) : null;
    var tot = sc.total, ret = sc.cats.ID || 0, inst = tot - ret;
    var cats = CATS.map(function (k) { return { k: k, v: sc.cats[k.k] || 0, p: tot ? (sc.cats[k.k] || 0) / tot * 100 : 0, pp: pc && pc.total ? (pc.cats[k.k] || 0) / pc.total * 100 : null }; })
      .filter(function (x) { return x.v > 0; }).sort(function (a, b) { return b.v - a.v; });
    function vs(ia, la, a, ca, ib, lb, b, cb) {
      var s = a + b || 1, pa = a / s * 100;
      return '<div class="smm-vs"><div class="hd"><span>' + ia + ' ' + la + '</span><span>' + lb + ' ' + ib + '</span></div>' +
        '<div class="br"><i style="width:' + pa.toFixed(2) + '%;background:' + ca + '"></i><i style="width:' + (100 - pa).toFixed(2) + '%;background:' + cb + '"></i></div>' +
        '<div class="ft"><span><b style="color:' + ca + '">' + nf(pa, 2) + '%</b> · ' + fmtLot(a) + '</span><span>' + fmtLot(b) + ' · <b style="color:' + cb + '">' + nf(100 - pa, 2) + '%</b></span></div></div>';
    }
    var sideLbl = S.hoSide === 'local' ? 'lokal' : S.hoSide === 'foreign' ? 'asing' : 'scripless';
    var first = S.hoSide === 'all' ? vs('📄', 'Scrip', st.scrip, '#60a5fa', '💾', 'Scripless', st.scripless, '#8b5cf6')
      : vs(S.hoSide === 'local' ? '🇮🇩' : '🌏', S.hoSide === 'local' ? 'Lokal' : 'Asing', S.hoSide === 'local' ? st.local : st.foreign, S.hoSide === 'local' ? '#7c3aed' : '#ef4444',
        S.hoSide === 'local' ? '🌏' : '🇮🇩', S.hoSide === 'local' ? 'Asing' : 'Lokal', S.hoSide === 'local' ? st.foreign : st.local, S.hoSide === 'local' ? '#ef4444' : '#7c3aed');
    var rp = ret / (tot || 1) * 100;
    box.innerHTML =
      '<div class="smm-hcomp">' +
        '<div class="dn">' + hoDonut(cats.map(function (x) { return { v: x.v, c: x.k.color, l: x.k.label }; }), 150, fmtLot(tot), 'saham ' + sideLbl) + '</div>' +
        '<div class="lg">' + cats.map(function (x) {
          var d = x.pp == null ? null : x.p - x.pp;
          return '<div class="r" data-smm-tip="' + esc(x.k.label + ': ' + nf(x.v) + ' lembar (' + nf(x.p, 2) + '%)' + (x.pp != null ? ' · bulan lalu ' + nf(x.pp, 2) + '%' : '')) + '">' +
            '<i style="background:' + x.k.color + '"></i><span class="l">' + x.k.label + '<small>' + fmtLot(x.v) + '</small></span><b>' + nf(x.p, 2) + '%</b>' + (pc ? hoPill(d) : '') + '</div>';
        }).join('') + '</div>' +
      '</div>' +
      first + vs('👤', 'Ritel', ret, '#84cc16', '🏦', 'Institusi', inst, '#10b981') +
      '<div class="smm-insight">💡 ' + (rp < 10 ? 'Saham ini didominasi <b>institusi</b> (' + nf(100 - rp, 1) + '%). Pergerakan harga lebih ditentukan pemain besar.' : 'Porsi <b>ritel</b> cukup besar (' + nf(rp, 1) + '%). Harga lebih mudah bergejolak karena banyak investor kecil.') + '</div>';
  }

  function renderHoChart(H) {
    var ms = H.months.slice(-12).filter(function (m) { return H.comp[m]; }), box = document.getElementById('smmHoChart');
    syncSeg('smmHoChartMode', S.hoChart);
    var kpi = document.getElementById('smmHoChartKpi');
    if (!ms.length) { kpi.innerHTML = ''; box.innerHTML = '<div class="smm-desc">Belum ada data.</div>'; return; }
    var stats = ms.map(function (m) { return compStats(H.comp[m]); }), last = stats[stats.length - 1], first = stats[0];
    var fD = last.fPct - first.fPct;
    kpi.innerHTML = '<div><span>🇮🇩 Lokal</span><b style="color:#7c3aed">' + nf(last.lPct, 2) + '%</b></div><div><span>🌏 Asing</span><b style="color:#ef4444">' + nf(last.fPct, 2) + '%</b></div>';
    if (S.hoChart === 'lf') {
      var pts = ms.map(function (m, k) { return { l: monthLabel(m), v: stats[k].fPct, tip: monthLabel(m, true) + ' · Asing ' + nf(stats[k].fPct, 2) + '% · Lokal ' + nf(stats[k].lPct, 2) + '%' }; });
      var ds = stats.map(function (s, k) { return k ? s.fPct - stats[k - 1].fPct : 0; });
      box.innerHTML = '<div class="smm-hct"><b>Porsi asing</b> ' + hoPill(fD) + ' <small class="smm-mute">dalam ' + ms.length + ' bulan · skala diperbesar agar perubahan kecil terlihat</small></div>' +
        hoLine(pts, { color: '#ef4444', fmt: function (v) { return nf(v, 2) + '%'; }, h: 160 }) +
        '<div class="smm-hct2">Perubahan asing per bulan (%)</div>' +
        hoDeltas(ds, ms.map(function (m, k) { return monthLabel(m, true) + ': ' + (ds[k] >= 0 ? '+' : '−') + nf(Math.abs(ds[k]), 3) + '%'; }), 46) +
        '<div class="smm-hmon">' + ms.map(function (m) { return '<span>' + monthLabel(m).split(' ')[0] + '</span>'; }).join('') + '</div>';
    } else {
      var rows = CATS.map(function (k) {
        var vals = ms.map(function (m) { var sc = sideCats(H.comp[m], 'all'); return sc.total ? (sc.cats[k.k] || 0) / sc.total * 100 : 0; });
        return { k: k, vals: vals, cur: vals[vals.length - 1], d: vals[vals.length - 1] - vals[0] };
      }).filter(function (x) { return x.vals.some(function (v) { return v > 0; }); }).sort(function (a, b) { return b.cur - a.cur; });
      box.innerHTML = '<div class="smm-hct"><b>Tiap kategori</b> <small class="smm-mute">porsi kini, tren ' + ms.length + ' bulan, dan perubahan sejak ' + monthLabel(ms[0], true) + '</small></div>' +
        '<div class="smm-hcats">' + rows.map(function (x) {
          return '<div class="r" data-smm-tip="' + esc(x.k.label + ': ' + ms.map(function (m, j) { return monthLabel(m) + ' ' + nf(x.vals[j], 2) + '%'; }).join(' · ')) + '">' +
            '<span class="l"><i style="background:' + x.k.color + '"></i>' + x.k.label + '</span>' + spark(x.vals, 110, 26) + '<b>' + nf(x.cur, 2) + '%</b>' + hoPill(x.d) + '</div>';
        }).join('') + '</div>';
    }
  }

  function renderHoHolders(H) {
    var tagCls = function (t) { return /Pengendali/i.test(t) ? 'ctl' : /Treasury/i.test(t) ? 'trs' : ''; };
    var maxP = H.holders.reduce(function (a, x) { return Math.max(a, x.pct); }, 0) || 1;
    var map = '', ci = 0, rest = 100;
    var hs = H.holders.map(function (x) {
      var pub = hoIsPublic(x.name), c = pub ? 'var(--text3)' : HO_COLORS[ci++ % HO_COLORS.length];
      rest -= x.pct;
      map += '<i style="width:' + Math.max(0, x.pct).toFixed(3) + '%;background:' + c + (pub ? ';opacity:.45' : '') + '" data-smm-tip="' + esc(x.name + ': ' + pctTxt(x.pct)) + '"></i>';
      return '<div class="smm-hh" style="--c:' + c + '"><div class="t">' + (pub ? '<span class="smm-plain">' + esc(x.name) + '</span>' : personBtn(x.name)) + (x.tag ? ' <span class="smm-tag ' + tagCls(x.tag) + '">' + esc(x.tag) + '</span>' : '') + '</div>' +
        '<div class="v"><span class="mono-n">' + fmtLot(x.shares) + '</span><b class="mono-n">' + pctTxt(x.pct) + '</b></div>' +
        '<div class="pb"><i style="width:' + (x.pct / maxP * 100).toFixed(2) + '%"></i></div></div>';
    }).join('');
    if (rest > 0.05 && H.holders.length) map += '<i style="width:' + rest.toFixed(3) + '%;background:var(--bg4)" data-smm-tip="' + esc('Lainnya: ' + nf(rest, 2) + '%') + '"></i>';
    var bd = H.board.slice().sort(function (a, b) { return b.shares - a.shares; }).map(function (x) {
      var kom = x.board === 'komisaris';
      return '<div class="smm-hp"><span class="smm-av ' + (kom ? 'kom' : 'dir') + '">' + esc(initials(x.name)) + '</span><div class="t">' + personBtn(x.name) + '<small>' + esc(x.role || (kom ? 'Komisaris' : 'Direksi')) + '</small></div>' +
        '<div class="v"><span class="mono-n">' + (x.shares ? fmtLot(x.shares) + ' lbr' : 'tidak memegang') + '</span><b class="mono-n">' + (x.shares ? pctTxt(x.pct) : '-') + '</b></div></div>';
    }).join('');
    var ub = H.ubo.map(function (x) {
      return '<div class="smm-chain"><span class="nd p"><i>👤</i>' + personBtn(x.name) + '</span><span class="ar">→</span><span class="nd v"><i>🏢</i>' + esc(x.via || '-') + (x.vehicle ? '<small>' + esc(x.vehicle) + '</small>' : '') + '</span><span class="ar">→</span><span class="nd s"><b>' + esc(S.code) + '</b><em>' + nf(x.pct, 2) + '%</em></span></div>';
    }).join('');
    document.getElementById('smmHoHolders').innerHTML =
      (map ? '<div class="smm-hmap">' + map + '</div><small class="smm-mute">Peta kepemilikan: lebar warna = porsi saham. Abu-abu = publik.</small>' : '') +
      '<div class="smm-hsec"><div class="smm-hhead2"><span>🏛️ Pemegang saham</span><span>Lembar · Porsi</span></div>' + (hs || '<div class="smm-desc">-</div>') + '</div>' +
      '<div class="smm-hsec"><div class="smm-hhead2"><span>👔 Direksi &amp; Komisaris</span><span>Lembar · Porsi</span></div>' + (bd || '<div class="smm-desc">-</div>') + '</div>' +
      '<div class="smm-hsec"><div class="smm-hhead2"><span>🔗 Pemilik Manfaat Akhir (UBO) ' + tip('Ultimate Beneficial Owner: orang yang pada akhirnya menguasai saham ini lewat perusahaan perantara. Panah menunjukkan jalurnya: orang, lalu perusahaan perantara, lalu porsi di saham ini.') + '</span><span>Porsi</span></div>' + (ub || '<div class="smm-desc">Belum ada data UBO.</div>') + '</div>';
  }

  function renderHoCount(H) {
    var cn = H.count.slice(-24), box = document.getElementById('smmHoCount');
    if (!cn.length) { box.innerHTML = '<div class="smm-desc">Belum ada data jumlah pemegang.</div>'; return; }
    var last = cn[cn.length - 1], prev = cn[cn.length - 2], d1 = prev ? last.count - prev.count : 0;
    var y1 = cn[Math.max(0, cn.length - 13)], dy = last.count - y1.count;
    var ds = cn.map(function (x, i) { return i ? x.count - cn[i - 1].count : 0; });
    var ups = ds.slice(1).filter(function (d) { return d > 0; }).length, dns = ds.slice(1).filter(function (d) { return d < 0; }).length;
    var pts = cn.map(function (x, i) { return { l: fmtDate(x.date), v: x.count, tip: fmtDate(x.date, true) + ': ' + nf(x.count) + ' pemegang (' + (ds[i] >= 0 ? '+' : '−') + nf(Math.abs(ds[i])) + ')' }; });
    var list = cn.slice().reverse().slice(0, 12).map(function (x, i) {
      var p = cn[cn.length - 2 - i], d = p ? x.count - p.count : 0;
      return '<div class="smm-crow2"><span>' + fmtDate(x.date, true) + '</span><b class="mono-n">' + nf(x.count) + '</b>' + hoPill(p ? d : 0, 0, '') + '</div>';
    }).join('');
    box.innerHTML =
      '<div class="smm-cbig"><b>' + nf(last.count) + '</b> ' + hoPill(d1, 0, '') + ' <small>' + fmtDate(last.date, true) + '</small></div>' +
      '<div class="smm-ckv"><span>1 tahun <b class="' + signCls(dy) + '">' + (dy >= 0 ? '+' : '−') + nf(Math.abs(dy)) + '</b></span><span>Bulan naik <b class="smm-up">' + ups + '</b></span><span>Bulan turun <b class="smm-dn">' + dns + '</b></span></div>' +
      hoLine(pts, { color: '#3b82f6', fmt: function (v) { return fmtLot(v); }, h: 140 }) +
      '<div class="smm-hct2">Perubahan per bulan</div>' + hoDeltas(ds, pts.map(function (p) { return p.tip; }), 44) +
      '<div class="smm-insight" style="margin-top:8px">💡 Pemegang <b>bertambah</b> biasanya berarti saham menyebar ke ritel. Pemegang <b>berkurang</b> berarti saham terkumpul di lebih sedikit tangan.</div>' +
      '<div class="smm-clist2">' + list + '</div>';
  }

  function renderHoProfile(H) {
    var P = H.profile || {};
    function group(arr, cls) {
      var by = {}, order = [];
      arr.forEach(function (x) { var k = x.role || '-'; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(x.name); });
      return order.map(function (k) {
        return '<div class="smm-brole"><small>' + esc(k) + '</small><div>' + by[k].map(function (n) { return '<span class="smm-bp"><span class="smm-av ' + cls + '">' + esc(initials(n)) + '</span>' + personBtn(n) + '</span>'; }).join('') + '</div></div>';
      }).join('') || '<div class="smm-desc">-</div>';
    }
    var dir = H.board.filter(function (x) { return x.board === 'direksi'; }), kom = H.board.filter(function (x) { return x.board === 'komisaris'; });
    var tiles = [['🏷️', 'Sektor', P.sector], ['🧩', 'Sub sektor', P.subSector], ['🏭', 'Industri', P.industry], ['🔧', 'Sub industri', P.subIndustry],
      ['📅', 'Tanggal listing', P.listingDate ? fmtDate(P.listingDate, true) : ''], ['💵', 'Harga IPO', P.ipoPrice ? nf(P.ipoPrice) : ''],
      ['💰', 'Dana IPO', P.ipoAmount ? fmtVal(P.ipoAmount, true) : ''], ['📦', 'Saham IPO', P.ipoShares ? nf(P.ipoShares) : '']].filter(function (x) { return x[2]; });
    var px = H.price || 0, ipoRet = P.ipoPrice && px ? (px / P.ipoPrice - 1) * 100 : null;
    document.getElementById('smmHoBoard').innerHTML =
      '<div class="smm-h3">👔 Dewan Direksi <small>' + dir.length + ' orang</small></div>' + group(dir, 'dir') +
      '<div class="smm-h3" style="margin-top:14px">🛡️ Dewan Komisaris <small>' + kom.length + ' orang</small></div>' + group(kom, 'kom');
    document.getElementById('smmHoCompany').innerHTML =
      '<div class="smm-h3">🏢 Profil perusahaan</div>' +
      (tiles.length ? '<div class="smm-tiles">' + tiles.map(function (x) { return '<div class="tl"><i>' + x[0] + '</i><span>' + x[1] + '</span><b>' + esc(x[2]) + '</b></div>'; }).join('') + '</div>' : '') +
      (P.freeFloat != null || ipoRet != null ? '<div class="smm-tiles">' +
        (P.freeFloat != null ? '<div class="tl wide">' + hoRing(P.freeFloat, '#10b981') + '<span>Free float</span><b>' + nf(P.freeFloat, 2) + '%</b></div>' : '') +
        (ipoRet != null ? '<div class="tl wide"><i>📈</i><span>Harga kini vs IPO</span><b class="' + signCls(ipoRet) + '">' + nf(px) + ' (' + fmtPct(ipoRet) + ')</b></div>' : '') + '</div>' : '') +
      (P.underwriters && P.underwriters.length ? '<div class="smm-uw"><small>🤝 Penjamin emisi</small><div>' + P.underwriters.map(function (u) { return '<span>' + esc(u) + '</span>'; }).join('') + '</div></div>' : '') +
      (tiles.length || (P.underwriters && P.underwriters.length) ? '' : '<div class="smm-desc">Profil perusahaan belum tersedia.</div>');
  }

  // ─────────────────────────── Pencarian: saham / broker / nama ───────────────────────────
  function normName(n) { return String(n || '').toUpperCase().replace(/^(BAPAK|BPK\.?|IBU|SDR\.?|SDRI\.?)\s+/, '').replace(/\s+/g, ' ').trim(); }
  function allCodes() {
    var list = universe().slice();
    if (list.indexOf(S.code) < 0) list.push(S.code);
    return list;
  }
  function knownNames() {
    var set = {};
    allCodes().forEach(function (c) {
      var g = getData(c);
      g.trades.forEach(function (t) { set[normName(t.name)] = t.name; });
      var H = getHolder(c);
      if (H) {
        H.board.forEach(function (b) { set[normName(b.name)] = b.name; });
        H.ubo.forEach(function (u) { set[normName(u.name)] = normName(u.name); });
        var lm = H.months[H.months.length - 1];
        (H.mv[lm] || []).forEach(function (x) { if (!/^MASYARAKAT|TREASURY/.test(x.name)) set[normName(x.name)] = x.name; });
      }
    });
    return Object.keys(set).sort();
  }
  function rebuildSuggest() {}   // saran dibuat langsung saat mengetik (lihat suggestSearch)
  // Saran pencarian: sama seperti kolom cari di Dashboard (kode/nama saham, maks 12,
  // kode · nama · sektor), ditambah kode broker dan nama orang dalam yang cocok.
  function stockList() {
    var list = [];
    try { if (typeof DATA !== 'undefined' && DATA && DATA.stock_list) list = DATA.stock_list; } catch (_) {}
    if (!list.length) list = allCodes().map(function (c) { return { code: c, name: c, sector: '' }; });
    return list;
  }
  function suggestSearch(raw) {
    var drop = document.getElementById('smmDrop'); if (!drop) return;
    var q = String(raw || '').trim().toUpperCase();
    if (!q) { drop.classList.remove('open'); drop.innerHTML = ''; return; }
    var st = stockList().filter(function (x) { return x.code.indexOf(q) >= 0 || String(x.name || '').toUpperCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return (a.code.indexOf(q) === 0 ? 0 : 1) - (b.code.indexOf(q) === 0 ? 0 : 1); }).slice(0, 12);
    var bks = q.length >= 2 && smmBrokerOn() ? brokerList().filter(function (b) { return b.code === q || (q.length >= 3 && String(b.name).toUpperCase().indexOf(q) >= 0); }).slice(0, 4) : [];
    var N = normName(q), ppl = q.length >= 3 ? knownNames().filter(function (n) { return n.indexOf(N) >= 0; }).slice(0, 4) : [];
    var html = st.map(function (x) {
      return '<div class="search-item" role="option" data-sk="s" data-v="' + esc(x.code) + '"><span class="code">' + esc(x.code) + '</span><span class="sname">' + esc(x.name || '') + '</span><span class="sector">' + esc(x.sector || '') + '</span></div>';
    }).join('');
    if (bks.length) html += '<div class="smm-drop-h">Broker</div>' + bks.map(function (b) {
      return '<div class="search-item" role="option" data-sk="b" data-v="' + esc(b.code) + '"><span class="code">' + esc(b.code) + '</span><span class="sname">' + esc(titleCase(b.name)) + '</span><span class="sector">' + (b.foreign ? 'Asing' : 'Lokal') + '</span></div>';
    }).join('');
    if (ppl.length) html += '<div class="smm-drop-h">Orang dalam / pemegang</div>' + ppl.map(function (n) {
      return '<div class="search-item" role="option" data-sk="p" data-v="' + esc(n) + '"><span class="sname">👤 ' + esc(n) + '</span></div>';
    }).join('');
    drop.innerHTML = html;
    drop.classList.toggle('open', !!html);
  }
  function closeSuggest() { var d = document.getElementById('smmDrop'); if (d) d.classList.remove('open'); }

  function doSearch(q) {
    q = String(q || '').trim();
    if (!q) return;
    var head = q.split(' · ')[0].trim(), up = head.toUpperCase();
    var bk = brokerList().filter(function (b) { return b.code === up; })[0];
    if (/^[A-Z]{2}$/.test(up) && bk && smmBrokerOn()) { openBroker(up); return; }
    // kode saham yang dikenal (daftar saham situs + saham pantauan) → langsung buka
    var known = allCodes().slice();
    try { if (typeof DATA !== 'undefined' && DATA && DATA.stock_list) DATA.stock_list.forEach(function (s) { known.push(s.code); }); } catch (_) {}
    if (/^[A-Z0-9]{4,6}$/.test(up) && known.indexOf(up) >= 0) { openCodeFromSearch(up); return; }
    var N = normName(q), names2 = knownNames();
    var hit = names2.filter(function (n) { return n === N; })[0] || names2.filter(function (n) { return n.indexOf(N) >= 0; })[0];
    var exactName = names2.filter(function (n) { return n === N; })[0];
    if (exactName) { openPerson(exactName); return; }
    // seperti Dashboard: kode/nama saham yang mengandung teks yang diketik → saham pertama
    var sm = stockList().filter(function (x) { return x.code.indexOf(up) >= 0 || String(x.name || '').toUpperCase().indexOf(up) >= 0; })[0];
    if (sm) { openCodeFromSearch(sm.code); return; }
    if (hit) { openPerson(hit); return; }
    if (/^[A-Z0-9]{2,6}$/.test(up)) { openCodeFromSearch(up); return; }
    toast('Tidak ditemukan: ' + q);
  }
  // Dari Screener: kalender ikut saham baru; tampilan lain pindah ke Broker Activity.
  // Kode saham bersama antar menu (window.ESCode di index.html). Ditulis saat user memilih saham.
  function shareCode(code) { try { if (window.ESCode) window.ESCode.set(code); } catch (_) {} }
  // Buka Smart Money → ikut kode bersama bila saham itu punya data Smart Money.
  function syncShared() {
    var c = window.ESCode && window.ESCode.get();
    if (!c || c === S.code || !(_index && _index.indexOf(c) >= 0)) return;
    setCode(c);
  }
  function openCodeFromSearch(code) {
    shareCode(code);
    if (S.sub === 'screener') {
      var sx = window.SmartMoneyScreener;
      setCode(code);
      if (!(sx && sx.codeChanged && sx.codeChanged(code))) setSub('broker');
      return;
    }
    setCode(code);
  }
  function setBroker(code) {
    S.broker = code;
    var g = G();
    if (g.brokers.some(function (b) { return b.code === code; }) && S.chips.indexOf(code) < 0) { S.chips.push(code); colorFor(code); }
    S.hidden[code] = false;
    renderFilters();
    _dirty.broker = true;
    setSub('broker', true);
    if (!_dirty.broker) renderBroker();
    var card = document.getElementById('smmBkProfile');
    if (card) window.scrollTo({ top: Math.max(0, card.getBoundingClientRect().top + window.pageYOffset - stickyTop() - 80), behavior: 'smooth' });
  }
  function setPerson(name) {
    S.person = name;
    var N = normName(name);
    var own = G().trades.filter(function (t) { return normName(t.name) === N; })[0];
    S.insName = own ? own.name : null;
    renderFilters();
    _dirty.insider = true;
    setSub('insider', true);
    var card = document.getElementById('smmPersonCard');
    if (card) window.scrollTo({ top: Math.max(0, card.getBoundingClientRect().top + window.pageYOffset - stickyTop() - 80), behavior: 'smooth' });
  }
  function renderFilters() {
    var el = document.getElementById('smmActive'); if (!el) return;
    var html = '';
    if (S.broker) {
      var b = brokerList().filter(function (x) { return x.code === S.broker; })[0];
      html += '<span class="smm-ftag2" data-act="gobroker">🏦 Broker <b>' + esc(S.broker) + '</b>' + (b ? ' · ' + esc(titleCase(b.name)) : '') + '<span class="x" data-act="clrbroker" aria-label="Hapus filter broker">×</span></span>';
    }
    if (S.person) html += '<span class="smm-ftag2" data-act="goperson">👤 <b>' + esc(S.person) + '</b><span class="x" data-act="clrperson" aria-label="Hapus filter nama">×</span></span>';
    el.innerHTML = html;
    el.hidden = !html;
  }

  // Profil broker lintas saham (di halaman Broker Activity)
  function renderBrokerProfile() {
    var card = document.getElementById('smmBkProfile'); if (!card) return;
    if (!S.broker) { card.hidden = true; return; }
    card.hidden = false;
    var code = S.broker, meta = brokerList().filter(function (b) { return b.code === code; })[0] || { code: code, name: code, foreign: false };
    var type = brokerType(meta);
    var rows = [];
    allCodes().forEach(function (c) {
      var g = getData(c); if (!g.hasBroker) return;
      var rr = PR(g), t0 = rr[0], t1 = rr[1], agg = aggregate(g, t0, t1, g.hasForeign ? S.inv : 'all');
      var x = agg.filter(function (y) { return y.code === code; })[0]; if (!x || (!x.bv && !x.sv)) return;
      var tv = turnover(g, t0, t1) || 1;
      var rank = agg.slice().sort(function (a, b) { return b.net - a.net; }).findIndex(function (y) { return y.code === code; }) + 1;
      var chg = (pxEnd(g, t1).close / g.ohlc[g.off + t0].open - 1) * 100;
      rows.push({ c: c, net: x.net, bv: x.bv, sv: x.sv, bAvg: x.bAvg, sAvg: x.sAvg, share: (x.bv + x.sv) / (2 * tv) * 100, rank: rank, n: agg.length, chg: chg, real: g.real, px: pxEnd(g, t1).close });
    });
    rows.sort(function (a, b) { return b.net - a.net; });
    var tot = rows.reduce(function (a, x) { return a + x.net; }, 0), nAcc = rows.filter(function (x) { return x.net > 0; }).length, nDis = rows.filter(function (x) { return x.net < 0; }).length;
    var mx = rows.reduce(function (a, x) { return Math.max(a, Math.abs(x.net)); }, 1);
    var best = rows[0], worst = rows[rows.length - 1];
    var lines = rows.map(function (x) {
      var w = Math.abs(x.net) / mx * 50, gain = x.bAvg ? (x.px / x.bAvg - 1) * 100 : 0;
      return '<div class="smm-dvrow' + (x.c === S.code ? ' on' : '') + '" data-act="quick" data-v="' + x.c + '">' +
        '<span class="c">' + x.c + '</span>' +
        '<span class="dv"><i class="' + (x.net >= 0 ? 'p' : 'n') + '" style="width:' + w.toFixed(1) + '%"></i></span>' +
        '<span class="n ' + signCls(x.net) + '">' + fmtVal(x.net) + '</span>' +
        '<span class="n hm2" data-smm-tip="Rata-rata beli ' + esc(code) + ' vs harga sekarang">' + (x.bAvg ? nf(x.bAvg) + ' <small class="' + signCls(gain) + '">' + fmtPct(gain) + '</small>' : '-') + '</span>' +
        '<span class="n hm2" data-smm-tip="Porsi broker ini dari total transaksi saham tsb">' + nf(x.share, 1) + '%</span></div>';
    }).join('');
    card.innerHTML =
      '<div class="smm-h3">🏦 Profil broker ' + bkTag(code, type, titleCase(meta.name)) + ' <small>' + esc(titleCase(meta.name)) + ' · ' + TYPE_META[type].label + ' · ' + periodText() + ' · ' + rows.length + ' saham</small>' + tip('Aktivitas broker ini di semua saham pantauan pada periode tanggal semua kartu: net beli atau jual dan harga rata-ratanya per saham. Ketuk baris untuk membuka saham itu.') + '</div>' +
      (rows.length ? '<div class="smm-bkkpi">' +
        '<div><span>Total net</span><b class="' + signCls(tot) + '">' + fmtVal(tot, true) + '</b></div>' +
        '<div><span>Dikumpulkan</span><b class="smm-up">' + nAcc + ' saham</b></div>' +
        '<div><span>Dilepas</span><b class="smm-dn">' + nDis + ' saham</b></div>' +
        '<div><span>Terbesar</span><b>' + (best && best.net > 0 ? best.c + ' ' + fmtVal(best.net) : '-') + '</b></div></div>' +
        '<p class="smm-desc" style="margin:10px 0">💡 Dalam ' + periodText() + ', ' + esc(code) + ' paling banyak <b class="smm-up">mengumpulkan ' + (best && best.net > 0 ? best.c : '-') + '</b>' +
          (worst && worst.net < 0 ? ' dan paling banyak <b class="smm-dn">melepas ' + worst.c + '</b>' : '') + '.</p>' +
        '<div class="smm-dvhead"><span>Saham</span><span>Jual ◀ net ▶ Beli</span><span>Net</span><span class="hm2">Avg beli</span><span class="hm2">Porsi</span></div>' + lines
        : '<div class="smm-desc">Broker ' + esc(code) + ' tidak bertransaksi di saham pantauan pada periode ini.</div>');
  }

  // Profil orang lintas saham (di halaman Insider)
  function renderPersonProfile() {
    var card = document.getElementById('smmPersonCard'); if (!card) return;
    if (!S.person) { card.hidden = true; return; }
    card.hidden = false;
    var N = normName(S.person), tx = [], hold = [];
    allCodes().forEach(function (c) {
      var g = getData(c);
      g.trades.forEach(function (t) { if (normName(t.name) === N) tx.push({ c: c, t: t }); });
      var H = getHolder(c); if (!H) return;
      var lm = H.months[H.months.length - 1];
      (H.mv[lm] || []).forEach(function (x) { if (normName(x.name) === N) hold.push({ c: c, role: x.type, pct: x.pct, shares: x.shares }); });
      H.board.forEach(function (b) { if (normName(b.name) === N) hold.push({ c: c, role: b.role || (b.board === 'komisaris' ? 'Komisaris' : 'Direksi'), pct: b.pct, shares: b.shares }); });
      H.ubo.forEach(function (u) { if (normName(u.name) === N) hold.push({ c: c, role: 'UBO via ' + u.via, pct: u.pct, shares: 0 }); });
    });
    var seen = {}; hold = hold.filter(function (h) { var k = h.c + '|' + h.role; if (seen[k]) return false; seen[k] = 1; return true; });
    tx.sort(function (a, b) { return a.t.date < b.t.date ? 1 : -1; });
    var buy = 0, sell = 0, nb = 0, ns = 0;
    tx.forEach(function (x) { if (x.t.action === 'BUY') { buy += x.t.value; nb++; } else { sell += x.t.value; ns++; } });
    var stocks = {}; tx.forEach(function (x) { stocks[x.c] = 1; }); hold.forEach(function (h) { stocks[h.c] = 1; });
    var shown = S.personAll ? tx : tx.slice(0, 8);
    card.innerHTML =
      '<div class="smm-h3">👤 ' + esc(S.person) + ' <small>' + Object.keys(stocks).length + ' saham terkait · ' + tx.length + ' transaksi</small>' + tip('Semua jejak nama ini di saham pantauan: transaksi insider, kepemilikan >1%, jabatan direksi/komisaris, dan UBO.') + '</div>' +
      '<div class="smm-bkkpi">' +
        '<div><span>Total beli</span><b class="smm-up">' + fmtVal(buy, true) + ' <small>(' + nb + 'x)</small></b></div>' +
        '<div><span>Total jual</span><b class="smm-dn">' + fmtVal(sell, true) + ' <small>(' + ns + 'x)</small></b></div>' +
        '<div><span>Net</span><b class="' + signCls(buy - sell) + '">' + fmtVal(buy - sell, true) + '</b></div>' +
        '<div><span>Terakhir</span><b>' + (tx[0] ? fmtDate(tx[0].t.date) + ' · ' + tx[0].c : '-') + '</b></div></div>' +
      (hold.length ? '<div class="smm-pchips">' + hold.map(function (h) {
        return '<button class="smm-pchip' + (h.c === S.code ? ' on' : '') + '" data-act="quick" data-v="' + h.c + '"><b>' + h.c + '</b> ' + esc(h.role) + (h.pct ? ' · ' + pctTxt(h.pct) : '') + '</button>';
      }).join('') + '</div>' : '') +
      (tx.length ? '<div class="smm-tbl-wrap"><table class="smm-tbl smm-ptbl"><thead><tr><th>Tanggal</th><th>Saham</th><th>Aksi</th><th>Nilai</th><th class="hm">Lembar</th><th class="hm">Harga</th><th>Sesudah</th></tr></thead><tbody>' +
        shown.map(function (x) {
          var t = x.t, b = t.action === 'BUY';
          return '<tr data-act="quick" data-v="' + x.c + '"' + (x.c === S.code ? ' class="hl"' : '') + '><td>' + fmtDate(t.date) + '</td><td><b class="mono-n" style="color:var(--accent)">' + x.c + '</b></td>' +
            '<td><span class="smm-act ' + t.action + '">' + (b ? 'BELI' : 'JUAL') + '</span></td><td class="' + (b ? 'smm-up' : 'smm-dn') + '">' + fmtVal(t.value, true) + '</td>' +
            '<td class="hm">' + nf(t.shares) + '</td><td class="hm">' + nf(t.price) + '</td><td>' + (t.curPct ? nf(t.curPct, 2) + '%' : '-') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        (tx.length > 8 ? '<button class="smm-btn smm-more" data-act="personall">' + (S.personAll ? 'Tampilkan 8 terbaru' : 'Lihat semua (' + tx.length + ')') + '</button>' : '')
        : '<div class="smm-desc" style="margin-top:8px">Tidak ada transaksi insider atas nama ini di saham pantauan.</div>');
  }

  // ─────────────────────────── Render & event ───────────────────────────
  function syncSeg(id, val) {
    var el = document.getElementById(id); if (!el) return;
    el.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === val); });
  }
  function syncControls() {
    { var gd = document.getElementById('smmGDate'); if (gd) { var gg = G(), dd = actDays(gg), pr = PR(gg), pl = S.period !== 'custom' && S.period !== 'latest' ? dpLabel(S.period) : ''; var rt = dd.length ? (pr[0] === pr[1] ? fmtDate(dd[pr[1]]) : fmtDate(dd[pr[0]]) + ' – ' + fmtDate(dd[pr[1]])) : ''; gd.innerHTML = (pl ? '<b class="p">' + esc(pl) + '</b>' : '') + (rt ? '<span class="r">' + (pl ? ' · ' : '') + esc(rt) + '</span>' : ''); gd.classList.toggle('has-p', !!pl); } } syncCDates(); syncSeg('smmMetric', S.metric); syncSeg('smmFlowView', S.flowView); syncSeg('smmPriceMode', S.priceMode);
    syncSeg('smmObMetric', S.obMetric); syncSeg('smmObView', S.obView); syncSeg('smmVxvMode', S.vxv); syncSeg('smmInsSrc', S.insSrc); syncSeg('smmInsRange', S.insRange);
    root.querySelectorAll('.smm-subtabs button').forEach(function (b) { var on = b.getAttribute('data-v') === S.sub; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    document.getElementById('smmCode').value = S.code;
    document.getElementById('smmInv').value = S.inv;
    document.getElementById('smmInsAct').value = S.insAct;
    var g = G(), bd = document.getElementById('smmSrcBadge');
    if (bd) {
      var ld = _real[S.code] === undefined || !!(_real[S.code] && _real[S.code].then);
      bd.textContent = g.real ? 'Data asli · ' + fmtDate(g.updated || g.end) : 'Belum ada data';
      bd.className = 'smm-badge ' + (g.real ? 'real' : 'none');
      bd.hidden = !g.real && ld;
    }
    var inv = document.getElementById('smmInv');
    inv.disabled = !g.hasForeign;
    inv.title = g.hasForeign ? '' : 'Data porsi asing belum tersedia untuk saham ini';
  }
  function renderFlowAll() { renderChips(); buildFlow(); renderFlowInsight(); renderVxv(); }
  // Halaman yang tersembunyi ditandai "kotor" dan baru dirender saat dibuka,
  // supaya grafik dibangun dengan ukuran container yang benar.
  var _dirty = { broker: true, insider: true, holder: true };
  function renderBroker() {
    if (S.sub !== 'broker') { _dirty.broker = true; return; }
    _dirty.broker = false;
    var g = G(), pg = document.getElementById('smmPgBroker');
    pg.classList.toggle('is-empty', !g.hasBroker);
    renderBrokerProfile();
    if (!g.hasBroker) { renderRadar(); return; }
    if (S.actEnd > g.nF - 1 || S.actEnd < 0) actPresetDefault(g);
    renderSummary(); renderFlowAll(); renderAction(); renderSankey(); renderRadar();
  }
  function renderAll() {
    syncControls();
    _dirty.broker = _dirty.insider = _dirty.holder = true;
    renderFilters(); rebuildSuggest();
    renderBroker(); renderInsider(); renderHolder();
  }
  // ── Screener (sub-tab 4) dimuat dinamis supaya file ini tidak membengkak.
  // Naikkan SCR_V setiap kali smartmoney-screener.js diubah (cache-busting).
  var SCR_V = '20261201b', _scrP = null;
  function ensureScreener() {
    if (window.SmartMoneyScreener) return Promise.resolve();
    if (_scrP) return _scrP;
    _scrP = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = '/smartmoney-screener.js?v=' + SCR_V;
      s.onload = res; s.onerror = function () { _scrP = null; rej(new Error('gagal memuat screener')); };
      document.head.appendChild(s);
    });
    return _scrP;
  }
  var screenerApi = {
    cachedJson: cachedJson,
    esc: esc, nf: nf, fmtVal: fmtVal, fmtLot: fmtLot, fmtPct: fmtPct,
    tip: tip, toast: toast, bkTag: bkTag, brokerList: brokerList, brokerType: brokerType, titleCase: titleCase,
    loadOhlc: function () { return loadOhlc(); }, loadReal: loadReal,
    index: function () { return _index; },
    code: function () { return S.code; },
    openStock: function (code) { shareCode(code); setCode(code); setSub('broker'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  };
  // Screener & StockPro hanya untuk admin dan langganan Full (seperti Dashboard).
  function smmFull() { return window.__ES_IS_ADMIN === true || !!(window.__ES_SMM && window.__ES_SMM.full); }
  function smmAllowed() { return window.__ES_IS_ADMIN === true || !!(window.__ES_SMM && window.__ES_SMM.allowed); }
  // Saklar admin "Tampilkan Menu Smart Money" / "Tampilkan Broker Activity" (flag smartmoney_menu / smartmoney_broker).
  // Admin selalu melihat semuanya. Menu OFF → Smart Money, Screener & StockPro tidak dipasang (inject()).
  // Broker OFF → hanya Broker Activity yang hilang; Screener & StockPro tetap.
  function smmMenuOn() { return window.__ES_IS_ADMIN === true || !(window.__ES_SMM && window.__ES_SMM.menu === false); }
  // Menu OFF: halaman Smart Money hanya boleh dibuka sebagai StockPro (window.__smmStkOnly di-set oleh pemanggil StockPro).
  function smmStkOnly() { return !smmMenuOn(); }
  function stkGate() { return smmMenuOn() || !!window.__smmStkOnly; }
  function smmBrokerOn() { return smmMenuOn() && (window.__ES_IS_ADMIN === true || !(window.__ES_SMM && window.__ES_SMM.broker === false)); }
  // Sub-halaman (selain Screener) yang boleh tampil, urut sesuai tab.
  function smmSubs() {
    if (!smmMenuOn()) return [];
    return ['broker', 'insider', 'activity', 'holder'].filter(function (v) { return v !== 'broker' || smmBrokerOn(); });
  }
  // Sembunyikan tab sub-halaman yang dimatikan admin (dipanggil setelah skeleton dibangun).
  function applySubVisibility() {
    if (!root) return;
    var vis = smmSubs();
    root.querySelectorAll('.smm-subtabs button[data-v]').forEach(function (b) { b.hidden = vis.indexOf(b.getAttribute('data-v')) < 0; });
    var tabs = root.querySelector('.smm-subtabs'); if (tabs) tabs.hidden = !vis.length;
  }
  // Tampilkan overlay kunci (pratinjau buram + CTA paket) seperti menu Full lain. false = overlay belum tersedia.
  function smmLocked(name) {
    if (typeof window.__showLockedPreview !== 'function') return false;
    window.__showLockedPreview(name); return true;
  }
  function screenerLockHtml() {
    return '<div class="smm-card" style="text-align:center;padding:40px 16px;line-height:1.6">' +
      '<div style="font-size:34px">🔒</div>' +
      '<h3 style="margin:8px 0 4px;font-size:18px">Screener &amp; StockPro khusus Full Akses</h3>' +
      '<p style="margin:0 auto 16px;max-width:460px;color:var(--text2);font-size:13px">Broker Activity, Insider, dan Kepemilikan tetap bisa kamu pakai. Upgrade ke paket Full Akses untuk membuka Screener dan StockPro.</p>' +
      '<a class="smm-btn primary" href="/billing?upgrade=1" style="display:inline-block;text-decoration:none">🔓 Lihat Paket Full Akses</a></div>';
  }
  function showScreener() {
    var pg = document.getElementById('smmPgScreener');
    if (!smmFull()) { pg.innerHTML = screenerLockHtml(); return; }
    if (!window.SmartMoneyScreener) pg.innerHTML = '<div class="smm-card" style="text-align:center;padding:40px 16px;color:var(--text2)">Memuat Screener…</div>';
    ensureScreener().then(function () { if (S.sub === 'screener') window.SmartMoneyScreener.show(pg, screenerApi); })
      .catch(function () { pg.innerHTML = '<div class="smm-card" style="text-align:center;padding:40px 16px;color:var(--red)">Screener gagal dimuat. Periksa koneksi lalu buka lagi tab ini.</div>'; });
  }
  // ─────────────── Insider Activity (semua user dengan akses Smart Money) ───────────────
  // Feed transaksi insider terbaru lintas saham, berbentuk kartu seperti stream insider.
  // Sumber: R2 insider-feed.json lewat /api/smartmoney/insider-feed (akses dicek smartMoneyAccess di Worker).
  // Urutan = tanggal transaksi terbaru dulu. Jam kartu = `at`, yaitu saat transaksi itu PERTAMA KALI terbaca mesin kita.
  var ACT = { items: null, state: 'loading', q: '', side: 'all', n: 20 };
  function actAtLabel(it) {
    if (!it.at) return fmtDate(it.d, true);
    try {
      return new Date(it.at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/\./g, ':') + ' WIB';
    } catch (_) { return fmtDate(it.d, true); }
  }
  function actRow(k, v) { return '<div class="fr"><span class="k">' + k + '</span><span class="v">' + v + '</span></div>'; }
  function actCard(it) {
    var buy = it.a === 'B', cls = buy ? 'smm-up' : 'smm-dn', sg = buy ? '+' : '−';
    var dPct = it.cp != null && it.pp != null ? Math.abs(it.cp - it.pp) : null;
    var pc = function (x) { return x == null ? '' : ' (' + nf(x, 2) + '%)'; };
    return '<div class="smm-fc">' +
      '<div class="fh"><b>Insider Activity</b><span>' + esc(actAtLabel(it)) + '</span></div>' +
      '<div class="fl"><span class="tk" data-act="feedstock" data-v="' + esc(it.c) + '" role="button">$' + esc(it.c) + '</span> <span>' + esc(fmtDate(it.d, true)) + '</span></div>' +
      actRow('Investor', '<span class="nm" data-act="person" data-v="' + esc(it.nm) + '" role="button">' + esc(it.nm) + '</span>' + (it.ro ? '<span class="ro">' + esc(it.ro) + '</span>' : '')) +
      actRow('Action', '<b class="' + cls + '">' + (buy ? 'BUY' : 'SELL') + '</b>') +
      actRow('Shares Traded', '<b class="' + cls + '">' + sg + nf(it.sh) + (dPct != null ? ' (' + sg + nf(dPct, 4) + '%)' : '') + '</b>') +
      (it.cu != null ? actRow('Current', nf(it.cu) + pc(it.cp)) : '') +
      (it.pv != null ? actRow('Previous', nf(it.pv) + pc(it.pp)) : '') +
      (it.br ? actRow('Broker', '<span class="bk" data-act="bkpop" data-v="' + esc(it.br) + '" role="button">' + esc(it.br) + '</span>') : '') +
      actRow('Est. Value', esc(fmtVal(it.v, true))) +
      actRow('Investor Type', it.ty === 'A' ? 'Foreign' : 'Domestic') +
      actRow('Source', esc(it.sr)) +
      '</div>';
  }
  // Layar besar: tabel (seperti feed insider Stockbit). HP & tablet: kartu.
  function actWide() { return !!(window.matchMedia && window.matchMedia('(min-width:1025px)').matches); }
  function actTable(rows) {
    var pc = function (x) { return x == null ? '–' : nf(x, 2) + '%'; };
    return '<div class="smm-at-wrap"><table class="smm-at"><thead><tr>' +
      '<th>Tanggal</th><th>Kode</th><th>Nama</th><th>Aksi<small>Est. nilai</small></th><th class="n">Perubahan<small>Lembar</small></th>' +
      '<th class="n">Sebelum<small>Lembar</small></th><th></th><th class="n">Sesudah<small>Lembar</small></th><th class="n">Harga</th><th>Broker</th><th>Tipe</th><th>Tujuan</th><th>Sumber</th>' +
      '</tr></thead><tbody>' + rows.map(function (it) {
        var buy = it.a === 'B', cls = buy ? 'smm-up' : 'smm-dn';
        var dPct = it.cp != null && it.pp != null ? Math.abs(it.cp - it.pp) : null;
        return '<tr>' +
          '<td class="dt">' + esc(fmtDate(it.d, true)) + (it.at ? '<small>' + esc(actAtLabel(it)) + '</small>' : '') + '</td>' +
          '<td class="cd"><span class="tk" data-act="feedstock" data-v="' + esc(it.c) + '" role="button">' + esc(it.c) + '</span></td>' +
          '<td class="nmc"><span class="nm" data-act="person" data-v="' + esc(it.nm) + '" role="button">' + esc(it.nm) + '</span>' + (it.ro ? '<span class="rb">' + esc(it.ro) + '</span>' : '') + '</td>' +
          '<td><b class="' + cls + '">' + (buy ? 'BUY' : 'SELL') + '</b><small class="' + cls + '">' + esc(fmtVal(it.v, true)) + '</small></td>' +
          '<td class="n"><b class="' + cls + '">' + (buy ? '↗ ' : '↘ ') + (dPct != null ? nf(dPct, dPct < 0.01 ? 4 : 2) + '%' : '–') + '</b><small>' + nf(it.sh) + '</small></td>' +
          '<td class="n">' + pc(it.pp) + '<small>' + (it.pv != null ? nf(it.pv) : '–') + '</small></td>' +
          '<td class="ar">→</td>' +
          '<td class="n"><b class="' + cls + '">' + pc(it.cp) + '</b><small>' + (it.cu != null ? nf(it.cu) : '–') + '</small></td>' +
          '<td class="n">' + (it.pr ? nf(it.pr) : '–') + '</td>' +
          '<td>' + (it.br ? '<span class="bk" data-act="bkpop" data-v="' + esc(it.br) + '" role="button">' + esc(it.br) + '</span>' : '<span class="mu">–</span>') + '</td>' +
          '<td><b class="ty ' + (it.ty === 'A' ? 'f' : 'd') + '" title="' + (it.ty === 'A' ? 'Asing' : 'Domestik') + '">' + (it.ty === 'A' ? 'F' : 'D') + '</b></td>' +
          '<td class="tj">' + (it.tj ? esc(it.tj) : '<span class="mu">–</span>') + '</td>' +
          '<td>' + esc(it.sr || '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function actSyncSide() {
    root.querySelectorAll('.smm-act-side .smm-btn').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === ACT.side); });
  }
  function actList() {
    var list = document.getElementById('smmActList'), info = document.getElementById('smmActInfo'), more = document.getElementById('smmActMore');
    if (!list) return;
    var msg = function (t) { list.innerHTML = '<div class="smm-card" style="text-align:center;padding:28px 16px;color:var(--text2)">' + t + '</div>'; info.textContent = ''; more.style.display = 'none'; };
    if (ACT.state === 'loading' && !ACT.items) { msg('Memuat feed insider…'); return; }
    if (ACT.state === 'error') { msg('Feed insider gagal dimuat. Coba buka lagi tab ini.'); return; }
    if (ACT.state === 'missing') { msg('Feed insider belum dibuat. Jalankan workflow <b>Bangun indeks Smart Money</b> sekali.'); return; }
    var q = ACT.q.trim().toLowerCase();
    var all = (ACT.items || []).filter(function (it) {
      return (ACT.side === 'all' || it.a === ACT.side) && (!q || it.c.toLowerCase().indexOf(q) >= 0 || it.nm.toLowerCase().indexOf(q) >= 0);
    });
    if (!all.length) { msg('Tidak ada transaksi untuk filter ini.'); return; }
    var wide = actWide();
    list.classList.toggle('tbl', wide);
    list.innerHTML = wide ? actTable(all.slice(0, ACT.n)) : all.slice(0, ACT.n).map(actCard).join('');
    info.textContent = 'Menampilkan ' + Math.min(ACT.n, all.length) + ' dari ' + all.length + ' transaksi · 30 hari terakhir · urut tanggal transaksi · jam = saat pertama terbaca';
    more.style.display = all.length > ACT.n ? '' : 'none';
  }
  function showActivity() {
    var pg = document.getElementById('smmPgActivity');
    if (!document.getElementById('smmActList')) {
      pg.innerHTML = '<div class="smm-act-wrap">' +
        '<div class="smm-desc" style="margin:4px 0 10px"><span id="smmActInfo"></span></div>' +
        '<div id="smmActList"></div>' +
        '<button type="button" class="smm-btn" id="smmActMore" data-act="actmore" style="display:none;width:100%;margin:12px 0 10px">Muat lebih banyak</button></div>';
      var aq = document.getElementById('smmActQ');
      if (aq && !aq.__b) { aq.__b = 1; aq.addEventListener('input', function () { ACT.q = this.value; ACT.n = 20; actList(); }); }
      // Layar besar ↔ sempit: tabel ↔ kartu.
      if (window.matchMedia) { var mq = window.matchMedia('(min-width:1025px)'), fn = function () { actList(); }; if (mq.addEventListener) mq.addEventListener('change', fn); else if (mq.addListener) mq.addListener(fn); }
    }
    actSyncSide(); actList();
    cachedJson('/api/smartmoney/insider-feed').then(function (j) {
      if (!j || j.ok === false) { if (!ACT.items) ACT.state = 'error'; }
      else if (j.missing) { ACT.state = 'missing'; ACT.items = null; }
      else {
        // Urut tanggal transaksi terbaru dulu (sama dengan feed baru); feed lama di cache masih urut "saat terbaca".
        ACT.items = (Array.isArray(j.items) ? j.items : []).slice().sort(function (x, y) {
          return (x.d < y.d ? 1 : x.d > y.d ? -1 : 0) || ((Date.parse(y.at || 0) || 0) - (Date.parse(x.at || 0) || 0)) || ((y.v || 0) - (x.v || 0));
        });
        ACT.state = 'ok';
      }
      if (S.sub === 'activity') actList();
    });
  }
  function setSub(v, noScroll) {
    if (v !== 'broker' && v !== 'insider' && v !== 'holder' && v !== 'screener' && v !== 'activity') v = 'broker';
    // Sub-halaman disembunyikan admin → pindah ke sub-halaman pertama yang tampil; bila semua mati, ke Screener.
    if (v !== 'screener' && smmSubs().indexOf(v) < 0) v = smmSubs()[0] || 'screener';
    if (v === 'screener' && !smmFull()) {
      var pv = window.__smmScrPending; window.__smmScrPending = null;
      if (smmLocked(pv && pv.view === 'stk' ? 'stockpro' : 'screener')) return;
      window.__smmScrPending = pv;   // overlay tidak ada → kartu kunci di halaman Screener
    }
    S.sub = v;
    try { localStorage.setItem('smm_sub', v); } catch (_) {}
    document.getElementById('smmPgBroker').hidden = v !== 'broker';
    document.getElementById('smmPgInsider').hidden = v !== 'insider';
    document.getElementById('smmPgHolder').hidden = v !== 'holder';
    document.getElementById('smmPgScreener').hidden = v !== 'screener';
    document.getElementById('smmPgActivity').hidden = v !== 'activity';
    root.setAttribute('data-smm-sub', v);
    syncControls();
    updateCompact();
    if (v === 'screener') showScreener();
    if (v === 'activity') showActivity();
    if (v === 'broker' && _dirty.broker) renderBroker();
    else if (v === 'broker') renderSankey();
    if (v === 'insider' && _dirty.insider) renderInsider();
    if (v === 'holder' && _dirty.holder) renderHolder();
    if (!noScroll) {
      var bar = document.getElementById('smmBar');
      var y = root.getBoundingClientRect().top + window.pageYOffset - stickyTop();
      if (window.pageYOffset > y) window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  }
  // Tinggi header + running ticker → posisi bar lengket
  // Tinggi area lengket di atas bilah (header + running ticker) SAAT KEDUANYA MENEMPEL di atas layar.
  // Dihitung dari posisi tempel (top CSS + tinggi), bukan posisi saat ini, supaya tidak meleset saat
  // ticker baru terisi / berubah tinggi sesudah halaman dibuka (dulu bilah tertutup ticker saat di-scroll).
  function stuckBottom(el) {
    if (!el) return 0;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.position === 'static' || cs.position === 'relative') return 0;
    var top = parseFloat(cs.top); if (!isFinite(top)) top = 0;
    return Math.max(top + el.offsetHeight, cs.position === 'fixed' ? el.getBoundingClientRect().bottom : 0);
  }
  function stickyTop() {
    var off = Math.max(stuckBottom(document.querySelector('.top-bar')), stuckBottom(document.getElementById('stockTicker')));
    return Math.max(0, Math.round(off));
  }
  var _stTop = -1;
  function updateSticky() {
    if (!root) return;
    var t = stickyTop();
    if (t !== _stTop) { _stTop = t; root.style.setProperty('--smm-top', t + 'px'); }
    updateCompact();
  }
  // Bilah lengket diringkas begitu halaman di-scroll melewati posisi aslinya. Patokannya penanda
  // nol-tinggi di atas bilah, jadi perubahan tinggi bilah tidak memicu bolak-balik.
  var _compact = false;
  function updateCompact() {
    if (!root) return;
    var bar = document.getElementById('smmBar'), sen = document.getElementById('smmBarSentry');
    if (!bar || !sen) return;
    var d = sen.getBoundingClientRect().top - stickyTop();
    var want = _compact ? d < -4 : d < -24;
    if (S.sub === 'screener' || !root.classList.contains('active')) want = false;
    if (want !== _compact) { _compact = want; bar.classList.toggle('smm-compact', want); }
  }
  function setCode(code) {
    code = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(code)) { toast('Kode saham tidak valid'); return; }
    S.code = code; S.skFocus = null; S.insName = null; S.insHl = null; S.actAll = false; S.insAll = false; S.hoMonth = null;
    var pending = _real[code] === undefined;
    if (pending) toast('Memuat data ' + code + '…');
    loadReal(code).then(function () {
      if (S.code !== code) return;              // user sudah pindah saham lain
      var g = G();
      actPresetDefault(g);
      if (!g.hasForeign) S.inv = 'all';
      defaultChips();
      if (S.broker && g.brokers.some(function (b) { return b.code === S.broker; }) && S.chips.indexOf(S.broker) < 0) { S.chips.push(S.broker); colorFor(S.broker); }
      if (S.person) { var own = g.trades.filter(function (t) { return normName(t.name) === normName(S.person); })[0]; S.insName = own ? own.name : null; }
      renderAll();
      if (g.real || g.hasBroker || g.hasInsider || g.hasHolder) { try { localStorage.setItem('smm_code', code); } catch (_) {} writeCache(code); }
    });
  }
  function addChip(code) {
    if (S.chips.indexOf(code) < 0) { S.chips.push(code); colorFor(code); toast(code + ' ditambahkan ke Broker Flow'); }
    delete S.hidden[code];
    renderFlowAll();
    var c = root.querySelector('.smm-chip[data-v="' + code + '"]');
    if (c) c.classList.add('flash');
  }

  var _lastActEl = null;   // tombol terakhir yang diklik → titik tempel pemilih tanggal di PC/tablet
  function onClick(e) {
    var el = e.target.closest && e.target.closest('[data-act]');
    if (!el || !root.contains(el)) {
      var m = document.getElementById('smmAddMenu'); if (m) m.classList.remove('open');
      return;
    }
    _lastActEl = el;
    var act = el.getAttribute('data-act'), v = el.getAttribute('data-v');
    switch (act) {
      case 'sub': setSub(v); break;
      case 'feedstock': shareCode(v); setCode(v); setSub('insider'); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
      case 'actside': ACT.side = v; ACT.n = 20; actSyncSide(); actList(); break;
      case 'actmore': ACT.n += 20; actList(); break;
      case 'load': closeSuggest(); doSearch(document.getElementById('smmCode').value); break;
      case 'person': e.stopPropagation(); openPerson(v); break;
      case 'bkpop': e.stopPropagation(); openBroker(v); break;
      case 'shclose': closeSheet(); break;
      case 'dppre': dpPreset(v); break;
      case 'dpstep': dpStep(v); break;
      case 'dpapply': dpApply(); break;
      case 'bpdate': bpDate(); break;
      case 'bptab': _bp.tab = v === 'pnl' ? 'pnl' : 'flow'; _bp.all = false; if (_bp.tab === 'pnl') bpLoadPx(); sheetRender(); break;
      case 'bpmode': _bp.mode = v; sheetRender(); break;
      case 'bpside': _bp.side = v; sheetRender(); break;
      case 'bpall': _bp.all = !_bp.all; sheetRender(); break;
      case 'bpchip': addChip(_bp.code); closeSheet(); break;
      case 'bpstock': closeSheet(); openCodeFromSearch(v); if (S.sub !== 'broker' && S.sub !== 'screener') setSub('broker'); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
      case 'pptx': e.stopPropagation(); _pp.txo = _pp.txo === v ? null : v; sheetRender(); break;
      case 'ppnetm': _pp.nm = v || null; _pp.nsel = null; _pp.nz = null; _pp.txo = null; _pp.all = false; sheetRender(); break;
      case 'ppmonth': {
        var ms = ppMonths(personData(_pp.name).tx);
        if (!ms.length) { toast('Belum ada data bulan untuk nama ini'); break; }
        openMonthPicker(ms, _pp.nm, function (m) { if (_pp) { _pp.nm = m; _pp.nsel = null; _pp.nz = null; _pp.txo = null; _pp.all = false; sheetRender(); } }, { all: 'Tampilkan semua bulan' });
      } break;
      case 'ppnz': e.stopPropagation(); netZoomStep(v); break;
      case 'ppnall': e.stopPropagation(); _pp.nall = !_pp.nall; _pp.nsel = null; _pp.nz = null; _pp.nzKey = null; sheetRender(); break;
      case 'ppnode': e.stopPropagation(); _pp.nsel = _pp.nsel === +v ? null : +v; sheetRender(); break;
      case 'ppnodex': e.stopPropagation(); _pp.nsel = null; sheetRender(); break;
      case 'ppname': _pp.name = v; _pp.q = ''; _pp.all = false; _pp.nsel = null; _pp.txo = null; _pp.nz = null; document.getElementById('smmSheetIn').scrollTop = 0; sheetRender(); break;
      case 'pptab': _pp.tab = v; _pp.all = false; sheetRender(); break;
      case 'ppall': _pp.all = !_pp.all; sheetRender(); break;
      case 'scripinfo': openSheet('scrip', renderScripPop); break;
      case 'ppdate': ppDate(); break;
      case 'ppfilter': { var nm = _pp.name; closeSheet(); setPerson(nm); } break;
      case 'ppstock': closeSheet(); shareCode(v); setCode(v); setSub('insider'); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
      case 'gobroker': if (S.broker) setBroker(S.broker); break;
      case 'goperson': if (S.person) setPerson(S.person); break;
      case 'clrbroker': e.stopPropagation(); S.broker = null; renderFilters(); renderBrokerProfile(); renderAction(); break;
      case 'clrperson': e.stopPropagation(); S.person = null; S.insName = null; S.personAll = false; renderFilters(); _dirty.insider = true; if (S.sub === 'insider') renderInsider(); break;
      case 'personall': S.personAll = !S.personAll; renderPersonProfile(); break;
      case 'homonth': S.hoMonth = v; renderHolder(); break;
      case 'hoside': S.hoSide = v; renderHoComp(getHolder(S.code)); break;
      case 'hochart': S.hochart = v; S.hoChart = v; renderHoChart(getHolder(S.code)); break;
      case 'gdate': openGlobalDate(); break;
      case 'cdate': openCardDate(v); break;
      case 'cdatex': clearCardDate(v); break;
      case 'metric': S.metric = v; syncControls(); buildFlow(); renderFlowInsight(); break;
      case 'pmode': S.priceMode = v; syncControls(); renderChips(); buildFlow(); break;
      case 'chipprice': S.showPrice = !S.showPrice; renderChips(); if (flowSeries.__price) flowSeries.__price.applyOptions({ visible: S.showPrice }); flowLegend(null); break;
      case 'chip': S.hidden[v] = !S.hidden[v]; renderChips(); if (S.flowView === 'story') renderFlowStory(); else { if (flowSeries[v]) flowSeries[v].applyOptions({ visible: !S.hidden[v] }); flowLegend(null); } renderVxv(); break;
      case 'flowview': if (S.flowView !== v) { S.flowView = v; syncControls(); buildFlow(); } break;
      case 'chipx': e.stopPropagation(); S.chips = S.chips.filter(function (c) { return c !== v; }); delete S.colors[v]; renderFlowAll(); break;
      case 'addopen': e.stopPropagation(); document.getElementById('smmAddMenu').classList.toggle('open'); break;
      case 'chipadd': addChip(v); break;
      case 'dprev': {
        var r1 = actRange();
        if (r1[0] > 0 && smmLimit7() && r1[0] - 1 < freeMinIdx(actDays(G()), lastDataIdx(G()))) { showUpgradePop(); break; }
        if (r1[0] > 0) setActRange(r1[0] - 1, r1[1] - 1, 'custom');
      } break;
      case 'actdate': openActDate(); break;
      case 'calday': setActRange(+v, +v, 'custom'); { var ab = document.getElementById('smmBSumCard'); if (ab && window.innerWidth < 1100) ab.scrollIntoView({ block: 'start', behavior: 'smooth' }); } break;
      case 'calmon': { var cp = S.cal.ym.split('-'), cd = new Date(Date.UTC(+cp[0], +cp[1] - 1 + +v, 1)); S.cal.ym = cd.toISOString().slice(0, 7); renderCal(); } break;
      case 'dnext': { var r2 = actRange(); if (r2[1] < G().nF - 1) setActRange(r2[0] + 1, r2[1] + 1, 'custom'); } break;
      case 'actsort':
        var side = el.getAttribute('data-side'), key = el.getAttribute('data-key');
        S.actSort = { side: side, key: key }; renderAction(); break;
      case 'actall': S.actAll = !S.actAll; renderAction(); break;
      case 'bkpick': addChip(v); S.skFocus = null; break;
      case 'obmetric': S.obMetric = v; syncControls(); renderOrbit(); break;
      case 'obview': S.obView = v; syncControls(); renderOrbit(); break;
      case 'bsview': S.bsView = v; S.bsAll = false; renderBSum(); break;
      case 'bsall': S.bsAll = !S.bsAll; renderBSum(); break;
      case 'obfocus': S.obFocus = v; renderOrbit(); break;
      case 'vxv': S.vxv = v; syncControls(); renderVxv(); break;
      case 'insrange': S.insRange = v; syncControls(); insRange(); break;
      case 'inssrc': S.insSrc = v; syncControls(); renderInsider(); break;
      case 'insname': e.stopPropagation(); S.insName = S.insName === v ? null : v; renderInsider(); break;
      case 'insall': S.insAll = !S.insAll; renderInsTable(); break;
      case 'insclear': S.insName = null; renderInsider(); break;
      case 'insrow':
        S.insHl = el.getAttribute('data-k');
        root.querySelectorAll('#smmInsTbl tr.hl, .smm-icard.hl').forEach(function (r) { r.classList.remove('hl'); });
        el.classList.add('hl');
        insRange(+v);
        document.getElementById('smmInsChart').scrollIntoView({ block: 'center', behavior: 'smooth' });
        break;
    }
  }
  function onChange(e) {
    var id = e.target.id;
    if (id === 'smmInv') { S.inv = e.target.value; S.skFocus = null; S.obFocus = null; renderAll(); }
    else if (id === 'smmActMode') { S.actMode = e.target.value; renderAction(); }
    else if (id === 'smmCalGrp') { S.cal.grp = e.target.value; renderCal(); }
    else if (id === 'smmObFocus') { S.obFocus = e.target.value; renderOrbit(); }
    else if (id === 'smmBpCode') {
      var bc = String(e.target.value || '').trim().toUpperCase().split(/[\s·]/)[0];
      if (brokerList().some(function (b) { return b.code === bc; })) { _bp.code = bc; _bp.data = null; _bp.all = false; sheetRender(); loadBrokerIdx(bc).then(function (j) { if (_bp && _bp.code === bc) { _bp.data = j || brokerLocal(bc); sheetRender(); } }); }
      else { toast('Kode broker tidak dikenal: ' + bc); e.target.value = _bp.code; }
    }
    else if (e.target.classList && e.target.classList.contains('smm-dp-in')) { if (e.target.value) dpPick(e.target.getAttribute('data-dp'), e.target.value); }
    else if (id === 'smmInsAct') { S.insAct = e.target.value; renderInsider(); }
  }

  // Tooltip (info "i", kode broker, sel heatmap) + tooltip sankey
  function popEl() {
    var p = document.getElementById('smmPop');
    if (!p) { p = document.createElement('div'); p.id = 'smmPop'; document.body.appendChild(p); }
    return p;
  }
  function ttEl() {
    var p = document.getElementById('smmTT');
    if (!p) { p = document.createElement('div'); p.id = 'smmTT'; document.body.appendChild(p); }
    return p;
  }
  function showPop(target) {
    var p = popEl();
    p.textContent = target.getAttribute('data-smm-tip');
    p.classList.add('show');
    var r = target.getBoundingClientRect();
    var w = p.offsetWidth, h = p.offsetHeight;
    var x = clamp(r.left + r.width / 2 - w / 2, 8, window.innerWidth - w - 8);
    var y = r.top - h - 8; if (y < 8) y = r.bottom + 8;
    p.style.left = x + 'px'; p.style.top = y + 'px';
  }
  function hidePop() { var p = document.getElementById('smmPop'); if (p) p.classList.remove('show'); }
  function onOver(e) {
    var t = e.target.closest && e.target.closest('[data-smm-tip]');
    if (t && root.contains(t)) showPop(t); else hidePop();
    var tt = document.getElementById('smmTT'); if (tt) tt.style.display = 'none';
  }
  function onOut() {}
  function onMove(e) {
    var tt = document.getElementById('smmTT');
    if (tt && tt.style.display === 'block') {
      var x = e.clientX + 14, y = e.clientY + 14;
      if (x + tt.offsetWidth > window.innerWidth - 8) x = e.clientX - tt.offsetWidth - 14;
      if (y + tt.offsetHeight > window.innerHeight - 8) y = e.clientY - tt.offsetHeight - 14;
      tt.style.left = x + 'px'; tt.style.top = y + 'px';
    }
  }

  function bind() {
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    // Cari nama di popup: daftar saran diperbarui tanpa kehilangan fokus
    root.addEventListener('input', function (e) {
      if (e.target.id !== 'smmPpQ' || !_pp) return;
      _pp.q = e.target.value; var pos = e.target.selectionStart;
      sheetRender();
      var q = document.getElementById('smmPpQ'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (_) {} }
    });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.id === 'smmPpQ' && _pp) {
        var b = root.querySelector('.smm-pp-sugg button'); if (b) b.click();
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('data-act') === 'bkpop') { e.preventDefault(); openBroker(e.target.getAttribute('data-v')); }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('data-act') === 'scripinfo') { e.preventDefault(); openSheet('scrip', renderScripPop); }
    });
    root.addEventListener('mouseover', onOver);
    root.addEventListener('mouseout', onOut);
    root.addEventListener('mousemove', onMove);
    root.addEventListener('mouseleave', function () { hidePop(); var tt = document.getElementById('smmTT'); if (tt) tt.style.display = 'none'; });
    document.addEventListener('click', function (e) {
      if (!root.contains(e.target)) { var m = document.getElementById('smmAddMenu'); if (m) m.classList.remove('open'); }
    });
    var codeIn = document.getElementById('smmCode'), drop = document.getElementById('smmDrop');
    codeIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); closeSuggest(); doSearch(e.target.value); codeIn.blur(); }
      else if (e.key === 'Escape') closeSuggest();
    });
    codeIn.addEventListener('input', function (e) { suggestSearch(e.target.value); });
    drop.addEventListener('mousedown', function (e) { e.preventDefault(); });   // jaga fokus input sampai klik selesai
    drop.addEventListener('click', function (e) {
      var it = e.target.closest('.search-item[data-sk]'); if (!it) return;
      e.stopPropagation();
      var k = it.getAttribute('data-sk'), v = it.getAttribute('data-v');
      closeSuggest(); codeIn.blur();
      if (k === 's') openCodeFromSearch(v); else if (k === 'b') setBroker(v); else setPerson(v);
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.smm-searchwrap')) closeSuggest(); });
    document.getElementById('smmCode').addEventListener('focus', function (e) { e.target.select(); });
    // Ganti tema → bangun ulang grafik dengan warna baru
    new MutationObserver(function () { if (!_built) return; if (S.sub === 'broker') { buildFlow(); renderSankey(); } else if (S.sub !== 'screener') buildInsChart(); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    var _cq = false;
    window.addEventListener('scroll', function () {
      if (_cq) return; _cq = true;
      window.requestAnimationFrame(function () { _cq = false; if (_built) updateSticky(); });
    }, { passive: true });
    var rt;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () { if (_built && root.classList.contains('active')) { updateSticky(); if (S.sub === 'broker') { renderSankey(); drawVxvMap(); } } }, 200);
    });
  }

  // keepSub=true: dipanggil dari menu samping (sub-halaman dipilih sesudahnya).
  // Tanpa itu (nav atas / bawah): bila sedang di Screener, kembali ke Broker Activity.
  var _resume = false;
  function open(keepSub) {
    if (!stkGate()) return;
    if (!smmAllowed()) { smmLocked('smartmoney'); return; }   // tanpa akses: overlay kunci, data tidak dimuat
    root = document.getElementById('page-smartmoney');
    if (!root) return;
    if (!_built) {
      root.innerHTML = skeleton();
      applySubVisibility();
      bind();
      defaultChips();
      _built = true;
      // Screener hanya dibuka dari menu samping → tidak dipulihkan saat halaman dibuka biasa.
      // Pengecualian: saat halaman dimuat ulang (restore()), Screener ikut dipulihkan.
      try { var sv = localStorage.getItem('smm_sub'); S.sub = sv === 'insider' || sv === 'holder' || sv === 'activity' || (_resume && sv === 'screener') ? sv : 'broker'; } catch (_) {}
      if (smmStkOnly()) S.sub = 'screener';
      // 1) Cache lokal → isi langsung tampil (tanpa layar loading)
      var C = readCache(), hyd = false;
      if (C) {
        var g0 = buildData(C.code, C.raw);
        if (g0) {
          _real[C.code] = g0; keepRaw(C.code, C.raw); S.code = C.code; hyd = true;
          if (Array.isArray(C.index) && C.index.length) _index = C.index.slice();
        }
      }
      // Belum ada cache: isi halaman disembunyikan sebentar lalu muncul halus begitu data saham
      // aktif siap (cara yang sama dengan Overview Tracker) — tanpa spinner / teks "memuat".
      if (!hyd) {
        root.classList.add('smm-loading');
        setTimeout(function () { root.classList.remove('smm-loading'); }, 8000);
      }
      renderAll();
      setSub(S.sub, true);
      if (hyd) setCode(S.code);
      // 2) Server: indeks → saham aktif (bila belum dari cache) → saham lain utk Radar di belakang
      loadIndex().then(function (codes) {
        if (hyd) { rebuildSuggest(); syncShared(); return revalidate(S.code); }
        var saved = null; try { saved = localStorage.getItem('smm_code'); } catch (_) {}
        var want = (window.ESCode && window.ESCode.get()) || saved || S.code;
        if (codes.indexOf(want) < 0 && saved) want = saved;   // kode bersama tak punya data Smart Money → pilihan terakhir di sini
        if (codes.length) S.code = codes.indexOf(want) >= 0 ? want : codes.indexOf(S.code) >= 0 ? S.code : codes[0];
        return loadReal(S.code).then(function () { setCode(S.code); root.classList.remove('smm-loading'); });
      }).then(function () {
        return loadSum().then(function (sm) {
          if (!sm) return Promise.all(universe().map(loadReal));
          return loadOhlc().then(function (a) { _ohlcJ = a; });
        });
      }).then(function () {
        if (S.sub === 'broker' && G().hasBroker) renderRadar(); else _dirty.broker = true;
        rebuildSuggest();
      });
    } else if (!keepSub && S.sub === 'screener' && smmSubs().length) {
      setSub('broker', true);
      syncShared();
    } else {
      if (S.sub === 'broker') renderSankey(); // lebar container bisa berubah saat halaman tersembunyi
      syncShared();
    }
    updateSticky();
  }

  // ─────────── Injeksi (admin + user yang diizinkan switch Smart Money) ───────────
  function inject() {
    if (document.getElementById('page-smartmoney')) return;
    // Saklar admin OFF: menu Smart Money & Screener tidak dipasang; StockPro tetap (Broker & Insider disembunyikan di dalamnya).
    var st = document.createElement('style'); st.id = 'smmStyle'; st.textContent = CSS; document.head.appendChild(st);

    var pages = document.querySelectorAll('.page');
    var page = document.createElement('div');
    page.className = 'page'; page.id = 'page-smartmoney';
    // Sisipkan setelah halaman Tracker (sebelum footer) supaya urutan tampilan rapi.
    var anchor = document.getElementById('page-tracker') || pages[pages.length - 1];
    if (anchor) anchor.parentNode.insertBefore(page, anchor.nextSibling); else document.body.appendChild(page);

    var menuOn = smmMenuOn();   // OFF: nav atas/bawah & grup menu samping tidak dibuat (Screener & StockPro tetap)
    var tabs = document.querySelector('.nav-tabs');
    if (tabs && menuOn) {
      var tab = document.createElement('div');
      tab.className = 'nav-tab smm-nav';
      tab.setAttribute('onclick', "showPage('smartmoney');SmartMoney.open()");
      tab.innerHTML = '<span class="smm-nav-ico" aria-hidden="true">💰</span><span class="smm-nav-lbl"> Smart Money</span>';
      tab.title = 'Smart Money';
      if (!smmAllowed()) tab.classList.add('smm-locked');
      var tr = document.getElementById('tabTracker');
      if (tr && tr.parentNode === tabs) tabs.insertBefore(tab, tr.nextSibling); else tabs.appendChild(tab);
    }
    var bn = document.getElementById('bottomNav');
    if (bn && menuOn) {
      var b = document.createElement('button');
      b.className = 'bottom-nav-item'; b.id = 'bn-smartmoney'; b.type = 'button';
      b.setAttribute('onclick', "showPageMobile('smartmoney',this);SmartMoney.open()");
      b.innerHTML = '<span class="bn-icon">💰</span>Smart $';
      bn.appendChild(b);
    }
    var an = document.getElementById('acctNav');
    if (an) {
      // Menu samping: grup Smart Money hanya berisi 3 halaman utama; Screener jadi menu tersendiri
      // (hanya di menu samping, tidak ditambahkan ke nav atas).
      var go = function (e) {
        var btn = e.target.closest('button[data-smm-go]'); if (!btn) return;
        e.preventDefault(); e.stopPropagation();
        var menu = document.getElementById('acctMenu'), wrap = document.getElementById('acctWrap');
        if (menu) menu.classList.remove('open'); if (wrap) wrap.classList.remove('menu-open');
        if (!smmAllowed()) { if (smmLocked('smartmoney')) return; }
        window.__smmStkOnly = btn.getAttribute('data-smm-view') === 'stk';
        if (!stkGate()) return;
        if (btn.getAttribute('data-smm-sub') === 'screener' && !smmFull()) {
          if (smmLocked(btn.getAttribute('data-smm-view') === 'stk' ? 'stockpro' : 'screener')) return;
        }
        if (typeof window.showPage === 'function') window.showPage('smartmoney');
        open(true);
        var sub = btn.getAttribute('data-smm-sub');
        if (sub === 'screener') window.__smmScrPending = { view: btn.getAttribute('data-smm-view') || null };
        if (sub) setSub(sub, true);
        var sel = btn.getAttribute('data-smm-go');
        setTimeout(function () {
          var t = sel && document.querySelector(sel);
          if (!t) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
          window.scrollTo({ top: Math.max(0, t.getBoundingClientRect().top + window.pageYOffset - stickyTop() - 70), behavior: 'smooth' });
        }, 80);
      };
      var vis = smmSubs();
      var subs = [['Broker Activity', 'broker'], ['Insider', 'insider'], ['Insider Activity', 'activity'], ['Kepemilikan', 'holder']]
        .filter(function (s) { return vis.indexOf(s[1]) >= 0; });
      var grp = document.createElement('div');
      grp.className = 'acct-nav-group open'; grp.setAttribute('data-page', 'smartmoney');
      // Sub-menu tampil bawaan di semua perangkat (bisa ditutup lewat ▾). acct-nav.js membaca status
      // buka-tutup dari localStorage 'es_nav_open'; isi 'terbuka' bila pengguna belum pernah mengaturnya.
      try {
        var navOpen = JSON.parse(localStorage.getItem('es_nav_open') || '{}') || {};
        if (!('smartmoney' in navOpen)) { navOpen.smartmoney = true; localStorage.setItem('es_nav_open', JSON.stringify(navOpen)); }
      } catch (_) {}
      grp.innerHTML = '<div class="acct-nav-head"><button type="button" class="acct-nav-page" data-smm-go=""><span class="acct-nav-ico" aria-hidden="true">💰</span>Smart Money</button>' +
        '<button type="button" class="acct-nav-tgl" data-tgl="smartmoney" aria-expanded="true" aria-label="Tampilkan/sembunyikan sub-menu Smart Money" title="Tampilkan/sembunyikan sub-menu"><span class="acct-nav-chev" aria-hidden="true"></span></button></div>' +
        '<div class="acct-nav-subs">' +
        subs.map(function (s) { return '<button type="button" class="acct-nav-sub" data-smm-sub="' + s[1] + '" data-smm-go="">' + s[0] + '</button>'; }).join('') + '</div>';
      if (menuOn) { an.appendChild(grp); grp.addEventListener('click', go); }
      if (menuOn) {
      var scr = document.createElement('div');
      scr.className = 'acct-nav-group'; scr.setAttribute('data-page', 'smm-screener');
      scr.innerHTML = '<button type="button" class="acct-nav-page" data-smm-sub="screener" data-smm-go=""><span class="acct-nav-ico" aria-hidden="true">🎯</span>Screener' + (smmFull() ? '' : ' 🔒') + '</button>';
      an.appendChild(scr);
      scr.addEventListener('click', go);
      }
      // StockPro: halaman Per Saham dipisah dari Screener. Hanya di bilah samping.
      var spro = document.createElement('div');
      spro.className = 'acct-nav-group'; spro.setAttribute('data-page', 'smm-stockpro');
      spro.innerHTML = '<button type="button" class="acct-nav-page" data-smm-sub="screener" data-smm-view="stk" data-smm-go=""><span class="acct-nav-ico" aria-hidden="true">⚡</span>StockPro' + (smmFull() ? '' : ' 🔒') + '</button>';
      an.appendChild(spro);
      spro.addEventListener('click', go);
    }
    if (location.hash === '#smartmoney' && menuOn && typeof window.showPage === 'function') { window.showPage('smartmoney'); open(); }
  }

  // Dipanggil refresh-btn.js setelah browser di-refresh: buka lagi halaman Smart Money
  // beserta sub-tab terakhir (Broker / Insider / Kepemilikan / Screener).
  function restore() {
    if (!smmMenuOn()) {   // Smart Money dimatikan admin: hanya StockPro yang dipulihkan
      var sv = null, vw = null; try { sv = localStorage.getItem('smm_sub'); vw = localStorage.getItem('sx_view'); } catch (_) {}
      if (sv !== 'screener' || vw !== 'stk') return;
      window.__smmStkOnly = true; window.__smmScrPending = { view: 'stk' };
    }
    _resume = true;
    try {
      if (typeof window.showPage === 'function') window.showPage('smartmoney');
      open(true);
    } finally { _resume = false; }
  }

  // Buka Screener › Screening (dulu sub-menu Pasar Live). Dipakai acct-nav.js (tautan Home)
  // dan plSetView('screening') di index.html. Kunci akses sama dengan menu Screener.
  function openScreening() {
    if (!smmMenuOn()) return;
    if (!smmAllowed()) { smmLocked('smartmoney'); return; }
    if (!smmFull()) { if (smmLocked('screener')) return; }
    if (typeof window.showPage === 'function') window.showPage('smartmoney');
    open(true);
    if (!_built) return;
    window.__smmScrPending = { view: 'scrn' };
    setSub('screener', true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  // Buka sub-halaman Smart Money langsung (Broker Activity / Insider / Kepemilikan / Screener / StockPro).
  // Dipakai acct-nav.js untuk tautan dari Home (#go=smartmoney/<label>). view 'stk' = StockPro.
  // Logika kunci akses sama dengan klik di bilah samping.
  function openSub(sub, view) {
    window.__smmStkOnly = sub === 'screener' && view === 'stk';
    if (!stkGate()) return;   // Smart Money dimatikan admin: hanya StockPro
    if (!smmAllowed()) { if (smmLocked('smartmoney')) return; }
    if (sub === 'screener' && !smmFull()) {
      if (smmLocked(view === 'stk' ? 'stockpro' : 'screener')) return;
    }
    if (typeof window.showPage === 'function') window.showPage('smartmoney');
    open(true);
    if (sub === 'screener') window.__smmScrPending = { view: view || null };
    if (sub) setSub(sub, true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  // Dari notifikasi insider: buka Smart Money › Insider (saham terkait) lalu popup orang tsb.
  function openPersonFrom(name, code) {
    if (!name) return;
    if (!stkGate()) return;
    if (!smmAllowed()) { if (smmLocked('smartmoney')) return; }
    if (typeof window.showPage === 'function') window.showPage('smartmoney');
    open(true);
    if (smmSubs().indexOf('insider') >= 0) setSub('insider', true);
    if (code && /^[A-Z0-9]{2,6}$/.test(String(code).toUpperCase()) && _built) { try { setCode(String(code).toUpperCase()); } catch (_) {} }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(function () { openPerson(name); }, 150);
  }
  window.SmartMoney = { open: open, restore: restore, openScreening: openScreening, openSub: openSub, openPerson: openPersonFrom };

  // Tunggu hasil /api/me (window.__ES_IS_ADMIN & window.__ES_SMM di-set oleh _ensureAccess).
  // Menu tampil untuk admin, atau user yang diizinkan (switch Smart Money di panel admin).
  var tries = 0;
  function waitAdmin() {
    if (window.__ES_IS_ADMIN === true || window.__ES_SMM) { inject(); return; }   // tanpa akses: menu tampil terkunci (overlay)
    if (++tries < 300) setTimeout(waitAdmin, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', waitAdmin);
  else waitAdmin();
})();
