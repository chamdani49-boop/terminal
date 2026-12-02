/**
 * scripts/build-home-notif.js — bahan notifikasi lonceng di Home (public/home.html).
 *
 * Notifikasi tampil untuk SEMUA user (termasuk yang belum berlangganan), tetapi
 * data.json dan valuation/index.json diproteksi langganan. Skrip ini meringkas
 * hanya yang dibutuhkan notifikasi menjadi file kecil yang tidak diproteksi:
 *   - konsensus: sekuritas + tanggal + kode saham (dari data.json → consensus_slim)
 *   - laporan keuangan baru: kode + periode + waktu data diambil (valuation/index.json)
 * Tidak berisi target harga, rekomendasi, ataupun angka valuasi.
 * Klik notifikasi di Home tetap mengikuti paket user (menu terkunci → preview + upgrade).
 *
 * Input : public/data.json, public/valuation/index.json
 * Output: public/home-notif.json
 *   { generated_at, days, consensus: [{ firm, date, tickers[] }], val: [{ code, fin_latest, fin_at }] }
 *
 * File lama dipertahankan bila input tidak terbaca. Dijalankan oleh
 * .github/workflows/refresh-headlines.yml (tiap ~15 menit).
 *
 * Usage: node scripts/build-home-notif.js
 */

const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');
const OUT_PATH = path.join(PUB, 'home-notif.json');
const DAYS = 14;   // sama dengan NOTIF_DAYS di home.html
const MAX_EACH = 100;   // home.html hanya menampilkan 50 notifikasi terbaru (semua sumber)

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
}

function wibMs(iso) { return Date.parse(iso + 'T00:00:00+07:00'); }

function main() {
  const data = readJson(path.join(PUB, 'data.json'));
  const vidx = readJson(path.join(PUB, 'valuation', 'index.json'));
  if (!data || !data.consensus_slim) {
    console.log('⏭  data.json / consensus_slim tidak terbaca — home-notif.json tidak diubah.');
    return;
  }
  const cut = Date.now() - DAYS * 86400000;

  const groups = {};
  Object.keys(data.consensus_slim).forEach((code) => {
    (data.consensus_slim[code] || []).forEach((r) => {
      if (!r || !r.firm || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) return;
      if (wibMs(r.date) < cut) return;
      const k = r.firm + '|' + r.date;
      const g = groups[k] || (groups[k] = { firm: r.firm, date: r.date, tickers: [] });
      if (g.tickers.indexOf(code) < 0) g.tickers.push(code);
    });
  });
  const consensus = Object.keys(groups).map((k) => groups[k])
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.firm.localeCompare(b.firm)))
    .slice(0, MAX_EACH);

  const list = (vidx && (vidx.stocks || vidx.list)) || [];
  const val = list
    .filter((s) => s && s.code && s.fin_latest && s.fin_at && Date.parse(s.fin_at) >= cut)
    .map((s) => ({ code: s.code, fin_latest: s.fin_latest, fin_at: s.fin_at }))
    .sort((a, b) => (a.fin_at < b.fin_at ? 1 : a.fin_at > b.fin_at ? -1 : a.code.localeCompare(b.code)))
    .slice(0, MAX_EACH);

  // generated_at tidak dimasukkan: file hanya berubah bila isinya berubah (hemat commit).
  const out = { days: DAYS, consensus, val };
  const next = JSON.stringify(out);
  let prev = null;
  try { prev = fs.readFileSync(OUT_PATH, 'utf8'); } catch (e) { /* belum ada */ }
  if (prev === next) { console.log('⏭  home-notif.json tidak berubah.'); return; }
  fs.writeFileSync(OUT_PATH, next);
  console.log('✓ home-notif.json: ' + consensus.length + ' grup konsensus, ' + val.length + ' laporan keuangan (' + next.length + ' byte).');
}

main();
