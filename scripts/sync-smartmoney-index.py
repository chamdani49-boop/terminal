#!/usr/bin/env python3
"""
sync-smartmoney-index.py — bangun indeks lintas saham Smart Money langsung dari R2.

Dulu `build-smartmoney-screener.js --upload` harus dijalankan manual dari laptop. Skrip ini
melakukan hal yang sama di GitHub Actions (.github/workflows/build-smartmoney-index.yml):

  1. Unduh broker/, insider/, holder/ dari bucket R2 `smartmoney` ke folder sementara.
  2. Jalankan scripts/build-smartmoney-screener.js --dir <folder>.
  3. Unggah hasilnya ke R2:
       screener/summary.json   → menu Screener
       brokers/{BROKER}.json   → popup broker (lintas saham)
       people.json             → popup nama di halaman Insider (lintas saham)

Secret (sama dengan refresh-valuation.yml):
  R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET (opsional, default smartmoney)
Token R2 butuh izin Object Read & Write untuk bucket smartmoney.
"""

import os, sys, json, shutil, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIXES = ('broker/', 'insider/', 'holder/')


def main():
    ep, key, sec = (os.environ.get(k, '').strip() for k in ('R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'))
    bucket = os.environ.get('R2_BUCKET', '').strip() or 'smartmoney'
    if not (ep and key and sec):
        print('::error::Secret R2 belum diatur (R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).')
        return 1
    import boto3
    from botocore.config import Config
    s3 = boto3.client('s3', endpoint_url=ep, region_name='auto', aws_access_key_id=key, aws_secret_access_key=sec,
                      config=Config(max_pool_connections=32, retries={'max_attempts': 5, 'mode': 'standard'}))

    work = tempfile.mkdtemp(prefix='smartmoney-')
    try:
        # 1. Daftar & unduh file per saham
        keys = []
        for pre in PREFIXES:
            for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix=pre):
                for o in page.get('Contents') or []:
                    k = o['Key']; name = k[len(pre):]
                    if '/' in name or not name.lower().endswith('.json'):
                        continue
                    keys.append(k)
        if not any(k.startswith('broker/') for k in keys):
            print('::error::Tidak ada file broker/ di R2 bucket ' + bucket)
            return 1

        def dl(k):
            dst = os.path.join(work, k)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            s3.download_file(bucket, k, dst)
        with ThreadPoolExecutor(max_workers=24) as ex:
            list(ex.map(dl, keys))
        cnt = {p: sum(1 for k in keys if k.startswith(p)) for p in PREFIXES}
        print('[sync-smartmoney] diunduh: ' + ', '.join('%s %d' % (p.rstrip('/'), n) for p, n in cnt.items()))

        # 1b. insider-recent.json versi sebelumnya (best effort): dipakai untuk mempertahankan waktu
        #     "pertama muncul" (`at`) tiap grup transaksi. Tidak ikut diunggah.
        try:
            s3.download_file(bucket, 'insider-recent.json', os.path.join(work, 'insider-recent.prev.json'))
        except Exception as e:
            print('[sync-smartmoney] insider-recent.json lama tidak ada / gagal diunduh (%s): waktu "pertama muncul" mulai dari run ini.' % type(e).__name__)

        # 1c. insider-feed.json versi sebelumnya: untuk mempertahankan `at` tiap transaksi (menu Insider Activity).
        try:
            s3.download_file(bucket, 'insider-feed.json', os.path.join(work, 'insider-feed.prev.json'))
        except Exception as e:
            print('[sync-smartmoney] insider-feed.json lama tidak ada / gagal diunduh (%s): waktu "pertama muncul" mulai dari run ini.' % type(e).__name__)

        # 2. Bangun ringkasan + indeks
        subprocess.run(['node', os.path.join(ROOT, 'scripts', 'build-smartmoney-screener.js'), '--dir', work], check=True)

        # 3. Unggah hasil
        out = [('screener/summary.json', os.path.join(work, 'screener', 'summary.json'))]
        bdir = os.path.join(work, 'brokers')
        if os.path.isdir(bdir):
            out += [('brokers/' + f, os.path.join(bdir, f)) for f in sorted(os.listdir(bdir)) if f.endswith('.json')]
        out.append(('people.json', os.path.join(work, 'people.json')))
        out.append(('insider-recent.json', os.path.join(work, 'insider-recent.json')))   # lonceng notifikasi Home
        out.append(('insider-feed.json', os.path.join(work, 'insider-feed.json')))   # menu Insider Activity (admin)
        ndir = os.path.join(work, 'network')   # Investor Network di popup nama (per bulan)
        if os.path.isdir(ndir):
            out += [('network/' + f, os.path.join(ndir, f)) for f in sorted(os.listdir(ndir)) if f.endswith('.json')]

        # Jalur 1: token R2 (S3). Jalur 2 (bila token R2 hanya-baca): wrangler + CLOUDFLARE_API_TOKEN.
        def up(item):
            k, f = item
            s3.upload_file(f, bucket, k, ExtraArgs={'ContentType': 'application/json'})
        def up_wrangler(item):
            k, f = item
            subprocess.run(['npx', '--yes', 'wrangler@4', 'r2', 'object', 'put', bucket + '/' + k, '--file', f,
                            '--content-type', 'application/json', '--remote'], check=True,
                           stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        try:
            up(out[0])
            with ThreadPoolExecutor(max_workers=16) as ex:
                list(ex.map(up, out[1:]))
            via = 'token R2'
        except Exception as e:
            if 'AccessDenied' not in str(e) and 'Access Denied' not in str(e):
                raise
            if not os.environ.get('CLOUDFLARE_API_TOKEN'):
                print('::error::Token R2 hanya bisa membaca dan CLOUDFLARE_API_TOKEN tidak ada. Beri token R2 izin Object Read & Write.')
                return 1
            print('[sync-smartmoney] token R2 hanya-baca, unggah lewat wrangler (CLOUDFLARE_API_TOKEN)…')
            try:
                up_wrangler(out[0])
            except subprocess.CalledProcessError as we:
                print('::error::Unggah lewat wrangler juga gagal: ' + (we.stderr or b'').decode('utf-8', 'replace')[-800:])
                print('::error::Perlu token dengan izin tulis R2 (lihat komentar di workflow).')
                return 1
            with ThreadPoolExecutor(max_workers=6) as ex:
                list(ex.map(up_wrangler, out[1:]))
            via = 'wrangler'

        with open(os.path.join(work, 'people.json'), encoding='utf-8') as fh:
            n_people = len(json.load(fh).get('p') or {})
        print('[sync-smartmoney] diunggah %d file ke R2 lewat %s (%d nama di people.json)' % (len(out), via, n_people))
        return 0
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
