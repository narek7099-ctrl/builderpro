/* What people use (2026-12-25, owner: "add tracking to everything literally searches, homeowners portals,
   contractors portals, worker portals"). Shown in the Command Center under Activity.

   What is counted: which screen opened, which button was pressed (the button's own code name), that a search box was
   used, and how long the page was in front of someone. Never what anyone typed, a customer's name, a job, an address
   or a message. A visitor is a random id made on this device.

   Off on localhost and in automated browsers (unless ?track=1), and for anyone whose browser sends the
   Global Privacy Control signal. Database side: public.app_track(), which also works out who is signed in. */
(function () {
  'use strict';
  if (window.bpTrack) return;
  window.bpTrack = function () {};
  var SB = 'https://ttzwzouhiwdwamuimhpo.supabase.co';
  var ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR0end6b3VoaXdkd2FtdWltaHBvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMxMTc2NjgsImV4cCI6MjA5ODY5MzY2OH0.oVqdHZlZLWJd_8nkgPRA9VgAqY4ytg51N1mT3Hqekso';
  var forced = /[?&]track=1\b/.test(location.search);
  try { if (forced) sessionStorage.setItem('bpm_track', '1'); else forced = sessionStorage.getItem('bpm_track') === '1'; } catch (e) {}
  if (!forced && (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname) || navigator.webdriver || navigator.globalPrivacyControl)) return;
  var raw = window.fetch && window.fetch.bind(window); if (!raw) return;

  function rid() { var a = ''; for (var i = 0; i < 20; i++) a += 'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36)); return a; }
  function keep(st, k) { try { var v = window[st].getItem(k); if (!v) { v = rid(); window[st].setItem(k, v); } return v; } catch (e) { return rid(); } }
  /* the website keeps its ids the same way: wrapped or bare, only the letters and numbers count */
  function clean(v) { v = String(v).replace(/[^A-Za-z0-9_-]/g, ''); return v.length >= 8 ? v : rid(); }
  var vid = clean(keep('localStorage', 'bpm_vid')), sid = clean(keep('sessionStorage', 'bpm_sid'));
  var dev = /iPad|Tablet/i.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1) ? 'tablet' : /Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'phone' : 'desktop';
  function token() {
    try { var s = JSON.parse(localStorage.getItem('sb-ttzwzouhiwdwamuimhpo-auth-token') || 'null'); if (s && s.access_token && (!s.expires_at || s.expires_at > Date.now() / 1000 + 30)) return s.access_token; } catch (e) {}
    return '';
  }

  var APP = /^\/app(\.html)?$/.test(location.pathname), SIGNUP = /^\/signup(\.html)?$/.test(location.pathname);
  function area() { return SIGNUP ? 'signin' : !APP ? (/^site-(projects|account)/.test(cur || '') ? 'homeowner' : 'website') : /^#(home=|my|pros|find-a-pro)/i.test(location.hash) ? 'homeowner' : 'signin'; }
  function screen() {
    if (typeof window.BPT_SCREEN === 'function') return window.BPT_SCREEN();
    var h = location.hash, m;
    if (!APP) return 'site-' + (location.pathname.replace(/^\/|\.html$|\/$/g, '').split('/')[0] || 'home');
    if (/^#home=/i.test(h)) { m = /[&]tab=([a-z]+)/i.exec(h); return 'home-' + (m ? m[1] : 'overview'); }
    if (/^#my/i.test(h)) return /tab=account/.test(h) ? 'home-account' : 'home-my-projects';
    if (/^#(pros|find-a-pro)/i.test(h)) return 'home-find-a-pro';
    if (/^#(est|sign|inv|pay)=/i.test(h)) return '';
    return token() ? String(window._bpCurView || '') : 'signin-app';
  }

  var cur = null, q = [], timer = 0, at = area(), signed = !!token(), was = signed;
  function flush() {
    clearTimeout(timer); timer = 0;
    var e = q.splice(0, 40); if (!e.length) return;
    try {
      raw(SB + '/rest/v1/rpc/app_track', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + (token() || ANON) },
        body: JSON.stringify({ e: { a: at, v: vid, s: sid, d: dev, e: e } }) }).catch(function () {});
    } catch (x) {}
    if (q.length) flush();
  }
  function add(k, n, c) {
    var a = area(); if (a !== at) { flush(); at = a; }
    var x = { k: k }; if (n) x.n = String(n).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48); if (c) x.c = c;
    q.push(x);
    if (q.length >= 30) flush(); else if (!timer) timer = setTimeout(flush, 8000);
  }
  window.bpTrack = add;

  /* screens, and the time someone was really there: two minutes without a touch stops the clock */
  var secs = 0, active = Date.now();
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(function (t) { addEventListener(t, function () { active = Date.now(); }, { passive: true, capture: true }); });
  function spent() { if (secs >= 2) add('time', cur || '', secs); secs = 0; }
  function look() {
    if (document.visibilityState === 'hidden') return;
    if (Date.now() - active < 120000) secs++;
    if (secs >= 300) spent();
    var now = !!token();
    if (now !== was) { flush(); if (now && APP) { at = 'signin'; q.push({ k: 'done', n: 'signin-app' }); flush(); } was = now; }
    var s = ''; try { s = screen(); } catch (e) {}
    if (s && s !== cur) { var first = cur === null; spent(); cur = s; if (first) add('open', s); add('screen', s); }
  }
  setInterval(look, 1000); setTimeout(look, 300);

  /* buttons: the name in the code, such as new-estimate. The words on the button are never read: they can hold a name. */
  function nice(n) { return n.replace(/^(BPM\.|window\.)/, '').replace(/^(_?bp[x]?)(?=[A-Z])/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().replace(/[^a-z-]+/g, '-').replace(/^-|-$/g, ''); }
  var lastTap = '', lastAt = 0;
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest && ev.target.closest('[data-track],[onclick],button,a[href],[role=button]'); if (!el) return;
    var n = el.getAttribute('data-track') || '';
    if (!n) { var o = el.getAttribute('onclick') || '', re = /([A-Za-z_$][\w$.]*)\s*\(/g, m; while ((m = re.exec(o))) if (!/^(if|return|function|event\..*|.*preventDefault|.*stopPropagation|bpNav|bpGo|this\..*|document\..*|setTimeout|.*\.click)$/.test(m[1])) { n = nice(m[1]); break; } }
    if (!n && el.id && !/\d{2}|[0-9a-f]{8}/i.test(el.id)) n = nice(el.id);
    if (!n || n.length < 3 || (n === lastTap && Date.now() - lastAt < 1500)) return;
    lastTap = n; lastAt = Date.now(); add('tap', n);
  }, true);

  /* searches: that one happened and on which screen, not the words */
  var st = 0;
  document.addEventListener('input', function (ev) {
    var t = ev.target; if (!t || t.tagName !== 'INPUT') return;
    if (t.type !== 'search' && !/search|find/i.test((t.placeholder || '') + ' ' + (t.getAttribute('aria-label') || ''))) return;
    clearTimeout(st); st = setTimeout(function () { if (t.value.length > 1) add('search', cur || ''); }, 1500);
  }, true);

  addEventListener('pagehide', function () { spent(); flush(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { spent(); flush(); } else active = Date.now(); });
})();
