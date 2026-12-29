# Histori Chart & Volume (R2)

Data harian (Open, High, Low, Close, Volume) semua saham IDX + IHSG sejak listing, untuk menu Chart & Volume.

| Bagian | Siapa | Isi | Lokasi R2 (bucket `smartmoney`) |
|---|---|---|---|
| Histori penuh ("Max") | Kamu, **sekali** di laptop | sejak listing s/d hari ini | `chart/hist/{KODE}.json` |
| Data harian | Mesin (GitHub Actions `refresh-chart.yml`, Sen–Jum 17:50 WIB) | ±40 hari terakhir per saham | digabung ke `chart/{KODE}.json` |
| Ringkasan | Mesin | tanggal pertama/terakhir, jumlah bar, tanda cek | `chart/index.json` |

Kolomnya sama dengan tab *Historical Data* Yahoo Finance (Daily, Max): Date, Open, High, Low, Close, Volume.
`Adj Close` tidak dipakai: `Close` Yahoo sudah disesuaikan stock split (tidak disesuaikan dividen), sama dengan data harian mesin, jadi sambungannya tidak loncat. Volume dalam **lembar** (1 lot = 100 lembar).

## Menjalankan di laptop (sekali)

Mesinnya ada di repo **`wraping-target-price`**: `scrape_yahoo_history.py` (atau klik dua kali `ambil_histori_harga.bat`).
Memakai kunci R2 di `.env` repo itu (sama dengan `upload_smartmoney.py`, butuh izin tulis).

```bash
python scrape_yahoo_history.py --codes BBCA,BUMI   # uji coba 2 saham dulu
python scrape_yahoo_history.py                     # semua saham (±45–75 menit), boleh ditinggal
```

- Anti-blokir: 1 permintaan per saham, berurutan, jeda acak 2–5 dtk, istirahat 40–90 dtk tiap 25–40 saham,
  cookie & User-Agent seperti browser. Diblokir: tunggu bertahap 1→8 menit, lalu istirahat 20 menit dan lanjut sendiri.
- Terputus: jalankan ulang perintah yang sama. Saham yang sudah ada di `chart-history/` dilewati.
- Ambil ulang 1 saham: `--codes BBCA --force`. Simpan lokal saja: `--no-upload`, unggah nanti: `--upload-only`.
- `scripts/export-chart-history.py` di repo ini masih bisa dipakai (format sama), tapi yang utama sekarang skrip di atas.

Setelah selesai, jalankan **GitHub → Actions → Refresh Chart → Run workflow** (atau tunggu jadwal sore) supaya histori langsung digabung ke `chart/{KODE}.json` yang dibaca menu Chart.

## Ukuran data

±36 byte per hari bursa. BBCA (sejak 2000, ±6.500 hari) ≈ 230 KB. Semua ±960 kode ≈ 100–150 MB untuk `chart/hist/`
plus ukuran yang sama untuk `chart/` (gabungan) → ±300 MB. Muat jauh di R2 (gratis 10 GB, bucket `smartmoney` dipakai juga oleh Smart Money).
Tidak disimpan di GitHub: repo ini sudah ±1 GB dan file yang berubah tiap hari akan membengkakkan riwayat git.

## Menu Chart

`public/chart.js` (modul sendiri), data dari `/api/chart?code=` (`src/lib/chart.js`, baca R2). Akses diatur di
admin › Pengaturan Fitur › **Akses Menu Chart**: Admin (bawaan) / Tracker ke atas / Semua user.
Sebelum histori Max diunggah, menu memakai data harian R2 digabung `ohlc.json` (±18 bulan).

## Cara mesin menggabungkan

1. Baca histori (`chart/hist/`) dan gabungan terakhir (`chart/`).
2. Ambil ±40 hari terakhir dari Yahoo. Tanggal yang sama ditimpa data terbaru, tanggal baru ditambahkan. Histori tidak pernah dihapus.
3. **Stock split baru:** harga lama dibagi rasio split dan volume lama dikali rasio, otomatis, sekali saja.
4. **Cek sambungan:** bila harga penutupan di tanggal yang sama berbeda > 2% (minimal 3 tanggal), saham ditandai di `chart/index.json` (`x`). Ambil ulang historinya dengan `--force`.
5. **Saham baru IPO** tanpa histori: mulai dari data harian mesin.
6. **Yahoo gagal:** data lama dipertahankan, dicoba lagi besok.
