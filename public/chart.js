/* ══════════════════════════════════════════════════════════════════════
 * Economstock Terminal — Menu "Chart" (tata letak gaya TradingView)
 *
 * Akses diatur admin › Pengaturan Fitur › "Akses Menu Chart":
 *   admin (bawaan) · tracker (pelanggan aktif Tracker & Full) · all (semua user login).
 * Akun tanpa akses tidak melihat menunya sama sekali (server juga menolak datanya).
 *
 * Tata letak:
 *   ┌ bar atas  : cari saham · 1D/1W/1M · jenis chart · Indikator · layout (1 │ 2 kiri-kanan │ 2 atas-bawah │ 4)
 *   ├ bar kiri  : kursor · magnet · garis horizontal · garis tren · hapus terakhir · hapus semua · reset tampilan
 *   ├ area chart: 1–4 chart, masing-masing panel harga + panel indikator (RSI, MACD, dst) di bawahnya
 *   ├ panel kanan: watchlist + info saham (bisa disembunyikan)
 *   └ bar bawah : rentang 1M … Max · skala % / log / auto
 *
 * Data: /api/chart?code=KODE (R2 chart/{KODE}.json: histori Max + data harian mesin).
 * Bila belum ada di R2: jatuh ke /ohlc.json (±18 bulan, tanpa volume).
 *
 * Modul BERDIRI SENDIRI (aturan protected-areas): halaman #page-chart, tab nav, item bottom-nav,
 * dan item menu di bilah samping disuntikkan lewat JS (tidak ada tab nav atas / bawah). Navigasi memakai showPage() yang ada.
 * Library: lightweight-charts 4.2 (sudah dimuat index.html). Setelan disimpan di localStorage.
 * ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var LS_KEY = 'es_chart_v1';
  var DAY = 86400;
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var DOW = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  var PALETTE = ['#f59e0b', '#3b82f6', '#ec4899', '#14b8a6', '#8b5cf6', '#ef4444', '#22c55e', '#06b6d4', '#a855f7', '#eab308'];

  // ─────────────────────────── Util ───────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function nf(v, dec) {
    if (v == null || !isFinite(v)) return '—';
    return Number(v).toLocaleString('id-ID', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
  }
  function fmtPrice(v) {
    if (v == null || !isFinite(v)) return '—';
    var a = Math.abs(v);
    return nf(v, a >= 1000 || Number.isInteger(v) ? (Number.isInteger(v) ? 0 : 2) : a >= 1 ? 2 : 4);
  }
  function fmtBig(v) {
    if (v == null || !isFinite(v)) return '—';
    var a = Math.abs(v), s;
    if (a >= 1e12) s = nf(a / 1e12, 2) + ' T';
    else if (a >= 1e9) s = nf(a / 1e9, 2) + ' M';
    else if (a >= 1e6) s = nf(a / 1e6, 2) + ' Jt';
    else if (a >= 1e3) s = nf(a / 1e3, 1) + ' rb';
    else s = nf(a, 0);
    return (v < 0 ? '−' : '') + s;
  }
  function fmtDate(t, long) {
    var d = new Date(t * 1000);
    var s = d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + (long ? d.getUTCFullYear() : "'" + String(d.getUTCFullYear()).slice(2));
    return long ? DOW[d.getUTCDay()] + ', ' + s : s;
  }
  function cssVar(name, fb) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return (v && v.trim()) || fb;
  }
  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function hexA(hex, a) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return hex;
    var n = parseInt(m[1], 16);
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function LW() { return window.LightweightCharts; }
  function uid() { return Math.random().toString(36).slice(2, 9); }
  function debounce(fn, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); }; }

  // ─────────────────────────── Matematika indikator ───────────────────────────
  // Semua fungsi menerima array angka (boleh null) dan mengembalikan array sepanjang input.
  function sma(src, n) {
    var out = new Array(src.length).fill(null), sum = 0, cnt = 0, q = [];
    for (var i = 0; i < src.length; i++) {
      var x = src[i];
      if (x == null) { out[i] = null; continue; }
      q.push(x); sum += x; cnt++;
      if (q.length > n) { sum -= q.shift(); cnt--; }
      out[i] = q.length === n ? sum / n : null;
    }
    return out;
  }
  function ema(src, n) {
    var out = new Array(src.length).fill(null), k = 2 / (n + 1), prev = null, seed = [], i;
    for (i = 0; i < src.length; i++) {
      var x = src[i];
      if (x == null) continue;
      if (prev == null) {
        seed.push(x);
        if (seed.length === n) { prev = seed.reduce(function (a, b) { return a + b; }, 0) / n; out[i] = prev; }
        continue;
      }
      prev = x * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }
  function rma(src, n) {   // Wilder
    var out = new Array(src.length).fill(null), prev = null, seed = [];
    for (var i = 0; i < src.length; i++) {
      var x = src[i];
      if (x == null) continue;
      if (prev == null) {
        seed.push(x);
        if (seed.length === n) { prev = seed.reduce(function (a, b) { return a + b; }, 0) / n; out[i] = prev; }
        continue;
      }
      prev = (prev * (n - 1) + x) / n;
      out[i] = prev;
    }
    return out;
  }
  function wma(src, n) {
    var out = new Array(src.length).fill(null), den = n * (n + 1) / 2;
    for (var i = n - 1; i < src.length; i++) {
      var s = 0, ok = true;
      for (var j = 0; j < n; j++) { var x = src[i - j]; if (x == null) { ok = false; break; } s += x * (n - j); }
      out[i] = ok ? s / den : null;
    }
    return out;
  }
  function stdev(src, n) {
    var m = sma(src, n), out = new Array(src.length).fill(null);
    for (var i = n - 1; i < src.length; i++) {
      if (m[i] == null) continue;
      var s = 0;
      for (var j = 0; j < n; j++) { var d = src[i - j] - m[i]; s += d * d; }
      out[i] = Math.sqrt(s / n);
    }
    return out;
  }
  function highest(src, n) {
    var out = new Array(src.length).fill(null);
    for (var i = n - 1; i < src.length; i++) { var m = -Infinity; for (var j = 0; j < n; j++) if (src[i - j] > m) m = src[i - j]; out[i] = m; }
    return out;
  }
  function lowest(src, n) {
    var out = new Array(src.length).fill(null);
    for (var i = n - 1; i < src.length; i++) { var m = Infinity; for (var j = 0; j < n; j++) if (src[i - j] < m) m = src[i - j]; out[i] = m; }
    return out;
  }
  function trueRange(B) {
    return B.h.map(function (h, i) {
      if (!i) return h - B.l[i];
      var pc = B.c[i - 1];
      return Math.max(h - B.l[i], Math.abs(h - pc), Math.abs(B.l[i] - pc));
    });
  }
  function zip(a, b, f) { return a.map(function (x, i) { return x == null || b[i] == null ? null : f(x, b[i]); }); }
  function shift(src, k) {   // k > 0: geser ke kanan (nilai lama tampil k bar kemudian)
    var out = new Array(src.length).fill(null);
    for (var i = 0; i < src.length; i++) { var j = i - k; if (j >= 0 && j < src.length) out[i] = src[j]; }
    return out;
  }
  function srcOf(B, s) {
    if (s === 'open') return B.o;
    if (s === 'high') return B.h;
    if (s === 'low') return B.l;
    if (s === 'hl2') return B.h.map(function (h, i) { return (h + B.l[i]) / 2; });
    if (s === 'hlc3') return B.h.map(function (h, i) { return (h + B.l[i] + B.c[i]) / 3; });
    return B.c;
  }

  // ─────────────────────────── Analisis otomatis (tombol "Analisis") ───────────────────────────
  // Penanda bantu baca chart, dihitung dari bar timeframe aktif. Bukan rekomendasi jual/beli.
  //   pivot H/L            : puncak / lembah yang lebih tinggi / rendah dari 5 bar di kiri & kanannya (zigzag)
  //   support / resistance : terendah / tertinggi 60 bar terakhir
  //   tren                 : posisi harga terhadap EMA 20 & EMA 50 · RSI 14 & MACD 12-26-9 standar
  function anaCalc(B) {
    var n = B && B.c ? B.c.length : 0;
    if (n < 35) return null;
    var k = 5, piv = [], i, j;
    for (i = Math.max(k, n - 200); i < n - k; i++) {
      var hi = true, lo = true;
      for (j = i - k; j <= i + k; j++) { if (B.h[j] > B.h[i]) hi = false; if (B.l[j] < B.l[i]) lo = false; }
      if (hi === lo) continue;
      piv.push(hi ? { i: i, v: B.h[i], h: true } : { i: i, v: B.l[i], h: false });
    }
    var zz = [];   // pivot sejenis berurutan → ambil yang paling ekstrem, supaya H dan L selalu bergantian
    piv.forEach(function (q) {
      var z = zz[zz.length - 1];
      if (z && z.h === q.h) { if (q.h ? q.v >= z.v : q.v <= z.v) zz[zz.length - 1] = q; } else zz.push(q);
    });
    var res = -Infinity, sup = Infinity;
    for (i = Math.max(0, n - 60); i < n; i++) { if (B.h[i] > res) res = B.h[i]; if (B.l[i] < sup) sup = B.l[i]; }
    var e20 = ema(B.c, 20), e50 = ema(B.c, 50), r = INDS.rsi.calc(B, { n: 14, ma: 0 }).v, m = INDS.macd.calc(B, { f: 12, s: 26, g: 9 });
    var last = B.c[n - 1], cross = null;
    for (i = n - 1; i > Math.max(0, n - 250); i--) {
      if (m.m[i - 1] == null || m.sg[i - 1] == null) break;
      if (m.m[i - 1] <= m.sg[i - 1] && m.m[i] > m.sg[i]) { cross = { i: i, up: true }; break; }
      if (m.m[i - 1] >= m.sg[i - 1] && m.m[i] < m.sg[i]) { cross = { i: i, up: false }; break; }
    }
    var a = e20[n - 1], b = e50[n - 1];
    var trend = b == null || a == null ? 0 : last > a && last > b ? 1 : last < a && last < b ? -1 : 0;
    return { n: n, zz: zz, res: res, sup: sup, rsi: r[n - 1], macdUp: m.m[n - 1] != null && m.m[n - 1] > m.sg[n - 1],
      cross: cross, crossT: cross ? B.t[cross.i] : null, trend: trend, last: last };
  }
  // Struktur pasar ala Smart Money Concepts: penutupan menembus swing terakhir.
  // Searah tren = BOS (break of structure), berlawanan arah = CHoCH (change of character).
  function smcCalc(B, k) {
    var n = B.c.length, piv = [], i, j, ev = [], hi = null, lo = null, tr = 0;
    for (i = k; i < n - k; i++) {
      var h = true, l = true;
      for (j = i - k; j <= i + k; j++) { if (B.h[j] > B.h[i]) h = false; if (B.l[j] < B.l[i]) l = false; }
      if (h) piv.push({ i: i, v: B.h[i], h: true });
      if (l) piv.push({ i: i, v: B.l[i], h: false });
    }
    var pi = 0;
    for (j = 0; j < n; j++) {
      while (pi < piv.length && piv[pi].i + k <= j) { var q = piv[pi++]; if (q.h) hi = { i: q.i, v: q.v }; else lo = { i: q.i, v: q.v }; }
      if (hi && !hi.x && B.c[j] > hi.v) { ev.push({ from: hi.i, i: j, v: hi.v, up: true, kind: tr < 0 ? 'CHoCH' : 'BOS' }); tr = 1; hi.x = 1; }
      if (lo && !lo.x && B.c[j] < lo.v) { ev.push({ from: lo.i, i: j, v: lo.v, up: false, kind: tr > 0 ? 'CHoCH' : 'BOS' }); tr = -1; lo.x = 1; }
    }
    return { ev: ev, trend: tr, piv: piv };
  }
  // Fair Value Gap: celah 3 candle (low candle ke-3 > high candle ke-1 → bullish, sebaliknya bearish) yang belum tertutup.
  function fvgCalc(B, maxEach) {
    var n = B.c.length, out = [], nb = 0, ns = 0;
    for (var i = n - 1; i >= Math.max(2, n - 300) && (nb < maxEach || ns < maxEach); i--) {
      var bull = B.l[i] > B.h[i - 2], bear = B.h[i] < B.l[i - 2];
      if (!bull && !bear) continue;
      var top = bull ? B.l[i] : B.l[i - 2], bot = bull ? B.h[i - 2] : B.h[i];
      if ((top - bot) / B.c[i] < 0.004) continue;
      var filled = false;
      for (var j = i + 1; j < n; j++) if (bull ? B.l[j] <= bot : B.h[j] >= top) { filled = true; break; }
      if (filled) continue;
      if (bull && nb < maxEach) { out.push({ i: i - 1, top: top, bot: bot, up: true }); nb++; }
      else if (bear && ns < maxEach) { out.push({ i: i - 1, top: top, bot: bot, up: false }); ns++; }
    }
    return out;
  }
  // Stockpick (tracker.json): hanya terbuka bagi paket Tracker / Full / admin (server menolak yang lain).
  var _trk = null;
  function loadTracker() {
    if (!_trk) _trk = fetch('/tracker.json', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    return _trk;
  }
  function picksOf(t, code) {
    if (!t) return [];
    return (t.openList || []).concat(t.pendingList || []).filter(function (r) { return r && r.ticker === code && +r.entry > 0; })
      .sort(function (a, b) { return String(b.openDate).localeCompare(String(a.openDate)); });
  }
  function consOf(code) {
    if (document.body.classList.contains('scope-tracker')) return null;
    try {
      var c = typeof DATA !== 'undefined' && DATA && DATA.consensus_summary && DATA.consensus_summary[code];
      if (!c || !(+c.target > 0)) return null;
      var rows = ((DATA.consensus_slim && DATA.consensus_slim[code]) || []).filter(function (r) { return +r.target_price > 0 && r.date; });
      rows.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      var seen = {}, latest = rows.filter(function (r) { var k = firmShort(r.firm).toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; });
      return { avg: +c.target, hi: +c.high || null, lo: +c.low || null, total: +c.total || rows.length, buy: +c.buy || 0, neutral: +c.neutral || 0, sell: +c.sell || 0, rows: rows, latest: latest };
    } catch (_) { return null; }
  }
  function consKey(r) { return firmShort(r.firm).toLowerCase() + '|' + String(r.date).slice(0, 10); }
  function isoT(d) { var t = Date.parse(String(d).slice(0, 10) + 'T00:00:00Z'); return isFinite(t) ? t / 1000 : null; }
  var ANA_LAYERS = [
    ['hl', 'Titik H/L & zigzag'], ['sr', 'Support & resistance 60 bar'], ['smc', 'Struktur BOS / CHoCH'], ['fvg', 'Fair Value Gap'],
    ['proj', 'Panah proyeksi'], ['osc', 'Zona RSI & cross MACD']
  ];
  function firmShort(f) { return String(f || '').replace(/^PT\.?\s+/i, '').replace(/\s+(Sekuritas|Securities)\s+Indonesia$/i, ' $1').replace(/\s+Tbk\.?$/i, ''); }
  function clip(t, n) { return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; }
  function anaOn(k) { return !S.anaL || S.anaL[k] !== false; }
  function rsiTxt(v) { return v == null ? '—' : v >= 70 ? 'Overbought' : v <= 30 ? 'Oversold' : 'Netral'; }
  function trendTxt(t) { return t > 0 ? 'Condong naik' : t < 0 ? 'Condong turun' : 'Sideways'; }
  // Waktu bar ke depan (ruang panah proyeksi): hari bursa / minggu / bulan berikutnya.
  function futureTimes(t, tf, k) {
    var out = [];
    for (var i = 0; i < k; i++) {
      if (tf === 'M') { var d = new Date(t * 1000); t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000; }
      else if (tf === 'W') t += 7 * DAY;
      else { do { t += DAY; } while (new Date(t * 1000).getUTCDay() % 6 === 0); }
      out.push(t);
    }
    return out;
  }
  // Target harga rata-rata konsensus (data.json). Paket Tracker tidak membuka Dashboard → tidak dipakai.
  function consTarget(code) {
    if (document.body.classList.contains('scope-tracker')) return null;
    try { var c = typeof DATA !== 'undefined' && DATA && DATA.consensus_summary && DATA.consensus_summary[code]; return c && +c.target > 0 ? +c.target : null; } catch (_) { return null; }
  }

  // ─────────────────────────── Strategi (aturan trading dari rumus publik) ───────────────────────────
  // pos[i] = 1 (pegang) / 0 (keluar). Beli & jual di harga penutupan bar saat posisi berubah.
  // Hasil uji: tanpa biaya transaksi & tanpa short, hanya untuk membandingkan aturan di saham yang sedang dibuka.
  function stratOut(B, pos, extra) {
    var n = B.c.length, mk = [], tr = [], e = null, i;
    for (i = 1; i < n; i++) {
      if (pos[i] === 1 && pos[i - 1] !== 1) { e = { i: i, p: B.c[i] }; mk.push({ i: i, up: true, text: 'Beli', col: '#22c55e', shape: 'arrowUp' }); }
      else if (pos[i] !== 1 && pos[i - 1] === 1 && e) { var r = (B.c[i] / e.p - 1) * 100; tr.push(r); mk.push({ i: i, up: false, text: 'Jual ' + (r >= 0 ? '+' : '') + nf(r, 1) + '%', col: '#ef4444', shape: 'arrowDown' }); e = null; }
    }
    var w = tr.filter(function (x) { return x > 0; }).length, tot = tr.reduce(function (a, x) { return a * (1 + x / 100); }, 1);
    var st = tr.length ? tr.length + ' trade · WR ' + nf(w / tr.length * 100, 0) + '% · total ' + (tot >= 1 ? '+' : '') + nf((tot - 1) * 100, 1) + '%' : 'belum ada trade selesai';
    if (e) { var f = (B.c[n - 1] / e.p - 1) * 100; st += ' · posisi jalan ' + (f >= 0 ? '+' : '') + nf(f, 1) + '%'; }
    var o = { _mk: mk.slice(-40).concat((extra && extra._mk) || []), _stat: st,
      _st: { n: tr.length, wr: tr.length ? w / tr.length * 100 : null, total: tr.length ? (tot - 1) * 100 : null, open: e ? (B.c[n - 1] / e.p - 1) * 100 : null } };
    if (extra) for (var k in extra) if (k !== '_mk') o[k] = extra[k];
    return o;
  }

  // ─────────────────────────── Daftar indikator ───────────────────────────
  // overlay: true → digambar di panel harga · false → panel sendiri di bawah.
  // params: angka yang bisa diubah user · out: garis keluaran (warna bisa diubah).
  // levels: garis bantu horizontal di panel (mis. RSI 30/70).
  var SRC_OPT = ['close', 'open', 'high', 'low', 'hl2', 'hlc3'];
  var INDS = {
    sma: { name: 'Moving Average (SMA)', short: 'MA', overlay: true, grp: 'Tren',
      params: [{ k: 'n', label: 'Periode', def: 20, min: 1, max: 500 }, { k: 'src', label: 'Sumber', def: 'close', opt: SRC_OPT }],
      out: [{ k: 'v', label: 'MA', color: '#f59e0b' }],
      calc: function (B, p) { return { v: sma(srcOf(B, p.src), p.n) }; } },
    ema: { name: 'Exponential MA (EMA)', short: 'EMA', overlay: true, grp: 'Tren',
      params: [{ k: 'n', label: 'Periode', def: 50, min: 1, max: 500 }, { k: 'src', label: 'Sumber', def: 'close', opt: SRC_OPT }],
      out: [{ k: 'v', label: 'EMA', color: '#3b82f6' }],
      calc: function (B, p) { return { v: ema(srcOf(B, p.src), p.n) }; } },
    wma: { name: 'Weighted MA (WMA)', short: 'WMA', overlay: true, grp: 'Tren',
      params: [{ k: 'n', label: 'Periode', def: 20, min: 1, max: 500 }, { k: 'src', label: 'Sumber', def: 'close', opt: SRC_OPT }],
      out: [{ k: 'v', label: 'WMA', color: '#ec4899' }],
      calc: function (B, p) { return { v: wma(srcOf(B, p.src), p.n) }; } },
    vwma: { name: 'Volume Weighted MA (VWMA)', short: 'VWMA', overlay: true, grp: 'Tren',
      params: [{ k: 'n', label: 'Periode', def: 20, min: 1, max: 500 }],
      out: [{ k: 'v', label: 'VWMA', color: '#14b8a6' }],
      calc: function (B, p) {
        var pv = sma(B.c.map(function (c, i) { return c * B.v[i]; }), p.n), vv = sma(B.v, p.n);
        return { v: zip(pv, vv, function (a, b) { return b ? a / b : null; }) };
      } },
    bb: { name: 'Bollinger Bands', short: 'BB', overlay: true, grp: 'Volatilitas',
      params: [{ k: 'n', label: 'Periode', def: 20, min: 2, max: 300 }, { k: 'mult', label: 'Std dev', def: 2, min: 0.1, max: 10, step: 0.1 }],
      out: [{ k: 'u', label: 'Atas', color: '#8b5cf6' }, { k: 'm', label: 'Tengah', color: '#f59e0b' }, { k: 'd', label: 'Bawah', color: '#8b5cf6' }],
      calc: function (B, p) {
        var m = sma(B.c, p.n), sd = stdev(B.c, p.n);
        return { m: m, u: zip(m, sd, function (a, s) { return a + p.mult * s; }), d: zip(m, sd, function (a, s) { return a - p.mult * s; }) };
      } },
    kc: { name: 'Keltner Channel', short: 'KC', overlay: true, grp: 'Volatilitas',
      params: [{ k: 'n', label: 'Periode EMA', def: 20, min: 2, max: 300 }, { k: 'atr', label: 'Periode ATR', def: 10, min: 1, max: 300 }, { k: 'mult', label: 'Pengali', def: 2, min: 0.1, max: 10, step: 0.1 }],
      out: [{ k: 'u', label: 'Atas', color: '#06b6d4' }, { k: 'm', label: 'Tengah', color: '#3b82f6' }, { k: 'd', label: 'Bawah', color: '#06b6d4' }],
      calc: function (B, p) {
        var m = ema(B.c, p.n), a = rma(trueRange(B), p.atr);
        return { m: m, u: zip(m, a, function (x, y) { return x + p.mult * y; }), d: zip(m, a, function (x, y) { return x - p.mult * y; }) };
      } },
    dc: { name: 'Donchian Channel', short: 'DC', overlay: true, grp: 'Volatilitas',
      params: [{ k: 'n', label: 'Periode', def: 20, min: 2, max: 300 }],
      out: [{ k: 'u', label: 'Atas', color: '#22c55e' }, { k: 'm', label: 'Tengah', color: '#a855f7' }, { k: 'd', label: 'Bawah', color: '#ef4444' }],
      calc: function (B, p) {
        var u = highest(B.h, p.n), d = lowest(B.l, p.n);
        return { u: u, d: d, m: zip(u, d, function (a, b) { return (a + b) / 2; }) };
      } },
    ichi: { name: 'Ichimoku Cloud', short: 'Ichimoku', overlay: true, grp: 'Tren',
      params: [{ k: 't', label: 'Tenkan', def: 9, min: 1, max: 100 }, { k: 'k', label: 'Kijun', def: 26, min: 1, max: 200 }, { k: 's', label: 'Senkou B', def: 52, min: 1, max: 300 }],
      out: [{ k: 'tk', label: 'Tenkan', color: '#3b82f6' }, { k: 'kj', label: 'Kijun', color: '#ef4444' },
            { k: 'a', label: 'Senkou A', color: '#22c55e' }, { k: 'b', label: 'Senkou B', color: '#f43f5e' }, { k: 'ch', label: 'Chikou', color: '#a3a3a3' }],
      // Senkou digeser maju `kijun` bar, Chikou mundur. Bagian awan di depan bar terakhir tidak digambar.
      calc: function (B, p) {
        var mid = function (n) { return zip(highest(B.h, n), lowest(B.l, n), function (a, b) { return (a + b) / 2; }); };
        var tk = mid(p.t), kj = mid(p.k);
        return { tk: tk, kj: kj, a: shift(zip(tk, kj, function (a, b) { return (a + b) / 2; }), p.k), b: shift(mid(p.s), p.k), ch: shift(B.c, -p.k) };
      } },
    psar: { name: 'Parabolic SAR', short: 'SAR', overlay: true, grp: 'Tren',
      params: [{ k: 'st', label: 'Awal', def: 0.02, min: 0.001, max: 1, step: 0.001 }, { k: 'inc', label: 'Kenaikan', def: 0.02, min: 0.001, max: 1, step: 0.001 }, { k: 'mx', label: 'Maks', def: 0.2, min: 0.01, max: 1, step: 0.01 }],
      out: [{ k: 'v', label: 'SAR', color: '#eab308', dots: true }],
      calc: function (B, p) {
        var n = B.c.length, out = new Array(n).fill(null);
        if (n < 3) return { v: out };
        var up = B.c[1] >= B.c[0], af = p.st, ep = up ? B.h[0] : B.l[0], sar = up ? B.l[0] : B.h[0];
        for (var i = 1; i < n; i++) {
          sar = sar + af * (ep - sar);
          if (up) {
            sar = Math.min(sar, B.l[i - 1], i > 1 ? B.l[i - 2] : B.l[i - 1]);
            if (B.l[i] < sar) { up = false; sar = ep; ep = B.l[i]; af = p.st; }
            else if (B.h[i] > ep) { ep = B.h[i]; af = Math.min(af + p.inc, p.mx); }
          } else {
            sar = Math.max(sar, B.h[i - 1], i > 1 ? B.h[i - 2] : B.h[i - 1]);
            if (B.h[i] > sar) { up = true; sar = ep; ep = B.h[i]; af = p.st; }
            else if (B.l[i] < ep) { ep = B.l[i]; af = Math.min(af + p.inc, p.mx); }
          }
          out[i] = sar;
        }
        return { v: out };
      } },
    st: { name: 'SuperTrend', short: 'ST', overlay: true, grp: 'Tren',
      params: [{ k: 'n', label: 'Periode ATR', def: 10, min: 1, max: 200 }, { k: 'mult', label: 'Pengali', def: 3, min: 0.1, max: 20, step: 0.1 }],
      out: [{ k: 'up', label: 'Naik', color: '#22c55e' }, { k: 'dn', label: 'Turun', color: '#ef4444' }],
      calc: function (B, p) {
        var a = rma(trueRange(B), p.n), n = B.c.length, up = new Array(n).fill(null), dn = new Array(n).fill(null);
        var fu = null, fl = null, trend = 1;
        for (var i = 0; i < n; i++) {
          if (a[i] == null) continue;
          var hl2 = (B.h[i] + B.l[i]) / 2, bu = hl2 + p.mult * a[i], bl = hl2 - p.mult * a[i];
          var pc = i ? B.c[i - 1] : B.c[i];
          fu = fu == null || bu < fu || pc > fu ? bu : fu;
          fl = fl == null || bl > fl || pc < fl ? bl : fl;
          if (trend === 1 && B.c[i] < fl) trend = -1;
          else if (trend === -1 && B.c[i] > fu) trend = 1;
          if (trend === 1) up[i] = fl; else dn[i] = fu;
        }
        return { up: up, dn: dn };
      } },
    rsi: { name: 'Relative Strength Index (RSI)', short: 'RSI', overlay: false, grp: 'Momentum',
      params: [{ k: 'n', label: 'Periode', def: 14, min: 1, max: 200 }, { k: 'ma', label: 'MA sinyal (0 = mati)', def: 0, min: 0, max: 200 }],
      out: [{ k: 'v', label: 'RSI', color: '#8b5cf6' }, { k: 's', label: 'MA', color: '#f59e0b' }],
      levels: [70, 50, 30], range: [0, 100],
      calc: function (B, p) {
        var g = [null], l = [null];
        for (var i = 1; i < B.c.length; i++) { var d = B.c[i] - B.c[i - 1]; g.push(Math.max(d, 0)); l.push(Math.max(-d, 0)); }
        var ag = rma(g, p.n), al = rma(l, p.n);
        var v = zip(ag, al, function (a, b) { return b === 0 ? 100 : 100 - 100 / (1 + a / b); });
        return { v: v, s: p.ma > 0 ? sma(v, p.ma) : v.map(function () { return null; }) };
      } },
    macd: { name: 'MACD', short: 'MACD', overlay: false, grp: 'Momentum',
      params: [{ k: 'f', label: 'Cepat', def: 12, min: 1, max: 200 }, { k: 's', label: 'Lambat', def: 26, min: 1, max: 300 }, { k: 'g', label: 'Sinyal', def: 9, min: 1, max: 100 }],
      out: [{ k: 'h', label: 'Histogram', color: '#22c55e', hist: true }, { k: 'm', label: 'MACD', color: '#3b82f6' }, { k: 'sg', label: 'Sinyal', color: '#f97316' }],
      levels: [0],
      calc: function (B, p) {
        var m = zip(ema(B.c, p.f), ema(B.c, p.s), function (a, b) { return a - b; });
        var sg = ema(m, p.g);
        return { m: m, sg: sg, h: zip(m, sg, function (a, b) { return a - b; }) };
      } },
    stoch: { name: 'Stochastic', short: 'Stoch', overlay: false, grp: 'Momentum',
      params: [{ k: 'k', label: '%K', def: 14, min: 1, max: 200 }, { k: 'sk', label: 'Penghalus %K', def: 3, min: 1, max: 50 }, { k: 'd', label: '%D', def: 3, min: 1, max: 50 }],
      out: [{ k: 'k', label: '%K', color: '#3b82f6' }, { k: 'd', label: '%D', color: '#f97316' }],
      levels: [80, 20], range: [0, 100],
      calc: function (B, p) {
        var hh = highest(B.h, p.k), ll = lowest(B.l, p.k);
        var raw = B.c.map(function (c, i) { return hh[i] == null ? null : hh[i] === ll[i] ? 50 : (c - ll[i]) / (hh[i] - ll[i]) * 100; });
        var k = sma(raw, p.sk);
        return { k: k, d: sma(k, p.d) };
      } },
    srsi: { name: 'Stochastic RSI', short: 'StochRSI', overlay: false, grp: 'Momentum',
      params: [{ k: 'r', label: 'RSI', def: 14, min: 1, max: 200 }, { k: 'n', label: 'Stoch', def: 14, min: 1, max: 200 }, { k: 'k', label: '%K', def: 3, min: 1, max: 50 }, { k: 'd', label: '%D', def: 3, min: 1, max: 50 }],
      out: [{ k: 'k', label: '%K', color: '#3b82f6' }, { k: 'd', label: '%D', color: '#f97316' }],
      levels: [80, 20], range: [0, 100],
      calc: function (B, p) {
        var r = INDS.rsi.calc(B, { n: p.r, ma: 0 }).v;
        var rr = r.map(function (x) { return x == null ? 0 : x; });
        var hh = highest(rr, p.n), ll = lowest(rr, p.n);
        var raw = r.map(function (x, i) { return x == null || hh[i] == null || i < p.r + p.n ? null : hh[i] === ll[i] ? 50 : (x - ll[i]) / (hh[i] - ll[i]) * 100; });
        var k = sma(raw, p.k);
        return { k: k, d: sma(k, p.d) };
      } },
    cci: { name: 'Commodity Channel Index (CCI)', short: 'CCI', overlay: false, grp: 'Momentum',
      params: [{ k: 'n', label: 'Periode', def: 20, min: 2, max: 300 }],
      out: [{ k: 'v', label: 'CCI', color: '#06b6d4' }],
      levels: [100, 0, -100],
      calc: function (B, p) {
        var tp = srcOf(B, 'hlc3'), m = sma(tp, p.n), out = new Array(tp.length).fill(null);
        for (var i = p.n - 1; i < tp.length; i++) {
          var md = 0;
          for (var j = 0; j < p.n; j++) md += Math.abs(tp[i - j] - m[i]);
          md /= p.n;
          out[i] = md ? (tp[i] - m[i]) / (0.015 * md) : 0;
        }
        return { v: out };
      } },
    wr: { name: 'Williams %R', short: '%R', overlay: false, grp: 'Momentum',
      params: [{ k: 'n', label: 'Periode', def: 14, min: 1, max: 200 }],
      out: [{ k: 'v', label: '%R', color: '#a855f7' }],
      levels: [-20, -80], range: [-100, 0],
      calc: function (B, p) {
        var hh = highest(B.h, p.n), ll = lowest(B.l, p.n);
        return { v: B.c.map(function (c, i) { return hh[i] == null ? null : hh[i] === ll[i] ? -50 : (hh[i] - c) / (hh[i] - ll[i]) * -100; }) };
      } },
    roc: { name: 'Rate of Change (ROC)', short: 'ROC', overlay: false, grp: 'Momentum',
      params: [{ k: 'n', label: 'Periode', def: 12, min: 1, max: 300 }],
      out: [{ k: 'v', label: 'ROC %', color: '#14b8a6' }],
      levels: [0],
      calc: function (B, p) { return { v: B.c.map(function (c, i) { return i < p.n || !B.c[i - p.n] ? null : (c / B.c[i - p.n] - 1) * 100; }) }; } },
    adx: { name: 'ADX / DMI', short: 'ADX', overlay: false, grp: 'Tren',
      params: [{ k: 'n', label: 'Periode DI', def: 14, min: 1, max: 200 }, { k: 's', label: 'Penghalus ADX', def: 14, min: 1, max: 200 }],
      out: [{ k: 'adx', label: 'ADX', color: '#f59e0b' }, { k: 'p', label: '+DI', color: '#22c55e' }, { k: 'm', label: '−DI', color: '#ef4444' }],
      levels: [25],
      calc: function (B, p) {
        var pdm = [null], mdm = [null];
        for (var i = 1; i < B.c.length; i++) {
          var u = B.h[i] - B.h[i - 1], d = B.l[i - 1] - B.l[i];
          pdm.push(u > d && u > 0 ? u : 0); mdm.push(d > u && d > 0 ? d : 0);
        }
        var tr = trueRange(B); tr[0] = null;
        var atr = rma(tr, p.n), pp = rma(pdm, p.n), mm = rma(mdm, p.n);
        var pdi = zip(pp, atr, function (a, b) { return b ? 100 * a / b : 0; }), mdi = zip(mm, atr, function (a, b) { return b ? 100 * a / b : 0; });
        var dx = zip(pdi, mdi, function (a, b) { return a + b ? 100 * Math.abs(a - b) / (a + b) : 0; });
        return { adx: rma(dx, p.s), p: pdi, m: mdi };
      } },
    atr: { name: 'Average True Range (ATR)', short: 'ATR', overlay: false, grp: 'Volatilitas',
      params: [{ k: 'n', label: 'Periode', def: 14, min: 1, max: 200 }],
      out: [{ k: 'v', label: 'ATR', color: '#ef4444' }],
      calc: function (B, p) { return { v: rma(trueRange(B), p.n) }; } },
    obv: { name: 'On Balance Volume (OBV)', short: 'OBV', overlay: false, grp: 'Volume', vol: true,
      params: [{ k: 'ma', label: 'MA (0 = mati)', def: 20, min: 0, max: 300 }],
      out: [{ k: 'v', label: 'OBV', color: '#3b82f6' }, { k: 's', label: 'MA', color: '#f59e0b' }],
      calc: function (B, p) {
        var s = 0, v = B.c.map(function (c, i) { if (i) s += c > B.c[i - 1] ? B.v[i] : c < B.c[i - 1] ? -B.v[i] : 0; return s; });
        return { v: v, s: p.ma > 0 ? sma(v, p.ma) : v.map(function () { return null; }) };
      } },
    mfi: { name: 'Money Flow Index (MFI)', short: 'MFI', overlay: false, grp: 'Volume', vol: true,
      params: [{ k: 'n', label: 'Periode', def: 14, min: 1, max: 200 }],
      out: [{ k: 'v', label: 'MFI', color: '#22c55e' }],
      levels: [80, 20], range: [0, 100],
      calc: function (B, p) {
        var tp = srcOf(B, 'hlc3'), out = new Array(tp.length).fill(null);
        for (var i = p.n; i < tp.length; i++) {
          var pos = 0, neg = 0;
          for (var j = 0; j < p.n; j++) {
            var k = i - j, f = tp[k] * B.v[k];
            if (tp[k] > tp[k - 1]) pos += f; else if (tp[k] < tp[k - 1]) neg += f;
          }
          out[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
        }
        return { v: out };
      } },
    nwe: { name: 'Nadaraya-Watson Envelope', short: 'NWE', overlay: true, grp: 'Lanjutan',
      params: [{ k: 'h', label: 'Bandwidth', def: 8, min: 1, max: 50, step: 0.5 }, { k: 'mult', label: 'Pengali', def: 3, min: 0.5, max: 10, step: 0.1 }, { k: 'L', label: 'Jangkauan bar', def: 200, min: 20, max: 500 }],
      out: [{ k: 'u', label: 'Atas', color: '#ef4444' }, { k: 'm', label: 'Tengah', color: '#94a3b8' }, { k: 'd', label: 'Bawah', color: '#22c55e' }],
      // Regresi kernel Gauss versi "tanpa repaint": tiap titik hanya memakai bar sebelumnya.
      calc: function (B, p) {
        var c = B.c, n = c.length, L = Math.round(p.L), w = [], m = new Array(n).fill(null), i, j;
        for (j = 0; j < L; j++) w.push(Math.exp(-(j * j) / (2 * p.h * p.h)));
        for (i = 0; i < n; i++) {
          var sw = 0, sv = 0;
          for (j = 0; j < L && j <= i; j++) { sw += w[j]; sv += w[j] * c[i - j]; }
          m[i] = sv / sw;
        }
        // Rata-rata deviasi absolut, jendela berjalan hingga L bar (mulai tampil setelah 20 bar).
        var dev = c.map(function (x, k) { return Math.abs(x - m[k]); }), mae = new Array(n).fill(null), acc = 0;
        for (i = 0; i < n; i++) { acc += dev[i]; if (i >= L) acc -= dev[i - L]; if (i >= 19) mae[i] = acc / Math.min(i + 1, L); }
        return { m: m, u: m.map(function (x, k) { return mae[k] == null ? null : x + p.mult * mae[k]; }), d: m.map(function (x, k) { return mae[k] == null ? null : x - p.mult * mae[k]; }) };
      } },
    hma: { name: 'Hull Moving Average (HMA)', short: 'HMA', overlay: true, grp: 'Tren',
      params: [{ k: 'n', label: 'Periode', def: 55, min: 2, max: 500 }],
      out: [{ k: 'v', label: 'HMA', color: '#06b6d4' }],
      calc: function (B, p) {
        var h = Math.max(1, Math.round(p.n / 2)), a = wma(B.c, h), b = wma(B.c, p.n);
        return { v: wma(zip(a, b, function (x, y) { return 2 * x - y; }), Math.max(1, Math.round(Math.sqrt(p.n)))) };
      } },
    pivot: { name: 'Floor Pivot Points', short: 'Pivot', overlay: true, grp: 'Lanjutan', kw: 'floor pivot points r1 s1 harian mingguan bulanan',
      params: [{ k: 'sess', label: 'Sesi acuan', def: 'bulanan', opt: ['harian', 'mingguan', 'bulanan'] }],
      out: [{ k: 'r2', label: 'R2', color: '#ef4444' }, { k: 'r1', label: 'R1', color: '#f87171' }, { k: 'p', label: 'P', color: '#a3a3a3' }, { k: 's1', label: 'S1', color: '#4ade80' }, { k: 's2', label: 'S2', color: '#22c55e' }],
      // Pivot klasik dari high/low/close sesi sebelumnya (hari / minggu / bulan), berlaku sepanjang sesi berjalan.
      calc: function (B, p) {
        var n = B.c.length, o = { p: [], r1: [], r2: [], s1: [], s2: [] }, cur = null, prev = null, key = null, ss = (p && p.sess) || 'bulanan';
        for (var i = 0; i < n; i++) {
          var d = new Date(B.t[i] * 1000), k = ss === 'harian' ? Math.floor(B.t[i] / DAY) : ss === 'mingguan' ? Math.floor(B.t[i] / DAY) - (d.getUTCDay() + 6) % 7 : d.getUTCFullYear() * 12 + d.getUTCMonth();
          if (k !== key) { prev = cur; cur = { h: B.h[i], l: B.l[i], c: B.c[i] }; key = k; } else { cur.h = Math.max(cur.h, B.h[i]); cur.l = Math.min(cur.l, B.l[i]); cur.c = B.c[i]; }
          if (!prev) { ['p', 'r1', 'r2', 's1', 's2'].forEach(function (x) { o[x].push(null); }); continue; }
          var P = (prev.h + prev.l + prev.c) / 3;
          o.p.push(P); o.r1.push(2 * P - prev.l); o.s1.push(2 * P - prev.h); o.r2.push(P + prev.h - prev.l); o.s2.push(P - prev.h + prev.l);
        }
        return o;
      } },
    // ── Smart Money & struktur: hasilnya berupa segmen (_seg) dan label (_mk), digambar oleh rebuildInds ──
    smc: { name: 'Smart Money Concepts (BOS / CHoCH)', short: 'SMC', overlay: true, grp: 'Smart Money', kw: 'smc smart money concept structure struktur market structure bos choch break of structure change of character luxalgo hh hl lh ll swing',
      params: [{ k: 'n', label: 'Panjang swing', def: 5, min: 2, max: 50 }, { k: 'max', label: 'Jumlah struktur', def: 8, min: 1, max: 40 }],
      out: [],
      calc: function (B, p) {
        var r = smcCalc(B, p.n), seg = [], mk = [], ph = null, pl = null;
        r.ev.slice(-p.max).forEach(function (e) {
          seg.push({ a: e.from, b: e.i, v: e.v, col: e.up ? '#22c55e' : '#ef4444', style: 1 });
          mk.push({ i: e.i, up: !e.up, text: e.kind, col: e.up ? '#22c55e' : '#ef4444', shape: 'square' });
        });
        // label swing HH / HL / LH / LL (puncak & lembah dibanding sebelumnya)
        r.piv.forEach(function (q) {
          if (q.i < B.c.length - 250) { if (q.h) ph = q.v; else pl = q.v; return; }
          if (q.h) { if (ph != null) mk.push({ i: q.i, up: false, text: q.v > ph ? 'HH' : 'LH', col: '#f59e0b', shape: 'circle' }); ph = q.v; }
          else { if (pl != null) mk.push({ i: q.i, up: true, text: q.v > pl ? 'HL' : 'LL', col: '#8b5cf6', shape: 'circle' }); pl = q.v; }
        });
        return { _seg: seg, _mk: mk };
      } },
    ob: { name: 'Order Block', short: 'OB', overlay: true, grp: 'Smart Money', kw: 'smc smart money order block ob demand supply zona luxalgo',
      params: [{ k: 'n', label: 'Panjang swing', def: 5, min: 2, max: 50 }, { k: 'max', label: 'Maks per arah', def: 2, min: 1, max: 6 }],
      out: [],
      // Candle berlawanan terakhir sebelum BOS/CHoCH. Ditampilkan selama belum ditembus penutupan (belum termitigasi).
      calc: function (B, p) {
        var r = smcCalc(B, p.n), n = B.c.length, seg = [], mk = [], cu = 0, cd = 0;
        for (var x = r.ev.length - 1; x >= 0 && (cu < p.max || cd < p.max); x--) {
          var e = r.ev[x], k = -1, j;
          for (j = e.i - 1; j >= e.from; j--) if (e.up ? B.c[j] < B.o[j] : B.c[j] > B.o[j]) { k = j; break; }
          if (k < 0) continue;
          var top = B.h[k], bot = B.l[k], gone = false;
          for (j = e.i + 1; j < n; j++) if (e.up ? B.c[j] < bot : B.c[j] > top) { gone = true; break; }
          if (gone || (e.up ? cu >= p.max : cd >= p.max)) continue;
          if (e.up) cu++; else cd++;
          var col = e.up ? '#22c55e' : '#ef4444';
          seg.push({ a: k, b: n - 1, v: top, col: col, w: 1 }); seg.push({ a: k, b: n - 1, v: bot, col: col, w: 1 });
          mk.push({ i: k, up: e.up, text: e.up ? 'Bull OB' : 'Bear OB', col: col, shape: 'square' });
        }
        return { _seg: seg, _mk: mk };
      } },
    fvg: { name: 'Fair Value Gap (FVG)', short: 'FVG', overlay: true, grp: 'Smart Money', kw: 'smc smart money fvg fair value gap imbalance celah luxalgo',
      params: [{ k: 'max', label: 'Maks per arah', def: 3, min: 1, max: 10 }],
      out: [],
      calc: function (B, p) {
        var n = B.c.length, seg = [], mk = [];
        fvgCalc(B, p.max).forEach(function (g) {
          var col = g.up ? '#22c55e' : '#ef4444';
          seg.push({ a: g.i, b: n - 1, v: g.top, col: col, w: 1 }); seg.push({ a: g.i, b: n - 1, v: g.bot, col: col, w: 1 });
          mk.push({ i: g.i, up: g.up, text: g.up ? 'Bull FVG' : 'Bear FVG', col: col, shape: 'square' });
        });
        return { _seg: seg, _mk: mk };
      } },
    sr: { name: 'Support & Resistance (pivot)', short: 'S/R', overlay: true, grp: 'Smart Money', kw: 'support resistance sr level pivot zona luxalgo breaks',
      params: [{ k: 'n', label: 'Panjang pivot', def: 10, min: 2, max: 50 }, { k: 'max', label: 'Level per sisi', def: 3, min: 1, max: 8 }],
      out: [],
      // Level puncak/lembah pivot yang belum ditembus penutupan; ditampilkan yang terdekat dengan harga.
      calc: function (B, p) {
        var r = smcCalc(B, p.n), n = B.c.length, last = B.c[n - 1], up = [], dn = [];
        r.piv.forEach(function (q) {
          for (var j = q.i + 1; j < n; j++) if (q.h ? B.c[j] > q.v : B.c[j] < q.v) return;
          (q.v >= last ? up : dn).push(q);
        });
        up.sort(function (a, b) { return a.v - b.v; }); dn.sort(function (a, b) { return b.v - a.v; });
        var seg = up.slice(0, p.max).map(function (q) { return { a: q.i, b: n - 1, v: q.v, col: '#ef4444', w: 2, title: 'R' }; })
          .concat(dn.slice(0, p.max).map(function (q) { return { a: q.i, b: n - 1, v: q.v, col: '#22c55e', w: 2, title: 'S' }; }));
        return { _seg: seg, _mk: [] };
      } },
    zz: { name: 'ZigZag', short: 'ZigZag', overlay: true, grp: 'Smart Money', kw: 'zigzag swing pivot struktur',
      params: [{ k: 'n', label: 'Panjang swing', def: 5, min: 2, max: 50 }],
      out: [],
      calc: function (B, p) {
        var r = smcCalc(B, p.n), z = [];
        r.piv.forEach(function (q) { var t = z[z.length - 1]; if (t && t.h === q.h) { if (q.h ? q.v > t.v : q.v < t.v) z[z.length - 1] = q; } else z.push(q); });
        var seg = [];
        for (var i = 1; i < z.length; i++) seg.push({ a: z[i - 1].i, b: z[i].i, v: z[i - 1].v, v2: z[i].v, col: '#c4b5fd', w: 2 });
        return { _seg: seg, _mk: z.map(function (q) { return { i: q.i, up: !q.h, text: q.h ? 'H' : 'L', col: q.h ? '#f59e0b' : '#8b5cf6', shape: 'circle' }; }) };
      } },
    fib: { name: 'Fibonacci Retracement (otomatis)', short: 'Fib', overlay: true, grp: 'Smart Money', kw: 'fibonacci fibo retracement golden 0.618 level',
      params: [{ k: 'n', label: 'Jangkauan bar', def: 120, min: 20, max: 1000 }],
      out: [],
      calc: function (B, p) {
        var n = B.c.length, st = Math.max(0, n - p.n), hi = st, lo = st;
        for (var i = st; i < n; i++) { if (B.h[i] > B.h[hi]) hi = i; if (B.l[i] < B.l[lo]) lo = i; }
        var H = B.h[hi], Lw = B.l[lo], upMove = lo < hi, a = Math.min(hi, lo);
        var cols = { 0: '#9ca3af', 0.236: '#ef4444', 0.382: '#f59e0b', 0.5: '#22c55e', 0.618: '#14b8a6', 0.786: '#3b82f6', 1: '#9ca3af' };
        return { _seg: [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map(function (r) {
          return { a: a, b: n - 1, v: upMove ? H - (H - Lw) * r : Lw + (H - Lw) * r, col: cols[r], w: r === 0.618 ? 2 : 1, title: String(r) };
        }), _mk: [] };
      } },
    ut: { name: 'UT Bot (ATR trailing stop)', short: 'UT Bot', overlay: true, grp: 'Smart Money', kw: 'ut bot alert atr trailing stop buy sell signal sinyal',
      params: [{ k: 'k', label: 'Sensitivitas', def: 2, min: 0.5, max: 10, step: 0.1 }, { k: 'n', label: 'Periode ATR', def: 10, min: 1, max: 100 }],
      out: [{ k: 'v', label: 'Stop', color: '#f59e0b' }],
      calc: function (B, p) {
        var a = rma(trueRange(B), p.n), c = B.c, n = c.length, st = new Array(n).fill(null), mk = [];
        for (var i = 1; i < n; i++) {
          if (a[i] == null) continue;
          var l = p.k * a[i], pv = st[i - 1] == null ? c[i] - l : st[i - 1];
          st[i] = c[i] > pv && c[i - 1] > pv ? Math.max(pv, c[i] - l) : c[i] < pv && c[i - 1] < pv ? Math.min(pv, c[i] + l) : c[i] > pv ? c[i] - l : c[i] + l;
          if (st[i - 1] != null) {
            if (c[i - 1] <= st[i - 1] && c[i] > st[i]) mk.push({ i: i, up: true, text: 'Buy', col: '#22c55e', shape: 'arrowUp' });
            else if (c[i - 1] >= st[i - 1] && c[i] < st[i]) mk.push({ i: i, up: false, text: 'Sell', col: '#ef4444', shape: 'arrowDown' });
          }
        }
        return { v: st, _mk: mk.slice(-30) };
      } },
    ce: { name: 'Chandelier Exit', short: 'CE', overlay: true, grp: 'Tren', kw: 'chandelier exit atr stop',
      params: [{ k: 'n', label: 'Periode', def: 22, min: 1, max: 200 }, { k: 'k', label: 'Pengali ATR', def: 3, min: 0.5, max: 10, step: 0.1 }],
      out: [{ k: 'l', label: 'Long stop', color: '#22c55e' }, { k: 's', label: 'Short stop', color: '#ef4444' }],
      calc: function (B, p) {
        var a = rma(trueRange(B), p.n), hh = highest(B.h, p.n), ll = lowest(B.l, p.n);
        return { l: hh.map(function (h, i) { return h == null || a[i] == null ? null : h - p.k * a[i]; }), s: ll.map(function (x, i) { return x == null || a[i] == null ? null : x + p.k * a[i]; }) };
      } },
    vwapm: { name: 'VWAP (reset bulanan)', short: 'VWAP', overlay: true, grp: 'Volume', kw: 'vwap volume weighted average price anchored',
      params: [],
      out: [{ k: 'v', label: 'VWAP', color: '#ec4899' }],
      calc: function (B) {
        var out = [], pv = 0, vv = 0, key = null;
        for (var i = 0; i < B.c.length; i++) {
          var d = new Date(B.t[i] * 1000), k = d.getUTCFullYear() * 12 + d.getUTCMonth();
          if (k !== key) { key = k; pv = 0; vv = 0; }
          pv += (B.h[i] + B.l[i] + B.c[i]) / 3 * B.v[i]; vv += B.v[i];
          out.push(vv > 0 ? pv / vv : null);
        }
        return { v: out };
      } },
    dema: { name: 'Double EMA (DEMA)', short: 'DEMA', overlay: true, grp: 'Tren', kw: 'dema double exponential',
      params: [{ k: 'n', label: 'Periode', def: 21, min: 1, max: 500 }],
      out: [{ k: 'v', label: 'DEMA', color: '#14b8a6' }],
      calc: function (B, p) { var e = ema(B.c, p.n), e2 = ema(e, p.n); return { v: zip(e, e2, function (a, b) { return 2 * a - b; }) }; } },
    tema: { name: 'Triple EMA (TEMA)', short: 'TEMA', overlay: true, grp: 'Tren', kw: 'tema triple exponential',
      params: [{ k: 'n', label: 'Periode', def: 21, min: 1, max: 500 }],
      out: [{ k: 'v', label: 'TEMA', color: '#a855f7' }],
      calc: function (B, p) { var e = ema(B.c, p.n), e2 = ema(e, p.n), e3 = ema(e2, p.n); return { v: e.map(function (x, i) { return x == null || e2[i] == null || e3[i] == null ? null : 3 * x - 3 * e2[i] + e3[i]; }) }; } },
    alma: { name: 'Arnaud Legoux MA (ALMA)', short: 'ALMA', overlay: true, grp: 'Tren', kw: 'alma arnaud legoux',
      params: [{ k: 'n', label: 'Periode', def: 21, min: 2, max: 500 }, { k: 'off', label: 'Offset', def: 0.85, min: 0, max: 1, step: 0.05 }, { k: 'sg', label: 'Sigma', def: 6, min: 1, max: 20, step: 0.5 }],
      out: [{ k: 'v', label: 'ALMA', color: '#eab308' }],
      calc: function (B, p) {
        var n = p.n, m = p.off * (n - 1), sd = n / p.sg, w = [], ws = 0, out = new Array(B.c.length).fill(null);
        for (var j = 0; j < n; j++) { var x = Math.exp(-((j - m) * (j - m)) / (2 * sd * sd)); w.push(x); ws += x; }
        for (var i = n - 1; i < B.c.length; i++) { var sum = 0; for (j = 0; j < n; j++) sum += w[j] * B.c[i - n + 1 + j]; out[i] = sum / ws; }
        return { v: out };
      } },
    ao: { name: 'Awesome Oscillator', short: 'AO', overlay: false, grp: 'Momentum', kw: 'awesome oscillator ao bill williams',
      params: [],
      out: [{ k: 'v', label: 'AO', color: '#22c55e', hist: true }],
      levels: [0],
      calc: function (B) { var m = B.h.map(function (h, i) { return (h + B.l[i]) / 2; }); return { v: zip(sma(m, 5), sma(m, 34), function (a, b) { return a - b; }) }; } },
    aroon: { name: 'Aroon', short: 'Aroon', overlay: false, grp: 'Tren', kw: 'aroon up down',
      params: [{ k: 'n', label: 'Periode', def: 25, min: 2, max: 200 }],
      out: [{ k: 'u', label: 'Up', color: '#22c55e' }, { k: 'd', label: 'Down', color: '#ef4444' }],
      levels: [70, 30], range: [0, 100],
      calc: function (B, p) {
        var n = B.c.length, u = new Array(n).fill(null), d = new Array(n).fill(null);
        for (var i = p.n; i < n; i++) {
          var hi = i, lo = i;
          for (var j = i - p.n; j <= i; j++) { if (B.h[j] >= B.h[hi]) hi = j; if (B.l[j] <= B.l[lo]) lo = j; }
          u[i] = 100 * (p.n - (i - hi)) / p.n; d[i] = 100 * (p.n - (i - lo)) / p.n;
        }
        return { u: u, d: d };
      } },
    cmf: { name: 'Chaikin Money Flow (CMF)', short: 'CMF', overlay: false, grp: 'Volume', vol: false, kw: 'cmf chaikin money flow akumulasi distribusi',
      params: [{ k: 'n', label: 'Periode', def: 20, min: 2, max: 200 }],
      out: [{ k: 'v', label: 'CMF', color: '#06b6d4' }],
      levels: [0],
      calc: function (B, p) {
        var mfv = B.c.map(function (c, i) { var r = B.h[i] - B.l[i]; return r > 0 ? ((c - B.l[i]) - (B.h[i] - c)) / r * B.v[i] : 0; });
        var a = sma(mfv, p.n), b = sma(B.v, p.n);
        return { v: zip(a, b, function (x, y) { return y > 0 ? x / y : null; }) };
      } },
    sx_ichi: { name: 'Strategi Ichimoku: di atas awan', short: 'Strat Ichimoku', overlay: true, grp: 'Strategi', kw: 'strategi strategy ichimoku cloud awan tenkan kijun trend quantleak',
      params: [{ k: 't', label: 'Tenkan', def: 9, min: 1, max: 100 }, { k: 'k', label: 'Kijun', def: 26, min: 1, max: 200 }, { k: 'b', label: 'Span B', def: 52, min: 1, max: 300 }],
      out: [],
      // Pegang selama penutupan di atas awan (Span A & B yang digeser 26 bar) dan Tenkan di atas Kijun.
      calc: function (B, p) {
        var mid = function (n) { var h = highest(B.h, n), l = lowest(B.l, n); return h.map(function (x, i) { return x == null ? null : (x + l[i]) / 2; }); };
        var t = mid(p.t), k = mid(p.k), sb = mid(p.b), sa = zip(t, k, function (a, b) { return (a + b) / 2; });
        var A = shift(sa, p.k), Bb = shift(sb, p.k);
        return stratOut(B, B.c.map(function (c, i) { return A[i] != null && Bb[i] != null && t[i] != null && c > Math.max(A[i], Bb[i]) && t[i] > k[i] ? 1 : 0; }));
      } },
    sx_ha: { name: 'Strategi Heikin-Ashi trend', short: 'Strat HA', overlay: true, grp: 'Strategi', kw: 'strategi strategy heikin ashi ha trend candle quantleak',
      params: [{ k: 'c', label: 'Konfirmasi (bar)', def: 2, min: 1, max: 10 }],
      out: [],
      // Pegang selama HA close > HA open berturut-turut sebanyak konfirmasi; keluar saat HA close < HA open.
      calc: function (B, p) {
        var H = heikin(B), n = B.c.length, pos = new Array(n).fill(0), run = 0;
        for (var i = 0; i < n; i++) {
          var up = H.c[i] > H.o[i];
          run = up ? run + 1 : 0;
          pos[i] = up && (run >= p.c || (i && pos[i - 1] === 1)) ? 1 : 0;
        }
        return stratOut(B, pos);
      } },
    sx_wr: { name: 'Strategi Williams %R (fade)', short: 'Strat %R', overlay: true, grp: 'Strategi', kw: 'strategi strategy williams %r wr fade oversold mean reversion quantleak',
      params: [{ k: 'n', label: 'Periode', def: 14, min: 2, max: 200 }, { k: 'lo', label: 'Masuk di bawah', def: -80, min: -100, max: 0 }, { k: 'hi', label: 'Keluar di atas', def: -20, min: -100, max: 0 }],
      out: [],
      // Beli saat %R naik kembali dari bawah batas bawah (jenuh jual); jual saat %R melewati batas atas.
      calc: function (B, p) {
        var r = INDS.wr.calc(B, { n: p.n }).v, n = B.c.length, pos = new Array(n).fill(0);
        for (var i = 1; i < n; i++) {
          var h = pos[i - 1];
          if (!h && r[i - 1] != null && r[i - 1] < p.lo && r[i] >= p.lo) h = 1;
          else if (h && r[i] != null && r[i] > p.hi) h = 0;
          pos[i] = h;
        }
        return stratOut(B, pos);
      } },
    sx_mfi: { name: 'Strategi Money Flow Index', short: 'Strat MFI', overlay: true, grp: 'Strategi', kw: 'strategi strategy mfi money flow index volume mean reversion quantleak',
      params: [{ k: 'n', label: 'Periode', def: 14, min: 2, max: 200 }, { k: 'lo', label: 'Masuk dari bawah', def: 20, min: 1, max: 50 }, { k: 'hi', label: 'Keluar di atas', def: 80, min: 50, max: 99 }],
      out: [],
      calc: function (B, p) {
        var m = INDS.mfi.calc(B, { n: p.n }).v, n = B.c.length, pos = new Array(n).fill(0);
        for (var i = 1; i < n; i++) {
          var h = pos[i - 1];
          if (!h && m[i - 1] != null && m[i - 1] < p.lo && m[i] >= p.lo) h = 1;
          else if (h && m[i] != null && m[i] > p.hi) h = 0;
          pos[i] = h;
        }
        return stratOut(B, pos);
      } },
    sx_obv: { name: 'Strategi OBV + divergensi', short: 'Strat OBV', overlay: true, grp: 'Strategi', kw: 'strategi strategy obv on balance volume divergence divergensi quantleak',
      params: [{ k: 'ma', label: 'MA OBV', def: 20, min: 2, max: 200 }, { k: 'n', label: 'Jendela puncak', def: 20, min: 5, max: 200 }],
      out: [],
      // Pegang selama OBV di atas rata-ratanya. Tandai divergensi: harga cetak puncak baru n bar tetapi OBV tidak (konfirmasi gagal).
      calc: function (B, p) {
        var o = INDS.obv.calc(B, { ma: p.ma }), v = o.v, m = o.s, n = B.c.length, mk = [], last = -99;
        var hh = highest(B.h, p.n), ho = highest(v, p.n);
        for (var i = p.n; i < n; i++) if (B.h[i] >= hh[i] && v[i] < ho[i - 1] && i - last > p.n / 2) { mk.push({ i: i, up: false, text: 'Divergensi', col: '#f59e0b', shape: 'circle' }); last = i; }
        return stratOut(B, v.map(function (x, i) { return m[i] != null && x > m[i] ? 1 : 0; }), { _mk: mk.slice(-10) });
      } },
    sqz: { name: 'Squeeze Momentum', short: 'Squeeze', overlay: false, grp: 'Lanjutan',
      params: [{ k: 'n', label: 'Periode', def: 20, min: 2, max: 200 }, { k: 'bb', label: 'Pengali BB', def: 2, min: 0.5, max: 5, step: 0.1 }, { k: 'kc', label: 'Pengali KC', def: 1.5, min: 0.5, max: 5, step: 0.1 }],
      out: [{ k: 'v', label: 'Momentum', color: '#22c55e', hist: true }, { k: 'q', label: 'Squeeze', color: '#f59e0b' }],
      levels: [0],
      // Squeeze = Bollinger Band berada di dalam Keltner Channel (volatilitas menyempit, biasanya sebelum harga bergerak kencang).
      calc: function (B, p) {
        var n = p.n, m = sma(B.c, n), sd = stdev(B.c, n), tr = sma(trueRange(B), n), hh = highest(B.h, n), ll = lowest(B.l, n);
        var x = B.c.map(function (c, i) { return hh[i] == null || m[i] == null ? null : c - ((hh[i] + ll[i]) / 2 + m[i]) / 2; });
        var v = new Array(x.length).fill(null);
        for (var i = n - 1; i < x.length; i++) {   // regresi linier n bar, nilai di bar terakhir
          var sx = 0, sy = 0, sxy = 0, sxx = 0, ok = true;
          for (var j = 0; j < n; j++) { var y = x[i - n + 1 + j]; if (y == null) { ok = false; break; } sx += j; sy += y; sxy += j * y; sxx += j * j; }
          if (!ok) continue;
          var sl = (n * sxy - sx * sy) / (n * sxx - sx * sx);
          v[i] = (sy - sl * sx) / n + sl * (n - 1);
        }
        var q = B.c.map(function (c, i) { return sd[i] == null || tr[i] == null ? null : (m[i] + p.bb * sd[i] < m[i] + p.kc * tr[i] && m[i] - p.bb * sd[i] > m[i] - p.kc * tr[i]) ? 0 : null; });
        return { v: v, q: q };
      } },
    wt: { name: 'WaveTrend', short: 'WT', overlay: false, grp: 'Lanjutan',
      params: [{ k: 'c', label: 'Channel', def: 10, min: 1, max: 100 }, { k: 'a', label: 'Rata-rata', def: 21, min: 1, max: 100 }],
      out: [{ k: 'w1', label: 'WT1', color: '#22c55e' }, { k: 'w2', label: 'WT2', color: '#ef4444' }],
      levels: [60, 0, -60],
      calc: function (B, p) {
        var ap = B.h.map(function (h, i) { return (h + B.l[i] + B.c[i]) / 3; }), esa = ema(ap, p.c);
        var d = ema(zip(ap, esa, function (a, b) { return Math.abs(a - b); }), p.c);
        var ci = ap.map(function (a, i) { return esa[i] == null || !d[i] ? null : (a - esa[i]) / (0.015 * d[i]); });
        var w1 = ema(ci, p.a);
        return { w1: w1, w2: sma(w1, 4) };
      } },
    vol: { name: 'Volume (panel sendiri)', short: 'Vol', overlay: false, grp: 'Volume', vol: true,
      params: [{ k: 'ma', label: 'MA (0 = mati)', def: 20, min: 0, max: 300 }],
      out: [{ k: 'v', label: 'Volume', color: '#22c55e', hist: true, volColor: true }, { k: 's', label: 'MA', color: '#f59e0b' }],
      calc: function (B, p) { return { v: B.v.slice(), s: p.ma > 0 ? sma(B.v, p.ma) : B.v.map(function () { return null; }) }; } }
  };
  var IND_ORDER = ['sx_ichi', 'sx_ha', 'sx_wr', 'sx_mfi', 'sx_obv', 'smc', 'ob', 'fvg', 'sr', 'zz', 'fib', 'ut', 'sma', 'ema', 'wma', 'vwma', 'hma', 'dema', 'tema', 'alma', 'vwapm', 'bb', 'kc', 'dc', 'ichi', 'psar', 'st', 'ce', 'aroon', 'nwe', 'pivot', 'sqz', 'wt', 'rsi', 'macd', 'stoch', 'srsi', 'cci', 'wr', 'roc', 'ao', 'adx', 'atr', 'obv', 'mfi', 'cmf', 'vol'];

  function newInst(type, extra) {
    var d = INDS[type], p = {};
    d.params.forEach(function (x) { p[x.k] = x.def; });
    var inst = { id: uid(), type: type, p: p, c: d.out.map(function (o) { return o.color; }), hide: false };
    if (extra) for (var k in extra) inst[k] = extra[k];
    return inst;
  }
  function instLabel(inst) {
    var d = INDS[inst.type];
    var vals = d.params.filter(function (x) { return x.opt ? inst.p[x.k] !== x.def : !(x.k === 'ma' && !inst.p[x.k]); }).map(function (x) { return inst.p[x.k]; });
    return d.short + (vals.length ? ' ' + vals.join(' ') : '');
  }

  // ─────────────────────────── Setelan (localStorage) ───────────────────────────
  var DEF = {
    layout: '1', tf: 'D', type: 'candle', range: '6M', scale: 'auto', magnet: true, vol: true, wlOpen: true, legendOpen: true, ana: true, qOpen: true, cons: true, pick: true, pickSel: {}, consSel: {},
    cells: ['BBCA', 'IHSG', 'BBRI', 'TLKM'], active: 0,
    wl: ['IHSG', 'BBCA', 'BBRI', 'BMRI', 'BBNI', 'TLKM', 'ASII', 'GOTO', 'ANTM', 'ADRO'],
    inds: null, draw: {}
  };
  var S = (function () {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (_) { s = null; }
    s = s && typeof s === 'object' ? s : {};
    for (var k in DEF) if (!(k in s)) s[k] = JSON.parse(JSON.stringify(DEF[k]));
    if (!Array.isArray(s.inds)) s.inds = [newInst('ema', { p: { n: 20, src: 'close' }, c: ['#f59e0b'] }), newInst('ema', { p: { n: 50, src: 'close' }, c: ['#8b5cf6'] }), newInst('rsi'), newInst('macd')];
    s.inds = s.inds.filter(function (x) { return x && INDS[x.type]; });
    s.inds.forEach(function (x) {   // parameter baru di versi berikutnya → isi default
      INDS[x.type].params.forEach(function (pp) { if (!(pp.k in x.p)) x.p[pp.k] = pp.def; });
      INDS[x.type].out.forEach(function (o, i) { if (!x.c[i]) x.c[i] = o.color; });
    });
    if (s.scale === 'pct') s.scale = 'auto';   // skala % dihapus: sumbu kanan selalu harga
    if (!Array.isArray(s.cells) || s.cells.length < 4) s.cells = DEF.cells.slice();
    if (!s.draw || typeof s.draw !== 'object') s.draw = {};
    return s;
  })();
  var save = debounce(function () { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (_) {} }, 250);

  // ─────────────────────────── Data ───────────────────────────
  var _cache = {};          // code → Promise<{bars, src, info}>
  var _index = null;        // chart/index.json
  var _ohlcFallback = null; // Promise /ohlc.json
  function stockList() {
    try { if (typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.stock_list)) return DATA.stock_list; } catch (_) {}
    return [];
  }
  function stockName(code) {
    if (code === 'IHSG') return 'Indeks Harga Saham Gabungan';
    var s = stockList().find(function (x) { return x.code === code; });
    return s ? s.name : '';
  }
  function stockInfo(code) { return stockList().find(function (x) { return x.code === code; }) || null; }
  function liveOf(code) {
    try { if (typeof DATA !== 'undefined' && DATA && DATA.live && DATA.live[code]) return DATA.live[code]; } catch (_) {}
    return null;
  }
  function loadIndex() {
    if (_index) return Promise.resolve(_index);
    return fetch('/api/chart/index', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { _index = j && j.codes ? j : { codes: {} }; return _index; })
      .catch(function () { _index = { codes: {} }; return _index; });
  }
  function allCodes() {
    var set = {};
    Object.keys((_index && _index.codes) || {}).forEach(function (c) { if ((_index.codes[c] || {}).n) set[c] = 1; });
    stockList().forEach(function (s) { set[s.code] = 1; });
    set.IHSG = 1;
    return Object.keys(set).sort(function (a, b) { return a === 'IHSG' ? -1 : b === 'IHSG' ? 1 : a < b ? -1 : 1; });
  }
  function toBars(rows) {
    var B = { t: [], o: [], h: [], l: [], c: [], v: [] };
    (rows || []).forEach(function (r) {
      if (!r || r[4] == null) return;
      B.t.push(r[0]); B.o.push(+r[1]); B.h.push(+r[2]); B.l.push(+r[3]); B.c.push(+r[4]); B.v.push(+(r[5] || 0));
    });
    return B;
  }
  function fallbackOhlc(code) {
    if (code === 'IHSG') {
      return fetch('/ihsg-ohlc.json', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        var c = j && (j.candles || (j.tickers && j.tickers.IHSG && j.tickers.IHSG.candles) || j.c);
        return Array.isArray(c) ? c : null;
      }).catch(function () { return null; });
    }
    if (!_ohlcFallback) {
      _ohlcFallback = fetch('/ohlc.json', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    }
    return _ohlcFallback.then(function (j) { var t = j && j.tickers && j.tickers[code]; return t ? t.candles : null; });
  }
  function loadBars(code) {
    if (_cache[code]) return _cache[code];
    _cache[code] = fetch('/api/chart?code=' + encodeURIComponent(code), { credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 403) { var e = new Error('locked'); e.locked = true; throw e; }
        return r.ok ? r.json() : null;
      })
      .then(function (j) {
        var full = j && (j.hb || j.src === 'yahoo-history');
        if (j && Array.isArray(j.c) && j.c.length && full) return { bars: toBars(j.c), src: 'max', meta: j };
        // Histori Max belum diunggah: data harian mesin (±beberapa minggu) digabung dengan ohlc.json (±18 bulan).
        var recent = j && Array.isArray(j.c) ? j.c : [];
        return fallbackOhlc(code).then(function (rows) {
          var m = {};
          (rows || []).forEach(function (r) { m[r[0]] = [r[0], r[1], r[2], r[3], r[4], 0]; });
          recent.forEach(function (r) { m[r[0]] = r; });
          var all = Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return m[k]; });
          return { bars: toBars(all), src: all.length ? (rows && rows.length ? 'ohlc' : 'daily') : 'none', meta: j };
        });
      })
      .catch(function (e) { delete _cache[code]; throw e; });
    return _cache[code];
  }

  // Agregasi harian → mingguan / bulanan. Waktu bar = hari bursa pertama periode.
  function aggregate(B, tf) {
    if (tf === 'D') return B;
    var out = { t: [], o: [], h: [], l: [], c: [], v: [] }, key = null;
    for (var i = 0; i < B.t.length; i++) {
      var d = new Date(B.t[i] * 1000), k;
      if (tf === 'W') { var dow = (d.getUTCDay() + 6) % 7; k = Math.floor(B.t[i] / DAY) - dow; }
      else k = d.getUTCFullYear() * 12 + d.getUTCMonth();
      if (k !== key) {
        key = k;
        out.t.push(B.t[i]); out.o.push(B.o[i]); out.h.push(B.h[i]); out.l.push(B.l[i]); out.c.push(B.c[i]); out.v.push(B.v[i]);
      } else {
        var j = out.t.length - 1;
        if (B.h[i] > out.h[j]) out.h[j] = B.h[i];
        if (B.l[i] < out.l[j]) out.l[j] = B.l[i];
        out.c[j] = B.c[i]; out.v[j] += B.v[i];
      }
    }
    return out;
  }
  function heikin(B) {
    var o = [], h = [], l = [], c = [];
    for (var i = 0; i < B.t.length; i++) {
      var cc = (B.o[i] + B.h[i] + B.l[i] + B.c[i]) / 4;
      var oo = i ? (o[i - 1] + c[i - 1]) / 2 : (B.o[i] + B.c[i]) / 2;
      o.push(oo); c.push(cc); h.push(Math.max(B.h[i], oo, cc)); l.push(Math.min(B.l[i], oo, cc));
    }
    return { t: B.t, o: o, h: h, l: l, c: c, v: B.v };
  }

  // ─────────────────────────── Tema ───────────────────────────
  function theme() {
    var dark = isDark();
    return {
      bg: cssVar('--card', dark ? '#1f1450' : '#ffffff'),
      text: cssVar('--text2', dark ? '#c4b8e8' : '#6e6490'),
      grid: dark ? 'rgba(164,156,192,0.10)' : 'rgba(164,156,192,0.20)',
      border: cssVar('--border', dark ? '#4a3590' : '#d4ccf0'),
      up: cssVar('--green', dark ? '#4ade80' : '#059669'),
      down: cssVar('--red', dark ? '#fb7185' : '#e11d48'),
      accent: cssVar('--accent', dark ? '#c4a3ff' : '#6d28d9'),
      cross: dark ? 'rgba(196,163,255,0.55)' : 'rgba(109,40,217,0.45)',
      wm: dark ? 'rgba(255,255,255,0.05)' : 'rgba(109,40,217,0.06)'
    };
  }
  function chartOpts(T, withTime) {
    var L = LW();
    return {
      layout: { background: { type: 'solid', color: T.bg }, textColor: T.text, fontFamily: "'IBM Plex Mono', ui-monospace, monospace", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: T.grid, style: L.LineStyle.Dotted }, horzLines: { color: T.grid, style: L.LineStyle.Dotted } },
      rightPriceScale: { borderColor: T.border, minimumWidth: 72, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderColor: T.border, visible: withTime, timeVisible: false, rightOffset: 6, barSpacing: 7, minBarSpacing: 0.02,
        tickMarkFormatter: function (t, type) {
          var d = new Date(t * 1000);
          if (type === 0) return String(d.getUTCFullYear());
          if (type === 1) return MON[d.getUTCMonth()];
          return String(d.getUTCDate());
        } },
      crosshair: { mode: S.magnet ? L.CrosshairMode.Magnet : L.CrosshairMode.Normal,
        vertLine: { color: T.cross, labelBackgroundColor: T.accent, style: L.LineStyle.Dashed },
        horzLine: { color: T.cross, labelBackgroundColor: T.accent, style: L.LineStyle.Dashed } },
      localization: { locale: 'id-ID', priceFormatter: fmtPrice, timeFormatter: function (t) { return fmtDate(t, true); } },
      handleScale: { axisPressedMouseMove: { time: true, price: true } },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      kineticScroll: { touch: true, mouse: false }
    };
  }

  // ─────────────────────────── Sel chart (1 simbol) ───────────────────────────
  var cells = [];
  function Cell(idx) {
    this.idx = idx;
    this.code = S.cells[idx];
    this.raw = null; this.B = null; this.src = '';
    this.main = null; this.series = null; this.volSeries = null;
    this.ovl = {};        // inst.id → [series]
    this.panes = [];      // {inst, el, chart, series:[], legend}
    this.priceLines = []; this.trendSeries = [];
    this.pending = null;  // titik pertama garis tren
    this.el = document.createElement('div');
    this.el.className = 'chx-cell';
    this.el.innerHTML =
      '<div class="chx-main"><div class="chx-legend"></div><div class="chx-zones"></div><div class="chx-pz" title="Geser ke atas / bawah untuk zoom harga · ketuk 2× untuk reset"></div><div class="chx-msg" hidden></div></div><div class="chx-panes"></div>';
    this.mainEl = this.el.querySelector('.chx-main');
    this.legendEl = this.el.querySelector('.chx-legend');
    this.msgEl = this.el.querySelector('.chx-msg');
    this.panesEl = this.el.querySelector('.chx-panes');
    var self = this;
    this.el.addEventListener('mousedown', function () { setActive(self.idx); }, true);
    this.el.addEventListener('touchstart', function () { setActive(self.idx); }, { capture: true, passive: true });
  }
  Cell.prototype.build = function () {
    var self = this, L = LW(), T = theme();
    this.main = L.createChart(this.mainEl, chartOpts(T, true));
    this.makeSeries();
    this.main.subscribeCrosshairMove(function (p) { self.onCross(self.main, p); });
    this.main.subscribeClick(function (p) { self.onClick(p); });
    this.main.timeScale().subscribeVisibleLogicalRangeChange(function (r) { self.syncRange(self.main, r); });
    this.zonesEl = this.mainEl.querySelector('.chx-zones');
    this.bindPriceZoom(this.mainEl.querySelector('.chx-pz'));
    this.bindPan();
    this.main.timeScale().subscribeVisibleLogicalRangeChange(function () { self.zoneSoon(); });
    this.ro = new ResizeObserver(function () { self.resize(); });
    this.ro.observe(this.el);
  };
  Cell.prototype.makeSeries = function () {
    var T = theme();
    if (this.series) { try { this.main.removeSeries(this.series); } catch (_) {} }
    this.priceLines = [];
    var t = S.type, s;
    if (t === 'line') s = this.main.addLineSeries({ color: T.accent, lineWidth: 2 });
    else if (t === 'area') s = this.main.addAreaSeries({ lineColor: T.accent, topColor: hexA(T.accent.charAt(0) === '#' ? T.accent : '#6d28d9', 0.35), bottomColor: 'rgba(0,0,0,0)', lineWidth: 2 });
    else if (t === 'baseline') s = this.main.addBaselineSeries({ topLineColor: T.up, bottomLineColor: T.down, topFillColor1: hexA(T.up, 0.25), topFillColor2: hexA(T.up, 0.02), bottomFillColor1: hexA(T.down, 0.02), bottomFillColor2: hexA(T.down, 0.25) });
    else if (t === 'bar') s = this.main.addBarSeries({ upColor: T.up, downColor: T.down, thinBars: false });
    else s = this.main.addCandlestickSeries({
      upColor: t === 'hollow' ? 'rgba(0,0,0,0)' : T.up, downColor: T.down, borderUpColor: T.up, borderDownColor: T.down, wickUpColor: T.up, wickDownColor: T.down
    });
    this.series = s;
    if (!this.volSeries) {
      this.volSeries = this.main.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
      this.main.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 }, visible: false });
    }
  };
  // ── Zoom harga satu jari: geser sumbu harga (kanan) ke atas = perbesar, ke bawah = perkecil. Ketuk 2× = kembali otomatis. ──
  Cell.prototype.visRange = function () {
    if (this.pz) return { hi: this.pz.hi, lo: this.pz.lo, h: this.mainEl.clientHeight * (1 - (this._lgTop || 0.08) - 0.08) };
    var h = this.mainEl.clientHeight, t = this._lgTop || 0.08, y0 = h * t, y1 = h * (1 - 0.08);
    var a = this.series.coordinateToPrice(y0), b = this.series.coordinateToPrice(y1);
    return a != null && b != null && isFinite(a) && isFinite(b) && a !== b ? { hi: Math.max(a, b), lo: Math.min(a, b), h: y1 - y0 } : null;
  };
  Cell.prototype.setPz = function (lo, hi) {
    if (!(hi > lo)) return;
    this.pz = { lo: lo, hi: hi };
    var self = this;
    if (!this._pzq) this._pzq = requestAnimationFrame(function () {
      self._pzq = 0;
      var z = self.pz; if (!z || !self.series) return;
      self.series.applyOptions({ autoscaleInfoProvider: function () { return { priceRange: { minValue: z.lo, maxValue: z.hi } }; } });
      self.zoneSoon();
    });
  };
  // Geser sumbu harga: ke atas = perbesar (rentang harga menyempit), ke bawah = perkecil. Ketuk 2× tanpa geser = reset.
  Cell.prototype.bindPriceZoom = function (el) {
    var self = this, st = null, lastTap = 0;
    el.addEventListener('pointerdown', function (e) {
      if (!self.series) return;
      var r = self.visRange(); if (!r) return;
      st = { y: e.clientY, r: r, id: e.pointerId, moved: false };
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });
    el.addEventListener('pointermove', function (e) {
      if (!st || e.pointerId !== st.id) return;
      var dy = e.clientY - st.y;
      if (Math.abs(dy) > 3) st.moved = true;
      var f = Math.exp(dy * 0.012), mid = (st.r.hi + st.r.lo) / 2, half = (st.r.hi - st.r.lo) / 2 * f;
      if (half > 0) self.setPz(mid - half, mid + half);
      e.preventDefault();
    });
    function end(e) {
      if (!st || e.pointerId !== st.id) return;
      var tap = !st.moved, now = Date.now();
      st = null;
      if (!tap) { lastTap = 0; return; }
      if (now - lastTap < 350) { self.resetPriceZoom(); lastTap = 0; } else lastTap = now;
    }
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', function () { st = null; });
  };
  // ── Geser bebas: tahan & geser di area chart → kiri/kanan (waktu, oleh library) dan atas/bawah (harga) mengikuti jari ──
  Cell.prototype.bindPan = function () {
    var self = this, el = this.mainEl, st = null, ptrs = {};
    function range() { return self.visRange(); }
    el.addEventListener('pointerdown', function (e) {
      ptrs[e.pointerId] = 1;
      if (Object.keys(ptrs).length > 1) { st = null; return; }   // 2 jari = cubit (zoom waktu oleh library)
      if (tool !== 'cursor' || !self.series || e.button > 0) return;
      if (e.target.closest && e.target.closest('.chx-pz,.chx-legend button,.chx-lg-tog')) return;
      var r = range(); if (!r) return;
      st = { y: e.clientY, x: e.clientX, r: r, id: e.pointerId, on: false };
    }, true);
    el.addEventListener('pointermove', function (e) {
      if (!st || e.pointerId !== st.id) return;
      var dy = e.clientY - st.y;
      if (!st.on) { if (Math.abs(dy) < 6) return; st.on = true; st.y = e.clientY; dy = 0; }
      var k = (st.r.hi - st.r.lo) / st.r.h;
      self.setPz(st.r.lo + dy * k, st.r.hi + dy * k);
    }, true);
    function end(e) { delete ptrs[e.pointerId]; if (st && e.pointerId === st.id) st = null; }
    el.addEventListener('pointerup', end, true); el.addEventListener('pointercancel', end, true);
    el.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') end(e); }, true);
    // ketuk 2× di area chart → harga kembali otomatis
    el.addEventListener('dblclick', function (e) { if (!(e.target.closest && e.target.closest('.chx-pz'))) self.resetPriceZoom(); });
  };
  Cell.prototype.resetPriceZoom = function () {
    this.pz = null;
    if (this._pzq) { cancelAnimationFrame(this._pzq); this._pzq = 0; }
    if (this.series) this.series.applyOptions({ autoscaleInfoProvider: function (orig) { return orig(); } });
    this.zoneSoon();
  };
  // ── Zona stockpick (seperti pop-up chart menu Tracker): hijau entry→TP1, hijau muda TP1→TP2, merah entry→SL ──
  Cell.prototype.zoneSoon = function () {
    var self = this;
    if (this._zq) return;
    this._zq = requestAnimationFrame(function () { self._zq = 0; self.placeZones(); });
  };
  Cell.prototype.placeZones = function () {
    var el = this.zonesEl, z = this.pickZone;
    if (!el) return;
    if (!z || !this.series || !this.main) { el.innerHTML = ''; return; }
    var ts = this.main.timeScale(), W = ts.width ? ts.width() : this.mainEl.clientWidth - 72;
    var x0 = ts.timeToCoordinate(z.t);
    if (x0 == null) { var vr = ts.getVisibleRange && ts.getVisibleRange(); x0 = vr && z.t < vr.from ? 0 : null; }
    if (x0 == null || x0 > W) { el.innerHTML = ''; return; }
    x0 = Math.max(0, x0);
    var self = this, y = function (v) { return v > 0 ? self.series.priceToCoordinate(v) : null; }, ye = y(z.e);
    if (ye == null) { el.innerHTML = ''; return; }
    var pct = function (v) { var x = (v / z.e - 1) * 100; return (x >= 0 ? '+' : '') + nf(x, 1) + '%'; };
    function box(cls, a, b, lbl) {
      if (a == null || b == null) return '';
      var top = Math.min(a, b), h = Math.abs(a - b);
      if (h < 1) return '';
      return '<div class="chx-zone ' + cls + '" style="left:' + x0.toFixed(1) + 'px;width:' + Math.max(8, W - x0).toFixed(1) + 'px;top:' + top.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px">' +
        '<span class="chx-zone-lbl">' + lbl + '</span></div>';
    }
    var y1 = y(z.tp1), y2 = y(z.tp2), ys = y(z.sl);
    el.innerHTML = box('tp', ye, y1, '<b>TP1</b> ' + fmtPrice(z.tp1) + ' <i>' + pct(z.tp1) + '</i>') +
      (z.tp2 > 0 && y1 != null ? box('tp2', y1, y2, '<b>TP2</b> ' + fmtPrice(z.tp2) + ' <i>' + pct(z.tp2) + '</i>') : '') +
      box('sl', ye, ys, '<b>SL</b> ' + fmtPrice(z.sl) + ' <i>' + pct(z.sl) + '</i>') +
      '<div class="chx-zone-entry" style="left:' + x0.toFixed(1) + 'px;width:' + Math.max(8, W - x0).toFixed(1) + 'px;top:' + ye.toFixed(1) + 'px"><span>Entry ' + fmtPrice(z.e) + '</span></div>';
  };
  Cell.prototype.setCode = function (code) {
    this.pz = null; this.pickZone = null;
    if (this.series) this.series.applyOptions({ autoscaleInfoProvider: function (orig) { return orig(); } });
    var self = this;
    code = String(code || '').toUpperCase();
    if (!code) return;
    this.code = code; S.cells[this.idx] = code; save();
    if (code !== 'IHSG' && window.ESCode && this.idx === S.active) window.ESCode.set(code);
    this.msg('Memuat ' + code + '…');
    var want = code;
    loadBars(code).then(function (d) {
      if (self.code !== want) return;
      self.raw = d.bars; self.src = d.src; self.meta = d.meta;
      if (!d.bars.t.length) { self.msg('Belum ada data harga untuk ' + code + '.'); self.clearData(); updateSide(); return; }
      self.msg('');
      self.render(true);
      updateSide();
    }).catch(function (e) {
      if (self.code !== want) return;
      self.msg(e && e.locked ? 'Menu Chart belum dibuka untuk akun ini.' : 'Gagal memuat data ' + code + '. Coba lagi.');
    });
  };
  Cell.prototype.msg = function (t) { this.msgEl.textContent = t || ''; this.msgEl.hidden = !t; };
  Cell.prototype.clearData = function () {
    this.series.setData([]); this.volSeries.setData([]);
    this.B = null; this.rebuildInds();
  };
  Cell.prototype.render = function (resetRange) {
    if (!this.raw) return;
    var T = theme();
    var B = aggregate(this.raw, S.tf);
    this.B = B;
    var P = S.type === 'heikin' ? heikin(B) : B;
    var data;
    if (S.type === 'line' || S.type === 'area' || S.type === 'baseline') data = B.t.map(function (t, i) { return { time: t, value: B.c[i] }; });
    else data = B.t.map(function (t, i) { return { time: t, open: P.o[i], high: P.h[i], low: P.l[i], close: P.c[i] }; });
    if (S.type === 'baseline' && B.c.length) this.series.applyOptions({ baseValue: { type: 'price', price: B.c[Math.max(0, B.c.length - 250)] } });
    this.series.setData(data);
    var hasVol = B.v.some(function (v) { return v > 0; });
    this.volSeries.setData(S.vol && hasVol ? B.t.map(function (t, i) {
      return { time: t, value: B.v[i], color: hexA(B.c[i] >= B.o[i] ? T.up : T.down, 0.4) };
    }) : []);
    this.main.applyOptions({ watermark: { visible: true, text: this.code + ' · ' + ({ D: '1D', W: '1W', M: '1M' })[S.tf], color: T.wm, fontSize: 44, fontFamily: "'Plus Jakarta Sans', sans-serif", fontStyle: '800', horzAlign: 'center', vertAlign: 'center' } });
    this.applyScale();
    this.rebuildInds();
    this.drawDrawings();
    if (resetRange) this.applyRange(S.range);
    this.legend(null);
  };
  Cell.prototype.applyScale = function () {
    if (this.pz && this.series) { var z = this.pz; this.series.applyOptions({ autoscaleInfoProvider: function () { return { priceRange: { minValue: z.lo, maxValue: z.hi } }; } }); }
    var mode = S.scale === 'log' ? 1 : S.scale === 'pct' ? 2 : 0;
    this.main.priceScale('right').applyOptions({ mode: mode, autoScale: true });
  };
  Cell.prototype.applyRange = function (rg) {
    if (!this.B || !this.B.t.length) return;
    var ts = this.main.timeScale(), last = this.B.t[this.B.t.length - 1], end = this.anaEnd || last;
    if (rg === 'ALL') { ts.fitContent(); return; }
    var from;
    if (rg === 'YTD') from = Date.UTC(new Date(last * 1000).getUTCFullYear(), 0, 1) / 1000;
    else from = last - ({ '1M': 31, '3M': 92, '6M': 183, '1Y': 366, '3Y': 1096, '5Y': 1827, '10Y': 3653 }[rg] || 366) * DAY;
    if (from <= this.B.t[0]) { ts.fitContent(); return; }
    try { ts.setVisibleRange({ from: from, to: end }); } catch (_) { ts.fitContent(); }
  };
  function lineData(B, vals) {
    return B.t.map(function (t, i) { var v = vals[i]; return v == null || !isFinite(v) ? { time: t } : { time: t, value: v }; });
  }
  Cell.prototype.rebuildInds = function () {
    var self = this, L = LW(), T = theme(), B = this.B;
    // overlay lama
    Object.keys(this.ovl).forEach(function (k) { self.ovl[k].forEach(function (s) { try { self.main.removeSeries(s); } catch (_) {} }); });
    this.ovl = {};
    // panel lama
    this.panes.forEach(function (p) { try { p.chart.remove(); } catch (_) {} p.el.remove(); });
    this.panes = [];
    var paneInsts = [], indMk = [];
    S.inds.forEach(function (inst) {
      var d = INDS[inst.type];
      if (d.overlay) {
        if (inst.hide || !B) return;
        var res = d.calc(B, inst.p);
        self.ovl[inst.id] = d.out.map(function (o, i) {
          var s = self.main.addLineSeries({
            color: inst.c[i] || o.color, lineWidth: o.dots || d.out.length > 1 ? 1 : 2, priceLineVisible: false, lastValueVisible: false,
            crosshairMarkerVisible: false, lineVisible: !o.dots, pointMarkersVisible: !!o.dots, pointMarkersRadius: 1.5
          });
          s.setData(lineData(B, res[o.k]));
          return s;
        });
        (res._seg || []).forEach(function (g) {
          if (g.a == null || g.b == null || g.b <= g.a) return;
          var s = self.main.addLineSeries({ color: g.col, lineWidth: g.w || 1, lineStyle: g.style || 0, priceLineVisible: false,
            lastValueVisible: !!g.title, title: g.title || '', crosshairMarkerVisible: false, autoscaleInfoProvider: function () { return null; } });
          var v2 = g.v2 == null ? g.v : g.v2;
          s.setData(v2 === g.v ? B.t.slice(g.a, g.b + 1).map(function (t) { return { time: t, value: g.v }; }) : [{ time: B.t[g.a], value: g.v }, { time: B.t[g.b], value: v2 }]);
          self.ovl[inst.id].push(s);
        });
        (res._mk || []).forEach(function (m) {
          if (B.t[m.i] == null) return;
          indMk.push({ time: B.t[m.i], position: m.up ? 'belowBar' : 'aboveBar', color: m.col, shape: m.shape || 'circle', size: m.shape === 'circle' ? 0.4 : 0.6, text: m.text });
        });
      } else paneInsts.push(inst);
    });
    // panel indikator
    paneInsts.forEach(function (inst, pi) {
      var d = INDS[inst.type];
      var el = document.createElement('div');
      el.className = 'chx-pane';
      el.innerHTML = '<div class="chx-legend chx-plegend"></div>';
      self.panesEl.appendChild(el);
      var last = pi === paneInsts.length - 1;
      var ch = L.createChart(el, chartOpts(T, last));
      ch.applyOptions({ rightPriceScale: { scaleMargins: { top: 0.12, bottom: 0.08 } } });
      var pane = { inst: inst, el: el, chart: ch, series: [], legend: el.querySelector('.chx-legend') };
      if (B && !inst.hide) {
        var res = d.calc(B, inst.p);
        d.out.forEach(function (o, i) {
          var col = inst.c[i] || o.color, s;
          if (o.hist) {
            s = ch.addHistogramSeries({ priceLineVisible: false, lastValueVisible: !o.volColor, priceFormat: o.volColor ? { type: 'volume' } : undefined });
            var vals = res[o.k];
            s.setData(B.t.map(function (t, j) {
              var v = vals[j];
              if (v == null || !isFinite(v)) return { time: t };
              var c2 = o.volColor ? hexA(B.c[j] >= B.o[j] ? T.up : T.down, 0.55)
                : hexA(v >= 0 ? T.up : T.down, j && vals[j - 1] != null && Math.abs(v) < Math.abs(vals[j - 1]) ? 0.4 : 0.85);
              return { time: t, value: v, color: c2 };
            }));
          } else {
            s = ch.addLineSeries({ color: col, lineWidth: d.out.length > 2 ? 1 : 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerRadius: 3, priceFormat: d.vol ? { type: 'volume' } : undefined });
            s.setData(lineData(B, res[o.k]));
          }
          pane.series.push(s);
        });
        (d.levels || []).forEach(function (lv) {
          pane.series[pane.series.length - 1].createPriceLine({ price: lv, color: T.border, lineWidth: 1, lineStyle: L.LineStyle.Dashed, axisLabelVisible: false });
        });
        if (d.range) {
          // jaga skala tetap 0–100 (RSI, Stoch, …) seperti TradingView
          pane.series[0].applyOptions({ autoscaleInfoProvider: function () { return { priceRange: { minValue: d.range[0], maxValue: d.range[1] } }; } });
        }
      } else {
        // tetap isi waktu supaya sumbu waktu sejajar
        var ws = ch.addLineSeries({ lastValueVisible: false, priceLineVisible: false });
        if (B) ws.setData(B.t.map(function (t) { return { time: t }; }));
        pane.series.push(ws);
      }
      ch.subscribeCrosshairMove(function (p) { self.onCross(ch, p); });
      ch.timeScale().subscribeVisibleLogicalRangeChange(function (r) { self.syncRange(ch, r); });
      self.panes.push(pane);
    });
    this.main.applyOptions({ timeScale: { visible: !paneInsts.length } });
    this.indMk = indMk;
    this.drawAna();
    if (this.idx === S.active) setTimeout(updateRefs, 0);
    this.layoutPanes();
    // samakan rentang panel dengan panel harga
    var r = this.main.timeScale().getVisibleLogicalRange();
    if (r) this.panes.forEach(function (p) { p.chart.timeScale().setVisibleLogicalRange(r); });
    this.legend(null);
  };
  Cell.prototype.clearAna = function () {
    var self = this;
    (this.anaSeries || []).forEach(function (s) { try { self.main.removeSeries(s); } catch (_) {} });
    (this.anaLines || []).forEach(function (x) { try { x.s.removePriceLine(x.l); } catch (_) {} });
    this.anaSeries = []; this.anaLines = []; this.anaEnd = null; this.pickZone = null; this.zoneSoon && this.zoneSoon(); this._anaVer = (this._anaVer || 0) + 1;
    try { if (this.series) this.series.setMarkers((this.indMk || []).slice().sort(function (a, b) { return a.time - b.time; })); } catch (_) {}
    this.panes.forEach(function (p) { p.series.forEach(function (s) { try { s.setMarkers([]); } catch (_) {} }); });
  };
  // Tombol "Analisis": lapisan bisa dipilih di ⚙ (S.anaL). Semua penanda dihitung dari bar timeframe aktif.
  Cell.prototype.drawAna = function () {
    var self = this, L = LW(), T = theme(), B = this.B;
    this.clearAna();
    this.anaInfo = null;
    if (!(S.ana || S.cons || S.pick) || !B || !B.t.length || !this.series) return;
    // Konsensus & Stockpick punya tombol sendiri; lapisan lain ikut tombol Analisis + pilihan ⚙.
    function on(k) { return k === 'cons' ? !!S.cons : k === 'pick' ? !!S.pick : !!S.ana && anaOn(k); }
    var A = anaCalc(B);
    if (!A) return;
    var acc = T.accent.charAt(0) === '#' ? T.accent : '#6d28d9', n = A.n, t0 = B.t[n - 1], mk = [], info = {};
    var fut = futureTimes(t0, S.tf, 16);
    function pline(s, price, col, title, style) {
      self.anaLines.push({ s: s, l: s.createPriceLine({ price: price, color: col, lineWidth: 1, lineStyle: style == null ? L.LineStyle.Dashed : style, axisLabelVisible: true, title: title }) });
    }
    function seg(pts, col, o) {   // garis pendek (tidak selebar chart), mis. level BOS / FVG / stockpick
      o = o || {};
      var s = self.main.addLineSeries({ color: col, lineWidth: o.w || 1, lineStyle: o.style == null ? L.LineStyle.Solid : o.style, priceLineVisible: false,
        lastValueVisible: !!o.title, title: o.title || '', crosshairMarkerVisible: false, autoscaleInfoProvider: o.scale ? undefined : function () { return null; } });
      s.setData(pts);
      self.anaSeries.push(s);
      return s;
    }
    function idxOf(t) { var i = self.indexAt(t); return i < 0 ? -1 : i; }
    // H/L + zigzag
    if (on('hl') && A.zz.length > 1) {
      seg(A.zz.map(function (q) { return { time: B.t[q.i], value: q.v }; }), hexA(acc, 0.55));
      A.zz.forEach(function (q) { mk.push({ time: B.t[q.i], position: q.h ? 'aboveBar' : 'belowBar', color: q.h ? '#f59e0b' : acc, shape: 'circle', size: 0.4, text: q.h ? 'H' : 'L' }); });
    }
    if (on('sr')) { pline(this.series, A.res, T.down, 'Resistance'); pline(this.series, A.sup, T.up, 'Support'); }
    // BOS / CHoCH
    if (on('smc')) {
      var sm = smcCalc(B, 5);
      sm.ev.slice(-5).forEach(function (e) {
        var col = e.up ? T.up : T.down;
        seg([{ time: B.t[e.from], value: e.v }, { time: B.t[e.i], value: e.v }], col, { style: L.LineStyle.Dotted });
        mk.push({ time: B.t[e.i], position: e.up ? 'aboveBar' : 'belowBar', color: col, shape: 'square', size: 0.3, text: e.kind + (e.up ? ' ↑' : ' ↓') });
      });
      info.smc = sm.ev.length ? sm.ev[sm.ev.length - 1] : null;
      if (info.smc) info.smcT = B.t[info.smc.i];
    }
    // Fair Value Gap (belum tertutup), digambar sebagai pita sampai bar terakhir
    if (on('fvg')) {
      var fv = fvgCalc(B, 2);
      fv.forEach(function (g) {
        var col = hexA(g.up ? T.up : T.down, 0.6), pts = function (v) { return B.t.slice(g.i).map(function (t) { return { time: t, value: v }; }); };
        seg(pts(g.top), col); seg(pts(g.bot), col);
        mk.push({ time: B.t[g.i], position: g.up ? 'belowBar' : 'aboveBar', color: g.up ? T.up : T.down, shape: g.up ? 'arrowUp' : 'arrowDown', size: 0.6, text: g.up ? 'Bull FVG' : 'Bear FVG' });
      });
      info.fvg = fv.length;
    }
    // Konsensus: hanya 1 target yang digambar, yaitu baris yang dipilih di tabel (bawaan: laporan terbaru).
    var C = consOf(this.code);
    info.consNone = !C;
    if (C && on('cons')) {
      var ck = (S.consSel || {})[this.code];
      var cr = C.latest.filter(function (r) { return consKey(r) === ck; })[0] || C.latest[0];
      info.cons = C; info.consRow = cr;
      if (cr) {
        pline(this.series, +cr.target_price, '#14b8a6', clip(firmShort(cr.firm), 16) + ' ' + String(cr.suggestion || '').toUpperCase(), L.LineStyle.Solid);
        var ct = isoT(cr.date);
        if (ct != null && ct >= B.t[0]) mk.push({ time: B.t[Math.max(0, idxOf(ct))], position: 'aboveBar', color: '#14b8a6', shape: 'circle', size: 0.6, text: '🎯 ' + fmtPrice(+cr.target_price) });
      }
    }
    // Panah proyeksi (metode teknikal, tanpa konsensus):
    //   naik  → resistance terdekat di atas harga (puncak H atau tertinggi 60 bar); bila tidak ada → harga + 2 × ATR 14
    //   turun → support terdekat di bawah harga (lembah L atau terendah 60 bar); bila tidak ada → harga − 2 × ATR 14
    //   level yang jaraknya kurang dari 1 × ATR (min 1%) diabaikan karena terlalu dekat untuk jadi target.
    var atr = rma(trueRange(B), 14)[n - 1] || A.last * 0.03;
    var gap = Math.max(atr, A.last * 0.01);
    var ups = A.zz.filter(function (q) { return q.h && q.v >= A.last + gap; }).map(function (q) { return q.v; });
    var dns = A.zz.filter(function (q) { return !q.h && q.v <= A.last - gap; }).map(function (q) { return q.v; });
    if (A.res >= A.last + gap) ups.push(A.res);
    if (A.sup <= A.last - gap) dns.push(A.sup);
    var upV = ups.length ? Math.min.apply(null, ups) : A.last + 2 * atr, upWhy = ups.length ? 'resistance' : '2×ATR';
    var dnV = dns.length ? Math.max.apply(null, dns) : Math.max(A.last * 0.5, A.last - 2 * atr), dnWhy = dns.length ? 'support' : '2×ATR';
    function arrow(v, up, why) {
      var col = up ? T.up : T.down;
      var a = self.main.addLineSeries({ color: col, lineWidth: 2, lineStyle: L.LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      a.setData([{ time: t0, value: A.last }, { time: fut[4], value: A.last + (v - A.last) * 0.3 }, { time: fut[11], value: v }].concat(fut.slice(12).map(function (t) { return { time: t }; })));
      a.setMarkers([{ time: fut[11], position: up ? 'aboveBar' : 'belowBar', color: col, shape: up ? 'arrowUp' : 'arrowDown', text: (up ? '↑ ' : '↓ ') + fmtPrice(v) + ' (' + (v >= A.last ? '+' : '') + nf((v / A.last - 1) * 100, 1) + '%) ' + why }]);
      self.anaSeries.push(a);
    }
    if (on('proj')) {
      arrow(upV, true, upWhy);
      arrow(dnV, false, dnWhy);
      info.up = upV; info.dn = dnV;
    }
    if (on('proj') && (upV != null || dnV != null)) this.anaEnd = fut[15];
    // Panel indikator: zona RSI & cross MACD
    if (on('osc')) this.panes.forEach(function (p) {
      if (p.inst.hide || !p.series.length) return;
      if (p.inst.type === 'rsi') { pline(p.series[0], 70, T.down, 'OVERBOUGHT'); pline(p.series[0], 30, T.up, 'OVERSOLD'); }
      if (p.inst.type === 'macd' && p.series[1]) {
        var r = self._res(p.inst), cr = [];
        for (var i = Math.max(1, B.t.length - 400); i < B.t.length; i++) {
          if (r.m[i - 1] == null || r.sg[i - 1] == null || r.m[i] == null || r.sg[i] == null) continue;
          if (r.m[i - 1] <= r.sg[i - 1] && r.m[i] > r.sg[i]) cr.push({ i: i, up: true });
          else if (r.m[i - 1] >= r.sg[i - 1] && r.m[i] < r.sg[i]) cr.push({ i: i, up: false });
        }
        try {
          p.series[1].setMarkers(cr.slice(-4).map(function (c) {
            return { time: B.t[c.i], position: c.up ? 'belowBar' : 'aboveBar', color: c.up ? T.up : T.down, shape: c.up ? 'arrowUp' : 'arrowDown', text: c.up ? 'Cross naik' : 'Cross turun' };
          }));
        } catch (_) {}
      }
    });
    function setMk() {
      var all = mk.concat(self.indMk || []);
      all.sort(function (a, b) { return a.time - b.time; });
      try { self.series.setMarkers(all); } catch (_) {}
    }
    setMk();
    this.anaInfo = info;
    // Stockpick: segmen entry / TP / SL dari tanggal rilis ke depan (data tracker.json dimuat sekali)
    if (on('pick')) {
      var code = this.code, ver = this._anaVer = (this._anaVer || 0) + 1;
      loadTracker().then(function (t) {
        if (self._anaVer !== ver || self.code !== code || !self.B) return;
        var list = picksOf(t, code);
        info.picks = list.length;
        info.pickList = list;
        var sel = (S.pickSel || {})[code], r = list.filter(function (x) { return x.id === sel; })[0] || list[0];
        if (r) {
          var od = isoT(r.openDate), i = od == null ? n - 1 : Math.max(0, idxOf(od));
          var span = B.t.slice(i).concat(fut.slice(0, 12)), firm = firmShort(r.firm);
          var levels = [['Entry', +r.entry, '#60a5fa'], ['TP1', +r.tp1, T.up], ['TP2', +r.tp2, T.up], ['SL', +r.sl, T.down]];
          levels.forEach(function (lv) {   // garis tipis + label harga di sumbu kanan; area diwarnai zona
            if (!(lv[1] > 0)) return;
            seg(span.map(function (tt) { return { time: tt, value: lv[1] }; }), lv[2], { w: 1, style: lv[0] === 'Entry' ? L.LineStyle.Solid : L.LineStyle.Dotted, title: lv[0] });
          });
          self.pickZone = { t: B.t[i], e: +r.entry, tp1: +r.tp1, tp2: +r.tp2, sl: +r.sl };
          self.zoneSoon();
          mk.push({ time: B.t[i], position: 'belowBar', color: '#60a5fa', shape: 'arrowUp', text: '📈 ' + firm + (r.state === 'PENDING' ? ' · tunggu entry' : '') });
          info.pick = r; info.pickFirm = firm;
          if (!self.anaEnd) self.anaEnd = fut[11];
        }
        setMk();
        if (self.idx === S.active) updateSide();
      });
    }
  };
  Cell.prototype.layoutPanes = function () {
    var h = this.el.clientHeight, n = this.panes.length;
    if (!n) { this.mainEl.style.height = h + 'px'; this.resize(); return; }
    var minMain = h < 320 ? 100 : 140;
    var ph = Math.max(64, Math.min(150, Math.round(h * (n === 1 ? 0.24 : n === 2 ? 0.2 : 0.16))));
    if (h - ph * n - 26 < minMain) ph = Math.max(36, Math.floor((h - 26 - minMain) / n));
    this.panes.forEach(function (p, i) {
      p.el.style.height = (ph + (i === n - 1 ? 26 : 0)) + 'px';
      try { p.chart.applyOptions({ rightPriceScale: { scaleMargins: { top: Math.min(0.45, 24 / Math.max(40, ph)), bottom: 0.06 } } }); } catch (_) {}
    });
    this._lgTop = null;
    this.mainEl.style.height = Math.max(80, h - ph * n - 26) + 'px';
    this.resize();
  };
  Cell.prototype.resize = function () {
    if (!this.main) return;
    var w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    if (this._lh !== h) { this._lh = h; this.layoutPanes(); return; }
    this.main.resize(w, this.mainEl.clientHeight);
    this.zoneSoon();
    this.panes.forEach(function (p) { p.chart.resize(w, p.el.clientHeight); });
  };
  Cell.prototype.syncRange = function (src, r) {
    if (this._sync || !r) return;
    this._sync = true;
    try {
      if (src !== this.main) this.main.timeScale().setVisibleLogicalRange(r);
      this.panes.forEach(function (p) { if (p.chart !== src) p.chart.timeScale().setVisibleLogicalRange(r); });
    } finally { this._sync = false; }
  };
  Cell.prototype.onCross = function (src, p) {
    if (this._xsync) return;
    var self = this, t = p && p.time != null ? p.time : null, i = t == null ? -1 : this.indexAt(t);
    this._xsync = true;
    try {
      var list = [{ chart: this.main, series: this.series, val: function () { return self.B && i >= 0 ? self.B.c[i] : NaN; } }];
      this.panes.forEach(function (q) {
        list.push({ chart: q.chart, series: q.series[0], val: function () {
          if (q.inst.hide || !self.B || i < 0) return NaN;
          var r = self._res(q.inst)[INDS[q.inst.type].out[0].k], v = r && r[i];
          return v == null || !isFinite(v) ? NaN : v;
        } });
      });
      list.forEach(function (x) {
        if (x.chart === src || !x.series) return;
        try { if (t == null) x.chart.clearCrosshairPosition(); else x.chart.setCrosshairPosition(x.val(), t, x.series); } catch (_) {}
      });
    } finally { this._xsync = false; }
    this.legend(t);
  };
  // index bar pada waktu t (pencarian biner)
  Cell.prototype.indexAt = function (t) {
    var a = this.B && this.B.t;
    if (!a || !a.length) return -1;
    if (t == null) return a.length - 1;
    var lo = 0, hi = a.length - 1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (a[m] === t) return m; if (a[m] < t) lo = m + 1; else hi = m - 1; }
    return Math.max(0, hi);
  };
  Cell.prototype.legend = function (t) {
    var self = this, B = this.B, T = theme();
    var name = stockName(this.code);
    var head = '<div class="chx-lg-row chx-lg-head"><b class="chx-lg-sym">' + esc(this.code) + '</b>' +
      (name ? '<span class="chx-lg-name">' + esc(name) + '</span>' : '') +
      '<span class="chx-lg-tf">' + ({ D: '1D', W: '1W', M: '1M' })[S.tf] + '</span>' +
      (this.src === 'ohlc' ? '<span class="chx-lg-warn" title="Histori lengkap (Max) belum tersedia untuk saham ini">±18 bln</span>' : '') + '</div>';
    if (!B || !B.t.length) { this.legendEl.innerHTML = head; this.paneLegends(-1); this.fitLegend(); return; }
    var i = this.indexAt(t), o = B.o[i], h = B.h[i], l = B.l[i], c = B.c[i], pc = i ? B.c[i - 1] : o;
    var ch = c - pc, pct = pc ? ch / pc * 100 : 0, col = ch >= 0 ? T.up : T.down;
    var ohlc = '<div class="chx-lg-row chx-lg-ohlc" style="--c:' + col + '">' +
      '<span>O<i>' + fmtPrice(o) + '</i></span><span>H<i>' + fmtPrice(h) + '</i></span><span>L<i>' + fmtPrice(l) + '</i></span><span>C<i>' + fmtPrice(c) + '</i></span>' +
      '<span><i>' + (ch >= 0 ? '+' : '') + fmtPrice(ch) + ' (' + (ch >= 0 ? '+' : '') + nf(pct, 2) + '%)</i></span>' +
      (B.v[i] ? '<span>Vol<i>' + fmtBig(B.v[i] / 100) + ' lot</i></span>' : '') +
      '<span class="chx-lg-date">' + fmtDate(B.t[i], true) + '</span></div>';
    var rows = '';
    if (S.legendOpen) {
      S.inds.forEach(function (inst) {
        var d = INDS[inst.type];
        if (!d.overlay) return;
        var vals = '';
        if (!inst.hide) {
          var res = self._res(inst);
          vals = d.out.map(function (o2, k) { var v = res[o2.k] && res[o2.k][i]; return '<i style="color:' + (inst.c[k] || o2.color) + '">' + fmtPrice(v) + '</i>'; }).join(' ');
          if (res._stat) vals += '<i class="chx-lg-stat">' + esc(res._stat) + '</i>';
        }
        rows += indRow(inst, vals);
      });
      if (S.vol) rows += '<div class="chx-lg-row chx-lg-ind" data-vol="1"><span class="chx-lg-iname">Volume</span><span class="chx-lg-btns"><button type="button" data-act="vol" title="Sembunyikan volume">✕</button></span></div>';
    }
    var tog = '<button type="button" class="chx-lg-tog" data-act="legend" title="' + (S.legendOpen ? 'Ringkas' : 'Tampilkan indikator') + '">' + (S.legendOpen ? '▴' : '▾') + '</button>';
    this.legendEl.innerHTML = head + ohlc + rows + tog;
    this.fitLegend();
    this.paneLegends(i);
  };
  // hasil hitung indikator disimpan per render (dipakai legenda saat kursor bergerak)
  Cell.prototype._res = function (inst) {
    var key = inst.id + '|' + JSON.stringify(inst.p) + '|' + S.tf + '|' + (this.B ? this.B.t.length + ':' + this.B.c[this.B.c.length - 1] : '');
    this._rc = this._rc || {};
    if (!this._rc[inst.id] || this._rc[inst.id].k !== key) this._rc[inst.id] = { k: key, r: INDS[inst.type].calc(this.B, inst.p) };
    return this._rc[inst.id].r;
  };
  Cell.prototype.paneLegends = function (i) {
    var self = this;
    this.panes.forEach(function (p) {
      var d = INDS[p.inst.type], vals = '';
      if (i >= 0 && self.B && !p.inst.hide) {
        var res = self._res(p.inst);
        vals = d.out.map(function (o, k) {
          var v = res[o.k] && res[o.k][i];
          return '<i style="color:' + (p.inst.c[k] || o.color) + '">' + (d.vol ? fmtBig(v) : nf(v, Math.abs(v) >= 1000 ? 0 : 2)) + '</i>';
        }).join(' ');
      }
      p.legend.innerHTML = indRow(p.inst, vals);
    });
  };
  function indRow(inst, vals) {
    return '<div class="chx-lg-row chx-lg-ind' + (inst.hide ? ' off' : '') + '" data-id="' + inst.id + '">' +
      '<span class="chx-lg-iname">' + esc(instLabel(inst)) + '</span>' + (vals ? '<span class="chx-lg-vals">' + vals + '</span>' : '') +
      '<span class="chx-lg-btns">' +
      '<button type="button" data-act="hide" title="' + (inst.hide ? 'Tampilkan' : 'Sembunyikan') + '">' + (inst.hide ? '◌' : '◉') + '</button>' +
      '<button type="button" data-act="set" title="Pengaturan">⚙</button>' +
      '<button type="button" data-act="del" title="Hapus">✕</button></span></div>';
  }

  // ── Gambar (garis horizontal & garis tren), disimpan per saham ──
  Cell.prototype.drawings = function () { return S.draw[this.code] || (S.draw[this.code] = []); };
  Cell.prototype.drawDrawings = function () {
    var self = this, L = LW(), T = theme();
    this.priceLines.forEach(function (pl) { try { self.series.removePriceLine(pl); } catch (_) {} });
    this.trendSeries.forEach(function (s) { try { self.main.removeSeries(s); } catch (_) {} });
    this.priceLines = []; this.trendSeries = [];
    if (!this.B || !this.B.t.length) return;
    var B = this.B;
    this.drawings().forEach(function (d) {
      if (d.k === 'h') {
        self.priceLines.push(self.series.createPriceLine({ price: d.p, color: T.accent, lineWidth: 1, lineStyle: L.LineStyle.Solid, axisLabelVisible: true, title: '' }));
      } else if (d.k === 't') {
        var ia = self.indexAt(d.a.t), ib = self.indexAt(d.b.t);
        if (ia === ib) return;
        var a = { time: B.t[ia], value: d.a.p }, b = { time: B.t[ib], value: d.b.p };
        var s = self.main.addLineSeries({ color: T.accent, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: function () { return null; } });
        s.setData(ia < ib ? [a, b] : [b, a]);
        self.trendSeries.push(s);
      }
    });
  };
  Cell.prototype.onClick = function (p) {
    if (!tool || tool === 'cursor' || !p || !p.point || !this.B) return;
    var price = this.series.coordinateToPrice(p.point.y);
    if (price == null || !isFinite(price)) return;
    var t = p.time != null ? p.time : this.B.t[this.indexAt(null)];
    if (tool === 'h') {
      this.drawings().push({ k: 'h', p: +price.toFixed(2) });
      save(); this.drawDrawings(); setTool('cursor');
    } else if (tool === 't') {
      if (!this.pending) { this.pending = { t: t, p: +price.toFixed(2) }; toast('Klik titik kedua garis tren'); return; }
      this.drawings().push({ k: 't', a: this.pending, b: { t: t, p: +price.toFixed(2) } });
      this.pending = null; save(); this.drawDrawings(); setTool('cursor');
    }
  };
  // Ruang kosong di atas candle setinggi legenda (OHLC + daftar indikator), supaya teks tidak menumpuk di atas harga.
  Cell.prototype.fitLegend = function () {
    if (!this.main) return;
    var lh = this.legendEl.offsetHeight, mh = this.mainEl.clientHeight;
    if (!mh) return;
    var top = Math.max(0.08, Math.min(0.42, (lh + 14) / mh));
    if (this._lgTop != null && Math.abs(this._lgTop - top) < 0.01) return;
    this._lgTop = top;
    try { this.main.priceScale('right').applyOptions({ scaleMargins: { top: top, bottom: 0.08 } }); } catch (_) {}
  };
  Cell.prototype.applyTheme = function () {
    this._lgTop = null;
    var T = theme();
    this.main.applyOptions(chartOpts(T, !this.panes.length));
    this.panes.forEach(function (p, i, a) { p.chart.applyOptions(chartOpts(T, i === a.length - 1)); });
    this.makeSeries();
    this.render(false);
  };
  Cell.prototype.destroy = function () {
    try { this.ro.disconnect(); } catch (_) {}
    this.panes.forEach(function (p) { try { p.chart.remove(); } catch (_) {} });
    try { this.main.remove(); } catch (_) {}
    this.el.remove();
  };

  // ─────────────────────────── Workspace ───────────────────────────
  var root = null, built = false, tool = 'cursor';
  function activeCell() { return cells[S.active] || cells[0]; }
  function narrow() { return window.innerWidth <= 640; }
  // HP sempit: 2 kiri-kanan & 4 chart tidak terbaca → ditampilkan 2 atas-bawah (pilihan user tetap tersimpan)
  function layoutEff() { return narrow() && (S.layout === '2h' || S.layout === '4') ? '2v' : S.layout; }
  function cellCount() { var l = layoutEff(); return l === '1' ? 1 : l === '4' ? 4 : 2; }
  function setActive(i) {
    if (S.active === i) return;
    S.active = i; save();
    cells.forEach(function (c) { c.el.classList.toggle('on', c.idx === i); });
    var c = activeCell();
    var inp = $('chxSym'); if (inp) inp.value = c ? c.code : '';
    if (c && c.code !== 'IHSG' && window.ESCode) window.ESCode.set(c.code);
    updateSide();
  }
  function buildCells() {
    var grid = $('chxGrid');
    var n = cellCount();
    while (cells.length > n) cells.pop().destroy();
    for (var i = cells.length; i < n; i++) {
      var c = new Cell(i);
      cells.push(c);
      grid.appendChild(c.el);
      c.build();
      c.setCode(S.cells[i]);
    }
    if (S.active >= n) S.active = 0;
    grid.setAttribute('data-layout', layoutEff());
    cells.forEach(function (c) { c.el.classList.toggle('on', c.idx === S.active && n > 1); c._lh = -1; });
    setTimeout(function () { cells.forEach(function (c) { c._lh = -1; c.resize(); }); }, 30);
  }
  function rerenderAll(resetRange) { cells.forEach(function (c) { c.render(resetRange); }); }
  function rebuildIndsAll() { cells.forEach(function (c) { c.rebuildInds(); }); }

  function toast(t) {
    var el = $('chxToast');
    if (!el) return;
    el.textContent = t; el.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  function setTool(t) {
    tool = t;
    cells.forEach(function (c) { c.pending = null; c.el.classList.toggle('drawing', t !== 'cursor'); });
    if (root) root.querySelectorAll('[data-tool]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tool') === t); });
    if (t === 'h') toast('Klik di chart untuk memasang garis horizontal');
    if (t === 't') toast('Klik titik pertama garis tren');
  }

  // ── Kartu harga di atas chart: identitas, harga, OHLC hari terakhir, RSI, tren, MACD, S/R (data harian) ──
  function updateQuote() {
    var el = $('chxQuote'), c = activeCell();
    if (!el || !c) return;
    var R = c.raw, code = c.code, si = stockInfo(code), name = stockName(code), T = theme();
    var n = R && R.t ? R.t.length : 0, lv = liveOf(code);
    var px = lv && +lv.price ? +lv.price : n ? R.c[n - 1] : null;
    var pct = lv && lv.change_pct != null && +lv.price ? lv.change_pct * 100 : n > 1 ? (R.c[n - 1] / R.c[n - 2] - 1) * 100 : null;
    var chg = px != null && pct != null ? px - px / (1 + pct / 100) : null;
    if (chg != null && Number.isInteger(px)) chg = Math.round(chg);
    var A = n ? anaCalc(R) : null, col = pct == null ? 'var(--text2)' : pct >= 0 ? T.up : T.down;
    var ini = code === 'IHSG' ? 'ID' : code.slice(0, 2);
    var h = '<div class="chx-q-row">' +
      '<span class="chx-q-logo" data-ini="' + esc(ini) + '">' + (code === 'IHSG' ? '' : '<img alt="" loading="lazy" src="/logos/' + encodeURIComponent(code) + '.png">') + '</span>' +
      '<div class="chx-q-id"><div class="chx-q-code">' + esc(code) + (si && si.sector ? '<span>' + esc(si.sector) + '</span>' : '') + '</div>' +
      '<div class="chx-q-name">' + esc(name || '') + '</div></div>' +
      '<div class="chx-q-px"><b>' + (px == null ? '—' : fmtPrice(px)) + '</b>' +
      (pct == null ? '' : '<span style="color:' + col + '">' + (chg >= 0 ? '+' : '') + fmtPrice(chg) + ' · ' + (pct >= 0 ? '+' : '') + nf(pct, 2) + '%</span>') + '</div>' +
      '<button type="button" class="chx-q-tog" data-act="quote" aria-label="' + (S.qOpen ? 'Ringkas kartu harga' : 'Buka kartu harga') + '">' + (S.qOpen ? '▴' : '▾') + '</button></div>';
    if (n && S.qOpen) {
      var i = n - 1;
      h += '<div class="chx-q-ohlc"><span>O<b>' + fmtPrice(R.o[i]) + '</b></span><span>H<b>' + fmtPrice(R.h[i]) + '</b></span><span>L<b>' + fmtPrice(R.l[i]) + '</b></span><span>C<b>' + fmtPrice(R.c[i]) + '</b></span>' +
        (R.v[i] ? '<span>Vol<b>' + fmtBig(R.v[i] / 100) + ' lot</b></span>' : '') + '<span class="chx-q-date">' + fmtDate(R.t[i]) + '</span></div>';
      if (A) {
        var rv = A.rsi == null ? 50 : Math.max(0, Math.min(100, A.rsi));
        var rc = A.rsi >= 70 ? T.down : A.rsi <= 30 ? T.up : 'var(--text)';
        h += '<div class="chx-q-rsi"><span class="l">RSI 14 <b style="color:' + rc + '">' + nf(A.rsi, 1) + '</b> ' + rsiTxt(A.rsi) + '</span>' +
          '<span class="bar"><i style="left:' + rv.toFixed(1) + '%"></i></span></div>' +
          '<div class="chx-q-chips">' +
          '<span class="' + (A.trend > 0 ? 'up' : A.trend < 0 ? 'dn' : '') + '">Tren <b>' + trendTxt(A.trend) + '</b></span>' +
          '<span class="' + (A.macdUp ? 'up' : 'dn') + '">MACD <b>' + (A.macdUp ? 'Bullish' : 'Bearish') + '</b></span>' +
          '<span class="dn">R <b>' + fmtPrice(A.res) + '</b></span><span class="up">S <b>' + fmtPrice(A.sup) + '</b></span></div>';
      }
    }
    el.innerHTML = h;
    var img = el.querySelector('.chx-q-logo img');
    if (img) img.addEventListener('error', function () { img.remove(); });
  }

  // ── Panel kanan: watchlist + info saham ──
  // ── Tabel Konsensus & Stockpick di bawah chart (ikut kotak centang) ──
  function updateRefs() {
    var el = $('chxRefs'), c = activeCell();
    if (!el) return;
    var strats = c && c.B ? S.inds.filter(function (x) { return INDS[x.type] && INDS[x.type].grp === 'Strategi' && !x.hide; }) : [];
    if (!c || (!S.cons && !S.pick && !strats.length)) { el.innerHTML = ''; return; }
    var I = c.anaInfo || {}, R = c.raw, n = R && R.c ? R.c.length : 0, T = theme();
    var lv = liveOf(c.code), last = lv && +lv.price ? +lv.price : n ? R.c[n - 1] : null;
    var pot = function (v) {
      if (!last || !(v > 0)) return '<td class="r">—</td>';
      var x = (v / last - 1) * 100;
      return '<td class="r ' + (x >= 0 ? 'up' : 'dn') + '">' + (x >= 0 ? '+' : '') + nf(x, 1) + '%</td>';
    };
    var sg = function (t) { t = String(t || '').toUpperCase(); var k = /BUY|ADD|OUTPERFORM|OVERWEIGHT/.test(t) ? 'b' : /SELL|REDUCE|UNDER/.test(t) ? 's' : 'n'; return '<span class="chx-tag ' + k + '">' + esc(t || '—') + '</span>'; };
    var h = '';
    if (S.cons) {
      var K = I.cons;
      h += '<section class="chx-rt"><div class="chx-rt-h"><span class="chx-rt-ic cons">🎯</span><div><b>Konsensus analis · ' + esc(c.code) + '</b><small>' +
        (K ? K.total + ' laporan · ' + K.latest.length + ' sekuritas' : 'Target harga dari laporan riset sekuritas') + '</small></div></div>';
      if (!K) {
        h += '<div class="chx-rt-empty">' + (I.consNone ? 'Belum ada target konsensus untuk ' + esc(c.code) + ', atau paketmu belum mencakup data konsensus (paket Full).' : 'Memuat…') + '</div>';
      } else {
        var tot = (K.buy + K.neutral + K.sell) || 1;
        h += '<div class="chx-rt-kpi">' +
          '<div><span>Target rata-rata</span><b>' + fmtPrice(K.avg) + '</b>' + (last ? '<em class="' + (K.avg >= last ? 'up' : 'dn') + '">' + (K.avg >= last ? '+' : '') + nf((K.avg / last - 1) * 100, 1) + '%</em>' : '') + '</div>' +
          '<div><span>Terendah – tertinggi</span><b>' + fmtPrice(K.lo) + ' – ' + fmtPrice(K.hi) + '</b></div>' +
          '<div class="w"><span>Rekomendasi</span><div class="chx-bns"><i class="b" style="width:' + (K.buy / tot * 100).toFixed(1) + '%"></i><i class="n" style="width:' + (K.neutral / tot * 100).toFixed(1) + '%"></i><i class="s" style="width:' + (K.sell / tot * 100).toFixed(1) + '%"></i></div>' +
          '<small><b class="up">Buy ' + K.buy + '</b> · Neutral ' + K.neutral + ' · <b class="dn">Sell ' + K.sell + '</b></small></div></div>' +
          '<div class="chx-tw"><table class="chx-t"><thead><tr><th>Sekuritas</th><th>Rek.</th><th class="r">Target</th><th class="r">Potensi</th><th class="r">Tanggal</th></tr></thead><tbody>' +
          K.latest.map(function (r) {
            var onc = I.consRow && consKey(I.consRow) === consKey(r);
            return '<tr class="pk cs' + (onc ? ' on' : '') + '" data-cons="' + esc(consKey(r)) + '" tabindex="0" role="button" aria-pressed="' + (onc ? 'true' : 'false') + '"><td class="f"><span class="chx-radio"></span>' + esc(firmShort(r.firm)) + '</td><td>' + sg(r.suggestion) + '</td><td class="r m">' + fmtPrice(+r.target_price) + '</td>' + pot(+r.target_price) + '<td class="r d">' + fmtDate(isoT(r.date)) + '</td></tr>';
          }).join('') + '</tbody></table></div><div class="chx-rt-note">Target terbaru tiap sekuritas. Potensi dihitung dari harga ' + (last ? fmtPrice(last) : '—') + '. Ketuk baris untuk menampilkan target sekuritas itu di chart (🎯 = tanggal rilis laporan).</div>';
      }
      h += '</section>';
    }
    if (S.pick) {
      var L2 = I.pickList;
      h += '<section class="chx-rt"><div class="chx-rt-h"><span class="chx-rt-ic pick">📈</span><div><b>Stockpick aktif · ' + esc(c.code) + '</b><small>' +
        (L2 && L2.length ? L2.length + ' rekomendasi trading berjalan · ketuk baris untuk menampilkan garisnya' : 'Rekomendasi trading sekuritas dari Tracker') + '</small></div></div>';
      if (!L2) h += '<div class="chx-rt-empty">Memuat…</div>';
      else if (!L2.length) h += '<div class="chx-rt-empty">Tidak ada stockpick aktif untuk ' + esc(c.code) + ', atau paketmu belum mencakup Tracker.</div>';
      else {
        h += '<div class="chx-tw"><table class="chx-t"><thead><tr><th>Sekuritas</th><th class="r">Rilis</th><th class="r">Entry</th><th class="r">TP1</th><th class="r">TP2</th><th class="r">SL</th><th class="r">Status</th></tr></thead><tbody>' +
          L2.map(function (r) {
            var onp = I.pick && I.pick.id === r.id, fp = r.floatingPct;
            var st = r.state === 'PENDING' ? '<span class="chx-tag n">Tunggu entry</span>'
              : fp != null ? '<span class="chx-tag ' + (fp >= 0 ? 'b' : 's') + '">' + (fp >= 0 ? '+' : '') + nf(fp, 1) + '%</span>' : '<span class="chx-tag n">Berjalan</span>';
            return '<tr class="pk' + (onp ? ' on' : '') + '" data-pick="' + esc(r.id) + '" tabindex="0" role="button" aria-pressed="' + (onp ? 'true' : 'false') + '">' +
              '<td class="f"><span class="chx-radio"></span>' + esc(firmShort(r.firm)) + '</td><td class="r d">' + fmtDate(isoT(r.openDate)) + '</td>' +
              '<td class="r m">' + fmtPrice(+r.entry) + '</td><td class="r m up">' + (+r.tp1 > 0 ? fmtPrice(+r.tp1) : '—') + '</td><td class="r m up">' + (+r.tp2 > 0 ? fmtPrice(+r.tp2) : '—') + '</td>' +
              '<td class="r m dn">' + (+r.sl > 0 ? fmtPrice(+r.sl) : '—') + '</td><td class="r">' + st + '</td></tr>';
          }).join('') + '</tbody></table></div><div class="chx-rt-note">Garis biru = entry, hijau = TP, merah = stop loss, dari tanggal rilis ke depan. Status = floating terhadap harga entry.</div>';
      }
      h += '</section>';
    }
    if (strats.length) {
      h += '<section class="chx-rt"><div class="chx-rt-h"><span class="chx-rt-ic pick">🧪</span><div><b>Hasil uji strategi · ' + esc(c.code) + ' · ' + ({ D: '1D', W: '1W', M: '1M' })[S.tf] + '</b><small>Seluruh data chart, beli &amp; jual di harga penutupan, tanpa biaya transaksi</small></div></div>' +
        '<div class="chx-tw"><table class="chx-t"><thead><tr><th>Strategi</th><th class="r">Trade</th><th class="r">Winrate</th><th class="r">Total</th><th class="r">Posisi</th></tr></thead><tbody>' +
        strats.map(function (x) {
          var r = c._res(x), st = r._st || {};
          var tot = st.total == null ? '—' : '<span class="' + (st.total >= 0 ? 'up' : 'dn') + '">' + (st.total >= 0 ? '+' : '') + nf(st.total, 1) + '%</span>';
          var op = st.open == null ? '<span class="chx-tag n">Keluar</span>' : '<span class="chx-tag ' + (st.open >= 0 ? 'b' : 's') + '">Pegang ' + (st.open >= 0 ? '+' : '') + nf(st.open, 1) + '%</span>';
          return '<tr><td class="f">' + esc(INDS[x.type].name.replace(/^Strategi /, '')) + '</td><td class="r m">' + (st.n || 0) + '</td><td class="r m">' + (st.n ? nf(st.wr, 0) + '%' : '—') + '</td><td class="r m">' + tot + '</td><td class="r">' + op + '</td></tr>';
        }).join('') + '</tbody></table></div><div class="chx-rt-note">Hasil masa lalu, bukan jaminan. Aturan memakai rumus publik (Ichimoku, Heikin-Ashi, Williams %R, MFI, OBV) dan hanya posisi beli.</div></section>';
    }
    el.innerHTML = '<div class="chx-rt-grid' + (S.cons && S.pick ? ' two' : '') + '">' + h + '</div>';
  }

  function updateSide() {
    updateRefs();
    updateQuote();
    var wl = $('chxWl');
    if (!wl) return;
    var T = theme();
    wl.innerHTML = S.wl.map(function (code) {
      var lv = liveOf(code), last = null, pct = null;
      if (lv && lv.price) { last = lv.price; pct = lv.change_pct != null ? lv.change_pct * 100 : null; }
      else {
        var c = cells.find(function (x) { return x.code === code && x.raw && x.raw.c.length > 1; });
        if (c) { var a = c.raw.c; last = a[a.length - 1]; pct = (a[a.length - 1] / a[a.length - 2] - 1) * 100; }
      }
      var col = pct == null ? 'var(--text3)' : pct >= 0 ? T.up : T.down;
      var on = activeCell() && activeCell().code === code;
      return '<div class="chx-wl-row' + (on ? ' on' : '') + '" data-code="' + esc(code) + '" role="button" tabindex="0">' +
        '<span class="chx-wl-code">' + esc(code) + '</span>' +
        '<span class="chx-wl-last">' + (last == null ? '—' : fmtPrice(last)) + '</span>' +
        '<span class="chx-wl-chg" style="color:' + col + '">' + (pct == null ? '' : (pct >= 0 ? '+' : '') + nf(pct, 2) + '%') + '</span>' +
        '<button type="button" class="chx-wl-del" data-del="' + esc(code) + '" title="Hapus dari watchlist">✕</button></div>';
    }).join('') || '<div class="chx-empty">Watchlist kosong. Tambah kode di atas.</div>';
    // info saham aktif
    var info = $('chxInfo'), c = activeCell();
    if (!info || !c) return;
    var B = c.raw, si = stockInfo(c.code);
    var html = '<div class="chx-info-code">' + esc(c.code) + '</div><div class="chx-info-name">' + esc(stockName(c.code) || '') + '</div>';
    if (si && (si.sector || si.board)) html += '<div class="chx-info-tags">' + (si.sector ? '<span>' + esc(si.sector) + '</span>' : '') + (si.board ? '<span>Papan ' + esc(si.board) + '</span>' : '') + '</div>';
    if (B && B.t.length) {
      var n = B.t.length, last = B.c[n - 1], ath = Math.max.apply(null, B.h), atl = Math.min.apply(null, B.l);
      var y0 = B.t[n - 1] - 365 * DAY, hi52 = -Infinity, lo52 = Infinity, i;
      for (i = n - 1; i >= 0 && B.t[i] >= y0; i--) { if (B.h[i] > hi52) hi52 = B.h[i]; if (B.l[i] < lo52) lo52 = B.l[i]; }
      var ret = function (days) {
        var tt = B.t[n - 1] - days * DAY, j = n - 1;
        while (j > 0 && B.t[j] > tt) j--;
        return j < n - 1 && B.t[j] <= tt ? (last / B.c[j] - 1) * 100 : null;
      };
      var rows = [
        ['Penutupan', fmtPrice(last) + ' · ' + fmtDate(B.t[n - 1])],
        ['52 minggu', fmtPrice(lo52) + ' – ' + fmtPrice(hi52)],
        ['Tertinggi sepanjang data', fmtPrice(ath)],
        ['Terendah sepanjang data', fmtPrice(atl)],
        ['Data sejak', fmtDate(B.t[0]) + ' · ' + nf(n) + ' hari'],
        ['Sumber', c.src === 'max' ? 'Yahoo Finance (histori Max)' : c.src === 'ohlc' ? 'ohlc.json (±18 bulan)' : 'Yahoo Finance (harian)']
      ];
      var rets = [['1B', 31], ['3B', 92], ['YTD', 0], ['1T', 365], ['3T', 1096], ['5T', 1827]].map(function (x) {
        var v = x[1] ? ret(x[1]) : (function () {
          var y = Date.UTC(new Date(B.t[n - 1] * 1000).getUTCFullYear(), 0, 1) / 1000, j = n - 1;
          while (j > 0 && B.t[j] >= y) j--;
          return B.t[j] < y ? (last / B.c[j] - 1) * 100 : null;
        })();
        return '<div class="chx-ret"><span>' + x[0] + '</span><b style="color:' + (v == null ? 'var(--text3)' : v >= 0 ? T.up : T.down) + '">' + (v == null ? '—' : (v >= 0 ? '+' : '') + nf(v, 1) + '%') + '</b></div>';
      }).join('');
      html += '<div class="chx-rets">' + rets + '</div>' + rows.map(function (r) { return '<div class="chx-info-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
      var A = anaCalc(B);
      if (A) {
        var tcol = function (v) { return v > 0 ? T.up : v < 0 ? T.down : 'var(--text)'; };
        var ar = [
          ['RSI 14', nf(A.rsi, 2) + ' · ' + rsiTxt(A.rsi), A.rsi >= 70 ? -1 : A.rsi <= 30 ? 1 : 0],
          ['MACD', A.macdUp ? 'Bullish' : 'Bearish', A.macdUp ? 1 : -1],
          ['Cross MACD terakhir', A.cross ? (A.cross.up ? 'Naik' : 'Turun') + ' · ' + fmtDate(A.crossT) : '—', A.cross ? (A.cross.up ? 1 : -1) : 0],
          ['Tren (EMA 20 & 50)', trendTxt(A.trend), A.trend],
          ['Resistance 60 hari', fmtPrice(A.res), 0],
          ['Support 60 hari', fmtPrice(A.sup), 0]
        ];
        var AI = S.ana && c.anaInfo;
        if (AI && !S.ana) AI = null;
        if (AI && AI.smc) ar.push(['Struktur terakhir', AI.smc.kind + (AI.smc.up ? ' naik' : ' turun') + ' · ' + fmtDate(AI.smcT), AI.smc.up ? 1 : -1]);
        if (AI && AI.fvg != null) ar.push(['FVG belum tertutup', String(AI.fvg), 0]);
        html += '<div class="chx-ana-h">Analisis teknikal · 1D</div>' + ar.map(function (r) {
          return '<div class="chx-info-row"><span>' + r[0] + '</span><b style="color:' + tcol(r[2]) + '">' + r[1] + '</b></div>';
        }).join('') + '<div class="chx-ana-note">Penanda otomatis untuk membantu membaca chart, bukan rekomendasi jual atau beli.</div>';
      }
    }
    info.innerHTML = html;
  }

  // ── Pencarian simbol ──
  function searchDrop(q) {
    var drop = $('chxSymDrop');
    q = String(q || '').trim().toUpperCase();
    var codes = allCodes(), res = [];
    if (!q) res = codes.slice(0, 30);
    else {
      codes.forEach(function (c) { if (c.indexOf(q) === 0) res.push(c); });
      if (res.length < 30) stockList().forEach(function (s) {
        if (res.length < 30 && res.indexOf(s.code) < 0 && String(s.name || '').toUpperCase().indexOf(q) >= 0) res.push(s.code);
      });
    }
    drop.innerHTML = res.slice(0, 30).map(function (c, i) {
      return '<div class="chx-dd-item' + (i ? '' : ' hl') + '" data-code="' + esc(c) + '"><b>' + esc(c) + '</b><span>' + esc(stockName(c)) + '</span></div>';
    }).join('') || '<div class="chx-dd-empty">Tidak ditemukan</div>';
    drop.hidden = false;
  }
  function pickSymbol(code) {
    code = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(code)) return;
    var c = activeCell(); if (!c) return;
    $('chxSymDrop').hidden = true;
    $('chxSym').value = code; $('chxSym').blur();
    c.setCode(code);
  }

  // ── Dialog indikator ──
  function openIndDialog() {
    closeModal();
    var bg = document.createElement('div');
    bg.className = 'chx-modal-bg'; bg.id = 'chxModal';
    var groups = {};
    IND_ORDER.forEach(function (k) { var g = INDS[k].grp; (groups[g] = groups[g] || []).push(k); });
    bg.innerHTML = '<div class="chx-modal chx-modal-ind" role="dialog" aria-label="Indikator"><div class="chx-modal-head"><b>Indikator</b>' +
      '<input type="search" id="chxIndQ" placeholder="Cari indikator…" autocomplete="off"><button type="button" class="chx-x" data-close="1" aria-label="Tutup">✕</button></div>' +
      '<div class="chx-modal-body" id="chxIndList">' +
      Object.keys(groups).map(function (g) {
        return '<div class="chx-ind-grp">' + esc(g) + '</div>' + groups[g].map(function (k) {
          var d = INDS[k], n = S.inds.filter(function (x) { return x.type === k; }).length;
          return '<button type="button" class="chx-ind-item" data-add="' + k + '" data-q="' + esc(d.name + ' ' + d.short + ' ' + k + ' ' + d.grp + ' ' + (d.kw || '') + (d.grp === 'Lanjutan' ? ' luxalgo' : '')) + '"><span>' + esc(d.name) + '</span><small>' + (d.overlay ? 'di harga' : 'panel bawah') + (n ? ' · aktif ' + n : '') + '</small></button>';
        }).join('');
      }).join('') +
      '<div class="chx-ind-none" hidden>Indikator tidak ditemukan</div></div><div class="chx-modal-foot"><span>Aktif: ' + S.inds.length + ' indikator</span><button type="button" class="chx-btn" data-reset="1">Kembalikan bawaan</button></div></div>';
    modalHost().appendChild(bg);
    var q = $('chxIndQ');
    q.addEventListener('input', function () {
      var v = q.value.trim().toLowerCase();
      var any = false;
      bg.querySelectorAll('.chx-ind-item').forEach(function (b) {
        var hit = !v || (b.getAttribute('data-q') || b.textContent).toLowerCase().indexOf(v) >= 0;
        b.hidden = !hit; if (hit) any = true;
      });
      // judul grup ikut hilang bila semua isinya tersembunyi
      bg.querySelectorAll('.chx-ind-grp').forEach(function (g) {
        var el = g.nextElementSibling, vis = false;
        while (el && el.classList.contains('chx-ind-item')) { if (!el.hidden) vis = true; el = el.nextElementSibling; }
        g.hidden = !vis;
      });
      var em = bg.querySelector('.chx-ind-none'); if (em) em.hidden = any;
    });
    bg.addEventListener('click', function (e) {
      if (e.target === bg || e.target.closest('[data-close]')) { closeModal(); return; }
      var a = e.target.closest('[data-add]');
      if (a) {
        var type = a.getAttribute('data-add'), d = INDS[type];
        var same = S.inds.filter(function (x) { return x.type === type; }).length;
        var inst = newInst(type);
        if (d.overlay && d.out.length === 1 && same) inst.c[0] = PALETTE[(S.inds.length + same) % PALETTE.length];
        S.inds.push(inst); save(); rebuildIndsAll();
        toast(d.name + ' ditambahkan');
        var sm = a.querySelector('small'); if (sm) sm.textContent = (d.overlay ? 'di harga' : 'panel bawah') + ' · aktif ' + (same + 1);
        bg.querySelector('.chx-modal-foot span').textContent = 'Aktif: ' + S.inds.length + ' indikator';
        return;
      }
      if (e.target.closest('[data-reset]')) {
        S.inds = [newInst('ema', { p: { n: 20, src: 'close' }, c: ['#f59e0b'] }), newInst('ema', { p: { n: 50, src: 'close' }, c: ['#8b5cf6'] }), newInst('rsi'), newInst('macd')];
        S.vol = true; save(); rerenderAll(false); closeModal(); toast('Indikator kembali ke bawaan');
      }
    });
    sheetFit(bg);
    setTimeout(function () { try { q.focus({ preventScroll: true }); } catch (_) { q.focus(); } }, 30);
  }
  function openSettings(id) {
    var inst = S.inds.find(function (x) { return x.id === id; });
    if (!inst) return;
    closeModal();
    var d = INDS[inst.type];
    var bg = document.createElement('div');
    bg.className = 'chx-modal-bg'; bg.id = 'chxModal';
    bg.innerHTML = '<div class="chx-modal chx-modal-sm" role="dialog"><div class="chx-modal-head"><b>' + esc(d.name) + '</b><button type="button" class="chx-x" data-close="1" aria-label="Tutup">✕</button></div>' +
      '<div class="chx-modal-body"><div class="chx-set-sec">Parameter</div>' +
      d.params.map(function (pp) {
        if (pp.opt) return '<label class="chx-set-row"><span>' + esc(pp.label) + '</span><select data-p="' + pp.k + '">' + pp.opt.map(function (o) { return '<option' + (inst.p[pp.k] === o ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select></label>';
        return '<label class="chx-set-row"><span>' + esc(pp.label) + '</span><input type="number" data-p="' + pp.k + '" value="' + inst.p[pp.k] + '" min="' + pp.min + '" max="' + pp.max + '" step="' + (pp.step || 1) + '"></label>';
      }).join('') +
      '<div class="chx-set-sec">Warna</div>' +
      d.out.map(function (o, i) { return '<label class="chx-set-row"><span>' + esc(o.label) + '</span><input type="color" data-c="' + i + '" value="' + (inst.c[i] || o.color) + '"></label>'; }).join('') +
      '</div><div class="chx-modal-foot"><button type="button" class="chx-btn" data-def="1">Bawaan</button><button type="button" class="chx-btn pri" data-close="1">Selesai</button></div></div>';
    modalHost().appendChild(bg);
    var apply = debounce(function () { save(); rebuildIndsAll(); }, 120);
    bg.addEventListener('input', function (e) {
      var el = e.target;
      if (el.hasAttribute('data-p')) {
        var pp = d.params.find(function (x) { return x.k === el.getAttribute('data-p'); });
        if (pp.opt) inst.p[pp.k] = el.value;
        else { var v = parseFloat(el.value); if (!isFinite(v)) return; inst.p[pp.k] = Math.min(pp.max, Math.max(pp.min, pp.step ? v : Math.round(v))); }
        apply();
      } else if (el.hasAttribute('data-c')) { inst.c[+el.getAttribute('data-c')] = el.value; apply(); }
    });
    bg.addEventListener('change', function (e) { if (e.target.tagName === 'SELECT') bg.dispatchEvent(new Event('input')); });
    bg.addEventListener('click', function (e) {
      if (e.target === bg || e.target.closest('[data-close]')) { closeModal(); return; }
      if (e.target.closest('[data-def]')) {
        d.params.forEach(function (pp) { inst.p[pp.k] = pp.def; });
        inst.c = d.out.map(function (o) { return o.color; });
        save(); rebuildIndsAll(); openSettings(id);
      }
    });
  }
  function modalHost() { return document.fullscreenElement || document.body; }
  function closeModal() { var m = $('chxModal'); if (m) { if (m._unfit) m._unfit(); m.remove(); } }
  // HP: latar pop-up = area layar yang terlihat (visualViewport), jadi pop-up selalu di atas keyboard dan tidak ikut naik-turun.
  function sheetFit(bg) {
    var vv = window.visualViewport;
    if (!vv) return;
    function f() {
      if (window.innerWidth > 640) { bg.style.top = bg.style.height = bg.style.bottom = ''; return; }
      bg.style.top = vv.offsetTop + 'px'; bg.style.bottom = 'auto'; bg.style.height = vv.height + 'px';
    }
    f();
    vv.addEventListener('resize', f); vv.addEventListener('scroll', f);
    bg._unfit = function () { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); };
  }

  // ── Kerangka halaman ──
  var LAYOUTS = [
    ['1', '<svg viewBox="0 0 20 16"><rect x="1" y="1" width="18" height="14" rx="1.5"/></svg>', '1 chart'],
    ['2h', '<svg viewBox="0 0 20 16"><rect x="1" y="1" width="8.2" height="14" rx="1.5"/><rect x="10.8" y="1" width="8.2" height="14" rx="1.5"/></svg>', '2 chart kiri–kanan (horizontal)'],
    ['2v', '<svg viewBox="0 0 20 16"><rect x="1" y="1" width="18" height="6.2" rx="1.5"/><rect x="1" y="8.8" width="18" height="6.2" rx="1.5"/></svg>', '2 chart atas–bawah (vertikal)'],
    ['4', '<svg viewBox="0 0 20 16"><rect x="1" y="1" width="8.2" height="6.2" rx="1.5"/><rect x="10.8" y="1" width="8.2" height="6.2" rx="1.5"/><rect x="1" y="8.8" width="8.2" height="6.2" rx="1.5"/><rect x="10.8" y="8.8" width="8.2" height="6.2" rx="1.5"/></svg>', '4 chart']
  ];
  var TYPES = [['candle', 'Candle'], ['hollow', 'Candle kosong'], ['heikin', 'Heikin Ashi'], ['bar', 'Bar OHLC'], ['line', 'Garis'], ['area', 'Area'], ['baseline', 'Baseline']];
  var RANGES = [['1M', '1B'], ['3M', '3B'], ['6M', '6B'], ['YTD', 'YTD'], ['1Y', '1T'], ['3Y', '3T'], ['5Y', '5T'], ['10Y', '10T'], ['ALL', 'Max']];
  var ICO = {
    cursor: '<svg viewBox="0 0 24 24"><path d="M12 3v18M3 12h18"/></svg>',
    magnet: '<svg viewBox="0 0 24 24"><path d="M6 3v8a6 6 0 0 0 12 0V3h-4v8a2 2 0 0 1-4 0V3z"/><path d="M6 7h4M14 7h4"/></svg>',
    h: '<svg viewBox="0 0 24 24"><path d="M3 12h18"/><circle cx="12" cy="12" r="2"/></svg>',
    t: '<svg viewBox="0 0 24 24"><path d="M4 19 20 5"/><circle cx="4" cy="19" r="2"/><circle cx="20" cy="5" r="2"/></svg>',
    undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    fit: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>',
    side: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>',
    fx: '<svg viewBox="0 0 24 24"><path d="M3 17c3 0 3-10 6-10s3 10 6 10 3-6 6-6"/></svg>',
    ana: '<svg viewBox="0 0 24 24"><path d="M3 17 9 11l4 4 8-8"/><path d="M15 7h6v6"/><circle cx="9" cy="11" r="1.6"/><circle cx="13" cy="15" r="1.6"/></svg>',
    zin: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M8 11h6M11 8v6"/></svg>',
    zout: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M8 11h6"/></svg>'
  };
  function skeleton() {
    return '' +
      '<div class="chx-wrap" id="chxWrap">' +
      '<div class="chx-quote" id="chxQuote"></div>' +
      '<div class="chx-top">' +
        '<div class="chx-sym-wrap"><span class="chx-sym-ico">⌕</span><input id="chxSym" class="chx-sym" type="text" autocomplete="off" spellcheck="false" enterkeyhint="go" aria-label="Kode saham" placeholder="Kode">' +
          '<div class="chx-dd" id="chxSymDrop" hidden></div></div>' +
        '<span class="chx-sep"></span>' +
        '<div class="chx-seg" id="chxTf">' + [['D', '1D'], ['W', '1W'], ['M', '1M']].map(function (x) { return '<button type="button" data-tf="' + x[0] + '" title="' + ({ D: 'Harian', W: 'Mingguan', M: 'Bulanan' })[x[0]] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<span class="chx-sep"></span>' +
        '<select id="chxType" class="chx-sel" aria-label="Jenis chart">' + TYPES.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="chx-btn chx-ana" id="chxAna" title="Analisis otomatis: titik H/L, support & resistance, panah proyeksi, zona RSI, cross MACD">' + ICO.ana + '<span>Analisis</span></button>' +
        '<button type="button" class="chx-ibtn" id="chxAnaSet" title="Pilih lapisan Analisis"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg></button>' +
        '<label class="chx-chk" title="Target konsensus analis (paket Full)"><input type="checkbox" id="chxCons"><i aria-hidden="true"></i>Konsensus</label>' +
        '<label class="chx-chk" title="Stockpick dari Tracker (paket Tracker / Full)"><input type="checkbox" id="chxPick"><i aria-hidden="true"></i>Stockpick</label>' +
        '<button type="button" class="chx-btn" id="chxIndBtn" title="Indikator">' + ICO.fx + '<span>Indikator</span></button>' +
        '<button type="button" class="chx-ibtn" id="chxZin" title="Perbesar">' + ICO.zin + '</button>' +
        '<button type="button" class="chx-ibtn" id="chxZout" title="Perkecil">' + ICO.zout + '</button>' +
        '<span class="chx-sep"></span>' +
        '<div class="chx-seg chx-lay" id="chxLay">' + LAYOUTS.map(function (x) { return '<button type="button" data-lay="' + x[0] + '" title="' + x[2] + '" aria-label="' + x[2] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<span class="chx-grow"></span>' +
        '<button type="button" class="chx-ibtn" id="chxShot" title="Simpan gambar chart">' + ICO.cam + '</button>' +
        '<button type="button" class="chx-ibtn" id="chxFull" title="Layar penuh">' + ICO.full + '</button>' +
        '<button type="button" class="chx-ibtn" id="chxSide" title="Watchlist & info">' + ICO.side + '</button>' +
      '</div>' +
      '<div class="chx-mid">' +
        '<div class="chx-left" aria-label="Alat gambar">' +
          '<button type="button" class="chx-ibtn" data-zoom="in" title="Perbesar chart">' + ICO.zin + '</button>' +
          '<button type="button" class="chx-ibtn" data-zoom="out" title="Perkecil chart">' + ICO.zout + '</button>' +
          '<button type="button" class="chx-ibtn" id="chxMagnet" title="Magnet: kursor menempel ke harga">' + ICO.magnet + '</button>' +
          '<span class="chx-hsep"></span>' +
          '<button type="button" class="chx-ibtn" data-tool="h" title="Garis horizontal">' + ICO.h + '</button>' +
          '<button type="button" class="chx-ibtn" data-tool="t" title="Garis tren">' + ICO.t + '</button>' +
          '<button type="button" class="chx-ibtn" id="chxUndo" title="Hapus gambar terakhir">' + ICO.undo + '</button>' +
          '<button type="button" class="chx-ibtn" id="chxClear" title="Hapus semua gambar saham ini">' + ICO.trash + '</button>' +
          '<span class="chx-hsep"></span>' +
          '<button type="button" class="chx-ibtn" id="chxFit" title="Reset tampilan">' + ICO.fit + '</button>' +
        '</div>' +
        '<div class="chx-grid" id="chxGrid"></div>' +
        '<aside class="chx-side" id="chxSidePanel">' +
          '<div class="chx-side-head"><b>Watchlist</b><form id="chxWlForm" class="chx-wl-add"><input id="chxWlIn" type="text" placeholder="+ Kode" maxlength="6" autocomplete="off" aria-label="Tambah kode ke watchlist"></form></div>' +
          '<div class="chx-wl-hdr"><span>Kode</span><span>Harga</span><span>%</span><span></span></div>' +
          '<div class="chx-wl" id="chxWl"></div>' +
          '<div class="chx-info" id="chxInfo"></div>' +
        '</aside>' +
      '</div>' +
      '<div class="chx-bot">' +
        '<div class="chx-seg chx-rng" id="chxRng">' + RANGES.map(function (x) { return '<button type="button" data-rg="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<span class="chx-grow"></span>' +
        '<a class="chx-attr" href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" title="Library chart: Lightweight Charts™ oleh TradingView">Lightweight Charts™</a>' +
        '<div class="chx-seg" id="chxScale"><button type="button" data-sc="log" title="Skala logaritmik">log</button><button type="button" data-sc="auto" title="Skala normal">auto</button></div>' +
      '</div>' +
      '<button type="button" class="chx-exit" id="chxExit" aria-label="Keluar layar penuh" title="Keluar layar penuh (Esc)">✕</button>' +
      '<div class="chx-toast" id="chxToast"></div>' +
      '</div>' +
      '<div class="chx-refs" id="chxRefs"></div>';
  }
  function syncToolbar() {
    if (!root) return;
    root.querySelectorAll('#chxTf [data-tf]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tf') === S.tf); });
    root.querySelectorAll('#chxLay [data-lay]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-lay') === layoutEff()); });
    root.querySelectorAll('#chxRng [data-rg]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-rg') === S.range); });
    root.querySelectorAll('#chxScale [data-sc]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-sc') === S.scale); });
    $('chxType').value = S.type;
    $('chxMagnet').classList.toggle('on', !!S.magnet);
    $('chxAna').classList.toggle('on', !!S.ana);
    $('chxCons').checked = !!S.cons;
    $('chxPick').checked = !!S.pick;
    $('chxWrap').classList.toggle('side-off', !S.wlOpen);
    $('chxSide').classList.toggle('on', !!S.wlOpen);
    var c = activeCell(); if (c && document.activeElement !== $('chxSym')) $('chxSym').value = c.code;
  }

  function bind() {
    var sym = $('chxSym'), drop = $('chxSymDrop');
    sym.addEventListener('focus', function () { sym.select(); searchDrop(''); });
    sym.addEventListener('input', function () { searchDrop(sym.value); });
    sym.addEventListener('keydown', function (e) {
      var items = drop.querySelectorAll('.chx-dd-item'), hl = drop.querySelector('.chx-dd-item.hl'), i = Array.prototype.indexOf.call(items, hl);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!items.length) return;
        if (hl) hl.classList.remove('hl');
        i = e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
        items[i].classList.add('hl'); items[i].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var v = sym.value.trim().toUpperCase();
        pickSymbol(allCodes().indexOf(v) >= 0 || !hl ? v : hl.getAttribute('data-code'));
      } else if (e.key === 'Escape') { drop.hidden = true; sym.blur(); }
    });
    sym.addEventListener('blur', function () { setTimeout(function () { drop.hidden = true; var c = activeCell(); if (c) sym.value = c.code; }, 160); });
    drop.addEventListener('mousedown', function (e) { var it = e.target.closest('[data-code]'); if (it) { e.preventDefault(); pickSymbol(it.getAttribute('data-code')); } });

    root.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-tf]'))) { S.tf = b.getAttribute('data-tf'); save(); syncToolbar(); rerenderAll(true); return; }
      if ((b = e.target.closest('[data-lay]'))) { S.layout = b.getAttribute('data-lay'); save(); syncToolbar(); buildCells(); return; }
      if ((b = e.target.closest('[data-rg]'))) { S.range = b.getAttribute('data-rg'); save(); syncToolbar(); cells.forEach(function (c) { c.applyRange(S.range); }); return; }
      if ((b = e.target.closest('[data-sc]'))) { S.scale = b.getAttribute('data-sc'); save(); syncToolbar(); cells.forEach(function (c) { c.applyScale(); }); return; }
      if ((b = e.target.closest('[data-tool]'))) { setTool(b.getAttribute('data-tool') === tool ? 'cursor' : b.getAttribute('data-tool')); return; }
      // tombol legenda (sembunyikan / pengaturan / hapus indikator)
      if ((b = e.target.closest('.chx-legend [data-act]'))) {
        e.stopPropagation();
        var act = b.getAttribute('data-act');
        if (act === 'legend') { S.legendOpen = !S.legendOpen; save(); cells.forEach(function (c) { c.legend(null); }); return; }
        if (act === 'vol') { S.vol = false; save(); rerenderAll(false); toast('Volume disembunyikan · tampilkan lagi lewat Indikator › Volume'); return; }
        var row = b.closest('[data-id]'), id = row && row.getAttribute('data-id');
        var inst = S.inds.find(function (x) { return x.id === id; });
        if (!inst) return;
        if (act === 'hide') { inst.hide = !inst.hide; save(); rebuildIndsAll(); }
        else if (act === 'set') openSettings(id);
        else if (act === 'del') { S.inds = S.inds.filter(function (x) { return x.id !== id; }); save(); rebuildIndsAll(); }
        return;
      }
      if ((b = e.target.closest('.chx-wl-del'))) {
        e.stopPropagation();
        var dc = b.getAttribute('data-del');
        S.wl = S.wl.filter(function (x) { return x !== dc; }); save(); updateSide(); return;
      }
      if ((b = e.target.closest('[data-cons]'))) {
        var c3 = activeCell(); if (!c3) return;
        S.consSel = S.consSel || {}; S.consSel[c3.code] = b.getAttribute('data-cons'); S.cons = true; save(); syncToolbar();
        c3.drawAna(); updateSide(); return;
      }
      if ((b = e.target.closest('[data-pick]'))) {
        var cc = activeCell(); if (!cc) return;
        S.pickSel = S.pickSel || {}; S.pickSel[cc.code] = b.getAttribute('data-pick'); S.pick = true; save(); syncToolbar();
        cc.drawAna(); cc.applyRange(S.range); return;
      }
      if ((b = e.target.closest('.chx-wl-row'))) { pickSymbol(b.getAttribute('data-code')); return; }
    });
    $('chxWl').addEventListener('keydown', function (e) { if (e.key === 'Enter') { var r = e.target.closest('.chx-wl-row'); if (r) pickSymbol(r.getAttribute('data-code')); } });
    $('chxType').addEventListener('change', function () { S.type = this.value; save(); cells.forEach(function (c) { c.makeSeries(); c.render(false); }); });
    $('chxIndBtn').addEventListener('click', openIndDialog);
    $('chxAna').addEventListener('click', function () {
      S.ana = !S.ana; save(); syncToolbar();
      cells.forEach(function (c) { c.drawAna(); c.applyRange(S.range); });
      toast(S.ana ? 'Analisis otomatis aktif' : 'Analisis otomatis mati');
    });
    function refToggle(k, val) {
      S[k] = !!val; save(); syncToolbar();
      cells.forEach(function (c) { c.drawAna(); c.applyRange(S.range); });
      updateSide();
      if (S[k]) toast((k === 'cons' ? 'Konsensus' : 'Stockpick') + ' tampil di chart · tabelnya di bawah chart');
    }
    $('chxCons').addEventListener('change', function () { refToggle('cons', this.checked); });
    $('chxPick').addEventListener('change', function () { refToggle('pick', this.checked); });
    $('chxRefs').addEventListener('keydown', function (e) { if (e.key === 'Enter') { var r = e.target.closest('[data-pick],[data-cons]'); if (r) r.click(); } });
    $('chxAnaSet').addEventListener('click', function () {
      closeModal();
      if (!S.anaL) S.anaL = {};
      var bg = document.createElement('div');
      bg.className = 'chx-modal-bg'; bg.id = 'chxModal';
      bg.innerHTML = '<div class="chx-modal chx-modal-sm" role="dialog" aria-label="Lapisan Analisis"><div class="chx-modal-head"><b>Lapisan Analisis</b><button type="button" class="chx-x" data-close="1" aria-label="Tutup">✕</button></div>' +
        '<div class="chx-modal-body">' + ANA_LAYERS.map(function (l) {
          return '<label class="chx-set-row"><span>' + esc(l[1]) + '</span><input type="checkbox" data-l="' + l[0] + '"' + (anaOn(l[0]) ? ' checked' : '') + '></label>';
        }).join('') +
        '<div class="chx-ana-note" style="padding:0 6px">Panah hijau: arah ke target konsensus analis (atau resistance bila tidak ada target). Panah merah: arah ke support, batas bila harga melemah. Bukan rekomendasi jual atau beli.</div>' +
        '</div><div class="chx-modal-foot"><span></span><button type="button" class="chx-btn pri" data-close="1">Selesai</button></div></div>';
      modalHost().appendChild(bg);
      bg.addEventListener('change', function (e) {
        var k = e.target.getAttribute('data-l'); if (!k) return;
        S.anaL[k] = !!e.target.checked; save();
        if (!S.ana) { S.ana = true; syncToolbar(); }
        cells.forEach(function (c) { c.drawAna(); }); updateSide();
      });
      bg.addEventListener('click', function (e) { if (e.target === bg || e.target.closest('[data-close]')) closeModal(); });
    });
    function zoom(f) {
      cells.forEach(function (c) {
        var ts = c.main.timeScale(), bs = ts.options().barSpacing || 7;
        ts.applyOptions({ barSpacing: Math.max(0.5, Math.min(60, bs * f)) });
      });
    }
    $('chxZin').addEventListener('click', function () { zoom(1.3); });
    root.querySelectorAll('[data-zoom]').forEach(function (b) { b.addEventListener('click', function () { zoom(b.getAttribute('data-zoom') === 'in' ? 1.35 : 1 / 1.35); }); });
    $('chxZout').addEventListener('click', function () { zoom(1 / 1.3); });
    $('chxQuote').addEventListener('click', function (e) {
      if (!e.target.closest('[data-act="quote"]')) return;
      S.qOpen = !S.qOpen; save(); updateQuote();
    });
    $('chxMagnet').addEventListener('click', function () {
      S.magnet = !S.magnet; save(); syncToolbar();
      var L = LW();
      cells.forEach(function (c) { [c.main].concat(c.panes.map(function (p) { return p.chart; })).forEach(function (ch) { ch.applyOptions({ crosshair: { mode: S.magnet ? L.CrosshairMode.Magnet : L.CrosshairMode.Normal } }); }); });
      toast(S.magnet ? 'Magnet aktif' : 'Magnet mati');
    });
    $('chxUndo').addEventListener('click', function () { var c = activeCell(); if (!c) return; var d = c.drawings(); if (d.length) { d.pop(); save(); c.drawDrawings(); } });
    $('chxClear').addEventListener('click', function () { var c = activeCell(); if (!c) return; if (!c.drawings().length) return; S.draw[c.code] = []; save(); c.drawDrawings(); toast('Gambar ' + c.code + ' dihapus'); });
    $('chxFit').addEventListener('click', function () { cells.forEach(function (c) { c.resetPriceZoom(); c.main.priceScale('right').applyOptions({ autoScale: true }); c.applyRange(S.range); }); });
    $('chxSide').addEventListener('click', function () { S.wlOpen = !S.wlOpen; save(); syncToolbar(); setTimeout(function () { cells.forEach(function (c) { c.resize(); }); }, 30); });
    $('chxFull').addEventListener('click', toggleFull);
    $('chxExit').addEventListener('click', function () { if ($('chxWrap').classList.contains('full')) toggleFull(); });
    $('chxShot').addEventListener('click', screenshot);
    $('chxWlForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = $('chxWlIn'), v = inp.value.trim().toUpperCase();
      if (!/^[A-Z0-9]{2,6}$/.test(v)) return;
      if (S.wl.indexOf(v) < 0) S.wl.push(v);
      inp.value = ''; save(); updateSide();
    });
    document.addEventListener('keydown', function (e) {
      if (!root || !root.classList.contains('active')) return;
      if (e.key === 'Escape') { if ($('chxModal')) closeModal(); else if (tool !== 'cursor') setTool('cursor'); else if ($('chxWrap').classList.contains('full')) toggleFull(); }
      // ketik huruf langsung → kotak cari (seperti TradingView)
      var tag = (e.target && e.target.tagName) || '';
      if (/^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA' && !$('chxModal')) {
        var s2 = $('chxSym'); s2.focus(); s2.value = e.key.toUpperCase(); searchDrop(s2.value); e.preventDefault();
      }
    });
    document.addEventListener('fullscreenchange', function () {
      var w = $('chxWrap'); if (!w) return;
      if (!document.fullscreenElement && w.classList.contains('full')) { w.classList.remove('full'); document.body.classList.remove('chx-full-on'); placeRefs(); }
      setTimeout(relayout, 60);
    });
    window.addEventListener('resize', debounce(relayout, 120));
    window.addEventListener('resize', debounce(fitFull, 140));
    window.addEventListener('orientationchange', function () { setTimeout(relayout, 250); });
    document.addEventListener('es:page', function (e) { if (e.detail === 'chart') setTimeout(relayout, 30); });
    // tema terang/gelap berubah → warna chart ikut
    new MutationObserver(debounce(function () { cells.forEach(function (c) { c.applyTheme(); }); updateSide(); }, 60))
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    // harga live (DATA.live) diperbarui dashboard tiap menit → watchlist ikut
    setInterval(function () { if (root.classList.contains('active') && S.wlOpen) updateSide(); }, 60000);
  }
  // Tinggi area chart = sisa layar di bawah header & di atas bottom nav (HP). Dihitung, bukan ditebak.
  function fit() {
    var w = $('chxWrap');
    if (!w || w.classList.contains('full') || !root || !root.classList.contains('active')) return;
    var vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    var top = w.getBoundingClientRect().top + (window.pageYOffset || 0);
    var bn = $('bottomNav'), bh = 0;
    if (bn) { var cs = getComputedStyle(bn); if (cs.display !== 'none' && cs.visibility !== 'hidden' && cs.position === 'fixed') bh = bn.getBoundingClientRect().height; }
    var minH = vh <= 500 ? 240 : 380;
    w.style.height = Math.max(minH, Math.floor(vh - top - bh - 10)) + 'px';
  }
  function relayout() {
    var want = cellCount();
    if (cells.length !== want || $('chxGrid').getAttribute('data-layout') !== layoutEff()) buildCells();
    syncToolbar(); fit();
    setTimeout(function () { cells.forEach(function (c) { c._lh = -1; c.resize(); }); }, 30);
  }
  // Tabel Konsensus/Stockpick: di layar penuh dipindah ke dalam kotak chart (di bawah chart), keluar → kembali ke bawah kotak.
  function placeRefs() {
    var w = $('chxWrap'), r = $('chxRefs');
    if (!w || !r) return;
    if (w.classList.contains('full')) { if (r.parentNode !== w) w.insertBefore(r, $('chxExit')); }
    else if (r.parentNode === w) w.parentNode.insertBefore(r, w.nextSibling);
    fitFull();
  }
  // Layar penuh: chart setinggi layar (dikurangi kartu harga, toolbar, bar rentang); tabel di bawahnya, digulir.
  function fitFull() {
    var w = $('chxWrap'), mid = w && w.querySelector('.chx-mid');
    if (!mid) return;
    if (!w.classList.contains('full')) { mid.style.height = ''; return; }
    var used = 0;
    ['.chx-quote', '.chx-top', '.chx-bot'].forEach(function (q) { var e = w.querySelector(q); if (e) used += e.offsetHeight; });
    var vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    mid.style.height = Math.max(260, Math.round(vh * 0.6), vh - used) + 'px';
    setTimeout(function () { cells.forEach(function (c) { c._lh = -1; c.resize(); }); }, 30);
  }
  function toggleFull() {
    var w = $('chxWrap');
    var on = !w.classList.contains('full');
    w.classList.toggle('full', on);
    document.body.classList.toggle('chx-full-on', on);
    placeRefs();
    try {
      if (on && w.requestFullscreen) w.requestFullscreen().catch(function () {});
      else if (!on && document.fullscreenElement) document.exitFullscreen().catch(function () {});
    } catch (_) {}
    if (!on) setTimeout(fit, 60);
    setTimeout(function () { cells.forEach(function (c) { c._lh = -1; c.resize(); }); }, 80);
  }
  function screenshot() {
    var c = activeCell(); if (!c || !c.main) return;
    try {
      var parts = [c.main.takeScreenshot()].concat(c.panes.map(function (p) { return p.chart.takeScreenshot(); }));
      var w = Math.max.apply(null, parts.map(function (x) { return x.width; })), h = parts.reduce(function (a, x) { return a + x.height; }, 0);
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h + 28;
      var g = cv.getContext('2d'), T = theme();
      g.fillStyle = T.bg; g.fillRect(0, 0, cv.width, cv.height);
      var y = 0; parts.forEach(function (x) { g.drawImage(x, 0, y); y += x.height; });
      g.fillStyle = T.text; g.font = '600 12px "Plus Jakarta Sans", sans-serif';
      g.fillText(c.code + ' · ' + ({ D: '1D', W: '1W', M: '1M' })[S.tf] + ' · Economstock Terminal · ' + fmtDate(Math.floor(Date.now() / 1000), true), 10, h + 18);
      var a = document.createElement('a');
      a.download = 'chart-' + c.code + '-' + new Date().toISOString().slice(0, 10) + '.png';
      a.href = cv.toDataURL('image/png'); a.click();
    } catch (e) { toast('Gagal menyimpan gambar'); }
  }

  // ─────────────────────────── CSS ───────────────────────────
  var CSS = [
    '#page-chart{padding:12px 16px 0}',
    '.chx-wrap{position:relative;display:flex;flex-direction:column;height:calc(100vh - 150px);min-height:0;background:var(--card);border:1px solid var(--border);border-radius:var(--radius-lg,20px);box-shadow:var(--shadow-card);overflow:hidden}',
    '.chx-wrap.full{position:fixed;inset:0;height:100vh;height:100dvh;border-radius:0;z-index:10040;border:0}',
    '.chx-exit{display:none;position:absolute;top:calc(8px + env(safe-area-inset-top));right:8px;z-index:30;width:34px;height:34px;border-radius:50%;border:1px solid var(--border);background:var(--card);color:var(--text);font-size:16px;font-weight:700;line-height:1;cursor:pointer;box-shadow:var(--shadow-card-lg)}',
    '.chx-exit:hover{color:var(--accent);border-color:var(--accent)}',
    '.chx-wrap.full .chx-exit{display:inline-flex;align-items:center;justify-content:center}',
    '.chx-wrap.full .chx-quote{padding-right:52px}',
    '.chx-wrap.full{overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}',
    '.chx-wrap.full>*{flex-shrink:0}',
    '.chx-wrap.full .chx-mid{flex:0 0 auto}',
    '.chx-wrap.full .chx-exit{position:fixed}',
    '.chx-wrap.full .chx-refs{flex-shrink:0;margin:0;padding:10px 10px calc(10px + env(safe-area-inset-bottom));border-top:1px solid var(--border);background:var(--bg2);overscroll-behavior:contain}',
    '.chx-wrap.full .chx-rt{box-shadow:none}',
    '.chx-wrap.full .chx-tw{max-height:none}',
    'body.chx-full-on{overflow:hidden}',
    '.chx-quote{flex-shrink:0;padding:10px 12px 8px;border-bottom:1px solid var(--border);background:var(--card)}',
    '.chx-quote:empty{display:none}',
    '.chx-q-row{display:flex;align-items:center;gap:10px;min-width:0}',
    '.chx-q-logo{position:relative;width:36px;height:36px;border-radius:50%;flex-shrink:0;background:var(--grad);display:flex;align-items:center;justify-content:center;overflow:hidden;box-shadow:0 0 0 2px var(--bg2)}',
    '.chx-q-logo:before{content:attr(data-ini);font:800 12px "IBM Plex Mono",monospace;color:#fff}',
    '.chx-q-logo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#fff}',
    '.chx-q-id{min-width:0;flex:1}',
    '.chx-q-code{display:flex;align-items:center;gap:6px;font:800 16px "IBM Plex Mono",monospace;color:var(--text)}',
    '.chx-q-code span{font:700 10px "Plus Jakarta Sans",sans-serif;color:var(--accent);background:var(--bg2);border:1px solid var(--border);border-radius:999px;padding:1px 7px;white-space:nowrap}',
    '.chx-q-name{font-size:11.5px;color:var(--text2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.chx-q-px{text-align:right;flex-shrink:0}',
    '.chx-q-px b{display:block;font:700 20px "IBM Plex Mono",monospace;color:var(--text);letter-spacing:-.3px}',
    '.chx-q-px span{font:700 11.5px "IBM Plex Mono",monospace}',
    '.chx-q-tog{flex-shrink:0;width:26px;height:26px;border-radius:7px;border:1px solid var(--border);background:var(--bg2);color:var(--text2);cursor:pointer;font-size:11px}',
    '.chx-q-tog:hover{color:var(--accent);border-color:var(--accent)}',
    '.chx-q-ohlc{display:flex;gap:4px 14px;flex-wrap:wrap;margin-top:8px;padding-top:8px;border-top:1px dashed var(--border2);font:600 11px "IBM Plex Mono",monospace;color:var(--text3)}',
    '.chx-q-ohlc b{color:var(--text);margin-left:4px;font-weight:700}',
    '.chx-q-date{margin-left:auto}',
    '.chx-q-rsi{display:flex;align-items:center;gap:10px;margin-top:8px}',
    '.chx-q-rsi .l{font-size:11.5px;font-weight:700;color:var(--text2);white-space:nowrap}.chx-q-rsi .l b{font-family:"IBM Plex Mono",monospace}',
    '.chx-q-rsi .bar{position:relative;flex:1;height:6px;border-radius:999px;background:linear-gradient(90deg,var(--green) 0 30%,var(--bg3) 30% 70%,var(--red) 70% 100%)}',
    '.chx-q-rsi .bar i{position:absolute;top:50%;width:4px;height:14px;border-radius:2px;background:var(--text);box-shadow:0 0 0 2px var(--card);transform:translate(-50%,-50%);transition:left .4s}',
    '.chx-q-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}',
    '.chx-q-chips span{font-size:11px;font-weight:600;color:var(--text2);background:var(--bg2);border:1px solid var(--border2);border-radius:8px;padding:3px 8px;white-space:nowrap}',
    '.chx-q-chips b{font-family:"IBM Plex Mono",monospace;color:var(--text);margin-left:3px}',
    '.chx-q-chips .up b{color:var(--green)}.chx-q-chips .dn b{color:var(--red)}',
    '.chx-ana.on{border-color:var(--accent);color:var(--accent);background:var(--grad-soft,var(--bg2));box-shadow:0 0 0 1px var(--accent) inset,0 0 14px rgba(109,40,217,.22)}',
    '.chx-ana span{display:inline!important}',
    '.chx-ind-item[hidden],.chx-ind-grp[hidden],.chx-ind-none[hidden]{display:none}',
    '.chx-ind-none{padding:18px 10px;text-align:center;color:var(--text3);font-size:12.5px}',
    '.chx-chk{display:inline-flex;align-items:center;gap:7px;padding:5px 11px 5px 8px;border-radius:9px;border:1px solid var(--border);background:var(--card);color:var(--text);font:700 12px inherit;font-family:inherit;cursor:pointer;flex-shrink:0;white-space:nowrap;user-select:none;transition:border-color .15s,background .15s}',
    '.chx-chk input{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}',
    '.chx-chk i{width:16px;height:16px;border-radius:5px;border:2px solid var(--text3);display:inline-flex;align-items:center;justify-content:center;transition:background .15s,border-color .15s}',
    '.chx-chk i:after{content:"";width:4px;height:8px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg) translate(-1px,-1px);opacity:0}',
    '.chx-chk:hover{border-color:var(--accent)}',
    '.chx-chk:has(input:checked){border-color:var(--accent);background:var(--grad-soft,var(--bg2))}',
    '.chx-chk input:checked+i{background:var(--accent);border-color:var(--accent)}.chx-chk input:checked+i:after{opacity:1}',
    '[data-theme="dark"] .chx-chk i:after{border-color:#1a0f3c}',
    '.chx-chk input:focus-visible+i{box-shadow:0 0 0 3px rgba(109,40,217,.3)}',
    '.chx-refs:empty{display:none}',
    '.chx-refs{margin-top:12px;padding-bottom:calc(84px + env(safe-area-inset-bottom))}',
    '.chx-rt-grid{display:grid;gap:12px}',
    '@media (min-width:1025px){.chx-rt-grid.two{grid-template-columns:1fr 1.25fr}}',
    '.chx-rt{min-width:0;background:var(--card);border:1px solid var(--border);border-radius:var(--radius-lg,20px);box-shadow:var(--shadow-card);padding:14px;overflow:hidden}',
    '.chx-rt-h{display:flex;align-items:center;gap:10px;margin-bottom:12px}',
    '.chx-rt-h b{display:block;font-size:14px;font-weight:800;color:var(--text)}.chx-rt-h small{font-size:11.5px;color:var(--text2)}',
    '.chx-rt-ic{width:34px;height:34px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:17px;flex-shrink:0}',
    '.chx-rt-ic.cons{background:rgba(20,184,166,.15);box-shadow:inset 0 0 0 1px rgba(20,184,166,.4)}',
    '.chx-rt-ic.pick{background:rgba(96,165,250,.15);box-shadow:inset 0 0 0 1px rgba(96,165,250,.4)}',
    '.chx-rt-empty{padding:16px 6px;text-align:center;font-size:12.5px;color:var(--text2)}',
    '.chx-rt-kpi{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}',
    '.chx-rt-kpi>div{background:var(--bg2);border:1px solid var(--border2);border-radius:12px;padding:8px 10px;min-width:0}',
    '.chx-rt-kpi>div.w{grid-column:1/-1}',
    '.chx-rt-kpi span{display:block;font-size:10.5px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.4px}',
    '.chx-rt-kpi b{font:700 16px "IBM Plex Mono",monospace;color:var(--text)}.chx-rt-kpi em{font:700 12px "IBM Plex Mono",monospace;font-style:normal;margin-left:6px}',
    '.chx-rt-kpi small{font-size:11px;color:var(--text2)}.chx-rt-kpi small b{font:inherit;font-weight:800}',
    '.chx-bns{display:flex;height:8px;border-radius:999px;overflow:hidden;background:var(--bg3);margin:6px 0 5px}',
    '.chx-bns i{display:block;height:100%}.chx-bns .b{background:var(--green)}.chx-bns .n{background:#9ca3af}.chx-bns .s{background:var(--red)}',
    '.chx-tw{max-height:300px;overflow:auto;border:1px solid var(--border2);border-radius:12px;-webkit-overflow-scrolling:touch}',
    '.chx-t{width:100%;border-collapse:collapse;font-size:12px}',
    '.chx-t th{position:sticky;top:0;z-index:1;background:var(--bg2);color:var(--text3);font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;text-align:left;padding:7px 8px;white-space:nowrap}',
    '.chx-t td{padding:7px 8px;border-top:1px solid var(--border2);white-space:nowrap;color:var(--text)}',
    '.chx-t .r{text-align:right}.chx-t .m{font-family:"IBM Plex Mono",monospace;font-weight:600}.chx-t .d{color:var(--text2);font-size:11px}',
    '.chx-t .f{font-weight:700;max-width:170px;overflow:hidden;text-overflow:ellipsis}',
    '.chx-t .up{color:var(--green)}.chx-t .dn{color:var(--red)}',
    '.chx-t tbody tr:hover{background:var(--bg2)}',
    '.chx-t tr.pk{cursor:pointer}.chx-t tr.pk.on{background:var(--grad-soft,var(--bg2))}.chx-t tr.pk.on td:first-child{box-shadow:inset 3px 0 0 #60a5fa}',
    '.chx-radio{display:inline-block;width:12px;height:12px;border-radius:50%;border:2px solid var(--text3);margin-right:7px;vertical-align:-1px}',
    '.chx-t tr.pk.on .chx-radio{border-color:#60a5fa;background:radial-gradient(#60a5fa 0 3px,transparent 3.5px)}',
    '.chx-t tr.pk.cs.on td:first-child{box-shadow:inset 3px 0 0 #14b8a6}.chx-t tr.pk.cs.on .chx-radio{border-color:#14b8a6;background:radial-gradient(#14b8a6 0 3px,transparent 3.5px)}',
    '.chx-tag{display:inline-block;font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;background:var(--bg3);color:var(--text2)}',
    '.chx-tag.b{background:var(--green-bg);color:var(--green)}.chx-tag.s{background:var(--red-bg);color:var(--red)}',
    '.chx-rt-note{margin-top:8px;font-size:10.5px;line-height:1.45;color:var(--text3)}',
    '@media (max-width:640px){.chx-rt{padding:12px;border-radius:14px}.chx-t{font-size:11.5px}.chx-t th,.chx-t td{padding:6px}.chx-t .f{max-width:120px}.chx-chk{padding:4px 9px 4px 7px;font-size:11.5px}}',
    '.chx-sub{font-size:10.5px;color:var(--text3);margin:6px 0 2px}',
    '.chx-ref{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px dashed var(--border2);font-size:11.5px}',
    '.chx-ref b{display:block;color:var(--text);font-weight:700}.chx-ref small{color:var(--text3);font-size:10.5px}',
    '.chx-ref span{font:600 11px "IBM Plex Mono",monospace;color:var(--text);text-align:right;white-space:nowrap}.chx-ref em{font-style:normal;margin-left:3px}',
    '.chx-ref.pick{cursor:pointer;border-radius:8px;padding:6px}.chx-ref.pick:hover{background:var(--bg2)}',
    '.chx-ref.pick.on{background:var(--grad-soft,var(--bg2));box-shadow:inset 3px 0 0 #60a5fa}',
    '@media (max-width:640px){.chx-bl{display:none!important}}',
    '.chx-ana-h{margin:14px 0 4px;font-size:10.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--text3)}',
    '.chx-ana-note{margin-top:8px;font-size:10.5px;line-height:1.45;color:var(--text3)}',
    '.chx-top,.chx-bot{display:flex;align-items:center;gap:6px;padding:6px 8px;background:var(--bg2);border-bottom:1px solid var(--border);flex-shrink:0;min-width:0;overflow-x:auto;scrollbar-width:none}',
    '.chx-top::-webkit-scrollbar,.chx-bot::-webkit-scrollbar{display:none}',
    '.chx-bot{border-bottom:0;border-top:1px solid var(--border);padding:4px 8px}',
    '.chx-grow{flex:1}',
    '.chx-attr{font-size:10px;color:var(--text3);text-decoration:none;white-space:nowrap;opacity:.7;flex-shrink:0}.chx-attr:hover{color:var(--accent);opacity:1}',
    '.chx-sep{width:1px;height:22px;background:var(--border);flex-shrink:0}',
    '.chx-hsep{height:1px;width:22px;background:var(--border);margin:4px auto}',
    '.chx-sym-wrap{position:relative;flex-shrink:0}',
    '.chx-sym-ico{position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--text3);font-size:14px;pointer-events:none}',
    '.chx-sym{box-sizing:border-box;width:118px;padding:6px 10px 6px 26px;border-radius:9px;border:1px solid var(--border);background:var(--card);color:var(--text);font:800 13px "IBM Plex Mono",ui-monospace,monospace;text-transform:uppercase;outline:none}',
    '.chx-sym:focus{border-color:var(--accent);width:190px}',
    '.chx-dd{position:fixed;z-index:10060;width:min(300px,calc(100vw - 12px));max-height:340px;overflow:auto;background:var(--card);border:1px solid var(--border);border-radius:12px;box-shadow:var(--shadow-card-lg);padding:4px}',
    '.chx-dd-item{display:flex;gap:10px;align-items:baseline;padding:7px 10px;border-radius:8px;cursor:pointer;font-size:12.5px}',
    '.chx-dd-item b{font-family:"IBM Plex Mono",monospace;color:var(--accent);width:52px;flex-shrink:0}',
    '.chx-dd-item span{color:var(--text2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.chx-dd-item.hl,.chx-dd-item:hover{background:var(--bg2)}',
    '.chx-dd-empty{padding:12px;color:var(--text3);font-size:12px}',
    '.chx-seg{display:inline-flex;gap:2px;padding:2px;border-radius:9px;background:var(--card);border:1px solid var(--border);flex-shrink:0}',
    '.chx-seg button{border:0;background:none;color:var(--text2);font:700 12px "IBM Plex Mono",ui-monospace,monospace;padding:4px 9px;border-radius:7px;cursor:pointer;white-space:nowrap}',
    '.chx-seg button:hover{color:var(--accent)}',
    '.chx-seg button.on{background:var(--accent);color:#fff}',
    '[data-theme="dark"] .chx-seg button.on{color:#1a0f3c}',
    '.chx-lay button{padding:4px 7px;display:inline-flex}.chx-lay svg{width:18px;height:15px;fill:none;stroke:currentColor;stroke-width:1.6}',
    '.chx-sel{padding:5px 8px;border-radius:9px;border:1px solid var(--border);background:var(--card);color:var(--text);font:600 12px inherit;font-family:inherit;flex-shrink:0;cursor:pointer}',
    '.chx-btn{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:9px;border:1px solid var(--border);background:var(--card);color:var(--text);font:700 12px inherit;font-family:inherit;cursor:pointer;flex-shrink:0;white-space:nowrap}',
    '.chx-btn:hover{border-color:var(--accent);color:var(--accent)}',
    '.chx-btn.pri{background:var(--accent);border-color:var(--accent);color:#fff}',
    '[data-theme="dark"] .chx-btn.pri{color:#1a0f3c}',
    '.chx-btn svg,.chx-ibtn svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '.chx-ibtn{width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;border:0;background:none;color:var(--text2);cursor:pointer;flex-shrink:0}',
    '.chx-ibtn:hover{background:var(--card);color:var(--accent)}',
    '.chx-ibtn.on{background:var(--grad-soft,var(--bg3));color:var(--accent)}',
    '.chx-mid{flex:1;display:flex;min-height:0;min-width:0}',
    '.chx-left{width:42px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 0;background:var(--bg2);border-right:1px solid var(--border);overflow-y:auto;scrollbar-width:none}',
    '.chx-grid{flex:1;min-width:0;min-height:0;display:grid;gap:1px;background:var(--border)}',
    '.chx-grid[data-layout="1"]{grid-template:minmax(0,1fr)/minmax(0,1fr)}',
    '.chx-grid[data-layout="2h"]{grid-template:minmax(0,1fr)/minmax(0,1fr) minmax(0,1fr)}',
    '.chx-grid[data-layout="2v"]{grid-template:minmax(0,1fr) minmax(0,1fr)/minmax(0,1fr)}',
    '.chx-grid[data-layout="4"]{grid-template:minmax(0,1fr) minmax(0,1fr)/minmax(0,1fr) minmax(0,1fr)}',
    '.chx-cell{position:relative;background:var(--card);min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column}',
    '.chx-cell.on{box-shadow:inset 0 0 0 2px var(--accent)}',
    '.chx-cell.drawing .chx-main{cursor:crosshair}',
    '.chx-main{position:relative;flex-shrink:0}',
    '.chx-pz{position:absolute;top:0;right:0;bottom:0;width:72px;z-index:4;cursor:ns-resize;touch-action:none}',
    '.chx-zones{position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden}',
    '.chx-zone{position:absolute;box-sizing:border-box}',
    '.chx-zone.tp{background:rgba(5,150,105,.28);border-top:2px solid rgba(5,150,105,.85)}',
    '.chx-zone.tp2{background:rgba(5,150,105,.14);border-top:1px dashed rgba(5,150,105,.7)}',
    '.chx-zone.sl{background:rgba(225,29,72,.24);border-bottom:2px solid rgba(225,29,72,.85)}',
    '[data-theme="dark"] .chx-zone.tp{background:rgba(45,212,150,.24);border-top-color:rgba(74,222,128,.9)}',
    '[data-theme="dark"] .chx-zone.tp2{background:rgba(45,212,150,.12);border-top-color:rgba(74,222,128,.6)}',
    '[data-theme="dark"] .chx-zone.sl{background:rgba(251,113,133,.22);border-bottom-color:rgba(251,113,133,.9)}',
    '.chx-zone-lbl{position:absolute;top:4px;right:4px;padding:1px 6px;border-radius:5px;color:#fff;font:600 10px "IBM Plex Mono",monospace;white-space:nowrap}',
    '.chx-zone-lbl b{font-weight:800}.chx-zone-lbl i{font-style:normal;opacity:.9;margin-left:2px}',
    '.chx-zone.tp .chx-zone-lbl{background:rgba(5,150,105,.92)}.chx-zone.tp2 .chx-zone-lbl{background:rgba(5,150,105,.72)}',
    '.chx-zone.sl .chx-zone-lbl{top:auto;bottom:4px;background:rgba(225,29,72,.92)}',
    '.chx-zone-entry{position:absolute;height:0;border-top:2px solid #60a5fa}',
    '.chx-zone-entry span{position:absolute;left:4px;top:-17px;padding:0 6px;border-radius:5px;background:#3b82f6;color:#fff;font:700 10px "IBM Plex Mono",monospace;white-space:nowrap}',
    '.chx-panes{flex-shrink:0}',
    '.chx-pane{position:relative;border-top:1px solid var(--border)}',
    '.chx-lg-row{width:max-content;max-width:100%;padding:0 5px;border-radius:6px;background:color-mix(in srgb,var(--card) 72%,transparent)}',
    '.chx-legend{position:absolute;left:8px;top:6px;z-index:3;max-width:calc(100% - 96px);font:500 11.5px "IBM Plex Mono",ui-monospace,monospace;color:var(--text2);pointer-events:none}',
    '.chx-legend button{pointer-events:auto}',
    '.chx-lg-row{display:flex;flex-wrap:wrap;align-items:center;gap:2px 9px;line-height:1.55}',
    '.chx-lg-head{font-family:"Plus Jakarta Sans",sans-serif;gap:7px}',
    '.chx-lg-sym{font:800 14px "IBM Plex Mono",monospace;color:var(--text)}',
    '.chx-lg-name{font-size:11.5px;color:var(--text2);max-width:240px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.chx-lg-tf{font-size:10.5px;font-weight:800;color:var(--accent);background:var(--bg2);border:1px solid var(--border);border-radius:5px;padding:0 5px}',
    '.chx-lg-warn{font-size:10px;font-weight:800;color:var(--yellow);background:var(--yellow-bg);border-radius:5px;padding:0 5px;pointer-events:auto;cursor:help}',
    '.chx-lg-ohlc span{white-space:nowrap}.chx-lg-ohlc i{font-style:normal;color:var(--c);margin-left:3px;font-weight:600}',
    '.chx-lg-date{color:var(--text3)}',
    '.chx-lg-ind{gap:6px}.chx-lg-ind.off{opacity:.5}',
    '.chx-lg-iname{color:var(--text)}',
    '.chx-lg-vals i{font-style:normal;margin-right:5px}',
    '.chx-lg-stat{color:var(--text)!important;font-weight:600}',
    '.chx-lg-btns{display:inline-flex;gap:1px;opacity:0;transition:opacity .15s}',
    '.chx-lg-ind:hover .chx-lg-btns,.chx-plegend .chx-lg-btns{opacity:1}',
    '@media (hover:none){.chx-lg-btns{opacity:1}}',
    '.chx-lg-btns button,.chx-lg-tog{border:1px solid var(--border);background:var(--card);color:var(--text2);border-radius:5px;font-size:10.5px;line-height:1;padding:2px 4px;cursor:pointer}',
    '.chx-lg-btns button:hover,.chx-lg-tog:hover{color:var(--accent);border-color:var(--accent)}',
    '.chx-lg-tog{margin-top:2px;padding:1px 6px}',
    '.chx-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;z-index:4;color:var(--text2);font-size:13px;font-weight:600;background:var(--card);pointer-events:none}',
    '.chx-msg[hidden],.chx-dd[hidden]{display:none}',
    '.chx-side{width:260px;flex-shrink:0;display:flex;flex-direction:column;border-left:1px solid var(--border);background:var(--card);min-height:0}',
    '.chx-wrap.side-off .chx-side{display:none}',
    '.chx-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border-bottom:1px solid var(--border);font-size:13px}',
    '.chx-wl-add input{width:84px;padding:4px 8px;border-radius:7px;border:1px solid var(--border);background:var(--bg2);color:var(--text);font:700 12px "IBM Plex Mono",monospace;text-transform:uppercase;outline:none}',
    '.chx-wl-add input:focus{border-color:var(--accent)}',
    '.chx-wl-hdr,.chx-wl-row{display:grid;grid-template-columns:1fr 74px 62px 18px;gap:4px;align-items:center;padding:5px 10px}',
    '.chx-wl-hdr{font-size:10.5px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.4px;border-bottom:1px solid var(--border2)}',
    '.chx-wl-hdr span:nth-child(2),.chx-wl-hdr span:nth-child(3){text-align:right}',
    '.chx-wl{overflow:auto;max-height:42%;flex-shrink:0}',
    '.chx-wl-row{cursor:pointer;font:600 12px "IBM Plex Mono",monospace;border-bottom:1px solid var(--border2)}',
    '.chx-wl-row:hover{background:var(--bg2)}.chx-wl-row.on{background:var(--grad-soft,var(--bg2))}',
    '.chx-wl-code{font-weight:800;color:var(--text)}.chx-wl-last,.chx-wl-chg{text-align:right}',
    '.chx-wl-del{border:0;background:none;color:var(--text3);cursor:pointer;font-size:11px;opacity:0;padding:0}',
    '.chx-wl-row:hover .chx-wl-del{opacity:1}@media (hover:none){.chx-wl-del{opacity:.7}}',
    '.chx-empty{padding:12px;color:var(--text3);font-size:12px}',
    '.chx-info{flex:1;overflow:auto;padding:12px 12px 16px;border-top:1px solid var(--border)}',
    '.chx-info-code{font:800 18px "IBM Plex Mono",monospace;color:var(--text)}',
    '.chx-info-name{font-size:12px;color:var(--text2);margin-top:2px}',
    '.chx-info-tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}.chx-info-tags span{font-size:10.5px;font-weight:700;color:var(--accent);background:var(--bg2);border:1px solid var(--border);border-radius:999px;padding:1px 8px}',
    '.chx-rets{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin:12px 0 8px}',
    '.chx-ret{background:var(--bg2);border:1px solid var(--border2);border-radius:8px;padding:5px 6px;text-align:center}',
    '.chx-ret span{display:block;font-size:10px;font-weight:700;color:var(--text3)}.chx-ret b{font:700 12px "IBM Plex Mono",monospace}',
    '.chx-info-row{display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px dashed var(--border2);font-size:11.5px}',
    '.chx-info-row span{color:var(--text2)}.chx-info-row b{font:600 11.5px "IBM Plex Mono",monospace;color:var(--text);text-align:right}',
    '.chx-toast{position:absolute;left:50%;bottom:44px;transform:translate(-50%,8px);background:var(--text);color:var(--card);font-size:12px;font-weight:700;padding:6px 14px;border-radius:999px;opacity:0;pointer-events:none;transition:opacity .2s,transform .2s;z-index:20;white-space:nowrap}',
    '.chx-toast.show{opacity:.92;transform:translate(-50%,0)}',
    '.chx-modal-bg{position:fixed;inset:0;z-index:10070;background:rgba(10,5,33,.45);display:flex;align-items:center;justify-content:center;padding:16px}',
    '.chx-modal{width:min(520px,100%);max-height:min(640px,90vh);display:flex;flex-direction:column;background:var(--card);border:1px solid var(--border);border-radius:16px;box-shadow:var(--shadow-card-lg);overflow:hidden;color:var(--text)}',
    '.chx-modal-sm{width:min(380px,100%)}',
    '.chx-modal-head{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--border);font-size:14px}',
    '.chx-modal-head input{flex:1;min-width:0;padding:7px 10px;border-radius:9px;border:1px solid var(--border);background:var(--bg2);color:var(--text);font:inherit;font-size:13px;outline:none}',
    '.chx-modal-head input:focus{border-color:var(--accent)}',
    '.chx-x{margin-left:auto;border:0;background:none;color:var(--text2);font-size:15px;cursor:pointer;padding:4px}',
    '.chx-modal-body{flex:1;min-height:0;overflow:auto;padding:6px 8px 10px;overscroll-behavior:contain}',
    '.chx-modal-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-top:1px solid var(--border);font-size:12px;color:var(--text2)}',
    '.chx-ind-grp{font-size:10.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--text3);padding:10px 8px 4px}',
    '.chx-ind-item{display:flex;width:100%;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;border:0;border-radius:9px;background:none;color:var(--text);font:600 13px inherit;font-family:inherit;text-align:left;cursor:pointer}',
    '.chx-ind-item:hover{background:var(--bg2);color:var(--accent)}.chx-ind-item small{color:var(--text3);font-size:11px;font-weight:600;white-space:nowrap}',
    '.chx-set-sec{font-size:10.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--text3);padding:10px 6px 4px}',
    '.chx-set-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px;font-size:13px}',
    '.chx-set-row input[type=number],.chx-set-row select{width:110px;padding:5px 8px;border-radius:8px;border:1px solid var(--border);background:var(--bg2);color:var(--text);font:600 13px "IBM Plex Mono",monospace}',
    '.chx-set-row input[type=color]{width:44px;height:28px;border:1px solid var(--border);border-radius:7px;background:none;padding:1px;cursor:pointer}',
    // nav: tetap tampil normal untuk paket Tracker (tidak ikut gaya terkunci)
    'body.scope-tracker .nav-tabs .nav-tab.chx-nav{opacity:1}body.scope-tracker .nav-tabs .nav-tab.chx-nav::before{content:none}',
    'body.scope-tracker .bottom-nav-item#bn-chart{opacity:1}',
    '@media (min-width:1025px){.chx-nav-ico{display:none}}',
    // layar sedang & HP
    '.chx-mid{position:relative}',
    '.chx-wrap{height:auto}',
    // laptop kecil
    '@media (max-width:1100px){.chx-side{width:220px}.chx-btn span{display:none}}',
    // tablet & HP mendatar: watchlist jadi laci di atas chart, pemisah disembunyikan supaya bar muat
    '@media (max-width:900px),(max-height:500px){' +
      '.chx-side{position:absolute;right:0;top:0;bottom:0;z-index:15;width:min(280px,86%);box-shadow:-10px 0 30px rgba(0,0,0,.22)}' +
      '.chx-top .chx-sep{display:none}' +
      '.chx-sym{width:96px}.chx-top{gap:4px}' +
    '}',
    // HP tegak
    '@media (max-width:640px){' +
      '#page-chart{padding:6px 6px 0}' +
      '.chx-wrap{min-height:0;border-radius:14px}' +
      '.chx-top{flex-wrap:wrap;row-gap:6px;overflow:visible;padding:6px}' +
      '.chx-top .chx-grow{display:none}' +
      '.chx-sym-wrap{flex:1 1 92px;min-width:92px}.chx-sym,.chx-sym:focus{width:100%}' +
      '.chx-sel{flex:1 1 104px;min-width:0}' +
      '.chx-lay [data-lay="2h"],.chx-lay [data-lay="4"]{display:none}' +
      '.chx-ibtn{width:30px;height:30px}' +
      '.chx-left{width:34px}.chx-left .chx-ibtn{width:28px;height:28px}' +
      '.chx-bot{flex-wrap:wrap;row-gap:4px;overflow:visible;padding:4px 6px}' +
      '.chx-rng{flex:1 1 100%;overflow-x:auto;scrollbar-width:none;justify-content:space-between}.chx-rng::-webkit-scrollbar{display:none}' +
      '.chx-seg button{padding:4px 7px;font-size:11.5px}' +
      '.chx-legend{left:6px;top:4px;max-width:calc(100% - 70px);font-size:10.5px}' +
      '.chx-lg-name,.chx-lg-date{display:none}' +
      '.chx-lg-ohlc{gap:0 7px}' +
      '.chx-modal-bg{align-items:flex-end;padding:0}.chx-modal{width:100%;max-height:82vh;border-radius:16px 16px 0 0}' +
      '.chx-modal-ind{height:min(560px,calc(100% - 8px));max-height:none}' +
      '.chx-quote{padding:8px 10px 6px}.chx-q-logo{width:30px;height:30px}.chx-q-code{font-size:14px}.chx-q-px b{font-size:17px}' +
      '#chxZin,#chxZout{display:none}' +
      '.chx-q-ohlc{gap:2px 10px;font-size:10.5px}.chx-q-chips span{font-size:10.5px;padding:2px 7px}' +
      '.chx-ana span{display:inline!important}' +
    '}',
    // HP mendatar: bar dirapatkan, legenda ringkas
    '@media (max-height:500px) and (orientation:landscape){' +
      '#page-chart{padding:4px 6px 0}' +
      '.chx-top,.chx-bot{padding:3px 6px}.chx-ibtn{width:28px;height:28px}' +
      '.chx-left{width:34px;gap:0;padding:2px 0}.chx-left .chx-ibtn{width:28px;height:26px}.chx-hsep{margin:2px auto}' +
      '.chx-lg-name,.chx-lg-date{display:none}.chx-legend{font-size:10.5px}' +
      '.chx-q-ohlc,.chx-q-chips{display:none}.chx-quote{padding:4px 8px}.chx-q-rsi{margin-top:4px}' +
    '}'
  ].join('\n');

  // ─────────────────────────── Buka halaman ───────────────────────────
  function open() {
    root = $('page-chart');
    if (!root) return;
    if (!LW()) {   // lightweight-charts belum termuat (defer) → tunggu sebentar
      root.innerHTML = '<div class="chx-wrap" style="align-items:center;justify-content:center;color:var(--text2)">Memuat chart…</div>';
      var n = 0;
      (function wait() { if (LW()) { open(); return; } if (++n < 60) setTimeout(wait, 200); })();
      return;
    }
    if (!built) {
      root.innerHTML = skeleton();
      built = true;
      if (window.innerWidth <= 900 || window.innerHeight <= 500) S.wlOpen = false;   // HP & tablet: watchlist jadi laci, tertutup dulu
      if ((narrow() || window.innerHeight <= 500) && !S.mobInit) { S.legendOpen = false; S.mobInit = true; save(); }
      bind();
      syncToolbar();
      // kode bersama dari menu lain (pilihan terakhir user) → chart utama
      var es = window.ESCode && window.ESCode.get();
      if (es && S.layout === '1') S.cells[S.active] = es;
      fit();
      buildCells();
      syncToolbar();
      setTool('cursor');
      loadIndex().then(updateSide);
      updateSide();
      // dropdown cari posisinya mengikuti kotak input (fixed supaya tidak terpotong)
      var sym = $('chxSym'), drop = $('chxSymDrop');
      var place = function () { var r = sym.getBoundingClientRect(); drop.style.left = Math.max(6, Math.min(r.left, window.innerWidth - drop.offsetWidth - 6)) + 'px'; drop.style.top = (r.bottom + 4) + 'px'; };
      sym.addEventListener('focus', place); sym.addEventListener('input', place); window.addEventListener('scroll', place, { passive: true });
    } else {
      var c = activeCell(), es2 = window.ESCode && window.ESCode.get();
      if (c && es2 && es2 !== c.code && S.layout === '1') c.setCode(es2);
      setTimeout(function () { relayout(); updateSide(); }, 30);
    }
  }

  // ─────────────────────────── Injeksi menu ───────────────────────────
  function inject(acc) {
    if ($('page-chart')) return;
    var st = document.createElement('style'); st.id = 'chxStyle'; st.textContent = CSS; document.head.appendChild(st);
    var page = document.createElement('div');
    page.className = 'page'; page.id = 'page-chart';
    var anchor = $('page-smartmoney') || $('page-tracker') || document.querySelector('.page:last-of-type');
    if (anchor) anchor.parentNode.insertBefore(page, anchor.nextSibling); else document.body.appendChild(page);

    var badge = acc && acc.admin && acc.access === 'admin' ? ' <span class="chx-adm" title="Saat ini hanya admin yang melihat menu ini" style="font-size:9px;font-weight:800;color:var(--accent);border:1px solid var(--border);border-radius:5px;padding:0 4px;vertical-align:1px">ADMIN</span>' : '';
    // Menu Chart hanya di bilah samping (tidak di nav atas / bawah).
    var an = $('acctNav');
    if (an) {
      var grp = document.createElement('div');
      grp.className = 'acct-nav-group'; grp.setAttribute('data-page', 'chart');
      grp.innerHTML = '<button type="button" class="acct-nav-page"><span class="acct-nav-ico" aria-hidden="true">📉</span>Chart' + badge + '</button>';
      grp.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var menu = $('acctMenu'), wrap = $('acctWrap');
        if (menu) menu.classList.remove('open'); if (wrap) wrap.classList.remove('menu-open');
        if (typeof window.showPage === 'function') window.showPage('chart');
        open();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      an.appendChild(grp);
    }
    // buka ulang setelah reload bila sebelumnya di menu Chart, atau lewat tautan #chart
    var reload = false;
    try { var nav = performance.getEntriesByType('navigation')[0]; reload = nav && nav.type === 'reload'; } catch (_) {}
    var again = false; try { again = sessionStorage.getItem('es_chart_open') === '1'; } catch (_) {}
    if (location.hash === '#chart' || (reload && again)) {
      setTimeout(function () { if (typeof window.showPage === 'function') { window.showPage('chart'); open(); } }, 400);
    }
    window.addEventListener('pagehide', function () {
      try { sessionStorage.setItem('es_chart_open', page.classList.contains('active') ? '1' : '0'); } catch (_) {}
    });
  }

  window.EsChart = { open: open };

  function boot() {
    fetch('/api/chart/access', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (acc) { if (acc && acc.allowed) inject(acc); })
      .catch(function () {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
