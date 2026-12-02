---
inclusion: manual
---

# Handoff 2 Des 2026: Home dibuka untuk semua user (HP & tablet)

Menggantikan bagian "sementara hanya admin" di `handoff-2026-12-01-home-hp.md`.

## Layar sempit vs lebar (revisi: berdasarkan lebar layar, bukan jenis input)
- **Layar sempit** = lebar ≤ 1024px (HP & tablet). **Layar lebar** = > 1024px (PC/laptop).
- Home hanya untuk layar sempit. `/home` di layar lebar dialihkan ke `/dashboard` (skrip di `<head>` home.html).
- Pasar Live hanya untuk layar lebar. Di layar sempit, Home menggantikan Pasar Live di bilah atas, bilah bawah, dan menu avatar
  (CSS media query, ikut berubah saat layar diputar).
- Semua lewat `public/acct-nav.js` (kelas `es-pc-only` / `es-mobile-only` + CSS media query). `index.html` tidak diubah,
  jadi halaman Pasar Live-nya sendiri tetap ada (hanya menunya yang disembunyikan di HP/tablet).

## Akses
- `src/index.js`: `/home` hanya butuh login (cek admin dihapus).
- Menu Home mengikuti paket user, sama dengan `isLockedPage()` di index.html (`computeAccess()` / `isLocked()` di home.html):
  - admin / paket Full: semua terbuka
  - paket Tracker: Tracker + Smart Money (Broker, Insider, Kepemilikan) terbuka
  - belum berlangganan: hanya Smart Money (bila `smartmoney_all` aktif)
  - Screener & StockPro: butuh admin / paket Full
- Menu terkunci tetap tampil dengan 🔒; kliknya membuka preview terkunci di terminal (CTA upgrade).

## Notifikasi (lonceng) dan Berita
- Notifikasi tampil untuk semua user; hanya saat diklik mengikuti paket (menu terkunci → halaman terkunci, bertanda 🔒).
- Sumber notifikasi konsensus dan laporan keuangan: `public/home-notif.json` (file kecil tanpa angka berbayar),
  dibangun `scripts/build-home-notif.js` oleh `.github/workflows/refresh-headlines.yml` (tiap ~15 mnt).
  Sebelumnya dibaca dari `data.json` / `valuation/index.json` yang butuh langganan.
- Berita gratis untuk semua: home.html memuat `headlines.json` dari jsDelivr dulu (sama seperti Pasar Live di terminal),
  `/headlines.json` hanya cadangan.
- Heatmap, Seasonality, Top Rekom, dan grafik IHSG membutuhkan `data.json` / `top-rec-stats.json`; user tanpa paket
  melihat kotak "untuk pelanggan" + tautan ke /billing.

## Home sebagai awal default (HP & tablet)
- `public/login.html`: tujuan setelah login (`next`) default `/home` (sebelumnya `/`). PC diteruskan ke `/dashboard` oleh home.html.
- `public/manifest.json`: `start_url` = `/home?utm_source=pwa` (`id` tetap `/dashboard` supaya identitas PWA yang sudah terpasang tidak berubah).
- `public/acct-nav.js`: buka terminal (`/` atau `/dashboard`, tanpa `#go=`) pertama kali dalam satu sesi tab di HP/tablet → `location.replace('/home')`.
  Tanda sesi `sessionStorage['es_home_boot']` (juga dipasang home.html) mencegah refresh atau kembali dari Home mental ke Home lagi.
- Pengalihan ini berjalan setelah index.html selesai dimuat (skrip `defer`). Versi lebih cepat butuh 1 skrip di `<head>` index.html (area terkunci).

## Penyesuaian tampilan
- Ikon Screener 🎯 (sebelumnya 🔎 yang mirip 🔍 Consensus), di Home dan bilah samping terminal (`smartmoney.js`).
- Tabel Top Rekom di Home: kolom sama lebar, isi rata tengah, muat di layar HP tanpa geser.
- Bilah bawah terminal (layar sempit): item Consensus disembunyikan (CSS di `acct-nav.js`); Consensus dibuka lewat menu avatar.

## Grafik IHSG (1B jadi garis lurus)
- Penyebab: candle harian (`/ihsg-ohlc.json`) tidak termuat → grafik memakai data bulanan, rentang 1B hanya 2 titik.
- Sekarang: bila `/ihsg-ohlc.json` gagal, home.html mencoba salinan jsDelivr dari repo. Bila tetap hanya data bulanan,
  rentang pendek menampilkan pesan, bukan garis lurus.
