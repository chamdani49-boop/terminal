// ─────────────────────────────────────────────────────────────────────────
// chart.js — API data menu Chart (histori harian per saham di R2).
// Aturan akses dicek di index.js (chartAccess) sebelum fungsi ini.
//
// Sumber: bucket R2 `smartmoney` (binding SMARTMONEY):
//   chart/{KODE}.json      → gabungan histori Max + data harian (scripts/update-chart-r2.py)
//   chart/hist/{KODE}.json → histori Max dari laptop (wraping-target-price/scrape_yahoo_history.py)
//   chart/index.json       → ringkasan semua kode
// Format: { code, first, last, n, sp, c: [[t, o, h, l, c, v], ...] }  (lihat scripts/chart_lib.py)
//
// File dikirim apa adanya (stream). ETag R2 dipakai supaya browser cukup menerima 304
// bila data belum berubah (data berganti sekali sehari).
// ─────────────────────────────────────────────────────────────────────────
import { json, badRequest } from './util.js';

const CODE_RE = /^[A-Z0-9]{2,6}$/;

async function serveObject(request, env, key) {
  const obj = await env.SMARTMONEY.get(key);
  if (!obj) return null;
  const etag = obj.httpEtag;
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, max-age=600, stale-while-revalidate=3600',
    ETag: etag,
  };
  if (etag && request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(obj.body, { status: 200, headers });
}

export async function handleChartApi(request, env, url) {
  if (!env.SMARTMONEY) return json({ ok: false, error: 'r2_not_bound' }, 200, { 'Cache-Control': 'no-store' });
  const p = url.pathname.replace(/^\/api\/chart/, '');
  try {
    if (p === '/index') {
      return (await serveObject(request, env, 'chart/index.json'))
        || json({ v: 1, codes: {}, missing: true }, 200, { 'Cache-Control': 'private, no-store' });
    }
    if (p === '' || p === '/') {
      const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
      if (!CODE_RE.test(code)) return badRequest('Kode saham tidak valid');
      return (await serveObject(request, env, `chart/${code}.json`))
        || (await serveObject(request, env, `chart/hist/${code}.json`))
        || json({ code, n: 0, c: [], missing: true }, 200, { 'Cache-Control': 'private, no-store' });
    }
  } catch (e) {
    console.warn('[chart] gagal baca R2', p, e && e.message);
    return json({ ok: false, error: 'r2_error' }, 200, { 'Cache-Control': 'no-store' });
  }
  return json({ error: 'Not found' }, 404);
}
