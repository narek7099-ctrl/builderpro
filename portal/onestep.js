/* One step at a time (owner, 2026-12-25: "anything that has steps like 1 then 2 then 3 should just be one by one like
   the Find a Pro"). Every numbered list in the app is drawn by this: Payouts, QuickBooks, business number, website
   tracking, lead sources, the Gmail reader, financing and insurance, installing the app. Looks like portal/prolist.js.
     bpSteps(id, [{ s: short name, t: title, b: body html, need: function -> message when it can't go on yet }], o)
     act: 1  the step has its own button; Next shows once need() is happy
     o.at    the step the data says they are on; when it changes the view follows it
     o.end   html for the button beside Back on the last step
     o.plain no card of its own (inside a box or a window)
   It returns html, and remembers the step by id, so a page that redraws itself stays where it was. */
(function () {
  'use strict';
  var M = {};
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  /* how far they can go: up to the first step that still needs something */
  function block(m, to) { for (var i = 0; i < to; i++) { var w = m.L[i].need && m.L[i].need(); if (w) return { i: i, w: w }; } return null; }
  function nav(m) {
    var last = m.i === m.L.length - 1;
    var x = m.L[m.i], own = x.act && x.need && x.need();   /* the step has its own button to press first */
    return (m.i ? '<button type="button" class="bpx-btn ghost os-bk" data-os-go="-1">Back</button>' : '<span></span>') + (last ? m.o.end || '' : own ? '' : '<button type="button" class="bpx-btn os-nx" data-os-go="1">Next</button>');
  }
  window.bpSteps = function (id, L, o) {
    o = o || {}; var m = M[id] || (M[id] = { i: 0 });
    if (o.at != null && o.at !== m.at) { m.i = o.at; m.at = o.at; }
    m.L = L; m.o = o; m.i = Math.max(0, Math.min(m.i, L.length - 1));
    return '<div class="os' + (o.plain ? ' os-p' : '') + '" data-os="' + esc(id) + '" role="group" aria-label="' + esc(o.name || 'Steps') + '">'
      + '<div class="os-n" aria-live="polite">Step ' + (m.i + 1) + ' of ' + L.length + '</div>'
      + '<ol class="os-seg">' + L.map(function (x, i) { return '<li><button type="button" data-os-to="' + i + '" class="' + (i === m.i ? 'on' : i < m.i ? 'ok' : '') + '"' + (i === m.i ? ' aria-current="step"' : '') + ' aria-label="Step ' + (i + 1) + (x.s ? ', ' + esc(x.s) : '') + '"><i></i>' + (x.s ? '<span>' + esc(x.s) + '</span>' : '') + '</button></li>'; }).join('') + '</ol>'
      + '<div class="os-w">' + L.map(function (x, i) { return '<section class="os-s"' + (i === m.i ? '' : ' hidden') + '>' + (x.t ? '<h4 tabindex="-1">' + x.t + '</h4>' : '') + (x.b ? '<div class="os-b">' + x.b + '</div>' : '') + '</section>'; }).join('') + '</div>'
      + '<div class="os-nav">' + nav(m) + '</div></div>';
  };
  window.bpStepsReset = function (id) { delete M[id]; };
  function show(el, m, to) {
    var b = to > m.i && block(m, to);
    if (b) { if (window.bpToast) bpToast(b.w, 'error'); if (b.i === m.i) return; to = b.i; }
    m.i = to;
    el.querySelector('.os-n').textContent = 'Step ' + (to + 1) + ' of ' + m.L.length;
    el.querySelectorAll('.os-seg button').forEach(function (x, i) { x.className = i === to ? 'on' : i < to ? 'ok' : ''; if (i === to) x.setAttribute('aria-current', 'step'); else x.removeAttribute('aria-current'); });
    var s = null; el.querySelector('.os-w').childNodes.forEach(function (x, i) { x.hidden = i !== to; if (i === to) s = x; });
    el.querySelector('.os-nav').innerHTML = nav(m);
    s.classList.add('os-in'); setTimeout(function () { s.classList.remove('os-in'); }, 320);
    var y = el.getBoundingClientRect().top; if (y < 0) el.scrollIntoView({ block: 'start' });
    var h = s.querySelector('h4'); if (h) try { h.focus({ preventScroll: true }); } catch (e) {}
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-os-go],[data-os-to]'); if (!b) return;
    var el = b.closest('.os'), m = el && M[el.getAttribute('data-os')]; if (!m) return;
    e.preventDefault(); show(el, m, b.hasAttribute('data-os-go') ? m.i + +b.getAttribute('data-os-go') : +b.getAttribute('data-os-to'));
  });
})();
