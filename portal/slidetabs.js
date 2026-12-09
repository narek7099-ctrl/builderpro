/* The stretchy pill behind the selected item, copied in behavior from the
   reels: the edge on the side it's heading leaves first (0.36s) and the other
   edge catches up (0.55s), power3-out, so it stretches toward the new item and
   settles. While it travels it turns to see-through glass (class "moving"),
   then lands solid, like the glassy-tabs reel.
     #hlTabs    page tabs        sideways
     #bpTabbar  phone bottom bar sideways
     #bpxNav    sidebar          up and down (the kitchen-fitter reel)
     .db-per    the dashboard's This month / 6 months / 1 year switch
   Rows are redrawn on page changes; each row keeps its pill's live edges on
   the element, so a redraw mid-move carries on. Reduced motion: no glide. */
(function () {
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var LEAD = 360, TRAIL = 550;
  var ease = function (k) { return 1 - Math.pow(1 - k, 3); };
  function paint(ind, st, v) {
    if (v) { ind.style.transform = 'translateY(' + st.a + 'px)'; ind.style.height = Math.max(0, st.b - st.a) + 'px'; }
    else { ind.style.transform = 'translateX(' + st.a + 'px)'; ind.style.width = Math.max(0, st.b - st.a) + 'px'; }
  }
  /* a row redrawn from scratch (the dashboard's period switch) carries its pill over by name */
  var KEPT = {};
  /* read every row's sizes first, then move the pills: reading after a write forced a fresh
     layout per row (2026-12-09, the phone's tab bar felt laggy) */
  function measure(box, sel) {
    if (!box || box.hidden || !box.getClientRects().length) return null;
    var on = box.querySelector(sel);
    return { on: on, w: on ? on.offsetWidth : 0, h: on ? on.offsetHeight : 0, l: on ? on.offsetLeft : 0, t: on ? on.offsetTop : 0 };
  }
  function slide(box, sel, ix, iy, v, key, m) {
    if (!m) m = measure(box, sel);
    if (!m) return;
    if (key && !box._bpSl && KEPT[key]) {
      var old = KEPT[key]; if (old.raf) cancelAnimationFrame(old.raf);
      box._bpSl = { cur: { a: old.cur.a, b: old.cur.b }, to: { a: old.to.a, b: old.to.b } };
      if (old.raf) box._bpSl.to = { a: NaN, b: NaN };   /* it was mid-glide: glide on from where it is */
    }
    var on = m.on, ind = box.querySelector(':scope > .bp-slide');
    if (!on || !m.w) { if (ind) ind.style.opacity = '0'; return; }
    if (!ind) { ind = document.createElement('span'); ind.className = 'bp-slide'; ind.setAttribute('aria-hidden', 'true'); box.insertBefore(ind, box.firstChild); }
    box.classList.add('has-slide');
    if (v) { ind.style.left = (m.l + ix) + 'px'; ind.style.width = (m.w - ix * 2) + 'px'; ind.style.top = '0'; }
    else { ind.style.top = (m.t + iy) + 'px'; ind.style.height = (m.h - iy * 2) + 'px'; }
    var to = v ? { a: m.t + iy, b: m.t + m.h - iy } : { a: m.l + ix, b: m.l + m.w - ix };
    var sl = box._bpSl;
    ind.style.opacity = '1';
    /* the phone's page tabs jump instead of gliding: the page drawing underneath made the glide stutter (2026-12-09) */
    var jump = RM || (box.id === 'hlTabs' && !!box.closest('.bp-m'));
    if (jump && sl && sl.raf) { cancelAnimationFrame(sl.raf); sl.raf = 0; ind.classList.remove('moving'); }
    if (!sl || jump) { box._bpSl = { cur: { a: to.a, b: to.b }, to: to }; if (key) KEPT[key] = box._bpSl; paint(ind, box._bpSl.cur, v); return; }
    if (key) KEPT[key] = sl;
    if (sl.to.a === to.a && sl.to.b === to.b) { paint(ind, sl.cur, v); if (!sl.raf) ind.classList.remove('moving'); return; }
    if (sl.raf) cancelAnimationFrame(sl.raf);
    var from = { a: sl.cur.a, b: sl.cur.b }, fwd = to.a > from.a, t0 = performance.now();
    var lead = fwd ? 'b' : 'a', trail = fwd ? 'a' : 'b';
    sl.to = to;
    ind.classList.add('moving');
    var step = function (t) {
      var p = Math.min(1, (t - t0) / LEAD), q = Math.min(1, (t - t0) / TRAIL);
      sl.cur[lead] = from[lead] + (to[lead] - from[lead]) * ease(p);
      sl.cur[trail] = from[trail] + (to[trail] - from[trail]) * ease(q);
      var live = box.querySelector(':scope > .bp-slide'); if (live) { paint(live, sl.cur, v); if (q > .82) live.classList.remove('moving'); else live.classList.add('moving'); }
      sl.raf = q < 1 ? requestAnimationFrame(step) : 0;
    };
    sl.raf = requestAnimationFrame(step);
  }
  window.bpSlideTabs = function () {
    requestAnimationFrame(function () {
      /* the dashboard's This month / 6 months / 1 year switch is the last one */
      var rows = [[document.getElementById('hlTabs'), '.hl-tab.on', 0, 4], [document.getElementById('bpTabbar'), '.bp-tab.on:not(.bp-tab-new)', 0, 4],
        [document.getElementById('bpxNav'), '.hl-ni.on', 0, 0, true], [document.querySelector('#bpxViewArea .db-per'), 'button.on', 0, 0, false, 'db-per']];
      var ms = rows.map(function (r) { return measure(r[0], r[1]); });
      rows.forEach(function (r, i) { if (ms[i]) slide(r[0], r[1], r[2], r[3], r[4], r[5], ms[i]); });
    });
  };
  window.addEventListener('resize', function () {
    ['hlTabs', 'bpTabbar', 'bpxNav'].forEach(function (id) { var b = document.getElementById(id); if (b) b._bpSl = null; });
    var per = document.querySelector('#bpxViewArea .db-per'); if (per) per._bpSl = null; KEPT = {};
    window.bpSlideTabs();
  });
})();
