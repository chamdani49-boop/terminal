/* ───────────────────────────────────────────────────────────────────────
 * Economstock Terminal — Iklan pop-up (1–5 gambar, bisa digeser).
 * Diatur dari Admin → "Iklan Pop-up" (aktif/nonaktif, interval, gambar).
 *
 *  - Konfigurasi dibaca dari GET /api/ads (publik).
 *  - Muncul bila sudah lewat <interval> menit sejak iklan terakhir tampil di
 *    perangkat ini (localStorage 'es_ad_last'); dicek saat halaman dibuka,
 *    tiap 30 detik, dan saat tab kembali terlihat. Tidak muncul di tab latar.
 *  - Gambar > 1: geser (swipe/drag), tombol panah, titik, atau keyboard ← →.
 *  - Tutup: tombol ×, klik area gelap, atau Esc.
 *  - Halaman /admin tidak menampilkan otomatis; window.EsAdPopup.show(urls)
 *    dipakai tombol "Pratinjau" di panel admin.
 * Aman bila gagal: error jaringan / iklan nonaktif → tidak terjadi apa-apa.
 * ─────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';
  if (window.EsAdPopup) return;

  var LAST_KEY = 'es_ad_last';
  var CHECK_MS = 30000;
  var cfg = null, root = null, idx = 0, n = 0, prevOverflow = '', prevFocus = null;

  function css() {
    if (document.getElementById('esAdCss')) return;
    var s = document.createElement('style');
    s.id = 'esAdCss';
    s.textContent =
      '.es-ad-ov{position:fixed;inset:0;z-index:10000;background:rgba(8,4,24,.62);display:flex;align-items:center;justify-content:center;padding:16px;opacity:0;transition:opacity .2s}' +
      '.es-ad-ov.in{opacity:1}' +
      '.es-ad-box{position:relative;width:min(100%,480px,calc((100vh - 76px) * var(--es-r,1)));width:min(100%,480px,calc((100dvh - 76px) * var(--es-r,1)));background:var(--card,#fff);border:1px solid var(--border,#d4ccf0);border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.45);overflow:hidden;transform:translateY(8px) scale(.98);transition:transform .2s}' +
      '.es-ad-ov.in .es-ad-box{transform:none}' +
      '.es-ad-view{overflow:hidden;touch-action:pan-y;aspect-ratio:var(--es-r,1)}' +
      '.es-ad-track{display:flex;height:100%;transition:transform .3s ease;will-change:transform}' +
      '.es-ad-track.drag{transition:none}' +
      '.es-ad-slide{flex:0 0 100%;display:flex;align-items:center;justify-content:center;background:var(--bg2,#ede9fe)}' +
      '.es-ad-a{display:block;width:100%;height:100%;cursor:default;-webkit-tap-highlight-color:transparent}' +
      '.es-ad-a.lnk{cursor:pointer}' +
      '.es-ad-slide img{display:block;width:100%;height:100%;object-fit:contain;user-select:none;-webkit-user-drag:none}' +
      '.es-ad-x{position:absolute;top:8px;right:8px;z-index:2;width:32px;height:32px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;font-size:20px;line-height:32px;cursor:pointer}' +
      '.es-ad-x:hover{background:rgba(0,0,0,.75)}' +
      '.es-ad-nav{position:absolute;top:50%;z-index:2;width:34px;height:34px;margin-top:-17px;border-radius:50%;border:0;background:rgba(0,0,0,.45);color:#fff;font-size:20px;line-height:34px;cursor:pointer}' +
      '.es-ad-nav:hover{background:rgba(0,0,0,.7)}' +
      '.es-ad-prev{left:8px}.es-ad-next{right:8px}' +
      '.es-ad-dots{display:flex;justify-content:center;gap:7px;padding:10px 0}' +
      '.es-ad-dot{width:8px;height:8px;border-radius:50%;border:0;padding:0;background:var(--border,#d4ccf0);cursor:pointer}' +
      '.es-ad-dot.on{background:var(--accent,#6d28d9)}';
    document.head.appendChild(s);
  }

  function close() {
    if (!root) return;
    var r = root; root = null;
    document.removeEventListener('keydown', onKey, true);
    r.classList.remove('in');
    document.body.style.overflow = prevOverflow;
    setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 220);
    try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (_) {}
  }

  function go(i, track, dots) {
    idx = Math.max(0, Math.min(n - 1, i));
    track.style.transform = 'translateX(' + (-idx * 100) + '%)';
    for (var k = 0; k < dots.length; k++) dots[k].classList.toggle('on', k === idx);
    root.querySelector('.es-ad-prev').style.display = idx > 0 ? '' : 'none';
    root.querySelector('.es-ad-next').style.display = idx < n - 1 ? '' : 'none';
  }

  function onKey(e) {
    if (!root) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowLeft') root.querySelector('.es-ad-prev').click();
    else if (e.key === 'ArrowRight') root.querySelector('.es-ad-next').click();
  }

  // Bingkai mengikuti rasio gambar pertama (dibatasi 0,6 … 1,8). Gambar lain ditampilkan utuh di dalam bingkai.
  function show(urls, onShown, links) {
    if (root || !urls || !urls.length) return;
    var probe = new Image();
    probe.onload = function () {
      if (root) return;
      var r = probe.naturalWidth && probe.naturalHeight ? probe.naturalWidth / probe.naturalHeight : 1;
      build(urls, Math.max(0.6, Math.min(1.8, r)), links || []);
      if (onShown) onShown();
    };
    probe.src = urls[0];
  }

  function build(urls, ratio, links) {
    css();
    n = Math.min(urls.length, 5); idx = 0;
    var ov = document.createElement('div');
    ov.className = 'es-ad-ov';
    ov.style.setProperty('--es-r', String(ratio));
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Iklan');
    var slides = '', dots = '';
    for (var i = 0; i < n; i++) {
      slides += '<div class="es-ad-slide"><a class="es-ad-a" draggable="false"><img alt="Iklan ' + (i + 1) + ' dari ' + n + '" draggable="false"></a></div>';
      dots += '<button class="es-ad-dot" type="button" aria-label="Gambar ' + (i + 1) + '"></button>';
    }
    ov.innerHTML =
      '<div class="es-ad-box">' +
        '<button class="es-ad-x" type="button" aria-label="Tutup">×</button>' +
        (n > 1 ? '<button class="es-ad-nav es-ad-prev" type="button" aria-label="Sebelumnya">‹</button><button class="es-ad-nav es-ad-next" type="button" aria-label="Berikutnya">›</button>' : '<span class="es-ad-prev es-ad-next" style="display:none"></span>') +
        '<div class="es-ad-view"><div class="es-ad-track">' + slides + '</div></div>' +
        (n > 1 ? '<div class="es-ad-dots">' + dots + '</div>' : '') +
      '</div>';
    // src diisi lewat properti (bukan innerHTML) supaya URL tidak perlu di-escape.
    var imgs = ov.querySelectorAll('.es-ad-slide img');
    var anchors = ov.querySelectorAll('.es-ad-a');
    for (var j = 0; j < n; j++) {
      imgs[j].src = urls[j];
      // Link tujuan (opsional) per gambar. Hanya http(s) atau path situs; selain itu gambar tidak bisa diklik.
      var lk = String(links[j] || '');
      if (/^(https?:\/\/|\/(?!\/))/i.test(lk)) {
        anchors[j].href = lk;
        if (/^https?:/i.test(lk)) { anchors[j].target = '_blank'; anchors[j].rel = 'noopener noreferrer sponsored'; }
        anchors[j].classList.add('lnk');
        anchors[j].addEventListener('click', function () { markShown(); });
      }
    }
    // Setelah menggeser, klik yang menyusul jangan membuka link.
    var moved = false;
    ov.addEventListener('click', function (e) { if (moved && e.target.closest && e.target.closest('.es-ad-a')) { e.preventDefault(); } moved = false; }, true);

    var track = ov.querySelector('.es-ad-track'), view = ov.querySelector('.es-ad-view');
    var dotEls = ov.querySelectorAll('.es-ad-dot');
    root = ov;
    prevFocus = document.activeElement;
    prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add('in'); });
    go(0, track, dotEls);

    ov.querySelector('.es-ad-x').addEventListener('click', close);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    if (n > 1) {
      ov.querySelector('.es-ad-prev').addEventListener('click', function () { go(idx - 1, track, dotEls); });
      ov.querySelector('.es-ad-next').addEventListener('click', function () { go(idx + 1, track, dotEls); });
      for (var d = 0; d < dotEls.length; d++) (function (k) { dotEls[k].addEventListener('click', function () { go(k, track, dotEls); }); })(d);

      // Geser: pointer events (sentuh + mouse). Ambang 40px atau 15% lebar.
      var sx = 0, dx = 0, dragging = false, pid = null, captured = false;
      view.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        dragging = true; sx = e.clientX; dx = 0; pid = e.pointerId;
        captured = false;
      });
      view.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        dx = e.clientX - sx;
        if (Math.abs(dx) > 6) {
          moved = true;
          // Tangkap pointer & matikan transisi HANYA saat benar-benar menggeser, supaya ketukan biasa tetap sampai ke link.
          if (!captured) { captured = true; track.classList.add('drag'); try { view.setPointerCapture(pid); } catch (_) {} }
        }
        if (!captured) return;
        track.style.transform = 'translateX(calc(' + (-idx * 100) + '% + ' + dx + 'px))';
      });
      var end = function () {
        if (!dragging) return;
        dragging = false; track.classList.remove('drag');
        if (captured) { try { view.releasePointerCapture(pid); } catch (_) {} }
        var th = Math.max(40, (view.clientWidth || 0) * 0.15);
        go(dx <= -th ? idx + 1 : dx >= th ? idx - 1 : idx, track, dotEls);
      };
      view.addEventListener('pointerup', end);
      view.addEventListener('pointercancel', end);
    }
    document.addEventListener('keydown', onKey, true);
    try { ov.querySelector('.es-ad-x').focus({ preventScroll: true }); } catch (_) {}
  }

  function lastShown() { try { return +localStorage.getItem(LAST_KEY) || 0; } catch (_) { return 0; } }
  function markShown() { try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch (_) {} }

  function due() {
    return cfg && cfg.enabled && cfg.images && cfg.images.length &&
      Date.now() - lastShown() >= cfg.interval_min * 60000;
  }

  function tick() {
    if (root || document.hidden || !due()) return;
    show(cfg.images, markShown, cfg.links);   // kotak kosong dihindari: pop up dibangun setelah gambar pertama termuat
  }

  window.EsAdPopup = { show: show, close: close };

  // Halaman admin hanya memakai show() untuk pratinjau.
  if (/^\/admin(\/|$|\.html)/.test(location.pathname)) return;

  fetch('/api/ads', { credentials: 'same-origin' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (c) {
      cfg = c;
      if (!cfg || !cfg.enabled) return;
      tick();
      setInterval(tick, CHECK_MS);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
    })
    .catch(function () { /* iklan opsional */ });
})();
