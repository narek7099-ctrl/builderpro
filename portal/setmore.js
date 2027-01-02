/* More to set (2026-12-25; owner: "make the settings better for all ... more options").
   Appearance (every login), Estimates & invoices (owner and office), and Settings for employees and
   subcontractors, who had none. Every choice here saves itself the moment it is picked, in place:
   nothing on the page is redrawn. portal/stpage.js runs the list, the pages and the save bar. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s); };
  var get = function (k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
  var put = function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} };
  var role = function () { return window.bpTeamIsSub && bpTeamIsSub() ? 'sub' : window.bpTeamIsCrew && bpTeamIsCrew() ? 'crew' : 'owner'; };
  var num = function (v) { var n = parseFloat(String(v).replace(/[^0-9.]/g, '')); return isFinite(n) ? n : 0; };

  function row(label, hint, ctl, cls) {
    return '<div class="st-row' + (cls ? ' ' + cls : '') + '"><div class="st-lab"><label>' + label + '</label>' + (hint ? '<div class="st-hint">' + hint + '</div>' : '') + '</div><div class="st-ctl">' + ctl + '</div></div>';
  }
  function grp(t) { return '<div class="st-grp">' + t + '</div>'; }
  /* one choice out of a few: the same switch everywhere (the pill glides, portal/unify.js) */
  function seg(id, cur, opts, fn, label) {
    return '<div class="bpx-jobtabs st-seg" id="' + id + '" role="group" aria-label="' + esc(label || '') + '">' + opts.map(function (o) {
      return '<button type="button" class="bpx-jt' + (String(cur) === String(o[0]) ? ' on' : '') + '" aria-pressed="' + (String(cur) === String(o[0])) + '" data-v="' + esc(o[0]) + '"' + (o[2] ? ' style="' + o[2] + '"' : '') + ' onclick="' + fn + '(\'' + o[0] + '\',this)">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  function pick(btn) {
    if (!btn) return;
    [].forEach.call(btn.parentNode.children, function (b) { var on = b === btn; b.classList.toggle('on', on); if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', on); });
  }

  /* ================= Appearance ================= */
  var START = {
    owner: [['dashboard', 'Dashboard'], ['calendar', 'Calendar'], ['messaging', 'Conversations'], ['contacts', 'Leads'], ['activejobs', 'Active jobs'], ['last', 'Where I left off']],
    crew: [['crewdash', 'Home'], ['crewclock', 'Time clock'], ['crewprojects', 'Projects'], ['crewmsgs', 'Messages'], ['last', 'Where I left off']],
    sub: [['subjobs', 'Jobs'], ['subinvoices', 'Invoices'], ['crewmsgs', 'Messages'], ['last', 'Where I left off']]
  };
  /* pages you can't land on by themselves */
  var NOT = { quote: 1, invoicebuilder: 1, routing: 1, settings: 1 };
  function home() { return window.bpTeamHome ? bpTeamHome() : 'dashboard'; }
  /* app.html asks this at sign-in */
  window.bpStartView = function () {
    if (window.bpMyListing && bpMyListing.first()) return 'mylisting';   /* came for their listing: open on it */
    var h = home(), v = get('bpStart.' + role(), '');
    if (v === 'last') v = get('bpLast.' + role(), '');
    if (!v || NOT[v] || typeof BPVIEWS === 'undefined' || !BPVIEWS[v]) return h;
    if ((window.bpTeamAllows && !bpTeamAllows(v)) || (typeof bpLocked === 'function' && bpLocked(v))) return h;
    return v;
  };
  window.bpStartNote = function (v) { if (v && !NOT[v] && get('bpStart.' + role(), '') === 'last') put('bpLast.' + role(), v); };
  window.bpStartSet = function (v) { put('bpStart.' + role(), v === home() ? null : v); if (v === 'last') put('bpLast.' + role(), home()); };

  function themeCards() {
    var cur = get('bpxTheme', 'light');
    var art = function (k) { return '<span class="st-ta ' + k + '" aria-hidden="true"><i class="a"></i><i class="b"></i><i class="c"></i><i class="d"></i></span>'; };
    return '<div class="st-themes" id="bpx-theme-seg" role="group" aria-label="Theme">' + [['light', 'Light', art('l')], ['dark', 'Dark', art('k')], ['system', 'Match my device', '<span class="st-ts">' + art('l') + art('k') + '</span>']].map(function (o) {
      return '<button type="button" class="st-tc' + (cur === o[0] ? ' on' : '') + '" aria-pressed="' + (cur === o[0]) + '" data-v="' + o[0] + '" onclick="bpThemePick(\'' + o[0] + '\',this)">' + o[2] + '<b>' + o[1] + '</b></button>';
    }).join('') + '</div>';
  }
  window.bpThemePick = function (v, btn) {
    var paint = function () {
      bpApplyTheme(v); pick(btn);
      var chip = document.querySelector('#bpxViewArea [data-set-tab="appearance"] .st-st'); if (chip) chip.textContent = v.charAt(0).toUpperCase() + v.slice(1);
    };
    var calm = get('bpMotion', '') === 'less' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (document.startViewTransition && !calm) { try { document.startViewTransition(paint); return; } catch (e) {} }
    paint();
  };
  window.bpSizePick = function (v, b) { bpTypeSet('size', v); pick(b); };
  window.bpFontPick = function (v, b) { bpTypeSet('font', v); pick(b); };
  window.bpCornerPick = function (v, b) { bpTypeSet('corners', v); pick(b); };
  window.bpDashPick = function (v, b) { put('bpDashLayout', v); pick(b); };
  window.bpSidePick = function (v, b) { if (window.bpShell && bpShell.collapse) bpShell.collapse(v === 'icons'); pick(b); };
  window.bpMotionPick = function (v, b) { put('bpMotion', v === 'less' ? 'less' : null); if (window.bpMotionPaint) bpMotionPaint(); pick(b); };
  window.bpAppearReset = function () {
    ['bpStart.' + role(), 'bpDashLayout', 'bpMotion'].forEach(function (k) { put(k, null); });
    bpTypeSet('size', 'compact'); bpTypeSet('font', 'geist'); bpTypeSet('corners', 'round');
    if (window.bpMotionPaint) bpMotionPaint();
    if (window.bpShell && bpShell.collapse && !$('bpx').classList.contains('bp-m')) bpShell.collapse(false);
    var set = function (id, v) { var b = document.querySelector('#' + id + ' [data-v="' + v + '"]'); if (b) pick(b); };
    set('bpx-text-seg', 'compact'); set('bpx-font-seg', 'geist'); set('bpx-corner-seg', 'round'); set('bpx-dash-seg', 'overview'); set('bpx-side-seg', 'full'); set('bpx-motion-seg', 'full');
    var s = $('set-start'); if (s) s.value = home();
    var t = document.querySelector('#bpx-theme-seg [data-v="light"]'); if (t) bpThemePick('light', t);
    if (window.bpToast) bpToast('Back to how BuilderPro comes.');
  };
  window.bpAppearanceHtml = function () {
    var r = role(), st = get('bpStart.' + r, home()), app = $('bpxApp');
    return grp('Look')
      + row('Theme', '', themeCards(), 'st-wide')
      + row('Text size', 'Compact fits more on the screen.', seg('bpx-text-seg', get('bpTextSize', 'compact') === 'large' ? 'large' : 'compact', [['compact', 'Compact'], ['large', 'Larger']], 'bpSizePick', 'Text size'))
      + row('Font', '', seg('bpx-font-seg', get('bpFont', 'geist'), [['geist', 'Inter Tight', 'font-family:Inter Tight,sans-serif'], ['inter', 'Inter', 'font-family:Inter,sans-serif'], ['system', 'My device’s', 'font-family:-apple-system,system-ui,sans-serif']], 'bpFontPick', 'Font'))
      + row('Corners', '', seg('bpx-corner-seg', get('bpCornersPc', 'round') === 'sharp' ? 'sharp' : 'round', [['round', 'Rounded'], ['sharp', 'Sharp']], 'bpCornerPick', 'Corners'), 'st-pc')
      + row('Motion', 'Less motion turns off slides and fades.', seg('bpx-motion-seg', get('bpMotion', 'full'), [['full', 'Full'], ['less', 'Less']], 'bpMotionPick', 'Motion'))
      + grp('Layout')
      + row('Open the app on', 'The first page you see after signing in.', '<select id="set-start" aria-label="Open the app on" onchange="bpStartSet(this.value)">' + START[r].map(function (o) { return '<option value="' + o[0] + '"' + (st === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>')
      + (r === 'owner' ? row('Dashboard', 'Overview opens on the charts. Command center keeps numbers and to-dos on the right. Projects first leads with your jobs.',
          seg('bpx-dash-seg', get('bpDashLayout', 'overview'), [['overview', 'Overview'], ['command', 'Command center'], ['projects', 'Projects first']], 'bpDashPick', 'Dashboard layout'), 'st-pc') : '')
      + row('Side menu', '', seg('bpx-side-seg', app && app.classList.contains('hl-min') ? 'icons' : 'full', [['full', 'Icons and names'], ['icons', 'Icons only']], 'bpSidePick', 'Side menu'), 'st-pc')
      + '<div class="st-end"><span>These are saved on this device.</span><button type="button" class="bpx-rowbtn" onclick="bpAppearReset()">Reset appearance</button></div>';
  };

  /* ================= Estimates & invoices ================= */
  var saveT = 0;
  function said(t, bad) { var m = $('est-said'); if (m) { m.textContent = t; m.classList.toggle('err', !!bad); } }
  function setD(k, v, slow) {
    if (!window.BPQ || !BPQ.setDefaults) return;
    var p = {}; p[k] = v; said('Saving…');
    var pr = BPQ.setDefaults(p, slow);
    pr.then(function (ok) { said(ok ? 'Saved' : 'Saved on this device'); }, function () { said('Couldn’t save. Try again.', true); });
  }
  window.bpEstNum = function (k, el, max) { if (String(el.value).trim() === '') return; var v = Math.min(max, Math.max(0, num(el.value))); if (num(el.value) !== v) el.value = v; setD(k, v, true); };
  window.bpEstBlur = function (k, el) { if (String(el.value).trim() === '') { el.value = BPQ.defaults()[k]; } };
  ['taxOn', 'show', 'validDays', 'invDays', 'gbbMode'].forEach(function (k) {
    window['bpEst_' + k] = function (v, b) { pick(b); setD(k, /Days$/.test(k) ? +v : v); };
  });
  function pct(k, v, max, label) {
    return '<label class="st-pct"><small>' + label + '</small><span><input id="est-' + k + '" type="text" inputmode="decimal" value="' + esc(v) + '" aria-label="' + esc(label) + ' percent" oninput="bpEstNum(\'' + k + '\',this,' + max + ')" onblur="bpEstBlur(\'' + k + '\',this)"><i>%</i></span></label>';
  }
  window.bpEstDefHtml = function () {
    if (!window.BPQ || !BPQ.defaults) return '<p class="bpx-mut">This page didn’t load. Refresh to try again.</p>';
    var d = BPQ.defaults();
    return '<p class="st-note">New estimates and invoices start with these. You can still change any one of them while you write it.<span id="est-said" aria-live="polite"></span></p>'
      + grp('Pricing')
      + row('Mark-up', 'Added on top of your cost.', '<div class="st-pcts">' + pct('mkMat', d.mkMat, 500, 'Materials') + pct('mkLab', d.mkLab, 500, 'Labor') + pct('mkOth', d.mkOth, 500, 'Other') + '</div>')
      + row('Sales tax', 'Check the rate for your city and county.', '<div class="st-pcts">' + pct('taxPct', d.taxPct, 20, 'Rate') + '</div>')
      + row('Tax applies to', '', seg('est-taxOn', d.taxOn === 'all' ? 'all' : 'materials', [['materials', 'Materials'], ['all', 'Everything']], 'bpEst_taxOn', 'Tax applies to'))
      + grp('Estimates')
      + row('Good for', 'How long the price holds.', seg('est-validDays', d.validDays, [[7, '7 days'], [14, '14 days'], [30, '30 days'], [60, '60 days']], 'bpEst_validDays', 'Estimate good for'))
      + row('Customers see', 'How much of the price is broken out.', seg('est-show', d.show, [['items', 'Every line'], ['sections', 'By section'], ['total', 'One price']], 'bpEst_show', 'Customers see'))
      + row('Good, Better, Best', 'Send all three prices, or only the one you pick.', seg('est-gbbMode', d.gbbMode, [['choose', 'They choose'], ['pick', 'I pick']], 'bpEst_gbbMode', 'Good, Better, Best'))
      + grp('Invoices')
      + row('Deposit', 'What a deposit invoice starts at.', '<div class="st-pcts">' + pct('depositPct', d.depositPct, 100, 'Of the job') + '</div>')
      + row('Payment due', '', seg('est-invDays', d.invDays, [[0, 'Right away'], [7, '7 days'], [14, '14 days'], [30, '30 days']], 'bpEst_invDays', 'Payment due'));
  };

  /* ================= Opening hours, in one tap ================= */
  window.bpHrsPreset = function (k) {
    var P = { wk: ['mon,tue,wed,thu,fri', '08:00', '17:00'], six: ['mon,tue,wed,thu,fri,sat', '07:00', '18:00'], all: ['mon,tue,wed,thu,fri,sat,sun', '08:00', '18:00'] }[k]; if (!P) return;
    ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].forEach(function (d) {
      var c = $('hrs-' + d + '-o'), on = P[0].indexOf(d) >= 0; if (!c) return;
      if (c.checked !== on) { c.checked = on; bpHrsToggle(d); }
      if (on) { $('hrs-' + d + '-from').value = P[1]; $('hrs-' + d + '-to').value = P[2]; }
    });
    if (window.bpSetCheck) bpSetCheck();
  };

  /* ================= Settings for employees and subs ================= */
  var MY = [['owner', 'Your account', 'account_circle', 'Your sign-in, password and devices.', 'account password email sign out log out devices face id id badge phone'],
    ['notify', 'Notifications', 'notifications', 'What you hear about, and when.', 'notifications bell alerts sound quiet hours'],
    ['appearance', 'Appearance', 'palette', 'Light or dark, text size and layout.', 'theme dark light text size font motion start page layout menu'],
    ['private', 'Private info', 'lock', 'Your personal details, locked with a code only you know.', 'private personal info locked code pin emergency contact address birthday']];
  window.bpMySettings = function () {
    var area = $('bpxViewArea'); if (!area) return;
    if (!MY.some(function (t) { return t[0] === window._bpSetSec; })) window._bpSetSec = 'owner';
    var cur = window._bpSetSec, r = role(), me = window.bpMeAvatar || {}, mail = window._bpEmail || '', nm = me.name || mail || 'You';
    var sec = function (id, body) { var t = MY.filter(function (x) { return x[0] === id; })[0]; return '<section id="set-sec-' + id + '" class="st-sec"' + (cur === id ? '' : ' style="display:none"') + '><div class="st-head"><h2>' + t[1] + '</h2><p>' + t[3] + '</p></div>' + body + '</section>'; };
    var line = function (b, p, c) { return '<div class="st-row"><div class="st-row-t"><b>' + b + '</b><p>' + p + '</p></div><div class="st-row-c">' + c + '</div></div>'; };
    var btn = function (t, fn) { return '<button type="button" class="bpx-btn ghost" onclick="' + fn + '">' + t + '</button>'; };
    area.innerHTML = '<div class="st st-my"><aside class="st-rail"><div class="st-navs" role="navigation" aria-label="Settings sections"><div class="st-navg">'
      + MY.map(function (t) { return '<button type="button" class="st-nav' + (cur === t[0] ? ' on' : '') + '" data-set-tab="' + t[0] + '" onclick="bpSetTab(\'' + t[0] + '\')"><span class="ms">' + t[2] + '</span><span class="st-t"><b>' + t[1] + '</b><small>' + t[3] + '</small></span></button>'; }).join('')
      + '</div></div></aside><div class="st-body">'
      + sec('owner', '<div class="ac-card"><span id="ac-av">' + (window.bpAvatar ? (bpAvatar.html ? bpAvatar.html(me.ref || '', nm, 'st-myav') : bpAvatar(nm, 56)) : '') + '</span><div class="ac-who"><b>' + esc(nm) + '</b><small>' + esc(mail) + '</small><i>' + (r === 'sub' ? 'Subcontractor' : 'Crew') + '</i></div></div>'
        + '<div class="ac-h">Profile</div>'
        + line(r === 'sub' ? 'My company' : 'My ID', r === 'sub' ? 'Your contact name, phone and ratings.' : 'Your photo, badge, details and record.', btn('Open', "bpNav('" + (r === 'sub' ? 'subcompany' : 'crewid') + "')"))
        + '<div class="ac-h">Sign-in</div>'
        + line('Sign-in email', 'You sign in with <span class="ac-strong">' + esc(mail || 'your email') + '</span>. To change it, ask the company you work with.', '')
        + '<div id="bpFidSlot"></div>'
        + line('Change password', 'Pick at least 8 characters.', '<div class="ac-stack"><input type="password" id="bpx-sec-p1" autocomplete="new-password" placeholder="New password" aria-label="New password"><input type="password" id="bpx-sec-p2" autocomplete="new-password" placeholder="Type it again" aria-label="Type it again" onkeydown="if(event.key===\'Enter\')bpSecPw()"><div class="bpx-msg" id="bpx-sec-msg"></div><div><button type="button" class="bpx-btn ghost" id="bpx-sec-btn" onclick="bpSecPw()">Change password</button></div></div>')
        + '<div class="ac-h">Devices</div>'
        + line('Sign out', 'Sign out of BuilderPro on this device.', btn('Sign out', 'bpLogout()'))
        + line('Sign out everywhere', 'Lost a phone? This signs every device out, including this one.', btn('Sign out of all devices', 'bpSecOut()')))
      + sec('private', '<div id="pi-host"></div>')
      + sec('notify', '<div id="bpx-nt-host"></div>')
      + sec('appearance', bpAppearanceHtml())
      + '</div></div>';
    if (window.bpAvatar && bpAvatar.fill) bpAvatar.fill(area);
    if (window.bpSetCards) bpSetCards(area);
    if (cur === 'notify' && window.bpNotifySettings) bpNotifySettings();
    if (window.bpSetPage) bpSetPage();
    if (cur === 'private' && window.bpPrivShow) bpPrivShow();
    if (window.bpSpin) bpSpin(false);
  };
})();
