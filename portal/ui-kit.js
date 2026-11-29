/* ==================================================================
   UI kit for the portal (pairs with theme-hl.css)

   bpProgress.start() / .done()   slim 2px bar across the top
   bpToast(msg, type)             small toast, bottom right.
                                  type: 'success' | 'error' | 'warning' | 'info'
   bpSkel(kind, n)                skeleton HTML: 'table' | 'list' | 'panel' | 'cards'
   bpBtnBusy(btn, on)             spinner inside a button, disabled while on

   bpSpin() (the old center spinner) now drives the progress bar, so every
   view that already calls it gets the new loading feedback for free.
   ================================================================== */
(function () {
  'use strict';

  /* ---------- top progress bar ---------- */
  var bar, val = 0, trickle = null, hideT = null;
  function el() {
    if (!bar) { bar = document.createElement('div'); bar.id = 'hlBar'; document.body.appendChild(bar); }
    return bar;
  }
  function set(n) { val = Math.max(0, Math.min(1, n)); el().style.width = (val * 100) + '%'; }
  var P = {
    start: function () {
      clearTimeout(hideT); clearInterval(trickle);
      var b = el(); b.style.transition = 'none'; set(0); void b.offsetWidth; b.style.transition = '';
      b.classList.add('on'); set(0.25);
      trickle = setInterval(function () { if (val < 0.9) set(val + (0.9 - val) * 0.12); }, 120);
    },
    done: function () {
      if (!bar || !bar.classList.contains('on')) return;
      clearInterval(trickle); set(1);
      hideT = setTimeout(function () { bar.classList.remove('on'); hideT = setTimeout(function () { set(0); }, 200); }, 180);
    }
  };
  window.bpProgress = P;

  /* the old spinner becomes the bar */
  var spinT = null;
  window.bpSpin = function (on) {
    clearTimeout(spinT);
    if (on === false) { P.done(); return; }
    P.start();
    spinT = setTimeout(P.done, 450);
  };

  /* ---------- toasts ---------- */
  function host() {
    var h = document.getElementById('hlToasts');
    if (!h) { h = document.createElement('div'); h.id = 'hlToasts'; h.setAttribute('role', 'status'); h.setAttribute('aria-live', 'polite'); document.body.appendChild(h); }
    var px = document.getElementById('bpx');
    h.classList.toggle('dark', !!(px && px.classList.contains('bpx-dark')));
    return h;
  }
  /* Deleted · Undo (2026-11-29): the delete happens on screen at once, and for a few seconds a toast
     offers to take it back. commit() runs when the time is up (or the page is left); undo() puts it
     back. Used instead of "Are you sure?" on everyday deletes. */
  window.bpUndo = function (msg, commit, undo, ms) {
    ms = ms || 5000;
    var settled = false, t = window.bpToast(msg, 'success', { action: 'Undo', ms: ms, onAction: function () {
      if (settled) return; settled = true; clearTimeout(timer); window.removeEventListener('pagehide', now);
      try { undo && undo(); } catch (e) {} window.bpToast('Restored.', 'success');
    } });
    function now() { if (settled) return; settled = true; clearTimeout(timer); window.removeEventListener('pagehide', now); try { commit && commit(); } catch (e) {} }
    var timer = setTimeout(now, ms);
    window.addEventListener('pagehide', now);
    return t;
  };
  window.bpToast = function (msg, type, opt) {
    type = type || (/^(could ?n|couldn|not |error|failed|something went wrong|network)/i.test(String(msg)) ? 'error' : 'success');
    var h = host(), t = document.createElement('div');
    t.className = 'hl-toast ' + type;
    if (type === 'error') t.setAttribute('role', 'alert');
    var i = document.createElement('i'), s = document.createElement('span'), x = document.createElement('button');
    s.textContent = String(msg == null ? '' : msg);
    x.type = 'button'; x.setAttribute('aria-label', 'Dismiss'); x.textContent = '×';
    t.appendChild(i); t.appendChild(s);
    if (opt && opt.action) {
      var a = document.createElement('button'); a.type = 'button'; a.className = 'hl-toast-act'; a.textContent = opt.action;
      a.onclick = function () { if (opt.onAction) opt.onAction(); close(); };
      t.appendChild(a);
      var bar = document.createElement('b'); bar.className = 'hl-toast-bar'; bar.style.animationDuration = (opt.ms || 5000) + 'ms'; t.appendChild(bar);
    }
    t.appendChild(x);
    h.appendChild(t);
    while (h.children.length > 4) h.removeChild(h.firstChild);
    var gone = false;
    function close() { if (gone) return; gone = true; t.classList.add('out'); setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 160); }
    x.onclick = close;
    setTimeout(close, opt && opt.ms ? opt.ms : type === 'error' ? 6000 : 3500);
    return t;
  };

  /* ---------- skeletons ---------- */
  function line(w, h) { return '<span class="hl-skel" style="width:' + w + ';' + (h ? 'height:' + h + 'px;' : '') + 'margin:0"></span>'; }
  window.bpSkel = function (kind, n) {
    n = n || 5; var i, h = '';
    if (kind === 'table') {
      for (i = 0; i < n; i++) h += '<div class="hl-skel-row">' + line('22%') + line('16%') + line('28%') + line('12%') + '</div>';
      return '<div class="hl-skel-card" style="padding:4px 20px" aria-busy="true" aria-label="Loading">' + h + '</div>';
    }
    if (kind === 'list') {
      for (i = 0; i < n; i++) h += '<div class="hl-skel-row" style="padding:0 16px">' + '<span class="hl-skel" style="width:32px;height:32px;border-radius:50%;margin:0;flex:0 0 32px"></span>'
        + '<div style="flex:1">' + line((60 - i * 5 % 25) + '%') + '<div style="height:6px"></div>' + line('40%', 10) + '</div></div>';
      return '<div aria-busy="true" aria-label="Loading">' + h + '</div>';
    }
    if (kind === 'cards') {
      for (i = 0; i < n; i++) h += '<div class="hl-skel-card">' + line('40%') + '<div style="height:12px"></div>' + line('60%', 24) + '</div>';
      return '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px" aria-busy="true" aria-label="Loading">' + h + '</div>';
    }
    return '<div class="hl-skel-card" aria-busy="true" aria-label="Loading">' + line('35%', 16) + '<div style="height:16px"></div>' + line('100%') + '<div style="height:10px"></div>' + line('80%') + '<div style="height:10px"></div>' + line('60%') + '</div>';
  };

  /* ---------- button busy state ---------- */
  window.bpBtnBusy = function (btn, on) {
    if (!btn) return;
    if (on === false) { btn.classList.remove('hl-busy'); btn.disabled = !!btn._hlWas; btn.removeAttribute('aria-busy'); return; }
    btn._hlWas = btn.disabled; btn.classList.add('hl-busy'); btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  };
})();

