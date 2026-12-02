---
inclusion: manual
---

# Handoff 2 Des 2026: Home dibuka untuk semua user (HP & tablet)

Menggantikan bagian "sementara hanya admin" di `handoff-2026-12-01-home-hp.md`.

## Perangkat
- **PC** = perangkat dengan mouse/trackpad: `(hover:hover) and (pointer:fine)`. **HP & tablet** = selain itu.
- Home hanya untuk HP & tablet. `/home` di PC dialihkan ke `/dashboard` (skrip di `<head>` home.html).
- Pasar Live hanya untuk PC. Di HP & tablet, Home menggantikan Pasar Live di bilah atas (tablet), bilah bawah (HP), dan menu avatar.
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
