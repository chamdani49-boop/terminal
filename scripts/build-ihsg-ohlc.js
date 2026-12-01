/**
 * scripts/build-ihsg-ohlc.js — candle HARIAN IHSG (^JKSE) dari Yahoo Finance.
 *
 * Output: public/ihsg-ohlc.json (kecil, ±1.300 candle untuk 5 tahun)
 *   {
 *     "generated_at": "2026-12-01T10:00:00.000Z",
 *     "source": "yahoo",
 *     "symbol": "^JKSE",
 *     "candles": [[unixDaySec, open, high, low, close], ...]   // urut naik
 *   }
 *
 * Dipakai halaman Home (public/home.html) untuk grafik IHSG. Sengaja file
 * TERPISAH dari public/ohlc.json supaya konsumen ohlc.json (Tracker, Screener,
 * popup candle) tidak berubah, dan Home tidak perlu mengunduh 3,5 MB.
 *
 * Robust: kalau fetch gagal, file lama dipertahankan (exit 0, tidak menimpa).
 * Dijalankan oleh .github/workflows/refresh-ohlc.yml setelah build-ohlc.js.
 *
 * Usage: node scripts/build-ihsg-ohlc.js
 */

const fs = require('fs');
const path = require('path');

const OUT_PATH = path.join(__dirname, '..', 'public', 'ihsg-ohlc.json');
const SYMBOL = '^JKSE';
const RANGE = '5y';
const MAX_RETRIES = 4;
const RETRY_BACKOFF_MS = 2000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isoDay = (d) => d.toISOString().slice(0, 10);
const dayToUnix = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 1000);
const round2 = (x) => Math.round(x * 100) / 100;

async function fetchYahoo() {
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  const qs = `?interval=1d&range=${RANGE}`;
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const host = hosts[(attempt - 1) % hosts.length];
    try {
      const res = await fetch(`https://${host}/v8/finance/chart/${encodeURIComponent(SYMBOL)}${qs}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
          'Accept': 'application/json,text/plain,*/*',
        },
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (!result) throw new Error('Yahoo: ' + (json?.chart?.error?.description || 'no result'));

      // Yahoo memberi timestamp jam buka bursa (WIB). Geser +7 jam sebelum ambil
      // tanggal supaya hari bursa tidak mundur sehari saat dinormalisasi ke UTC.
      const gmtoffset = Number(result.meta?.gmtoffset) || 7 * 3600;
      const ts = result.timestamp || [];
      const q = result.indicators?.quote?.[0] || {};
      const byDay = new Map();
      for (let i = 0; i < ts.length; i++) {
        const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
        if (![o, h, l, c].every(Number.isFinite)) continue;
        const day = dayToUnix(isoDay(new Date((ts[i] + gmtoffset) * 1000)));
        byDay.set(day, [day, round2(o), round2(h), round2(l), round2(c)]);   // dobel hari → ambil terakhir
      }
      const candles = [...byDay.values()].sort((a, b) => a[0] - b[0]);
      if (candles.length < 50) throw new Error(`candle terlalu sedikit (${candles.length})`);
      return candles;
    } catch (e) {
      lastErr = e;
      console.warn(`⚠  ${SYMBOL} attempt ${attempt}/${MAX_RETRIES} gagal: ${e.message}`);
      if (attempt < MAX_RETRIES) await sleep(RETRY_BACKOFF_MS * attempt);
    }
  }
  throw lastErr;
}

(async () => {
  try {
    const candles = await fetchYahoo();
    const out = { generated_at: new Date().toISOString(), source: 'yahoo', symbol: SYMBOL, candles };
    fs.writeFileSync(OUT_PATH, JSON.stringify(out));
    const last = candles[candles.length - 1];
    console.log(`✓ ${SYMBOL}: ${candles.length} candle, terakhir ${isoDay(new Date(last[0] * 1000))} close ${last[4]}`);
  } catch (e) {
    console.error(`✗ ${SYMBOL} gagal: ${e.message} — file lama dipertahankan.`);
  }
})();