/* ==================================================================
   In-app "Are you sure?" instead of the browser's gray box.
   Every confirm() in the portal comes from a tap. The first call shows
   this dialog and answers "no", so nothing happens yet; "Yes" taps the
   same button again and that one call answers "yes". Anything not
   started by a recent tap keeps the browser's own box.
   ================================================================== */
(function () {
  'use strict';
  var native = window.confirm.bind(window), last = null, pass = null;
  document.addEventListener('click', function (e) { last = { el: e.target, t: Date.now() }; }, true);
  function css() {
    if (document.getElementById('bpCfCss')) return;
    var s = document.createElement('style'); s.id = 'bpCfCss';
    s.textContent = '.bp-cf{position:fixed;inset:0;z-index:99990;display:flex;align-items:flex-end;justify-content:center;font-family:Inter,system-ui,sans-serif}'
      + '.bp-cf-bg{position:absolute;inset:0;background:rgba(16,24,40,.55)}'
      + '.bp-cf-box{position:relative;width:100%;max-width:440px;margin:0 12px 16px;background:#fff;border-radius:22px;padding:22px 20px 18px;box-shadow:0 20px 50px rgba(16,24,40,.3);animation:bpCfIn .16s ease-out}'
      + '@media(min-width:760px){.bp-cf{align-items:center}.bp-cf-box{margin:0 16px}}'
      + '@keyframes bpCfIn{from{transform:translateY(16px);opacity:.5}to{transform:none;opacity:1}}'
      + '.bp-cf-box p{margin:0 0 18px;font-size:16px;line-height:1.45;color:#101828;white-space:pre-line}'
      + '.bp-cf-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}'
      + '.bp-cf-row button{min-height:52px;border-radius:14px;font:600 16px/1 Inter,system-ui,sans-serif;cursor:pointer}'
      + '.bp-cf-no{background:#fff;border:1px solid #D0D5DD;color:#101828}'
      + '.bp-cf-yes{background:#2457D6;border:0;color:#fff}.bp-cf-yes.bad{background:#0970F7}'
      + '.bpx-dark .bp-cf-box{background:#161B26}.bpx-dark .bp-cf-box p{color:#F2F4F7}.bpx-dark .bp-cf-no{background:#1A202C;border-color:#344054;color:#F2F4F7}';
    document.head.appendChild(s);
  }
  window.confirm = function (msg) {
    msg = String(msg == null ? '' : msg);
    if (pass && pass.msg === msg) { pass = null; return true; }
    var src = last && Date.now() - last.t < 4000 && last.el && last.el.isConnected ? last.el : null;
    if (!src) return native(msg);
    var btn = src.closest ? (src.closest('button,a,[onclick],label,input') || src) : src;
    css();
    var old = document.getElementById('bpCf'); if (old) old.remove();
    var bad = /delete|remove|cancel|void|disconnect|discard|clear|stop|archive/i.test(msg);
    var el = document.createElement('div'); el.id = 'bpCf'; el.className = 'bp-cf'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = '<div class="bp-cf-bg"></div><div class="bp-cf-box"><p></p><div class="bp-cf-row"><button type="button" class="bp-cf-no">Cancel</button><button type="button" class="bp-cf-yes' + (bad ? ' bad' : '') + '">' + (bad ? 'Yes, do it' : 'Yes') + '</button></div></div>';
    el.querySelector('p').textContent = msg;
    var host = document.getElementById('bpx') && document.getElementById('bpx').classList.contains('bpx-dark') ? document.getElementById('bpx') : document.body;
    host.appendChild(el);
    var close = function () { el.remove(); };
    el.querySelector('.bp-cf-bg').onclick = close;
    el.querySelector('.bp-cf-no').onclick = close;
    el.querySelector('.bp-cf-yes').onclick = function () {
      close();
      pass = { msg: msg };
      try { btn.click(); } catch (e) {}
      setTimeout(function () { if (pass && pass.msg === msg) pass = null; }, 3000);
    };
    setTimeout(function () { var y = el.querySelector('.bp-cf-yes'); if (y) y.focus(); }, 30);
    return false;
  };
})();

