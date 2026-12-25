/* What is on screen, as marks on <html>, <body>, #bpx and #bpxViewArea (2026-12-25).
   The styles used to ask with :has() ("body:has(#bpx-modal)"). On an element that holds the whole app that makes the
   browser restyle everything after every small change, which is what made typing and tapping lag. Same questions,
   asked here once per change: [data-h~="modal"]. Don't write html:has, body:has, #bpx:has or #bpxViewArea:has in the
   app's styles; add a mark here (tools/preflight.js checks). */
(function () {
  'use strict';
  var H = document.documentElement, B = document.body, $ = function (id) { return document.getElementById(id); };
  function set(e, v) { if (e && (e.getAttribute('data-h') || '') !== v) { if (v) e.setAttribute('data-h', v); else e.removeAttribute('data-h'); } }
  function run() {
    var x = $('bpx'), a = $('bpxViewArea'), c = x ? x.classList : null, q = function (s) { return a && a.querySelector(s); };
    var open = c && c.contains('open'), app = x && x.querySelector('.bpx-app');
    set(H, [open && 'open', app && 'app'].filter(Boolean).join(' '));
    set(B, [open && 'open', open && c.contains('bp-m') && 'phone', c && c.contains('bpx-dark') && 'dark', app && 'app', ($('bpx-modal') || $('bpx-mc')) && 'modal', B.getElementsByClassName('bpe').length && 'bpe', B.querySelector('.bpx-modal.pjs') && 'pjs'].filter(Boolean).join(' '));
    set(a, [q('.bpx-csearch') && 'search', q('.pjk-bar') && 'pjk', q('#pjkMapHost') && 'jmap', q('.eq-empty:not(.sm)') && 'eqempty', q('.ca-empty') && 'caempty'].filter(Boolean).join(' '));
    set(x, [q(':scope > .db4') && 'dash', q('.st-body .st-back') && 'stback'].filter(Boolean).join(' '));
  }
  /* the card being typed in: it doesn't lift under the mouse */
  var CARD = '.bpx-panel,.bpx-stat,.bpx-mk-card,.rp-plat,.ls-pv,.pj-card,.conn-chip,.pjk-stat,.st-plan,.sp-pk-box,.ws-step,.brn-card,.bpx-cd-card,.qb-step,.cl-tile,.rcp-stat,.wa-tcard,.sp-aisle,.sp-chain';
  function type(e) { var i = e.type === 'focusin' && e.target.matches && e.target.matches('input,textarea,select') ? e.target : null, on = document.getElementsByClassName('h-type'); while (on.length) on[0].classList.remove('h-type');
    for (var c = i && i.closest(CARD); c; c = c.parentElement && c.parentElement.closest(CARD)) c.classList.add('h-type'); }
  document.addEventListener('focusin', type); document.addEventListener('focusout', type);
  run();
  new MutationObserver(run).observe(B, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
})();
