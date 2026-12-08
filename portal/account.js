/* Settings > Your account (owner, 2026-12-06): the card at the top (who is signed in) and
   changing the sign-in email. Name and phone save with the page's Save button; the password,
   Face ID (portal/faceid.js), sign-out and delete rows have their own buttons. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s); };
  window.bpAcctPaint = function () {
    var nm = $('set-oname'), name = (nm && nm.value.trim()) || '', mail = window._bpEmail || '';
    var av = $('ac-av'); if (av) av.innerHTML = window.bpAvatar ? bpAvatar(name || mail || '?', 56) : '';
    var n = $('ac-name'); if (n) n.textContent = name || 'Add your name below';
    var m = $('ac-mail'); if (m) m.textContent = mail;
    var m2 = $('ac-mail2'); if (m2) m2.textContent = mail || 'your email';
    var r = $('ac-role'), plan = $('hlPlan'), team = window.BP_TEAM || {};
    if (r) r.textContent = team.role === 'office' ? 'Office' : team.role === 'crew' ? 'Crew' : 'Owner' + (plan && plan.textContent.trim() && !/^Plan$/i.test(plan.textContent.trim()) ? ' · ' + plan.textContent.trim() : '');
    if (nm && !nm._ac) { nm._ac = 1; nm.addEventListener('input', function () { var x = $('ac-name'); if (x) x.textContent = nm.value.trim() || 'Add your name below'; var a = $('ac-av'); if (a && window.bpAvatar) a.innerHTML = bpAvatar(nm.value.trim() || mail || '?', 56); }); }
  };
  window.bpAcctEmail = function () {
    var inp = $('ac-newmail'), msg = $('ac-mail-msg'), btn = $('ac-mail-btn');
    var say = function (t, bad) { if (msg) { msg.className = 'bpx-msg' + (bad ? ' err' : ''); msg.textContent = t; } };
    var v = String(inp && inp.value || '').trim().toLowerCase(), cur = String(window._bpEmail || '').toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { say('Type the new email address first.', true); if (inp) inp.focus(); return; }
    if (v === cur) { say('That is already your sign-in email.', true); return; }
    if (!window.BP_LIVE || !window.BP_SB) { say('Check ' + v + ' for a link to finish the change.'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    BP_SB.auth.updateUser({ email: v }, { emailRedirectTo: location.origin + '/app' }).then(function (r) {
      if (r.error) throw r.error;
      say('Check ' + v + ' and tap the link to finish. We may also email ' + (cur || 'your current address') + ' to confirm it’s you. Until then, keep signing in with ' + (cur || 'your current email') + '.');
      if (inp) inp.value = '';
    }).catch(function (e) { say(window.bpFriendly ? bpFriendly(e && e.message) : 'That didn’t work. Try again in a minute.', true); })
      .then(function () { if (btn) { btn.disabled = false; btn.textContent = 'Change email'; } });
  };
  var css = document.createElement('style'); css.id = 'bpAcctCss';
  css.textContent = [
    '#set-sec-owner .ac-card{display:flex;align-items:center;gap:14px;padding:16px;margin:4px 0 8px;border-radius:16px;background:var(--soft,#EEF1F6)}',
    '#set-sec-owner .ac-card .bpx-av,#set-sec-owner .ac-card [class*=avatar]{flex:none}',
    '#set-sec-owner .ac-who{display:flex;flex-direction:column;gap:2px;min-width:0}',
    '#set-sec-owner .ac-who b{font-size:18px;font-weight:700;letter-spacing:-.01em;color:var(--ink,#1F2125)}',
    '#set-sec-owner .ac-who small{font-size:14px;color:var(--mu,#6E7380);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#set-sec-owner .ac-who i{font-style:normal;font-size:12px;font-weight:600;color:#0F8A6C;margin-top:2px}',
    '#set-sec-owner .ac-h{margin:22px 0 2px;font-size:12px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--mu,#6E7380)}',
    '#set-sec-owner .ac-stack{display:flex;flex-direction:column;gap:8px;max-width:360px;width:100%}',
    '#set-sec-owner .ac-stack .bpx-msg:empty{display:none}',
    '#set-sec-owner .ac-strong{font-weight:650;color:var(--ink,#1F2125);overflow-wrap:anywhere}'
  ].join('\n');
  (document.head || document.documentElement).appendChild(css);
})();