/* ==================================================================
   Save buttons that answer (2026-11-29). Click Save (or Send, Publish,
   Update…) and, while what it started is still talking to the server, the
   button shows a spinner; when it is done it shows a check for a moment,
   then goes back to its label. Works for every such button in the app at
   once: it watches the requests that start right after the click, so no
   screen needs its own code. A failed request just puts the label back.
   ================================================================== */
(function () {
  'use strict';
  if (window._bpSaveMorph) return; window._bpSaveMorph = 1;
  var WORD = /^\s*(save|save changes|save draft|save signature|save pricing|save prices|publish|update|send|send invoice|send estimate|confirm and send|add|create)\b/i;
  var cur = null, pending = 0, failed = false, armT = 0;
  var of = window.fetch;
  if (typeof of === 'function') {
    window.fetch = function () {
      var mine = cur && Date.now() - cur.at < 700;
      if (mine) { pending++; busy(cur.btn); }
      var p = of.apply(this, arguments);
      if (mine) {
        var b = cur;
        p.then(function (r) { if (r && r.status >= 400) failed = true; }, function () { failed = true; })
          .then(function () { pending = Math.max(0, pending - 1); if (!pending && cur === b) settle(b); });
      }
      return p;
    };
  }
  function busy(btn) {
    if (!btn || btn.classList.contains('bp-busy') || btn.classList.contains('bp-done')) return;
    btn.style.setProperty('--bp-c', getComputedStyle(btn).color);
    btn.classList.add('bp-busy');
  }
  function settle(b) {
    var btn = b.btn; cur = null;
    if (!btn || !btn.isConnected) return;
    btn.classList.remove('bp-busy');
    if (failed) return;
    btn.classList.add('bp-done');
    setTimeout(function () { btn.classList.remove('bp-done'); }, 1300);
  }
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest && e.target.closest('#bpx button, #bpx .bpx-btn, #bpx-modal button');
    if (!btn || btn.disabled || btn.closest('#hlToasts')) return;
    var label = (btn.textContent || '').replace(/\s+/g, ' ').trim();
    if (!WORD.test(label) || label.length > 28) return;
    cur = { btn: btn, at: Date.now() }; pending = 0; failed = false;
    clearTimeout(armT); armT = setTimeout(function () { if (cur && cur.btn === btn && !pending) cur = null; }, 800);
  }, true);
})();

/* ==================================================================
   Skeletons instead of "Loading…" (2026-11-29). Any spot in the app that
   says only "Loading…" while it fetches is shown as soft placeholder bars
   in the shape of a short list, so the page does not jump from one line of
   text to a full list. The real content replaces it as before.
   ================================================================== */
(function () {
  'use strict';
  if (window._bpSkelWatch || typeof MutationObserver !== 'function') return; window._bpSkelWatch = 1;
  var RX = /^\s*Loading(…|\.\.\.)\s*$/;
  function bars(el) {
    var w = el.getBoundingClientRect().width || 300, n = w < 260 ? 2 : 3, h = '';
    for (var i = 0; i < n; i++) h += '<span class="hl-skel bp-skl" style="width:' + [88, 64, 76][i] + '%"></span>';
    return h;
  }
  function fix(root) {
    if (!root || root.nodeType !== 1) return;
    var all = [root].concat([].slice.call(root.querySelectorAll('div,span,p,section')));
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.children.length || !RX.test(el.textContent || '') || el.closest('button,select,option,[contenteditable],#hlToasts')) continue;
      if (!el.closest('#bpx,#bpx-modal,.bpx-modal')) continue;
      el.setAttribute('aria-busy', 'true'); el.setAttribute('aria-label', 'Loading');
      el.classList.add('bp-skw'); el.innerHTML = bars(el);
    }
  }
  new MutationObserver(function (ms) {
    for (var i = 0; i < ms.length; i++) for (var j = 0; j < ms[i].addedNodes.length; j++) fix(ms[i].addedNodes[j].nodeType === 1 ? ms[i].addedNodes[j] : ms[i].target);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
