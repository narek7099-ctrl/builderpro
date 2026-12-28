/* ==================================================================
   The crew's own BuilderPro: five pages and nothing else.

     Home        where they stand (off / on the clock / on lunch), today's
                 jobs with directions, hours, and one button to the clock.
     Time clock  live clock, status with a running timer, job picker,
                 optional on-site location check, today / this week hours,
                 recent shifts. Punches go to public.time_clock through
                 crew_clock(); clocking out also writes the shift to
                 time_entries, which is what the owner's Employees → Hours
                 and Pay period read. Lunch (unpaid) and short breaks (paid)
                 go through crew_break() into time_breaks; the hours saved at
                 clock-out are net of lunch.
     Projects    active jobs assigned to them or their crew. Tapping one
                 opens a read-only project sheet in the owner's style
                 (Overview, Schedule, Crew, Materials, Permits, Photos,
                 Documents, Blueprints). No money, no editing; adding
                 photos / documents / blueprints is allowed.
                 A crew lead (crews[].lead in the owner's settings) also gets
                 "Clock in crew" / "Clock out crew": tick who is actually
                 there, confirm, and crew_clock_for() punches each of them
                 exactly as if they had clocked themselves. Anyone clocked
                 by someone else sees "Clocked in by Marcus" with a
                 "Not me? Report" button (crew_clock_dispute()).
     My crew     who they work with, and how to reach the office
     My ID       their badge, with a profile photo they can change
     Messages    portal/teamchat.js

   All of it comes from crew_me() / crew_clock() / crew_add_file() /
   crew_set_photo() in the database, which is where the limits are
   enforced: a crew login can't read the projects table, pay rates or
   anyone else's clock.
   ================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s); };
  var C = window.BP_CREWAPP = { me: null, busy: null, job: null, tab: 'details', log: null, tick: null };
  var ONSITE_M = 250;   /* within this many meters of the job counts as on site */
  var LS = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

  function area() { return $('bpxViewArea'); }
  function load(force) {
    if (C.me && !force) return Promise.resolve(C.me);
    if (C.busy && !force) return C.busy;
    C.busy = Promise.resolve(BP_SB.rpc('crew_me')).then(function (r) {
      C.busy = null;
      if (r && r.error) throw r.error;
      C.me = r.data || {}; paintMe(); keepAhead(C.me); return C.me;
    });
    return C.busy;
  }
  /* offline mode (portal/offline.js keeps every answer): while there's signal, quietly ask
     for today's and tomorrow's job checklists and the break state, so they open with none */
  var aheadAt = 0;
  function keepAhead(me) {
    if (!window.bpOffline || !bpOffline.online() || Date.now() - aheadAt < 10 * 60000) return;
    aheadAt = Date.now();
    var d0 = iso(new Date()), d1 = iso(new Date(Date.now() + 864e5));
    (me.projects || []).filter(function (j) { var ds = (j.sched && j.sched.dates) || []; return ds.indexOf(d0) > -1 || ds.indexOf(d1) > -1; }).slice(0, 12)
      .forEach(function (j, i) { setTimeout(function () { Promise.resolve(BP_SB.rpc('crew_checklist', { p_job: j.id })).catch(function () {}); }, 800 + i * 400); });
    setTimeout(function () { loadBrk(); }, 600);
  }
  function wait(msg) { var a = area(); if (a) a.innerHTML = msg ? '<div class="bpx-panel"><div class="bpx-mut" style="font-size:14px">' + msg + '</div></div>' : '<div class="bp-skel" role="status" aria-label="Loading"><i></i><i></i><i></i></div>'; }
  function fail() { var a = area(); if (a) a.innerHTML = '<div class="bpx-panel"><div class="bpx-empty2">Couldn’t load this just now. Check your signal and try again.</div></div>'; }
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function t12(hhmm) { var p = String(hhmm || '').split(':'), h = +p[0]; if (isNaN(h)) return ''; return (h % 12 || 12) + (p[1] && p[1] !== '00' ? ':' + p[1] : '') + (h >= 12 ? ' PM' : ' AM'); }
  function clock(ts) { return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  function dayLbl(d) { return d === iso(new Date()) ? 'Today' : new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); }
  function pretty(d) { if (!d) return ''; var x = new Date(String(d).length <= 10 ? d + 'T12:00:00' : d); return isNaN(x) ? esc(d) : x.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }); }
  function onToday(j) { return ((j.sched && j.sched.dates) || []).indexOf(iso(new Date())) > -1; }
  function slotLbl(j, day) {
    var s = j.sched || {}, sl = s.slots && s.slots[day], t = (sl && sl.t) || s.time; if (!t) return '';
    var d = +(sl && sl.dur) || +s.dur || 0, p = t.split(':'), m = (+p[0]) * 60 + (+p[1] || 0) + d;
    return t12(t) + (d ? ' – ' + t12(('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2)) : '');
  }
  function hm(ms) { var m = Math.max(0, Math.floor(ms / 60000)); return Math.floor(m / 60) + 'h ' + ('0' + (m % 60)).slice(-2) + 'm'; }
  function hms(ms) { var s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 3600) + ':' + ('0' + Math.floor(s % 3600 / 60)).slice(-2) + ':' + ('0' + (s % 60)).slice(-2); }
  function initials(n) { var p = String(n || '').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase(); }
  function telOf(p) { return String(p || '').replace(/[^\d+]/g, ''); }
  /* no employee record with this login's email: nothing to show yet */
  function unlinked() {
    var a = area(); if (!a) return true;
    if (C.me && C.me.employee) return false;
    a.innerHTML = '<div class="bpx-panel ca-empty"><span class="ms">badge</span><b>You’re not set up yet</b>'
      + '<p>Ask your boss to add you under <b>Employees</b> with this email address, then put you in a crew:</p>'
      + '<code>' + esc((window.BP_TEAM && BP_TEAM.email) || (window._bpEmail || 'your email')) + '</code></div>';
    return true;
  }
  function stopTick() { if (C.tick) { clearInterval(C.tick); C.tick = null; } }

  /* ========================================================= avatars ===
     A profile photo is stored at <owner>/employees/<id>/avatar.jpg in the
     private project-files bucket; employees.photo_url keeps
     "sb:<path>#<version>" (the version only busts caches). */
  /* index.html's bpAvatar(name, size) draws initials on the contact pages:
     keep it callable and hang the photo helpers on it */
  var AV = window.bpAvatar = typeof window.bpAvatar === 'function' ? window.bpAvatar : function () { return ''; };
  AV.cache = {};
  AV.url = function (ref) {
    if (!ref) return Promise.resolve('');
    if (String(ref).indexOf('sb:') !== 0) return Promise.resolve(ref);
    var c = AV.cache[ref]; if (c && c.until > Date.now()) return Promise.resolve(c.url);
    if (!(window.BP_SB && BP_SB.storage)) return Promise.resolve('');
    var path = ref.slice(3).split('#')[0];
    return Promise.resolve(BP_SB.storage.from('project-files').createSignedUrl(path, 3600)).then(function (r) {
      var u = (r && r.data && r.data.signedUrl) || '';
      if (u) AV.cache[ref] = { url: u, until: Date.now() + 50 * 60 * 1000 };
      return u;
    }).catch(function () { return ''; });
  };
  /* <span class="av"> with initials, the photo laid over it once it resolves */
  AV.html = function (ref, name, cls, style) {
    return '<span class="bp-av ' + (cls || '') + '"' + (style ? ' style="' + style + '"' : '') + '><span>' + esc(initials(name)) + '</span>'
      + (ref ? '<img alt="" data-av="' + esc(ref) + '" hidden>' : '') + '</span>';
  };
  AV.fill = function (root) {
    Array.prototype.forEach.call((root || document).querySelectorAll('img[data-av]'), function (im) {
      var ref = im.getAttribute('data-av'); im.removeAttribute('data-av');
      AV.url(ref).then(function (u) { if (!u) return; im.onload = function () { im.hidden = false; }; im.src = u; });
    });
  };
  /* pick a picture (camera on a phone), crop it to a circle, resolve to a 512px JPEG blob */
  AV.pick = function (title) {
    return new Promise(function (resolve) {
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
      inp.style.display = 'none'; document.body.appendChild(inp);
      inp.onchange = function () {
        var f = inp.files && inp.files[0]; inp.remove(); if (!f) return resolve(null);
        var rd = new FileReader();
        rd.onload = function () { AV.crop(rd.result, title).then(resolve); };
        rd.onerror = function () { resolve(null); };
        rd.readAsDataURL(f);
      };
      inp.click();
    });
  };
  AV.crop = function (src, title) {
    return new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () {
        var S = 260, st = { z: 1, x: 0, y: 0 }, base = S / Math.min(im.width, im.height);
        bpModal('<h3>' + esc(title || 'Your photo') + '</h3><div class="bpx-sub">Drag to move, slide to zoom.</div>'
          + '<div class="av-crop" id="avCrop" style="width:' + S + 'px;height:' + S + 'px"><img id="avImg" src="' + src + '" alt="" draggable="false"></div>'
          + '<input type="range" id="avZoom" class="av-zoom" min="1" max="3" step="0.01" value="1" aria-label="Zoom">'
          + '<div class="row"><button class="bpx-btn ghost" id="avNo">Cancel</button><button class="bpx-btn" id="avYes">Use photo</button></div>');
        var img = $('avImg'), box = $('avCrop'), done = false;
        var clamp = function () {
          var w = im.width * base * st.z, h = im.height * base * st.z;
          st.x = Math.min(0, Math.max(S - w, st.x)); st.y = Math.min(0, Math.max(S - h, st.y));
          img.style.width = w + 'px'; img.style.height = h + 'px'; img.style.transform = 'translate(' + st.x + 'px,' + st.y + 'px)';
        };
        st.x = (S - im.width * base) / 2; st.y = (S - im.height * base) / 2; clamp();
        $('avZoom').oninput = function () {
          var nz = +this.value, cx = S / 2 - st.x, cy = S / 2 - st.y, k = nz / st.z;
          st.z = nz; st.x = S / 2 - cx * k; st.y = S / 2 - cy * k; clamp();
        };
        var drag = null;
        box.onpointerdown = function (e) { drag = { x: e.clientX - st.x, y: e.clientY - st.y }; try { box.setPointerCapture(e.pointerId); } catch (x) {} };
        box.onpointermove = function (e) { if (!drag) return; st.x = e.clientX - drag.x; st.y = e.clientY - drag.y; clamp(); };
        box.onpointerup = box.onpointercancel = function () { drag = null; };
        var finish = function (v) { if (done) return; done = true; bpCloseModal(); resolve(v); };
        $('avNo').onclick = function () { finish(null); };
        $('avYes').onclick = function () {
          var cv = document.createElement('canvas'); cv.width = cv.height = 512;
          var k = 512 / S, sc = base * st.z * k;
          var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 512);
          g.drawImage(im, st.x * k, st.y * k, im.width * sc, im.height * sc);
          cv.toBlob(function (b) { finish(b); }, 'image/jpeg', 0.86);
        };
      };
      im.onerror = function () { resolve(null); };
      im.src = src;
    });
  };
  /* upload a cropped photo for an employee; resolves to the stored reference */
  AV.upload = function (owner, empId, blob) {
    var path = owner + '/employees/' + empId + '/avatar.jpg';
    return Promise.resolve(BP_SB.storage.from('project-files').upload(path, blob, { contentType: 'image/jpeg', upsert: true }))
      .then(function (r) { if (r && r.error) throw r.error; return 'sb:' + path + '#' + Date.now().toString(36); });
  };

  /* the crew member's photo in the top bar and on the sidebar account card */
  function paintMe() {
    if (!(window.bpTeamIsCrew && bpTeamIsCrew())) return;
    var e = (C.me && C.me.employee) || null; if (!e) return;
    window.bpMeAvatar = { ref: e.photo || '', name: e.name || '' };
    var av = $('hlAv');
    if (av) {
      av.classList.add('has-ph'); av.innerHTML = '<span>' + esc(initials(e.name)) + '</span>';
      if (e.photo) AV.url(e.photo).then(function (u) { if (u && $('hlAv')) $('hlAv').innerHTML = '<img src="' + esc(u) + '" alt="">'; });
    }
    var lg = $('hlAcctLogo'), bz = $('hlBiz');
    if (bz) bz.textContent = e.name || 'BuilderPro';
    if (lg) {
      lg.classList.add('ca-me');
      lg.innerHTML = '<span class="ca-mei">' + esc(initials(e.name)) + '</span>';
      if (e.photo) AV.url(e.photo).then(function (u) { var l = $('hlAcctLogo'); if (u && l) l.innerHTML = '<img src="' + esc(u) + '" alt="">'; });
    }
  }
  window.bpCrewPaintMe = paintMe;

  /* ----------------------------------------------------------- clock --- */
  function weekStart() { var d = new Date(); d.setHours(0, 0, 0, 0); var k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return d; }
  /* turn punches (newest first) into shifts {in, out|null, job, onSite, ms} */
  function shifts(rows) {
    var asc = rows.slice().sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); }), out = [], cur = null;
    asc.forEach(function (x) {
      var by = x.clocked_by_name && othersPunch(x) ? { id: x.id, kind: x.kind, name: x.clocked_by_name, at: x.at, disp: x.disputed_at } : null;
      if (x.kind === 'in') { if (cur) out.push(cur); cur = { inAt: x.at, outAt: null, job: x.job_name, onSite: x.on_site, hours: null, by: by ? [by] : [] }; }
      else if (cur) { cur.outAt = x.at; cur.hours = x.hours; if (by) cur.by.push(by); out.push(cur); cur = null; }
    });
    if (cur) out.push(cur);
    out.forEach(function (s) { s.ms = (s.outAt ? Date.parse(s.outAt) : Date.now()) - Date.parse(s.inAt); });
    return out.reverse();
  }

  /* ---- lunches and breaks (crew_break): lunch is unpaid and comes off the
     shift's hours, a short break is paid. C.brk is the open shift's breaks. */
  var BRK = { lunch: { t: 'Lunch', ic: 'restaurant', pay: 'Unpaid' }, break: { t: 'Break', ic: 'coffee', pay: 'Paid' } };
  function loadBrk() {
    return Promise.resolve(BP_SB.rpc('crew_break', { p_action: 'state', p_kind: 'break' }))
      .then(function (r) { C.brk = (r && !r.error && r.data && r.data.on) ? r.data : null; if (window.bpOffline && r && r.data) bpOffline.noteBreak(r.data); })
      .catch(function () { C.brk = null; });
  }
  function lunchMs() {
    return ((C.brk && C.brk.breaks) || []).reduce(function (t, x) {
      return x.kind === 'lunch' ? t + Math.max(0, (x.end ? Date.parse(x.end) : Date.now()) - Date.parse(x.at)) : t;
    }, 0);
  }
  /* paid time on the open shift so far */
  function workedMs() { var o = C.me && C.me.open; return o ? Math.max(0, Date.now() - Date.parse(o.at) - lunchMs()) : 0; }
  /* off | on | lunch | break */
  function state() { if (!(C.me && C.me.open)) return 'off'; var b = C.brk && C.brk.open; return b ? b.kind : 'on'; }
  function brkMs() { var b = C.brk && C.brk.open; return b ? Date.now() - Date.parse(b.at) : 0; }
  function mins(ms) { var m = Math.round(ms / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + ('0' + (m % 60)).slice(-2) + 'm'; }

  /* hours worked today / this week; closed shifts use their saved (net) hours */
  function totals(list) {
    var t0 = new Date(); t0.setHours(0, 0, 0, 0); t0 = t0.getTime();
    var w0 = weekStart().getTime(), now = Date.now(), day = 0, week = 0, n = 0;
    list.forEach(function (s) {
      var a = Date.parse(s.inAt), b = s.outAt ? Date.parse(s.outAt) : now;
      if (b <= w0) return;
      var paid = s.outAt ? (s.hours != null ? +s.hours * 3600000 : b - a) : workedMs(), span = Math.max(1, b - a);
      day += paid * Math.max(0, b - Math.max(a, t0)) / span;
      week += paid * Math.max(0, b - Math.max(a, w0)) / span;
      n++;
    });
    return { day: day, week: week, n: n };
  }
  function jobLabel(j) { return (j.name || 'Project') + (j.title ? ' — ' + j.title : ''); }

  function roster() {
    return Promise.resolve(BP_SB.rpc('crew_lead_roster')).then(function (r) {
      C.lead = (r && !r.error && r.data && r.data.crews && r.data.crews.length) ? r.data : null;
    }).catch(function () { C.lead = null; });
  }
  function loadLog() {
    var since = new Date(weekStart().getTime() - 14 * 86400000).toISOString();
    return Promise.resolve(BP_SB.from('time_clock').select('id,kind,at,job_name,on_site,hours,clocked_by_name,clocked_by,disputed_at').gte('at', since).order('at', { ascending: false }).limit(200))
      .then(function (r) { if (r && r.error) throw r.error; C.log = shifts((r && r.data) || []); return C.log; });
  }
  function hello() { var h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }
  var ST_LBL = { off: 'Off the clock', on: 'On the clock', lunch: 'On lunch', break: 'On a break' };
  function sumHtml() {
    return '<div class="bpx-panel ck-sum"><div><small>Today</small><b id="ck-day">—</b></div><div><small>This week</small><b id="ck-week">—</b></div><div><small>Shifts</small><b id="ck-n">—</b></div></div>';
  }

  /* ============================================================ home === */
  /* the crew's first page: where they stand, today's jobs, one button to the clock */
  function mapsUrl(a) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a); }
  window.bpCrewOpen = function (id) { C.job = id; C.tab = 'details'; bpNav('crewprojects'); };
  window.bpCrewDash = function () {
    stopTick(); wait();
    Promise.all([load(true), loadBrk()]).then(function () {
      if (unlinked()) return;
      var me = C.me, e = me.employee, o = me.open, st = state(), jobs = me.projects || [], day = iso(new Date());
      var today = jobs.filter(onToday);
      /* 2026-11-24: inspections and visits the office sent you to (Calendar, Who's going) */
      var visits = me.visits || [], vToday = visits.filter(function (v) { return v.day === day; });
      var vNext = visits.filter(function (v) { return v.day > day; })[0];
      var next = jobs.map(function (j) { var d = ((j.sched && j.sched.dates) || []).filter(function (x) { return x > day; }).sort()[0]; return d ? { j: j, d: d } : null; })
        .filter(Boolean).sort(function (a, b) { return a.d < b.d ? -1 : 1; })[0];
      var oj = o ? jobOf(o.job_id) : null;
      var line = st === 'off'
        ? (today.length ? 'You’re booked on ' + jobWords(today[0]) + ' today.'
          : vToday.length ? esc(vToday[0].title || 'A visit') + (vToday[0].customer ? ' at ' + esc(vToday[0].customer) : '') + (vToday[0].time ? ', ' + t12(vToday[0].time) : '') + ' today.'
          : 'Clock in when you get to work.')
        : (st === 'on' ? 'Since ' + clock(o.at) : BRK[st].t + ' since ' + clock(C.brk.open.at) + ' · ' + BRK[st].pay.toLowerCase())
          + (o.job_name ? ' · ' + (oj ? jobWords(oj) : esc(o.job_name)) : '');
      var status = '<div class="bpx-panel chm-status chm-' + st + '">'
        + '<div class="chm-st"><span class="chm-dot"></span>' + ST_LBL[st] + '</div>'
        + (st === 'off' ? '<b class="chm-big">Ready to start?</b>' : '<b class="chm-big chm-num" id="chm-run">' + hms(st === 'on' ? workedMs() : brkMs()) + '</b>')
        + '<p>' + line + '</p>'
        + '<button type="button" class="ck-btn chm-go' + (st === 'off' ? '' : ' alt') + '" id="chm-go" onclick="' + (st === 'off' && today.length === 1 ? 'bpCrewQuickIn(\'' + esc(today[0].id) + '\')' : 'bpNav(\'crewclock\')') + '"><span class="ms">' + (st === 'off' ? 'login' : 'schedule') + '</span><span>' + (st === 'off' ? 'Clock in' : 'Open time clock') + '</span></button></div>';
      var jobRow = function (j) {
        var slot = slotLbl(j, day);
        return '<div class="chm-job"><button type="button" class="chm-job-main" onclick="bpCrewOpen(\'' + esc(j.id) + '\')"><span class="chm-job-ic"><span class="ms">construction</span></span>'
          + '<div><b>' + esc(j.name || 'Project') + (j.title ? ' · ' + esc(j.title) : '') + '</b><span>' + (slot ? slot + (j.addr ? ' · ' : '') : '') + esc(j.addr || '') + '</span></div></button>'
          + (j.addr ? '<a class="chm-dir" href="' + esc(mapsUrl(j.addr)) + '" target="_blank" rel="noopener" aria-label="Directions to ' + esc(j.name || 'the job') + '"><span class="ms">directions</span></a>' : '') + '</div>';
      };
      var visitRow = function (v) {
        var when = v.time ? t12(v.time) : '';
        return '<div class="chm-job"><div class="chm-job-main chm-visit"><span class="chm-job-ic"><span class="ms">' + (v.kind === 'job' ? 'construction' : 'roofing') + '</span></span>'
          + '<div><b>' + esc(v.title || 'Visit') + (v.customer ? ' · ' + esc(v.customer) : '') + '</b><span>' + (when ? when + (v.addr ? ' · ' : '') : '') + esc(v.addr || '') + '</span></div></div>'
          + (v.phone ? '<a class="chm-dir" href="tel:' + esc(v.phone) + '" aria-label="Call ' + esc(v.customer || 'the customer') + '"><span class="ms">call</span></a>' : '')
          + (v.addr ? '<a class="chm-dir" href="' + esc(mapsUrl(v.addr)) + '" target="_blank" rel="noopener" aria-label="Directions to ' + esc(v.customer || 'the visit') + '"><span class="ms">directions</span></a>' : '') + '</div>';
      };
      var tile = function (v, ic, t, s) { return '<button type="button" class="chm-tile" onclick="bpNav(\'' + v + '\')"><span class="ms">' + ic + '</span><b>' + t + '</b><small>' + s + '</small></button>'; };
      /* 2026-12-06 (owner: "make the employees app more professional like we did for the contractors"):
         on a phone the crew's Today is built from the contractor's phone home: greeting, the clock as one
         calm card, the week with what they're booked on, round shortcuts, hours, and their jobs as rows. */
      if (window.bpAppLayout ? bpAppLayout() : (window.innerWidth || 1000) <= 760) {
        C.h6 = { st: st, line: line, today: today, visits: visits, jobs: jobs };
        home6(); AV.fill(area());
        loadLog().then(paintTotals).catch(function () {});
        C.tick = setInterval(function () {
          var r = $('chm-run'); if (!r) return stopTick();
          r.textContent = hms(state() === 'on' ? workedMs() : brkMs());
          if (new Date().getSeconds() === 0 && C.log) paintTotals();
        }, 1000);
        return;
      }
      area().innerHTML = '<div class="ca-wrap chm">'
        + '<div class="chm-hero">' + AV.html(e.photo, e.name, 'chm-av') + '<div><small>' + new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }) + '</small>'
          + '<h2>' + hello() + ', ' + esc((e.name || '').split(' ')[0]) + '</h2><span>' + [me.business && me.business.name, me.crew && me.crew.name].filter(Boolean).map(esc).join(' · ') + '</span></div></div>'
        + '<div class="chm-grid"><div class="ck-col">' + status
          + '<div class="bpx-panel"><div class="chm-h"><b>Today’s jobs</b><button type="button" onclick="bpNav(\'crewprojects\')">All jobs</button></div>'
            + (today.length || vToday.length ? today.map(jobRow).join('') + vToday.map(visitRow).join('')
              : '<div class="chm-none"><span class="ms">event_available</span><div><b>Nothing booked for you today</b>'
                + (next && (!vNext || next.d <= vNext.day) ? '<span>Next: ' + jobWords(next.j) + ', ' + dayLbl(next.d) + (slotLbl(next.j, next.d) ? ' · ' + slotLbl(next.j, next.d) : '') + '</span>'
                  : vNext ? '<span>Next: ' + esc(vNext.title || 'Visit') + (vNext.customer ? ' at ' + esc(vNext.customer) : '') + ', ' + dayLbl(vNext.day) + (vNext.time ? ' · ' + t12(vNext.time) : '') + '</span>'
                  : '<span>Your boss adds you to jobs on the schedule.</span>') + '</div></div>')
            + (visits.filter(function (v) { return v.day > day; }).length ? '<div class="chm-h" style="margin-top:14px"><b>Coming up</b></div>' + visits.filter(function (v) { return v.day > day; }).slice(0, 5).map(function (v) {
                var r = visitRow(v); return r.replace('<span>' + (v.time ? t12(v.time) : ''), '<span>' + dayLbl(v.day) + (v.time ? ' · ' + t12(v.time) : ''));
              }).join('') : '')
          + '</div></div>'
        + '<div class="ck-side">' + sumHtml()
          + '<div class="chm-tiles">' + tile('crewclock', 'qr_code_2', 'Take payment', 'They scan and pay').replace(/onclick="[^"]*"/, 'onclick="bpTakePay()"') + tile('crewprojects', 'construction', 'Projects', plural(jobs.length, 'active job', 'active jobs'))
            + tile('crewmsgs', 'chat', 'Messages', 'Office and crew') + tile('crewhome', 'groups', 'My crew', me.crew ? esc(me.crew.name) : 'Who you work with')
            + tile('crewid', 'badge', 'My ID', 'Photo and about me') + '</div></div></div></div>';
      AV.fill(area());
      loadLog().then(paintTotals).catch(function () {});
      C.tick = setInterval(function () {
        var r = $('chm-run'); if (!r) return stopTick();
        r.textContent = hms(state() === 'on' ? workedMs() : brkMs());
        if (new Date().getSeconds() === 0 && C.log) paintTotals();
      }, 1000);
    }).catch(fail);
  };

  /* the phone Today (see bpCrewDash): redrawn in place when a day in the week is tapped */
  function home6() {
    var me = C.me, e = me.employee || {}, H = C.h6, st = H.st, day = iso(new Date()), sel = Math.max(0, Math.min(6, C.d6 || 0));
    var days = []; for (var i = 0; i < 7; i++) { var d0 = new Date(); d0.setDate(d0.getDate() + i); days.push(d0); }
    var onDay = function (d0) {
      var k = iso(d0);
      var js = H.jobs.filter(function (j) { return ((j.sched && j.sched.dates) || []).indexOf(k) > -1; }).map(function (j) {
        return { t: slotLbl(j, k) || 'All day', w: j.name || 'Project', s: j.title || 'Job', go: "bpCrewOpen('" + esc(j.id) + "')" };
      });
      var vs = H.visits.filter(function (v) { return v.day === k; }).map(function (v) {
        return { t: v.time ? t12(v.time) : 'All day', w: v.title || 'Visit', s: (v.customer || '') + (v.addr ? (v.customer ? ' · ' : '') + v.addr : ''), go: v.addr ? "window.open('" + esc(mapsUrl(v.addr)) + "','_blank')" : '' };
      });
      return js.concat(vs);
    };
    var week = '<div class="h6-days">' + days.map(function (d0, i) {
      return '<button type="button" class="h6-day' + (i === sel ? ' on' : '') + (i === 0 ? ' today' : '') + '" onclick="bpCrewDay6(' + i + ')" aria-pressed="' + (i === sel) + '">'
        + '<small>' + d0.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3) + '</small><b>' + d0.getDate() + '</b><i class="' + (onDay(d0).length ? 'has' : '') + '"></i></button>';
    }).join('') + '</div>';
    var ag = onDay(days[sel]), selName = sel === 0 ? 'Today' : sel === 1 ? 'Tomorrow' : days[sel].toLocaleDateString('en-US', { weekday: 'long' });
    var agHtml = ag.length ? ag.map(function (r) { return '<button type="button" class="h6-ev"' + (r.go ? ' onclick="' + r.go + '"' : '') + '><span class="h6-evt">' + esc(r.t) + '</span><span class="h6-evb"><b>' + esc(r.w) + '</b><small>' + esc(r.s) + '</small></span><span class="ms">chevron_right</span></button>'; }).join('')
      : '<div class="h6-free"><span>Nothing booked for you ' + (sel === 0 ? 'today' : sel === 1 ? 'tomorrow' : 'on ' + selName) + '</span></div>';
    var weekCard = '<section class="h6-week"><div class="h6-wh"><b>' + selName + '</b><span>' + days[sel].toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + '</span></div>' + week + '<div class="h6-agenda">' + agHtml + '</div></section>';
    var on = st !== 'off';
    var clock = '<section class="ch6-clock st-' + st + '"><div class="ch6-top"><span class="ch6-dot"></span><b>' + ST_LBL[st] + '</b>'
      + (on ? '<span class="ch6-run" id="chm-run">' + hms(st === 'on' ? workedMs() : brkMs()) + '</span>' : '') + '</div>'
      + '<p class="ch6-line">' + H.line + '</p>'
      + (on ? '<button type="button" class="ch6-go alt" onclick="bpNav(\'crewclock\')"><span class="ms">schedule</span><span>Open time clock</span></button>'
        : '<button type="button" class="ck-btn ch6-go" onclick="' + (H.today.length === 1 ? 'bpCrewQuickIn(\'' + esc(H.today[0].id) + '\')' : 'bpNav(\'crewclock\')') + '"><span class="ms">login</span><span>Clock in</span></button>')
      + '</section>';
    var act = function (v, ic, t, pri) { return '<button type="button" class="h6-act' + (pri ? ' pri' : '') + '" onclick="bpNav(\'' + v + '\')"><span class="h6-ai"><span class="ms">' + ic + '</span></span><span>' + t + '</span></button>'; };
    /* Take payment (portal/takepay.js), owner 2026-12-25; My ID is under Me */
    var acts = '<section class="h6-acts">' + act('crewclock', 'qr_code_2', 'Take payment', 1).replace(/onclick="[^"]*"/, 'onclick="bpTakePay()"') + act('crewclock', 'schedule', 'Time clock') + act('crewhome', 'groups', 'My crew') + act('assets', 'construction', 'Equipment') + '</section>';
    var hours = '<section class="ch6-hours"><div class="h6-sh"><b>Your hours</b><button type="button" onclick="bpNav(\'crewclock\')">Time clock</button></div>'
      + '<div class="ch6-hrow"><div><small>Today</small><b id="ck-day">—</b></div><div><small>This week</small><b id="ck-week">—</b></div><div><small>Shifts</small><b id="ck-n">—</b></div></div></section>';
    var row = function (j) {
      var ph = j.plan && j.plan.phases && j.plan.phases.length ? j.plan.phases : null, dn = ph ? ph.filter(function (x) { return x.doneAt; }).length : 0;
      var wk = ph ? Math.round(dn / ph.length * 100) : 0, nxt = ph ? ph.filter(function (x) { return !x.doneAt; })[0] : null;
      var nd = ((j.sched && j.sched.dates) || []).filter(function (x) { return x >= day; }).sort()[0];
      var ini = String(j.name || 'P').replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean).map(function (w) { return w.charAt(0); });
      ini = ((ini[0] || 'P') + (ini.length > 1 ? ini[ini.length - 1] : '')).toUpperCase();
      return '<button type="button" class="h6-job h6-row" onclick="bpCrewOpen(\'' + esc(j.id) + '\')">'
        + '<span class="h6-jb"><b>' + esc(j.name || 'Project') + '</b><small>' + esc(j.title || 'Job') + (j.addr ? ' · ' + esc(j.addr) : '') + '</small>'
        + (ph ? '<span class="h6-bar"><i style="width:' + wk + '%"></i></span>' : '')
        + '<span class="h6-jf"><span>' + (nxt ? 'Next: ' + esc(nxt.name) : ph ? 'All phases done' : '') + '</span><b>' + (nd ? dayLbl(nd) : '') + '</b></span></span></button>';
    };
    var jobs = '<section class="h6-jobs"><div class="h6-sh"><b>Your jobs</b>' + (H.jobs.length ? '<span>' + H.jobs.length + '</span>' : '') + '<button type="button" onclick="bpNav(\'crewprojects\')">See all</button></div>'
      + (H.jobs.length ? H.jobs.slice(0, 4).map(row).join('') : '<div class="h6-free"><span>No jobs yet. Your boss adds you to jobs on the schedule.</span></div>') + '</section>';
    area().innerHTML = '<div class="mh2 mh3 mh5 h6 ch6">'
      + '<header class="h6-hi"><h1>' + hello() + ', ' + esc((e.name || '').split(' ')[0]) + '</h1>'
      + '<span class="ch6-sub">' + [me.business && me.business.name, me.crew && me.crew.name].filter(Boolean).map(esc).join(' · ') + '</span></header>'
      + clock + weekCard + acts + hours + jobs + '</div>';
    /* today's weather beside the greeting: where today's job is, else the company (portal/weather.js) */
    try { if (window.bpWeather && !sel) { var tj = H.today[0] || H.jobs[0] || {}; bpWeather.mount(area().querySelector('.h6-wh'), tj.addr || (me.business && me.business.address) || ''); } } catch (e) {}
    if (C.log) paintTotals();
  }
  window.bpCrewDay6 = function (i) { C.d6 = i; if (C.h6 && C.me) home6(); };

  /* ====================================================== time clock === */
  window.bpCrewClock = function () {
    stopTick(); wait();
    Promise.all([load(true), roster(), loadBrk()]).then(function () {
      if (unlinked()) return;
      var me = C.me, open = me.open, jobs = me.projects || [], day = iso(new Date()), st = state();
      var geoOn = LS.get('caGeo') !== '0', body;
      var geo = '<label class="ck-geo"><input type="checkbox" id="ck-geo"' + (geoOn ? ' checked' : '') + ' onchange="bpCrewGeo(this.checked)"><span class="ck-sw"></span>'
        + '<div><b>Share my location</b><span>Confirms you’re on site. Saved only with the punch.</span></div></label>';
      if (st === 'off') {
        var today = jobs.filter(onToday), rest = jobs.filter(function (j) { return !onToday(j); });
        var opt = function (j, dflt) {
          return '<label class="ck-job"><input type="radio" name="ca-job" value="' + esc(j.id) + '"' + (dflt ? ' checked' : '') + '>'
            + '<span class="ck-jr"></span><div><b>' + esc(j.name || 'Project') + '</b><span>' + esc(j.title || '') + (j.addr ? ' · ' + esc(j.addr) : '') + '</span>'
            + (onToday(j) ? '<small>Booked today' + (slotLbl(j, day) ? ' · ' + slotLbl(j, day) : '') + '</small>' : '') + '</div></label>';
        };
        var noJob = function (dflt) { return '<label class="ck-job"><input type="radio" name="ca-job" value=""' + (dflt ? ' checked' : '') + '><span class="ck-jr"></span><div><b>No specific job</b><span>Shop time, pickup, travel</span></div></label>'; };
        var others = rest.map(function (j, i) { return opt(j, !today.length && i === 0); }).join('') + noJob(!jobs.length);
        body = '<div class="ck-status"><div class="ck-pulse"><i></i></div><div class="ck-st"><small>Off the clock</small><b>Not clocked in</b><span>Pick the job you’re at, then clock in.</span></div></div>'
          + '<div class="ck-sec"><div class="ck-h">Job</div>'
            + (today.length ? today.map(function (j, i) { return opt(j, i === 0); }).join('') + '<details class="ck-more"><summary>Other jobs<span class="ms">expand_more</span></summary>' + others + '</details>' : others)
          + '</div>' + geo
          + '<button class="ck-btn" id="ca-go" onclick="bpCrewClockGo(\'in\')"><span class="ms">login</span><span>Clock in</span></button>';
      } else {
        var oj = jobs.filter(function (j) { return j.id === open.job_id; })[0];
        var onB = st !== 'on', B = onB ? BRK[st] : null;
        var taken = ((C.brk && C.brk.breaks) || []).filter(function (x) { return x.end; });
        body = '<div class="ck-status ' + (onB ? 'brk' : 'on') + '"><div class="ck-pulse"><i></i></div><div class="ck-st">'
            + '<small>' + (onB ? B.t + ' · ' + B.pay.toLowerCase() : 'On the clock') + '</small>'
            + '<b>' + (onB ? 'Started at ' + clock(C.brk.open.at) : 'Clocked in at ' + clock(open.at)) + '</b>'
            + '<span>' + (open.job_name ? esc(oj ? jobLabel(oj) : open.job_name) : 'No specific job') + '</span>'
            + (!onB && open.on_site === true ? '<em class="ok"><span class="ms">where_to_vote</span>Verified on site</em>' : !onB && open.on_site === false ? '<em class="warn"><span class="ms">wrong_location</span>Clocked in away from the job</em>' : '')
          + '</div><div class="ck-timer"><small>' + (onB ? B.t : 'Worked') + '</small><b id="ck-run">' + hms(onB ? brkMs() : workedMs()) + '</b></div></div>'
          + (open.by_other ? byLead(open.id, 'in', open.clocked_by_name, open.at, open.disputed_at) : '')
          + (taken.length ? '<div class="ck-taken">' + taken.map(function (x) {
              return '<span><span class="ms">' + BRK[x.kind].ic + '</span>' + BRK[x.kind].t + ' ' + clock(x.at) + ' – ' + clock(x.end) + ' · ' + mins(Date.parse(x.end) - Date.parse(x.at)) + '</span>';
            }).join('') + '</div>' : '')
          + (onB
            ? '<button class="ck-btn brk" id="ca-go" onclick="bpCrewBreak(\'end\')"><span class="ms">play_arrow</span><span>End ' + B.t.toLowerCase() + '</span></button>'
              + '<button type="button" class="ck-link" onclick="bpCrewClockGo(\'out\')">Clock out for the day instead</button>'
            : '<div class="ck-brks"><button type="button" class="ck-sbtn" onclick="bpCrewBreak(\'start\',\'lunch\')"><span class="ms">restaurant</span><span><b>Start lunch</b><small>Unpaid</small></span></button>'
              + '<button type="button" class="ck-sbtn" onclick="bpCrewBreak(\'start\',\'break\')"><span class="ms">coffee</span><span><b>Take a break</b><small>Paid · 10 min</small></span></button></div>'
              + geo + '<button class="ck-btn out" id="ca-go" onclick="bpCrewClockGo(\'out\')"><span class="ms">logout</span><span>Clock out</span></button>');
      }
      area().innerHTML = '<div class="ca-wrap ck">'
        + '<div class="ck-hero"><div><div class="ck-hello">' + hello() + ', ' + esc((me.employee.name || '').split(' ')[0]) + '</div>'
          + '<div class="ck-time" id="ck-time">' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</div>'
          + '<div class="ck-date">' + new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }) + '</div></div></div>'
        + '<div class="ck-grid"><div class="ck-col"><div class="bpx-panel ck-main">' + body
          + '<div class="ca-msg" id="ca-msg" role="status"></div>'
          + '<div class="ck-sync"><span class="ms">cloud_done</span>Punches go straight to your timesheet' + (me.business && me.business.name ? ' at ' + esc(me.business.name) : '') + '.</div></div>'
          + leadHtml() + '</div>'
        + '<div class="ck-side">' + sumHtml()
          + '<div class="bpx-panel"><div class="bpx-ptitle">Recent shifts</div><div id="ca-log" class="bpx-mut">Loading…</div></div></div></div></div>';
      history(); AV.fill(area());
      C.tick = setInterval(function () {
        var t = $('ck-time'); if (!t) return stopTick();
        var n = new Date();
        t.textContent = n.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        var r = $('ck-run'); if (r && C.me.open) r.textContent = hms(state() === 'on' ? workedMs() : brkMs());
        if (n.getSeconds() === 0 && C.log) paintTotals();
      }, 1000);
    }).catch(fail);
  };
  var crewReload = function () {
    var v = window._bpCurView || '';
    C.ck = {};
    if (/^crew/.test(v) && document.getElementById('bpxViewArea')) { C.me = null; try { bpNav(v); } catch (e) {} }
  };
  window.addEventListener('bp-offline-synced', crewReload);
  /* live updates (portal/live.js): the owner changed a job, a crewmate clocked in... */
  window.bpCrewLiveReload = crewReload;
  window.bpCrewGeo = function (on) { LS.set('caGeo', on ? '1' : '0'); };
  window.bpCrewBreak = function (action, kind) {
    var btns = document.querySelectorAll('#bpxViewArea .ck-sbtn, #ca-go'); Array.prototype.forEach.call(btns, function (b) { b.disabled = true; });
    var was = C.brk && C.brk.open;
    Promise.resolve(BP_SB.rpc('crew_break', { p_action: action, p_kind: kind || 'break' })).then(function (r) {
      if (r && r.error) throw r.error;
      var d = (r && r.data) || {};
      bpCrewClock();
      setTimeout(function () {
        var m = $('ca-msg'); if (!m) return;
        if (!d.ok) { m.className = 'ca-msg bad'; m.textContent = d.error === 'not clocked in' ? 'You’re not clocked in.' : d.error === 'already on a break' ? 'You’re already on a break.' : d.error === 'not on a break' ? 'You’re not on a break.' : 'That didn’t go through.'; return; }
        m.className = 'ca-msg ok';
        m.textContent = action === 'start'
          ? (kind === 'lunch' ? 'Lunch started. Enjoy it. This time isn’t paid.' : 'Break started. Breaks are paid.')
          : (was ? BRK[was.kind].t + ' over, ' + mins(Date.now() - Date.parse(was.at)) + '. You’re back on the clock.' : 'You’re back on the clock.');
      }, 400);
    }).catch(function () {
      Array.prototype.forEach.call(btns, function (b) { b.disabled = false; });
      var m = $('ca-msg'); if (m) { m.className = 'ca-msg bad'; m.textContent = 'Couldn’t reach the server. Try again.'; }
    });
  };
  function paintTotals() {
    var t = totals(C.log || []);
    var s = function (id, v) { var e = $(id); if (e) e.textContent = v; };
    s('ck-day', hm(t.day)); s('ck-week', hm(t.week)); s('ck-n', String(t.n));
  }
  function history() {
    loadLog().then(function () {
      var el = $('ca-log'); if (!el) return;
      paintTotals();
      if (!C.log.length) { el.textContent = 'No shifts yet. Your punches show up here.'; return; }
      el.className = '';
      el.innerHTML = '<div class="ck-log">' + C.log.slice(0, 10).map(function (s) {
        var d = iso(new Date(s.inAt));
        return '<div class="' + (s.outAt ? '' : 'live') + '"><div class="ck-ld"><b>' + new Date(s.inAt).getDate() + '</b><small>' + new Date(s.inAt).toLocaleDateString([], { weekday: 'short' }) + '</small></div>'
          + '<div class="ck-lt"><b>' + clock(s.inAt) + ' – ' + (s.outAt ? clock(s.outAt) : 'now') + '</b><span>' + (d === iso(new Date()) ? 'Today' : new Date(s.inAt).toLocaleDateString([], { month: 'short', day: 'numeric' })) + (s.job ? ' · ' + esc(s.job) : '') + '</span></div>'
          + '<div class="ck-lh"><b>' + (s.outAt && s.hours != null ? (+s.hours).toFixed(2) + ' h' : hm(workedMs())) + '</b>'
            + (s.onSite === true ? '<em class="ok">on site</em>' : s.onSite === false ? '<em class="warn">off site</em>' : '') + '</div>'
          + (s.by && s.by.length ? '<div class="ck-lby">' + s.by.map(function (b) {
              return '<span><span class="ms">supervisor_account</span>' + (b.kind === 'in' ? 'In' : 'Out') + ' by ' + esc(first(b.name)) + '</span>'
                + (b.disp ? '<em class="ck-rep">Reported</em>' : '<button type="button" class="ck-repbtn" onclick="bpCrewDispute(\'' + esc(b.id) + '\',\'' + b.kind + '\')">Not me? Report</button>');
            }).join('') + '</div>' : '') + '</div>';
      }).join('') + '</div>';
    }).catch(function () { var el = $('ca-log'); if (el) el.textContent = 'Couldn’t load your shifts.'; });
  }
  function metres(a, b) { var R = 6371000, t = Math.PI / 180, dl = (b.lat - a.lat) * t, dn = (b.lng - a.lng) * t, x = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dn / 2) * Math.sin(dn / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
  function where() {
    return new Promise(function (res) {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(function (p) { res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); },
        function () { res(null); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
  }
  /* one tap from Home: with a single job today, the big button clocks in on it
     straight away and shows the time clock with the result */
  window.bpCrewQuickIn = function (id) {
    bpNav('crewclock');
    var tries = 0;
    (function go() {
      var r = document.querySelector('input[name="ca-job"][value="' + id + '"]');
      if (r && $('ca-go')) { r.checked = true; bpCrewClockGo('in'); }
      else if (++tries < 40) setTimeout(go, 150);
    })();
  };
  window.bpCrewClockGo = function (kind) {
    var btn = $('ca-go'), msg = $('ca-msg');
    if (btn && kind === 'out' && !/'out'/.test(btn.getAttribute('onclick') || '')) btn = null;   /* on a break, ca-go is "End lunch" */
    /* clocking out ends the day and can't be undone here: ask for a second tap */
    if (kind === 'out' && !(Date.now() - (C.outAsk || 0) < 5000)) {
      C.outAsk = Date.now();
      if (btn) btn.innerHTML = '<span class="ms">logout</span><span>Tap again to clock out</span>';
      if (msg) { msg.className = 'ca-msg warn'; msg.textContent = 'Done for the day? Tap Clock out again to finish.'; }
      setTimeout(function () { if (Date.now() - C.outAsk >= 5000 && btn && !btn.disabled && btn.isConnected) { btn.innerHTML = '<span class="ms">logout</span><span>Clock out</span>'; if (msg) { msg.className = 'ca-msg'; msg.textContent = ''; } } }, 5100);
      return;
    }
    C.outAsk = 0;
    var jobId = kind === 'in' ? ((document.querySelector('input[name="ca-job"]:checked') || {}).value || '') : ((C.me.open || {}).job_id || '');
    var job = (C.me.projects || []).filter(function (j) { return j.id === jobId; })[0];
    var geo = $('ck-geo') ? $('ck-geo').checked : LS.get('caGeo') !== '0';
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="ms">' + (geo ? 'my_location' : 'hourglass_top') + '</span><span>' + (geo ? 'Checking your location…' : 'Saving…') + '</span>'; }
    (geo ? where() : Promise.resolve(null)).then(function (pos) {
      var dist = null, onSite = null;
      /* a point found for an older address is not this job's spot: no on-site check rather than a wrong one */
      var gOk = job && job.geo && isFinite(job.geo.lat) && (!job.geo.addr || !job.addr || job.geo.addr === job.addr);
      if (pos && gOk) { dist = Math.round(metres(pos, job.geo)); onSite = dist <= Math.max(ONSITE_M, pos.acc || 0); }
      return Promise.resolve(BP_SB.rpc('crew_clock', {
        p_kind: kind, p_job: jobId, p_job_name: job ? jobLabel(job) : '',
        p_lat: pos ? pos.lat : null, p_lng: pos ? pos.lng : null, p_acc: pos ? pos.acc : null, p_dist: dist, p_on_site: onSite
      })).then(function (r) {
        if (r && r.error) throw r.error;
        var d = r.data || {};
        if (!d.ok) { bpCrewClock(); setTimeout(function () { var m = $('ca-msg'); if (m) { m.className = 'ca-msg bad'; m.textContent = d.error === 'already clocked in' ? 'You’re already clocked in.' : d.error === 'not clocked in' ? 'You’re not clocked in.' : 'That didn’t go through.'; } }, 400); return; }
        bpCrewClock(); if (window.bpHaptic) bpHaptic(onSite === false ? 'warning' : 'success');
        setTimeout(function () {
          var m = $('ca-msg'); if (!m) return;
          if (d.queued) { m.className = 'ca-msg ok'; m.textContent = (kind === 'in' ? 'Clocked in at ' : 'Clocked out at ') + clock(d.at) + '. No signal, so it’s saved on this phone and syncs with that time when you’re back online.'; return; }
          m.className = 'ca-msg ' + (onSite === false ? 'warn' : 'ok');
          m.textContent = kind === 'in'
            ? (onSite === true ? 'Clocked in on site.' : onSite === false ? 'Clocked in, ' + (dist > 1609 ? (dist / 1609).toFixed(1) + ' mi' : dist + ' m') + ' from the job. Your boss will see that.' : !geo ? 'Clocked in.' : pos ? 'Clocked in. This job has no map location, so your spot was saved without a check.' : 'Clocked in without your location (it was blocked or unavailable).')
            : 'Clocked out. ' + (+d.hours || 0).toFixed(2) + ' hours added to your timesheet' + (+d.lunch_min ? ' (' + d.lunch_min + ' min lunch not counted).' : '.');
        }, 400);
      });
    }).catch(function () { if (msg) { msg.className = 'ca-msg bad'; msg.textContent = 'Couldn’t reach the server. Try again.'; } if (btn) { btn.disabled = false; btn.innerHTML = '<span class="ms">' + (kind === 'in' ? 'login' : 'logout') + '</span><span>' + (kind === 'in' ? 'Clock in' : 'Clock out') + '</span>'; } });
  };

  /* ----------------------------------------------- clocked by someone else --- */
  function othersPunch(x) { var me = (C.me && C.me.employee) || {}; var uid = (window.BP_TEAM && BP_TEAM.uid) || ''; return x.clocked_by ? (!uid || x.clocked_by !== uid) : (x.clocked_by_name && x.clocked_by_name !== me.name); }
  function byLead(id, kind, name, at, disputed) {
    return '<div class="ck-by' + (disputed ? ' rep' : '') + '"><span class="ms">' + (disputed ? 'flag' : 'supervisor_account') + '</span><div><b>Clocked ' + kind + ' by ' + esc(first(name) || 'your crew lead') + ' at ' + clock(at) + '</b>'
      + '<span>' + (disputed ? 'You reported this punch. The office will check it before paying.' : 'Your crew lead did this from their phone. If you weren’t here, tell the office.') + '</span></div>'
      + (disputed ? '' : '<button type="button" class="ck-repbtn" onclick="bpCrewDispute(\'' + esc(id) + '\',\'' + kind + '\')">Not me? Report</button>') + '</div>';
  }
  window.bpCrewDispute = function (id, kind) {
    bpModal('<h3>Report this punch</h3><div class="bpx-sub">The office gets a high-priority alert and the hours are flagged before payday.</div>'
      + '<label>What happened? <span class="bpx-mut" style="font-weight:400">(optional)</span></label><textarea id="ck-dnote" rows="3" maxlength="500" placeholder="e.g. I didn’t get there until 10."></textarea>'
      + '<div class="ca-msg" id="ck-dmsg"></div>'
      + '<div class="row"><button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button class="bpx-btn" id="ck-dgo" onclick="bpCrewDisputeGo(\'' + esc(id) + '\')">Report it</button></div>');
  };
  window.bpCrewDisputeGo = function (id) {
    var go = $('ck-dgo'), note = String(($('ck-dnote') || {}).value || '').trim();
    if (go) { go.disabled = true; go.textContent = 'Sending…'; }
    Promise.resolve(BP_SB.rpc('crew_clock_dispute', { p_clock_id: id, p_note: note })).then(function (r) {
      if (r && r.error) throw r.error; var d = (r && r.data) || {};
      if (!d.ok) throw new Error(d.error || 'no');
      bpCloseModal(); bpCrewClock();
      if (window.bpToast) bpToast('Reported. The office will check it.', 'success');
    }).catch(function () { if (go) { go.disabled = false; go.textContent = 'Report it'; } var m = $('ck-dmsg'); if (m) { m.className = 'ca-msg bad'; m.textContent = 'Couldn’t send that. Try again.'; } });
  };

  /* ----------------------------------------------------- crew lead clock --- */
  /* The lead ticks who is actually here: nothing starts ticked, people
     already on the clock can't be ticked, and nothing is sent until the
     lead confirms the names. */
  C.lc = {};
  function lcState(cid) { return C.lc[cid] = C.lc[cid] || { mode: 'in', sel: {} }; }
  function leadHtml() {
    var L = C.lead; if (!L || !L.crews) return '';
    return L.crews.map(function (cr, ci) {
      var st = lcState(cr.id), mem = cr.members || [], onNow = mem.filter(function (m) { return m.open; });
      var tabs = '<div class="ckl-tabs" role="tablist"><button type="button" role="tab" aria-selected="' + (st.mode === 'in') + '" class="' + (st.mode === 'in' ? 'on' : '') + '" onclick="bpCrewLeadMode(' + ci + ',\'in\')"><span class="ms">login</span>Clock in crew</button>'
        + '<button type="button" role="tab" aria-selected="' + (st.mode === 'out') + '" class="' + (st.mode === 'out' ? 'on' : '') + '" onclick="bpCrewLeadMode(' + ci + ',\'out\')"><span class="ms">logout</span>Clock out crew' + (onNow.length ? ' <i>' + onNow.length + '</i>' : '') + '</button></div>';
      var body;
      if (st.mode === 'in') {
        var jobs = (C.me && C.me.projects) || [], day = iso(new Date());
        var today = jobs.filter(onToday), rest = jobs.filter(function (j) { return !onToday(j); });
        var cur = st.job != null ? st.job : ((today[0] || rest[0] || {}).id || '');
        var opt = function (j) {
          return '<label class="ck-job"><input type="radio" name="ckl-job-' + ci + '" value="' + esc(j.id) + '"' + (cur === j.id ? ' checked' : '') + ' onchange="bpCrewLeadJob(' + ci + ',this.value)">'
            + '<span class="ck-jr"></span><div><b>' + esc(j.name || 'Project') + '</b><span>' + esc(j.title || '') + (j.addr ? ' · ' + esc(j.addr) : '') + '</span>'
            + (onToday(j) ? '<small>Booked today' + (slotLbl(j, day) ? ' · ' + slotLbl(j, day) : '') + '</small>' : '') + '</div></label>';
        };
        var avail = mem.filter(function (m) { return !m.open; });
        var n = avail.filter(function (m) { return st.sel[m.id]; }).length;
        body = '<div class="ck-h">Which job?</div>' + today.concat(rest).map(opt).join('')
          + '<label class="ck-job"><input type="radio" name="ckl-job-' + ci + '" value=""' + (cur === '' ? ' checked' : '') + ' onchange="bpCrewLeadJob(' + ci + ',this.value)"><span class="ck-jr"></span><div><b>No specific job</b><span>Shop time, pickup, travel</span></div></label>'
          + '<div class="ck-h ckl-who">Who’s here? <span>Tick each person you can see on site.</span></div>'
          + '<div class="ckl-list">' + mem.map(function (m) {
              var dis = !!m.open;
              return '<label class="ckl-p' + (dis ? ' dis' : '') + '"><input type="checkbox" data-ckl="' + esc(m.id) + '"' + (dis ? ' disabled' : '') + (!dis && st.sel[m.id] ? ' checked' : '') + ' onchange="bpCrewLeadTick(' + ci + ',\'' + esc(m.id) + '\',this.checked)">'
                + '<span class="ckl-box"><span class="ms">check</span></span>' + AV.html(m.photo, m.name, 'ckl-av', 'background:' + esc(cr.color || '#475467'))
                + '<div><b>' + esc(m.name) + (m.me ? ' <small>(you)</small>' : '') + '</b><span>' + (dis ? '<em class="ckl-in">Already clocked in · since ' + clock(m.open.at) + (m.open.by ? ' by ' + esc(first(m.open.by)) : '') + '</em>' : esc(m.trade || '')) + '</span></div></label>';
            }).join('') + '</div>'
          + '<button type="button" class="ck-btn ckl-go" id="ckl-go-' + ci + '"' + (n ? '' : ' disabled') + ' onclick="bpCrewLeadAsk(' + ci + ')"><span class="ms">group_add</span><span>' + (n ? 'Clock in ' + n + (n === 1 ? ' person' : ' people') : 'Tick who’s here') + '</span></button>';
      } else {
        var n2 = onNow.filter(function (m) { return st.sel[m.id]; }).length;
        body = onNow.length ? '<div class="ck-h ckl-who">On the clock now <span>Tick who’s leaving, or clock one person out.</span></div><div class="ckl-list">' + onNow.map(function (m) {
              return '<div class="ckl-p ckl-out"><label><input type="checkbox" data-ckl="' + esc(m.id) + '"' + (st.sel[m.id] ? ' checked' : '') + ' onchange="bpCrewLeadTick(' + ci + ',\'' + esc(m.id) + '\',this.checked)">'
                + '<span class="ckl-box"><span class="ms">check</span></span>' + AV.html(m.photo, m.name, 'ckl-av', 'background:' + esc(cr.color || '#475467'))
                + '<div><b>' + esc(m.name) + (m.me ? ' <small>(you)</small>' : '') + '</b><span>Since ' + clock(m.open.at) + ' · ' + hm(Date.now() - Date.parse(m.open.at)) + (m.open.job_name ? ' · ' + esc(m.open.job_name) : '') + '</span></div></label>'
                + '<button type="button" class="ckl-one" onclick="bpCrewLeadOne(' + ci + ',\'' + esc(m.id) + '\')" aria-label="Clock out ' + esc(m.name) + '">Clock out</button></div>';
            }).join('') + '</div>'
            + '<button type="button" class="ck-btn out ckl-go" id="ckl-go-' + ci + '"' + (n2 ? '' : ' disabled') + ' onclick="bpCrewLeadAsk(' + ci + ')"><span class="ms">group_remove</span><span>' + (n2 ? 'Clock out ' + n2 + (n2 === 1 ? ' person' : ' people') : 'Tick who’s leaving') + '</span></button>'
          : '<div class="ckl-none"><span class="ms">bedtime</span>Nobody in ' + esc(cr.name || 'your crew') + ' is on the clock.</div>';
      }
      return '<div class="bpx-panel ck-lead" id="ckl-' + ci + '" style="--cc:' + esc(cr.color || '#475467') + '">'
        + '<div class="ckl-head"><i></i><div><small>Crew lead</small><b>' + esc(cr.name || 'Your crew') + '</b><span>' + mem.length + (mem.length === 1 ? ' person' : ' people') + ' · ' + onNow.length + ' on the clock</span></div></div>'
        + tabs + body + '<div class="ca-msg' + (st.msg ? ' ' + st.msg[1] : '') + '" id="ckl-msg-' + ci + '" role="status">' + (st.msg ? esc(st.msg[0]) : '') + '</div>'
        + '<div class="ckl-note"><span class="ms">' + (LS.get('caGeo') !== '0' ? 'my_location' : 'location_off') + '</span>' + (LS.get('caGeo') !== '0' ? 'Your phone’s location is saved with each punch.' : 'Location sharing is off, so no location is saved.') + ' Everyone you clock gets a notice and can report a mistake.</div></div>';
    }).join('');
  }
  function leadPaint(ci) {
    var cr = C.lead && C.lead.crews[ci], el = $('ckl-' + ci); if (!cr || !el) return;
    var tmp = document.createElement('div'); tmp.innerHTML = leadHtml(); var nu = tmp.querySelector('#ckl-' + ci);
    if (nu) { el.replaceWith(nu); AV.fill(nu); }
  }
  window.bpCrewLeadMode = function (ci, mode) { var cr = C.lead.crews[ci], st = lcState(cr.id); st.mode = mode; st.sel = {}; st.msg = null; leadPaint(ci); };
  window.bpCrewLeadJob = function (ci, v) { lcState(C.lead.crews[ci].id).job = v; };
  window.bpCrewLeadTick = function (ci, id, on) {
    var st = lcState(C.lead.crews[ci].id); if (on) st.sel[id] = 1; else delete st.sel[id]; st.msg = null;
    var y = window.scrollY; leadPaint(ci); window.scrollTo(0, y);
  };
  function picked(ci) {
    var cr = C.lead.crews[ci], st = lcState(cr.id);
    return (cr.members || []).filter(function (m) { return st.sel[m.id] && (st.mode === 'in' ? !m.open : !!m.open); });
  }
  function jobOf(id) { return ((C.me && C.me.projects) || []).filter(function (j) { return j.id === id; })[0]; }
  function jobWords(j) { return j ? esc(j.name || 'Project') + (j.title ? ' ' + esc(String(j.title).toLowerCase()) : '') : ''; }
  window.bpCrewLeadOne = function (ci, id) { var st = lcState(C.lead.crews[ci].id); st.sel = {}; st.sel[id] = 1; bpCrewLeadAsk(ci); };
  window.bpCrewLeadAsk = function (ci) {
    var cr = C.lead.crews[ci], st = lcState(cr.id), ppl = picked(ci); if (!ppl.length) return;
    var jobId = st.mode === 'in' ? (function () { var r = document.querySelector('input[name="ckl-job-' + ci + '"]:checked'); return r ? r.value : ''; })() : '';
    var j = jobOf(jobId), n = ppl.length, who = n + (n === 1 ? ' person' : ' people');
    var q = st.mode === 'in' ? 'Clock in ' + who + (j ? ' on ' + jobWords(j) : '') + '?' : 'Clock out ' + (n === 1 ? esc(ppl[0].name) : who) + '?';
    bpModal('<h3 class="ckl-q">' + q + '</h3><div class="bpx-sub">' + (st.mode === 'in' ? 'Only clock in people you can see here. ' : '') + 'Each of them gets a notice and can report it if it’s wrong.</div>'
      + '<div class="ckl-conf">' + ppl.map(function (m) { return '<div>' + AV.html(m.photo, m.name, 'ckl-av', 'background:' + esc(cr.color || '#475467')) + '<b>' + esc(m.name) + (m.me ? ' <small>(you)</small>' : '') + '</b>'
        + (st.mode === 'out' && m.open ? '<span>' + hm(Date.now() - Date.parse(m.open.at)) + '</span>' : '') + '</div>'; }).join('') + '</div>'
      + '<div class="ca-msg" id="ckl-cmsg"></div>'
      + '<div class="row"><button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button class="bpx-btn" id="ckl-yes" onclick="bpCrewLeadGo(' + ci + ',\'' + esc(jobId) + '\')">' + (st.mode === 'in' ? 'Yes, clock them in' : 'Yes, clock them out') + '</button></div>');
    var md = $('bpx-modal'); if (md) AV.fill(md);
  };
  var LEAD_ERR = { 'already clocked in': 'was already clocked in', 'not clocked in': 'wasn’t clocked in', inactive: 'is no longer active', 'not found': 'isn’t on the books' };
  window.bpCrewLeadGo = function (ci, jobId) {
    var cr = C.lead.crews[ci], st = lcState(cr.id), ppl = picked(ci), kind = st.mode;
    var yes = $('ckl-yes'), geo = LS.get('caGeo') !== '0';
    if (yes) { yes.disabled = true; yes.textContent = geo ? 'Checking your location…' : 'Saving…'; }
    (geo ? where() : Promise.resolve(null)).then(function (pos) {
      return Promise.resolve(BP_SB.rpc('crew_clock_for', { p_kind: kind, p_job: jobId || '', p_employees: ppl.map(function (m) { return m.id; }),
        p_lat: pos ? pos.lat : null, p_lng: pos ? pos.lng : null, p_acc: pos ? pos.acc : null, p_share: !!(geo && pos) }));
    }).then(function (r) {
      if (r && r.error) throw r.error;
      var d = (r && r.data) || {};
      if (!d.ok) {
        var m = $('ckl-cmsg'); if (m) { m.className = 'ca-msg bad'; m.textContent = d.error === 'not in your crew' ? 'Someone on the list isn’t in your crew any more. Reload and try again.' : d.error === 'not your job' ? 'That job isn’t yours any more.' : d.error === 'not a lead' ? 'You’re no longer the crew lead.' : 'That didn’t go through.'; }
        if (yes) { yes.disabled = false; yes.textContent = 'Try again'; } return;
      }
      var ok = (d.results || []).filter(function (x) { return x.ok; }), bad = (d.results || []).filter(function (x) { return !x.ok; });
      st.sel = {};
      st.msg = [(ok.length ? (kind === 'in' ? 'Clocked in ' : 'Clocked out ') + ok.map(function (x) { return first(x.name); }).join(', ') + '.' : 'Nobody was clocked ' + kind + '.')
        + (bad.length ? ' ' + bad.map(function (x) { return (x.name || 'Someone') + ' ' + (LEAD_ERR[x.error] || 'couldn’t be clocked ' + kind); }).join('; ') + '.' : ''), bad.length ? 'warn' : 'ok'];
      bpCloseModal(); bpCrewClock();
    }).catch(function () {
      var m = $('ckl-cmsg'); if (m) { m.className = 'ca-msg bad'; m.textContent = 'Couldn’t reach the server. Try again.'; }
      if (yes) { yes.disabled = false; yes.textContent = 'Try again'; }
    });
  };

  /* ------------------------------------------------------------ crew --- */
  function personRow(m, color, me) {
    return '<div class="ca-mate">' + AV.html(m.photo, m.name, 'ca-av', 'background:' + esc(color || '#475467')) + '<div><b>' + esc(m.name) + (me ? ' <small>(you)</small>' : '') + '</b><span>' + esc(m.trade || '') + '</span></div>'
      + (m.phone && !me ? '<a class="ca-call" href="tel:' + esc(telOf(m.phone)) + '" aria-label="Call ' + esc(m.name) + '"><span class="ms">call</span></a>' : '') + '</div>';
  }
  window.bpCrewHome = function () {
    stopTick(); wait();
    load(true).then(function () {
      if (unlinked()) return;
      var c = C.me.crew, b = C.me.business || {};
      area().innerHTML = '<div class="ca-wrap">'
        + (c ? '<div class="bpx-panel"><div class="ca-crewh"><i style="background:' + esc(c.color) + '"></i><div><b>' + esc(c.name) + '</b><span>' + (c.members || []).length + ' in this crew</span></div></div>'
            + '<div class="ca-mates">' + (c.members || []).map(function (m) { return personRow(m, c.color, m.name === C.me.employee.name); }).join('') + '</div></div>'
          : '<div class="bpx-panel ca-empty"><span class="ms">groups</span><b>You’re not in a crew yet</b><p>Your boss puts you in one under Employees → Crews.</p></div>')
        + '<div class="bpx-panel"><div class="bpx-ptitle">The office</div><div class="ca-mate"><div class="ca-av" style="background:#17191c"><span class="ms" style="font-size:18px">storefront</span></div><div><b>' + esc(b.name || 'Your company') + '</b><span>' + esc(b.phone || '') + '</span></div>'
          + (b.phone ? '<a class="ca-call" href="tel:' + esc(telOf(b.phone)) + '"><span class="ms">call</span></a>' : '') + '</div></div></div>';
      AV.fill(area());
    }).catch(fail);
  };

  /* -------------------------------------------------------- projects --- */
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  window.bpCrewProjects = function () {
    stopTick(); wait();
    load(true).then(function () {
      if (unlinked()) return;
      var jobs = C.me.projects || [];
      area().innerHTML = '<div class="ca-wrap">' + (jobs.length ? jobs.map(function (j) {
          var next = ((j.sched && j.sched.dates) || []).filter(function (d) { return d >= iso(new Date()); })[0];
          var files = [[(j.photos || []).length, 'photo', 'photos'], [(j.docs || []).length, 'doc', 'docs'], [(j.blueprints || []).length, 'blueprint', 'blueprints']]
            .filter(function (x) { return x[0]; }).map(function (x) { return plural(x[0], x[1], x[2]); }).join(' · ');
          return '<button class="bpx-panel ca-proj" onclick="bpCrewJob(\'' + esc(j.id) + '\')"><div><b>' + esc(j.name || 'Project') + '</b><span>' + esc(j.title || '') + '</span>'
            + (j.addr ? '<small><span class="ms">location_on</span>' + esc(j.addr) + '</small>' : '')
            + (next ? '<small><span class="ms">event</span>' + dayLbl(next) + (slotLbl(j, next) ? ' · ' + slotLbl(j, next) : '') + '</small>' : '')
            + (files ? '<small class="ca-files-line">' + files + '</small>' : '') + '</div>'
            + '<span class="ms ca-chev" aria-hidden="true">chevron_right</span></button>';
        }).join('') : '<div class="bpx-panel ca-empty"><span class="ms">construction</span><b>No projects for you yet</b><p>When your boss puts you (or your crew) on a job, it shows up here.</p></div>') + '</div>';
      if (C.job && jobs.some(function (j) { return j.id === C.job; }) && !$('bpx-modal')) sheet();
    }).catch(fail);
  };
  /* portal/assets.js asks for the crew's jobs and name (equipment records) */
  window.bpCrewProjectsList = function () { return (C.me && C.me.projects) || []; };
  window.bpCrewMe = function () { return C.me || {}; };
  window.bpCrewJob = function (id) { C.job = id; C.tab = 'details'; C.matForm = false; C.rcForm = false; C.rcFile = null; sheet(); };

  /* ---------------------------------------------- read-only project sheet --- */
  /* four tabs a crew member uses every day; the rest sit under More */
  var TABS = [['details', 'Job', 'assignment_ind'], ['photos', 'Photos', 'photo_library'], ['materials', 'Materials', 'inventory_2'], ['docs', 'Files', 'folder'], ['more', 'More', 'more_horiz']];
  var MORE = [['schedule', 'Schedule', 'calendar_month', 'Work days and phases'], ['crew', 'Crew', 'groups', 'Who’s on this job'], ['blueprints', 'Blueprints', 'architecture', 'Plans and drawings'],
    ['permits', 'Permits', 'assignment', 'Permit numbers and status'], ['inspect', 'Inspections', 'fact_check', 'Inspection dates and results'], ['equip', 'Equipment', 'build', 'Equipment at this site']];
  function inMore(t) { return MORE.some(function (m) { return m[0] === t; }); }
  function curJob() { return (C.me && C.me.projects || []).filter(function (x) { return x.id === C.job; })[0]; }
  function phasesOf(j) {
    if (j.plan && Array.isArray(j.plan.phases) && j.plan.phases.length) return j.plan.phases.map(function (p) { return { name: p.name, due: p.due, done: !!p.doneAt, days: +p.days || 1 }; });
    if (Array.isArray(j.phases)) return j.phases.map(function (p) { return { name: p.name || p.label, due: p.due, done: !!(p.done || p.doneAt), days: +p.days || 1 }; });
    return [];
  }
  function progress(j) {
    var ph = phasesOf(j); if (!ph.length) return null;
    var tot = 0, dn = 0, next = null;
    ph.forEach(function (p) { tot += p.days; if (p.done) dn += p.days; else if (!next) next = p; });
    return { pct: tot ? Math.round(dn / tot * 100) : 0, next: next, finish: ph[ph.length - 1].due };
  }
  function ring(pct) {
    var r = 26, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
    return '<div class="pjs-ring" role="img" aria-label="' + pct + '% built"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="' + r + '" class="tr"/>'
      + '<circle cx="32" cy="32" r="' + r + '" class="fg" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg><span><b>' + pct + '%</b><small>built</small></span></div>';
  }
  function hero(j) {
    var addr = (j.addr || '').trim(), ph = telOf(j.phone), pr = progress(j);
    var upcoming = ((j.sched && j.sched.dates) || []).filter(function (d) { return d >= iso(new Date()); })[0];
    var act = function (href, ico, t, dis, ext) { return dis ? '<span class="pjs-act dis" aria-disabled="true"><span class="ms">' + ico + '</span>' + t + '</span>' : '<a class="pjs-act" href="' + href + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '><span class="ms">' + ico + '</span>' + t + '</a>'; };
    return '<header class="pjs-hero"><div class="pjs-hero-top"><div class="pjs-av" aria-hidden="true">' + esc(initials(j.name)) + '</div><div class="pjs-hero-t">'
      + '<div class="pjs-tags"><span class="pjs-pill live"><i></i>In progress</span>' + (onToday(j) ? '<span class="pjs-pill today"><span class="ms">engineering</span>On site today</span>' : '')
        + '<span class="pjs-pill ro"><span class="ms">visibility</span>View only</span></div>'
      + '<h2 id="pjs-title">' + esc(j.name || 'Project') + '</h2><div class="pjs-job">' + esc(j.title || 'Project') + '</div>'
      + (addr ? '<a class="pjs-addr" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr) + '"><span class="ms">location_on</span><span>' + esc(addr) + '</span><span class="ms ext">open_in_new</span></a>'
        : '<span class="pjs-addr none"><span class="ms">location_off</span>No address yet</span>')
      + '</div><button class="pjs-x" type="button" aria-label="Close project" onclick="bpCloseModal()"><span class="ms">close</span></button></div>'
      + '<div class="pjs-hero-row">' + (pr ? ring(pr.pct) : '')
      + '<div class="pjs-stats">'
        + (pr && pr.next ? '<div class="pjs-stat wide"><small>Next phase</small><b>' + esc(pr.next.name || '') + (pr.next.due ? ' · ' + pretty(pr.next.due) : '') + '</b></div>' : '')
        + (upcoming ? '<div class="pjs-stat wide"><small>Next work day</small><b>' + dayLbl(upcoming) + (slotLbl(j, upcoming) ? ' · ' + slotLbl(j, upcoming) : '') + '</b></div>' : '')
        + (pr && pr.finish ? '<div class="pjs-stat wide"><small>Finish</small><b>' + pretty(pr.finish) + '</b></div>' : '') + '</div>'
      + '<div class="pjs-acts">' + act('tel:' + ph, 'call', 'Call', !ph) + act('sms:' + ph, 'sms', 'Text', !ph)
        + act('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(addr), 'directions', 'Directions', !addr, true)
        + '<button type="button" class="pjs-act" onclick="bpTakePay({job:\'' + esc(j.id) + '\'})"><span class="ms">qr_code_2</span>Get paid</button></div></div></header>';
  }
  function sec(title, body) { return '<section class="pjs-sec">' + (title ? '<div class="pjs-h">' + title + '</div>' : '') + body + '</section>'; }
  function kv(rows) { rows = rows.filter(function (r) { return r[1]; }); return rows.length ? '<dl class="cs-kv">' + rows.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('') + '</dl>' : ''; }
  function none(ico, t, p) { return '<div class="pjs-empty sm"><span class="ms">' + ico + '</span><b>' + t + '</b>' + (p ? '<p>' + p + '</p>' : '') + '</div>'; }
  function pane(j, t) {
    var s = j.sched || {};
    if (t === 'inspect') return '<section class="pjs-sec" id="cs-insp"></section>';
    if (t === 'equip') return '<section class="pjs-sec" id="cs-equip"></section>';
    if (t === 'details') {
      var ph = telOf(j.phone);
      return '<section class="pjs-sec ck" id="cs-ck" aria-live="polite"></section>' + sec('Customer & site', kv([
          ['Customer', esc(j.name || '')],
          ['Phone', j.phone ? '<a href="tel:' + esc(ph) + '">' + esc(j.phone) + '</a>' : ''],
          ['Email', j.email ? '<a href="mailto:' + esc(j.email) + '">' + esc(j.email) + '</a>' : ''],
          ['Address', j.addr ? '<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(j.addr) + '">' + esc(j.addr) + '</a>' : ''],
          ['Job', esc(j.title || '')]]) || '<div class="bpx-mut">No customer details on this job.</div>')
        + sec('Notes', (s.notes || j.notes) ? '<p class="cs-notes">' + esc(s.notes || j.notes) + '</p>' : '<div class="bpx-mut">No notes. Gate codes, parking and anything else the office adds shows up here.</div>')
        + (function () {
          var td = iso(new Date()), up = (s.dates || []).filter(function (d) { return d >= td; }).sort().slice(0, 3);
          return up.length ? sec('Coming up', '<div class="cs-days">' + up.map(function (d) { return '<div class="' + (d === td ? 'today' : '') + '"><b>' + dayLbl(d) + '</b><span>' + (slotLbl(j, d) || 'Time not set') + '</span></div>'; }).join('') + '</div>'
            + '<button type="button" class="cs-more-link" onclick="bpCrewJobTab(\'schedule\')">Full schedule<span class="ms">chevron_right</span></button>') : '';
        })();
    }
    if (t === 'more') {
      var n = counts(j);
      return sec('', '<div class="cs-more">' + MORE.map(function (m) {
        return '<button type="button" class="cs-more-row" onclick="bpCrewJobTab(\'' + m[0] + '\')"><span class="cs-more-ic"><span class="ms">' + m[2] + '</span></span><div><b>' + m[1] + '</b><span>' + m[3] + '</span></div>'
          + (n[m[0]] ? '<em>' + n[m[0]] + '</em>' : '') + '<span class="ms cs-chev">chevron_right</span></button>';
      }).join('') + '</div>');
    }
    if (t === 'schedule') {
      var dates = (s.dates || []).slice().sort(), td = iso(new Date());
      var up = dates.filter(function (d) { return d >= td; }), past = dates.filter(function (d) { return d < td; });
      var phs = phasesOf(j);
      return sec('Work days', dates.length ? '<div class="cs-days">' + up.concat(past.slice(-3).reverse()).map(function (d) {
            return '<div class="' + (d < td ? 'past' : d === td ? 'today' : '') + '"><b>' + dayLbl(d) + '</b><span>' + (slotLbl(j, d) || 'Time not set') + '</span>'
              + (s.slots && s.slots[d] && s.slots[d].note ? '<small>' + esc(s.slots[d].note) + '</small>' : '') + '</div>';
          }).join('') + '</div>' : '<div class="bpx-mut">No work days booked yet.</div>')
        + sec('Phases', phs.length ? '<div class="cs-phases">' + phs.map(function (p) {
            var late = !p.done && p.due && p.due < td;
            return '<div class="' + (p.done ? 'done' : late ? 'late' : '') + '"><span class="ms">' + (p.done ? 'check_circle' : 'radio_button_unchecked') + '</span><b>' + esc(p.name || 'Phase') + '</b><span>' + (p.due ? (p.done ? 'Due ' : late ? 'Was due ' : 'Due ') + pretty(p.due) : '') + '</span></div>';
          }).join('') + '</div>' : '<div class="bpx-mut">No phases planned for this job.</div>')
        + (s.notes ? sec('Schedule notes', '<p class="cs-notes">' + esc(s.notes) + '</p>') : '');
    }
    if (t === 'crew') {
      var cr = j.crew && typeof j.crew === 'object' ? j.crew : null, ppl = j.assignees || [], myName = (C.me.employee || {}).name;
      if (!cr && !ppl.length && C.me.crew) cr = null;
      return (cr ? sec('<i class="cs-dot" style="background:' + esc(cr.color || '#0D9169') + '"></i>' + esc(cr.name || 'Crew'), (cr.members || []).length ? (cr.members || []).map(function (m) { return personRow(m, cr.color, m.name === myName); }).join('') : '<div class="bpx-mut">Nobody in this crew yet.</div>') : '')
        + (ppl.length ? sec('Assigned to this job', ppl.map(function (m) { return personRow(m, '#475467', m.name === myName); }).join('')) : '')
        + (!cr && !ppl.length ? none('groups', 'Nobody listed', 'The office hasn’t put a crew or people on this job yet.') : '');
    }
    if (t === 'materials') return matPane(j);
    if (t === 'permits') {
      var pm = j.permits || [];
      return pm.length ? '<div class="pm-list">' + pm.map(function (p) {
          var st = p.status || 'Not applied', cls = /Passed|Closed/.test(st) ? 'ok' : /Failed/.test(st) ? 'bad' : /Approved|scheduled/.test(st) ? 'info' : 'idle';
          var insp = (p.inspections || []).filter(function (x) { return x.date || x.kind; });
          return '<div class="pm-card"><div class="pm-top"><div class="pm-ico"><span class="ms">assignment</span></div><div class="pm-t"><b>' + esc(p.type || 'Permit') + (p.number ? ' <span class="pm-no">#' + esc(p.number) + '</span>' : '') + '</b><small>' + esc(p.office || '') + '</small></div><span class="pm-st ' + cls + '">' + esc(st) + '</span></div>'
            + kv([['Applied', pretty(p.applied)], ['Approved', pretty(p.approved)], ['Expires', pretty(p.expires)]])
            + (insp.length ? '<div class="cs-insp"><div class="pjs-h">Inspections</div>' + insp.map(function (x) { return '<div><span class="ms">event_available</span><b>' + esc(x.kind || 'Inspection') + '</b><span>' + pretty(x.date) + (x.result ? ' · ' + esc(x.result) : '') + '</span></div>'; }).join('') + '</div>' : '')
            + (p.notes ? '<p class="cs-notes">' + esc(p.notes) + '</p>' : '') + '</div>';
        }).join('') + '</div>' : none('assignment', 'No permits on this job', 'Permit numbers and inspection dates show up here once the office adds them.');
    }
    /* photos, docs, blueprints: view, and add (no edits, no deletes) */
    var list = j[t] || [], what = t === 'photos' ? 'photos' : t === 'docs' ? 'documents' : 'blueprints';
    var add = '<label class="ca-add"><span class="ms">' + (t === 'photos' ? 'add_a_photo' : 'upload_file') + '</span>Add ' + what
      + '<input type="file" hidden multiple ' + (t === 'photos' ? 'accept="image/*"' : t === 'blueprints' ? 'accept="image/*,application/pdf"' : '') + ' onchange="bpCrewFileAdd(this)"></label><div class="ca-msg" id="ca-fmsg"></div>';
    return sec('', add + (list.length ? (t === 'photos'
        ? '<div class="ca-grid">' + list.map(function (p, i) { return '<a class="ca-ph" data-ref="' + esc(p) + '" target="_blank" rel="noopener"><img alt="Photo ' + (i + 1) + '"></a>'; }).join('') + '</div>'
        : '<div class="ca-files">' + list.map(function (f) { return '<a class="ca-file" data-ref="' + esc(f.d || '') + '" target="_blank" rel="noopener"><span class="ms">' + (t === 'docs' ? 'description' : 'architecture') + '</span><b>' + esc(f.n || 'File') + '</b>' + (f.t ? '<small>' + pretty(f.t) + (f.by ? ' · ' + esc(f.by) : '') + '</small>' : '') + '</a>'; }).join('') + '</div>')
      : '<div class="bpx-mut" style="margin-top:12px">No ' + what + ' yet.</div>'));
  }
  /* ------------------------------------------- materials + receipts ---
     The crew can ask for materials (crew_material_add) and take back what
     they asked for while the office hasn't acted (crew_material_remove).
     Receipts they paid go up with a photo (crew_receipt_add) and count as a
     job expense right away; they can delete their own for 24 hours. Prices of the office's items never reach
     this page; amounts show only on the crew member's own receipts. */
  var MAT_ERR = { locked: 'The office locked this list. Call them if you need something.', name: 'Give the item a name (up to 120 characters).',
    qty: 'Quantity has to be a number, like 6 or 2.5.', unit: 'Keep the unit short, like bdl, box or roll.', note: 'Keep the note under 300 characters.',
    'not yours': 'You can only take off items you added.', 'already ordered': 'The office already approved or ordered that one. Call them to change it.',
    'not your job': 'You’re no longer on this job.', 'not found': 'That’s already gone.', 'too many': 'That’s a lot of requests. Call the office.',
    amount: 'Enter the amount on the receipt, like 84.20.', supplier: 'Keep the store name short.', image: 'The photo didn’t upload right. Try again.',
    'already decided': 'The office already dealt with that receipt.',
    'too late': 'It’s been more than 24 hours. Ask the office to change or delete it.' };
  var RC_UNDO = 24 * 3600 * 1000;
  function rcCanDel(r) { return (r.status === 'posted' || r.status === 'pending') && r.at && Date.now() - +r.at < RC_UNDO; }
  function first(n) { return String(n || '').split(' ')[0]; }
  function money2(n) { n = +n || 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function matMsg(id, t, cls) { var m = $(id); if (m) { m.className = 'ca-msg ' + (cls || ''); m.textContent = t || ''; } }
  function matPane(j) {
    var it = j.materials || [], locked = !!j.materialsLocked, rc = j.crewReceipts || [];
    var stTxt = { draft: 'Not ordered yet', sent: 'Ordered', received: 'Delivered' }[j.materialsStatus] || j.materialsStatus;
    var chip = function (x) {
      var who = x.byCrew ? (x.mine ? '<span class="cm-by me">You asked</span>' : '<span class="cm-by">Requested by ' + esc(first(x.addedBy)) + '</span>') : '';
      var st = !x.byCrew ? '' : x.status === 'requested' ? '<span class="cm-st wait">Waiting on office</span>' : x.status === 'approved' ? '<span class="cm-st ok">Approved</span>' : x.status === 'ordered' ? '<span class="cm-st ok">Ordered</span>' : '';
      return who + st;
    };
    var canRm = function (x) { return x.mine && x.status === 'requested' && !locked && x.id; };
    var list = it.length ? '<div class="cs-mat"><div class="cs-mh"><span>Item</span><span>Qty</span></div>' + it.map(function (x) {
        return '<div class="' + (x.byCrew ? 'cm-crew' : '') + '" data-cm-item="' + esc(x.id || '') + '"><span><b>' + esc(x.name || 'Item') + '</b>'
          + (x.note || x.supplier ? '<small>' + esc([x.supplier, x.note].filter(Boolean).join(' · ')) + '</small>' : '')
          + (x.byCrew ? '<em class="cm-chips">' + chip(x) + '</em>' : '') + '</span>'
          + '<span class="cm-q">' + esc(x.qty == null ? '' : x.qty) + (x.unit ? ' ' + esc(x.unit) : '')
          + (canRm(x) ? '<button type="button" class="cm-rm" aria-label="Take ' + esc(x.name || 'item') + ' off the list" onclick="bpCrewMatRemove(\'' + esc(x.id) + '\')"><span class="ms">close</span></button>' : '') + '</span></div>';
      }).join('') + '</div>' : '<div class="bpx-mut" style="margin:6px 0 4px">Nothing on the list yet.' + (locked ? '' : ' Add what you need below.') + '</div>';
    var form = locked ? '<div class="cm-lock"><span class="ms">lock</span><div><b>The list is locked</b><span>The order went in. Call the office if you need something else.</span></div></div><div class="ca-msg" id="cm-msg"></div>'
      : C.matForm ? '<form class="cm-form" onsubmit="event.preventDefault();bpCrewMatAdd()"><div class="cm-h">Ask for something</div>'
          + '<label>What do you need?<input id="cm-name" maxlength="120" required placeholder="e.g. Ice & water shield" autocomplete="off"></label>'
          + '<div class="cm-2"><label>How many<input id="cm-qty" inputmode="decimal" maxlength="10" placeholder="6"></label>'
          + '<label>Unit<input id="cm-unit" maxlength="20" list="cm-units" placeholder="roll"></label></div>'
          + '<datalist id="cm-units"><option value="ea"><option value="bdl"><option value="box"><option value="roll"><option value="sq"><option value="sheet"><option value="bag"><option value="ft"><option value="gal"><option value="tube"></datalist>'
          + '<label>Note (optional)<input id="cm-note" maxlength="300" placeholder="Color, size, where it goes"></label>'
          + '<div class="ca-msg" id="cm-msg"></div><div class="cm-acts"><button type="button" class="pm-btn ghost" onclick="bpCrewMatForm(false)">Cancel</button><button type="submit" class="pm-btn" id="cm-go"><span class="ms">add</span>Add to list</button></div></form>'
        : '<button type="button" class="ca-add cm-addbtn" onclick="bpCrewMatForm(true)"><span class="ms">add_circle</span>Add item</button><div class="ca-msg" id="cm-msg"></div>';
    var rcl = rc.length ? '<div class="cm-rcs">' + rc.slice().reverse().map(function (r) {
        var st = r.status === 'rejected' ? '<span class="cm-st bad">Not counted</span>' : '<span class="cm-st ok">Counted in job costs</span>';
        return '<div class="cm-rc" data-cm-rc="' + esc(r.id) + '"><span class="ms">receipt_long</span><div><b>' + money2(r.amount) + (r.supplier ? ' · ' + esc(r.supplier) : '') + '</b><small>' + pretty(r.at ? new Date(+r.at).toISOString() : '') + (r.note ? ' · ' + esc(r.note) : '') + '</small>' + st + '</div>'
          + (r.image ? '<a class="cm-ph" data-ref="' + esc(r.image) + '" target="_blank" rel="noopener" aria-label="Open the photo"><span class="ms">image</span></a>' : '')
          + (rcCanDel(r) ? '<button type="button" class="cm-rm" aria-label="Delete this receipt" title="You can delete it for 24 hours after uploading" onclick="bpCrewRcRemove(\'' + esc(r.id) + '\')"><span class="ms">delete</span></button>' : '') + '</div>';
      }).join('') + '</div>' : '';
    var rform = C.rcForm ? '<form class="cm-form" onsubmit="event.preventDefault();bpCrewRcAdd()"><div class="cm-h">Upload a receipt</div>'
        + '<label class="cm-file"><span class="ms">photo_camera</span><span id="cr-fn">' + (C.rcFile ? esc(C.rcFile.name) : 'Take a photo of the receipt') + '</span><input type="file" id="cr-file" accept="image/*,application/pdf" onchange="bpCrewRcFile(this)"></label>'
        + '<div class="cm-2"><label>Amount paid<input id="cr-amt" inputmode="decimal" maxlength="10" placeholder="84.20" required></label>'
        + '<label>Store<input id="cr-sup" maxlength="80" placeholder="Home Depot"></label></div>'
        + '<label>What was it for? (optional)<input id="cr-note" maxlength="300" placeholder="Extra nails, valley flashing"></label>'
        + '<div class="ca-msg" id="cr-msg"></div><div class="cm-acts"><button type="button" class="pm-btn ghost" onclick="bpCrewRcForm(false)">Cancel</button><button type="submit" class="pm-btn" id="cr-go"><span class="ms">upload</span>Add receipt</button></div></form>'
      : '<button type="button" class="ca-add cm-addbtn" onclick="bpCrewRcForm(true)"><span class="ms">add_a_photo</span>Upload a receipt</button><div class="ca-msg" id="cr-msg"></div>';
    return sec('Material list' + (stTxt ? ' <span class="cs-tag">' + esc(stTxt) + '</span>' : '') + (locked ? ' <span class="cs-tag cm-ltag"><span class="ms">lock</span>Locked</span>' : ''), list + form)
      + sec('My receipts', '<p class="bpx-mut cm-sub">Bought something for this job? Add the receipt. It counts in the job’s costs right away. Made a mistake? You can delete it for 24 hours.</p>' + rform + rcl);
  }
  function refreshSheet() {
    return load(true).then(function () {
      body();
      var j = curJob(); if (j) { var n = counts(j); document.querySelectorAll('.cs-sheet [data-cs-tab]').forEach(function (x) { var c = x.querySelector('.pjs-n'); if (c) c.textContent = n[x.getAttribute('data-cs-tab')] || ''; }); }
    });
  }
  function rpcRes(r) { if (r && r.error) throw r.error; return (r && r.data) || {}; }
  window.bpCrewMatForm = function (on) { C.matForm = !!on; body(); if (on) setTimeout(function () { var n = $('cm-name'); if (n) n.focus(); }, 30); };
  window.bpCrewMatAdd = function () {
    var v = function (id) { return String(($(id) || {}).value || '').trim(); };
    var item = { name: v('cm-name'), qty: v('cm-qty').replace(/,/g, '.'), unit: v('cm-unit'), note: v('cm-note') };
    if (!item.name) { matMsg('cm-msg', MAT_ERR.name, 'bad'); return; }
    if (item.qty && !/^\d{1,6}(\.\d{1,3})?$/.test(item.qty)) { matMsg('cm-msg', MAT_ERR.qty, 'bad'); return; }
    var go = $('cm-go'); if (go) { go.disabled = true; go.textContent = 'Adding…'; }
    var jobId = C.job;
    Promise.resolve(BP_SB.rpc('crew_material_add', { p_job: jobId, p_item: item })).then(rpcRes).then(function (d) {
      if (!d.ok) { if (go) { go.disabled = false; go.innerHTML = '<span class="ms">add</span>Add to list'; } matMsg('cm-msg', MAT_ERR[d.error] || 'That didn’t go through. Try again.', 'bad'); if (d.error === 'locked' || d.error === 'not your job') { C.matForm = false; return refreshSheet().then(function () { matMsg('cm-msg', MAT_ERR[d.error], 'bad'); }); } return; }
      C.matForm = false;
      return refreshSheet().then(function () { matMsg('cm-msg', item.name + ' added. The office sees it was you.', 'ok'); });
    }).catch(function () { if (go) { go.disabled = false; go.innerHTML = '<span class="ms">add</span>Add to list'; } matMsg('cm-msg', 'Couldn’t reach the server. Try again.', 'bad'); });
  };
  window.bpCrewMatRemove = function (id) {
    var j = curJob(), x = j && (j.materials || []).filter(function (m) { return m.id === id; })[0]; if (!x) return;
    if (!confirm('Take ' + (x.name || 'this item') + ' off the list?')) return;
    Promise.resolve(BP_SB.rpc('crew_material_remove', { p_job: C.job, p_item_id: id })).then(rpcRes).then(function (d) {
      return refreshSheet().then(function () { matMsg('cm-msg', d.ok ? (x.name || 'Item') + ' taken off.' : (MAT_ERR[d.error] || 'That didn’t go through.'), d.ok ? 'ok' : 'bad'); });
    }).catch(function () { matMsg('cm-msg', 'Couldn’t reach the server. Try again.', 'bad'); });
  };
  window.bpCrewRcForm = function (on) { C.rcForm = !!on; C.rcFile = null; body(); };
  window.bpCrewRcFile = function (inp) {
    var f = inp.files && inp.files[0]; C.rcFile = f || null;
    var n = $('cr-fn'); if (n) n.textContent = f ? f.name : 'Take a photo of the receipt';
    if (f && f.size > 25 * 1024 * 1024) { C.rcFile = null; matMsg('cr-msg', 'That file is over 25 MB.', 'bad'); }
  };
  window.bpCrewRcAdd = function () {
    var v = function (id) { return String(($(id) || {}).value || '').trim(); };
    var amt = v('cr-amt').replace(/[$,\s]/g, '');
    if (!C.rcFile) { matMsg('cr-msg', 'Add a photo of the receipt first.', 'bad'); return; }
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(amt) || !(+amt > 0)) { matMsg('cr-msg', MAT_ERR.amount, 'bad'); return; }
    var go = $('cr-go'); if (go) { go.disabled = true; go.textContent = 'Adding…'; }
    var jobId = C.job, f = C.rcFile, sup = v('cr-sup'), note = v('cr-note');
    var reset = function () { if (go) { go.disabled = false; go.innerHTML = '<span class="ms">upload</span>Add receipt'; } };
    shrink(f).then(function (data) { return bpPF.upload(jobId, 'receipts', data, f.name || 'receipt.jpg'); }).then(function (ref) {
      var mime = /^image\//.test(f.type) ? 'image/jpeg' : (f.type || '');
      return Promise.resolve(BP_SB.rpc('crew_receipt_add', { p_job: jobId, p_receipt: { amount: amt, supplier: sup, note: note, image: ref, mime: mime } })).then(rpcRes).then(function (d) {
        if (!d.ok) {
          reset(); matMsg('cr-msg', MAT_ERR[d.error] || 'That didn’t go through. Try again.', 'bad');
          try { BP_SB.storage.from('project-files').remove([String(ref).slice(3)]); } catch (e) {}
          return;
        }
        C.rcForm = false; C.rcFile = null;
        return refreshSheet().then(function () { matMsg('cr-msg', money2(amt) + ' receipt added to the job’s costs.', 'ok'); });
      });
    }).catch(function () { reset(); matMsg('cr-msg', 'Upload failed. Check your signal and try again.', 'bad'); });
  };
  window.bpCrewRcRemove = function (id) {
    if (!confirm('Delete this receipt? It comes off the job’s costs too.')) return;
    Promise.resolve(BP_SB.rpc('crew_receipt_remove', { p_job: C.job, p_id: id })).then(rpcRes).then(function (d) {
      if (d.ok && d.image && String(d.image).indexOf('sb:') === 0) { try { Promise.resolve(BP_SB.storage.from('project-files').remove([String(d.image).slice(3)])).catch(function () {}); } catch (e) {} }
      return refreshSheet().then(function () { matMsg('cr-msg', d.ok ? 'Receipt deleted.' : (MAT_ERR[d.error] || 'That didn’t go through.'), d.ok ? 'ok' : 'bad'); });
    }).catch(function () { matMsg('cr-msg', 'Couldn’t reach the server. Try again.', 'bad'); });
  };

  function counts(j) {
    return { photos: (j.photos || []).length, docs: (j.docs || []).length, blueprints: (j.blueprints || []).length, permits: (j.permits || []).length, materials: (j.materials || []).length };
  }

  /* ------------------------------------------- the day's checklist --- */
  /* A segmented ring, one colored piece per step, fills as the crew ticks
     the steps off; "Finish job" lights up when they are all done and rings
     the office (crew_check / crew_finish / crew_checklist). A job with no
     list yet starts from sensible steps for its trade. */
  var CK_COL = ['#0C8661', '#0B7A58', '#13A27E', '#1F2125', '#39997C', '#087F61', '#0EA376', '#64748b'];
  C.ck = {};
  function ckDefaults(j) {
    var t = String((j.title || '') + ' ' + (j.trade || '')).toLowerCase();
    if (/roof|shingle|re-roof|reroof/.test(t)) return ['Set up and safety', 'Tear-off', 'Underlayment', 'Shingles and flashing', 'Clean-up and magnet sweep', 'Final photos'];
    if (/gutter/.test(t)) return ['Set up and safety', 'Remove old gutters', 'Hang new gutters', 'Test the flow', 'Clean-up', 'Final photos'];
    if (/hvac|furnace|a\/c|air/.test(t)) return ['Set up and safety', 'Remove old unit', 'Install and connect', 'Test and balance', 'Clean-up', 'Final photos'];
    if (/plumb|water heater|pipe/.test(t)) return ['Set up and safety', 'Shut off and drain', 'Install', 'Leak test', 'Clean-up', 'Final photos'];
    if (/kitchen|bath|remodel|cabinet/.test(t)) return ['Set up and protect floors', 'Demo', 'Install', 'Fit and finish', 'Clean-up', 'Final photos'];
    return ['Set up and safety', 'Main work', 'Check your work', 'Clean-up', 'Final photos'];
  }
  function ckList(j) {
    var st = C.ck[j.id] || {};
    if (st.list && st.list.length) return st.list;
    return ckDefaults(j).map(function (t) { return { id: '', t: t, doneAt: null, by: null }; });
  }
  function ckRing(list, fresh) {
    var n = list.length, R = 46, Cc = 2 * Math.PI * R, gap = n > 1 ? 9 : 0, seg = Cc / n - gap;
    var done = list.filter(function (x) { return x.doneAt; }).length, left = n - done;
    var arcs = list.map(function (x, i) {
      var off = -(i * Cc / n) - gap / 2, col = CK_COL[i % CK_COL.length];
      return '<circle class="ck-trk" r="' + R + '" cx="60" cy="60" stroke-dasharray="' + seg.toFixed(2) + ' ' + (Cc - seg).toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '"/>'
        + (x.doneAt ? '<circle class="ck-arc' + (fresh === i ? ' pop' : '') + '" r="' + R + '" cx="60" cy="60" style="stroke:' + col + ';--c:' + Cc.toFixed(2) + '" stroke-dasharray="' + seg.toFixed(2) + ' ' + (Cc - seg).toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '"/>' : '');
    }).join('');
    return '<div class="ck-ring' + (left ? '' : ' all') + '"><svg viewBox="0 0 120 120" aria-hidden="true">' + arcs + '</svg><div class="ck-mid">'
      + (left ? '<b>' + left + '</b><small>' + (left === 1 ? 'step left' : 'steps left') + '</small>' : '<span class="ms">check</span><small>All done</small>') + '</div></div>';
  }
  function ckPaint(j, fresh) {
    var box = $('cs-ck'); if (!box) return;
    var st = C.ck[j.id] || {}, list = ckList(j), n = list.length, done = list.filter(function (x) { return x.doneAt; }).length, left = n - done;
    var tm = function (ms) { try { return new Date(+ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
    if (st.doneAt) {
      box.innerHTML = '<div class="ck-done"><span class="ck-tick"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></span>'
        + '<div><b>Job finished</b><span>' + esc(st.doneBy || 'The crew') + ' &middot; ' + tm(st.doneAt) + '. The office has been told.</span></div>'
        + '<button type="button" class="ck-undo" onclick="bpCrewCk(\'' + esc(j.id) + '\',\'' + encodeURIComponent(list[n - 1].id || list[n - 1].t).replace(/'/g, '%27') + '\',false)">Reopen</button></div>';
      return;
    }
    box.innerHTML = '<div class="ck-head"><div class="pjs-h">Today&rsquo;s checklist</div><span class="ck-count">' + done + ' of ' + n + '</span></div>'
      + '<div class="ck-top">' + ckRing(list, fresh) + '<div class="ck-steps">' + list.map(function (x, i) {
        var key = x.id || x.t;
        return '<button type="button" class="ck-step' + (x.doneAt ? ' on' : '') + (fresh === i ? ' fresh' : '') + '" aria-pressed="' + !!x.doneAt + '" onclick="bpCrewCk(\'' + esc(j.id) + '\',\'' + encodeURIComponent(key).replace(/'/g, '%27') + '\',' + !x.doneAt + ')">'
          + '<span class="ck-box" style="--col:' + CK_COL[i % CK_COL.length] + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg></span>'
          + '<span class="ck-t"><b>' + esc(x.t) + '</b>' + (x.doneAt ? '<small>' + esc(x.by || '') + (x.by ? ' &middot; ' : '') + tm(x.doneAt) + '</small>' : '') + '</span></button>';
      }).join('') + '</div></div>'
      + '<button type="button" class="ck-finish"' + (left ? ' disabled' : '') + ' onclick="bpCrewFinish(\'' + esc(j.id) + '\')"><span class="ms">' + (left ? 'lock' : 'check_circle') + '</span>'
      + (left ? 'Finish job &middot; ' + left + (left === 1 ? ' step' : ' steps') + ' to go' : 'Finish job') + '</button>'
      + (st.msg ? '<div class="ca-msg err">' + esc(st.msg) + '</div>' : '');
  }
  function ckMount(j) {
    var st = C.ck[j.id];
    ckPaint(j);
    if (st && st.loaded) return;
    Promise.resolve(BP_SB.rpc('crew_checklist', { p_job: j.id })).then(function (r) {
      var d = r && r.data; if (!d || !d.ok) return;
      C.ck[j.id] = { loaded: true, list: d.checklist || [], doneAt: d.doneAt || null, doneBy: d.doneBy || '' };
      if (C.job === j.id && C.tab === 'details') ckPaint(j);
    }).catch(function () {});
  }
  window.bpCrewCk = function (jid, key, done) {
    try { key = decodeURIComponent(key); } catch (e) {}
    var j = curJob(); if (!j || j.id !== jid) return;
    var st = C.ck[jid] = C.ck[jid] || {}, list = ckList(j).map(function (x) { return Object.assign({}, x); });
    var idx = -1; list.forEach(function (x, i) { if (idx < 0 && (x.id === key || (!x.id && x.t === key) || x.t === key)) idx = i; });
    if (idx < 0) return;
    var who = ((C.me || {}).employee || {}).name || '';
    list[idx].doneAt = done ? Date.now() : null; list[idx].by = done ? who : null;
    var steps = st.list && st.list.length ? null : ckDefaults(j);
    st.list = list; st.doneAt = null; st.msg = '';
    if (navigator.vibrate && done) { try { navigator.vibrate(12); } catch (e) {} }
    ckPaint(j, done ? idx : undefined);
    Promise.resolve(BP_SB.rpc('crew_check', { p_job: jid, p_step: key, p_done: !!done, p_steps: steps })).then(function (r) {
      var d = r && r.data;
      if (d && d.ok && d.queued) { if (window.bpOffline) bpOffline.patchChecklist(jid, st.list); }
      else if (d && d.ok) { st.list = d.checklist; st.loaded = true; if (C.job === jid && C.tab === 'details') ckPaint(j); }
      else { st.msg = 'Not saved. Check your signal and tap it again.'; ckPaint(j); }
    }).catch(function () { st.msg = 'Not saved. Check your signal and tap it again.'; ckPaint(j); });
  };
  window.bpCrewFinish = function (jid) {
    var j = curJob(); if (!j || j.id !== jid) return;
    var st = C.ck[jid] = C.ck[jid] || {}, b = document.querySelector('#cs-ck .ck-finish'); if (b) { b.disabled = true; b.innerHTML = '<span class="ms">hourglass_top</span>Sending&hellip;'; }
    Promise.resolve(BP_SB.rpc('crew_finish', { p_job: jid })).then(function (r) {
      var d = r && r.data;
      if (d && d.ok) { st.doneAt = d.at; st.doneBy = ((C.me || {}).employee || {}).name || ''; if (navigator.vibrate) { try { navigator.vibrate([16, 60, 24]); } catch (e) {} } }
      else st.msg = d && d.error === 'steps left' ? 'A step is still open.' : 'Not sent. Check your signal and try again.';
      ckPaint(j);
      if (d && d.ok && window.bpBurst) setTimeout(function () { bpBurst(document.querySelector('#cs-ck .ck-tick')); }, 120);
    }).catch(function () { st.msg = 'Not sent. Check your signal and try again.'; ckPaint(j); });
  };

  function sheet() {
    var j = curJob(); if (!j) { C.job = null; return; }
    var n = counts(j);
    bpModal(hero(j)
      + '<nav class="pjs-tabs" role="tablist" aria-label="Project sections">' + TABS.map(function (t) {
          var on = C.tab === t[0] || (t[0] === 'more' && inMore(C.tab));
          return '<button type="button" class="bpx-jt pjs-tab' + (on ? ' on' : '') + '" role="tab" aria-selected="' + on + '" data-cs-tab="' + t[0] + '" onclick="bpCrewJobTab(\'' + t[0] + '\')">'
            + '<span class="ms">' + t[2] + '</span><span class="pjs-tl">' + t[1] + '</span><span class="pjs-n">' + (n[t[0]] || '') + '</span></button>';
        }).join('') + '</nav>'
      + '<div class="pjs-body" id="cs-body"></div>');
    var m = $('bpx-modal'); if (!m) return;
    m.classList.add('pjs', 'cs-sheet');
    var card = m.querySelector('.bpx-modalcard'); card.classList.add('pjs-card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', 'pjs-title');
    body();
  }
  function body() {
    var j = curJob(), b = $('cs-body'); if (!j || !b) return;
    b.innerHTML = '<div data-pj-pane="' + C.tab + '" role="tabpanel">' + (inMore(C.tab) ? '<button type="button" class="cs-back" onclick="bpCrewJobTab(\'more\')"><span class="ms">chevron_left</span>More</button>' : '') + pane(j, C.tab) + '</div>';
    b.scrollTop = 0;
    if (C.tab === 'details') ckMount(j);
    if (C.tab === 'equip' && window.BPA) BPA.mount(b.querySelector('#cs-equip'), { jobId: j.id, contactId: j.contactId || '', name: j.name || '', addr: j.addr || '' });
    if (C.tab === 'inspect' && window.bpInspMount) bpInspMount(b.querySelector('#cs-insp'), { jobId: j.id, contactId: j.contactId || '', name: j.name || '', addr: j.addr || '' });
    AV.fill(b);
    /* files in storage are private: fetch a short-lived link for each */
    b.querySelectorAll('[data-ref]').forEach(function (a) {
      var ref = a.getAttribute('data-ref'); if (!ref) return;
      var put = function (u) { if (!u) return; a.href = u; var im = a.querySelector('img'); if (im) im.src = u; };
      if (window.bpPF && bpPF.isRef(ref)) bpPF.url(ref).then(put); else put(ref);
    });
  }
  window.bpCrewJobTab = function (t) {
    C.tab = t;
    document.querySelectorAll('.cs-sheet [data-cs-tab]').forEach(function (x) { var k = x.getAttribute('data-cs-tab'), on = k === t || (k === 'more' && inMore(t)); x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); if (on && x.scrollIntoView) x.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    body();
  };
  function shrink(file) {
    return new Promise(function (res) {
      var r = new FileReader();
      r.onload = function () {
        if (!/^image\//.test(file.type)) return res(r.result);
        var im = new Image();
        im.onload = function () {
          var k = Math.min(1, 1600 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
          cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
          cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); res(cv.toDataURL('image/jpeg', 0.82));
        };
        im.onerror = function () { res(r.result); }; im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  window.bpCrewFileAdd = function (inp) {
    var files = [].slice.call(inp.files || []); inp.value = ''; if (!files.length) return;
    var kind = C.tab, jobId = C.job, m = $('ca-fmsg'), done = 0;
    if (m) { m.className = 'ca-msg'; m.textContent = 'Uploading ' + files.length + '…'; }
    files.reduce(function (p, f) {
      return p.then(function () {
        if (f.size > 25 * 1024 * 1024) return;
        return shrink(f).then(function (data) { return bpPF.upload(jobId, kind, data, f.name); }).then(function (ref) {
          var item = kind === 'photos' ? ref : { n: f.name, d: ref, t: new Date().toISOString().slice(0, 10), by: (C.me.employee || {}).name || '' };
          return Promise.resolve(BP_SB.rpc('crew_add_file', { p_job: jobId, p_kind: kind, p_item: item })).then(function (r) { if (r && r.data) done++; });
        });
      });
    }, Promise.resolve()).then(function () {
      return load(true);
    }).then(function () {
      body();
      var j = curJob(); if (j) { var n = counts(j); document.querySelectorAll('.cs-sheet [data-cs-tab]').forEach(function (x) { var c = x.querySelector('.pjs-n'); if (c) c.textContent = n[x.getAttribute('data-cs-tab')] || ''; }); }
      var mm = $('ca-fmsg'); if (mm) { mm.className = 'ca-msg ' + (done ? 'ok' : 'bad'); mm.textContent = done ? done + ' added.' : 'Nothing was added. Files must be under 25 MB.'; }
    }).catch(function () { var mm = $('ca-fmsg'); if (mm) { mm.className = 'ca-msg bad'; mm.textContent = 'Upload failed. Try again.'; } });
  };

  /* ------------------------------------------------------------- ID --- */
  window.bpCrewId = function () {
    stopTick(); wait();
    load(true).then(function () {
      if (unlinked()) return;
      var e = C.me.employee, c = C.me.crew, b = C.me.business || {};
      var code = String(e.id || '').replace(/-/g, '').slice(0, 8).toUpperCase();
      var since = e.since ? new Date(e.since).toLocaleDateString([], { month: 'short', year: 'numeric' }) : '—';
      /* the badge to show at a customer's door: kept, but opened on demand (bpCrewBadge) */
      C.badge = '<div class="ca-badge" style="--crew:' + esc((c && c.color) || '#0A6E50') + '">'
        + '<div class="ca-bt">' + (b.logo ? '<img src="' + esc(b.logo) + '" alt="">' : '<span class="ms">storefront</span>') + '<b>' + esc(b.name || 'BuilderPro') + '</b></div>'
        + '<div class="ca-bav">' + AV.html(e.photo, e.name, 'ca-bavi') + '</div>'
        + '<div class="ca-bn">' + esc(e.name) + '</div><div class="ca-br">' + esc(e.trade || 'Crew') + '</div>'
        + (c ? '<div class="ca-bc"><i></i>' + esc(c.name) + '</div>' : '')
        + '<div class="ca-bf"><div><span>ID</span><b>' + code + '</b></div><div><span>Since</span><b>' + since + '</b></div>'
          + '<div><span>Status</span><b>' + (C.me.open ? '<i class="ca-live"></i>On the clock' : 'Off the clock') + '</b></div></div></div>';
      /* 2026-12-06 (owner: "more pro and neat, like the contractor version, no fancy cards"): a plain
         profile header and rows, like the contractor's account page */
      var r = function (k, v) { return v ? '<div class="cid-row"><span>' + k + '</span><b>' + v + '</b></div>' : ''; };
      area().innerHTML = '<div class="ca-wrap cid">'
        + '<div class="cid-head"><button type="button" class="cid-av" onclick="bpCrewPhoto()" aria-label="Change your photo">' + AV.html(e.photo, e.name, 'cid-avi') + '<span class="cid-cam"><span class="ms">photo_camera</span></span></button>'
          + '<div class="cid-ht"><h2>' + esc(e.name) + '</h2><span>' + esc(e.trade || 'Crew') + (c ? ' · ' + esc(c.name) : '') + '</span>'
          + '<small>' + (C.me.open ? '<i class="ca-live"></i>On the clock' : 'Off the clock') + '</small></div></div>'
        + '<div class="ca-msg" id="ca-phmsg"></div>'
        + '<div class="bpx-panel cid-sec">'
          + '<button type="button" class="cid-row cid-go" onclick="bpCrewBadge()"><span>Show my ID badge</span><span class="ms">badge</span></button>'
          + '<button type="button" class="cid-row cid-go" onclick="bpCrewPhoto()"><span>' + (e.photo ? 'Change my photo' : 'Add my photo') + '</span><span class="ms">photo_camera</span></button>'
          + (e.photo ? '<button type="button" class="cid-row cid-go" onclick="bpCrewPhotoRemove()"><span>Remove my photo</span><span class="ms">delete</span></button>' : '')
        + '</div>'
        + '<div class="bpx-panel cid-sec"><div class="cid-h">Details</div>' + r('ID', code) + r('With the company since', since) + r('Phone', esc(e.phone || '')) + r('Email', esc(e.email || ''))
          + r('Employer', esc(b.name || '')) + r('Office phone', esc(b.phone || '')) + '</div>'
        + recordHtml(e, C.me.stats, C.me.reviews) + '</div>';
      AV.fill(area());
    }).catch(fail);
  };
  window.bpCrewBadge = function () {
    if (!C.badge || !window.bpModal) return;
    bpModal('<div class="cid-badge-wrap">' + C.badge + '<button type="button" class="pm-btn ghost cid-close" onclick="bpCloseModal()">Done</button></div>');
    var m = document.getElementById('bpx-modal'); if (m) { m.classList.add('cid-modal'); AV.fill(m); }
  };
  /* My record: jobs completed, what customers said (first names only),
     experience. No money: crew_me() leaves job value out. */
  function starsHtml(r, sz) {
    if (window.bpStars) return bpStars(r, sz);
    var h = ''; for (var i = 1; i <= 5; i++) h += '<span class="rv-st' + (r >= i - .25 ? ' on' : '') + '">\u2605</span>'; return '<span class="rv-stars">' + h + '</span>';
  }
  function recordHtml(e, st, revs) {
    st = st || {}; revs = Array.isArray(revs) ? revs : [];
    var yr = new Date().getFullYear(), exp = +e.startedTradeYear ? Math.max(0, yr - (+e.startedTradeYear)) : null;
    var hired = e.hiredOn || e.since, hd = hired ? new Date(String(hired).length <= 10 ? hired + 'T12:00:00' : hired) : null;
    var mo = hd && !isNaN(hd) ? Math.max(0, Math.round((Date.now() - hd.getTime()) / (30.44 * 864e5))) : null;
    var ten = mo == null ? '—' : mo < 12 ? (mo <= 1 ? 'New' : mo + ' mo') : Math.floor(mo / 12) + ' yr' + (Math.floor(mo / 12) === 1 ? '' : 's');
    var n = +st.reviews || 0, avg = +st.rating || 0, skills = Array.isArray(e.skills) ? e.skills.filter(Boolean) : [];
    return '<div class="bpx-panel ca-rec"><div class="ca-recp"><h4>My record</h4><button class="bpx-rowbtn" onclick="bpCrewProfileEdit()"><span class="ms" style="font-size:15px;vertical-align:-3px">edit</span> About me</button></div>'
      + '<div class="ca-rech">' + (n ? '<b>' + avg.toFixed(1) + '</b>' + starsHtml(avg, 20) + '<span class="bpx-mut" style="font-size:13px">' + n + ' review' + (n === 1 ? '' : 's') + '</span>'
          : '<span class="bpx-mut" style="font-size:13.5px">No customer ratings yet. They show up here after a job is finished.</span>') + '</div>'
      + '<div class="ca-recg"><div><b>' + (+st.jobsDone || 0) + '</b><span>jobs completed</span></div>'
        + '<div><b>' + (exp == null ? '—' : exp) + '</b><span>' + (exp == null ? 'years experience' : 'yr' + (exp === 1 ? '' : 's') + ' experience') + '</span></div>'
        + '<div><b>' + ten + '</b><span>with ' + esc((C.me.business && C.me.business.name) || 'the company') + '</span></div></div>'
      + (e.bio ? '<p class="rv-bio" style="margin:12px 0 0">' + esc(e.bio) + '</p>' : '')
      + (skills.length ? '<div class="rv-chips" style="margin-top:10px">' + skills.map(function (k) { return '<span>' + esc(k) + '</span>'; }).join('') + '</div>' : '')
      + (e.certifications ? '<div class="rv-cert" style="margin-top:6px"><span class="ms">workspace_premium</span>' + esc(e.certifications) + '</div>' : '')
      + (revs.length ? '<div class="ca-recs">' + revs.slice(0, 6).map(function (r) {
          return '<div class="rv-rev"><div class="rv-revh">' + starsHtml(+r.rating || 0, 13) + '<b>' + esc(r.customer || 'Customer') + '</b><em>' + pretty(r.at) + '</em></div>'
            + (r.comment ? '<p>' + esc(r.comment) + '</p>' : '') + '</div>';
        }).join('') + '</div>' : '')
      + '</div>';
  }
  window.bpCrewProfileEdit = function () {
    var e = C.me && C.me.employee; if (!e) return;
    bpModal('<h3>About me</h3><div class="bpx-sub">Your boss sees this on your profile. Your experience and start date are set by the office.</div>'
      + '<label>A line about you</label><textarea id="ca-bio" rows="3" maxlength="600" placeholder="e.g. Ten years on steep roofs, love a clean job site.">' + esc(e.bio || '') + '</textarea>'
      + '<label>Skills <span class="bpx-mut" style="font-weight:400">(comma separated)</span></label><input id="ca-skills" placeholder="Shingle, Flat roof, Gutters" value="' + esc((e.skills || []).join(', ')) + '">'
      + '<div class="ca-msg" id="ca-pmsg"></div>'
      + '<div class="row"><button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button class="bpx-btn" id="ca-pgo" onclick="bpCrewProfileSave()">Save</button></div>');
  };
  window.bpCrewProfileSave = function () {
    var bio = (($('ca-bio') || {}).value || '').trim(), sk = (($('ca-skills') || {}).value || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var go = $('ca-pgo'); if (go) { go.disabled = true; go.textContent = 'Saving…'; }
    Promise.resolve(BP_SB.rpc('crew_set_profile', { p_bio: bio, p_skills: sk })).then(function (r) {
      if (r && r.error) throw r.error; if (!r || !r.data) throw new Error('not saved');
      bpCloseModal(); bpCrewId();
    }).catch(function () { if (go) { go.disabled = false; go.textContent = 'Save'; } var m = $('ca-pmsg'); if (m) { m.className = 'ca-msg bad'; m.textContent = 'Couldn’t save. Try again.'; } });
  };
  function phMsg(t, cls) { var m = $('ca-phmsg'); if (m) { m.className = 'ca-msg ' + (cls || ''); m.textContent = t; } }
  function setPhoto(ref) {
    return Promise.resolve(BP_SB.rpc('crew_set_photo', { p_url: ref || null })).then(function (r) {
      if (r && r.error) throw r.error;
      if (!r || !r.data) throw new Error('not saved');
    });
  }
  window.bpCrewPhoto = function () {
    var e = C.me && C.me.employee; if (!e) return;
    AV.pick('Your ID photo').then(function (blob) {
      if (!blob) return;
      phMsg('Saving your photo…');
      var owner = e.owner || (window.bpOwnerId && bpOwnerId());
      return AV.upload(owner, e.id, blob).then(function (ref) { return setPhoto(ref); })
        .then(function () { return load(true); }).then(function () { bpCrewId(); setTimeout(function () { phMsg('Photo saved. Your boss sees it too.', 'ok'); }, 300); });
    }).catch(function () { phMsg('Couldn’t save the photo. Try again.', 'bad'); });
  };
  window.bpCrewPhotoRemove = function () {
    var e = C.me && C.me.employee; if (!e || !confirm('Remove your photo?')) return;
    setPhoto(null).then(function () {
      var p = String(e.photo || ''); if (p.indexOf('sb:') === 0) BP_SB.storage.from('project-files').remove([p.slice(3).split('#')[0]]).catch(function () {});
      return load(true);
    }).then(function () { bpCrewId(); }).catch(function () { phMsg('Couldn’t remove it. Try again.', 'bad'); });
  };

  /* ------------------------------------------ owner: who's on the clock --- */
  window.bpClockNowFill = function () {
    var el = $('bpClockNow'); if (!el || !window.BP_SB) return;
    Promise.resolve(BP_SB.from('time_clock').select('user_id,employee_id,kind,at,job_name,on_site,distance_m,clocked_by_name,lat,lng,disputed_at').order('at', { ascending: false }).limit(300)).then(function (r) {
      var rows = (r && r.data) || [], last = {};
      rows.forEach(function (x) { var k = x.employee_id || x.user_id; if (k && !last[k]) last[k] = x; });
      var on = Object.keys(last).map(function (k) { return last[k]; }).filter(function (x) { return x.kind === 'in'; });
      var emp = function (x) { return window.bpEmpById && bpEmpById(x.employee_id); };
      el.innerHTML = '<div class="ca-now"><b><span class="ms">schedule</span>On the clock now</b>' + (on.length ? on.map(function (x) {
        var e = emp(x);
        return '<div>' + AV.html(e && e.photo_url, e ? e.name : '?', 'ca-nav') + '<b>' + esc(e ? e.name : 'Crew member') + '</b><span>' + esc(x.job_name || 'no job') + ' · since ' + clock(x.at) + ' · ' + hm(Date.now() - Date.parse(x.at)) + '</span>'
          + (x.on_site === true ? '<em class="ok">on site</em>' : x.on_site === false ? '<em class="warn">' + (x.distance_m > 1609 ? (x.distance_m / 1609).toFixed(1) + ' mi' : Math.round(x.distance_m || 0) + ' m') + ' away</em>' : '')
          + (window.bpByLeadTag ? bpByLeadTag(x.clocked_by_name, x.lat, x.lng) : '') + (x.disputed_at ? '<em class="bad">Disputed</em>' : '') + '</div>';
      }).join('') : '<div class="bpx-mut">Nobody right now. Crew clock in from their own login.</div>') + '</div>';
      AV.fill(el);
    });
  };
})();
