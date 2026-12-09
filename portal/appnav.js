/* Phone navigation that feels like a native app (owner, 2026-12-05: "build them").
   Phone app layout only (bpMobile.on()); the computer is untouched.
     - a page opened from a list (a lead, a Settings page) slides in from the right,
       and going back slides the list in from the left (between sections,
       portal/appfeel.js already does this)
     - swipe in from the left edge to go back: the page follows your finger;
       let go past a third of the way (or flick) and it goes back, like iPhone apps.
       Back means: close the open job page or form, else the page's own back button. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var on = function () { return !!(window.bpMobile && bpMobile.on && bpMobile.on()); };
  var calm = function () { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

  /* ---------------------------------------- detail pages slide in and out --- */
  function depth() {
    var x = $('bpx'); if (!x) return 0;
    return (x.classList.contains('bp-m-detail') ? 1 : 0) + (document.querySelector('#bpxViewArea .st:not(.st-menu)') ? 1 : 0);
  }
  var last = { v: null, d: 0 };
  function play(cls) {
    if (calm()) return;
    var a = $('bpxViewArea'); if (!a) return;
    a.classList.remove('bp-enter', 'bp-push', 'bp-pop'); void a.offsetWidth; a.classList.add(cls);
    setTimeout(function () { a.classList.remove(cls); }, 360);
  }
  function check() {
    if (!on()) return;
    var v = window._bpCurView, d = depth();
    if (v === last.v && d !== last.d && !S.live) play('bp-enter');   /* a fade, not a sideways slide (2026-12-09) */
    last.v = v; last.d = d;
  }
  function watch() {
    var x = $('bpx'), a = $('bpxViewArea');
    if (!x || !a || !window.MutationObserver) return false;
    var t = 0, kick = function () { clearTimeout(t); t = setTimeout(check, 0); };
    new MutationObserver(kick).observe(x, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(kick).observe(a, { childList: true });
    check();
    return true;
  }
  if (!watch()) { var tries = 0, ti = setInterval(function () { if (watch() || ++tries > 60) clearInterval(ti); }, 250); }

  /* ------------------------------------------------- swipe from the edge --- */
  function visible(el) { return !!(el && el.offsetParent !== null && !el.hidden); }
  /* what going back means right now, and what to slide while the finger moves */
  function target() {
    var job = document.querySelector('.bpx-modal.pjs .pjs-card');
    if (job) { var nb = job.querySelector('.pjs-nav .pjs-nb'); return { el: job, go: function () { if (nb && visible(nb)) nb.click(); else if (window.bpCloseModal) bpCloseModal(); } }; }
    var card = document.querySelector('.bpx-modal:not(.pjs) > .bpx-modalcard');
    if (card) return null;                          /* forms close by dragging them down, not sideways */
    if (document.getElementById('bpApps') || document.getElementById('bpCreate')) return null;
    var a = $('bpxViewArea'); if (!a) return null;
    var b = $('bpMBack');
    if (visible(b)) return { el: a, go: function () { b.click(); } };
    var sb = a.querySelector('.st:not(.st-menu) .st-back, .set-back');
    if (visible(sb)) return { el: a, go: function () { window._bpBackAt = Date.now(); sb.click(); } };
    return null;
  }
  var S = { t: null, x0: 0, y0: 0, dx: 0, t0: 0, live: false, shade: null };
  function shade() {
    if (!S.shade) { S.shade = document.createElement('div'); S.shade.className = 'bp-swipe-shade'; }
    if (!S.shade.parentNode) ($('bpx') || document.body).appendChild(S.shade);
    return S.shade;
  }
  document.addEventListener('touchstart', function (e) {
    if (!on() || e.touches.length !== 1) return;
    var p = e.touches[0];
    if (p.clientX > 18) return;
    var t = target(); if (!t) return;
    S.t = t; S.x0 = p.clientX; S.y0 = p.clientY; S.dx = 0; S.t0 = Date.now(); S.live = false;
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!S.t) return;
    var p = e.touches[0], dx = p.clientX - S.x0, dy = p.clientY - S.y0;
    if (!S.live) {
      /* only a clearly sideways swipe from the edge moves the page; a scroll that starts near the edge never does (2026-12-09) */
      if (Math.abs(dy) > 8 && Math.abs(dy) * 1.5 > Math.abs(dx)) { S.t = null; return; }   /* a scroll, not a swipe */
      if (dx < 16 || dx < Math.abs(dy) * 2.5) return;
      S.live = true; S.t.el.style.transition = 'none'; S.t.el.style.willChange = 'transform';
      var sh = shade(); sh.style.transition = 'none'; sh.style.opacity = '1';
    }
    S.dx = Math.max(0, dx);
    S.t.el.style.transform = 'translateX(' + S.dx + 'px)';
    S.shade.style.transform = 'translateX(' + S.dx + 'px)';
  }, { passive: true });
  function end() {
    var t = S.t; if (!t) return; S.t = null;
    if (!S.live) return;
    var w = window.innerWidth || 390, fast = S.dx > 40 && (S.dx / Math.max(1, Date.now() - S.t0)) > 0.5;
    var go = S.dx > w * 0.33 || fast, el = t.el, sh = S.shade;
    el.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)'; if (sh) sh.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1), opacity .22s';
    if (go) {
      el.style.transform = 'translateX(' + w + 'px)'; if (sh) { sh.style.transform = 'translateX(' + w + 'px)'; sh.style.opacity = '0'; }
      if (window.bpHaptic) bpHaptic('light');
      setTimeout(function () {
        window._bpBackAt = Date.now();
        try { t.go(); } catch (x) {}
        el.style.transition = 'none'; el.style.transform = ''; el.style.willChange = '';
        S.live = false; if (sh && sh.parentNode) sh.parentNode.removeChild(sh);
        last.d = depth(); last.v = window._bpCurView;   /* the finger already moved it: no second slide */
      }, 200);
    } else {
      el.style.transform = ''; if (sh) { sh.style.transform = ''; sh.style.opacity = '0'; }
      setTimeout(function () { el.style.transition = ''; el.style.willChange = ''; S.live = false; if (sh && sh.parentNode) sh.parentNode.removeChild(sh); }, 230);
    }
  }
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', end, { passive: true });

  /* ------------------------------ the crew's and sub's job sheets as screens ---
     2026-12-06 sweep: on a phone the owner's job page opens as a screen with "‹ Jobs" at the top;
     the crew and sub job sheets (.cs-sheet) only had a round ×. Give them the same bar. The sheet
     re-renders as a whole on every tab, so each new card gets its bar again. */
  function navify() {
    var m = $('bpx-modal'); if (!m || !on() || !m.classList.contains('cs-sheet')) return;
    var card = m.querySelector('.bpx-modalcard'); if (!card || card.querySelector(':scope > .pjs-nav')) return;
    var h2 = card.querySelector('#pjs-title'), t = h2 ? h2.textContent : 'Job';
    m.classList.add('cs-app');
    var nav = document.createElement('div'); nav.className = 'pjs-nav cs-nav';
    nav.innerHTML = '<button type="button" class="pjs-nb" aria-label="Back to jobs"><span class="ms">chevron_left</span>Jobs</button><b class="pjs-nt"></b><span></span>';
    nav.querySelector('.pjs-nt').textContent = t;
    nav.querySelector('.pjs-nb').onclick = function () { if (window.bpCloseModal) bpCloseModal(); };
    card.insertBefore(nav, card.firstChild);
    card.addEventListener('scroll', function () { nav.classList.toggle('t', !!h2 && h2.getBoundingClientRect().bottom < nav.getBoundingClientRect().bottom); }, { passive: true });
  }
  try { new MutationObserver(function () { navify(); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
})();
