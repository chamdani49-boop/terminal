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

Butuh Python 3.8+ dan salah satu cara unggah ke R2:

- **wrangler** yang sudah login (`npx wrangler login`), tanpa setelan lain, atau
- kunci R2 dengan izin tulis (`R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) + `pip install boto3`.

Dari folder repo:

```bash
# 1. Uji coba 2 saham dulu
python scripts/export-chart-history.py --codes BBCA,BUMI

# 2. Semua saham (±20–40 menit). Laptop boleh ditinggal.
python scripts/export-chart-history.py
```

- **Terputus** (laptop tidur, internet mati, atau Yahoo membatasi): jalankan ulang perintah yang sama. Saham yang sudah selesai dilewati.
- **Ambil ulang 1 saham:** `python scripts/export-chart-history.py --codes BBCA --force`
- **Simpan dulu tanpa unggah:** tambah `--no-upload`, lalu unggah nanti dengan `--upload-only`.
- File lokal tersimpan di folder `chart-history/`.

Setelah selesai, jalankan **GitHub → Actions → Refresh Chart → Run workflow** (atau tunggu jadwal sore) supaya histori langsung digabung.

## Cara mesin menggabungkan

1. Baca histori (`chart/hist/`) dan gabungan terakhir (`chart/`).
2. Ambil ±40 hari terakhir dari Yahoo. Tanggal yang sama ditimpa data terbaru, tanggal baru ditambahkan. Histori tidak pernah dihapus.
3. **Stock split baru:** harga lama dibagi rasio split dan volume lama dikali rasio, otomatis, sekali saja.
4. **Cek sambungan:** bila harga penutupan di tanggal yang sama berbeda > 2% (minimal 3 tanggal), saham ditandai di `chart/index.json` (`x`). Ambil ulang historinya dengan `--force`.
5. **Saham baru IPO** tanpa histori: mulai dari data harian mesin.
6. **Yahoo gagal:** data lama dipertahankan, dicoba lagi besok.
