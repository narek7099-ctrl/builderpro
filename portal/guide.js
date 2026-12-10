/* ==================================================================
   Project guide (owner, 2026-12-09: "add a project guide to help them
   guide what to do for the project, what needs to be done next, like if
   it just started plan the day, then next the phases etc.").

   On the project's Overview tab, a card that says what to do next and
   walks the job through three stages:
     Plan    agreement signed, payment plan, deposit, start date, crew,
             materials ordered, permit
     Build   today's work, each phase of the plan (portal/progress.js),
             progress photos
     Finish  walkthrough, final invoice, paid in full, final inspection,
             job marked complete, review asked for
   Every step it can see for itself is ticked from the job (nothing to
   keep in sync): the estimate approved, j.pay, j.sched, j.crew,
   j.materials, j.permits, j.plan.phases, j.photos, j.collected, j.review,
   and signed contracts from the contracts table. The few it can't see
   (the walkthrough, "no permit needed") are ticked by hand and kept on
   the job as j.guide. Each step has a button that goes where it's done.
   Not shown to the crew: they get their own day.
   ================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var G = window.bpGuide = { open: {}, signed: {}, asked: {} };
  var money = function (n) { return window.bpMoneyFmt ? bpMoneyFmt(n) : '$' + Math.round(+n || 0).toLocaleString(); };
  function jobs() { return (window.bpJobsGet && bpJobsGet()) || []; }
  function job(id) { return jobs().filter(function (j) { return j && j.id === id; })[0]; }
  function crew() { return !!(window.bpTeamIsCrew && bpTeamIsCrew()); }
  function iso(d) { d = d || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function day(s) { if (!s) return ''; var d = new Date(String(s).length <= 10 ? s + 'T12:00:00' : s); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
  function gd(j) { j.guide = j.guide || {}; j.guide.done = j.guide.done || {}; j.guide.skip = j.guide.skip || {}; return j.guide; }
  function tab(t) { return function () { if (window.bpProjTab) bpProjTab(t); }; }
  var ea = function (v) { return esc(v).replace(/'/g, '&#39;').replace(/\\/g, '&#92;'); };

  /* signed contracts live in their own table: looked up once per job */
  function lookSigned(j) {
    if (G.asked[j.id] || !(window.BP_LIVE && window.BP_SB)) return;
    G.asked[j.id] = 1;
    Promise.resolve(BP_SB.from('contracts').select('status').eq('job_id', j.id)).then(function (r) {
      var rows = (r && r.data) || [];
      if (rows.some(function (c) { return c.status === 'signed'; })) { G.signed[j.id] = 1; draw(); }
    }, function () {});
  }

  function steps(j) {
    var g = gd(j), q = j.quote || {}, opt = q.opt || {};
    var pay = j.pay || null, P = window.BPP, ps = pay && P && P.steps ? P.steps(j) : [];
    var est = +j.estimate || 0, got = +j.collected || 0;
    var sched = j.sched || {}, dates = sched.dates || [];
    var assignees = window.bpJobAssignees ? (bpJobAssignees(j) || []) : [];
    var mats = j.materials || {}, nMat = (mats.items || []).length;
    var permits = j.permits || [];
    var plan = window.bpPlan && bpPlan.of ? bpPlan.of(j) : null, pr = plan && bpPlan.progress ? bpPlan.progress(j) : null;
    var photos = (j.photos || []).length;
    var dep = ps.filter(function (s) { return s.kind === 'deposit' || s.kind === 'deductible'; })[0];
    var fin = ps.filter(function (s) { return s.kind === 'final' || s.kind === 'full'; })[0];
    var S = [];
    var add = function (stage, key, t, hint, done, act, o) { S.push(Object.assign({ stage: stage, key: key, t: t, hint: hint, done: !!done, act: typeof act === 'function' ? act : null }, o || {})); };

    /* ---- Plan ---- */
    add('plan', 'agree', 'Agreement signed', opt.status === 'chosen' ? 'Approved' + (opt.signer ? ' by ' + opt.signer : '') + ' on the estimate' : 'The customer approves the estimate or signs the contract',
      opt.status === 'chosen' || G.signed[j.id] || g.done.agree, tab('contract'), { manual: true, go: 'Contract' });
    add('plan', 'pay', 'Payment plan set', pay && pay.method ? (window.BPP && BPP.label ? BPP.label(j) : 'Set') : 'Deposit, progress payments, financing or insurance', pay && pay.method, tab('money'), { go: 'Set it' });
    if (dep) add('plan', 'dep', 'Deposit collected', money(dep.amount) + (dep.state === 'paid' ? ' paid' : dep.state === 'sent' ? ' invoiced, not paid yet' : ' due before you start'), dep.state === 'paid', tab('money'), { go: dep.state === 'sent' ? 'See it' : 'Invoice it' });
    var start = dates.length ? dates.slice().sort()[0] : (sched.start || (plan && plan.start) || '');
    add('plan', 'sched', 'Start date on the calendar', start ? 'Starts ' + day(start) + (dates.length > 1 ? ' · ' + dates.length + ' days booked' : '') : 'Book the days the crew is on site', !!start, tab('schedule'), { go: 'Schedule' });
    add('plan', 'crew', 'Crew assigned', j.crew || assignees.length ? (window.pjCrew && j.crew && pjCrew(j.crew) ? (pjCrew(j.crew).name || 'Crew') : assignees.length + (assignees.length === 1 ? ' person' : ' people')) : 'Who is on this job', j.crew || assignees.length, tab('crew'), { go: 'Assign' });
    add('plan', 'mats', 'Materials ordered', !nMat ? 'Make the order list for this job' : mats.status === 'received' ? 'On site' : mats.status === 'sent' ? 'Ordered' + (mats.sentAt ? ' ' + day(new Date(mats.sentAt)) : '') + ', waiting on delivery' : nMat + ' item' + (nMat === 1 ? '' : 's') + ' on the list, not ordered yet',
      mats.status === 'sent' || mats.status === 'received', tab('materials'), { skippable: true, skipT: 'Nothing to order', go: nMat ? 'Order' : 'Make list' });
    var okP = permits.filter(function (p) { return /^(Approved|Inspection scheduled|Passed|Closed)$/.test(p.status || ''); }).length;
    add('plan', 'permit', permits.length ? 'Permit approved' : 'Permit', permits.length ? okP + ' of ' + permits.length + ' approved' : 'Check whether this job needs one', permits.length ? okP === permits.length : false, tab('permits'), { skippable: !permits.length, skipT: 'No permit needed', go: permits.length ? 'Permits' : 'Check' });

    /* ---- Build ---- */
    if (plan && plan.phases && plan.phases.length) {
      plan.phases.forEach(function (ph, i) {
        add('build', 'ph:' + ph.key, ph.name || 'Phase ' + (i + 1), ph.doneAt ? 'Done ' + day(new Date(ph.doneAt)) : (ph.due ? 'Planned by ' + day(ph.due) : '') + ((+ph.days || 1) > 1 ? ' · ' + ph.days + ' days' : ' · 1 day'), !!ph.doneAt,
          function () { if (window.bpPlanToggle) bpPlanToggle(j.id, ph.key); }, { phase: true, go: 'Mark done' });
      });
    } else {
      add('build', 'phases', 'Set up the phases', 'The steps of the job, each with its days, so you and the crew know what comes next', false, function () { if (window.bpPlanPanel) bpPlanPanel(j.id); else if (window.bpProjTab) bpProjTab('schedule'); }, { go: 'Set up' });
    }
    add('build', 'photos', 'Progress photos', photos ? photos + ' photo' + (photos === 1 ? '' : 's') + ' on the job' : 'Snap the work as it goes: the customer sees them on their page', photos > 0, tab('photos'), { go: 'Add photos' });

    /* ---- Finish ---- */
    add('finish', 'walk', 'Final walkthrough', 'Walk the job with the customer and fix anything on their list', g.done.walk, '', { manual: true });
    if (permits.length) {
      var passed = permits.filter(function (p) { return /^(Passed|Closed)$/.test(p.status || ''); }).length;
      add('finish', 'insp', 'Final inspection passed', passed + ' of ' + permits.length + ' passed', passed === permits.length, tab('permits'), { go: 'Permits' });
    }
    var finSent = fin && (fin.state === 'sent' || fin.state === 'paid');
    add('finish', 'finv', 'Final invoice sent', fin ? money(fin.amount) + (fin.state === 'paid' ? ' paid' : fin.state === 'sent' ? ' sent' : ' to send') : 'Bill what is left on the job', finSent || (est > 0 && got >= est - 0.5), tab('money'), { go: 'Invoice' });
    add('finish', 'paid', 'Paid in full', est > 0 ? money(got) + ' of ' + money(est) : 'No contract amount on the job yet', est > 0 && got >= est - 0.5, tab('money'), { go: 'Money' });
    add('finish', 'done', 'Job marked complete', j.status === 'done' ? 'Done' : 'Closes it out and moves it to finished jobs', j.status === 'done', function () { if (window.bpJobDoneOpen) bpJobDoneOpen(j.id); }, { go: 'Mark done' });
    add('finish', 'review', 'Ask for a review', j.review && j.review.token ? 'Review link made' : 'Happy customers bring the next job', j.review && j.review.token, function () { if (window.bpReviewAsk) bpReviewAsk(j.id); }, { go: 'Ask' });

    S.forEach(function (s) { s.skipped = !s.done && !!g.skip[s.key]; s.ok = s.done || s.skipped; });
    return S;
  }

  var STAGES = [['plan', 'Plan', 'event_note'], ['build', 'Build', 'construction'], ['finish', 'Finish', 'flag']];
  function html(j, inSheet) {
    var S = steps(j), by = {};
    STAGES.forEach(function (st) { by[st[0]] = S.filter(function (s) { return s.stage === st[0]; }); });
    var cur = (STAGES.filter(function (st) { return by[st[0]].some(function (s) { return !s.ok; }); })[0] || STAGES[2])[0];
    var next = S.filter(function (s) { return !s.ok; })[0];
    var openSt = G.open[j.id] || cur;
    var allDone = !next;
    var t = iso(), today = (j.sched && (j.sched.dates || []).indexOf(t) >= 0) || false;
    var pr = window.bpPlan && bpPlan.progress ? bpPlan.progress(j) : null;
    var todayLine = '';
    if (cur === 'build' && j.status !== 'done') {
      var ph = pr && pr.next;
      todayLine = '<div class="pjg-today"><span class="ms">wb_sunny</span><div><b>Plan the day</b><span>' + (today ? 'Crew on site today' : 'No crew day booked today') + (ph ? ' · working on ' + esc(ph.name || 'the next phase') : '') + (pr && pr.late && pr.late.length ? ' · ' + pr.late.length + ' phase' + (pr.late.length === 1 ? '' : 's') + ' behind' : '') + '</span></div></div>';
    }
    var head = allDone
      ? '<div class="pjg-next done"><span class="pjg-nic"><span class="ms">celebration</span></span><div class="pjg-nt"><small>Project guide</small><b>Every step done</b><span>This job is closed out. Nice work.</span></div></div>'
      : '<div class="pjg-next"><span class="pjg-nic"><span class="ms">' + (STAGES.filter(function (x) { return x[0] === next.stage; })[0] || STAGES[0])[2] + '</span></span><div class="pjg-nt"><small>Next step</small><b>' + esc(next.t) + '</b><span>' + esc(next.hint) + '</span></div>'
        + (next.act ? '<button type="button" class="pjg-go" onclick="bpGuideDo(\'' + ea(j.id) + '\',\'' + ea(next.key) + '\')">' + esc(next.go || 'Do it') + '</button>' : '<button type="button" class="pjg-go" onclick="bpGuideTick(\'' + ea(j.id) + '\',\'' + ea(next.key) + '\')">Done</button>') + '</div>';
    var bar = '<div class="pjg-stages" role="tablist" aria-label="Stages">' + STAGES.map(function (st) {
      var a = by[st[0]], d = a.filter(function (s) { return s.ok; }).length, pct = a.length ? Math.round(d / a.length * 100) : 0;
      return '<button type="button" role="tab" aria-selected="' + (openSt === st[0]) + '" class="pjg-st' + (openSt === st[0] ? ' on' : '') + (d === a.length ? ' ok' : '') + (cur === st[0] ? ' cur' : '') + '" onclick="bpGuideStage(\'' + ea(j.id) + '\',\'' + st[0] + '\')">'
        + '<span class="pjg-stt"><span class="ms">' + (d === a.length ? 'check_circle' : st[2]) + '</span>' + st[1] + '<em>' + d + '/' + a.length + '</em></span><span class="pjg-stb"><i style="width:' + pct + '%"></i></span></button>';
    }).join('') + '</div>';
    var list = '<div class="pjg-list">' + by[openSt].map(function (s) {
      var isNext = next && s.key === next.key;
      var canTick = s.manual || s.phase;
      var check = '<button type="button" class="pjg-ck' + (s.ok ? ' on' : '') + '"' + (canTick && !(s.phase && s.done && false) ? ' onclick="bpGuideTick(\'' + ea(j.id) + '\',\'' + ea(s.key) + '\')" aria-label="' + (s.ok ? 'Undo' : 'Mark done') + ': ' + esc(s.t) + '"' : ' tabindex="-1" aria-hidden="true"') + '><span class="ms">' + (s.skipped ? 'remove' : 'check') + '</span></button>';
      var btns = '';
      if (!s.ok && s.act && !s.phase) btns += '<button type="button" class="pjg-b' + (isNext ? ' pri' : '') + '" onclick="bpGuideDo(\'' + ea(j.id) + '\',\'' + ea(s.key) + '\')">' + esc(s.go || 'Go') + '</button>';
      if (!s.ok && s.phase && isNext) btns += '<button type="button" class="pjg-b pri" onclick="bpGuideTick(\'' + ea(j.id) + '\',\'' + ea(s.key) + '\')">Mark done</button>';
      if (!s.ok && s.manual && !s.act) btns += '<button type="button" class="pjg-b' + (isNext ? ' pri' : '') + '" onclick="bpGuideTick(\'' + ea(j.id) + '\',\'' + ea(s.key) + '\')">Done</button>';
      if (!s.ok && s.skippable) btns += '<button type="button" class="pjg-b ghost" onclick="bpGuideSkip(\'' + ea(j.id) + '\',\'' + ea(s.key) + '\')">' + esc(s.skipT || 'Skip') + '</button>';
      if (s.skipped) btns += '<button type="button" class="pjg-b ghost" onclick="bpGuideSkip(\'' + ea(j.id) + '\',\'' + ea(s.key) + '\')">Undo</button>';
      return '<div class="pjg-s' + (s.ok ? ' ok' : '') + (isNext ? ' next' : '') + '">' + check + '<div class="pjg-st2"><b>' + esc(s.t) + '</b><span>' + esc(s.skipped ? (s.skipT || 'Skipped') : s.hint) + '</span></div>' + (btns ? '<div class="pjg-bs">' + btns + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    var sub = allDone ? 'All three stages done' : 'Stage ' + (STAGES.map(function (x) { return x[0]; }).indexOf(cur) + 1) + ' of 3 · ' + (STAGES.filter(function (x) { return x[0] === cur; })[0] || [])[1];
    if (inSheet) return '<div class="pjg-h"><div><b>Project guide</b><span>' + sub + '</span></div><button type="button" class="pjg-x" onclick="bpGuideSheetClose()" aria-label="Close">×</button></div>'
      + (allDone ? head : '') + todayLine + bar + list;
    return '<div class="pjg-h"><b>Project guide</b><span>' + sub + '</span></div>'
      + head + todayLine + bar + list;
  }

  /* 2026-12-10, owner: "takes up a lot of space, try something different" (phones), then "do the
     same on desktop": one slim bar with a progress ring, the stage and the next step, and that
     step's button. Tapping it opens the whole checklist: a bottom sheet on a phone, a window
     in the middle of the screen on a computer. */
  function mini(j) {
    var S = steps(j), next = S.filter(function (s) { return !s.ok; })[0], d = S.filter(function (s) { return s.ok; }).length;
    var pct = S.length ? Math.round(d / S.length * 100) : 0, idj = ea(j.id);
    var st = next ? (STAGES.filter(function (x) { return x[0] === next.stage; })[0] || STAGES[0]) : STAGES[2];
    var extra = '';
    if (next && next.stage === 'build' && j.status !== 'done') {
      var pr = window.bpPlan && bpPlan.progress ? bpPlan.progress(j) : null;
      if ((j.sched && (j.sched.dates || []).indexOf(iso()) >= 0)) extra = ' · crew on site today';
      if (pr && pr.late && pr.late.length) extra += ' · ' + pr.late.length + ' behind';
    }
    var go = !next ? '' : next.act && !next.phase
      ? '<button type="button" class="pjg-mgo" onclick="bpGuideDo(\'' + idj + '\',\'' + ea(next.key) + '\')">' + esc(next.go || 'Do it') + '</button>'
      : '<button type="button" class="pjg-mgo" onclick="bpGuideTick(\'' + idj + '\',\'' + ea(next.key) + '\')">Done</button>';
    return '<button type="button" class="pjg-m" onclick="bpGuideSheet(\'' + idj + '\')" aria-haspopup="dialog" aria-label="Project guide: ' + d + ' of ' + S.length + ' steps done. ' + (next ? 'Next: ' + esc(next.t) : 'Every step done') + '. Open the checklist">'
      + '<span class="pjg-ring' + (next ? '' : ' full') + '" style="--p:' + pct + '"><span>' + (next ? d + '<small>/' + S.length + '</small>' : '<span class="ms">check</span>') + '</span></span>'
      + '<span class="pjg-mt"><small>' + (next ? esc(st[1]) + ' · next step' + extra : 'Project guide') + '</small><b>' + (next ? esc(next.t) : 'Every step done') + '</b></span>'
      + '<span class="pjg-all" aria-hidden="true">All steps<span class="ms">chevron_right</span></span>'
      + '<span class="ms pjg-chev" aria-hidden="true">expand_less</span></button>' + go;
  }
  function sheetDraw(j) {
    var el = $('pjgSheet');
    if (!j) { if (el) el.remove(); return; }
    var top = 0;
    if (!el) {
      el = document.createElement('div'); el.id = 'pjgSheet'; el.className = 'bp-sheet pjg-sh';
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Project guide');
      el.innerHTML = '<div class="bp-sheet-bg" onclick="bpGuideSheetClose()"></div><div class="bp-sheet-card"><i class="bp-sheet-grab"></i><section class="pjg pjg-in"></section></div>';
      ($('bpx') || document.body).appendChild(el);
      drag(el.querySelector('.bp-sheet-card'));
      setTimeout(function () { var x = el.querySelector('.pjg-x'); if (x) try { x.focus({ preventScroll: true }); } catch (e) {} }, 60);
    } else top = el.querySelector('.bp-sheet-card').scrollTop;
    el.querySelector('.pjg-in').innerHTML = html(j, true);
    el.querySelector('.bp-sheet-card').scrollTop = top;
  }
  /* pull the sheet down to close it */
  function drag(card) {
    var y0 = null, dy = 0;
    card.addEventListener('touchstart', function (e) { if (card.scrollTop > 0) { y0 = null; return; } y0 = e.touches[0].clientY; dy = 0; card.style.transition = 'none'; }, { passive: true });
    card.addEventListener('touchmove', function (e) { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) card.style.transform = 'translateY(' + dy + 'px)'; }, { passive: true });
    card.addEventListener('touchend', function () { if (y0 == null) return; y0 = null; card.style.transition = 'transform .2s ease'; if (dy > 90) { window.bpGuideSheetClose(); } else card.style.transform = ''; });
  }

  function host() { return document.querySelector('.bpx-modal [data-pj-pane="details"]'); }
  function draw() {
    var h = host(), id = window._bpProjId; if (!h || !id || crew()) { sheetDraw(null); return; }
    var j = job(id); if (!j || j.status === 'quote') { var old = h.querySelector('.pjg'); if (old) old.remove(); sheetDraw(null); return; }
    lookSigned(j);
    var box = h.querySelector(':scope > .pjg');
    if (!box) { box = document.createElement('section'); box.setAttribute('aria-label', 'Project guide'); h.insertBefore(box, h.firstChild); }
    box.className = 'pjg pjg-mini';
    box.innerHTML = mini(j);
    sheetDraw(G.sheet === id ? j : null);
  }
  G.draw = draw;
  function save() { if (window.bpJobsSet) bpJobsSet(jobs()); }

  window.bpGuideStage = function (id, st) { G.open[id] = st; draw(); };
  window.bpGuideSheet = function (id) { G.sheet = id; draw(); };
  window.bpGuideSheetClose = function () {
    G.sheet = null; var el = $('pjgSheet'); if (!el) return;
    var c = el.querySelector('.bp-sheet-card'); el.classList.add('out');
    setTimeout(function () { if (!G.sheet) sheetDraw(null); }, 180);
    var b = document.querySelector('.pjg-mini .pjg-m'); if (b) try { b.focus({ preventScroll: true }); } catch (e) {}
  };
  /* while the sheet is open it owns Esc (closes just the sheet, not the project) and Tab (stays inside it);
     on window, so it runs before the project page's own keys */
  window.addEventListener('keydown', function (e) {
    var el = $('pjgSheet'); if (!el || !G.sheet) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); window.bpGuideSheetClose(); return; }
    if (e.key !== 'Tab') return;
    e.stopImmediatePropagation();
    var f = Array.prototype.filter.call(el.querySelectorAll('button:not([disabled]),a[href]'), function (x) { return x.offsetParent !== null && x.getAttribute('tabindex') !== '-1'; });
    if (!f.length) return;
    var a = f[0], z = f[f.length - 1];
    if (!el.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
    else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  }, true);
  window.bpGuideDo = function (id, key) {
    var j = job(id); if (!j) return;
    var s = steps(j).filter(function (x) { return x.key === key; })[0]; if (!s) return;
    if (s.phase) return window.bpGuideTick(id, key);
    if (!s.act) return window.bpGuideTick(id, key);
    if (G.sheet) { G.sheet = null; sheetDraw(null); }
    try { s.act(); } catch (e) {}
    /* the tab it opened: scroll it into view on a phone */
    setTimeout(function () { var p = document.querySelector('.bpx-modal [data-pj-pane]:not([hidden])'); if (p && p.scrollIntoView) try { p.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {} }, 60);
  };
  window.bpGuideTick = function (id, key) {
    var j = job(id); if (!j) return;
    if (key.indexOf('ph:') === 0) { if (window.bpPlanToggle) bpPlanToggle(id, key.slice(3)); setTimeout(draw, 30); return; }   /* the phase's own check (and its celebration) */
    var g = gd(j);
    if (g.done[key]) delete g.done[key];
    else {
      g.done[key] = Date.now(); delete g.skip[key];
      var s = steps(j), d = s.filter(function (x) { return x.ok; }).length;
      if (window.bpCelebrate) bpCelebrate((s.filter(function (x) { return x.key === key; })[0] || {}).t || 'Step done', '', { pct: Math.round(d / s.length * 100), of: d + ' of ' + s.length + ' steps' });
    }
    save(); draw();
  };
  window.bpGuideSkip = function (id, key) {
    var j = job(id); if (!j) return;
    var g = gd(j);
    if (g.skip[key]) delete g.skip[key]; else g.skip[key] = Date.now();
    save(); draw();
  };

  /* redraw when the job changes underneath (a phase ticked, money in, crew picked) */
  var T = 0;
  function soon() { clearTimeout(T); T = setTimeout(draw, 60); }
  (function hook(n) {
    if (typeof window.bpJobsSet !== 'function') { if ((n || 0) < 40) setTimeout(function () { hook((n || 0) + 1); }, 250); return; }
    if (window.bpJobsSet._pjg) return;
    var o = window.bpJobsSet, w = function () { var r = o.apply(this, arguments); if (host()) soon(); return r; };
    w._pjg = 1; window.bpJobsSet = w;
  })();
  /* the project page opening (or its Overview being rebuilt) */
  var R = 0;
  try {
    new MutationObserver(function () {
      if (R) return;
      R = requestAnimationFrame(function () { R = 0; var h = host(); if (h && !h.querySelector(':scope > .pjg')) draw(); else if (!h && $('pjgSheet')) { G.sheet = null; sheetDraw(null); } });
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
})();
