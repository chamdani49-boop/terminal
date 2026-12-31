---
inclusion: manual
---

# Handoff 31 Des 2026: Cerita Terminal (scrollytelling) di Home

Permintaan user: tombol scrollytelling di kotak menu Home (Akses Cepat) yang menjelaskan Dashboard, Valuasi, dan Tracker.
Data real-time mengikuti paket (bukan rekaman), langsung di `main`.

## Status: tombol DISEMBUNYIKAN (atas permintaan user)
- `#storyBtn` di home.html diberi atribut `hidden`. Tampilkan lagi: hapus `hidden` pada tombol itu.
- Cerita masih bisa dibuka lewat `/home#cerita` untuk pratinjau.

## File
- `public/scrolly.js` (baru, mandiri): overlay layar penuh `window.EsScrolly.open()/close()`, juga terbuka lewat `/home#cerita`.
  Struktur: pembuka (paket user + status tiap bab) → 3 bab (sampul + panggung grafik yang menempel + kartu langkah) → penutup.
  Grafik berganti mengikuti kartu aktif (posisi kartu vs garis 78% tinggi layar di HP, 62% di layar ≥ 760px yang memakai 2 kolom).
  CSS disuntik sekali (`#sty-css`), memakai token tema home.html, ikut tema terang/gelap dan `prefers-reduced-motion`.
- `public/home.html`:
  - Tombol `#storyBtn` (`data-story-open`) di bawah grid Akses Cepat, CSS `.story-btn`.
  - `window.EsHome = { isLocked, access(), ready, dataReq }`: `ready` = promise `/api/me` selesai, `dataReq` = promise `/data.json`
    yang sama dengan Home (tidak diunduh dua kali).
  - `<script src="/scrolly.js" defer>`.
- Tidak menyentuh `index.html`, `src/index.js`, `wrangler.toml`, `_headers`, pipeline data (area terkunci).

## Data per bab (sumber sama dengan terminal)
| Bab | File | Terbuka untuk (isLocked Home) |
|---|---|---|
| Dashboard | `/data.json` (stats, live, consensus_summary/slim, watchlist, price_history) | admin / Full |
| Valuasi | `/valuation/index.json` + `/valuation/<KODE>.json` (five_year, wacc) | admin / Full |
| Tracker | `/tracker.json` (diunduh saat cerita dibuka) | admin / Tracker / Full |

- Bab terkunci, atau server menolak (401/402/403): angka CONTOH buatan (`SAMPLE_*` di scrolly.js), pita "CONTOH",
  label "Contoh · bukan data asli" di tiap kartu, CTA ke `/billing`. Tidak ada angka berbayar di file statis.
- Gagal muat lain: contoh + tautan "Coba lagi".
- Paket Tracker: server mengizinkan `data.json`, tapi bab Dashboard tetap contoh karena menu Dashboard di Home terkunci (konsisten).
- Pilihan "Saham contoh" (default BBCA) di sampul Dashboard: watchlist ∩ konsensus. Bab Valuasi ikut memakai saham yang sama bila bisa divaluasi.
- "Potensi tertinggi" Valuasi: saham watchlist (likuid); bila < 5, emiten dengan potensi ≤ 300%. Jumlah emiten > 300% disebut di teks.
- Dibuka lagi setelah 10 menit → data diambil ulang.

## Catatan definisi (dicek dari scripts/build-tracker.js)
- Skor rekomendasi: baseline 20, +25 analis bersertifikat, +5 horizon, +10 TP2, +10 catatan ≥ 20 huruf, +10 RR ≥ 2, +20/+10 winrate analis.
- Bias pasar: % rekomendasi yang selesai dalam 48 jam terakhir (cadangan 30 hari) yang berakhir untung.
- Kurva bulan ini: `dailyEquity.cumulative` = jumlah % per rekomendasi, bukan nilai portofolio.
