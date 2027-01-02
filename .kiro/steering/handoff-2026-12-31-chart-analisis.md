---
inclusion: manual
---

# Handoff 31 Des 2026: Menu Chart, tampilan gaya Theraminal + tombol Analisis

Permintaan user: chart di menu Chart (`public/chart.js`) meniru tata letak referensi Theraminal, tema tetap Economstock, boleh di-improve.
Hanya `public/chart.js` yang diubah (bukan area terkunci). `index.html` tidak disentuh (versi `?v=` pada `<script src="/chart.js?v=…">` tidak di-bump).

## Yang ditambahkan
- **Kartu harga** (`#chxQuote`, di atas toolbar): logo `/logos/KODE.png` (cadangan inisial), kode, sektor, nama, harga live (`DATA.live`) + perubahan,
  OHLC & volume bar harian terakhir, bilah RSI 14 (zona 30/70), chip Tren / MACD / Resistance / Support. Bisa diringkas (`S.qOpen`).
- **Tombol Analisis** (`S.ana`, bawaan aktif) → `Cell.drawAna()`:
  - pivot H/L (puncak/lembah vs 5 bar kiri-kanan, H dan L bergantian) sebagai marker + garis zigzag;
  - garis Support / Resistance = terendah / tertinggi 60 bar terakhir;
  - panah proyeksi putus-putus: naik ke **target analis** (`DATA.consensus_summary[KODE].target`, tidak dipakai untuk paket Tracker)
    atau ke resistance bila tidak ada target; turun ke support. Ruang ke depan dibuat dengan bar kosong (`futureTimes`), `applyRange` ikut (`anaEnd`);
  - panel RSI: garis OVERBOUGHT 70 / OVERSOLD 30; panel MACD: marker 4 cross terakhir ("Cross naik/turun").
- Panel info kanan: bagian "Analisis teknikal · 1D" (RSI, MACD, cross terakhir, tren EMA 20/50, S/R) + catatan bukan rekomendasi.
- Tombol zoom +/− (barSpacing), disembunyikan di HP (≤ 640px, pakai cubit).
- Grid titik-titik. Bawaan baru (user baru / "Kembalikan bawaan"): EMA 20, EMA 50, RSI, MACD; rentang 6B. Setelan user lama tidak diubah.

## Perhitungan (`anaCalc`)
RSI 14 dan MACD 12-26-9 memakai rumus INDS yang sama dengan indikator menu Chart. Tren: harga di atas EMA20 & EMA50 = condong naik,
di bawah keduanya = condong turun, selain itu sideways.

## Uji
Headless Chromium, library lightweight-charts diganti stub (CDN tidak terjangkau dari sandbox) untuk memeriksa urutan data, marker, dan price line;
tampilan grafik asli belum dicek di browser sungguhan.

## Revisi 2: indikator lanjutan + lapisan Analisis
- Indikator baru (rumus publik, implementasi sendiri; bukan kode LuxAlgo): Nadaraya-Watson Envelope (`nwe`, regresi kernel Gauss tanpa repaint),
  Hull MA (`hma`), Pivot Points bulanan (`pivot`), Squeeze Momentum (`sqz`), WaveTrend (`wt`). Grup "Lanjutan" di dialog Indikator.
- Tombol ⚙ di samping Analisis (`S.anaL`) memilih lapisan: H/L & zigzag, S/R 60 bar, BOS/CHoCH (`smcCalc`, swing 5 bar),
  Fair Value Gap belum tertutup (`fvgCalc`, maks 2 bull + 2 bear, celah ≥ 0,4%), panah proyeksi, target konsensus, stockpick, zona RSI/cross MACD.
- Target konsensus (`consOf`): garis rata-rata/tertinggi/terendah dari `DATA.consensus_summary`, penanda 🎯 4 laporan terbaru (`consensus_slim`).
  Tidak tampil untuk paket Tracker / tanpa paket.
- Stockpick: `/tracker.json` (dimuat sekali, server menolak paket tanpa akses) → rekomendasi open/pending terbaru untuk kode itu:
  segmen Entry/TP1/TP2/SL dari tanggal rilis ke depan + penanda nama sekuritas. Panel info menyebut jumlah stockpick lain.
- Panah proyeksi: hijau ke target konsensus (atau resistance), merah ke support. Penjelasannya ada di dialog ⚙.
- "Economstock AI" belum dibuat (butuh penyedia model AI & biaya; menunggu keputusan user).

## Revisi 3: Konsensus & Stockpick jadi kotak centang + tabel di bawah chart
- Toolbar: kotak centang `#chxCons` (S.cons) dan `#chxPick` (S.pick), terpisah dari tombol Analisis (lapisan lain ikut S.ana + ⚙).
- Tabel `#chxRefs` di bawah `.chx-wrap` (`updateRefs()`): Konsensus (target rata-rata, rentang, bar Buy/Neutral/Sell, tabel target terbaru tiap sekuritas + potensi),
  Stockpick (semua open/pending untuk kode itu: rilis, Entry, TP1, TP2, SL, status floating). Klik baris stockpick → garisnya digambar (`S.pickSel[KODE]`).
- Penanda 🎯 di chart hanya harga target; 📈 kecil untuk 8 stockpick terbaru lain.
- Legenda tidak menimpa candle: `fitLegend()` atur `scaleMargins.top` panel harga sesuai tinggi legenda; panel indikator diberi margin atas 1 baris.
- Pencarian indikator diperbaiki (`[hidden]` kalah oleh `display:flex`), judul grup ikut tersembunyi, kata kunci tambahan (singkatan, "luxalgo").

