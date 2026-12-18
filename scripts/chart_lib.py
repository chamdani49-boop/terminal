"""
chart_lib.py — bagian bersama data Chart & Volume (histori harian per saham di R2).

Dipakai oleh:
  scripts/export-chart-history.py  → dijalankan SEKALI di laptop: seluruh histori → R2 chart/hist/{KODE}.json
  scripts/update-chart-r2.py       → GitHub Actions harian: ±40 hari terakhir + gabung → R2 chart/{KODE}.json

Format file (JSON):
  { "v": 1, "code": "BBCA", "at": "<ISO waktu dibuat>", "sp": [[t, num, den], ...],
    "first": "YYYY-MM-DD", "last": "YYYY-MM-DD", "n": <jumlah bar>,
    "c": [[t, open, high, low, close, volume], ...] }
  t = unix detik tengah malam UTC dari TANGGAL bursa (WIB), sama dengan public/ohlc.json.
  Harga = harga Yahoo yang sudah disesuaikan stock split (TIDAK disesuaikan dividen), sama
  persis dengan data harian mesin, supaya tidak ada lompatan di titik sambungan.
  sp = stock split yang sudah diterapkan ke harga (num:den, mis. 2:1).

Hanya pustaka bawaan Python. boto3 opsional (dipakai bila ada & kunci R2 tersedia).
"""
import json
import os
import random
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/124.0 Safari/537.36')
DAY = 86400
ACCOUNT_ID_DEFAULT = '1b2515ab92c6d6c1c776a9ab160f1dec'


class RateLimited(Exception):
    pass


def yahoo_symbol(code):
    code = code.strip().upper()
    return '^JKSE' if code in ('IHSG', '^JKSE', 'COMPOSITE') else code + '.JK'


def iso(t):
    return time.strftime('%Y-%m-%d', time.gmtime(t))


