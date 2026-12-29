/* ==================================================================
   Dashboard: what needs doing, and the numbers that are real.

   The old one opened on "342 new leads, up 18%" for an account that had
   been open ten minutes. Every figure here is either computed from the
   contractor's own data, fetched live, or absent. Nothing is invented.

   Top: a setup checklist with a completion bar, each item verified from
   the actual state (a logo is done when there is a logo), each linking to
   the page that finishes it. It folds away at 100%.
   Then: four numbers that change a decision today, two charts that read
   from the ledger, and the projects in motion.
   ================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = window.bpEsc;
  var money = function (n) { n = Math.round(+n || 0); return (n < 0 ? '\u2212' : '') + '$' + Math.abs(n).toLocaleString(); };
  var live = function () { return !!(window.BP_LIVE && window.BP_SB); };
  var D = window.BPDASH = { brain: undefined, calc: undefined, appts: undefined, events: undefined, supply: undefined, leads: undefined, contracts: undefined, unread: undefined, deals: undefined, listing: undefined, estN: undefined };

  /* ---------- setup: verified, not self-reported ---------- */
  function steps() {
    var s = (window.bpSettingsGet && bpSettingsGet()) || {}, c = s.company || {};
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var ai = window.BP_AI_NAME || 'Lisa', lk = function (v) { return !!(window.bpLocked && bpLocked(v)); };
    var L = D.listing, LS = { email: 'Confirm your email to go live. We send you a link.', card: 'Add a card to your trial to go live.', phone: 'Add your business phone to go live.', name: 'Add your business name to go live.', plan: 'Your plan isn\u2019t active, so the listing is hidden.', review: 'BuilderPro is reviewing it.' };
    /* only what this plan can do, and only what the account's real records can confirm */
    return [
      { k: 'biz', t: 'Add your business details', s: 'Your name, phone and address go on every estimate and invoice.', done: !!(c.name && c.phone && c.address), go: 'settings', sec: 'business', b: 'Add details' },
      { k: 'list', t: 'Go live on Find a Pro', s: (L && LS[L.block]) || 'Homeowners nearby can find you and call you.', done: L === undefined ? null : !!(L && L.listed), go: 'settings', sec: 'listing', b: 'Check listing' },
      (function () { var pr = (Array.isArray(c.projects) ? c.projects : []).filter(function (x) { return x && x.title && (x.photos || []).length; }).length, cv = (Array.isArray(c.photos) ? c.photos : []).length > 0, lg = !!(c.logoUrl || c.logo);
        var need = [!cv && 'a cover image', !lg && 'your logo', pr < 3 && (pr ? (3 - pr) + ' more ' + (3 - pr === 1 ? 'project' : 'projects') : 'your latest projects')].filter(Boolean);
        return { k: 'prof', t: 'Set up your profile with projects and photos', s: need.length ? 'Still to add: ' + need.join(', ') + '. Each project gets 4 or 5 photos, what it cost and how long it took.' : 'Cover, logo and projects are on your page.', done: cv && lg && pr >= 3, go: 'settings', sec: 'listing', b: pr ? 'Add more' : 'Add projects' }; })(),
      { k: 'job', t: 'Add a job you\u2019re working on', s: 'Photos, dates, crew and money live on the job.', done: jobs.length > 0, go: 'activejobs', b: 'Add a job' },
      { k: 'est', t: 'Send your first estimate', s: 'Customers can approve it from their phone.', done: D.estN === undefined ? null : D.estN > 0, go: 'estimates', b: 'Start one' }
    ].concat(lk('lisa') ? [] : [{ k: 'ai', t: 'Teach ' + ai + ' your business', s: 'Check your services, prices and rules, then publish.', done: D.brain === undefined ? null : !!(D.brain && D.brain.published_at), go: 'ai', b: 'Teach ' + ai }],
      lk('calculator') ? [] : [{ k: 'calc', t: 'Set your calculator prices', s: 'The quote calculator on your website uses these.', done: D.calc === undefined ? null : !!D.calc, go: 'calculator', b: 'Set prices' }],
      window.bpGcal && bpGcal.st && bpGcal.st.configured
      ? [{ k: 'gcal', t: 'Connect Google Calendar', s: 'Your own plans block time, so visits never land on top of them.', done: !!bpGcal.st.connected, go: 'calendar', b: 'Connect' }] : []);
  }
  /* open until most of it is done, then one line; either way it stays how they left it */
  function setupOpen(done, n) { var v = null; try { v = localStorage.getItem('bpSetupOpen'); } catch (e) {} return v === null ? done < n / 2 : v === '1'; }
  D.setupGo = function (k) { var x = steps().filter(function (y) { return y.k === k; })[0]; if (!x) return; if (x.sec) window._bpSetSec = x.sec; bpNav(x.go); };
  D.setupFlip = function (on) { try { localStorage.setItem('bpSetupOpen', on ? '1' : '0'); } catch (e) {} window.bpDashboard(); };
  D.setupIsOpen = setupOpen;
  function checklist() {
    var list = steps(), n = list.length, done = list.filter(function (x) { return x.done; }).length, pct = Math.round(done / n * 100);
    var hidden = false; try { hidden = localStorage.getItem('bpSetupHidden') === '1'; } catch (e) {}
    if (pct === 100 && hidden) return '';
    if (pct === 100) return '<div class="dash-mini done"><span class="ms">verified</span><span>You\u2019re all set up.</span><button class="bpx-linkbtn" onclick="BPDASH.hide()">Hide</button></div>';
    var next = list.filter(function (x) { return x.done === false; })[0];
    if (!setupOpen(done, n)) return '<div class="dash-mini"><span class="dash-mini-bar"><i style="width:' + pct + '%"></i></span>'
      + '<span class="dash-mini-t"><b>Setup: ' + done + ' of ' + n + ' done</b>' + (next ? ' &middot; next: ' + esc(next.t) : '') + '</span>'
      + (next ? '<button class="bpx-rowbtn primary" onclick="BPDASH.setupGo(\'' + next.k + '\')">' + esc(next.b) + '</button>' : '')
      + '<button class="bpx-linkbtn" onclick="BPDASH.setupFlip(1)">See all steps</button></div>';
    var name = window.bpFirstName ? bpFirstName() : '';
    return '<section class="bpx-panel dash-setup" aria-label="Setup"><div class="ds-h"><div><h3>' + (done ? 'Keep going' : 'Let\u2019s get you set up') + (name ? ', ' + esc(name) : '') + '</h3><p>' + done + ' of ' + n + ' done</p></div>'
      + '<button class="bpx-linkbtn" onclick="BPDASH.setupFlip(0)">Show less</button></div>'
      + '<div class="ds-bar" role="progressbar" aria-label="Setup progress" aria-valuemin="0" aria-valuemax="' + n + '" aria-valuenow="' + done + '">' + list.map(function (x, i) { return '<i' + (i < done ? ' class="on"' : '') + '></i>'; }).join('') + '</div>'
      + '<div class="ds-list">' + list.map(function (x) {
        var st = x.done === null ? 'wait' : x.done ? 'ok' : x === next ? 'todo now' : 'todo';
        return '<button type="button" class="ds-step ' + st + '" onclick="BPDASH.setupGo(\'' + x.k + '\')"><span class="ds-tick">' + (st === 'ok' ? '<span class="ms">check</span>' : '') + '</span>'
          + '<span class="ds-t"><b>' + esc(x.t) + '</b>' + (st === 'ok' ? '' : '<small>' + esc(x.s) + '</small>') + '</span>'
          + (x === next ? '<span class="ds-go">' + esc(x.b) + '</span>' : st === 'ok' ? '<span class="ds-done">Done</span>' : '') + '</button>';
      }).join('') + '</div></section>';
  }
  window.BP_DASH = D;
  D.steps = steps;   /* the phone home (portal/mobile.js) shows the same setup steps */
  D.hide = function () { try { localStorage.setItem('bpSetupHidden', '1'); } catch (e) {} window.bpDashboard(); };

  /* the greeting uses the person's first name, never the company's (owner, 2026-12-06: "let it say good
     evening the person's name, not company's"): an office login gets their own name from the team list,
     the owner theirs from Settings > Your account; with no name yet it just says Good evening */
  window.bpFirstName = function () {
    var t = window.BP_TEAM || {}, n = '';
    if (t.role === 'office' || t.role === 'crew' || t.role === 'sub') n = t.name || '';
    else { var o = ((window.bpSettingsGet && bpSettingsGet().owner) || {}); n = o.first || o.name || ''; }
    return String(n).replace(/\s*\([^)]*\)\s*$/, '').trim().split(/\s+/)[0] || '';
  };
  /* ---------- hero: one band, so the page opens with a statement ---------- */
  function hero(crew) {
    var co = ((window.bpSettingsGet && bpSettingsGet().company) || {});
    var h = new Date().getHours();
    var greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var act = jobs.filter(function (j) { return j.status === 'active'; });
    var iso = new Date().toISOString().slice(0, 10);
    var onSite = act.filter(function (j) { return j.sched && (j.sched.dates || []).indexOf(iso) >= 0; }).length;
    var appts = (D.events || []).filter(function (e) { return String(e.start || '').slice(0, 10) === iso; }).length;
    var bits = [];
    if (onSite) bits.push(onSite === 1 ? 'one crew out' : onSite + ' crews out');
    if (appts) bits.push(appts === 1 ? 'one appointment' : appts + ' appointments');
    var line = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + (bits.length ? ' · ' + bits.join(' · ') : '');
    var fin; try { fin = bpFinData(); } catch (e) { fin = { inc: [], exp: [] }; }
    var mk = monthKey(Date.now());
    var inM = fin.inc.filter(function (x) { return x.when && monthKey(x.when) === mk; }).reduce(function (t, x) { return t + x.amt; }, 0);
    var outM = fin.exp.filter(function (x) { return x.when && monthKey(x.when) === mk; }).reduce(function (t, x) { return t + x.amt; }, 0);
    var owed = act.reduce(function (t, j) { return t + Math.max((+j.estimate || 0) - (+j.collected || 0), 0); }, 0);
    var inMotion = act.reduce(function (t, j) { return t + (+j.estimate || 0); }, 0);
    var pos = (window.SP && SP.pos) || [];
    var waiting = pos.filter(function (p) { return (p.status === 'sent' && !p.sent_to_supplier) || p.status === 'invoiced'; }).length;
    var k = function (lbl, val, sub, go, tone) {
      return '<div class="hero-k' + (go ? ' go' : '') + (tone ? ' ' + tone : '') + '"' + (go ? ' onclick="bpNav(\'' + go + '\')"' : '') + '><span class="hero-k-l">' + lbl + '</span><span class="hero-k-v">' + val + '</span><span class="hero-k-s">' + sub + '</span></div>';
    };
    var nums = crew
      ? k('On site today', String(onSite), onSite ? 'tap to open the job' : 'nothing scheduled', 'activejobs')
        + k('Appointments', String(appts), 'today', 'calendar')
        + k('Projects running', String(act.length), 'across the business', 'activejobs')
      : k('In motion', String(act.length), money(inMotion) + ' of work', 'activejobs')
        + k('Owed to you', money(owed), owed ? 'on active projects' : 'all collected', 'finances')
        + k('This month', money(inM - outM), money(inM) + ' in · ' + money(outM) + ' out', 'finances', inM - outM < 0 ? 'neg' : 'pos')
        + k('Materials', String(waiting), waiting ? 'waiting on you' : 'nothing waiting', 'supplyorders', waiting ? 'warn' : '');
    return '<div class="dash-hero">'
      + '<div class="hero-top"><div><div class="hero-greet">' + esc(greet) + (bpFirstName() ? ', ' + esc(bpFirstName()) : '') + '</div><div class="hero-line">' + esc(line) + '</div></div>'
      + '<button class="hero-cta" onclick="bpNav(\'matlists\')"><span class="ms">add</span>Order lists</button></div>'
      + '<div class="hero-ks">' + nums + '</div></div>';
  }

  /* ---------- projects: the photos, big, right under the hero ---------- */
  function projects(crew) {
    if (!crew && locked('activejobs')) return '';
    var jobs = ((window.bpJobsGet && bpJobsGet()) || []).filter(function (j) { return j.status === 'active'; });
    if (!jobs.length) {
      return '<div class="bpx-panel dash-projs-empty">'
        + '<div><b>No projects running</b><span class="bpx-mut">Win a deal in Close Deals, or add one straight away. Photos, the schedule and the costs all live on the project.</span>'
        + '<button class="bpx-btn ghost sp-inline" onclick="bpNav(\'activejobs\')">Open Active Projects</button></div></div>';
    }
    /* starred projects first: the ones the owner marked as the ones to watch */
    jobs = jobs.slice().sort(function (a, b) { return (b.starred ? 1 : 0) - (a.starred ? 1 : 0); });
    var iso = new Date().toISOString().slice(0, 10);
    /* The row always fills: as many columns as there are cards, up to four.
       One or two get a wide layout with the photo beside the detail, three
       or four get photo cards. No empty columns either way. */
    var shown = jobs.slice(0, 4);
    return '<div class="dash-projs"><div class="dash-sec"><h3>' + (shown.some(function (j) { return j.starred; }) ? 'Marked jobs' : 'Jobs in motion') + '</h3><button class="bpx-linkbtn" onclick="bpNav(\'activejobs\')">'
      + (jobs.length > shown.length ? 'All ' + jobs.length + ' jobs' : 'All jobs') + '</button></div>' + projMixed(shown, crew) + '</div>';
  }
  /* No photo yet: a soft tile that says what kind of job it is, rather
     than a big gray box apologizing for a missing picture. */
  function jobIcon(j) {
    var t = String((j.title || '') + ' ' + (j.trade || '')).toLowerCase();
    var map = [[/gutter|downspout/, 'water_drop'], [/leak|water/, 'water_damage'], [/storm|hail|wind/, 'thunderstorm'],
      [/roof|shingle|metal|flat|tpo|slate|tile/, 'roofing'], [/sid(ing|e)/, 'home'], [/window|door/, 'window'],
      [/paint/, 'format_paint'], [/deck|fence|porch/, 'fence'], [/solar/, 'solar_power'], [/hvac|furnace|air/, 'mode_fan'],
      [/plumb|pipe/, 'plumbing'], [/electric|wiring|panel/, 'electrical_services'], [/kitchen|bath|remodel/, 'kitchen'],
      [/insul|attic/, 'heat'], [/chimney|mason|brick/, 'foundation']];
    for (var i = 0; i < map.length; i++) if (map[i][0].test(t)) return map[i][1];
    return 'construction';
  }
  function initials(n) {
    var p = String(n || '').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
  }
  /* No photo yet: show one of the four photos from our website, taking turns
     1-2-3-4 down the row (roofers, HVAC, painter, pool), so cards side by side
     never repeat. Outside a row it goes by the project's place in the job list.
     It is only a stand-in: the first real photo replaces it. */
  var COVERS = ['roofing', 'hvac', 'painting', 'pool'];
  window.bpCover = function (j, i) {
    if (typeof i !== 'number') { var all = (window.bpJobsGet && bpJobsGet()) || []; i = 0; for (var q = 0; q < all.length; q++) if (all[q] && j && all[q].id === j.id) { i = q; break; } }
    return 'assets/covers/' + COVERS[((i % 4) + 4) % 4] + '.jpg?v=1';
  };
  function noPhoto(j) {
    return '<div class="pj-np"><span class="pj-np-ico"><span class="ms">' + jobIcon(j) + '</span></span>'
      + '<span class="pj-np-t"><b>' + esc(j.title || 'Project') + '</b><small>' + esc(initials(j.name)) + ' &middot; ' + esc(j.name || '') + '</small></span>'
      + '<button class="pj-np-add" onclick="event.stopPropagation();bpNav(\'activejobs\');setTimeout(function(){bpProjOpen(\'' + j.id + '\');if(window.bpProjTab)bpProjTab(\'photos\')},60)"><span class="ms">add</span>Add photo</button></div>';
  }
  /* the photo cards, shared with the Projects page's starred row */
  function projCards(shown, crew) {
    var iso = new Date().toISOString().slice(0, 10), split = shown.length <= 2;
    var cards = shown.map(function (j, n) {
      var img = (j.photos && j.photos[0]) || '', def = !img;
      var est = +j.estimate || 0, paid = +j.collected || 0;
      var pct = est > 0 ? Math.min(100, Math.round(paid / est * 100)) : 0;
      var today = j.sched && (j.sched.dates || []).indexOf(iso) >= 0;
      var nDays = (j.sched && (j.sched.dates || []).length) || 0;
      var pr = window.bpPlan && bpPlan.progress ? bpPlan.progress(j) : null;
      var tag = !pr ? '' : pr.late && pr.late.length ? '<span class="pj-st late"><i></i>Behind</span>' : pr.complete ? '<span class="pj-st ok"><i></i>Ready to close</span>' : '<span class="pj-st on"><i></i>' + pr.pct + '% built</span>';
      var next = pr && pr.next ? '<div class="pj-next"><span class="ms">flag</span>Next: <b>' + esc(pr.next.name || pr.next.label || '') + '</b>' + (pr.next.due && bpPlan.pretty ? ' · ' + esc(bpPlan.pretty(pr.next.due)) : '') + '</div>' : '';
      var meta = [];
      if (today) meta.push('<b class="pj-live"><i></i>Crew on site today</b>');
      else if (nDays) meta.push(nDays + (nDays === 1 ? ' day booked' : ' days booked'));
      if (j.photos && j.photos.length) meta.push(j.photos.length + (j.photos.length === 1 ? ' photo' : ' photos'));
      return '<article class="pj-card" onclick="bpNav(\'activejobs\');setTimeout(function(){bpProjOpen(\'' + j.id + '\')},60)">'

        + '<div class="pj-img' + (def ? ' pj-def' : '') + '">' + '<button class="pj-mark' + (j.starred ? ' on' : '') + '" title="' + (j.starred ? 'Unmark' : 'Mark this project') + '" onclick="event.stopPropagation();bpProjStar(\'' + j.id + '\')">' + (j.starred ? 'Marked' : 'Mark') + '</button>' + (def ? '<img src="' + bpCover(j, n) + '" alt="" loading="lazy"><button class="pj-addp" title="Add this project\'s own photo" onclick="event.stopPropagation();bpNav(\'activejobs\');setTimeout(function(){bpProjOpen(\'' + j.id + '\');if(window.bpProjTab)bpProjTab(\'photos\')},60)"><span class="ms">add_a_photo</span>Add photo</button>' : (window.bpPF ? bpPF.img(img, 'alt="" loading="lazy"') : '<img src="' + esc(img) + '" alt="" loading="lazy">')) + (today ? '<span class="pj-flag">Today</span>' : '') + tag + '</div>'
        + '<div class="pj-body"><div class="pj-h"><b>' + esc(j.name) + '</b>' + (crew ? '' : '<span class="pj-amt">' + money(est) + '</span>') + '</div>'
        + '<div class="pj-sub">' + esc(j.title || 'Project') + '</div>'
        + (crew ? '' : '<div class="pj-bar" title="' + money(paid) + ' of ' + money(est) + ' collected"><i style="width:' + pct + '%"></i></div>'
          + '<div class="pj-pay">' + (est > 0 ? pct + '% paid · ' + money(Math.max(est - paid, 0)) + ' due' : 'no amount set') + '</div>')
        + next + '<div class="pj-meta">' + meta.join(' · ') + '</div>' + (window.bpPermitChip && (j.permits || []).length ? '<div class="pj-meta">' + bpPermitChip(j) + '</div>' : '') + '</div></article>';
    }).join('');
    return '<div class="pj-row' + (split ? ' split' : '') + '" style="grid-template-columns:repeat(' + shown.length + ',minmax(0,1fr))">' + cards + '</div>';
  }

  window.bpProjCards = projCards;
  /* 2026-11-29: jobs with their own photos as picture cards; jobs without photos as plain
     rows (the Active jobs list's row), so no stock picture stands in for the customer's job.
     Adding a photo to a job turns its row into a card. */
  function hasPics(j) { return !!(j.photos && j.photos.length); }
  function projMixed(shown, crew) {
    var pics = shown.filter(hasPics), rest = shown.filter(function (j) { return !hasPics(j); });
    return (pics.length ? projCards(pics, crew) : '')
      + (rest.length ? '<div class="pjl pj-rows' + (pics.length ? ' after' : '') + '">' + rest.map(function (j) { return window.bpPjRow ? bpPjRow(j) : ''; }).join('') + '</div>' : '');
  }
  window.bpProjMixed = projMixed;

  /* ---------- the period the money figures cover; the owner picks ---------- */
  var PERIODS = [['month', 'This month'], ['6m', '6 months'], ['1y', '1 year']];
  function periodKey() { var v = null; try { v = localStorage.getItem('bpDashPeriod'); } catch (e) {} return PERIODS.some(function (p) { return p[0] === v; }) ? v : autoPeriod(); }
  /* No choice made yet: open on this month, unless nothing has moved this month
     yet (early in the month every card would read $0); then the shortest
     period that has money or a won job in it. */
  function autoPeriod() {
    var fin = (window.bpFinData && bpFinData()) || {}, jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var ts = function (t) { return typeof t === 'number' ? t : Date.parse(t) || 0; };
    var times = [].concat((fin.inc || []).map(function (x) { return ts(x.when); }), (fin.exp || []).map(function (x) { return ts(x.when); }),
      jobs.map(function (j) { return ts(j.wonAt); })).filter(function (t) { return t > 0; });
    var now = new Date(), y = now.getFullYear(), m = now.getMonth();
    var since = function (n) { var a = new Date(y, m - n + 1, 1).getTime(); return times.some(function (t) { return t >= a; }); };
    return since(1) ? 'month' : since(6) ? '6m' : since(12) ? '1y' : 'month';
  }
  D.period = function (v) { try { localStorage.setItem('bpDashPeriod', v); } catch (e) {} D.anim = 1; window.bpDashboard(); };
  function periodOf(k) {
    var now = new Date(), y = now.getFullYear(), m = now.getMonth(), b = [];
    var mon = function (yy, mm) { return new Date(yy, mm, 1).getTime(); };
    if (k === 'month') {
      var last = new Date(y, m + 1, 0).getDate();
      for (var d = 1; d <= last; d += 7) {
        var e = Math.min(d + 6, last);
        b.push({ label: new Date(y, m, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + (e > d ? '\u2013' + e : ''), start: new Date(y, m, d).getTime(), end: new Date(y, m, e + 1).getTime() });
      }
      return { k: k, start: mon(y, m), end: mon(y, m + 1), pStart: mon(y, m - 1), pEnd: mon(y, m), buckets: b, axis: 'Week', word: 'this month', vs: 'last month', by: 'by week' };
    }
    var n = k === '1y' ? 12 : 6;
    for (var i = n - 1; i >= 0; i--) {
      var dt = new Date(y, m - i, 1);
      b.push({ label: dt.toLocaleDateString('en-US', { month: 'short' }), start: dt.getTime(), end: mon(y, m - i + 1) });
    }
    return { k: k, start: mon(y, m - n + 1), end: mon(y, m + 1), pStart: mon(y, m - 2 * n + 1), pEnd: mon(y, m - n + 1), buckets: b, axis: 'Month',
      word: 'last ' + n + ' months', vs: 'the ' + n + ' months before', by: 'by month' };
  }
  function periodSwitch(cur) {
    return '<div class="db-per" role="group" aria-label="Period">' + PERIODS.map(function (p) {
      return '<button class="' + (p[0] === cur ? 'on' : '') + '" aria-pressed="' + (p[0] === cur) + '" onclick="BP_DASH.period(\'' + p[0] + '\')">' + p[1] + '</button>';
    }).join('') + '</div>';
  }
  var P = periodOf('month');
  function inP(t, a, b) { t = +t; return t >= a && t < b; }
  /* ---------- the four numbers ---------- */
  function monthKey(t) { var d = new Date(t); return d.getFullYear() + '-' + d.getMonth(); }
  function numbers() {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var act = jobs.filter(function (j) { return j.status === 'active'; });
    var inMotion = act.reduce(function (t, j) { return t + (+j.estimate || 0); }, 0);
    var owed = act.reduce(function (t, j) { return t + Math.max((+j.estimate || 0) - (+j.collected || 0), 0); }, 0);
    var fin; try { fin = bpFinData(); } catch (e) { fin = { inc: [], exp: [] }; }
    var mk = monthKey(Date.now());
    var inM = fin.inc.filter(function (x) { return x.when && monthKey(x.when) === mk; }).reduce(function (t, x) { return t + x.amt; }, 0);
    var outM = fin.exp.filter(function (x) { return x.when && monthKey(x.when) === mk; }).reduce(function (t, x) { return t + x.amt; }, 0);
    var pos = (window.SP && SP.pos) || [];
    var unsent = pos.filter(function (p) { return p.status === 'sent' && !p.sent_to_supplier; }).length;
    var bills = pos.filter(function (p) { return p.status === 'invoiced'; }).length;
    var tile = function (l, v, note, go, tone) { return '<div class="bpx-stat dash-tile' + (go ? ' go' : '') + '"' + (go ? ' onclick="bpNav(\'' + go + '\')"' : '') + '><div class="lbl">' + l + '</div><div class="val' + (tone ? ' ' + tone : '') + '">' + v + '</div><div class="note">' + note + '</div></div>'; };
    var supplyNote = !window.SP || !SP.loaded ? 'checking' : (unsent + bills) ? [unsent ? unsent + ' not sent' : '', bills ? bills + ' bill' + (bills === 1 ? '' : 's') + ' to check' : ''].filter(Boolean).join(', ') : 'nothing waiting';
    return '<div class="bpx-stats dash-nums">'
      + tile('In motion', act.length + '<small>' + (act.length === 1 ? ' project' : ' projects') + '</small>', money(inMotion) + ' of work', 'activejobs')
      + tile('Owed to you', money(owed), owed ? 'on active projects' : 'all collected', owed ? 'finances' : null, owed ? 'blue' : '')
      + tile('This month', money(inM - outM), money(inM) + ' in, ' + money(outM) + ' out', 'finances', inM - outM < 0 ? 'neg' : '')
      + tile('Materials', (window.SP && SP.loaded) ? String(unsent + bills) : '&middot;', supplyNote, 'supplyorders', (unsent + bills) ? 'warn' : '')
      + '</div>';
  }

  /* ---------- charts ----------
     These go through bpChart, the same as Finances and Orders: one palette,
     one hover layer, a table under each. The dashboard used to draw its own
     bars, which meant two chart languages in one product. */
  function moneyChart() {
    var fin; try { fin = bpFinData(); } catch (e) { return ''; }
    var inM = bpChart.byMonth(fin.inc, 6, function (x) { return x.when; }, function (x) { return x.amt; });
    var outM = bpChart.byMonth(fin.exp, 6, function (x) { return x.when; }, function (x) { return x.amt; });
    var months = inM.values.filter(function (v, i) { return v > 0 || outM.values[i] > 0; }).length;
    var totalIn = inM.values.reduce(function (t, v) { return t + v; }, 0);
    var totalOut = outM.values.reduce(function (t, v) { return t + v; }, 0);
    var net = totalIn - totalOut;
    var kept = (net >= 0 ? money(net) + ' kept' : money(-net) + ' down');

    if (!months) return '<div class="bpx-panel">' + bpChart.empty({
      title: 'Money in and out',
      empty: 'Nothing logged yet. Collect on a job, or photograph a supply bill, and six months of it appears here.',
    }) + '</div>';

    /* One or two months of history makes a six-column time series mostly
       empty air. Until there is a trend to draw, show where the money
       actually went, which is full from the first week. */
    if (months < 3) {
      var cat = {};
      fin.exp.forEach(function (x) { if (x.when) { var c = x.type || 'Other'; cat[c] = (cat[c] || 0) + x.amt; } });
      var rows = Object.keys(cat).map(function (c) { return { label: c, value: cat[c] }; });
      if (!rows.length) rows = [{ label: 'Money in', value: totalIn }];
      return '<div class="bpx-panel">' + bpChart.ranked({
        title: 'Where the money went',
        lead: kept + ' so far · a month or two more and this becomes income against costs, month by month',
        rows: rows, fmt: money, axis: 'Category',
      }) + '</div>';
    }

    return '<div class="bpx-panel">' + bpChart.line({
      title: 'Money in and out',
      lead: 'last six months · ' + kept,
      x: { label: 'Month', values: inM.labels },
      series: [{ name: 'Money in', values: inM.values }, { name: 'Money out', values: outM.values }],
      fmt: money, height: 200,
    }) + '</div>';
  }
  /* Each finished job as a pair of thin columns, what came in beside what
     it cost: the same marks and the same two colors as Money in and out,
     so the two charts read as one. The profit sits over each pair. */
  function jobsChart() {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var all = jobs.filter(function (j) { return j.status === 'done' && j.collected != null && inP(j.doneAt, P.start, P.end); })
      .sort(function (a, b) { return (+b.doneAt || 0) - (+a.doneAt || 0); });
    var T = 'What each job cost, and what it brought in';
    if (!all.length) return '<div class="bpx-panel">' + bpChart.empty({ title: T,
      empty: (jobs.some(function (j) { return j.status === 'done'; }) ? 'No job finished ' + P.word + '. ' : '') + 'Mark a project done and put in what you collected. Each one shows here with its costs beside it.' }) + '</div>';
    var rows = all.map(function (j) {
      var c = +j.collected || 0, e = (j.expenses || []).reduce(function (t, x) { return t + (+x.amt || 0); }, 0);
      return { j: j, c: c, e: e, p: c - e };
    });
    var kept = rows.reduce(function (t, r) { return t + r.p; }, 0);
    var shown = rows.slice(0, 8).reverse();
    var last = function (r) { var w = String(r.j.name || r.j.title || 'Job').trim().split(/\s+/); return w[w.length - 1]; };
    var sgn = function (v) { return (v < 0 ? '\u2212' : '+') + bpChart.compact(Math.abs(v), true); };
    return '<div class="bpx-panel">' + bpChart.columns({
      title: T,
      lead: rows.length + (rows.length === 1 ? ' finished job' : ' finished jobs') + ' \u00b7 ' + money(kept) + ' kept' + (rows.length > shown.length ? ' \u00b7 latest ' + shown.length + ' shown' : ''),
      x: { label: 'Job', values: shown.map(last) },
      series: [{ name: 'What you collected', values: shown.map(function (r) { return r.c; }) }, { name: 'What it cost', values: shown.map(function (r) { return r.e; }) }],
      groupCaps: shown.map(function (r) { return sgn(r.p); }),
      notes: shown.map(function (r) { var tt = String(r.j.title || '').trim(); return (tt ? (tt.length > 22 ? tt.slice(0, 21) + '\u2026' : tt) + ' \u00b7 kept ' : 'Kept ') + (r.p < 0 ? '\u2212' : '') + money(Math.abs(r.p)) + (r.c > 0 ? ' (' + Math.round(r.p / r.c * 100) + '%)' : ''); }),
      fmt: money, height: 220,
    }) + '</div>';
  }

  /* ---------- today: appointments and crews ---------- */
  function today() {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var iso = new Date().toISOString().slice(0, 10);
    var crews = jobs.filter(function (j) { return j.status === 'active' && j.sched && (j.sched.dates || []).indexOf(iso) >= 0; });
    var ap = D.appts;
    var rows = [];
    crews.forEach(function (j) { rows.push({ t: (j.sched.time ? esc(j.sched.time) : 'All day'), w: esc(j.name) + (j.title ? ', ' + esc(j.title) : ''), s: 'Crew on site', go: 'activejobs' }); });
    (ap || []).slice(0, 4).forEach(function (a) { rows.push({ t: esc(a.time || ''), w: esc(a.name || 'Appointment'), s: esc(a.what || 'Inspection'), go: 'calendar' }); });
    if (!rows.length && ap === undefined && live()) return '';
    return '<div class="bpx-panel"><div class="bpx-ptitle">Today<span class="lg2">' + new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) + '</span></div>'
      + (rows.length ? '<div class="dash-today">' + rows.map(function (r) { return '<div class="dash-ev" onclick="bpNav(\'' + r.go + '\')"><b>' + r.t + '</b><div><span>' + r.w + '</span><small>' + r.s + '</small></div></div>'; }).join('') + '</div>'
        : '<div class="dash-empty">Nothing booked today.</div>') + '</div>';
  }

  /* ---------- needs attention (2026-11-13): built like This week beside it.
     The most urgent thing is a blue tile (its number big, a white pill to act
     on it), anything else is a row of the same white glass as the day pills,
     and the checks that came back fine fill the rest as small tiles. ---------- */
  function attention() {
    var rows = attRows();
    var head = '<div class="bpx-ptitle">Needs you' + (rows.length ? '<span class="nyc-n">' + rows.length + '</span>' : '') + '</div>';
    if (!rows.length) return '<div class="bpx-panel nyc">' + head
      + '<div class="nyc-hero calm"><span class="nyc-top"><span class="nyc-tag"><i></i>All clear</span></span>'
      + '<span class="nyc-big">Caught up</span><span class="nyc-sub">Nothing is waiting on you right now.</span></div>'
      + chips([], 4) + '</div>';
    var r0 = rows[0], more = rows.slice(1, 3);
    var hero = '<button type="button" class="nyc-hero ' + (r0.tone || 'info') + '" onclick="bpNav(\'' + r0.go + '\')">'
      + '<span class="nyc-top"><span class="nyc-tag"><i></i>' + (r0.cat || 'Waiting') + '</span><em>' + (r0.cta || 'Open') + '<span class="ms">arrow_forward</span></em></span>'
      + '<span class="nyc-big">' + (r0.big || r0.n) + '</span>'
      + '<span class="nyc-sub">' + (r0.sub || r0.t) + '</span></button>';
    var list = more.map(function (r) {
      return '<button type="button" class="nyc-row ' + (r.tone || 'info') + '" onclick="bpNav(\'' + r.go + '\')"><span class="nyc-ic"><span class="ms">' + r.ico + '</span></span>'
        + '<span class="nyc-tx"><b>' + (r.big || r.n) + '</b> ' + (r.sub || r.t) + '</span><span class="ms nyc-ch">chevron_right</span></button>';
    }).join('') + (rows.length > 3 ? '<button type="button" class="nyc-more" onclick="bpNav(\'' + rows[3].go + '\')">+ ' + (rows.length - 3) + ' more waiting</button>' : '');
    return '<div class="bpx-panel nyc">' + head + hero + list + chips(rows, rows.length === 1 ? 4 : rows.length === 2 ? 2 : 0) + '</div>';
  }
  /* what was checked and came back fine, so a quiet day still reads as a checklist */
  function chips(rows, max) {
    if (!max) return '';
    var has = function (cat) { return rows.some(function (r) { return r.cat === cat; }); };
    var ok = [['Overdue payment', 'Paid on time'], ['Waiting on a signature', 'Contracts signed'], ['Materials order', 'Orders sent'], ['Supply bill', 'Bills matched'], ['Messages', 'Messages answered'], ['Ready to invoice', 'Invoices sent']]
      .filter(function (x) { return !has(x[0]); }).slice(0, max);
    return '<div class="nyc-lab">All clear</div><div class="nyc-chips">' + ok.map(function (x) { return '<span><span class="ms">check</span>' + x[1] + '</span>'; }).join('') + '</div>';
  }
  function attRows() {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [], rows = [];
    var todayIso = new Date().toISOString().slice(0, 10);
    var late = jobs.filter(function (j) { return j.status === 'active' && j.sched && j.sched.target && String(j.sched.target) < todayIso && ((+j.estimate || 0) - (+j.collected || 0)) > 0; });
    if (late.length) rows.push({ ico: 'schedule', n: late.length, t: late.length === 1 ? money((+late[0].estimate || 0) - (+late[0].collected || 0)) + ' still owed on ' + esc(late[0].name) + ', past its target date' : late.length + ' projects past their target date with money owed', go: 'activejobs', tone: 'bad', cat: 'Overdue payment', cta: 'Collect', big: money(late.reduce(function (t, j) { return t + (+j.estimate || 0) - (+j.collected || 0); }, 0)), sub: late.length === 1 ? 'still owed by ' + esc(late[0].name) + ', past its target date' : 'owed on ' + late.length + ' projects past their target date' });
    /* the customer said yes, but no job or invoice has started from it yet */
    var yes = jobs.filter(function (j) { return j.status === 'quote' && j.quote && j.quote.status === 'accepted'; });
    if (yes.length) rows.push({ ico: 'task_alt', n: yes.length, t: yes.length === 1 ? esc(yes[0].name || 'A customer') + ' approved ' + esc(yes[0].title || 'an estimate') + '. Send the deposit invoice' : yes.length + ' approved estimates ready to invoice', go: 'invoices', tone: 'good', cat: 'Ready to invoice', cta: 'Invoice', sub: yes.length === 1 ? 'approved estimate, ' + esc(yes[0].name || 'a customer') + '. Send the deposit invoice' : 'approved estimates ready to invoice' });
    var waiting = (D.contracts || []).filter(function (c) { return c.status === 'sent' || c.status === 'viewed'; });
    if (waiting.length) rows.push({ ico: 'draw', n: waiting.length, t: waiting.length === 1 ? (esc(waiting[0].customer_name || waiting[0].title) + ' has not signed yet' + (waiting[0].status === 'viewed' ? ' (opened it)' : '')) : waiting.length + ' contracts waiting for a signature', go: 'activejobs', cat: 'Waiting on a signature', cta: 'View', sub: waiting.length === 1 ? 'contract waiting on ' + esc(waiting[0].customer_name || waiting[0].title) + (waiting[0].status === 'viewed' ? ' (opened it)' : '') : 'contracts waiting for a signature' });
    var pos = (window.SP && SP.pos) || [];
    var unsent = pos.filter(function (p) { return p.status === 'sent' && !p.sent_to_supplier; }).length, bills = pos.filter(function (p) { return p.status === 'invoiced'; }).length;
    if (unsent) rows.push({ ico: 'outgoing_mail', n: unsent, t: unsent === 1 ? 'One materials order has not been sent to the supply house' : unsent + ' materials orders not sent to the supply house', go: 'supplyorders', tone: 'warn', cat: 'Materials order', cta: 'Send', sub: unsent === 1 ? 'materials order not sent to the supply house' : 'materials orders not sent to the supply house' });
    if (bills) rows.push({ ico: 'receipt_long', n: bills, t: bills === 1 ? 'One supply bill to check against its order' : bills + ' supply bills to check', go: 'supplyorders', cat: 'Supply bill', cta: 'Check', sub: bills === 1 ? 'supply bill to check against its order' : 'supply bills to check against their orders' });
    if (D.unread) rows.push({ ico: 'chat', n: D.unread, t: D.unread === 1 ? 'One message waiting for a reply' : D.unread + ' messages waiting for a reply', go: 'messaging', cat: 'Messages', cta: 'Reply', sub: D.unread === 1 ? 'message waiting for a reply' : 'messages waiting for a reply' });
    if (D.deals && D.deals.n) rows.push({ ico: 'handshake', n: D.deals.n, t: D.deals.n + (D.deals.n === 1 ? ' estimate' : ' estimates') + ' sent, not approved yet' + (D.deals.v ? ', ' + money(D.deals.v) : ''), go: 'closedeals', cat: 'Estimates out', cta: 'Follow up', sub: (D.deals.n === 1 ? 'estimate' : 'estimates') + ' out, not approved yet' + (D.deals.v ? ', ' + money(D.deals.v) : '') });
    return rows;
  }

  /* ---------- this week: crews and appointments, day by day ---------- */

  /* ---------- this week's pace: a segmented ring, one colored segment per
     thing that moves a contractor forward, each filling toward an ordinary
     week's worth. The centre is the average, counted up. ---------- */
  var WK_SEG = [
    { k: 'leads', t: 'New leads', c: '#096D4F', goal: 5, go: 'contacts' },
    { k: 'est', t: 'Estimates sent', c: '#3EA788', goal: 3, go: 'estimates' },
    { k: 'signed', t: 'Signed', c: '#13A27E', goal: 1, go: 'closedeals' },
    { k: 'paid', t: 'Collected', c: '#2f3338', goal: 0, go: 'finances', money: true }
  ];
  function weekPace() {
    var fin = (window.bpFinData && bpFinData()) || { inc: [] }, now = Date.now(), wk = 7 * 864e5;
    var tsOf = function (x) { var t = x.when; return typeof t === 'number' ? t : Date.parse(t) || 0; };
    var paid = (fin.inc || []).filter(function (x) { return now - tsOf(x) < wk; }).reduce(function (t, x) { return t + (+x.amt || 0); }, 0);
    var past = (fin.inc || []).filter(function (x) { var a = now - tsOf(x); return a >= wk && a < 9 * wk; }).reduce(function (t, x) { return t + (+x.amt || 0); }, 0) / 8;
    var W = D.wk || {}, vals = { leads: +W.leads || 0, est: +W.est || 0, signed: +W.signed || 0, paid: paid };
    var goals = { leads: 5, est: 3, signed: 1, paid: Math.max(past, 1500) };
    /* an empty week shows a clearly-labelled example, so the gauge never sits at zero looking broken */
    var sample = !vals.leads && !vals.est && !vals.signed && !vals.paid;
    if (sample) { vals = { leads: 4, est: 2, signed: 1, paid: 6200 }; goals.paid = Math.max(goals.paid, 9000); }
    var fill = WK_SEG.map(function (g) { return Math.min(1, vals[g.k] / goals[g.k]); });
    var score = Math.round(fill.reduce(function (t, v) { return t + v; }, 0) / fill.length * 100);
    /* the sales-dashboard reel's gauge: a half circle of tick marks, the lit
       arc sweeps up to the score and a knob rides its tip */
    var cx = 110, cy = 104, R = 78, ticks = '';
    for (var i = 0; i <= 40; i++) {
      var a = Math.PI - i * Math.PI / 40, long = i % 5 === 0, r1 = R + 13, r2 = R + (long ? 23 : 19);
      ticks += '<line class="wg-t' + (i / 40 <= score / 100 && score ? ' on' : '') + '" style="--d:' + (i * 18) + 'ms" x1="' + (cx + r1 * Math.cos(a)).toFixed(1) + '" y1="' + (cy - r1 * Math.sin(a)).toFixed(1) + '" x2="' + (cx + r2 * Math.cos(a)).toFixed(1) + '" y2="' + (cy - r2 * Math.sin(a)).toFixed(1) + '"/>';
    }
    var arc = 'M' + (cx - R) + ' ' + cy + ' A' + R + ' ' + R + ' 0 0 1 ' + (cx + R) + ' ' + cy;
    var word = score >= 80 ? 'Strong week' : score >= 50 ? 'On pace' : score > 0 ? 'Getting going' : 'Quiet so far';
    var rows = WK_SEG.map(function (g, i) {
      var v = g.money ? money(vals[g.k]) : String(vals[g.k]);
      return '<button type="button" class="wk-row" onclick="bpNav(\'' + g.go + '\')"><i style="background:' + g.c + '"></i><span>' + g.t + '</span><b>' + v + '</b>'
        + '<span class="wk-bar"><em style="background:' + g.c + ';--w:' + Math.round(fill[i] * 100) + '%"></em></span></button>';
    }).join('');
    return '<div class="bpx-panel wk' + (sample ? ' wk-sample' : '') + '"><div class="bpx-ptitle">Week pace<span class="lg2">' + (sample ? '<span class="wk-tag">Sample</span>' : 'last 7 days') + '</span></div>'
      + '<div class="wk-body"><div class="wg"><svg viewBox="0 0 220 120" aria-hidden="true"><defs><linearGradient id="wgGrad" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#9FDFCC"/><stop offset="1" stop-color="#096D4F"/></linearGradient></defs>'
      + ticks + '<path class="wg-trk" d="' + arc + '"/><path class="wg-arc" pathLength="100" d="' + arc + '" style="--s:' + score + '"/>'
      + '<g class="wg-knob" style="--deg:' + (score * 1.8) + 'deg;transform-origin:' + cx + 'px ' + cy + 'px"><circle cx="' + (cx - R) + '" cy="' + cy + '" r="10"/><circle class="in" cx="' + (cx - R) + '" cy="' + cy + '" r="4.5"/></g></svg>'
      + '<div class="wg-mid"><b class="wk-num" data-cu>' + score + '</b><small>' + word + ' &middot; of 100</small></div></div>'
      + '<div class="wk-rows" role="list" aria-label="This week: ' + score + ' out of 100">' + rows + '</div></div>'
      + (sample ? '<div class="wk-note"><span class="ms">info</span>Example week (sample). Your own numbers show here as leads, estimates and payments come in.</div>' : '') + '</div>';
  }
  function week() {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var days = [], now = new Date();
    for (var i = 0; i < 7; i++) { var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12); days.push({ iso: d.toISOString().slice(0, 10), d: d }); }
    var idx = {}; days.forEach(function (d, i) { idx[d.iso] = i; });
    var wd = function (i) { return i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : days[i].d.toLocaleDateString('en-US', { weekday: 'short' }); };
    var short = function (i) { return days[i].d.toLocaleDateString('en-US', { weekday: 'short' }); };
    /* each job once, at its next booked day this week, with the span of its days */
    var items = [], todayN = 0, booked = {};
    jobs.forEach(function (j) {
      if (j.status !== 'active' || !j.sched) return;
      var on = (j.sched.dates || []).map(function (x) { return idx[x]; }).filter(function (x) { return x !== undefined; }).sort(function (a, b) { return a - b; });
      if (!on.length) return;
      if (on[0] === 0) todayN++;
      on.forEach(function (x) { booked[x] = (booked[x] || '') + 'c'; });
      var all = (j.sched.dates || []).slice().sort(), pos = all.indexOf(days[on[0]].iso) + 1;
      items.push({ k: 'c', at: on[0], t: j.sched.time || 'All day', name: j.name || 'Project', sub: j.title || 'Crew on site',
        span: on.length > 1 ? short(on[0]) + '–' + short(on[on.length - 1]) : '', tag: all.length > 1 ? 'Day ' + pos + ' of ' + all.length : '', id: j.id });
    });
    (D.events || []).forEach(function (a) {
      var k = idx[String(a.start || '').slice(0, 10)]; if (k === undefined) return;
      if (k === 0) todayN++;
      booked[k] = (booked[k] || '') + 'a';
      items.push({ k: 'a', at: k, t: a.time || '', name: a.name || 'Appointment', sub: a.what || 'Inspection', span: '', tag: '' });
    });
    items.sort(function (a, b) { return a.at - b.at || String(a.t).localeCompare(String(b.t)); });
    var t0 = days[0].d;
    var tile = '<button type="button" class="wka-day" onclick="bpNav(\'calendar\')"><b>' + t0.getDate() + '</b><span class="wka-dl"><small>' + t0.toLocaleDateString('en-US', { weekday: 'long' }) + '</small>'
      + '<span>' + t0.toLocaleDateString('en-US', { month: 'long' }) + '</span></span>'
      + '<em>' + (todayN ? todayN + (todayN === 1 ? ' thing' : ' things') + ' today' : 'Nothing today') + '</em></button>';
    /* the whole week at a glance: a letter, the date, a dot for each kind of thing booked */
    var strip = '<div class="wka-strip">' + days.map(function (d, i) {
      var b = booked[i] || '';
      return '<span class="' + (i === 0 ? 'today' : '') + (b ? ' on' : '') + '"><small>' + d.d.toLocaleDateString('en-US', { weekday: 'narrow' }) + '</small><b>' + d.d.getDate() + '</b><i>'
        + (b.indexOf('c') >= 0 ? '<u class="c"></u>' : '') + (b.indexOf('a') >= 0 ? '<u class="a"></u>' : '') + '</i></span>';
    }).join('') + '</div>';
    var list = items.length
      ? items.slice(0, 4).map(function (it) {
          return '<button type="button" class="wka-it ' + it.k + '" onclick="' + (it.id ? 'window.bpProjOpen?bpProjOpen(\'' + esc(it.id) + '\'):bpNav(\'activejobs\')' : 'bpNav(\'calendar\')') + '">'
            + '<span class="wka-when"><b>' + esc(wd(it.at)) + '</b><small>' + esc(it.t) + '</small></span>'
            + '<span class="wka-what"><b>' + esc(it.name) + '</b><small>' + esc(it.sub) + (it.span ? ' · ' + esc(it.span) : '') + '</small></span>'
            + (it.tag ? '<span class="wka-tag">' + esc(it.tag) + '</span>' : '') + '</button>';
        }).join('') + (items.length > 4 ? '<div class="wka-more">+' + (items.length - 4) + ' more this week</div>' : '')
      : '<div class="wka-none"><span class="ms">event_available</span><b>Nothing booked this week</b><button type="button" class="bpx-linkbtn" onclick="bpNav(\'calendar\')">Schedule a crew →</button></div>';
    var range = t0.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' – ' + days[6].d.toLocaleDateString('en-US', { month: days[6].d.getMonth() === t0.getMonth() ? undefined : 'short', day: 'numeric' });
    return '<div class="bpx-panel wka"><div class="bpx-ptitle">This week<span class="lg2">' + range + '</span></div>'
      + '<div class="wka-body"><div class="wka-left">' + tile + strip + '</div><div class="wka-list"><div class="wka-h">Coming up</div>' + list + '</div></div></div>';
  }
  window.bpDashDay = function (btn, i) {
    var card = btn.closest('.twk'); if (!card) return;
    card.querySelectorAll('.twk-d').forEach(function (b) { var on = b === btn; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    card.querySelectorAll('.twk-day').forEach(function (d) { d.hidden = +d.getAttribute('data-i') !== i; });
  };

  /* ---------- recent: what happened, newest first, from timestamps we already keep ---------- */
  function activity() {
    var ev = actRows();
    var ago = function (t) { var m = Math.round((Date.now() - t) / 60000); if (m < 60) return m + 'm'; var h = Math.round(m / 60); if (h < 24) return h + 'h'; var d = Math.round(h / 24); return d + 'd'; };
    return '<div class="bpx-panel"><div class="bpx-ptitle">Recent<span class="lg2">newest first</span></div>'
      + (ev.length ? '<div class="dash-act">' + ev.map(function (e) { return '<div class="dash-act-r" onclick="bpNav(\'' + e.go + '\')"><small>' + ago(e.t) + '</small><span>' + e.txt + '</span></div>'; }).join('') + '</div>'
        : '<div class="dash-empty">As you order materials, send contracts and finish jobs, they show here.</div>') + '</div>';
  }
  function actRows() {
    var ev = [], jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var add = function (t, txt, go) { if (t && !isNaN(t)) ev.push({ t: t, txt: txt, go: go }); };
    ((window.SP && SP.pos) || []).forEach(function (p) {
      var sup = window.SP && SP.supById && SP.supById(p.supplier_id);
      add(Date.parse(p.reconciled_at), 'Bill from ' + esc(sup ? sup.name : 'a supplier') + ' matched to ' + esc(p.job_name || 'the account') + ', ' + money(p.invoice_total || p.total), 'supplyorders');
      add(Date.parse(p.sent_at), 'Ordered ' + money(p.total) + ' of materials from ' + esc(sup ? sup.name : 'a supplier') + (p.job_name ? ' for ' + esc(p.job_name) : ''), 'supplyorders');
    });
    (D.contracts || []).forEach(function (c) {
      add(Date.parse(c.signed_at), esc(c.customer_name || c.title) + ' signed the contract' + (c.amount ? ', ' + money(c.amount) : ''), 'activejobs');
      add(Date.parse(c.sent_at), 'Contract sent to ' + esc(c.customer_name || c.title), 'activejobs');
    });
    jobs.forEach(function (j) {
      add(+j.doneAt, esc(j.name) + ' marked done' + (j.collected != null ? ', ' + money(j.collected) + ' collected' : ''), 'finances');
      add(+j.wonAt, esc(j.name) + ' won' + (j.estimate ? ', ' + money(j.estimate) : ''), 'activejobs');
    });
    ev.sort(function (a, b) { return b.t - a.t; });
    return ev.slice(0, 7);
  }
  /* the top bar's bell: what needs you, then what happened (portal/shell.js) */
  D.feed = function () {
    var undo = demoShim(live() && !hasOwnData());
    try { return { needs: attRows(), recent: actRows() }; } catch (e) { return { needs: [], recent: [] }; } finally { if (undo) undo(); }
  };

  /* ---------- the foot: four figures about the business, not the day ---------- */
  function footStats() {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [], mk = monthKey(Date.now());
    var wonM = jobs.filter(function (j) { return j.wonAt && monthKey(+j.wonAt) === mk; });
    var wonVal = wonM.reduce(function (t, j) { return t + (+j.estimate || 0); }, 0);
    var doneM = jobs.filter(function (j) { return j.doneAt && monthKey(+j.doneAt) === mk; });
    var doneVal = doneM.reduce(function (t, j) { return t + (+j.collected || 0); }, 0);
    var sized = jobs.filter(function (j) { return (+j.estimate || 0) > 0; });
    var avg = sized.length ? sized.reduce(function (t, j) { return t + (+j.estimate || 0); }, 0) / sized.length : 0;
    var t = function (l, v, note, go) { return '<div class="bpx-stat dash-tile' + (go ? ' go' : '') + '"' + (go ? ' onclick="bpNav(\'' + go + '\')"' : '') + '><div class="lbl">' + l + '</div><div class="val">' + v + '</div><div class="note">' + note + '</div></div>'; };
    return '<div class="bpx-stats dash-nums db-foot">'
      + t('New leads this month', D.leads ? D.leads.n : '&mdash;', D.leads ? 'from your website and phone line' : 'connect your phone line to count these', 'contacts')
      + t('Appointments this month', D.leads ? D.leads.a : '&mdash;', D.leads ? 'booked through ' + (window.BP_AI_NAME || 'Lisa') : (window.BP_AI_NAME || 'Lisa') + '\'s bookings land here', 'calendar')
      + t('Won this month', String(wonM.length), wonM.length ? money(wonVal) + ' of work' : 'nothing marked won yet', 'activejobs')
      + t('Average job', avg ? money(avg) : '&middot;', sized.length ? 'across ' + sized.length + (sized.length === 1 ? ' priced job' : ' priced jobs') : 'put a price on a job to see this', 'activejobs')
      + '</div>'
      + (doneM.length ? '<div class="dash-foot-note">' + doneM.length + (doneM.length === 1 ? ' project' : ' projects') + ' finished this month, ' + money(doneVal) + ' collected.</div>' : '');
  }

  /* ---------- the top line: who, when, and the three things started from here ---------- */
  function topline() {
    var co = ((window.bpSettingsGet && bpSettingsGet().company) || {});
    var h = new Date().getHours();
    var greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    return '<div class="db-top"><div><div class="db-greet">' + esc(greet) + (bpFirstName() ? ', ' + esc(bpFirstName()) : '') + '</div>'
      + '<div class="db-date">' + new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + '</div></div>'
      + '<div class="db-acts">' + periodSwitch(periodKey()) + '<button class="bpx-btn ghost" onclick="window.bpInvOpen&&bpInvOpen()">Send invoice</button>'
      + (locked('activejobs') ? '' : '<button class="bpx-btn ghost" onclick="bpNav(\'activejobs\')">Add job</button>')
      + '<button class="bpx-btn bp-cta" onclick="bpNav(\'estimates\')">New estimate</button></div></div>';
  }

  /* ---------- four numbers, two by two, in one card ---------- */
  function kpis() {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [], act = jobs.filter(function (j) { return j.status === 'active'; });
    var fin; try { fin = bpFinData(); } catch (e) { fin = { inc: [], exp: [] }; }
    var inM = fin.inc.filter(function (x) { return inP(x.when, P.start, P.end); }).reduce(function (t, x) { return t + x.amt; }, 0);
    var outM = fin.exp.filter(function (x) { return inP(x.when, P.start, P.end); }).reduce(function (t, x) { return t + x.amt; }, 0);
    var owed = act.reduce(function (t, j) { return t + Math.max((+j.estimate || 0) - (+j.collected || 0), 0); }, 0);
    var inMotion = act.reduce(function (t, j) { return t + (+j.estimate || 0); }, 0);
    var net = inM - outM;
    var k = function (lbl, val, sub, go, tone) {
      return '<div class="db-k" onclick="bpNav(\'' + go + '\')"><span class="db-kl">' + lbl + '</span><span class="db-kv' + (tone ? ' ' + tone : '') + '">' + val + '</span><span class="db-ks">' + sub + '</span></div>';
    };
    return '<div class="bpx-panel db-kpis">'
      + k('Kept ' + P.word, money(net), money(inM) + ' in · ' + money(outM) + ' out', 'finances', net < 0 ? 'neg' : 'blue')
      + k('Owed to you', money(owed), owed ? 'on active projects' : 'all collected', 'finances')
      + k('In motion', String(act.length), money(inMotion) + ' of work', 'activejobs')
      + k('Quotes out', D.deals ? String(D.deals.n) : '&middot;', D.deals && D.deals.v ? money(D.deals.v) + ' quoted' : 'estimates out', 'closedeals')
      + '</div>';
  }

  /* ---------- money in and out, month by month, as columns ---------- */
  function flow() {
    var fin; try { fin = bpFinData(); } catch (e) { return ''; }
    var inM = bpChart.byBuckets(fin.inc, P.buckets, function (x) { return x.when; }, function (x) { return x.amt; });
    var outM = bpChart.byBuckets(fin.exp, P.buckets, function (x) { return x.when; }, function (x) { return x.amt; });
    var any = inM.values.concat(outM.values).some(function (v) { return v > 0; });
    if (!any) return '<div class="bpx-panel">' + bpChart.empty({ title: 'Money in and out', empty: 'Nothing in or out ' + P.word + '. Collect on a job or log an expense, and it lines up here.' }) + '</div>';
    var net = inM.values.reduce(function (t, v) { return t + v; }, 0) - outM.values.reduce(function (t, v) { return t + v; }, 0);
    return '<div class="bpx-panel">' + bpChart.columns({
      title: 'Money in and out', lead: P.word + ' ' + P.by + ' · ' + (net >= 0 ? money(net) + ' kept' : money(-net) + ' down'),
      x: { label: P.axis, values: inM.labels },
      series: [{ name: 'Money in', values: inM.values }, { name: 'Money out', values: outM.values }],
      fmt: money, height: 230,
    }) + '</div>';
  }

  /* ---------- the pipeline: where the work is, in dollars ---------- */
  function pipeline() {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var act = jobs.filter(function (j) { return j.status === 'active'; });
    var owed = act.reduce(function (t, j) { return t + Math.max((+j.estimate || 0) - (+j.collected || 0), 0); }, 0);
    var got = act.reduce(function (t, j) { return t + (+j.collected || 0); }, 0);
    var quoted = D.deals ? +D.deals.v || 0 : 0;
    var rows = [{ label: 'Quoted', value: quoted }, { label: 'Owed', value: owed }, { label: 'Paid', value: got }];
    if (!rows.some(function (r) { return r.value > 0; })) return '<div class="bpx-panel">' + bpChart.empty({ title: 'Your pipeline', empty: 'Send an estimate or win a project and it shows up here, quoted to collected.' }) + '</div>';
    return '<div class="bpx-panel">' + bpChart.donut({
      title: 'Your pipeline', lead: 'quoted to collected', rows: rows, fixed: true, ordinal: true, fmt: money,
      centreNote: 'in the pipeline', axis: 'Stage',
    }) + '</div>';
  }

  /* ---------- where the money goes ---------- */
  function spend() {
    var fin; try { fin = bpFinData(); } catch (e) { return ''; }
    var cat = {};
    fin.exp.forEach(function (x) { if (inP(x.when, P.start, P.end)) { var c = x.type || 'Other'; cat[c] = (cat[c] || 0) + x.amt; } });
    var rows = Object.keys(cat).map(function (c) { return { label: c, value: cat[c] }; });
    if (!rows.length) return '<div class="bpx-panel">' + bpChart.empty({ title: 'Where the money goes', empty: 'Log an expense or match a supply bill and your costs break down here.' }) + '</div>';
    return '<div class="bpx-panel">' + bpChart.ranked({ title: 'Where the money goes', lead: P.word, rows: rows, fmt: money, axis: 'Category', max: 6 }) + '</div>';
  }

  /* ---------- month-by-month series, for sparklines and the smaller charts ---------- */
  function monthly() {
    var fin; try { fin = bpFinData(); } catch (e) { fin = { inc: [], exp: [] }; }
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var W = function (x) { return x.when; }, A = function (x) { return x.amt; };
    var Jw = function (j) { return +j.wonAt; }, won = jobs.filter(function (j) { return j.wonAt; });
    var inM = bpChart.byBuckets(fin.inc, P.buckets, W, A), outM = bpChart.byBuckets(fin.exp, P.buckets, W, A);
    var wonN = bpChart.byBuckets(won, P.buckets, Jw, function () { return 1; });
    var wonV = bpChart.byBuckets(won, P.buckets, Jw, function (j) { return +j.estimate || 0; });
    /* projects running at some point in each period: won before it ended, not finished before it began */
    var runs = jobs.filter(function (j) { return j.wonAt && j.status !== 'lost' && j.status !== 'quote'; });
    var actIn = function (a, b) { return runs.filter(function (j) { return +j.wonAt < b && (!j.doneAt || +j.doneAt >= a); }).length; };
    var act = P.buckets.map(function (bk) { return actIn(bk.start, bk.end); });
    var sum = function (rows, a, b, get, val) { return rows.reduce(function (t, r) { return t + (inP(get(r), a, b) ? val(r) : 0); }, 0); };
    var tot = function (a, b) {
      var i = sum(fin.inc, a, b, W, A), o = sum(fin.exp, a, b, W, A);
      return { inc: i, out: o, net: i - o, won: sum(won, a, b, Jw, function () { return 1; }), wonV: sum(won, a, b, Jw, function (j) { return +j.estimate || 0; }), act: actIn(a, b) };
    };
    return { labels: inM.labels, inc: inM.values, out: outM.values, net: inM.values.map(function (v, i) { return v - outM.values[i]; }),
      won: wonN.values, wonV: wonV.values, act: act, cur: tot(P.start, P.end), prev: tot(P.pStart, P.pEnd), fin: fin, jobs: jobs };
  }
  /* A headline figure with its trend: the total for the period, a delta
     chip against the period before it (colored by whether that direction
     is good, arrowed so color is never alone), and a sparkline of the
     period's weeks or months. */
  /* The four money cards, laid out like the sales-dashboard reel: the label,
     the big number, a change pill "vs last month", a small chart on the right
     (bars that rise, or a line that draws), and a "See ..." link under a
     dotted rule. All four cards wear the same white. */
  function miniViz(vals, kind, o) {
    o = o || {};
    var labels = o.labels || [], fmt = o.fmt || money, pts = [];
    vals = (vals || []).map(function (v) { return +v || 0; });
    if (!vals.length || !vals.some(function (v) { return v; })) return '<svg class="cb-svg" viewBox="0 0 96 48" aria-hidden="true"><path class="cb-flat" d="M4 40H92"/></svg>';
    var mx = Math.max.apply(null, vals) || 1, n = vals.length, out = '';
    if (kind === 'fat') {
      var v3 = vals.slice(-3), m3 = Math.max.apply(null, v3) || 1;
      var l3 = labels.slice(-3);
      v3.forEach(function (v, i) { var h = Math.max(6, v / m3 * 40), x = 30 + i * 20; pts.push([x + 7, 44 - h, l3[i] || '', fmt(v)]); out += '<rect class="cb-bar' + (i === v3.length - 1 ? ' on' : '') + '" data-i="' + i + '" style="--d:' + (i * 90) + 'ms" x="' + x + '" y="' + (44 - h) + '" width="14" height="' + h + '" rx="5"/>'; });
    } else if (kind === 'thin') {
      var w = 88 / n;
      vals.forEach(function (v, i) { var h = Math.max(4, v / mx * 40); pts.push([6 + i * w + w / 2, 44 - h, labels[i] || '', fmt(v)]); out += '<rect class="cb-bar' + (i === n - 1 ? ' on' : '') + '" data-i="' + i + '" style="--d:' + (i * 40) + 'ms" x="' + (6 + i * w + w * .2).toFixed(1) + '" y="' + (44 - h).toFixed(1) + '" width="' + (w * .6).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.6"/>'; });
    } else if (kind === 'lolli') {
      /* lollipops: a thin stem and a dot per month, the latest dot in mint */
      var wl = 84 / n;
      vals.forEach(function (v, i) {
        var h = Math.max(3, v / mx * 34), x = 8 + i * wl + wl / 2, y = 44 - h;
        pts.push([x, y, labels[i] || '', fmt(v)]);
        out += '<rect class="cb-stem" data-i="' + i + '" style="--d:' + (i * 40) + 'ms" x="' + (x - 0.7).toFixed(1) + '" y="' + y.toFixed(1) + '" width="1.4" height="' + h.toFixed(1) + '" rx=".7"/>'
          + '<circle class="cb-pop' + (i === n - 1 ? ' on' : '') + '" data-i="' + i + '" style="--d:' + (i * 40 + 250) + 'ms" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (i === n - 1 ? 3.6 : 2.6) + '"/>';
      });
    } else if (kind === 'step') {
      /* a staircase: each month's spend held flat, then a step to the next */
      var ms = Math.min.apply(null, vals.concat([0])), sw = 84 / n, dd = '';
      vals.forEach(function (v, i) {
        var y = 42 - (v - ms) / ((mx - ms) || 1) * 32, x0 = 6 + i * sw, x1 = x0 + sw;
        dd += (i ? ' L' : 'M') + x0.toFixed(1) + ' ' + y.toFixed(1) + ' L' + x1.toFixed(1) + ' ' + y.toFixed(1);
        pts.push([x0 + sw / 2, y, labels[i] || '', fmt(v)]);
      });
      var ls = pts[pts.length - 1];
      out = '<path class="cb-sarea" d="' + dd + ' L90 46 L6 46Z"/><path class="cb-sline" pathLength="100" d="' + dd + '"/><circle class="cb-sdot" cx="' + (90).toFixed(1) + '" cy="' + ls[1].toFixed(1) + '" r="3.2"/>';
    } else {
      var mn = Math.min.apply(null, vals.concat([0]));
      pts = vals.map(function (v, i) { return [6 + i * 84 / Math.max(1, n - 1), 42 - (v - mn) / ((mx - mn) || 1) * 32]; });
      pts.forEach(function (p, i) { p.push(labels[i] || '', fmt(vals[i])); });
      /* a smooth curve through the months (Catmull-Rom as cubic Beziers), not straight segments */
      var f1 = function (v) { return v.toFixed(1); }, d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]), last = pts[pts.length - 1];
      for (var ci = 0; ci < pts.length - 1; ci++) {
        var p0 = pts[ci - 1] || pts[ci], p1 = pts[ci], p2 = pts[ci + 1], p3 = pts[ci + 2] || p2;
        d += ' C' + f1(p1[0] + (p2[0] - p0[0]) / 6) + ' ' + f1(p1[1] + (p2[1] - p0[1]) / 6) + ' ' + f1(p2[0] - (p3[0] - p1[0]) / 6) + ' ' + f1(p2[1] - (p3[1] - p1[1]) / 6) + ' ' + f1(p2[0]) + ' ' + f1(p2[1]);
      }
      out = '<path class="cb-area' + (o.mint ? ' mint' : '') + '" d="' + d + ' L90 46 L6 46Z"/><path class="cb-line' + (o.neg ? ' neg' : '') + (o.mint ? ' mint' : '') + '" pathLength="100" d="' + d + '"/><circle class="cb-dot' + (o.mint ? ' mint' : '') + '" cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3.6"/>';
    }
    var data = (JSON.stringify(pts.map(function (p) { return [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, String(p[2]), String(p[3])]; }))).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return '<svg class="cb-svg" viewBox="0 0 96 48" aria-hidden="true" data-pts="' + data + '" data-kind="' + (kind || 'line') + '">' + out + '<line class="cb-guide" x1="0" x2="0" y1="2" y2="46"/></svg><div class="cb-tip" hidden></div>';
  }
  function sparkTiles(M, o5) {
    o5 = o5 || { n: 0, v: 0 };
    var t = function (lbl, key, val, sub, vals, go, o) {
      o = o || {};
      var dlt = bpChart.delta(M.prev[key], M.cur[key], { upIsGood: o.upIsGood, vs: P.vs });
      var vs = String(P.vs || '').replace('the 6 months before', 'prior 6 months').replace('the 12 months before', 'prior year');
      return '<div class="bpx-panel db-st cb" onclick="bpNav(\'' + go + '\')"><div class="cb-top"><span class="db-kl">' + lbl + '</span>'
        + '</div>'
        + '<div class="db-kv' + (o.tone ? ' ' + o.tone : '') + '">' + val + '</div>'
        + '<div class="cb-d">' + (dlt ? dlt + '<span>vs ' + esc(vs) + '</span>' : '<span>' + sub + '</span>') + '</div>'
        + '<div class="cb-foot"><span>' + o.see + '</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div></div>';
    };
    var C = M.cur;
    return [
      t('Money in', 'inc', money(C.inc), P.word, M.inc, 'finances', { viz: 'fat', see: 'See payments' }),
      t('Profit', 'net', money(C.net), P.word + ', after costs', M.net, 'finances', { tone: C.net < 0 ? 'neg' : '', viz: 'line', see: 'See finances' }),
      t('Projects won', 'won', String(C.won), money(C.wonV) + ' of work ' + P.word, M.won, 'activejobs', { viz: 'line', see: 'See projects', fmt: function (v) { return v + (v === 1 ? ' project' : ' projects'); } }),
      t('Money out', 'out', money(C.out), P.word + ', all costs', M.out, 'finances', { upIsGood: false, viz: 'step', see: 'See costs' }),
      t('Active projects', 'act', String(o5.n), money(o5.v) + ' in progress', M.act, 'activejobs', { viz: 'line', see: 'See jobs', fmt: function (v) { return v + (v === 1 ? ' project running' : ' projects running'); } }),
    ];
  }
  /* New leads: contacts that came in during the period, with the change against the period
     before. Until the contacts have loaded (or if they can't be read) it is the old CRM's count
     for the month. (2026-11-20: the top four cards are the number alone, no graph or icon.) */
  function leadsCard(M) {
    if (!Array.isArray(D.leadRows)) return statCard('New leads', 'person_add', D.leads ? String(D.leads.n) : '&mdash;', D.leads ? 'this month' : 'not connected yet', 'contacts', 'See leads');
    var rows = D.leadRows;
    var cur = rows.filter(function (t) { return inP(t, P.start, P.end); }).length, prev = rows.filter(function (t) { return inP(t, P.pStart, P.pEnd); }).length;
    var dlt = bpChart.delta(prev, cur, { vs: P.vs });
    var vs = String(P.vs || '').replace('the 6 months before', 'prior 6 months').replace('the 12 months before', 'prior year');
    return '<div class="bpx-panel db-st cb" onclick="bpNav(\'contacts\')"><div class="cb-top"><span class="db-kl">New leads</span>'
      + '</div>'
      + '<div class="db-kv">' + cur.toLocaleString() + '</div>'
      + '<div class="cb-d">' + (dlt ? dlt + '<span>vs ' + esc(vs) + '</span>' : '<span>' + P.word + '</span>') + '</div>'
      + '<div class="cb-foot"><span>See leads</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div></div>';
  }
  /* estimates out (2026-11-19): the ones sent from BuilderPro and waiting for a yes; the CRM's open
     deals when nothing was sent from here (it said 0 while estimates sat sent) */
  function quotesOut() {
    var jl = (window.bpJobsGet && bpJobsGet()) || [], n = 0, v = 0;
    jl.forEach(function (j) { var q = j && j.quote; if (j && !j.sample && j.status === 'quote' && q && q.estId && q.status !== 'accepted') { n++; v += +(q.sentTotal || j.estimate || 0); } });
    if (!n && D.deals) return { n: +D.deals.n || 0, v: +D.deals.v || 0 };
    return { n: n, v: v };
  }
  /* the same card as the money cards, with an icon where their chart sits:
     for figures that have no month-by-month history (2026-11-14) */
  function statCard(lbl, ico, val, sub, go, see) {
    return '<div class="bpx-panel db-st cb cb-ico" onclick="bpNav(\'' + go + '\')"><div class="cb-top"><span class="db-kl">' + lbl + '</span>'
      + '</div>'
      + '<div class="db-kv">' + val + '</div><div class="cb-d"><span>' + sub + '</span></div>'
      + '<div class="cb-foot"><span>' + see + '</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div></div>';
  }
  function netLine(M) {
    if (!M.net.some(function (v) { return v; })) return '<div class="bpx-panel">' + bpChart.empty({ title: 'What you kept', empty: 'Income less costs ' + P.by + ', once the money starts moving ' + P.word + '.' }) + '</div>';
    return '<div class="bpx-panel">' + bpChart.area({ title: 'What you kept', lead: 'income less costs, ' + P.by + ' · ' + P.word, x: { label: P.axis, values: M.labels },
      series: [{ name: 'Profit', values: M.net }], fmt: money, height: 190 }) + '</div>';
  }
  function wonCols(M) {
    if (!M.won.some(function (v) { return v; })) return '<div class="bpx-panel">' + bpChart.empty({ title: 'Projects won', empty: 'Nothing won ' + P.word + '. Win a deal and it counts up here.' }) + '</div>';
    return '<div class="bpx-panel">' + bpChart.columns({ title: 'Projects won', lead: P.by + ' · ' + P.word, x: { label: P.axis, values: M.labels },
      series: [{ name: 'Won', values: M.won }], fmt: bpChart.NAMED.count, fmtKind: 'count', height: 190 }) + '</div>';
  }
  function spendDonut(M) {
    var cat = {};
    M.fin.exp.forEach(function (x) { if (inP(x.when, P.start, P.end)) { var c = x.type || 'Other'; cat[c] = (cat[c] || 0) + x.amt; } });
    var rows = Object.keys(cat).map(function (c) { return { label: c, value: cat[c] }; });
    if (!rows.length) return '<div class="bpx-panel">' + bpChart.empty({ title: 'Where the money goes', empty: 'Nothing spent ' + P.word + '. Log an expense or match a supply bill and your costs split up here.' }) + '</div>';
    return '<div class="bpx-panel">' + bpChart.donut({ title: 'Where the money goes', lead: P.word, rows: rows, fmt: money, centreNote: 'spent', axis: 'Category' }) + '</div>';
  }
  function collection(M) {
    var act = M.jobs.filter(function (j) { return j.status === 'active' && (+j.estimate || 0) > 0; });
    if (!act.length) return '<div class="bpx-panel">' + bpChart.empty({ title: 'Collected on active projects', empty: 'Each running project shows how much of it you have been paid.' }) + '</div>';
    return '<div class="bpx-panel db-coll"><div class="bpx-ptitle">Collected on active projects<span class="lg2">paid against the price</span></div>'
      + act.slice(0, 5).map(function (j) { return bpChart.progress({ title: j.name, value: +j.collected || 0, target: +j.estimate || 0, fmt: money, note: j.title || '' }); }).join('')
      + '</div>';
  }

  /* ---------- the clean board (2026-11-19, after a dashboard the owner liked): flat white
     cards, the figure big, the change against the period before in the footer, one wide
     money chart with its own range picker, and a list of shortcuts ---------- */
  function vsWord() { return String(P.vs || '').replace('the 6 months before', 'prior 6 months').replace('the 12 months before', 'prior year'); }
  function rangePick() {
    return '<select class="d4-sel" aria-label="Time range" onclick="event.stopPropagation()" onchange="BP_DASH.period(this.value)">' + PERIODS.map(function (p) {
      return '<option value="' + p[0] + '"' + (p[0] === P.k ? ' selected' : '') + '>' + (p[0] === 'month' ? 'This month' : p[0] === '6m' ? 'Last 6 months' : 'Last 12 months') + '</option>';
    }).join('') + '</select>';
  }
  function d4Foot(dlt, hint, go, link) {
    return '<div class="d4-foot"><div class="d4-dl">' + (dlt ? dlt + '<span>vs ' + esc(vsWord()) + '</span>' : '<span>' + hint + '</span>') + '</div>'
      + (go ? '<button class="d4-ghost" onclick="event.stopPropagation();bpNav(\'' + go + '\')">' + link + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>' : '') + '</div>';
  }
  /* money in, wide, with a soft wash under the line (one series, so the wash reads clean) */
  function moneyInCard(M) {
    var C = M.cur, any = M.inc.some(function (v) { return v; });
    var head = '<div class="d4-h"><div><div class="d4-t">Money in</div><div class="d4-s">' + (any ? money(C.out) + ' went out, ' + (C.net >= 0 ? money(C.net) + ' kept' : money(-C.net) + ' down') : 'payments you collected') + '</div></div>'
      + '<div class="d4-hr"><div class="d4-big">' + money(C.inc) + '</div>' + rangePick() + '</div></div>';
    var chart = any ? bpChart.area({ x: { label: P.axis, values: M.labels }, series: [{ name: 'Money in', values: M.inc }], fmt: money, height: 200 })
      : '<div class="d4-empty">Nothing collected ' + P.word + '. Take a payment on a job and it charts here.</div>';
    return '<div class="bpx-panel d4-card d4-wide">' + head + chart + d4Foot(bpChart.delta(M.prev.inc, C.inc, { vs: P.vs }), P.word, 'finances', 'Finances') + '</div>';
  }
  /* the value of the work won, period by period, with the total at the top right */
  function wonCard(M) {
    var C = M.cur, any = M.wonV.some(function (v) { return v; });
    var head = '<div class="d4-h"><div><div class="d4-t">Work won</div><div class="d4-s">what the projects you won are worth, ' + P.by + '</div></div>'
      + '<div class="d4-hr col"><div class="d4-big">' + money(C.wonV) + '</div><div class="d4-s">' + C.won + (C.won === 1 ? ' project ' : ' projects ') + P.word + '</div></div></div>';
    var chart = any ? bpChart.line({ x: { label: P.axis, values: M.labels }, series: [{ name: 'Work won', values: M.wonV }], fmt: money, height: 230, area: false })
      : '<div class="d4-empty">Nothing won ' + P.word + '. Mark a project won and its price lands here.</div>';
    return '<div class="bpx-panel d4-card">' + head + chart + d4Foot(bpChart.delta(M.prev.wonV, C.wonV, { vs: P.vs }), P.word, 'activejobs', 'Jobs') + '</div>';
  }
  /* the things people start from the dashboard most, one tap each */
  function quickActions() {
    var acts = [
      ['request_quote', 'New estimate', 'Price a job and send it', "bpNav('estimates')", 'estimates'],
      ['add_business', 'Add a job', 'Start a project you won', "bpNav('activejobs')", 'activejobs'],
      ['receipt_long', 'Send an invoice', 'Bill a customer for work', 'window.bpInvOpen&&bpInvOpen()', 'finances'],
      ['event', 'Book a visit', 'An inspection on the calendar', "window.bpOpenBook&&bpOpenBook('inspection')", 'calendar'],
      ['sms', 'Send a text', 'Message a customer', "bpNav('messaging');setTimeout(function(){window.bpNewTextOpen&&bpNewTextOpen()},400)", 'messaging']
    ].filter(function (a) { return !locked(a[4]); });
    return '<div class="bpx-panel d4-card d4-qa"><div class="d4-h"><div><div class="d4-t">Quick actions</div><div class="d4-s">Start the everyday jobs</div></div></div>'
      + '<div class="d4-items">' + acts.map(function (a) {
        return '<button class="d4-it" onclick="' + a[3].replace(/"/g, '&quot;') + '"><span class="d4-ic"><span class="ms">' + a[0] + '</span></span>'
          + '<span class="d4-itx"><b>' + a[1] + '</b><small>' + a[2] + '</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>';
      }).join('') + '</div></div>';
  }

  /* ---------- the widget board: every card has a title, a kebab, one job ---------- */
  /* a page the plan leaves out never shows on the dashboard: no figures from it, no link to it */
  function locked(v) { return !!(window.bpLocked && bpLocked(v)); }
  function W(go, html, cls) {
    if (locked(go)) return '';
    return '<div class="hl-w' + (cls ? ' ' + cls : '') + '"><button class="hl-keb" aria-label="Widget menu" onclick="event.stopPropagation();BP_DASH.kebab(this,\'' + go + '\')">'
      + '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg></button>' + html + '</div>';
  }
  function kpiW(title, val, sub, go, o) {
    o = o || {};
    return W(go, '<div class="bpx-panel hl-kpi" onclick="bpNav(\'' + go + '\')"><div class="hl-wh">' + title + '</div>'
      + '<div class="hl-kv' + (o.tone ? ' ' + o.tone : '') + '">' + val + '</div><div class="hl-ks">' + (o.delta || '') + '<span>' + sub + '</span></div></div>');
  }
  /* ---------- the smaller figures: one number each, from the same jobs and money ---------- */
  function avg(a) { return a.length ? a.reduce(function (t, v) { return t + v; }, 0) / a.length : 0; }
  function pct(a, b) { return b > 0 ? Math.round(a / b * 100) : 0; }
  function jobCost(j) { return (j.expenses || []).reduce(function (t, x) { return t + (+x.amt || 0); }, 0); }
  function jobKind(j) {
    var t = String(j.trade || j.type || j.title || '').trim();
    t = t.split(/\s[—–-]\s|:|\(|,/)[0].trim();
    return t && !/^job$/i.test(t) ? t.slice(0, 28) : 'Other work';
  }
  function miniW(title, val, sub, go, o) {
    o = o || {};
    return W(go, '<div class="bpx-panel hl-mini" onclick="bpNav(\'' + go + '\')"><div class="hl-wh">' + title + '</div>'
      + '<div class="hl-mv' + (o.tone ? ' ' + o.tone : '') + '">' + val + '</div><div class="hl-ms">' + (o.delta || '') + '<span>' + sub + '</span></div>'
      + (o.chart || '') + '</div>');
  }
  function stats(M) {
    var jobs = M.jobs, now = Date.now(), day = 864e5, S = {};
    var bk = function (rows, get, val) { return bpChart.byBuckets(rows, P.buckets, get, val).values; };
    var won = jobs.filter(function (j) { return j.wonAt; }), Jw = function (j) { return +j.wonAt; }, Jd = function (j) { return +j.doneAt; };
    var done = jobs.filter(function (j) { return j.status === 'done' && j.doneAt; });
    var inCur = function (rows, get) { return rows.filter(function (r) { return inP(get(r), P.start, P.end); }); };
    var inPrev = function (rows, get) { return rows.filter(function (r) { return inP(get(r), P.pStart, P.pEnd); }); };
    var est = function (j) { return +j.estimate || 0; };
    /* average job size: what the projects won this period were priced at */
    var wc = inCur(won, Jw), wp = inPrev(won, Jw);
    S.avgJob = { cur: avg(wc.map(est)), prev: avg(wp.map(est)), n: wc.length };
    var wonV = bk(won, Jw, est), wonN = bk(won, Jw, function () { return 1; });
    S.avgJob.spark = wonV.map(function (v, i) { return wonN[i] ? v / wonN[i] : 0; });
    /* finished: count, revenue, margin, cycle time */
    var dc = inCur(done, Jd), dp = inPrev(done, Jd);
    S.done = { cur: dc.length, prev: dp.length, spark: bk(done, Jd, function () { return 1; }), val: dc.reduce(function (t, j) { return t + (+j.collected || 0); }, 0) };
    var coll = dc.reduce(function (t, j) { return t + (+j.collected || 0); }, 0), cost = dc.reduce(function (t, j) { return t + jobCost(j); }, 0);
    S.margin = { kept: coll - cost, coll: coll };
    var cyc = function (rows) { return avg(rows.filter(function (j) { return j.wonAt && +j.doneAt > +j.wonAt; }).map(function (j) { return (+j.doneAt - +j.wonAt) / day; })); };
    S.cycle = { cur: Math.round(cyc(dc)), prev: Math.round(cyc(dp)), n: dc.filter(function (j) { return j.wonAt; }).length };
    S.revPer = { cur: dc.length ? coll / dc.length : 0, prev: dp.length ? dp.reduce(function (t, j) { return t + (+j.collected || 0); }, 0) / dp.length : 0 };
    /* win rate: won this period against everything quoted (won plus still out) */
    var out = D.deals ? +D.deals.n || 0 : 0;
    S.win = { won: wc.length, quoted: wc.length + out };
    /* active and owed, with how long it has been owed */
    var act = jobs.filter(function (j) { return j.status === 'active'; });
    S.active = { n: act.length, v: act.reduce(function (t, j) { return t + est(j); }, 0) };
    var age = [['Under 30 days', 0], ['30–60 days', 0], ['Over 60 days', 0]], owed = 0;
    act.forEach(function (j) {
      var o = Math.max(est(j) - (+j.collected || 0), 0); if (!o) return; owed += o;
      var d = j.wonAt ? (now - +j.wonAt) / day : 0; age[d > 60 ? 2 : d > 30 ? 1 : 0][1] += o;
    });
    S.owed = { v: owed, age: age };
    /* billed against collected, on every job running or finished this period */
    var billed = act.concat(dc);
    S.billed = { got: billed.reduce(function (t, j) { return t + (+j.collected || 0); }, 0), of: billed.reduce(function (t, j) { return t + est(j); }, 0) };
    /* where the costs go, as a share of what came in */
    var expC = M.fin.exp.filter(function (x) { return inP(x.when, P.start, P.end); });
    var share = function (re) { return expC.filter(function (x) { return re.test(x.type || x.cat || ''); }).reduce(function (t, x) { return t + x.amt; }, 0); };
    S.mat = share(/material|suppl/i); S.lab = share(/labou?r|crew|payroll|wage/i);
    var spk = function (re) { return bk(M.fin.exp.filter(function (x) { return re.test(x.type || x.cat || ''); }), function (x) { return x.when; }, function (x) { return x.amt; }); };
    S.matSpark = spk(/material|suppl/i); S.labSpark = spk(/labou?r|crew|payroll|wage/i);
    /* repeat customers: a name on more than one project */
    var by = {}; jobs.forEach(function (j) { var k = String(j.name || '').trim().toLowerCase(); if (k) by[k] = (by[k] || 0) + 1; });
    var names = Object.keys(by); S.repeat = { n: names.filter(function (k) { return by[k] > 1; }).length, of: names.length };
    /* revenue by kind of work, on jobs won or finished this period */
    var kinds = {}; jobs.forEach(function (j) {
      var v = j.status === 'done' && inP(j.doneAt, P.start, P.end) ? +j.collected || 0 : (j.status === 'active' && inP(j.wonAt, P.start, P.end) ? est(j) : 0);
      if (v > 0) { var k = jobKind(j); kinds[k] = (kinds[k] || 0) + v; }
    });
    S.kinds = Object.keys(kinds).map(function (k) { return { label: k, value: kinds[k] }; });
    /* appointments ahead */
    var ahead = (D.events || []).filter(function (e) { var t = Date.parse(e.start); return !isNaN(t) && t >= new Date().setHours(0, 0, 0, 0) && t < now + 7 * day; });
    S.appts = { n: ahead.length, next: ahead.sort(function (a, b) { return Date.parse(a.start) - Date.parse(b.start); })[0] };
    /* permits still open, and the ones running out */
    var permits = []; jobs.forEach(function (j) { (j.permits || []).forEach(function (p) { permits.push(p); }); });
    var open = permits.filter(function (p) { return p.status !== 'Closed' && p.status !== 'Passed'; });
    var soon = open.filter(function (p) { if (!p.expires) return false; var t = Date.parse(p.expires + 'T12:00:00'); return !isNaN(t) && (t - now) / day <= 14; });
    S.permits = { n: open.length, soon: soon.length, all: permits.length };
    /* installed work due for service in the next 30 days, or late */
    var due = 0, late = 0, insAll = 0;
    if (window.BPA && BPA.loaded) {
      /* Equipment: every unit with a service plan */
      (BPA.list || []).forEach(function (a) { if (a.status === 'removed') return; var f = BPA.facts(a); if (f.svc.k === 'none') return; insAll++; if (f.svc.k === 'over') late++; else if (f.svc.k === 'soon') due++; });
    } else {
      if (window.BPA && BPA.load && !BPA._dashAsked) { BPA._dashAsked = 1; Promise.resolve(BPA.load()).then(function () { if (window._bpCurView === 'dashboard' && window.bpDashboard) try { bpDashboard(); } catch (e) {} }); }
      var ins = jobs.filter(function (j) { return j.install && j.install.date; }); insAll = ins.length;
      ins.forEach(function (j) { var n = window.bpInstallNext ? bpInstallNext(j.install) : null; if (!n) return; var left = (n - now) / day; if (left < 0) late++; else if (left <= 30) due++; });
    }
    S.installs = { n: due + late, late: late, all: insAll };
    /* best stretch: the strongest bucket of the period by what was kept */
    var bi = -1; M.net.forEach(function (v, i) { if (bi < 0 || v > M.net[bi]) bi = i; });
    S.best = { label: bi >= 0 ? M.labels[bi] : '', v: bi >= 0 ? M.net[bi] : 0, any: M.net.some(function (v) { return v; }) };
    /* running balance across the period */
    var run = 0; S.balance = M.net.map(function (v) { run += v; return run; });
    return S;
  }
  function moreWidgets(M) {
    var S = stats(M), dl = function (p, c, up) { return bpChart.delta(p, c, { upIsGood: up, vs: P.vs }); };
    var sp = function (v, fmt) { return bpChart.spark(v, { fmt: fmt || money, labels: M.labels }); };
    var cnt = function (w) { return function (v) { return Math.round(v) + ' ' + w + (Math.round(v) === 1 ? '' : 's'); }; };
    var share = function (v) { return M.cur.inc > 0 ? pct(v, M.cur.inc) + '%' : '—'; };
    var mini = {
      avgJob: miniW('Average job size', S.avgJob.n ? money(S.avgJob.cur) : '—', S.avgJob.n ? S.avgJob.n + ' won ' + P.word : 'nothing won ' + P.word, 'activejobs',
        { delta: S.avgJob.n ? dl(S.avgJob.prev, S.avgJob.cur) : '', chart: sp(S.avgJob.spark) }),
      done: miniW('Jobs completed', String(S.done.cur), money(S.done.val) + ' collected', 'activejobs', { delta: dl(S.done.prev, S.done.cur), chart: sp(S.done.spark, cnt('job')) }),
      cycle: miniW('Won to done', S.cycle.n ? S.cycle.cur + '<small> days</small>' : '—', S.cycle.n ? 'average, ' + S.cycle.n + ' finished ' + P.word : 'no finished jobs ' + P.word, 'activejobs',
        { delta: S.cycle.n ? dl(S.cycle.prev, S.cycle.cur, false) : '' }),
      revPer: miniW('Revenue per project', S.done.cur ? money(S.revPer.cur) : '—', 'finished ' + P.word, 'finances', { delta: S.done.cur ? dl(S.revPer.prev, S.revPer.cur) : '' }),
      repeat: miniW('Repeat customers', String(S.repeat.n), S.repeat.of ? pct(S.repeat.n, S.repeat.of) + '% of ' + S.repeat.of + ' customers' : 'no customers yet', 'contacts'),
      mat: miniW('Materials', share(S.mat), money(S.mat) + ' of revenue ' + P.word, 'finances', { chart: sp(S.matSpark) }),
      lab: miniW('Labor', share(S.lab), money(S.lab) + ' of revenue ' + P.word, 'finances', { chart: sp(S.labSpark) }),
      permits: miniW('Open permits', String(S.permits.n), S.permits.all ? (S.permits.soon ? S.permits.soon + ' expiring within 14 days' : 'none expiring soon') : 'no permits on projects yet', 'activejobs',
        { tone: S.permits.soon ? 'warn' : '' }),
      installs: miniW('Maintenance due', String(S.installs.n), S.installs.all ? (S.installs.late ? S.installs.late + ' overdue, ' : '') + 'next 30 days' : 'no equipment with a service plan yet', 'assets',
        { tone: S.installs.late ? 'warn' : '' }),
      appts: miniW('Next 7 days', String(S.appts.n), S.appts.next ? 'appointments · next: ' + esc(S.appts.next.name || '') : 'appointments booked', 'calendar'),
      best: miniW('Best ' + (P.k === 'month' ? 'week' : 'month'), S.best.any ? money(S.best.v) : '—', S.best.any ? esc(S.best.label) + ' · kept, ' + P.word : 'nothing kept ' + P.word, 'finances',
        { tone: S.best.v < 0 ? 'neg' : '' })
    };
    var gauge = function (title, v, of, fmt, note, go, tone) {
      return W(go, '<div class="bpx-panel hl-gauge">' + bpChart.gauge({ title: title, value: v, target: of, fmt: fmt, note: note, tone: tone }) + '</div>');
    };
    var countF = function (v) { return String(Math.round(v)); };
    var margin = S.margin.coll > 0
      ? gauge('Gross margin', Math.max(S.margin.kept, 0), S.margin.coll, money, 'kept on jobs finished ' + P.word, 'finances', S.margin.kept / S.margin.coll < 0.2 ? 'warn' : '')
      : W('finances', '<div class="bpx-panel">' + bpChart.empty({ title: 'Gross margin', empty: 'Finish a job ' + P.word + ' with its costs and the share you kept shows here.' }) + '</div>');
    var win = S.win.quoted > 0
      ? gauge('Win rate', S.win.won, S.win.quoted, countF, 'won of quoted ' + P.word, 'closedeals')
      : W('closedeals', '<div class="bpx-panel">' + bpChart.empty({ title: 'Win rate', empty: 'Send an estimate and the share you win shows here.' }) + '</div>');
    var billed = S.billed.of > 0
      ? W('finances', '<div class="bpx-panel hl-gauge">' + bpChart.gauge({ title: 'Collected vs billed', value: S.billed.got, target: S.billed.of, fmt: money, note: 'on running jobs and jobs finished ' + P.word }) + '</div>')
      : W('finances', '<div class="bpx-panel">' + bpChart.empty({ title: 'Collected vs billed', empty: 'Win a project and what you have been paid against its price shows here.' }) + '</div>');
    var owed = W('finances', '<div class="bpx-panel hl-mini"><div class="hl-wh">Owed to you</div><div class="hl-mv">' + money(S.owed.v) + '</div><div class="hl-ms"><span>on ' + S.active.n + ' active project' + (S.active.n === 1 ? '' : 's') + ', by age</span></div>'
      + (S.owed.v > 0 ? bpChart.ranked({ rows: S.owed.age.map(function (a) { return { label: a[0], value: a[1] }; }), fixed: true, fmt: money, ramp: ['var(--bpc-s1)', 'var(--bpc-warn)', 'var(--bpc-neg2)'], axis: 'Age' }) : '') + '</div>');
    var kinds = W('activejobs', '<div class="bpx-panel">' + (S.kinds.length
      ? bpChart.ranked({ title: 'Top kinds of work', lead: 'by revenue, ' + P.word, rows: S.kinds, fmt: money, max: 5, axis: 'Kind of work' })
      : bpChart.empty({ title: 'Top kinds of work', empty: 'Win or finish a project ' + P.word + ' and the kinds of work that pay most rank here.' })) + '</div>');
    var bal = W('finances', '<div class="bpx-panel">' + (S.best.any
      ? bpChart.line({ title: 'Running balance', lead: 'income less costs, added up ' + P.by + ' · ' + P.word, x: { label: P.axis, values: M.labels }, series: [{ name: 'Balance', values: S.balance }], fmt: money, height: 190 })
      : bpChart.empty({ title: 'Running balance', empty: 'Once money moves ' + P.word + ', the running total shows here.' })) + '</div>');
    return { mini: mini, margin: margin, win: win, billed: billed, owed: owed, kinds: kinds, bal: bal, active: S.active };
  }
  function widgets(M, lay) {
    var jobs = M.jobs, act = jobs.filter(function (j) { return j.status === 'active'; }), C = M.cur;
    var owed = act.reduce(function (t, j) { return t + Math.max((+j.estimate || 0) - (+j.collected || 0), 0); }, 0);
    var inMotion = act.reduce(function (t, j) { return t + (+j.estimate || 0); }, 0);
    var dl = function (k, up) { return bpChart.delta(M.prev[k], C[k], { upIsGood: up, vs: P.vs }); };
    var g = function (list) { list = list.filter(function (c) { return c[1]; }); return '<div class="hl-grid">' + list.map(function (c) { return '<div class="hl-c' + c[0] + '">' + c[1] + '</div>'; }).join('') + '</div>'; };
    var stack = function (a, b) { return '<div class="hl-stack">' + a + b + '</div>'; };
    var X = moreWidgets(M), m = X.mini;
    var st = sparkTiles(M, X.active), gos = ['finances', 'finances', 'activejobs', 'finances', 'activejobs'];
    var top = [
      [3, W(gos[2], st[2], 'hl-spk')],
      [3, W(Array.isArray(D.leadRows) || 'contacts', leadsCard(M), 'hl-spk')],
      [3, W('activejobs', statCard('Active projects', 'construction', String(X.active.n), money(X.active.v) + ' in progress', 'activejobs', 'See jobs'), 'hl-spk')],
      [3, W('estimates', statCard('Quotes out', 'request_quote', String(quotesOut().n), quotesOut().v ? money(quotesOut().v) + ' quoted' : 'estimates out', 'estimates', 'See estimates'), 'hl-spk')]
    ];
    var noJobs = locked('activejobs');
    /* Command center (2026-11-18, on Overview's cards): the same four figures, then the money
       with what needs you beside it, the pipeline, spending and this week in a row, what each job
       cost beside the latest activity, and the marked jobs. */
    if (lay === 'command') return g(top.concat([
      [8, W('finances', flow())], [4, W('dashboard', attention())],
      [4, noJobs ? '' : W('activejobs', pipeline())], [noJobs ? 6 : 4, W('finances', spendDonut(M))], [noJobs ? 6 : 4, W('calendar', week())],
      [8, W('finances', jobsChart())], [4, W('dashboard', activity())],
      [12, projects(false)]
    ]));
    /* Projects first (2026-11-18): the marked jobs, the same four figures, what's been collected
       beside this week, then the money, the pipeline and the rest. */
    if (lay === 'projects') return g([[12, projects(false)]].concat(top, [
      [6, noJobs ? '' : W('activejobs', collection(M))], [noJobs ? 12 : 6, W('calendar', week())],
      [noJobs ? 12 : 8, W('finances', flow())], [4, noJobs ? '' : W('activejobs', pipeline())],
      [6, W('finances', netLine(M))], [6, W('finances', spend())],
      [4, W('dashboard', attention())], [8, W('dashboard', activity())]
    ]));
    /* The owner's layout (2026-11-14): the quick figures, then money in and out
       beside the pipeline, then the marked jobs, then every other figure and
       chart right on the page (no fold). The Money in / Profit / Money out
       cards, Week pace, Needs you and This week are left out. */
    var noJ = locked('activejobs'), noF = locked('finances');
    return g(top.concat([
      [12, noF ? '' : W('finances', moneyInCard(M), 'd4-w')],
      [6, noJ ? '' : W('activejobs', wonCard(M), 'd4-w')],
      [noJ ? 6 : 3, noJ ? '' : W('activejobs', pipeline())],
      [noJ ? 6 : 3, W('dashboard', quickActions(), 'd4-w')],
      [12, projects(false)],
      [3, m.avgJob], [3, m.revPer], [3, m.done], [3, m.cycle],
      [4, X.margin], [4, X.win], [4, X.billed],
      [3, m.mat], [3, m.lab], [3, m.best], [3, m.repeat],
      [8, X.bal], [4, X.kinds],
      [4, X.owed], [4, W('finances', spendDonut(M))], [4, W('finances', flow())],
      [3, kpiW('Appointments', D.leads ? D.leads.a : '&mdash;', D.leads ? 'this month' : 'not connected yet', 'calendar')], [3, m.permits], [3, m.installs], [3, m.appts],
      [8, W('finances', jobsChart())],
      [4, W('activejobs', collection(M))],
      [12, W('dashboard', activity())]
    ]));
  }
  D.kebab = function (btn, go) {
    if (!window.bpShell) { bpNav(go); return; }
    var name = (window.BPVIEWS && BPVIEWS[go] && BPVIEWS[go].t) || 'page';
    bpShell.menu(btn, [
      { t: 'Open ' + name, fn: function () { bpNav(go); } },
      { t: 'Refresh', fn: function () { window.bpDashboard(); } },
      { t: 'Change layout', fn: function () { bpNav('settings'); } }
    ], { align: 'right' });
  };

  /* ---------- three ways to lay the page out; the owner picks ---------- */
  var LAYOUTS = [['overview', 'Overview'], ['command', 'Command center'], ['projects', 'Projects first']];
  function layoutOf() { var v = null; try { v = localStorage.getItem('bpDashLayout'); } catch (e) {} return LAYOUTS.some(function (l) { return l[0] === v; }) ? v : 'overview'; }
  D.layout = function (v) { try { localStorage.setItem('bpDashLayout', v); } catch (e) {} D.anim = 1; window.bpDashboard(); };
  function switcher(cur) {
    return '<div class="db-lay"><span>Layout</span>' + LAYOUTS.map(function (l) {
      return '<button class="bpx-jt' + (l[0] === cur ? ' on' : '') + '" onclick="BP_DASH.layout(\'' + l[0] + '\')">' + l[1] + '</button>';
    }).join('') + '</div>';
  }
  function cells(list) { list = list.filter(function (c) { return c[1]; }); return '<div class="db-grid">' + list.map(function (c) { return '<div class="db-c' + c[0] + '">' + c[1] + '</div>'; }).join('') + '</div>'; }
  function body(lay, crew) {
    P = periodOf(periodKey());
    var M = monthly();
    /* all three layouts are built from the same cards (2026-11-18); they differ in what comes first */
    return widgets(M, lay);
  }

  /* ---------- example data, so the page can be seen before anyone signs in ---------- */
  function hasOwnData() {
    var j = (window.bpJobsGet && bpJobsGet()) || [], f = (window.bpFinData && bpFinData()) || {};
    return j.length > 0 || (f.inc && f.inc.length) || (f.exp && f.exp.length);
  }
  function demoShim(force) {
    if (live() && !force) return null;
    var now = Date.now(), day = 864e5, iso = function (d) { return new Date(now + d * day).toISOString().slice(0, 10); };
    var jobs = [
      { id: 'd1', name: 'Mike Johnson', title: 'Full re-roof, architectural', estimate: 18400, collected: 9200, status: 'active', wonAt: now - 12 * day, sched: { dates: [iso(0), iso(1)], time: '7:00 AM' }, expenses: [] },
      { id: 'd2', name: 'Sarah Malik', title: 'Storm repair and gutters', estimate: 7600, collected: 0, status: 'active', wonAt: now - 5 * day, sched: { dates: [iso(3)] }, expenses: [] },
      { id: 'd3', name: 'Carlos Rivera', title: 'Leak repair', estimate: 2100, collected: 1050, status: 'active', wonAt: now - 3 * day, sched: { dates: [iso(5)] }, expenses: [] },
    ];
    jobs[0].permits = [{ id: 'p1', status: 'Approved', expires: iso(9) }];
    jobs[1].permits = [{ id: 'p2', status: 'Applied' }];
    var done = [['Dana Meyers', 14200, 8900, 'Re-roof'], ['Jessica Tran', 21600, 13100, 'Re-roof'], ['Ethan Wells', 6400, 3900, 'Gutters'], ['Nina Patel', 9800, 6700, 'Siding repair'], ['Omar Haddad', 4300, 2600, 'Leak repair'], ['Mike Johnson', 3200, 1900, 'Gutters']];
    done.forEach(function (d, i) { jobs.push({ id: 'x' + i, name: d[0], title: d[3], estimate: d[1], collected: d[1], status: 'done', wonAt: now - (40 + i * 30) * day, doneAt: now - (20 + i * 31) * day,
      install: i < 3 ? { date: now - (20 + i * 31) * day, period: i + 1, item: d[3] } : undefined,
      expenses: [{ cat: 'Materials', amt: Math.round(d[2] * .6) }, { cat: 'Labor / crew', amt: Math.round(d[2] * .32) }, { cat: 'Permits', amt: Math.round(d[2] * .08) }] }); });
    var inc = [], exp = [];
    jobs.forEach(function (j) {
      if (j.collected) inc.push({ amt: j.collected, when: j.doneAt || now, type: 'Job' });
      (j.expenses || []).forEach(function (e) { exp.push({ amt: e.amt, when: j.doneAt, type: e.cat }); });
    });
    for (var m = 0; m < 6; m++) { exp.push({ amt: 640, when: now - m * 30 * day, type: 'Ads' }); exp.push({ amt: 380, when: now - m * 30 * day, type: 'Fuel' }); }
    var fin = { inc: inc, exp: exp };
    fin.income = inc.reduce(function (t, x) { return t + x.amt; }, 0); fin.expense = exp.reduce(function (t, x) { return t + x.amt; }, 0);
    var keep = { jg: window.bpJobsGet, fd: window.bpFinData };
    /* the sample fills only empty slots; remember which, so undo puts them back and they never leak into a real account */
    var filled = ['deals', 'unread', 'leads', 'leadRows', 'contracts', 'events', 'appts', 'wk'].filter(function (k) { return D[k] === undefined; });
    window.bpJobsGet = function () { return jobs; };
    window.bpFinData = function () { return fin; };
    if (D.deals === undefined) D.deals = { n: 4, v: 38400 };
    if (D.wk === undefined) D.wk = { leads: 4, est: 2, signed: 1 };
    if (D.unread === undefined) D.unread = 2;
    if (D.leads === undefined) D.leads = { n: '23', a: '9' };
    if (D.leadRows === undefined) { D.leadRows = []; for (var li = 0; li < 140; li++) D.leadRows.push(now - Math.floor(Math.pow(Math.random(), 1.3) * 720) * day); }
    if (D.contracts === undefined) D.contracts = [{ customer_name: 'Sarah Malik', status: 'viewed', sent_at: new Date(now - 2 * day).toISOString() }];
    if (D.events === undefined) { D.events = [
      { start: new Date(now).toISOString(), time: '10:00 AM', name: 'Priya Shah', what: 'Roof inspection' },
      { start: new Date(now + 2 * day).toISOString(), time: '2:00 PM', name: 'Tom Becker', what: 'Storm inspection' },
      { start: new Date(now + 4 * day).toISOString(), time: '9:30 AM', name: 'Lena Ortiz', what: 'Estimate walk-through' }]; D.appts = D.events; }
    return function () { window.bpJobsGet = keep.jg; window.bpFinData = keep.fd; filled.forEach(function (k) { D[k] = undefined; }); };
  }

  /* ---------- the page ----------
     A grid of mixed sizes rather than one column of equal panels: the
     numbers and the money chart open it side by side, then three charts in
     a row, the projects across the full width, and the lists last. */
  window.bpDashboard = function () {
    var el = $('bpxViewArea'); if (!el) return;
    /* drawn again while it's already showing (its data arrived, a live update, a setting):
       the charts and numbers stay where they are instead of growing in from nothing again,
       so opening the app doesn't look like it loads twice. dash.css: .bp-still */
    /* (picking another period or layout is a new picture: that one plays) */
    var again = !D.anim && !!el.querySelector('.db-per, .mh2');   /* .mh2: the phone's home (portal/mobile.js) */ D.anim = 0;
    if (again) { el.classList.add('bp-still'); clearTimeout(el._stillT); el._stillT = setTimeout(function () { el.classList.remove('bp-still'); }, 2500); }
    else { cuSeen = {}; el.classList.remove('bp-still'); }
    var crew = !!(window.bpTeamIsCrew && bpTeamIsCrew());
    var sample = live() && !hasOwnData();
    var cl = crew ? '' : checklist();   /* the setup steps always read the account's real state */
    var undo = demoShim(sample);
    try {
      el.innerHTML = (sample ? '<div class="sp-note warn"><span class="ms">science</span>Example numbers, so you can see how it looks. Add a project or log money and this switches to your own.</div>'
        : live() ? '' : '<div class="sp-note warn"><span class="ms">science</span>Example numbers. Sign in and this shows your own.</div>')
        + '<div class="db4">' + topline()
        + (crew || !window.bpStormDash ? '' : bpStormDash())   /* a storm near past customers, waiting for a yes (portal/storm.js) */
        /* the AI CEO's briefing no longer sits on the dashboard: it already posts what it flags to the bell (portal/notify.js) */
        + cl
        + (crew
          ? projects(crew) + '<div style="margin-top:16px">' + week() + '</div>'
          : body(layoutOf(), crew)) + '</div>';   /* the layout is chosen under Settings > Appearance */
    } finally { if (undo) undo(); }
    setTimeout(fillAll, 0);
    countUp(el);
    fetchState();
    if (window.bpSlideTabs) bpSlideTabs();   /* the period switch's pill glides to the new choice (portal/slidetabs.js) */
  };


  /* Numbers count up into place the first time each one is shown on a visit to the page
     (a re-render leaves it still). Reduced motion: shown as is. */
  var cuSeen = {};
  function countUp(root) {
    if (!root || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    var els = root.querySelectorAll('.db-kv,.hl-kv,.hl-mv,.wk-num,[data-cu]');
    [].forEach.call(els, function (el) {
      var txt = el.textContent.trim(), m = /^([^\d-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/.exec(txt);
      if (!m || el.children.length) return;
      /* once per visit to the page, by the card's title: a figure that changes while the page is
         open (fresh data, a live update) just shows its new value */
      var key = (el.closest('.bpx-panel') && (el.closest('.bpx-panel').querySelector('.db-kl,.hl-wh,.bpx-ptitle') || {}).textContent || '') + '|' + (el.className || '') + '|' + [].indexOf.call(root.querySelectorAll('.db-kv,.hl-kv,.hl-mv,.wk-num,[data-cu]'), el);
      if (cuSeen[key]) return; cuSeen[key] = 1;
      if (root.classList && root.classList.contains('bp-still')) return;
      var end = parseFloat(m[2].replace(/,/g, '')), dec = (m[2].split('.')[1] || '').length, t0 = 0, dur = 900;
      if (!isFinite(end) || Math.abs(end) < 1) return;
      var fmt = function (v) { return m[1] + Number(dec ? v.toFixed(dec) : Math.round(v)).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3]; };
      el.textContent = fmt(0);
      var step = function (t) { if (!t0) t0 = t; var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = k < 1 ? fmt(end * e) : txt; if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  }
  window.bpCountUp = countUp;

  /* No holes in the grid: when a plan leaves cards out, or a breakpoint changes
     how wide a card is, the last card in a short row widens to fill it. */
  function spanOf(el) { var m = /span\s+(\d+)/.exec(getComputedStyle(el).gridColumnEnd || '') || /span\s+(\d+)/.exec(getComputedStyle(el).gridColumnStart || ''); return m ? +m[1] : 12; }
  function fillGrid(g) {
    var kids = [].slice.call(g.children).filter(function (c) { return c.offsetParent !== null || c.getClientRects().length; });
    kids.forEach(function (c) { c.style.gridColumn = ''; });
    var row = [], used = 0;
    var close = function () {
      if (row.length && used < 12) {   /* share the spare columns out across the row, the remainder from the end */
        var extra = 12 - used, each = Math.floor(extra / row.length), rem = extra - each * row.length;
        row.forEach(function (r, i) { var add = each + (i >= row.length - rem ? 1 : 0); if (add) r.el.style.gridColumn = 'span ' + (r.span + add); });
      }
      row = []; used = 0;
    };
    kids.forEach(function (c) {
      var sp = Math.min(spanOf(c), 12);
      if (used + sp > 12) close();
      row.push({ el: c, span: sp }); used += sp;
      if (used === 12) { row = []; used = 0; }
    });
    close();
  }
  D.fill = function () { setTimeout(fillAll, 0); };
  function fillAll() { var a = $('bpxViewArea'); if (!a || window._bpCurView !== 'dashboard') return; a.querySelectorAll('.hl-grid,.db-grid').forEach(fillGrid); }
  var fillT = 0;
  window.addEventListener('resize', function () { clearTimeout(fillT); fillT = setTimeout(fillAll, 120); });

  /* a rotation crosses the breakpoint: redraw so the chart is drawn for the
     size it is actually being shown at */
  var wasNarrow = !!(window.bpAppLayout && bpAppLayout()) || (window.innerWidth || 1200) < 760;
  window.addEventListener('resize', function () {
    var now = !!(window.bpAppLayout && bpAppLayout()) || (window.innerWidth || 1200) < 760;
    if (now === wasNarrow) return;
    wasNarrow = now;
    if (window._bpCurView === 'dashboard') window.bpDashboard();
  });

  /* a contact added on another device or by the website: count it on the New leads card */
  window.addEventListener('bp-live', function (e) {
    var k = (e && e.detail && e.detail.kinds) || [];
    if (k.indexOf('contacts') < 0 && k.indexOf('*') < 0) return;
    D.leadRows = undefined; if (window._bpCurView === 'dashboard') fetchState();
  });
  /* what needs the network: fetched once per visit, page re-rendered when it lands */
  var fetching = false;
  function fetchState() {
    if (!live() || fetching) return;
    fetching = true;
    var again = function () { if (window._bpCurView === 'dashboard') window.bpDashboard(); };
    var jobs = [];
    if (D.brain === undefined) jobs.push(window.bpAuthApi(window.AI_BRAIN_URL, { op: 'get' }).then(function (r) { D.brain = (r && r.ok && r.brain) || null; }).catch(function () { D.brain = null; }));
    if (D.listing === undefined && !(window.bpTeamIsCrew && bpTeamIsCrew())) jobs.push(BP_SB.rpc('bp_my_listing').then(function (r) { D.listing = (r && r.data) || null; }, function () { D.listing = null; }));
    if (D.estN === undefined) jobs.push(BP_SB.from('estimate_options').select('id', { count: 'exact', head: true }).then(function (r) { D.estN = (r && r.count) || 0; }, function () { D.estN = 0; }));
    if (D.calc === undefined) jobs.push(BP_SB.from('calculator_pricing').select('calc_id').limit(1).then(function (r) { D.calc = !!(r && r.data && r.data.length); }).catch(function () { D.calc = false; }));
    if (window.SP && !SP.loaded && SP.load) jobs.push(SP.load().catch(function () {}));
    if (D.events === undefined && window.GHL_CAL_URL) jobs.push(window.bpApi(window.GHL_CAL_URL, { action: 'list', cal: 'inspection' }).then(function (d) {
      D.events = ((d && (d.appointments || d.events)) || []).map(function (a) { var t = a.start || a.startTime; return { start: t ? new Date(t).toISOString() : '', time: t ? new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '', name: a.contact || a.contactName || a.title || a.name || 'Appointment', what: a.title || a.calendar || 'Inspection' }; });
      D.appts = D.events;
    }).catch(function () { D.events = null; D.appts = null; }));
    if (D.ceo === undefined && !(window.bpTeamIsCrew && bpTeamIsCrew()) && window.bpCeoDashCard && !locked('aiteam')) jobs.push(BP_SB.from('ceo_reports').select('id,day,kind,source,stats,created_at').order('created_at', { ascending: false }).limit(1).then(function (r) { D.ceo = (r && r.data && r.data[0]) || null; }).catch(function () { D.ceo = null; }));
    if (D.wk === undefined) {
      var since = new Date(Date.now() - 7 * 864e5).toISOString(), cnt = function (q) { return q.then(function (r) { return (r && r.count) || 0; }).catch(function () { return 0; }); };
      jobs.push(Promise.all([
        cnt(BP_SB.from('contacts').select('id', { count: 'exact', head: true }).gte('date_added', since)),
        cnt(BP_SB.from('estimate_options').select('id', { count: 'exact', head: true }).gte('created_at', since)),
        cnt(BP_SB.from('estimate_options').select('id', { count: 'exact', head: true }).gte('chosen_at', since)),
        cnt(BP_SB.from('contracts').select('id', { count: 'exact', head: true }).gte('signed_at', since))
      ]).then(function (n) { D.wk = { leads: n[0], est: n[1], signed: n[2] + n[3] }; }));
    }
    if (D.contracts === undefined) jobs.push(BP_SB.from('contracts').select('id,title,customer_name,status,amount,sent_at,signed_at').order('created_at', { ascending: false }).limit(30).then(function (r) { D.contracts = (r && r.data) || []; }).catch(function () { D.contracts = []; }));
    /* unread texts and emails come from the old CRM inbox (there is no local conversations table) */
    if (D.unread === undefined) jobs.push((window.GHL_MSG_URL && window.bpApi ? bpApi(GHL_MSG_URL, { action: 'list' }) : Promise.resolve(null)).then(function (d) { var c = (d && (d.conversations || d.items)) || []; D.unread = c.reduce(function (t, x) { return t + (+x.unread || 0); }, 0); }).catch(function () { D.unread = 0; }));
    if (D.deals === undefined && window.GHL_OPP_URL) jobs.push(window.bpApi(window.GHL_OPP_URL, { action: 'list' }).then(function (d) { var o = (d && d.opportunities) || []; D.deals = { n: o.length, v: o.reduce(function (t, x) { return t + (+x.value || 0); }, 0) }; }).catch(function () { D.deals = null; }));
    /* when each contact came in, for the New leads card's graph: the last two years, so the
       year view can compare with the year before */
    if (D.leadRows === undefined && window.BP_SB) jobs.push(BP_SB.from('contacts').select('date_added').gte('date_added', new Date(Date.now() - 800 * 864e5).toISOString()).limit(20000).then(function (r) {
      D.leadRows = r && !r.error ? (r.data || []).map(function (x) { return Date.parse(x.date_added); }).filter(function (t) { return isFinite(t); }) : null;
    }, function () { D.leadRows = null; }));
    if (D.leads === undefined && window.GHL_DASH_URL) jobs.push(window.bpApi(window.GHL_DASH_URL, {}).then(function (d) {
      D.leads = (d && d.newLeadsMonth != null) ? { n: Number(d.newLeadsMonth).toLocaleString(), a: d.appointmentsBookedMonth != null ? Number(d.appointmentsBookedMonth).toLocaleString() : '&middot;' } : null;
    }).catch(function () { D.leads = null; }));
    /* nothing left to fetch: stop here, or the re-render would fetch again forever */
    if (!jobs.length) { fetching = false; return; }
    Promise.all(jobs).then(function () { fetching = false; again(); }, function () { fetching = false; again(); });
  }
})();
