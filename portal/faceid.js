/* Face ID sign-in (owner, 2026-12-06: "yes build Face ID").
   Passkeys (WebAuthn) through Supabase Auth: the phone or computer keeps a key that only
   unlocks with the face, fingerprint or device PIN. Names follow the device: Face ID on an
   iPhone or iPad, Touch ID on a Mac, Windows Hello on Windows, "fingerprint or face" on
   Android. Email and password always stay as the way back in.

   Nothing shows until Supabase has passkeys switched on (Authentication > Passkeys);
   /auth/v1/settings says so ("passkeys_enabled"), so a button never leads to an error.
     - Sign-in screen: "Sign in with Face ID" once this device has turned it on.
     - Right after signing in with email: one prompt, "Sign in with Face ID next time?"
     - Settings > Your account: turn it on, see which devices have it, remove one. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ls = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} } };
  var F = window.bpFid = {};

  /* --------------------------------------------------------- what to call it --- */
  var ua = navigator.userAgent || '';
  var apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  F.name = apple ? 'Face ID' : /Macintosh/.test(ua) ? 'Touch ID' : /Windows/.test(ua) ? 'Windows Hello' : /Android/.test(ua) ? 'your fingerprint' : 'a passkey';
  F.short = apple ? 'Face ID' : /Macintosh/.test(ua) ? 'Touch ID' : /Windows/.test(ua) ? 'Windows Hello' : /Android/.test(ua) ? 'fingerprint' : 'passkey';
  var ICON = apple
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5c1.5 1.2 3.5 1.2 5 0"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v3M8.5 7.5A5 5 0 0 1 17 11v2a10 10 0 0 1-1 4.5M7 11a5 5 0 0 1 .2-1.5M7 13v1a9 9 0 0 0 1.5 5M12 4a7 7 0 0 1 7 7v1M5 12v-1a7 7 0 0 1 2-5M10 21a12 12 0 0 1-1-5v-5a3 3 0 0 1 6 0v3"/></svg>';
  F.icon = ICON;

  /* ------------------------------------------------------ is it available --- */
  F.supported = function () { return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext); };
  var _on = null;
  F.enabled = function () {
    if (_on !== null) return Promise.resolve(_on);
    try { var c = JSON.parse(sessionStorage.getItem('bpFidOnSrv') || 'null'); if (c && Date.now() - c.at < 10 * 60e3) { _on = !!c.on; return Promise.resolve(_on); } } catch (e) {}
    if (!window.BP_LIVE || !window.BP_URL) return Promise.resolve(false);
    return fetch(BP_URL + '/auth/v1/settings', { headers: { apikey: BP_ANON } }).then(function (r) { return r.json(); }).then(function (d) {
      _on = !!(d && d.passkeys_enabled);
      try { sessionStorage.setItem('bpFidOnSrv', JSON.stringify({ at: Date.now(), on: _on })); } catch (e) {}
      return _on;
    }).catch(function () { return false; });
  };
  var ready = function () { return F.supported() && window.BP_SB && BP_SB.auth && typeof BP_SB.auth.signInWithPasskey === 'function'; };
  F.here = function () { return ls.get('bpFidOn') === '1'; };    /* this device has a key */

  function friendly(e) {
    var m = String((e && (e.code || e.message)) || '');
    if (/NotAllowed|cancel|abort|timed out/i.test(m)) return '';     /* closed the prompt: say nothing */
    if (/credential_not_found/.test(m)) return F.name + ' isn’t set up for this account on this device anymore. Sign in with your email, then turn it on again.';
    if (/passkey_disabled/.test(m)) return F.name + ' sign-in is switched off right now. Sign in with your email.';
    if (/email_not_confirmed/.test(m)) return 'Confirm your email first, then try again.';
    if (/too_many_passkeys/.test(m)) return 'This account has too many devices with ' + F.short + '. Remove one in Settings, then try again.';
    if (/credential_exists/.test(m)) return 'This device already has ' + F.short + ' for your account.';
    return F.name + ' didn’t work this time. Sign in with your email instead.';
  }

  /* ----------------------------------------------------- the sign-in screen --- */
  function paint() {
    var start = $('lgStart'), eb = $('lgEmailBtn'); if (!start || !eb) return;
    var b = $('lgFidBtn');
    F.enabled().then(function (on) {
      var show = on && ready() && F.here();
      if (!show) { if (b) b.remove(); return; }
      if (!b) {
        b = document.createElement('button'); b.type = 'button'; b.id = 'lgFidBtn'; b.className = 'lg-pill lg-light lg-fid';
        b.innerHTML = ICON + '<span>Sign in with ' + esc(F.name) + '</span>';
        b.onclick = F.signIn;
        start.insertBefore(b, start.firstChild);
      }
      /* Face ID leads; email becomes the second, white button */
      eb.classList.remove('lg-light'); eb.classList.add('lg-dark');
    });
  }
  F.signIn = function () {
    var b = $('lgFidBtn'), msg = $('bpxAuthMsg');
    if (!ready()) return;
    if (b) { b.disabled = true; b.querySelector('span').textContent = 'Opening ' + F.name + '…'; }
    BP_SB.auth.signInWithPasskey().then(function (r) {
      if (r.error) throw r.error;
      var u = r.data && r.data.user;
      ls.set('bpLastMethod', 'email'); if (u && u.email) ls.set('bpLastEmail', String(u.email).toLowerCase());
      if (window.bpHaptic) bpHaptic('success');
      if (window.bpEnterPortal) bpEnterPortal(u && u.email);
    }).catch(function (e) {
      var t = friendly(e);
      if (/credential_not_found/.test(String((e && (e.code || e.message)) || ''))) { ls.set('bpFidOn', null); }
      if (t && msg) { msg.className = 'bpx-msg err'; msg.textContent = t; }
    }).then(function () { if (b && document.contains(b)) { b.disabled = false; b.querySelector('span').textContent = 'Sign in with ' + F.name; } paint(); });
  };

  /* ------------------------------------------------------- turn it on --- */
  F.turnOn = function (after) {
    if (!ready()) return Promise.resolve(false);
    return BP_SB.auth.registerPasskey().then(function (r) {
      if (r.error) throw r.error;
      ls.set('bpFidOn', '1'); ls.set('bpFidNo', null);
      if (window.bpHaptic) bpHaptic('success');
      if (window.bpToast) bpToast(F.name + ' is on. Next time, sign in with a glance.');
      if (after) after(true);
      return true;
    }).catch(function (e) {
      var m = String((e && (e.code || e.message)) || '');
      if (/credential_exists/.test(m)) { ls.set('bpFidOn', '1'); if (window.bpToast) bpToast(F.name + ' is already on for this device.'); if (after) after(true); return true; }
      var t = friendly(e); if (t && window.bpToast) bpToast(t);
      if (after) after(false);
      return false;
    });
  };

  /* one question right after an email sign-in, never again after "Not now" (until Settings) */
  function ask() {
    if ($('bpFidAsk') || F.here() || ls.get('bpFidNo') === '1') return;
    var role = (window.BP_TEAM || {}).role; if (role === 'homeowner') return;
    var el = document.createElement('div'); el.id = 'bpFidAsk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'bpFidAskT');
    el.innerHTML = '<div class="fa-bg"></div><div class="fa-card"><i class="fa-grab"></i>'
      + '<div class="fa-ic">' + ICON + '</div>'
      + '<h2 id="bpFidAskT">Sign in with ' + esc(F.name) + ' next time?</h2>'
      + '<p>No password to type. Your ' + (apple ? 'face' : 'fingerprint or PIN') + ' stays on this device; BuilderPro never sees it.</p>'
      + '<button type="button" class="fa-go">Turn on ' + esc(F.name) + '</button>'
      + '<button type="button" class="fa-no">Not now</button></div>';
    var close = function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 200); };
    el.querySelector('.fa-bg').onclick = function () { ls.set('bpFidNo', '1'); close(); };
    el.querySelector('.fa-no').onclick = function () { ls.set('bpFidNo', '1'); close(); };
    el.querySelector('.fa-go').onclick = function () {
      var g = el.querySelector('.fa-go'); g.disabled = true; g.textContent = 'Waiting for ' + F.name + '…';
      F.turnOn(function (ok) { if (ok) close(); else { g.disabled = false; g.textContent = 'Turn on ' + F.name; } });
    };
    (document.getElementById('bpx') || document.body).appendChild(el);
  }
  /* after a sign-in with email and password: wait for the app to open, then ask once */
  function hookAuth() {
    var o = window.bpDoAuth; if (typeof o !== 'function' || o._fid) return !!(o && o._fid);
    var w = function () {
      try { sessionStorage.setItem('bpFidAskNext', '1'); } catch (e) {}
      return o.apply(this, arguments);
    };
    w._fid = 1; window.bpDoAuth = w;
    return true;
  }
  function maybeAsk() {
    var want = false; try { want = sessionStorage.getItem('bpFidAskNext') === '1'; } catch (e) {}
    if (!want) return;
    var app = $('bpxApp'); if (!app || !app.classList.contains('on')) return;
    try { sessionStorage.removeItem('bpFidAskNext'); } catch (e) {}
    F.enabled().then(function (on) { if (on && ready()) setTimeout(ask, 1200); });
  }

  /* ------------------------------------------- Settings > Security row --- */
  function secRow() {
    var slot = $('bpFidSlot'); if (!slot || slot.querySelector('#bpFidRow')) return;   /* Settings > Your account */
    var row = document.createElement('div'); row.className = 'st-row'; row.id = 'bpFidRow';
    row.innerHTML = '<div class="st-row-t"><b>Sign in with ' + esc(F.name) + '</b><p id="bpFidSub">Checking…</p></div><div class="st-row-c" id="bpFidCtl"></div>';
    row.hidden = true; row.style.display = 'none'; slot.appendChild(row);   /* no "coming soon" row: it shows once it can be used */
    F.enabled().then(function (on) {
      var sub = $('bpFidSub'), ctl = $('bpFidCtl'); if (!sub || !ctl) return;
      if (!on) return;
      row.hidden = false; row.style.display = '';
      if (!ready()) { sub.textContent = 'This browser can’t use ' + F.name + '. Try Safari on iPhone or Chrome.'; return; }
      sub.textContent = 'Skip the password: sign in with ' + F.name + ' on this device. Your email and password still work.';
      var list = document.createElement('div'); list.className = 'fid-list';
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'bpx-btn'; btn.style.cssText = 'width:auto;padding:10px 18px';
      btn.textContent = F.here() ? 'Set up again' : 'Turn on ' + F.name; if (F.here()) btn.classList.add('ghost');
      btn.onclick = function () { btn.disabled = true; F.turnOn(function () { btn.disabled = false; if (F.here()) { btn.textContent = 'Set up again'; btn.classList.add('ghost'); } draw(); }); };
      ctl.appendChild(list); ctl.appendChild(btn);
      function draw() {
        if (!BP_SB.auth.passkey || !BP_SB.auth.passkey.list) return;
        BP_SB.auth.passkey.list().then(function (r) {
          var ks = (r && r.data) || [];
          list.innerHTML = ks.length ? ks.map(function (k) {
            var when = k.last_used_at ? 'last used ' + new Date(k.last_used_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'added ' + new Date(k.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            return '<div class="fid-k"><span>' + ICON + '</span><b>' + esc(k.friendly_name || 'This device') + '</b><small>' + esc(when) + '</small><button type="button" data-id="' + esc(k.id) + '" aria-label="Remove">Remove</button></div>';
          }).join('') : '';
          Array.prototype.forEach.call(list.querySelectorAll('button[data-id]'), function (x) {
            x.onclick = function () {
              if (!confirm('Remove ' + F.short + ' sign-in from this device? You can still sign in with your email.')) return;
              BP_SB.auth.passkey.delete({ passkeyId: x.getAttribute('data-id') }).then(function () { if (ks.length <= 1) ls.set('bpFidOn', null); draw(); });
            };
          });
        });
      }
      draw();
    });
  }

  /* ------------------------------------------------------------ styles --- */
  var css = document.createElement('style'); css.id = 'bpFidCss';
  css.textContent = [
    '#bpxLogin.lg .lg-fid svg,#bpFidAsk .fa-ic svg,.fid-k span svg{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '#bpxLogin.lg .lg-fid svg{width:22px!important;height:22px!important}',
    '#bpFidAsk{position:fixed;inset:0;z-index:3000;display:flex;align-items:flex-end;justify-content:center}',
    '#bpFidAsk .fa-bg{position:absolute;inset:0;background:rgba(31,33,37,.45);animation:faFade .2s ease both}',
    '#bpFidAsk .fa-card{position:relative;width:100%;max-width:440px;background:#fff;border-radius:22px 22px 0 0;padding:26px 22px calc(18px + env(safe-area-inset-bottom,0px));text-align:center;color:#1F2125;font-family:var(--sans,inherit);animation:faUp .34s cubic-bezier(.2,.8,.2,1) both}',
    '@media (min-width:700px){#bpFidAsk{align-items:center}#bpFidAsk .fa-card{border-radius:22px;box-shadow:0 24px 60px rgba(31,33,37,.25)}#bpFidAsk .fa-grab{display:none}}',
    '#bpFidAsk .fa-grab{position:absolute;top:9px;left:50%;width:38px;height:5px;margin-left:-19px;border-radius:99px;background:#CAD3DE}',
    '#bpFidAsk .fa-ic{width:72px;height:72px;margin:6px auto 14px;border-radius:20px;display:grid;place-items:center;background:#E4F6EF;color:#0F8A6C}',
    '#bpFidAsk .fa-ic svg{width:40px;height:40px}',
    '#bpFidAsk h2{margin:0 0 8px;font-size:22px;font-weight:700;letter-spacing:-.02em;color:#1F2125}',
    '#bpFidAsk p{margin:0 auto 20px;max-width:320px;font-size:15px;line-height:1.45;color:#6E7380}',
    '#bpFidAsk button{display:block;width:100%;min-height:52px;border:0;border-radius:999px;font:650 16px/1 var(--sans,inherit);cursor:pointer}',
    '#bpFidAsk .fa-go{background:#16C79A;color:#1F2125;margin-bottom:8px}',
    '#bpFidAsk .fa-go:disabled{opacity:.7}',
    '#bpFidAsk .fa-no{background:transparent;color:#4A5060}',
    '#bpFidAsk.out .fa-card{transform:translateY(100%);transition:transform .2s}#bpFidAsk.out .fa-bg{opacity:0;transition:opacity .2s}',
    '#bpx.bpx-dark #bpFidAsk .fa-card{background:#24272B;color:#EEF1F6}#bpx.bpx-dark #bpFidAsk h2{color:#EEF1F6}#bpx.bpx-dark #bpFidAsk p{color:#A9B1C0}#bpx.bpx-dark #bpFidAsk .fa-ic{background:rgba(22,199,154,.16);color:#3FD9B0}#bpx.bpx-dark #bpFidAsk .fa-no{color:#C9CED8}',
    '@keyframes faUp{from{transform:translateY(100%)}to{transform:none}}@keyframes faFade{from{opacity:0}to{opacity:1}}',
    '@media (prefers-reduced-motion:reduce){#bpFidAsk .fa-card,#bpFidAsk .fa-bg{animation:none}}',
    '.fid-list{display:flex;flex-direction:column;gap:8px;margin:0 0 10px;width:100%;max-width:420px}',
    '.fid-k{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:var(--soft,#EEF1F6)}',
    '.fid-k span{display:grid;place-items:center;width:30px;height:30px;color:#0F8A6C}.fid-k span svg{width:22px;height:22px}',
    '.fid-k b{font-size:14px;font-weight:600}.fid-k small{flex:1;color:var(--mu,#6E7380);font-size:12.5px}',
    '.fid-k button{border:0;background:none;color:#B54A3C;font:600 13px/1 var(--sans,inherit);cursor:pointer;padding:6px}'
  ].join('\n');
  (document.head || document.documentElement).appendChild(css);

  /* ------------------------------------------------------------- hooks --- */
  function boot() {
    hookAuth(); paint();
    var x = $('bpx');
    if (x && window.MutationObserver) {
      var t = 0;
      new MutationObserver(function () { clearTimeout(t); t = setTimeout(function () { maybeAsk(); secRow(); }, 60); }).observe(x, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    }
    maybeAsk();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.addEventListener('pageshow', paint);
})();
