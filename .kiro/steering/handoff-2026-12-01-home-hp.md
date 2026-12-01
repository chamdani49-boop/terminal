---
inclusion: manual
---

# Handoff 1 Des 2026: Home (tampilan HP), sementara hanya admin

Permintaan user: visual Home seperti desain "Home — Economstock Style" (versi HP), menu mengikuti
menu terminal sendiri, langsung di `main`, sementara hanya admin yang bisa melihat.

## File
- `public/home.html` (baru, mandiri). Tema gelap ungu, fonts Space Grotesk + JetBrains Mono (Google Fonts).
  Bagian: header, pencarian (menu, sub-menu, kode saham), Akses cepat 4x2, kartu IHSG, Berita hot, nav bawah.
- `src/index.js`: route `/home` dan `/home.html` → tanpa sesi `/login`, bukan admin `/dashboard`,
  admin dilayani `home.html`. Cek memakai `ADMIN_EMAILS` (sama seperti guard lain).
- `wrangler.toml`: `/home` dan `/home.html` ditambahkan ke `run_worker_first` (supaya file statis tidak bisa dibuka langsung).
- `public/acct-nav.js`: (1) tautan dalam `/dashboard#go=<halaman>[/<label sub-menu>][&stock=<KODE>]`
  yang meng-klik menu yang sudah ada; (2) entri "Home (beta)" di menu avatar, hanya bila `window.__ES_IS_ADMIN`.
- `public/_headers` TIDAK diubah (area terkunci). Index.html tidak disentuh.

## Data (semua asli, tanpa dummy)
- IHSG: `data.json` `live.IHSG` + `stats.IHSG` (`change_pct_live` = fraksi, ×100 untuk tampil).
- Perubahan per rentang (label di bawah grafik): 1H live, 1B `mom`, 3B dari `price_history` bulanan, 1T `yoy`, 5T dari `price_history`.
- Grafik: lihat Revisi 2 (Yahoo, SVG sendiri). TradingView sudah dihapus dari Home.
- Lencana Akses cepat: watchlist, Consensus, "naik >5%" (dari `live`), Valuasi upside (>20% dari `valuation/index.json`).
- Berita: 4 terbaru dari `headlines.json`.

## Berbeda dari desain
- Chip LQ45/IDX30 diganti 1 bln / YTD / 1 thn (data LQ45/IDX30 tidak ada).
- Rentang grafik: 1H, 1B, 3B, 1T, 5T (widget tidak punya rentang 1 minggu).
- Nav bawah: Home, Pasar, Dashboard, Valuasi, Tracker (desain: Home, Advanced, Tools, More, Profile).
- Hanya versi HP; layar lebar tampil sebagai kolom maks 480px di tengah (versi PC belum dibuat).

## Membuka ke semua user nanti
Hapus cek admin di blok `/home` pada `src/index.js` dan syarat `__ES_IS_ADMIN` di `addHomeLink()`.

## Revisi 1: visual disamakan dengan tema terminal
- Token `:root` / `[data-theme="dark"]` disalin dari index.html; tema ikut `localStorage['econ-theme']`
  (tombol ☀/☾ sama dengan terminal). Widget TradingView ikut tema (light/dark).
- Font Plus Jakarta Sans, logo DM Serif Display gradasi, angka IBM Plex Mono.
- Ikon emoji sama dengan menu terminal: 📡 Pasar, 📊 Dashboard, 🧮 Valuasi, 🔍 Consensus, 📈 Tracker,
  💰 Smart Money, 🎯 Screening, 💼 Simulasi. Kartu `.card`/`.card-title`, pencarian, dan `.bottom-nav` meniru gaya terminal.
- Kalau token tema di index.html berubah, salin ulang ke home.html (tidak ada CSS bersama).

## Revisi 2: grafik IHSG dari Yahoo (TradingView dihapus)
- `scripts/build-ihsg-ohlc.js` (baru): Yahoo `^JKSE`, `range=5y interval=1d` → `public/ihsg-ohlc.json`
  `{generated_at, source:'yahoo', symbol, candles:[[unixDaySec,o,h,l,c],...]}`. Gagal → file lama dipertahankan, exit 0.
  Tanggal dinormalisasi dengan `meta.gmtoffset` (WIB) supaya hari bursa tidak mundur sehari.
- `.github/workflows/refresh-ohlc.yml`: step "Build ihsg-ohlc.json" (continue-on-error) setelah build-ohlc.js;
  commit step ikut menambahkan file ini. File terpisah dari `ohlc.json`, jadi konsumen ohlc.json tidak berubah.
- Gating: `/ihsg-ohlc.json` masuk `PROTECTED_PREFIXES` (src/index.js) dan `run_worker_first` (wrangler.toml).
- `home.html`: grafik area SVG sendiri (warna token tema), rentang 1B/3B/6B/1T/5T, tooltip sentuh/kursor,
  titik terakhir = harga live hari ini dari `data.json` bila lebih baru dari candle terakhir.
  Bila `ihsg-ohlc.json` belum ada/404 → cadangan `price_history` bulanan, label sumber berubah.
