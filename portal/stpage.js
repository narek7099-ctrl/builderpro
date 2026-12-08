/* Settings on the computer works like Automations (owner, 2026-12-08: "remove the background place holder
   make it look like the automations so when they click it it open them into the page"):
   opening Settings shows the list of sections; picking one opens it as its own page with
   "‹ Settings" to go back, on the page itself (no white panel behind it; portal/stpage.css).
   A link that goes straight to a section (Lisa's page, "Set up your business number", the plan...)
   still lands on that section. The phone already worked this way (portal/mobile.js). */
(function () {
  'use strict';
  var wantList = false;
  var phone = function () { var b = document.getElementById('bpx'); return !!(b && b.classList.contains('bp-m')); };
  /* Settings opened by itself (the sidebar, a menu, "‹ Settings" on Automations): show the list */
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest && e.target.closest('[onclick],[data-view]'); if (!t) return;
    var oc = t.getAttribute('onclick') || '';
    if ((t.getAttribute('data-view') === 'settings' || /bpNav\(\s*'settings'\s*\)/.test(oc) || /bpShell\.go\(\s*'settings'/.test(oc)) && !/bpSetTab|_bpSetSec/.test(oc)) wantList = true;
  }, true);
  function hook() {
    if (phone()) return;
    var st = document.querySelector('#bpxViewArea .st'); if (!st || st._dk) return;
    st._dk = 1; st.classList.add('st-dk');
    if (wantList) st.classList.add('st-menu');
    wantList = false;
    var body = st.querySelector('.st-body');
    if (body && !body.querySelector('.st-back')) {
      var bk = document.createElement('button'); bk.type = 'button'; bk.className = 'st-back';
      bk.innerHTML = '<span class="ms">chevron_left</span>Settings';
      body.insertBefore(bk, body.firstChild);
    }
    var b = body && body.querySelector('.st-back');
    if (b) b.onclick = function () { st.classList.add('st-menu'); var m = document.querySelector('#bpx .bpx-main'); if (m) m.scrollTop = 0; window.scrollTo(0, 0); };
    /* picking a section opens it */
    st.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-set-tab]')) { st.classList.remove('st-menu'); var m = document.querySelector('#bpx .bpx-main'); if (m) m.scrollTop = 0; window.scrollTo(0, 0); }
    });
  }
  /* a section asked for in code (bpSetTab after the page drew) opens it too */
  function wrap() {
    var o = window.bpSetTab; if (typeof o !== 'function' || o._dk) return;
    var w = function () { var r = o.apply(this, arguments); var st = document.querySelector('#bpxViewArea .st.st-dk'); if (st && !phone()) st.classList.remove('st-menu'); return r; };
    w._dk = 1; for (var k in o) { try { w[k] = o[k]; } catch (e) {} } window.bpSetTab = w;
  }
  var T = 0;
  try { new MutationObserver(function () { clearTimeout(T); T = setTimeout(function () { wrap(); hook(); }, 0); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
})();
