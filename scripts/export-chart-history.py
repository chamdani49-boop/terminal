#!/usr/bin/env python3
"""
export-chart-history.py — ambil SELURUH histori harian (sejak listing) semua saham IDX + IHSG
dari Yahoo Finance, lalu unggah ke R2: chart/hist/{KODE}.json.

DIJALANKAN SEKALI DI LAPTOP (IP rumah jarang diblokir Yahoo). Data harian berikutnya diurus mesin
(.github/workflows/refresh-chart.yml) dan otomatis digabung dengan histori ini.

Contoh:
  python scripts/export-chart-history.py --codes BBCA,TLKM     # uji coba 2 saham dulu
  python scripts/export-chart-history.py                       # semua saham (±20–40 menit)

  Terputus? Jalankan ulang perintah yang sama: saham yang sudah selesai dilewati.
  Ambil ulang 1 saham:  python scripts/export-chart-history.py --codes BBCA --force

Unggah ke R2 (dipilih otomatis, lihat docs/CHART_HISTORY.md):
  - wrangler yang sudah login (`npx wrangler login`)                → tanpa setelan apa pun
  - atau kunci R2: R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY (+ boto3)
  - atau CLOUDFLARE_API_TOKEN (izin R2 Edit)
  --no-upload: hanya simpan ke folder lokal (chart-history/), unggah belakangan.

Hanya pustaka bawaan Python 3.8+.
"""
import argparse
import json
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chart_lib as cl  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    ap = argparse.ArgumentParser(description='Histori harian semua saham IDX → R2 chart/hist/')
    ap.add_argument('--codes', help='kode dipisah koma (default: semua saham + IHSG)')
    ap.add_argument('--out', default=os.path.join(os.getcwd(), 'chart-history'), help='folder simpan lokal')
    ap.add_argument('--sleep', type=float, default=1.6, help='jeda rata-rata antar saham (detik)')
    ap.add_argument('--batch', type=int, default=40, help='jeda panjang tiap N saham')
    ap.add_argument('--pause', type=float, default=20, help='lama jeda panjang (detik)')
    ap.add_argument('--force', action='store_true', help='ambil ulang walau sudah ada')
    ap.add_argument('--no-upload', action='store_true', help='jangan unggah, simpan lokal saja')
    ap.add_argument('--upload-only', action='store_true', help='hanya unggah file lokal yang belum terunggah')
    ap.add_argument('--store', default='auto', help='auto | s3 | api | wrangler | dir:PATH')
    a = ap.parse_args()

    os.makedirs(a.out, exist_ok=True)
    done_up = os.path.join(a.out, '_uploaded.txt')
    uploaded = set(open(done_up).read().split()) if os.path.exists(done_up) else set()
    store = None if a.no_upload else cl.Store(a.store)

    codes = [c.strip().upper() for c in a.codes.split(',') if c.strip()] if a.codes else cl.load_codes(ROOT) + ['IHSG']
    print('Histori harian %d kode → %s' % (len(codes), a.out))
    print('Unggah: ' + (store.describe() + ' (chart/hist/)' if store else 'TIDAK (--no-upload)'))

    ok = skip = empty = fail = 0
    t0 = time.time()
    fetched = 0
    for i, code in enumerate(codes, 1):
        path = os.path.join(a.out, code + '.json')
        tag = '[%d/%d] %s' % (i, len(codes), code)
        if os.path.exists(path) and not a.force:
            if store and (code not in uploaded or a.force):
                try:
                    store.put('chart/hist/%s.json' % code, open(path, 'rb').read())
                    uploaded.add(code); open(done_up, 'a').write(code + '\n')
                    print('%s sudah ada lokal → diunggah' % tag)
                except Exception as e:  # noqa: BLE001
                    print('%s unggah gagal: %s' % (tag, e)); fail += 1; continue
            skip += 1
            continue
        if a.upload_only:
            continue
        try:
            js = cl.fetch_yahoo(code, period1=0)
        except cl.RateLimited as e:
            print('\n⛔ Yahoo membatasi akses (%s).' % e)
            print('   Tunggu ±30–60 menit lalu jalankan ulang perintah yang sama — akan lanjut dari %s.' % code)
            break
        except Exception as e:  # noqa: BLE001
            print('%s gagal: %s' % (tag, e)); fail += 1; continue
        fetched += 1
        bars, splits, meta = cl.parse_yahoo(js)
        if not bars:
            print('%s tidak ada data di Yahoo' % tag); empty += 1
            open(os.path.join(a.out, '_empty.txt'), 'a').write(code + '\n')
        elif not cl.daily_ok(bars):
            print('%s data dari Yahoo bukan harian, dilewati (coba lagi nanti)' % tag); fail += 1
        else:
            obj = cl.pack(code, bars, splits, {'src': 'yahoo-history',
                                               'listed': cl.iso(int(meta['firstTradeDate'])) if meta.get('firstTradeDate') else None})
            data = cl.dumps(obj)
            open(path, 'wb').write(data)
            msg = '%s %s bar %s → %s (%d KB)' % (tag, format(len(bars), ',').replace(',', '.'), obj['first'], obj['last'], len(data) // 1024)
            if store:
                try:
                    store.put('chart/hist/%s.json' % code, data)
                    uploaded.add(code); open(done_up, 'a').write(code + '\n')
                    msg += ' ✓ R2'
                except Exception as e:  # noqa: BLE001
                    msg += ' ⚠ unggah gagal (%s) — jalankan ulang untuk mengunggah' % e
            print(msg); ok += 1
        time.sleep(a.sleep * random.uniform(0.7, 1.3))
        if fetched % a.batch == 0:
            print('  … jeda %d dtk supaya tidak dianggap spam' % a.pause)
            time.sleep(a.pause)

    m = int((time.time() - t0) // 60)
    print('\nSelesai dalam ±%d menit: %d baru, %d dilewati (sudah ada), %d tanpa data, %d gagal.' % (m, ok, skip, empty, fail))
    if fail:
        print('Jalankan ulang perintah yang sama untuk mencoba ulang yang gagal.')
    print('Mesin akan menggabungkan histori ini dengan data harian pada run refresh-chart berikutnya '
          '(atau jalankan manual: GitHub → Actions → Refresh Chart → Run workflow).')


if __name__ == '__main__':
    main()
