/* One motion for every tab row and switch in the app (owner, 2026-12-24: "make the software animations
   consistent, there are places that don't match, like tab switches").
   Tap a tab anywhere: the mint pill glides from the old one to the new one (.3s), and what it opens fades
   up (.3s). Works on rows that are redrawn from scratch too: the old spot is noted when you tap, and the
   glide starts from it once the new row is there. Only transform and opacity move, so it stays smooth on a
   phone. Reduced motion: neither runs. Settings cards (bpSetCards) live here too. */
(function () {
  'use strict';
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var EASE = 'cubic-bezier(.22,1,.36,1)', MS = 300;
  var ROWS = '#hlTabs,.bpx-jobtabs,.bpx-seg,.db-per,.wl-seg,.eq-seg,.pjb-seg,.bpt-seg,.bpt-seg-b,.pp-seg,.insp-seg,.lp-seg,.cmx-seg,.ai-seg,.mh4-seg,.qb-seg,.qx-seg,.bpx-caltoggle,.pjx-sw,.pjs-tabs,.hp-seg';
  var ON = ':scope > :is(.on,.active,[aria-pressed="true"],[aria-selected="true"])';
  var root = function () { return document.getElementById('bpx'); };
  function rowKey(r) { return (r.id || '') + '|' + String(r.className).replace(/\s*uf-(row|go)\b/g, '').trim(); }
  function at(r, el) { var a = r.getBoundingClientRect(), b = el.getBoundingClientRect(); return { x: b.left - a.left + r.scrollLeft, y: b.top - a.top + r.scrollTop, w: b.width, h: b.height, t: a.top }; }

  /* the row that was tapped, found again after a redraw */
  function find(row, key, top) {
    if (row.isConnected) return row;
    var best = null, d = 1e9;
    document.querySelectorAll(ROWS).forEach(function (r) { if (rowKey(r) !== key || !r.offsetParent) return; var k = Math.abs(r.getBoundingClientRect().top - top); if (k < d) { d = k; best = r; } });
    return best;
  }
  function glide(row, from) {
    var on = row.querySelector(ON); if (!on || !on.animate) return false;
    var to = at(row, on);
    if (Math.abs(to.x - from.x) < 2 && Math.abs(to.y - from.y) < 2) return false;
    if (Math.abs(to.y - from.y) > 4) return true;             /* wrapped onto another line: no diagonal slide */
    row.querySelectorAll(':scope > .uf-pill').forEach(function (x) { x.remove(); });
    var p = document.createElement('span'); p.className = 'uf-pill'; p.setAttribute('aria-hidden', 'true');
    p.style.left = (to.x - (row.clientLeft || 0)) + 'px'; p.style.top = (to.y - (row.clientTop || 0)) + 'px'; p.style.width = to.w + 'px'; p.style.height = to.h + 'px';
    p.style.borderRadius = getComputedStyle(on).borderRadius;
    row.classList.add('uf-row', 'uf-go'); row.appendChild(p);
    var a = p.animate([{ transform: 'translateX(' + (from.x + from.w / 2 - to.x - to.w / 2) + 'px) scaleX(' + (from.w / Math.max(1, to.w)).toFixed(3) + ')' }, { transform: 'none' }], { duration: MS, easing: EASE });
    var end = function () { if (!p.isConnected && row._ufp !== p) return; p.remove(); if (row._ufp === p) row.classList.remove('uf-go'); };
    row._ufp = p; a.onfinish = end; a.oncancel = end;
    return true;
  }
  /* what opens under a row fades up, everywhere the same way */
  function rise(list) {
    if (RM) return;
    var n = 0, lim = innerHeight;
    list.forEach(function (el) {
      if (n > 7 || !el || !el.animate || !el.offsetParent) return;
      var r = el.getBoundingClientRect(); if (r.top > lim || !r.height) return;
      var cs = getComputedStyle(el); if (cs.position === 'fixed' || cs.position === 'sticky' || cs.transform !== 'none') return;
      el.animate([{ opacity: 0, transform: 'translate3d(0,10px,0)' }, { opacity: 1, transform: 'none' }], { duration: MS, easing: EASE, delay: n++ * 28, fill: 'backwards' });
    });
  }
  window.bpRise = rise;
  function after(row) {
    /* the closest level that has something below the row; never past the page or the open sheet */
    for (var e = row, i = 0; e && i < 5; e = e.parentElement, i++) {
      if (e.id === 'bpxViewArea' || e.id === 'bpx-modal' || e.id === 'bpx') return [];
      var out = [], s = e.nextElementSibling;
      while (s) { if (s.offsetParent) out.push(s); s = s.nextElementSibling; }
      if (out.length) return out;
    }
    return [];
  }
  document.addEventListener('click', function (e) {
    if (RM || !e.target.closest) return;
    var row = e.target.closest(ROWS); if (!row || !row.closest('#bpx,#bpSign')) return;
    var tab = e.target; while (tab && tab.parentElement !== row) tab = tab.parentElement;
    var on = row.querySelector(ON); if (!tab || !on || tab === on) return;
    var from = at(row, on), key = rowKey(row), view = window._bpCurView, tries = 0;
    var go = function () {
      var r = find(row, key, from.t), now = r && r.querySelector(ON);
      if (r && now && glide(r, from)) {
        /* a page tab opens a whole page: motion.js already lets that page rise */
        if (r.id !== 'hlTabs' && window._bpCurView === view && !/theme-seg|text-seg|font-seg|corner-seg|dash-seg/.test(r.id)) rise(after(r));
        return;
      }
      if (++tries < 20) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  }, true);

  /* ---- settings: rows that belong together share one card ---- */
  window.bpSetCards = function (area) {
    (area || document).querySelectorAll('.st-sec').forEach(function (sec) {
      var card = null;
      [].slice.call(sec.children).forEach(function (el) {
        if (el.classList.contains('st-row')) {
          if (!card) { card = document.createElement('div'); card.className = 'st-card'; sec.insertBefore(card, el); }
          card.appendChild(el);
        } else if (el.id === 'bpFidSlot' && card) card.appendChild(el);
        else if (!/^(DATALIST|INPUT)$/.test(el.tagName)) card = null;
      });
    });
  };
  /* opening a section, or going back to the list, moves like everything else */
  function hook() {
    var f = window.bpSetTab; if (typeof f !== 'function' || f._uf) return;
    var w = function (t) {
      var r = f.apply(this, arguments);
      requestAnimationFrame(function () { var s = document.getElementById('set-sec-' + (window._bpSetSec || t)); if (s && s.offsetParent) rise([].slice.call(s.children)); });
      return r;
    };
    for (var k in f) { try { w[k] = f[k]; } catch (x) {} } w._uf = 1; window.bpSetTab = w;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.st-back'); if (!b) return;
    requestAnimationFrame(function () { rise([].slice.call(document.querySelectorAll('#bpxViewArea .st-navs > *'))); });
  });
  if (document.readyState === 'complete') hook(); else window.addEventListener('load', hook);
  setTimeout(hook, 1500);
})();
