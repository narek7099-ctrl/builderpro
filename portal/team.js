/* ==================================================================
   Team: who else can sign in, and what they can see.

   One account, several people. The owner invites by email and picks a
   role. Office sees what the owner sees, except billing and this page.
   Crew sees projects, the calendar and materials, and nothing about money.

   On every sign-in, before anything loads, we find out whose account this
   session works on (bpTeamResolve). From then on writes are stamped with
   that owner and the sidebar shows only what the role allows.
   ================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = window.bpEsc;
  var live = function () { return !!(window.BP_LIVE && window.BP_SB); };
  var T = window.BP_TEAM = { owner: null, role: 'owner', name: '', ownerEmail: '', uid: null, members: null, busy: false };
  window.TEAM_URL = (window.BP_URL || '') + '/functions/v1/team-invite';

  /* the id every write is stamped with: the owner's, never the member's */
  window.bpOwnerId = function (u) { return T.owner || (u && u.id) || T.uid || null; };

  /* what each role may open */
  /* crew get their own pages (portal/crewapp.js), nothing else;
     a subcontractor gets theirs (portal/subapp.js), and Messages */
  var CREW = { crewdash: 1, crewclock: 1, crewhome: 1, crewprojects: 1, crewid: 1, crewmsgs: 1, assets: 1, settings: 1 };   /* settings: their own (portal/setmore.js) */
  var SUB = { subjobs: 1, subinvoices: 1, subchanges: 1, subcomply: 1, crewmsgs: 1, subcompany: 1, settings: 1 };
  var CREW_ONLY = { crewdash: 1, crewclock: 1, crewhome: 1, crewprojects: 1, crewid: 1, crewmsgs: 1, subjobs: 1, subinvoices: 1, subchanges: 1, subcomply: 1, subcompany: 1 };
  window.bpTeamAllows = function (view) {
    if (T.role === 'crew') return !!CREW[view];
    if (T.role === 'sub') return !!SUB[view];
    return !CREW_ONLY[view];
  };
  /* "crew" here means a limited login: no finances, no settings. A sub is one too. */
  window.bpTeamIsCrew = function () { return T.role === 'crew' || T.role === 'sub'; };
  window.bpTeamIsSub = function () { return T.role === 'sub'; };
  window.bpTeamIsOwner = function () { return T.role === 'owner'; };
  window.bpTeamHome = function () { return T.role === 'sub' ? 'subjobs' : T.role === 'crew' ? 'crewdash' : 'dashboard'; };

  /* who am I working for? asked once per sign-in, before data loads */
  /* Offline mode (2026-11-15): the last confirmed answer is kept on this device for
     the person signed in, and used when the server can't be reached. Without it, a
     crew phone with no signal fell back to "owner": owner screens, and the saved
     job data wiped as if a different business had signed in. */
  var TKEY = 'bpTeamLast';
  function storedUid() { try { var s = JSON.parse(localStorage.getItem('sb-ttzwzouhiwdwamuimhpo-auth-token') || 'null'); return (s && s.user && s.user.id) || ''; } catch (e) { return ''; } }
  function remember() { try { localStorage.setItem(TKEY, JSON.stringify({ uid: T.uid, email: T.email, owner: T.owner, role: T.role, name: T.name, ownerEmail: T.ownerEmail, at: Date.now() })); } catch (e) {} }
  function recall(uid) {
    try { var k = JSON.parse(localStorage.getItem(TKEY) || 'null'); if (k && k.uid && k.uid === uid) { T.uid = k.uid; T.email = k.email || ''; T.owner = k.owner || null; T.role = k.role || 'owner'; T.name = k.name || ''; T.ownerEmail = k.ownerEmail || ''; return true; } } catch (e) {}
    return false;
  }
  window.bpTeamResolve = function () {
    T.owner = null; T.role = 'owner'; T.name = ''; T.ownerEmail = '';
    if (!live()) return Promise.resolve(T);
    var fallback = function () { recall(T.uid || storedUid()); return T; };
    return window.bpSetUser().then(function (u) {
      if (!u) return fallback();
      T.uid = u.id;
      return BP_SB.rpc('bp_team_claim').then(function (r) {
        if (!r || r.error) return fallback();
        var row = r.data && r.data[0];
        T.email = u.email || '';
        if (row) { T.owner = row.owner; T.role = row.role === 'office' ? 'office' : row.role === 'sub' ? 'sub' : 'crew'; T.name = row.name || ''; T.ownerEmail = row.owner_email || ''; }
        remember();
        return T;
      }).catch(fallback);
    }).catch(fallback);
  };

  /* the sidebar footer says who you are working as */
  window.bpTeamStamp = function () {
    var el = $('bpxUemail'); if (!el || T.role === 'owner') return;
    el.innerHTML = esc(el.textContent) + '<span class="tm-as">' + (T.role === 'office' ? 'Office' : T.role === 'sub' ? 'Subcontractor' : 'Crew') + (T.ownerEmail ? ' at ' + esc(T.ownerEmail) : '') + '</span>';
  };

  /* what the plan allows: on BuilderPro OS the owner is the office, plus up to 5 crew logins
     (team-invite enforces the same; subcontractor logins are not counted) */
  /* 2026-12-02 plans: Free and Solo are one login (you); Crew is 5 logins (you plus 4, crew or office);
     Unlimited has no cap here (team-invite stops at 50) */
  var LIMITS = { free: { crew: 0, name: 'Free', next: 'os', nextName: 'Crew' }, foundation: { crew: 0, name: 'Solo', next: 'os', nextName: 'Crew' }, os: { crew: 4, name: 'Crew', next: 'enterprise', nextName: 'Unlimited' } };
  function lim() { return LIMITS[String((window._bpAcct || {}).plan || '')] || null; }
  function crewCount() { return (T.members || []).filter(function (m) { return m.role !== 'sub'; }).length; }

  /* ---------- the Team page, inside Settings ---------- */
  window.bpTeamPanel = function () {
    if (T.role !== 'owner') return '<div class="bpx-panel"><div class="tm-note">You are signed in as ' + (T.role === 'office' ? 'office staff' : T.role === 'sub' ? 'a subcontractor' : 'crew') + ' on this account. Only the owner can change the team.</div></div>';
    if (T.members === null && live() && !T.busy) load();
    var rows = T.members || [];
    var L = lim(), full = !!(L && crewCount() >= L.crew), noOffice = false;
    var roleSel = function (m) { if (m.role === 'sub') return '<span class="tm-role tm-subr">Subcontractor</span>'; if (noOffice && m.role !== 'office') return '<span class="tm-role tm-subr">Crew</span>'; return '<select class="tm-role" onchange="bpTeamRole(\'' + m.id + '\',this.value)"><option value="office"' + (m.role === 'office' ? ' selected' : '') + '>Office</option><option value="crew"' + (m.role === 'crew' ? ' selected' : '') + '>Crew</option></select>'; };
    var list = !live() ? '<div class="tm-note">Sign in to add people to your account.</div>'
      : T.members === null ? '<div class="bpx-skel" style="width:60%"></div>'
      : !rows.length ? '<div class="tm-empty"><span class="ms">group_add</span><b>Just you so far.</b><span>' + (noOffice ? 'Add your crew below.' : 'Add your office and your crew leads below.') + ' Each one signs in with their own email and sees only what their role allows.</span></div>'
      : '<div class="tm-list">' + rows.map(function (m) {
        return '<div class="tm-row"><div class="tm-who"><b>' + esc(m.name || m.email) + '</b><span>' + esc(m.email) + ' &middot; ' + (m.joined ? 'signed in' : 'invited, not signed in yet') + '</span></div>'
          + roleSel(m)
          + '<div class="tm-acts">' + (m.joined ? '' : '<button class="bpx-linkbtn" onclick="bpTeamResend(\'' + m.id + '\')">Resend invite</button>') + '<button class="bpx-linkbtn tm-del" onclick="bpTeamRemove(\'' + m.id + '\',\'' + esc(m.name || m.email) + '\')">Remove</button></div></div>';
      }).join('') + '</div>';
    return '<div class="bpx-panel">'
      + '<div class="tm-roles"><div><b>Office</b><span>' + (noOffice ? 'That is you on ' + L.name + '. Office staff logins come with Enterprise.' : 'Everything you see, except billing and this page.') + '</span></div><div><b>Crew</b><span>Projects, calendar, materials and messages. No money, no business settings.</span></div></div>'
      + (window.bpLocked && bpLocked('subs') ? '' : '<div class="tm-note" style="margin-bottom:12px">Subcontractors get their own login from <a href="#" onclick="bpNav(\'subs\');return false">Projects &rsaquo; Subcontractors</a>: they see only the jobs you put them on.</div>')
      + list + '</div>'
      + (L ? '<div class="tm-limit' + (full ? ' full' : '') + '"><span class="ms">' + (full ? 'lock' : 'group') + '</span><div>' + (L.crew ? '<b>Team logins: ' + crewCount() + ' of ' + L.crew + '</b><span>On ' + L.name + ' you have 5 logins: yours, plus up to ' + L.crew + ' crew or office. ' : '<b>Just your login on ' + L.name + '</b><span>' + (crewCount() ? 'People added earlier keep their login. ' : '') + 'Crew gives you 5 logins, with the crew app and time clock. ') + (full && L.crew ? 'Remove someone to add another, or ' : L.crew ? 'Need more people? ' : '') + '<a href="#" onclick="bpChangePlan(\'' + L.next + '\');return false">Move to ' + L.nextName + '</a>.</span></div></div>' : '')
      + (full ? '' : '<div class="bpx-panel"><div class="bpx-ptitle">Add someone<span class="lg2">they get an email with a link to set their password</span></div>'
      + '<div class="tm-form"><input id="tm-name" placeholder="Their name"><input id="tm-email" type="email" placeholder="their@email.com">' + (noOffice ? '<input type="hidden" id="tm-role" value="crew"><span class="tm-role tm-subr">Crew</span>' : '<select id="tm-role"><option value="crew">Crew</option><option value="office">Office</option></select>') + '<button class="bpx-btn sp-inline" id="tm-add" onclick="bpTeamInvite()">Send invite</button></div>'
      + '<div class="bpx-mmsg" id="tm-msg"></div></div>');
  };
  function redraw() { var host = $('set-sec-team'); if (host) { var h = host.querySelector('.st-head'); host.innerHTML = (h ? h.outerHTML : '') + window.bpTeamPanel(); } }
  function msg(t, bad) { var e = $('tm-msg'); if (!e) return; e.textContent = t || ''; e.style.color = bad ? '#b3392f' : ''; }
  function call(body) { return Promise.resolve(window.bpAuthApi(window.TEAM_URL, body)); }
  function load() {
    T.busy = true;
    call({ op: 'list' }).then(function (r) { T.members = (r && r.ok && r.members) || []; }).catch(function () { T.members = []; }).then(function () { T.busy = false; redraw(); });
  }
  window.bpTeamInvite = function () {
    var name = ($('tm-name') || {}).value || '', email = (($('tm-email') || {}).value || '').trim(), role = ($('tm-role') || {}).value || 'crew';
    if (!email) { msg('Put in their email.', true); return; }
    var b = $('tm-add'); if (b) { b.disabled = true; b.textContent = 'Sending'; }
    call({ op: 'invite', email: email, name: name, role: role }).then(function (r) {
      if (!r || !r.ok) { msg((r && r.reason) || 'Could not send the invite.', true); return; }
      T.members = (T.members || []).concat([r.member]);
      redraw();
      msg(r.emailed ? 'Invite sent to ' + email + '. They tap the link, set a password, and they are in.'
        : r.note === 'already_has_account' ? email + ' already has a BuilderPro login. They just sign in and they are on your team.'
        : 'Added. The invite email did not go out (' + (r.note || 'unknown') + '), so tell them to sign in with that address.');
    }).catch(function () { msg('Could not reach the team service.', true); })
      .then(function () { if (b) { b.disabled = false; b.textContent = 'Send invite'; } });
  };
  window.bpTeamRole = function (id, role) {
    call({ op: 'role', id: id, role: role }).then(function (r) { if (r && r.ok) { (T.members || []).forEach(function (m) { if (m.id === id) m.role = role; }); msg('Saved. It applies the next time they sign in.'); } else msg('Could not change the role.', true); });
  };
  window.bpTeamRemove = function (id, who) {
    if (!window.bpAskDel(who + ' from your team', 'They lose access the next time they open the app.')) return;
    call({ op: 'remove', id: id }).then(function (r) { if (r && r.ok) { T.members = (T.members || []).filter(function (m) { return m.id !== id; }); redraw(); } else msg('Could not remove them.', true); });
  };
  window.bpTeamResend = function (id) {
    call({ op: 'resend', id: id }).then(function (r) { msg(r && r.ok ? (r.emailed ? 'Sent again.' : 'They already have a login; they just sign in.') : 'Could not resend.', !(r && r.ok)); });
  };
})();
