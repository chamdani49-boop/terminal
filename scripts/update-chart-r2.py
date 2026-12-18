#!/usr/bin/env python3
"""
update-chart-r2.py — data harian Chart & Volume (GitHub Actions, refresh-chart.yml).

Per saham:
  1. Baca histori dari laptop (R2 chart/hist/{KODE}.json, dibuat export-chart-history.py) dan file gabungan
     terakhir (R2 chart/{KODE}.json).
  2. Ambil ±40 hari terakhir dari Yahoo (1 permintaan kecil per saham — TIDAK mengambil seluruh histori).
  3. Stock split baru → harga & volume lama disesuaikan otomatis.
  4. Gabung (data terbaru menimpa tanggal yang sama), cek sambungan (selisih > 2% ditandai).
  5. Tulis chart/{KODE}.json bila berubah, lalu ringkasan chart/index.json (dibaca admin & menu Chart).

Env: R2_ENDPOINT/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY (+boto3) atau CLOUDFLARE_API_TOKEN (+CLOUDFLARE_ACCOUNT_ID).
Opsi: --codes BBCA,TLKM  --store dir:PATH (uji coba lokal)  --days 40
"""
import argparse
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chart_lib as cl  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MISMATCH = 0.02
_ylock = threading.Lock()
_ylast = [0.0]


def yahoo_recent(code, days, gap):
    # Permintaan Yahoo berurutan dengan jarak minimal `gap` detik (R2 boleh paralel).
    with _ylock:
        w = _ylast[0] + gap - time.time()
        if w > 0:
            time.sleep(w)
        _ylast[0] = time.time()
    return cl.fetch_yahoo(code, period1=time.time() - days * cl.DAY, retries=3, base_wait=20)


def process(store, code, days, gap):
    hist = store.get_json('chart/hist/%s.json' % code)
    final = store.get_json('chart/%s.json' % code)
    try:
        js = yahoo_recent(code, days, gap)
    except Exception as e:  # noqa: BLE001
        js = None
        err = str(e)
    else:
        err = None
    recent, splits, _ = cl.parse_yahoo(js) if js else ([], [], {})

    hist_at = (hist or {}).get('at')
    if final and final.get('hb') == hist_at:
        bars, applied = final.get('c') or [], {tuple(s) for s in final.get('sp') or []}
    else:
        # Histori baru dari laptop (atau belum ada gabungan): mulai dari histori, lalu bar gabungan lama di atasnya.
        bars = cl.merge((hist or {}).get('c') or [], (final or {}).get('c') or [])
        applied = {tuple(s) for s in (hist or {}).get('sp') or []} | {tuple(s) for s in (final or {}).get('sp') or []}
    new_split = 0
    for s in splits:
        key = tuple(s)
        if key in applied:
            continue
        applied.add(key)
        if bars and bars[0][0] < s[0]:
            bars = cl.apply_split(bars, s[0], s[1], s[2])
            new_split += 1
    diff, nover = cl.overlap_diff(bars, recent)
    flag = None
    if nover >= 3 and diff > MISMATCH:
        flag = 'beda %.1f%% di %d tanggal' % (diff * 100, nover)
    bars = cl.merge(bars, recent)
    out = cl.pack(code, bars, applied, {'hb': hist_at, 'src': 'yahoo', 'chk': flag})
    changed = not final or final.get('c') != out['c'] or final.get('sp') != out['sp'] or final.get('hb') != hist_at or final.get('chk') != flag
    if changed and bars:
        store.put('chart/%s.json' % code, cl.dumps(out))
    return code, {'f': out['first'], 'l': out['last'], 'n': out['n'], 'h': bool(hist), 'x': flag,
                  'e': err if not recent else None, 's': new_split}, changed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--codes')
    ap.add_argument('--store', default='auto')
    ap.add_argument('--days', type=int, default=40)
    ap.add_argument('--gap', type=float, default=0.4, help='jarak minimal antar permintaan Yahoo (detik)')
    ap.add_argument('--workers', type=int, default=6)
    a = ap.parse_args()
    store = cl.Store(a.store)
    codes = [c.strip().upper() for c in a.codes.split(',') if c.strip()] if a.codes else cl.load_codes(ROOT) + ['IHSG']
    print('[refresh-chart] %d kode, penyimpanan: %s' % (len(codes), store.describe()))
    idx, changed, t0 = {}, 0, time.time()
    with ThreadPoolExecutor(max_workers=a.workers) as ex:
        for code, info, ch in ex.map(lambda c: process(store, c, a.days, a.gap), codes):
            idx[code] = info
            changed += 1 if ch else 0
    old = store.get_json('chart/index.json') or {}
    for c, v in (old.get('codes') or {}).items():   # kode yang tidak diproses kali ini tetap tercatat
        idx.setdefault(c, v)
    stats = {'total': len(idx), 'hist': sum(1 for v in idx.values() if v.get('h')),
             'mismatch': sum(1 for v in idx.values() if v.get('x')),
             'error': sum(1 for v in idx.values() if v.get('e')), 'empty': sum(1 for v in idx.values() if not v.get('n'))}
    store.put('chart/index.json', cl.dumps({'v': 1, 'updated': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
                                            'stats': stats, 'codes': dict(sorted(idx.items()))}))
    print('[refresh-chart] selesai %.0f dtk: %d file diperbarui | %s' % (time.time() - t0, changed, stats))
    errs = [c for c, v in idx.items() if v.get('e')][:20]
    if errs:
        print('[refresh-chart] gagal ambil Yahoo (data lama dipertahankan): ' + ', '.join(errs))
    if stats['error'] > len(codes) * 0.5:
        print('::warning::Lebih dari separuh saham gagal diambil dari Yahoo (kemungkinan diblokir sementara).')


if __name__ == '__main__':
    main()
