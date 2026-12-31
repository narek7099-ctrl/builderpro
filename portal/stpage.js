/* How Settings behaves (rewritten 2026-12-25; owner: "it looks choppy, make it cleaner, smoother").
   - The list first. Picking a page opens it over the whole screen: on a computer the side menu and the top bar
     slide away (.bp-setfull on #bpxApp) and "‹ Settings" brings them back (owner, 2026-12-25). Phones: list, then page.
     Payouts, QuickBooks, Tax years, Automations and Calculators open from the same list, so they do the same.
   - Everything is set before the first paint: app.html calls bpSetPage() at the end of the drawing.
   - Save shows only while something is changed, with Discard; leaving with unsaved changes asks first.
   Used by every login: owners and office (bpSettings), employees and subs (bpMySettings in portal/setmore.js). */
(function () {
  'use strict';
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var EASE = 'cubic-bezier(.22,1,.36,1)';
  var $ = function (id) { return document.getElementById(id); };
  var phone = function () { var b = $('bpx'); return !!(b && b.classList.contains('bp-m')); };
  var st = function () { return document.querySelector('#bpxViewArea .st'); };
  var scroller = function () { return document.querySelector('#bpx .bpx-main'); };
  var S = { go: false, list: false, open: false, fresh: true, last: 'business', y: 0, base: null, cur: null, dirty: false };

  function top(y) { var m = scroller(); if (m) m.scrollTop = y || 0; window.scrollTo(0, y || 0); }
  function yNow() { var m = scroller(); return (m && m.scrollTop) || window.scrollY || 0; }
  /* one soft fade for whatever opens: nothing staggers, nothing slides sideways */
  function fade(el) {
    if (RM || !el || !el.animate || !el.offsetParent) return;
    el.animate([{ opacity: 0, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
  }
  function secEl() { return $('set-sec-' + (window._bpSetSec || 'business')); }

  /* ---------- list or page ---------- */
  function layout(s) {
    if (s) { s.classList.toggle('st-dk', !phone()); s.classList.toggle('st-menu', !S.open); s.classList.toggle('st-listing', window._bpSetSec === 'listing'); }
    full();
  }
  var OWN = /^(payouts|quickbooks|finarchive|automations|calculator)$/;
  function simple() { return !!(window.bpMyListing && bpMyListing.on()); }   /* My listing keeps its own menu and its own way back */
  function full() {
    var a = $('bpxApp'), s = st(), v = window._bpCurView; if (!a) return;
    var page = v === 'settings' && !!s && !s.classList.contains('st-menu'), on = !phone() && !simple() && (page || OWN.test(v));
    if (on !== a.classList.contains('bp-setfull')) {   /* only the menu slides: the page takes its new width at once, so nothing reflows while it moves */
      a.style.setProperty('transition', 'none', 'important'); clearTimeout(S.tr); S.tr = setTimeout(function () { a.style.removeProperty('transition'); }, 460);
    }
    a.classList.toggle('bp-setpage', on && page); a.classList.toggle('bp-setfull', on);
    var side = $('bpxSide'); if (side) { if (on) side.setAttribute('inert', ''); else side.removeAttribute('inert'); }
  }
  function showPage(anim) {
    var s = st(); if (!s) return;
    if (s.classList.contains('st-menu')) S.y = yNow();
    S.open = true; layout(s); top(0); foot();
    if (anim !== false) fade(secEl());
  }
  function back() {
    var s = st(); if (!s) return;
    S.open = false; layout(s); top(S.y); foot();
    fade(s.querySelector('.st-rail'));
  }
  /* app.html (and portal/setmore.js) call this right after drawing the page */
  window.bpSetPage = function () {
    var s = st(); if (!s) return;
    var sec = window._bpSetSec || 'business';
    /* opened from a menu: the list. Asked for by name, or redrawn while a page was open: that page */
    if (S.fresh) S.open = S.go || (!S.list && sec !== S.last);
    S.fresh = false; S.go = false; S.list = false; S.last = sec;
    var body = s.querySelector('.st-body');
    if (body && !simple() && !body.querySelector('.st-back')) {
      var bk = document.createElement('button'); bk.type = 'button'; bk.className = 'st-back';
      bk.innerHTML = '<span class="ms">chevron_left</span>Settings'; bk.onclick = back;
      body.insertBefore(bk, body.firstChild);
    }
    layout(s); mark(sec);
    if (S.dirty && S.cur) { S.base = read(); write(S.cur); check(); } else { S.base = read(); S.dirty = false; foot(); }
    s.addEventListener('input', check); s.addEventListener('change', check);
  };
  function mark(t) {
    document.querySelectorAll('#bpxViewArea [data-set-tab]').forEach(function (b) { if (b.getAttribute('data-set-tab') === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  }
  /* bpSetTab (app.html) calls this once the page is swapped */
  window.bpSetShown = function (t, was) {
    S.last = t; mark(t); showPage(true);
  };
  /* straight to one page of Settings from anywhere */
  window.bpSetOpen = function (t) {
    S.go = true;
    if (window._bpCurView === 'settings' && st()) { S.go = false; bpSetTab(t); return; }
    window._bpSetSec = t; bpNav('settings');
    if (window._bpCurView === 'settings' && window.bpSetTab) bpSetTab(t);
  };
  var rt = 0;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { layout(st()); }, 60); });
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest && e.target.closest('[onclick],[data-view]'); if (!t) return;
    var oc = t.getAttribute('onclick') || '';
    if ((t.getAttribute('data-view') === 'settings' || /bpNav\(\s*'settings'\s*\)|bpMobile\.nav\('settings'\)/.test(oc)) && !/bpSetTab|_bpSetSec|bpSetOpen/.test(oc)) { S.list = true; setTimeout(function () { S.list = false; }, 0); }
  }, true);

  /* ---------- unsaved changes ---------- */
  var BOXES = '#set-sec-business input,#set-sec-business textarea,#set-sec-hours input,#set-sec-hours textarea,#set-oname,#set-ophone';
  function read() {
    var o = {}; if (!$('bpx-setfoot')) return o;
    document.querySelectorAll(BOXES).forEach(function (x) { if (x.id) o[x.id] = x.type === 'checkbox' ? x.checked : x.value; });
    return o;
  }
  function write(o) {
    Object.keys(o).forEach(function (id) { var x = $(id), m = /^hrs-(\w+)-o$/.exec(id); if (m && x && x.checked !== o[id]) { x.checked = o[id]; if (window.bpHrsToggle) bpHrsToggle(m[1]); } });
    Object.keys(o).forEach(function (id) { var x = $(id); if (x && x.type !== 'checkbox') x.value = o[id]; });
    if (window.bpAcctPaint) bpAcctPaint();
  }
  function same(a, b) { var k = Object.keys(a); return k.length === Object.keys(b).length && k.every(function (x) { return a[x] === b[x]; }); }
  function check() {
    if (!S.base || !$('bpx-setfoot')) return;
    S.cur = read(); S.dirty = !same(S.base, S.cur); foot();
  }
  window.bpSetCheck = check;
  function foot() {
    var f = $('bpx-setfoot'); if (!f) return;
    var s = st(), on = S.dirty && !(s && s.classList.contains('st-menu'));
    if (on === !f.hidden) return;
    clearTimeout(f._t);
    if (on) {
      f.hidden = false; f.style.display = '';
      if (!RM && f.animate) f.animate([{ opacity: 0, transform: 'translate3d(0,16px,0)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
    } else if (!RM && f.animate && f.offsetParent) {
      f.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0,12px,0)' }], { duration: 160, easing: 'ease-in', fill: 'forwards' }).onfinish = function (e) {
        if (!S.dirty) f.hidden = true; if (this.cancel) this.cancel();
      };
    } else f.hidden = true;
  }
  window.bpSetDiscard = function () {
    if (S.base) write(S.base);
    var m = $('bpx-setmsg'); if (m) m.textContent = '';
    S.cur = null; S.dirty = false; foot();
  };
  function saved() { S.base = read(); S.cur = null; S.dirty = false; }
  function wrapSave() {
    var o = window.bpSettingsSave; if (typeof o !== 'function' || o._sp) return;
    var w = function () {
      var r = o.apply(this, arguments);
      if (r && r.then) { saved(); r.then(function (ok) { setTimeout(foot, ok ? 900 : 2600); }, function () { setTimeout(foot, 2600); }); }
      return r;
    };
    w._sp = 1; window.bpSettingsSave = w;
  }
  /* leaving with something typed: ask, never lose it silently */
  function wrapNav() {
    var o = window.bpNav; if (typeof o !== 'function' || o._sp) return;
    var w = function (v) {
      var self = this, a = arguments;
      if (S.dirty && window._bpCurView === 'settings' && v !== 'settings' && $('bpx-setfoot') && window.bpModal) {
        bpModal('<h3>Save your changes?</h3><div class="bpx-sub">You changed something in Settings and haven’t saved it yet.</div>'
          + '<div class="row"><button type="button" class="bpx-btn ghost" id="st-lv-no">Don’t save</button><button type="button" class="bpx-btn" id="st-lv-yes">Save and leave</button></div>');
        $('st-lv-no').onclick = function () { S.dirty = false; S.cur = null; bpCloseModal(); o.apply(self, a); full(); };
        $('st-lv-yes').onclick = function () { bpCloseModal(); if (bpSettingsSave() === false) return; o.apply(self, a); full(); };
        return;
      }
      if (v === 'settings' && !(Date.now() - (window.__bpRedraw || 0) < 60 && window._bpCurView === 'settings' && st())) S.fresh = true;   /* a redraw keeps the page that's open */
      if (window.bpStartNote) bpStartNote(v);
      var r = o.apply(this, arguments); full(); return r;
    };
    for (var k in o) { try { w[k] = o[k]; } catch (e) {} }
    w._sp = 1; window.bpNav = w;
  }
  window.addEventListener('beforeunload', function (e) { if (S.dirty && window._bpCurView === 'settings') { e.preventDefault(); e.returnValue = ''; } });
  function hook() { wrapSave(); wrapNav(); }
  if (document.readyState === 'complete') hook(); else { hook(); window.addEventListener('load', hook); }
})();
