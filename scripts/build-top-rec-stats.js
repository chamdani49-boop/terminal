/**
 * scripts/build-top-rec-stats.js — kualitas "Saham paling banyak direkom" (menu Tracker).
 *
 * Tiap hari, ambil 5 saham dengan rekomendasi terbanyak (jumlah baris per
 * ticker pada tanggal rekomendasi, sama seperti panel di Tracker), lalu lihat
 * apakah harganya naik/turun/flat dari OPEN ke CLOSE di hari itu juga.
 * Hasilnya dirangkum per urutan (1–5) untuk 30 hari terakhir.
 *
 * Input : public/tracker-history.json (arsip rekomendasi), public/ohlc.json
 * Output: public/top-rec-stats.json (kecil, dipakai tab "Top Rekom" di Home)
 *   {
 *     generated_at, source, window: {from, to, days},
 *     firms, recs,
 *     ranks: [{ rank, days, up, down, flat, winrate }]   // winrate = % (bulat)
 *   }
 *
 * Seri jumlah rekomendasi diurutkan sesuai urutan baris arsip (stabil).
 * Hari tanpa candle (libur / belum ada) dilewati.
 * Dijalankan oleh .github/workflows/refresh-ohlc.yml setelah build-ohlc.js.
 *
 * Usage: node scripts/build-top-rec-stats.js
 */

const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');
const OUT_PATH = path.join(PUB, 'top-rec-stats.json');
const WINDOW_DAYS = 30;   // kalender, inklusif tanggal terakhir
const TOP_N = 5;

const isoOf = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(PUB, name), 'utf8'));
}

function main() {
  let hist, ohlc;
  try {
    hist = readJson('tracker-history.json');
    ohlc = readJson('ohlc.json');
  } catch (e) {
    console.warn('⚠ top-rec-stats: input tidak terbaca, file lama dipertahankan —', e.message);
    return;
  }
  const items = Array.isArray(hist.items) ? hist.items : [];
  const tickers = ohlc.tickers || {};

  // Index candle: ticker → { 'YYYY-MM-DD': [open, close] }
  const px = {};
  let lastDay = '';
  for (const [t, v] of Object.entries(tickers)) {
    const m = (px[t] = {});
    for (const c of v.candles || []) {
      const d = isoOf(c[0]);
      m[d] = [c[1], c[4]];
      if (d > lastDay) lastDay = d;
    }
  }
  if (!lastDay) { console.warn('⚠ top-rec-stats: ohlc.json kosong, dilewati.'); return; }

  const from = isoOf(Date.parse(lastDay + 'T00:00:00Z') / 1000 - (WINDOW_DAYS - 1) * 86400);

  // Hitung rekomendasi per hari per ticker (urutan kemunculan dipertahankan).
  const byDay = new Map();
  const firms = new Set();
  let recs = 0;
  for (const r of items) {
    const d = r.tanggal;
    if (!d || d < from || d > lastDay || !r.ticker) continue;
    let m = byDay.get(d);
    if (!m) byDay.set(d, (m = new Map()));
    m.set(r.ticker, (m.get(r.ticker) || 0) + 1);
    if (r.firm) firms.add(r.firm);
    recs++;
  }

  const ranks = Array.from({ length: TOP_N }, (_, i) => ({ rank: i + 1, days: 0, up: 0, down: 0, flat: 0, winrate: 0 }));
  const days = [];
  for (const d of Array.from(byDay.keys()).sort()) {
    const top = Array.from(byDay.get(d).entries()).sort((a, b) => b[1] - a[1]).slice(0, TOP_N);
    let any = false;
    top.forEach(([t], i) => {
      const p = px[t] && px[t][d];
      if (!p || !(p[0] > 0)) return;
      const r = ranks[i];
      r.days++;
      if (p[1] > p[0]) r.up++; else if (p[1] < p[0]) r.down++; else r.flat++;
      any = true;
    });
    if (any) days.push(d);
  }
  ranks.forEach((r) => { r.winrate = r.days ? Math.round((r.up / r.days) * 100) : 0; });

  const out = {
    generated_at: new Date().toISOString(),
    source: 'tracker-history.json + ohlc.json',
    window: { from, to: lastDay, days: days.length },
    firms: firms.size,
    recs,
    ranks,
  };
  fs.writeFileSync(OUT_PATH, JSON.stringify(out) + '\n');
  console.log(`✓ top-rec-stats: ${days.length} hari bursa (${from} → ${lastDay}), ${firms.size} sekuritas, ${recs} rekomendasi`);
  ranks.forEach((r) => console.log(`  #${r.rank}: naik ${r.up} · turun ${r.down} · flat ${r.flat} · winrate ${r.winrate}%`));
}

main();
