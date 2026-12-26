/* Settings > Private info (owner, 2026-12-26: "something in settings that has their personal info that's locked and
   no one can see without a code"). Every login has their own, with their own 6-digit code.
   The server keeps it locked (rpc private_info): nothing comes to this device until the code is right, wrong codes are
   counted there, and it is never kept on the device (portal/offline.js skips it). Once open it locks again when you
   leave the page, after 3 quiet minutes, or a minute after switching away. Saves as you type. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var F = [['About you', [['name', 'Full legal name', 'text', 'First, middle and last'], ['born', 'Date of birth', 'date', ''], ['phone', 'Personal phone', 'tel', '(555) 555-5555'], ['email', 'Personal email', 'email', 'you@email.com'], ['address', 'Home address', 'text', 'Street, city, state, ZIP']]],
    ['Emergency contact', [['em_name', 'Name', 'text', 'Who to call'], ['em_rel', 'Relationship', 'text', 'Spouse, parent, friend'], ['em_phone', 'Phone', 'tel', '(555) 555-5555']]],
    ['Private notes', [['notes', 'Notes', 'area', 'Anything you want to keep to yourself']]]];
  var S = {}, demo = {};
  function clear(step) { clearTimeout(S.t); clearInterval(S.w); S = { step: step || 'load', who: window._bpEmail || '', at: Date.now() }; }
  clear();

  function api(what, more) {
    if (!window.BP_LIVE) return Promise.resolve(sample(what, more || {}));   /* the sample app: in memory only */
    return Promise.resolve(BP_SB.rpc('private_info', Object.assign({ p_do: what }, more || {}))).then(function (r) { return r && !r.error && r.data && typeof r.data === 'object' ? r.data : { ok: false, error: 'net' }; }, function () { return { ok: false, error: 'net' }; });
  }
  function sample(w, a) {
    if (w === 'status') return { ok: true, set: !!demo.c, wait: 0 };
    if (w === 'create') { demo = { c: a.p_code, d: {} }; return { ok: true, data: {} }; }
    if (w === 'reset') { demo = {}; return { ok: true }; }
    if (a.p_code !== demo.c) return { ok: false, error: 'wrong', left: 4 };
    if (w === 'save') demo.d = a.p_data; if (w === 'change') demo.c = a.p_new;
    return { ok: true, data: demo.d };
  }
  function mins(s) { var m = Math.ceil(s / 60); return m < 60 ? m + (m === 1 ? ' minute' : ' minutes') : Math.ceil(m / 60) + (Math.ceil(m / 60) === 1 ? ' hour' : ' hours'); }
  function says(r) {
    return { wrong: 'That’s not the code. ' + (r.left === 1 ? 'One more try' : r.left + ' more tries') + ' before it locks for a while.', easy: 'That one is too easy to guess. Pick another.', six: 'The code is 6 numbers.', signin: 'Sign in again, then come back here.',
      net: 'Couldn’t reach BuilderPro. Check your signal and try again.' }[r.error] || 'Something went wrong. Try again.';
  }

  /* ---------- the page ---------- */
  var T = { make: ['Pick a 6-digit code', 'You’ll type it each time you open this page. Use one your team wouldn’t guess.'], again: ['Type it once more', 'So we know it’s the one you meant.'],
    locked: ['Your private info is locked', 'Type your 6-digit code to open it.'], old: ['Type your code now', 'Then you’ll pick a new one.'] };
  function pad(k) {
    return '<div class="pi-lock"><div class="pi-ic"><span class="ms">lock</span></div><h3>' + T[k][0] + '</h3><p>' + T[k][1] + '</p>'
      + '<label class="pi-code" id="pi-code"><input id="pi-in" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" data-1p-ignore data-lpignore="true" aria-label="6-digit code" aria-describedby="pi-msg"><span aria-hidden="true">' + '<i></i>'.repeat(6) + '</span></label>'
      + '<div class="pi-msg" id="pi-msg" role="status">' + esc(S.msg || '') + '</div>'
      + (k === 'locked' ? '<button type="button" class="pi-link" data-pi="forgot">Forgot your code?</button>' : k === 'make' && !S.old ? '' : '<button type="button" class="pi-link" data-pi="back">' + (k === 'again' ? 'Pick a different code' : 'Cancel') + '</button>') + '</div>';
  }
  function html() {
    var s = S.step;
    if (s === 'load') return '<div class="pi-lock"><div class="pi-ic"><span class="ms">lock</span></div><p>Checking…</p></div>';
    if (s === 'net') return '<div class="pi-lock"><div class="pi-ic"><span class="ms">lock</span></div><h3>Can’t open this right now</h3><p>It needs a signal, because nothing here is kept on your device.</p><button type="button" class="bpx-btn" data-pi="retry">Try again</button></div>';
    if (s === 'wait') return '<div class="pi-lock"><div class="pi-ic"><span class="ms">lock</span></div><h3>Too many wrong tries</h3><p>Try again in <b id="pi-wait">' + mins(S.wait) + '</b>. Your info is safe.</p></div>';
    if (s === 'forgot') return '<div class="pi-lock"><div class="pi-ic"><span class="ms">lock</span></div><h3>Start over with a new code</h3><p>Nobody can look up your code, so <b>what you saved here will be erased</b>. Type the password you sign in with to go ahead.</p>'
      + '<form id="pi-form"><input type="password" id="pi-pw" autocomplete="current-password" placeholder="Your password" aria-label="Your password"><div class="pi-msg" id="pi-msg" role="status"></div><div class="pi-two"><button type="button" class="bpx-btn ghost" data-pi="back">Cancel</button><button type="submit" class="bpx-btn" id="pi-go">Erase and start over</button></div></form></div>';
    if (s === 'open') return '<div class="pi-bar"><span class="pi-ok"><span class="ms">lock_open</span><b>Open</b><small id="pi-saved">Saves as you type</small></span><button type="button" class="bpx-btn" data-pi="lock"><span class="ms">lock</span>Lock now</button></div>'
      + F.map(function (g) {
        return '<div class="ac-h">' + g[0] + '</div><div class="st-card">' + g[1].map(function (f) {
          var at = ' id="pi-' + f[0] + '" data-k="' + f[0] + '" autocomplete="off" placeholder="' + esc(f[3]) + '" maxlength="' + (f[2] === 'area' ? 4000 : 200) + '"';
          return '<div class="st-row' + (f[2] === 'area' ? ' pi-area' : '') + '"><div class="st-row-t"><label for="pi-' + f[0] + '"><b>' + f[1] + '</b></label>' + (f[2] === 'area' ? '<p>Please don’t put Social Security, card or bank numbers here.</p>' : '') + '</div><div class="st-row-c">'
            + (f[2] === 'area' ? '<textarea rows="4"' + at + '>' + esc(S.data[f[0]]) + '</textarea>' : '<input type="' + f[2] + '"' + at + ' value="' + esc(S.data[f[0]]) + '">') + '</div></div>';
        }).join('') + '</div>';
      }).join('') + '<div class="pi-foot"><span>Locks by itself when you leave this page.</span><button type="button" class="pi-link" data-pi="change">Change code</button></div>';
    return pad(s);
  }
  function draw(anim) {
    var h = $('pi-host'); if (!h) return;
    h.innerHTML = html(); h.classList.remove('pi-veil');
    if (anim && h.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) h.animate([{ opacity: 0, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' });
    var i = $('pi-in') || $('pi-pw'); if (i && h.offsetParent) try { i.focus({ preventScroll: true }); } catch (e) {}
  }
  function go(step, msg) { S.step = step; S.msg = msg || ''; S.busy = false; draw(true); }
  function hold(sec) { S.wait = sec || 900; go('wait'); var end = Date.now() + S.wait * 1000; clearInterval(S.w); S.w = setInterval(function () { var l = (end - Date.now()) / 1000, e = $('pi-wait'); if (l <= 0) { clearInterval(S.w); go('locked'); } else if (e) e.textContent = mins(l); }, 5000); }
  function bad(r) {
    if (r.error === 'wait') return hold(r.wait);
    if (r.error === 'none' || r.error === 'exists') { clear(); return load(); }
    S.busy = false; var c = $('pi-code'), i = $('pi-in'), m = $('pi-msg'); if (m) m.textContent = says(r);
    if (i) { i.disabled = false; i.value = ''; dots(); i.focus(); }
    if (c) { c.classList.remove('no'); void c.offsetWidth; c.classList.add('no'); }
  }
  function dots() { var i = $('pi-in'), c = $('pi-code'); if (!i || !c) return; c.querySelectorAll('i').forEach(function (d, n) { d.className = n < i.value.length ? 'on' : n === i.value.length ? 'at' : ''; }); }
  function load() {
    var me = S; draw();
    api('status').then(function (r) { if (S !== me || S.step !== 'load') return; if (!r.ok) return go('net'); if (r.set && r.wait > 0) return hold(r.wait); go(r.set ? 'locked' : 'make'); });
  }
  function typed(code) {
    var s = S.step, me = S, i = $('pi-in');
    if (s === 'make') { if (/^(\d)\1{5}$/.test(code) || /^(123456|654321|012345|123123|121212)$/.test(code)) return bad({ error: 'easy' }); S.fresh = code; return go('again'); }
    if (s === 'again' && code !== S.fresh) { S.fresh = ''; go('make', 'Those didn’t match. Pick your code again.'); return; }
    S.busy = true; if (i) i.disabled = true;
    var done = function (r) {
      if (S !== me) return; if (!r.ok) { if (s === 'again' && r.error !== 'wait') { S.busy = false; return go('make', says(r)); } return bad(r); }
      if (s === 'old') { S.old = code; return go('make'); }
      if (s === 'again' && S.old && window.bpToast) bpToast('Your code is changed.', 'success');
      S.code = code; S.data = r.data || {}; S.old = S.fresh = ''; S.at = Date.now(); go('open');
    };
    if (s === 'again') return api(S.old ? 'change' : 'create', S.old ? { p_code: S.old, p_new: code } : { p_code: code }).then(done);
    api('open', { p_code: code }).then(done);
  }
  /* ---------- saving ---------- */
  function save() {
    clearTimeout(S.t); if (!S.dirty || !S.code) return Promise.resolve(true);
    var me = S, say = function (t) { var e = $('pi-saved'); if (e && S === me) e.textContent = t; }; S.dirty = false; say('Saving…');
    /* one save at a time, in the order typed */
    me.q = (me.q || Promise.resolve()).then(function () { return api('save', { p_code: me.code, p_data: Object.assign({}, me.data) }); }).then(function (r) {
      if (r.ok) { if (!me.dirty) say('Saved'); return true; }
      if (r.error !== 'net') { if (S === me) { clear(); if (window.bpToast) bpToast('Your last change didn’t save. Open Private info again.', 'error'); load(); } return true; }   /* the code changed on another device: don't keep guessing */
      me.dirty = true; say('Not saved yet. Check your signal.'); if (S === me) { clearTimeout(me.t); me.t = setTimeout(save, 6000); } return false;
    });
    return me.q;
  }
  function lock() {
    if (S.step === 'open') {
      if (!S.dirty && !S.q) { clear('locked'); return draw(true); }
      var me = S; if (me.leaving) return; me.leaving = true; var h = $('pi-host'); if (h) h.classList.add('pi-veil');
      var end = function (ok) { if (!ok && window.bpToast) bpToast('Your last change to Private info didn’t save. There was no signal.', 'error'); if (S === me) { clear('locked'); draw(true); } };
      return save().then(function (ok) { return me.q ? me.q.then(end) : end(ok); });
    }
    if (S.step !== 'load') { clear(); if ($('pi-host')) load(); }
  }
  /* ---------- taps and keys ---------- */
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t || !t.closest || !t.closest('#pi-host')) return; S.at = Date.now();
    if (t.id === 'pi-in') { t.value = t.value.replace(/\D/g, '').slice(0, 6); dots(); if (t.value.length === 6 && !S.busy) typed(t.value); return; }
    var k = t.getAttribute('data-k'); if (!k || S.step !== 'open') return;
    S.data[k] = t.value; S.dirty = true; clearTimeout(S.t); S.t = setTimeout(save, 800);
  });
  document.addEventListener('focusin', function (e) { if (e.target && e.target.id === 'pi-in') dots(); });
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest && e.target.closest('#pi-host [data-pi]'); if (!t) return; S.at = Date.now();
    var a = t.getAttribute('data-pi');
    if (a === 'lock') lock(); else if (a === 'forgot') go('forgot'); else if (a === 'retry') { clear(); load(); }
    else if (a === 'change') save().then(function (ok) { if (ok) { clear('old'); draw(true); } });
    else if (a === 'back') { if (S.step === 'again') { S.fresh = ''; go('make'); } else { clear(); load(); } }
  });
  document.addEventListener('submit', function (e) {
    if (!e.target || e.target.id !== 'pi-form') return; e.preventDefault();
    var p = $('pi-pw').value, m = $('pi-msg'), b = $('pi-go'), me = S; if (!p) { m.textContent = 'Type your password first.'; return; }
    b.disabled = true; m.textContent = '';
    api('reset', { p_password: p }).then(function (r) { if (S !== me) return; if (r.ok) { clear('make'); return draw(true); } if (r.error === 'wait') return hold(r.wait); b.disabled = false; m.textContent = r.error === 'wrong' ? 'That’s not your password.' : says(r); });
  });
  /* ---------- locking itself ---------- */
  setInterval(function () {
    if (S.step === 'load' || S.leaving) return; var h = $('pi-host');
    if (!h || !h.offsetParent || (S.who && S.who !== (window._bpEmail || ''))) { if (S.step === 'open') lock(); else if (!h || !h.offsetParent) clear(); return; }
    if (S.step === 'open' && Date.now() - S.at > 180000) lock();
  }, 1000);
  document.addEventListener('visibilitychange', function () {
    if (S.step !== 'open') return; var h = $('pi-host');
    if (document.hidden) { S.gone = Date.now(); save(); if (h) h.classList.add('pi-veil'); }
    else if (Date.now() - (S.gone || 0) > 60000) lock(); else if (h) h.classList.remove('pi-veil');
  });
  ['pointerdown', 'keydown'].forEach(function (n) { document.addEventListener(n, function () { S.at = Date.now(); }, { passive: true, capture: true }); });

  /* app.html and portal/setmore.js: the page is showing */
  window.bpPrivShow = function () {
    if (!$('pi-host')) return;
    if (S.who !== (window._bpEmail || '')) clear();
    if (S.step === 'load' || S.step === 'net') { clear(); load(); } else draw();   /* Settings redraws itself: same place */
  };
})();