## Revisi 4: satu penanda saja + panah proyeksi murni teknikal
- Konsensus: hanya 1 target digambar (garis + 🎯 di tanggal rilis), yaitu baris terpilih di tabel (`S.consSel[KODE]`, kunci `consKey` = sekuritas|tanggal;
  bawaan laporan terbaru). Garis rata-rata/tertinggi/terendah dihapus dari chart (angkanya tetap di kartu tabel).
- Stockpick: penanda 📈 stockpick lain dihapus; hanya yang terpilih di tabel.
- Panah proyeksi (Analisis) tidak lagi memakai konsensus: naik ke resistance terdekat (puncak H / tertinggi 60 bar) dan turun ke support terdekat
  (lembah L / terendah 60 bar) yang berjarak ≥ max(1×ATR14, 1%); bila tidak ada → ±2×ATR14 (label "2×ATR").

## Revisi 5: indikator Smart Money + pop-up pencarian di HP
- Indikator baru: grup "Smart Money" (SMC BOS/CHoCH + label HH/HL/LH/LL, Order Block, FVG, Support & Resistance pivot, ZigZag,
  Fibonacci otomatis, UT Bot), plus DEMA, TEMA, ALMA, Chandelier Exit, VWAP bulanan, Aroon, Awesome Oscillator, CMF. Total 42 indikator.
- Indikator overlay boleh mengembalikan `_seg` (segmen garis {a,b,v,v2,col,w,style,title}) dan `_mk` (label {i,up,text,col,shape});
  `rebuildInds` menggambarnya, label digabung dengan marker Analisis (`this.indMk`).
- Pencarian memakai `kw` (kata kunci, mis. "smc", "struktur", "order block").
- Pop-up Indikator di HP: tinggi tetap (`.chx-modal-ind`) dan latarnya mengikuti `visualViewport` (`sheetFit`), jadi tidak naik-turun dan tidak tertutup keyboard.

## Revisi 6: layar penuh
- Tombol ✕ (`#chxExit`) di kanan atas, hanya tampil saat `.chx-wrap.full`; Esc tetap berfungsi.
- `placeRefs()`: saat layar penuh, `#chxRefs` dipindah ke dalam `.chx-wrap` (panel bawah, maks 34% tinggi, bisa digulir); keluar → kembali ke bawah kotak.
- Layar penuh sekarang bisa digulir (`.chx-wrap.full{overflow-y:auto}`): `fitFull()` memberi chart tinggi = sisa layar, minimal 60% layar; tabel penuh di bawahnya (tanpa batas tinggi). Tombol ✕ `position:fixed`.

## Revisi 7: sumbu harga, zoom satu jari, zona stockpick
- Skala % dihapus (tombol & setelan lama `scale:'pct'` → `auto`); sumbu kanan selalu harga.
- `.chx-pz` (strip 72px di atas sumbu harga, `touch-action:none`): geser ke atas = perbesar harga, ke bawah = perkecil; ketuk 2× / dobel klik = reset.
  Memakai `autoscaleInfoProvider` seri harga (`Cell.pz`); tombol "Reset tampilan" & ganti saham juga reset.
- Stockpick digambar sebagai zona HTML (`.chx-zones`, gaya sama dengan `.tr-recmodal-zone` di menu Tracker): hijau entry→TP1, hijau muda TP1→TP2,
  merah entry→SL, garis biru Entry, label harga + %. Posisi dari `priceToCoordinate`/`timeToCoordinate`, diperbarui saat geser/zoom/resize (`zoneSoon`).
- Geser bebas (`bindPan`): tahan & geser di area chart → atas/bawah menggeser rentang harga (memakai `Cell.pz`), kiri/kanan tetap oleh library
  (`handleScroll` aktif, vertTouchDrag dipakai chart). Aktif setelah gerak vertikal ≥ 6px; 2 jari = cubit; alat gambar aktif → tidak dipakai.
  Ketuk 2× area chart = harga kembali otomatis.
- Revisi 8: zoom harga sumbu kanan 2× lebih peka (exp(dy·0.012)), dihitung dari rentang yang benar-benar terlihat (`visRange`, tanpa margin),
  digambar per frame (`setPz` + rAF). Ketuk 2× hanya reset bila ketukan tanpa geser (sebelumnya geser cepat berturut-turut ikut mereset).
  Tombol "+" (kursor) di bilah kiri diganti tombol Perbesar / Perkecil (`data-zoom`) yang juga tampil di HP.

## Revisi 9: grup "Strategi" (rumus publik dari daftar quantleak.zip yang dikirim user)
- 7 rumus di screenshot user (Ichimoku, Williams %R, OBV, MFI, Fibonacci, Floor pivots, Heikin-Ashi) sudah ada sebagai indikator/jenis chart.
  Ditambahkan aturan tradingnya sebagai indikator grup "Strategi": `sx_ichi` (close di atas awan & Tenkan > Kijun), `sx_ha` (HA close > HA open,
  konfirmasi 2 bar), `sx_wr` (%R naik dari < −80, keluar > −20), `sx_mfi` (MFI naik dari < 20, keluar > 80), `sx_obv` (OBV di atas MA20 + penanda divergensi).
- `stratOut(B, pos)` → marker Beli / Jual ±% + `_stat` (legenda) + `_st` (tabel "Hasil uji strategi" di `#chxRefs`). Long only, harga penutupan, tanpa biaya.
- Pivot: parameter sesi harian / mingguan / bulanan ("Floor Pivot Points").
- Situs quantleak.zip tidak bisa diakses dari sandbox (403 / jaringan diblokir). Strategi lain menunggu screenshot/rumus dari user.
