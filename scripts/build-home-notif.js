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
 *   { days, consensus: [{ firm, date, tickers[], at? }], val: [{ code, fin_latest, fin_at }] }
 *   `at` = waktu (ISO) grup konsensus itu PERTAMA KALI terdeteksi di data.json, atau saat ada
 *   saham baru masuk ke grup tsb, sama seperti laporan keuangan (fin_at). Waktu ini yang
 *   dipakai notifikasi. Grup yang sudah ada saat fitur ini dipasang tidak diberi `at`
 *   (Home memakai tanggalnya) supaya tidak muncul serentak sebagai "baru".
 *
 * File lama dipertahankan bila input tidak terbaca. Dijalankan oleh:
 *   .github/workflows/refresh-data.yml       mode consensus & full (konsensus + laporan keuangan)
 *   .github/workflows/refresh-valuation.yml  --val-only (laporan keuangan saja; konsensus lama dipertahankan)
 * Run berita, live, dan history TIDAK membangun file ini → tidak memunculkan notifikasi.
 *
 * Usage: node scripts/build-home-notif.js [--val-only]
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
// fin_at (waktu scrape laporan keuangan) ditulis tanpa zona waktu, isinya jam WIB.
function finAtMs(v) { v = String(v || ''); return /(Z|[+-]\d\d:?\d\d)$/i.test(v) ? Date.parse(v) : Date.parse(v.replace(' ', 'T') + '+07:00'); }

function main() {
  const valOnly = process.argv.includes('--val-only');
  const data = valOnly ? null : readJson(path.join(PUB, 'data.json'));
  const vidx = readJson(path.join(PUB, 'valuation', 'index.json'));
  if (!valOnly && (!data || !data.consensus_slim)) {
    console.log('⏭  data.json / consensus_slim tidak terbaca — home-notif.json tidak diubah.');
    return;
  }
  const cut = Date.now() - DAYS * 86400000;
  const nowIso = new Date().toISOString();

  // File sebelumnya: ingat kapan tiap grup (sekuritas|tanggal) pertama kali terlihat.
  const prevOut = readJson(OUT_PATH);
  const havePrev = !!(prevOut && Array.isArray(prevOut.consensus));
  const prevGroups = {};
  if (havePrev) {
    prevOut.consensus.forEach((g) => { if (g && g.firm && g.date) prevGroups[g.firm + '|' + g.date] = g; });
  }

  const groups = {};
  if (valOnly) {
    // Konsensus dipertahankan apa adanya (hanya yang sudah lewat jendela DAYS dibuang).
    (havePrev ? prevOut.consensus : []).forEach((g) => {
      if (g && g.firm && g.date && wibMs(g.date) >= cut) groups[g.firm + '|' + g.date] = g;
    });
  } else Object.keys(data.consensus_slim).forEach((code) => {
    (data.consensus_slim[code] || []).forEach((r) => {
      if (!r || !r.firm || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) return;
      if (wibMs(r.date) < cut) return;
      const k = r.firm + '|' + r.date;
      const g = groups[k] || (groups[k] = { firm: r.firm, date: r.date, tickers: [] });
      if (g.tickers.indexOf(code) < 0) g.tickers.push(code);
    });
  });
  if (!valOnly) Object.keys(groups).forEach((k) => {
    const g = groups[k], pg = prevGroups[k];
    if (pg) {
      // Sudah dikenal: pertahankan `at`; bila ada saham baru di grup ini, waktunya = sekarang.
      const grew = g.tickers.some((t) => (pg.tickers || []).indexOf(t) < 0);
      if (grew) g.at = nowIso; else if (pg.at) g.at = pg.at;
    } else if (havePrev) {
      g.at = nowIso;   // grup benar-benar baru: waktu pertama muncul
    }
    // Tanpa file sebelumnya (run pertama): tidak ada `at`, agar semua grup tidak jadi "baru" sekaligus.
  });
  const consensus = Object.keys(groups).map((k) => groups[k])
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.firm.localeCompare(b.firm)))
    .slice(0, MAX_EACH);

  const list = (vidx && (vidx.stocks || vidx.list)) || [];
  const val = list
    .filter((s) => s && s.code && s.fin_latest && s.fin_at && finAtMs(s.fin_at) >= cut)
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