def fetch_yahoo(code, period1, period2=None, retries=4, base_wait=60, log=print):
    """JSON chart v8 Yahoo (harian). None bila simbol tidak dikenal. RateLimited bila terus diblokir."""
    period2 = period2 or int(time.time()) + DAY
    qs = urllib.parse.urlencode({'period1': int(period1), 'period2': int(period2), 'interval': '1d',
                                 'events': 'split,div', 'includeAdjustedClose': 'true'})
    sym = urllib.parse.quote(yahoo_symbol(code), safe='')
    hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']
    last = None
    for attempt in range(retries + 1):
        url = 'https://%s/v8/finance/chart/%s?%s' % (hosts[attempt % 2], sym, qs)
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            last = 'HTTP %d' % e.code
            if e.code not in (401, 403, 429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            last = str(e)
        if attempt < retries:
            w = base_wait * (2 ** attempt) + random.uniform(0, 5)
            log('    … %s: %s, tunggu %d dtk lalu coba lagi (%d/%d)' % (code, last, w, attempt + 1, retries))
            time.sleep(w)
    raise RateLimited('%s: %s' % (code, last))


def _num(x):
    x = round(float(x), 2)
    return int(x) if x == int(x) else x


def parse_yahoo(js):
    """→ (bars, splits, meta). bars = [[t,o,h,l,c,v]] urut naik & unik per tanggal; splits = [[t,num,den]]."""
    res = ((js or {}).get('chart') or {}).get('result') or []
    if not res:
        return [], [], {}
    res = res[0]
    meta = res.get('meta') or {}
    off = int(meta.get('gmtoffset') or 25200)
    ts = res.get('timestamp') or []
    q = ((res.get('indicators') or {}).get('quote') or [{}])[0]
    o, h, l, c, v = (q.get(k) or [] for k in ('open', 'high', 'low', 'close', 'volume'))
    by = {}
    for i, t in enumerate(ts):
        try:
            oo, hh, ll, cc = o[i], h[i], l[i], c[i]
        except IndexError:
            continue
        if None in (oo, hh, ll, cc) or not cc or cc <= 0:
            continue
        day = (int(t) + off) // DAY * DAY
        vv = v[i] if i < len(v) and v[i] is not None else 0
        by[day] = [day, _num(oo), _num(hh), _num(ll), _num(cc), int(vv)]
    splits = []
    for s in ((res.get('events') or {}).get('splits') or {}).values():
        num, den = s.get('numerator'), s.get('denominator')
        if not num or not den or num == den:
            continue
        splits.append([(int(s['date']) + off) // DAY * DAY, _num(num), _num(den)])
    splits.sort()
    return [by[k] for k in sorted(by)], splits, meta


def daily_ok(bars):
    """Pastikan data benar-benar harian (Yahoo kadang mengirim bulanan untuk rentang sangat panjang)."""
    if len(bars) < 20:
        return True
    gaps = sorted(bars[i + 1][0] - bars[i][0] for i in range(len(bars) - 1))
    return gaps[len(gaps) // 2] <= 5 * DAY


def merge(base, newer):
    """Gabung per tanggal; `newer` menimpa `base` pada tanggal yang sama."""
    m = {b[0]: b for b in base or []}
    for b in newer or []:
        m[b[0]] = b
    return [m[k] for k in sorted(m)]


def apply_split(bars, day, num, den):
    """Sesuaikan bar SEBELUM tanggal split: harga × den/num, volume × num/den."""
    fp, fv = float(den) / float(num), float(num) / float(den)
    out = []
    for b in bars:
        if b[0] < day:
            out.append([b[0], _num(b[1] * fp), _num(b[2] * fp), _num(b[3] * fp), _num(b[4] * fp), int(round(b[5] * fv))])
        else:
            out.append(b)
    return out


def overlap_diff(old, new):
    """Median selisih relatif harga penutupan pada tanggal yang sama → (median, jumlah tanggal)."""
    m = {b[0]: b[4] for b in old or []}
    d = sorted(abs(b[4] - m[b[0]]) / b[4] for b in new or [] if b[0] in m and b[4])
    return (d[len(d) // 2] if d else 0.0), len(d)


def pack(code, bars, splits, extra=None):
    out = {'v': 1, 'code': code, 'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
           'sp': sorted([list(s) for s in splits or []]),
           'first': iso(bars[0][0]) if bars else None, 'last': iso(bars[-1][0]) if bars else None,
           'n': len(bars), 'c': bars}
    if extra:
        out.update(extra)
    return out


def dumps(obj):
    return json.dumps(obj, separators=(',', ':')).encode('utf-8')


# ─────────────────────────── Penyimpanan R2 ───────────────────────────
class Store:
    """
    Akses bucket R2. Dipilih otomatis (atau lewat mode):
      s3       → R2_ENDPOINT + R2_ACCESS_KEY_ID + R2_SECRET_ACCESS_KEY (butuh boto3, izin tulis)
      s3+api   → baca lewat kunci R2 (cepat), tulis lewat CLOUDFLARE_API_TOKEN (kunci R2 hanya-baca)
      api      → CLOUDFLARE_API_TOKEN (+ CLOUDFLARE_ACCOUNT_ID) lewat API Cloudflare
      wrangler → `npx wrangler` yang sudah login di laptop (`npx wrangler login`)
      dir:PATH → folder lokal (uji coba / tanpa unggah)
    """

    def __init__(self, mode='auto', bucket=None, log=print):
        self.bucket = bucket or os.environ.get('R2_BUCKET', '').strip() or 'smartmoney'
        self.log = log
        env = os.environ
        if mode == 'auto':
            if env.get('R2_ENDPOINT') and env.get('R2_ACCESS_KEY_ID') and env.get('R2_SECRET_ACCESS_KEY'):
                try:
                    import boto3  # noqa: F401
                    mode = 's3'
                except ImportError:
                    mode = 'api' if env.get('CLOUDFLARE_API_TOKEN') else 'wrangler'
            elif env.get('CLOUDFLARE_API_TOKEN'):
                mode = 'api'
            else:
                mode = 'wrangler'
        self.mode = mode
        self.write = self
        if mode == 's3+api':
            self.write = Store('api', self.bucket, log)
            mode = 's3'
        if mode == 's3':
            import boto3
            from botocore.config import Config
            self.s3 = boto3.client('s3', endpoint_url=env['R2_ENDPOINT'], region_name='auto',
                                   aws_access_key_id=env['R2_ACCESS_KEY_ID'],
                                   aws_secret_access_key=env['R2_SECRET_ACCESS_KEY'],
                                   config=Config(max_pool_connections=16, retries={'max_attempts': 5, 'mode': 'standard'}))
        elif mode == 'api':
            self.token = env['CLOUDFLARE_API_TOKEN']
            self.acc = env.get('CLOUDFLARE_ACCOUNT_ID', '').strip() or ACCOUNT_ID_DEFAULT
        elif mode.startswith('dir:'):
            self.root = mode[4:]
            os.makedirs(self.root, exist_ok=True)
        elif mode != 'wrangler':
            raise ValueError('mode penyimpanan tidak dikenal: ' + mode)

    def describe(self):
        return {'s3': 'kunci R2 (S3)', 's3+api': 'baca kunci R2, tulis API token Cloudflare', 'api': 'API token Cloudflare', 'wrangler': 'wrangler (laptop)'}.get(
            self.mode, self.mode) + ' → bucket ' + self.bucket

    def _api_url(self, key):
        return 'https://api.cloudflare.com/client/v4/accounts/%s/r2/buckets/%s/objects/%s' % (
            self.acc, self.bucket, urllib.parse.quote(key, safe='/'))

    def get(self, key):
        if self.mode in ('s3', 's3+api'):
            try:
                return self.s3.get_object(Bucket=self.bucket, Key=key)['Body'].read()
            except self.s3.exceptions.NoSuchKey:
                return None
            except Exception as e:
                if 'NoSuchKey' in str(e) or '404' in str(e):
                    return None
                raise
        if self.mode == 'api':
            req = urllib.request.Request(self._api_url(key), headers={'Authorization': 'Bearer ' + self.token})
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    return r.read()
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return None
                raise
        if self.mode.startswith('dir:'):
            p = os.path.join(self.root, key)
            return open(p, 'rb').read() if os.path.exists(p) else None
        with tempfile.TemporaryDirectory() as td:
            f = os.path.join(td, 'o')
            r = subprocess.run(['npx', '--yes', 'wrangler@4', 'r2', 'object', 'get', self.bucket + '/' + key,
                                '--file', f, '--remote'], capture_output=True, text=True, shell=os.name == 'nt')
            return open(f, 'rb').read() if r.returncode == 0 and os.path.exists(f) else None

    def get_json(self, key):
        b = self.get(key)
        if not b:
            return None
        try:
            return json.loads(b.decode('utf-8'))
        except ValueError:
            return None

    def put(self, key, data, content_type='application/json'):
        if self.write is not self:
            return self.write.put(key, data, content_type)
        if self.mode == 's3':
            self.s3.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)
            return
        if self.mode == 'api':
            req = urllib.request.Request(self._api_url(key), data=data, method='PUT',
                                         headers={'Authorization': 'Bearer ' + self.token, 'Content-Type': content_type})
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    r.read()
                return
            except urllib.error.HTTPError as e:
                # Endpoint objek lewat API tidak tersedia untuk token ini → pakai wrangler (token yang sama).
                self.log('  (unggah lewat API Cloudflare gagal: HTTP %d → beralih ke wrangler)' % e.code)
                self.mode = 'wrangler'
        if self.mode.startswith('dir:'):
            p = os.path.join(self.root, key)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, 'wb').write(data)
            return
        with tempfile.NamedTemporaryFile(delete=False, suffix='.json') as tf:
            tf.write(data)
            path = tf.name
        try:
            r = subprocess.run(['npx', '--yes', 'wrangler@4', 'r2', 'object', 'put', self.bucket + '/' + key,
                                '--file', path, '--content-type', content_type, '--remote'],
                               capture_output=True, text=True, shell=os.name == 'nt')
            if r.returncode != 0:
                raise RuntimeError('wrangler gagal: ' + (r.stderr or r.stdout)[-400:])
        finally:
            os.unlink(path)


def load_codes(repo_root=None, log=print):
    """Daftar kode saham dari lib/static.json (repo lokal), cadangan: unduh dari GitHub."""
    paths = []
    if repo_root:
        paths.append(os.path.join(repo_root, 'lib', 'static.json'))
    for p in paths:
        if os.path.exists(p):
            data = json.load(open(p, encoding='utf-8'))
            return sorted({s['code'].upper() for s in data.get('stock_list') or [] if s.get('code')})
    for url in ('https://raw.githubusercontent.com/chamdani49-boop/terminal/main/lib/static.json',
                'https://cdn.jsdelivr.net/gh/chamdani49-boop/terminal@main/lib/static.json'):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                data = json.loads(r.read().decode('utf-8'))
            return sorted({s['code'].upper() for s in data.get('stock_list') or [] if s.get('code')})
        except Exception as e:  # noqa: BLE001
            log('  (daftar saham dari %s gagal: %s)' % (url, e))
    raise SystemExit('Daftar saham tidak ditemukan. Jalankan dari folder repo, atau pakai --codes BBCA,TLKM,...')


if __name__ == '__main__':
    import sys
    if '--write-test' in sys.argv:   # dipakai refresh-chart.yml: apakah kunci R2 bisa menulis?
        try:
            Store('s3').put('chart/_write-test.txt', b'ok', 'text/plain')
            print('kunci R2 bisa menulis')
        except Exception as e:  # noqa: BLE001
            print('kunci R2 tidak bisa menulis (%s)' % str(e)[:120])
            sys.exit(1)
