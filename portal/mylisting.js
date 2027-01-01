/* My listing: the simple home for a contractor who came to claim their Find a Pro page (owner, 2026-12-31).
     They signed up for a listing, so that is what opens: the page itself, what is left to do on it, and four
     menu items (My listing, Reviews, Share, Settings). The full dashboard is one tap away and always comes back here.
     Who owns the business is checked with a photo of the license card (license_claims in the database); until it is
     approved they can set everything up and homeowners keep seeing the plain public page.
   app.html calls bpMyListing.mode(view) on every page change and .pulled() when the settings have arrived. */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (id) { return document.getElementById(id); };
  var SITE = 'https://builderpro-os.com';
  var M = window.bpMyListing = {}, D = { on: false, claim: undefined, li: null, st: null, rep: null, rv: null, rate: null, err: '', busy: false, asked: false, dy: {}, rg: 30, mt: 'views' };
  var VIEWS = { mylisting: 1, mlreviews: 1, mlshare: 1, mlsettings: 1, mldash: 1 };
  var P = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', star: '<path d="M12 3l2.7 5.6 6.1.900-4.4 4.3 1 6.100L12 17l-5.4 2.9 1-6.100L3.2 9.500l6.1-.900z"/>',
    share: '<path d="M12 15V4M8 7l4-4 4 4M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"/>', set: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>', job: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12h18"/>', cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', next: '<path d="M9 5l7 7-7 7"/>', back: '<path d="M15 5l-7 7 7 7"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'
  };
  function ic(n) { return '<svg class="ml-i" viewBox="0 0 24 24" aria-hidden="true">' + P[n] + '</svg>'; }
  function set() { try { return bpSettingsGet() || {}; } catch (e) { return {}; } }
  function co() { return set().company || {}; }
  function owner() { return !window.BP_TEAM || BP_TEAM.role === 'owner'; }
  function mine() { try { return localStorage.getItem('bpSettingsOwner') === (window.bpOwnerId ? bpOwnerId() : null); } catch (e) { return false; } }
  function home() { return mine() ? set().home || '' : ''; }
  function sb() { return window.BP_SB; }
  function rpc(n, a) { return sb() ? Promise.resolve(sb().rpc(n, a)).then(function (x) { if (x && x.error) throw x.error; return x ? x.data : null; }) : Promise.reject(new Error('offline')); }
  function toast(t, k) { if (window.bpToast) bpToast(t, k); }
  function nice(s) { s = String(s || ''); return window.bpCaTitle && s === s.toUpperCase() ? bpCaTitle(s) : s; }

  /* signup.html leaves a note of the license they claimed; it counts for an hour */
  function mark() {
    try { var m = JSON.parse(localStorage.getItem('bpClaim') || 'null'); if (m && /^\d{3,8}$/.test(m.lic) && Date.now() - m.at < 36e5) return m; if (m) localStorage.removeItem('bpClaim'); } catch (e) {}
    return null;
  }
  function unmark() { try { localStorage.removeItem('bpClaim'); } catch (e) {} }
  M.on = function () { return D.on; };
  /* a signed-in owner has both sides: the listing and the dashboard (owner, 2026-12-31) */
  M.has = function () { return owner() && !!sb() && !!(window.bpOwnerId && bpOwnerId()); };
  /* someone who came for their listing opens the dashboard once, on purpose; everyone else already has it */
  function unlocked() { return home() !== 'listing' || !!set().dash; }
  function licNo() { return (D.claim && D.claim.lic) || D.own || ''; }
  M.first = function () { return owner() && (!!mark() || home() === 'listing'); };

  /* save one thing without touching the rest of the settings */
  function save(patch, top) {
    var d = Object.assign({}, set(), top || {}); if (patch) d.company = Object.assign({}, d.company || {}, patch);
    bpSettingsSet(d); return Promise.resolve(bpSettingsPush(d)).then(function (ok) { if (!ok) toast('Saved on this device. We’ll try again when you’re back online.', 'warning'); return ok; });
  }

  /* the account's settings are here: now the claim can start and "opens on My listing" can be kept */
  M.pulled = function () {
    if (!owner()) return;
    var m = mark(), go = window._bpCurView === 'dashboard' && !D.asked; D.asked = true;
    if (m && !D.busy) {
      if (m.fresh && !home()) save(null, { home: 'listing' });
      D.busy = true;
      rpc('bp_claim_start', { p_lic: m.lic }).then(function (r) {
        D.busy = false; unmark();
        if (r && r.ok) { D.claim = r.claim; D.err = ''; } else D.err = (r && r.error) || 'We couldn’t start your claim. Try again.';
        load(true);
      }, function () { D.busy = false; D.err = 'We couldn’t reach BuilderPro. Check your connection and reload.'; draw(); });
      if (window._bpCurView !== 'mylisting') bpNav('mylisting');
      return;
    }
    if (go && home() === 'listing') { bpNav('mylisting'); return; }
    if (D.on && VIEWS[window._bpCurView]) draw();
    else if (D.claim === undefined && sb()) rpc('bp_my_claim').then(function (c) { D.claim = c || null; menu(); banner(); }, function () {});
    menu(); banner();
  };

  var lastLoad = 0;
  function load(force) {
    if (!sb() || (!force && Date.now() - lastLoad < 20000)) return; lastLoad = Date.now();
    var q = function (n, a) { return rpc(n, a).catch(function () { return undefined; }); };
    Promise.all([q('bp_my_claim'), q('bp_my_listing'), q('my_listing_daily', { days: D.rg }), D.claim || D.own ? null : q('bp_my_license')]).then(function (r) {
      if (r[0] !== undefined) D.claim = r[0] || null; if (r[1] !== undefined) D.li = r[1] || null; if (r[2] && Array.isArray(r[2].views)) D.dy[r[2].days] = r[2];
      if (r[3] && r[3].linked) D.own = String(r[3].linked.lic || '').replace(/\D/g, '');
      D.ready = true; menu(); draw();
      if (D.claim && !D.claim.email_ok && !D.mail) { D.mail = 1; rpc('bp_mark_email_verified').then(function (ok) { if (ok) load(true); }, function () {}); }
      var no = licNo(); if (!no) return;
      if (D.lic !== no) { D.lic = no; D.rep = D.rate = null; }
      Promise.all([q('market_contractor_report', { p_lic: no }), q('market_reviews_for', { p: 'ca:' + no, v: '' }), score()]).then(function (x) {
        D.rep = x[0] || D.rep; D.rv = x[1] || D.rv;
        try { if (D.rep && window.BPScore) { var p = BPScore.from(D.rep), n = D.rv && +D.rv.n; D.rate = BPScore.rate(p, n ? { avg: +D.rv.avg, n: n } : null); } } catch (e) {}
        draw();
      });
    });
  }
  function script(src) { return new Promise(function (ok) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ok; document.head.appendChild(s); }); }
  function score() { return window.BPScore ? Promise.resolve() : (D.sc = D.sc || script('assets/market/score.js?v=22412558')); }

  /* ---------- the frame ---------- */
  var NAV = [['mylisting', 'home', 'My listing'], ['mlreviews', 'star', 'Reviews'], ['mlshare', 'share', 'Share'], ['mlsettings', 'set', 'Settings']];
  function grow(c) { return unlocked() || window._bpCurView === 'mldash' ? '' : '<div class="ml-grow ' + c + '"><b>Run your jobs here too</b><p>Estimates, invoices, a calendar and up to 3 active jobs. Free with your listing.</p><button type="button" class="ml-btn" onclick="bpMyListing.full()">See what’s inside</button></div>'; }
  function free() { return typeof bpIsFree !== 'function' || bpIsFree(); }
  function frame() {
    var app = $('bpxApp'); if (!app) return;
    if (!$('mlSide')) {
      var s = document.createElement('aside'); s.id = 'mlSide'; s.setAttribute('aria-label', 'Menu'); app.insertBefore(s, app.firstChild);
      var t = document.createElement('nav'); t.id = 'mlTabs'; t.setAttribute('aria-label', 'Menu'); app.appendChild(t);
    }
    var cur = window._bpCurView === 'settings' ? 'mlsettings' : window._bpCurView === 'reviews' ? 'mlreviews' : window._bpCurView;
    var b = function (cls) { return NAV.map(function (n) { return '<button type="button" class="' + cls + (n[0] === cur ? ' on' : '') + '"' + (n[0] === cur ? ' aria-current="page"' : '') + ' onclick="bpNav(\'' + n[0] + '\')">' + ic(n[1]) + '<span>' + n[2] + '</span></button>'; }).join(''); };
    $('mlSide').innerHTML = '<div class="ml-brand"><img src="assets/brand/logo-mark-64.png" alt="" width="28" height="28"><span>Builder<i>Pro</i></span></div><nav>' + b('ml-nav') + '</nav>' + grow('');
    $('mlTabs').innerHTML = b('ml-tab');
  }
  /* called by bpNav with the page being opened */
  M.mode = function (v) {
    var on = !!VIEWS[v] || (D.on && (v === 'settings' || v === 'reviews'));
    D.on = on; document.documentElement.classList.toggle('bp-simple', on); document.documentElement.classList.toggle('bp-simple-own', !!VIEWS[v]);
    if (on) frame();
    if (v === 'dashboard' && M.has() && !unlocked()) setTimeout(function () { if (window._bpCurView === 'dashboard' && !unlocked()) M.full(); }, 0);
    var bar = $('mlBack'), area = $('bpxViewArea');
    if (on && !VIEWS[v] && area) {
      if (!bar) { bar = document.createElement('button'); bar.id = 'mlBack'; bar.type = 'button'; area.parentNode.insertBefore(bar, area); }
      bar.innerHTML = ic('back') + (v === 'settings' ? 'Back to Settings' : 'Back to Reviews'); bar.setAttribute('onclick', 'bpNav(\'' + (v === 'settings' ? 'mlsettings' : 'mlreviews') + '\')'); bar.hidden = false;
    } else if (bar) bar.hidden = true;
    setTimeout(banner, 0);
  };
  /* the switch between the two sides: in the top bar on a computer, above the dashboard on a phone */
  function sides(listing) {
    var b = function (on, i, t, act) { return '<button type="button" aria-pressed="' + on + '"' + (on ? '' : ' onclick="' + act + '"') + '>' + ic(i) + '<span>' + t + '</span></button>'; };
    return b(listing, 'home', 'My listing', 'bpNav(\'mylisting\')') + b(!listing, unlocked() ? 'grid' : 'lock', 'Dashboard', 'bpMyListing.full()');
  }
  /* the mint pill slides from where it was to where it is now. Opening the other side draws a new switch, and the page is
     drawn again when its numbers land, so a switch drawn halfway through picks the slide up where the last one left off */
  var SL = {}, SLIDE = 400;
  function pill(k, i, n) {
    var p = SL[k] = SL[k] || { i: i, f: i, at: 0 }; if (p.i !== i) { p.f = p.i; p.i = i; p.at = Date.now(); }
    var e = Date.now() - p.at, go = e < SLIDE;
    return ['ml-swt' + (go ? ' go' : ''), '--n:' + n + ';--i:' + i + (go ? ';--f:' + p.f + ';--d:-' + e + 'ms' : ''), '<i class="ml-pill" aria-hidden="true"></i>'];
  }
  function swt(listing) { var p = pill('side', listing ? 0 : 1, 2); return '<div class="' + p[0] + '" style="' + p[1] + '" role="group" aria-label="Switch between your listing and your dashboard">' + p[2] + sides(listing) + '</div>'; }
  function banner() {
    var show = M.has() && !D.on, acts = $('hlTacts'), area = $('bpxViewArea'), t = $('mlTop'), b = $('mlBan');
    if (show && !t && acts) { t = document.createElement('div'); t.id = 'mlTop'; t.hidden = true; acts.parentNode.insertBefore(t, acts); }
    if (show && !b && area) { b = document.createElement('div'); b.id = 'mlBan'; b.hidden = true; area.parentNode.insertBefore(b, area); }
    [[t, show], [b, show && window._bpCurView === 'dashboard']].forEach(function (x) { if (!x[0]) return; if (x[1] && x[0].hidden) x[0].innerHTML = swt(false); x[0].hidden = !x[1]; });
  }
  /* to the dashboard. Until they unlock it, that side is a locked page that says what is in there (PAGE.mldash) */
  M.full = function (v) { v = v || 'dashboard'; if (unlocked()) return bpNav(v); D.go = v; bpNav('mldash'); };
  M.unlock = function () { var v = D.go || 'dashboard'; D.go = ''; save(null, { dash: 1 }); bpNav(v); };
  /* "My listing" in the phone's More menu; a computer has the switch in the top bar */
  function menu() {
    if (typeof BP_NAV === 'undefined' || !M.has()) return;
    if (BP_NAV.some(function (g) { return g.id === 'mylisting'; })) return;
    BP_NAV.splice(1, 0, { id: 'mylisting', l: 'My listing', ico: 'mylisting' });
    try { bpBuildNav(); if (window.bpShell) bpShell.sync(window._bpCurView, true); } catch (e) {}
  }

  /* ---------- where the listing stands ---------- */
  function liveNow() { return !!(D.li && D.li.listed); }
  function status() {
    var c = D.claim, st = c && c.status;
    if (D.err) return ['wait', D.err];
    if (!D.ready) return ['', 'Loading your listing'];
    if (liveNow()) return ['live', 'Live. Homeowners can see it now'];
    if (D.li && D.li.block === 'review') return ['wait', 'Hidden while BuilderPro reviews reports about this listing'];
    if (!c) return ['wait', { email: 'One step left: confirm your email', phone: 'One step left: add your business phone in Settings', name: 'One step left: add your business name in Settings', plan: 'Hidden, because your plan isn’t active', card: 'Hidden until you add a card to your trial' }[(D.li || {}).block] || (co().listed === false ? 'Hidden. Turn it back on in Settings' : 'Not live yet')];
    if (st === 'pending') return ['wait', 'We’re checking your license photo. Homeowners see the plain page until then'];
    if (st === 'rejected') return ['wait', 'We couldn’t match your photo' + (c.note ? ': ' + c.note : '')];
    if (st === 'approved') {
      if (!c.email_ok) return ['wait', 'One step left: confirm your email'];
      if (co().listed === false) return ['wait', 'Hidden. Turn it back on in Settings'];
      if (D.li && D.li.block === 'phone') return ['wait', 'One step left: add your business phone in Settings'];
      return ['wait', 'Approved. Your listing goes live in a minute'];
    }
    return ['wait', 'Not live yet. Send a photo of your license card'];
  }
  function publicUrl() { return liveNow() && D.li.id ? '/?id=' + encodeURIComponent(D.li.id) : licNo() ? '/?id=ca:' + licNo() : ''; }
  function reviewUrl() { return licNo() ? SITE + '/?id=ca:' + licNo() + '&review=1' : ''; }

  function pics() { var c = co(), o = []; (Array.isArray(c.projects) ? c.projects : []).forEach(function (p) { (p.photos || []).forEach(function (u) { if (/^https:\/\//.test(u)) o.push(u); }); }); return o; }
  function cover() { var c = co(); return (Array.isArray(c.photos) ? c.photos : []).filter(function (u) { return /^https:\/\//.test(u); })[0] || ''; }
  function small(u) { return window.bpPic ? bpPic(u) : u; }
  function card() {
    var c = co(), r = D.rep || {}, nm = c.name || nice(r.dba || r.name || (D.claim || {}).name) || 'Your business', tr = (window.bpCaTrades ? bpCaTrades(r.classes || (D.claim || {}).classes) : '') || c.trade || '', city = nice(r.city || (D.claim || {}).city || '');
    var logo = c.logo || c.logoUrl || '', cv = cover(), ph = pics().slice(0, 3), t = [];
    if (D.rate) t.push('<span>' + ic('star') + '<b>' + D.rate.r.toFixed(1) + '</b> BuilderPro rating</span>');
    if (D.rep && D.rep.status === 'CLEAR' && !(D.rate && D.rate.down)) t.push('<span>' + ic('ok') + 'License active</span>');
    if (D.rep && D.rep.bonded) t.push('<span>' + ic('ok') + 'Bonded</span>');
    var u = publicUrl(), ini = nm.split(/\s+/).map(function (w) { return w[0]; }).join('').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
    return '<section class="ml-card ml-lst"><label class="ml-cov"' + (cv ? ' style="background-image:url(&quot;' + esc(cv) + '&quot;)"' : '') + '><input type="file" accept="image/*" class="ml-sr" onchange="bpMyListing.coverPick(this)"><span>' + ic('cam') + (cv ? 'Change cover' : 'Add a cover photo') + '</span></label><div class="ml-lb">'
      + '<div class="ml-who"><button type="button" class="ml-logo" onclick="bpMyListing.logo()" aria-label="' + (logo ? 'Change your logo' : 'Add your logo') + '">' + (logo ? '<img src="' + esc(logo) + '" alt="">' : esc(ini)) + '</button><div><h2>' + esc(nm) + '</h2><p>' + esc([tr, city ? city + ', CA' : ''].filter(Boolean).join(' in ')) + '</p></div></div>'
      + (t.length ? '<div class="ml-ticks">' + t.join('') + '</div>' : '')
      + (c.about ? '<p class="ml-about">' + esc(c.about) + ' <button type="button" class="ml-lnk" onclick="bpMyListing.intro()">Edit</button></p>' : '<button type="button" class="ml-gap" onclick="bpMyListing.intro()">Say what you do and why people pick you</button>')
      + (ph.length ? '<div class="ml-ph">' + ph.map(function (u) { return '<img src="' + esc(small(u)) + '" alt="Project photo" decoding="async">'; }).join('') + '</div><button type="button" class="ml-lnk" onclick="bpMyListing.projects()">Edit your projects</button>' : '<button type="button" class="ml-gap" onclick="bpMyListing.projects()">Your project photos go here</button>') + (u ? '<a class="ml-btn ml-see" href="' + esc(u) + '" target="_blank" rel="noopener">See it as a homeowner</a>' : '') + '</div></section>';
  }
  function row(done, h, s, act) {
    if (done || !act) return '<li class="ml-t' + (done ? ' done' : '') + '"><span class="ml-o">' + ic('ok') + '</span><span><b>' + h + '</b>' + (done ? '<i class="ml-sr">Done</i>' : '<small>' + s + '</small>') + '</span></li>';
    return '<li><button type="button" class="ml-t" onclick="' + act + '"><span class="ml-o">' + ic('ok') + '</span><span><b>' + h + '</b><small>' + s + '</small></span>' + ic('next') + '</button></li>';
  }
  function todo() {
    var c = co(), k = D.claim, st = k && k.status, L = [];
    L.push([!!k || !!licNo() || liveNow(), 'Claim your page', 'Find your business and tell us it’s yours.', 'bpMyListing.find()']);
    if (k) {
      L.push([st === 'approved', st === 'pending' ? 'We’re checking your license photo' : 'Send a photo of your license card', st === 'pending' ? 'Nothing to do. This page shows the answer.' : st === 'rejected' ? 'Try again with a clear photo.' : 'So nobody else can take your page.', st === 'pending' ? '' : 'bpMyListing.photo()']);
      L.push([!!k.email_ok, 'Confirm your email', 'We send you a link to tap.', 'bpMyListing.email()']);
    }
    L.push([!!(c.logo || c.logoUrl), 'Add your logo', 'It shows next to your name in search.', 'bpMyListing.logo()']);
    L.push([pics().length > 0, 'Add photos of your work', 'Homeowners want to see a finished job.', 'bpMyListing.projects()']);
    L.push([!!String(c.about || '').trim(), 'Write a short intro', 'Two sentences is plenty.', 'bpMyListing.intro()']);
    L.push([!!((D.rv && +D.rv.n) || (D.li && +D.li.bp_count)), 'Ask a past customer for a review', 'We give you a link to send them.', 'bpNav(\'mlreviews\')']);
    var n = L.filter(function (x) { return x[0]; }).length;
    return '<section class="ml-card"><h2>' + (n < L.length ? 'Make your listing stronger' : 'Your listing is complete') + '</h2><div class="ml-bar" role="progressbar" aria-label="Listing steps done" aria-valuemin="0" aria-valuemax="' + L.length + '" aria-valuenow="' + n + '"><i style="width:' + Math.round(n / L.length * 100) + '%"></i></div><p class="ml-mut">' + n + ' of ' + L.length + ' done</p><ul class="ml-todo">' + L.map(function (x) { return row(x[0], x[1], x[2], x[3]); }).join('') + '</ul></section>';
  }
  /* ---------- your stats: four numbers, and the one they tap drawn day by day ---------- */
  var MT = [['shown', 'Shown in search', 'time shown in search', 'times shown in search'], ['views', 'Page visits', 'page visit', 'page visits'], ['calls', 'Taps to call', 'tap to call', 'taps to call'], ['website', 'Website visits', 'website visit', 'website visits']];
  var fmt = function (n) { return (+n || 0).toLocaleString('en-US'); }, sum = function (a) { return (a || []).reduce(function (x, y) { return x + (+y || 0); }, 0); };
  function dayOf(from, i) { var d = new Date(from + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d; }
  function dstr(d, wk) { return d.toLocaleDateString('en-US', wk ? { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' } : { month: 'short', day: 'numeric', timeZone: 'UTC' }); }
  function unit(m, n) { return fmt(n) + ' ' + (n === 1 ? m[2] : m[3]); }
  function shot() { return D.dy[D.rg] || D.dy[30] || D.dy[7] || D.dy[90]; }
  function hasStats() { var s = shot(); return !!s && (liveNow() || MT.some(function (m) { return sum(s[m[0]]); })); }
  function bars(s, m) {
    /* days before BuilderPro started counting are left off; three months are drawn week by week */
    var a = (s[m[0]] || []).map(Number), i0 = s.since ? Math.max(0, Math.round((new Date(s.since) - new Date(s.from)) / 864e5)) : 0; if (i0 >= a.length) i0 = 0;
    var pts = [], step = s.days > 31 && a.length - i0 > 31 ? 7 : 1, i, j;
    for (i = a.length; i > i0; i -= step) { j = Math.max(i0, i - step); pts.unshift({ n: sum(a.slice(j, i)), l: step > 1 ? dstr(dayOf(s.from, j)) + ' to ' + dstr(dayOf(s.from, i - 1)) : dstr(dayOf(s.from, j), 1), d: dstr(dayOf(s.from, j)) }); }
    var top = Math.max.apply(0, pts.map(function (p) { return p.n; })), tot = sum(a);
    if (!tot) return '<p class="ml-none">No ' + m[3] + ' in the last ' + s.days + ' days. ' + (publicUrl() ? 'Sending people your link is the quickest way to start. <button type="button" class="ml-lnk" onclick="bpNav(\'mlshare\')">Get my link</button>' : '') + '</p>';
    var best = pts.filter(function (p) { return p.n === top; })[0];
    return '<div class="ml-chh"><span id="mlDay" data-t="' + m[1] + (step > 1 ? ' each week' : ' each day') + '">' + m[1] + (step > 1 ? ' each week' : ' each day') + '</span><span>Most: ' + fmt(top) + '</span></div>'
      + '<div class="ml-ch" role="img" aria-label="' + esc(unit(m, tot) + ' in the last ' + s.days + ' days. The most was ' + fmt(top) + ', ' + best.l) + '" onpointerleave="bpMyListing.day()">' + pts.map(function (p) { return '<span data-l="' + esc(p.l + ': ' + unit(m, p.n)) + '" onpointerenter="bpMyListing.day(this)" onpointerdown="bpMyListing.day(this)"><i style="height:' + (p.n ? Math.max(4, Math.round(p.n / top * 100)) : 0) + '%"></i></span>'; }).join('') + '</div>'
      + '<div class="ml-chx" aria-hidden="true"><span>' + pts[0].d + '</span><span>' + (step > 1 ? 'This week' : 'Today') + '</span></div>'
      + (i0 ? '<p class="ml-mut">Counting started ' + dstr(dayOf(s.since, 0)) + '.</p>' : '');
  }
  M.day = function (el) {
    var t = $('mlDay'); if (!t) return; [].forEach.call(document.querySelectorAll('.ml-ch .on'), function (x) { x.classList.remove('on'); });
    if (el) el.classList.add('on'); t.textContent = el ? el.getAttribute('data-l') : t.getAttribute('data-t');
  };
  function stats() {
    var s = shot(), m = MT.filter(function (x) { return x[0] === D.mt; })[0], R = [7, 30, 90], p = pill('range', Math.max(0, R.indexOf(D.rg)), 3), wait = s.days !== D.rg;
    return '<section class="ml-card ml-stats"' + (wait ? ' aria-busy="true"' : '') + '><div class="ml-sth"><h2>Your stats</h2><div class="' + p[0] + ' sm" style="' + p[1] + '" role="group" aria-label="How far back">' + p[2]
      + R.map(function (n) { return '<button type="button" aria-pressed="' + (n === D.rg) + '" onclick="bpMyListing.range(' + n + ')"><span>' + n + ' days</span></button>'; }).join('') + '</div></div><div class="ml-tiles">'
      + MT.map(function (x) { var n = sum(s[x[0]]), pv = s.prev ? +s.prev[x[0]] || 0 : null, df = pv === null ? 0 : n - pv;
        return '<button type="button" aria-pressed="' + (x[0] === D.mt) + '" onclick="bpMyListing.metric(\'' + x[0] + '\')"><span>' + x[1] + '</span><b>' + fmt(n) + '</b>' + (pv === null ? '' : '<small' + (df > 0 ? ' class="up"' : '') + '>' + (df ? fmt(Math.abs(df)) + (df > 0 ? ' more' : ' fewer') + ' than the ' + s.days + ' days before' : 'Same as the ' + s.days + ' days before') + '</small>') + '</button>'; }).join('')
      + '</div><div class="ml-chw">' + bars(s, m) + '</div></section>';
  }
  M.metric = function (k) { D.mt = k; draw(); };
  M.range = function (n) {
    D.rg = n; draw(); if (D.dy[n]) return;
    rpc('my_listing_daily', { days: n }).then(function (r) { if (!r || !Array.isArray(r.views)) throw 0; D.dy[n] = r; if (D.rg === n) draw(); }, function () { fail(); }).catch(fail);
    function fail() { if (D.rg !== n) return; var s = shot(); if (s) D.rg = s.days; draw(); toast('Couldn’t load those stats. Check your connection and try again.', 'warning'); }
  };
  function tip() {
    return '<section class="ml-card ml-stack">' + (hasStats() || !D.ready ? '' : '<h2>Your stats</h2><p class="ml-mut">Counting starts when your listing goes live. You’ll see how often you show up in search, who opens your page and who taps to call.</p>')
      + '<div class="ml-tip"><p>Got a new customer? Send them an estimate they can approve on their phone.</p><button type="button" class="ml-btn" onclick="bpMyListing.full(\'estimates\')">Write an estimate</button></div></section>';
  }

  /* ---------- pages ---------- */
  var PAGE = {
    mldash: function () {
      var f = free(), L = [['bill', 'Estimates and invoices', 'Send them from your phone. Customers approve and pay online.'], ['job', 'All your jobs in one place', f ? 'Up to 3 active jobs, with photos, costs and notes.' : 'With photos, costs and notes.'], ['cal', 'Calendar and leads', 'See who called and what’s booked this week.']];
      return '<header class="ml-hd"><div><h1>Dashboard</h1></div>' + swt(false) + '</header><section class="ml-lk"><div class="ml-card"><span class="ml-lki">' + ic('lock') + '</span><h2>' + (f ? 'Unlock your dashboard for free' : 'Unlock your dashboard') + '</h2><p class="ml-mut">Your listing brings in the calls. The dashboard is where you run the work after that.</p><ul>'
        + L.map(function (x) { return '<li>' + ic(x[0]) + '<span><b>' + x[1] + '</b><small>' + x[2] + '</small></span></li>'; }).join('')
        + '</ul><button type="button" class="ml-btn p" id="mlGo" onclick="bpMyListing.unlock()">' + (f ? 'Unlock for free' : 'Unlock it') + '</button><p class="ml-mut">' + (f ? 'No card needed. ' : 'It’s included in your plan. ') + 'You can switch back to My listing any time.</p></div></section>';
    },
    mylisting: function () {
      var s = status();
      return '<header class="ml-hd"><div><h1>My listing</h1><p class="ml-stt ' + s[0] + '" role="status">' + esc(s[1]) + '</p></div>' + swt(true) + '</header>'
        + (hasStats() ? stats() : '') + '<div class="ml-cols"><div>' + card() + tip() + '</div><div>' + todo() + grow('ph') + '</div></div><p class="ml-mut ml-rk">Being on BuilderPro gets you seen, it doesn’t rank you higher. Your place in search depends on things like distance, license, insurance, experience, permits and reviews.</p>';
    },
    mlreviews: function () {
      var r = D.rv || {}, L = r.list || [], u = reviewUrl(), jobs = D.li && +D.li.bp_count;
      var ask = u ? '<div><button type="button" class="ml-btn p" onclick="bpMyListing.copy(\'review\')">Copy my review link</button></div>' : '';
      return '<header class="ml-hd"><div><h1>Reviews</h1></div>' + swt(true) + '</header><section class="ml-card ml-stack"><h2>' + (+r.n ? (+r.avg).toFixed(1) + ' stars from ' + r.n + (+r.n === 1 ? ' review' : ' reviews') : 'No reviews yet') + '</h2><p class="ml-mut">Send this link to customers you’ve finished work for. Their review shows on your listing.</p>' + ask + '</section>'
        + (jobs ? '<section class="ml-card ml-set"><button type="button" onclick="bpNav(\'reviews\')"><span>Reviews from jobs you ran here</span><b>' + jobs + ic('next') + '</b></button></section>' : '')
        + L.map(function (x) { var d = new Date(x.at); return '<article class="ml-card ml-rv"><div class="ml-rvh"><b>' + esc(x.name || 'Homeowner') + '</b><span>' + (isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })) + '</span></div><p class="ml-stars" aria-label="' + (+x.stars || 0) + ' out of 5 stars">' + [1, 2, 3, 4, 5].map(function (n) { return '<i class="' + (n <= x.stars ? 'f' : '') + '">' + ic('star') + '</i>'; }).join('') + '</p><p>' + esc(x.body) + '</p></article>'; }).join('');
    },
    mlshare: function () {
      var u = publicUrl();
      return '<header class="ml-hd"><div><h1>Share</h1></div>' + swt(true) + '</header><section class="ml-card ml-stack"><h2>Send people to your listing</h2>' + (u ? '<p class="ml-mut">Put the link in your texts and on your cards, print the QR code, or add your rating badge to your website.</p><div class="ml-row"><button type="button" class="ml-btn p" onclick="bpMyListing.copy(\'page\')">Copy my link</button><button type="button" class="ml-btn" onclick="bpMyListing.qr()">Get my QR code</button><button type="button" class="ml-btn" onclick="bpMyListing.badge()">Get my badge</button></div>' : '<p class="ml-mut">Claim your page first, then your link, QR code and badge show up here.</p><div><button type="button" class="ml-btn p" onclick="bpMyListing.find()">Claim my page</button></div>') + '</section>';
    },
    mlsettings: function () {
      var on = co().listed !== false, st = home() === 'listing', plan = free() ? 'Free' : { foundation: 'Solo', os: 'Crew', enterprise: 'Unlimited' }[(window._bpAcct || {}).plan] || 'See plan';
      var r = function (l, v, act) { return '<button type="button" onclick="' + act + '"><span>' + l + '</span><b>' + v + ic('next') + '</b></button>'; };
      var sw = function (id, l, s, v, act) { return '<button type="button" role="switch" aria-checked="' + v + '" id="' + id + '" onclick="' + act + '"><span>' + l + '<small>' + s + '</small></span><i class="ml-sw"></i></button>'; };
      return '<header class="ml-hd"><div><h1>Settings</h1></div>' + swt(true) + '</header><section class="ml-card ml-set">' + r('Business details', 'Edit', 'bpSetOpen(\'business\')') + r('Listing details', 'Edit', 'bpSetOpen(\'listing\')') + r('Login and password', 'Edit', 'bpSetOpen(\'account\')') + r('Plan', plan, 'bpSetOpen(\'plan\')') + '</section>'
        + '<section class="ml-card ml-set">' + sw('mlLst', 'Show my listing to homeowners', on ? 'Your photos and intro show once your license is checked.' : 'Homeowners see only your state license record.', on, 'bpMyListing.listed()') + sw('mlHome', 'Open My listing when I log in', st ? 'Turn this off to start on the full dashboard.' : 'You start on the full dashboard now.', st, 'bpMyListing.start()') + '</section>'
        + '<section class="ml-card ml-set"><button type="button" onclick="bpLogout()"><span>Log out</span><b>' + ic('next') + '</b></button></section>';
    }
  };
  function draw() {
    var v = window._bpCurView, a = $('bpxViewArea'); if (!VIEWS[v] || !a) return;
    var y = document.querySelector('#bpx .bpx-main'), top = y ? y.scrollTop : 0, f = document.activeElement, fk = f && a.contains(f) ? f.id || f.getAttribute('onclick') : '';
    a.innerHTML = '<div class="ml">' + PAGE[v]() + '</div>';
    if (y) y.scrollTop = top;
    if (fk) [].some.call(a.querySelectorAll('[onclick]'), function (x) { if (x.id === fk || x.getAttribute('onclick') === fk) { x.focus({ preventScroll: true }); return true; } });
  }
  M.draw = function () { draw(); if (window.bpSpin) bpSpin(false); load(); };
  M.listed = function () { var on = co().listed === false; save({ listed: on }).then(function () { load(true); }); draw(); };
  M.start = function () { save(null, { home: home() === 'listing' ? 'full' : 'listing', dash: 1 }); draw(); };

  /* ---------- small windows ---------- */
  function sheet(h, body) { bpModal('<div class="ml ml-m"><h3>' + h + '</h3>' + body + '</div>'); }
  var foot = function (label, act, id) { return '<p class="ml-err" id="mlErr" role="alert" hidden></p><div class="ml-foot"><button type="button" class="ml-btn" onclick="bpCloseModal()">Cancel</button><button type="button" class="ml-btn p" id="' + (id || 'mlGo') + '" onclick="' + act + '">' + label + '</button></div>'; };
  function err(t) { var e = $('mlErr'); if (e) { e.textContent = t; e.hidden = !t; } else if (t) toast(t, 'warning'); }

  M.intro = function () {
    sheet('Your intro', '<label for="mlInt">What do you do, and why do people pick you?</label><textarea id="mlInt" rows="5" maxlength="1200" placeholder="Family-run roofers. Repairs, full replacements and gutters, with a written price before we start.">' + esc(co().about || '') + '</textarea>' + foot('Save', 'bpMyListing.introSave()'));
    var t = $('mlInt'); if (t && matchMedia('(min-width:861px)').matches) t.focus();
  };
  M.introSave = function () { var v = $('mlInt').value.trim(); if (v && v.length < 20) return err('Write at least a sentence, so homeowners learn something.'); save({ about: v }); bpCloseModal(); draw(); };
  M.logo = function () {
    var c = co(), l = c.logo || c.logoUrl || '';
    sheet('Your logo', '<label class="ml-drop" id="mlDrop"><input type="file" accept="image/*" class="ml-sr" onchange="bpMyListing.logoPick(this)">' + (l ? '<img src="' + esc(l) + '" alt="Your logo">' : ic('cam')) + '<span>' + (l ? 'Choose a different one' : 'Choose your logo') + '</span></label><p class="ml-mut">A square picture works best.</p>' + foot('Save', 'bpMyListing.logoSave()'));
    D.logo = '';
  };
  function read(file, max, png) {   /* a logo keeps its see-through background, so it stays a PNG */
    return new Promise(function (ok, no) {
      var i = new Image(), u = URL.createObjectURL(file);
      i.onload = function () { var k = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.naturalWidth * k)); c.height = Math.max(1, Math.round(i.naturalHeight * k)); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL(png ? 'image/png' : 'image/jpeg', .85)); };
      i.onerror = function () { URL.revokeObjectURL(u); no(new Error('read')); }; i.src = u;
    });
  }
  var BAD = 'That picture couldn’t be opened. Try a JPG or PNG.';
  M.logoPick = function (inp) { var f = inp.files && inp.files[0]; if (!f) return; err(''); read(f, 512, true).then(function (d) { D.logo = d; var b = $('mlDrop'); if (!b) return; var o = b.querySelector('img,svg'), n = document.createElement('img'); n.src = d; n.alt = 'Your logo'; o.replaceWith(n); b.querySelector('span').textContent = 'Choose a different one'; }, function () { err(BAD); }); };
  M.logoSave = function () { if (!D.logo) return err('Choose a picture first.'); save({ logo: D.logo }); bpCloseModal(); draw(); };
  function uid() { return Promise.resolve(bpSetUser()).then(function (u) { if (!u) throw new Error('Log in again, then try once more.'); return u.id; }); }
  function key() { var a = new Uint8Array(12); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  M.coverPick = function (inp) {
    var f = inp.files && inp.files[0]; if (!f) return; inp.value = '';
    var s = inp.parentNode.querySelector('span'); if (s) s.textContent = 'Uploading…';
    var path; Promise.all([bpImgShrink(f, 1600).catch(function () { throw new Error(BAD); }), uid()]).then(function (r) { path = r[1] + '/listing/' + key() + '.jpg'; return sb().storage.from('client-logos').upload(path, r[0], { contentType: 'image/jpeg', cacheControl: '31536000' }); })
      .then(function (up) { if (up && up.error) throw new Error('The upload didn’t go through. Try again.'); var pub = sb().storage.from('client-logos').getPublicUrl(path); return save({ photos: [pub.data.publicUrl] }); })
      .then(draw, function (e) { draw(); toast(e.message, 'warning'); });
  };
  M.projects = function () { bpSetOpen('listing'); setTimeout(function () { if (window.bpPro) bpPro.go('pf-host'); }, 60); };
  M.email = function () { sheet('Confirm your email', '<p>We send a link to <b>' + esc(window._bpEmail || 'your email') + '</b>. Tap it and your email is confirmed.</p><div class="ml-foot"><button type="button" class="ml-btn" onclick="bpCloseModal()">Not now</button><button type="button" class="ml-btn p" onclick="bpListingEmail(this)">Send me the link</button></div>'); };

  /* a photo of the license card. Goes to a private folder only BuilderPro can open, and is deleted once it's been checked */
  M.photo = function () {
    var c = D.claim || {}; D.pic = null; if (D.url) URL.revokeObjectURL(D.url); D.url = '';
    if (c.left === 0) return sheet('Send a photo of your license card', '<p>You’ve sent several photos already. Email support@builderpro-os.com and we’ll finish it with you.</p><div class="ml-foot"><button type="button" class="ml-btn" onclick="bpCloseModal()">Close</button></div>');
    sheet('Send a photo of your license card', '<p>Your pocket license card from the state, or the certificate on your wall. We need to read the name and <b>license #' + esc(c.lic || '') + '</b>.</p>' + (c.status === 'rejected' && c.note ? '<p class="ml-note">Last time: ' + esc(c.note) + '</p>' : '')
      + '<label class="ml-drop" id="mlDrop"><input type="file" accept="image/*" class="ml-sr" onchange="bpMyListing.photoPick(this)">' + ic('cam') + '<span>Take or choose a photo</span></label><p class="ml-mut">Only BuilderPro sees it. We delete it after we check it.</p>' + foot('Send photo', 'bpMyListing.photoSend()'));
  };
  M.photoPick = function (inp) {
    var f = inp.files && inp.files[0]; if (!f) return; err('');
    bpImgShrink(f, 1800).then(function (b) { D.pic = b; if (D.url) URL.revokeObjectURL(D.url); D.url = URL.createObjectURL(b); var d = $('mlDrop'); if (!d) return; var o = d.querySelector('img,svg'), n = document.createElement('img'); n.src = D.url; n.alt = 'Your license photo'; n.className = 'wide'; o.replaceWith(n); d.querySelector('span').textContent = 'Choose a different one'; }, function () { err(BAD); });
  };
  M.photoSend = function () {
    if (!D.pic) return err('Choose a photo first.');
    var b = $('mlGo'), path; b.disabled = true; b.textContent = 'Sending…'; err('');
    uid().then(function (id) { path = id + '/' + key() + '.jpg'; return sb().storage.from('license-photos').upload(path, D.pic, { contentType: 'image/jpeg' }); })
      .then(function (up) { if (up && up.error) throw new Error('The upload didn’t go through. Check your connection and try again.'); return rpc('bp_claim_send', { p_path: path }); })
      .then(function (r) { if (!r || !r.ok) throw new Error((r && r.error) || 'We couldn’t send it. Try again.'); if (r.claim) D.claim = r.claim; else D.claim = Object.assign({}, D.claim, { status: 'pending' }); D.pic = null; bpCloseModal(); draw(); toast('Photo sent. This page shows when it’s checked.', 'success'); load(true); after(); })
      .catch(function (e) { b = $('mlGo'); if (b) { b.disabled = false; b.textContent = 'Send photo'; } err(e && e.message && !/rpc|fetch/i.test(e.message) ? e.message : 'We couldn’t send it. Try again.'); });
  };
  function after() { if (window.bpCaLicStatus) bpCaLicStatus(); if (window.bpListingStatus) bpListingStatus(); }
  /* from Settings: "this is me" on a license starts the same check */
  M.claim = function (lic, b) {
    if (b) b.disabled = true;
    return rpc('bp_claim_start', { p_lic: lic }).then(function (r) { if (b) b.disabled = false; if (!r || !r.ok) return toast((r && r.error) || 'Couldn’t start that. Try again.', 'warning'); D.claim = r.claim; menu(); after(); if (!r.claim || r.claim.status !== 'approved') M.photo(); }, function () { if (b) b.disabled = false; toast('Couldn’t start that. Try again.', 'warning'); });
  };
  M.openPhoto = function () { rpc('bp_my_claim').then(function (c) { D.claim = c || D.claim; if (D.claim) M.photo(); else M.find(); }, function () { toast('Couldn’t load that. Try again.', 'warning'); }); };
  M.state = function () { return rpc('bp_my_claim').then(function (c) { D.claim = c || null; return D.claim; }, function () { return null; }); };
  M.find = function () { location.href = '/check.html'; };

  /* ---------- share ---------- */
  M.copy = function (k) {
    var t = k === 'review' ? reviewUrl() : SITE + publicUrl(), ok = function () { toast('Link copied', 'success'); }, no = function () { sheet('Copy this link', '<input id="mlCopy" readonly value="' + esc(t) + '"><div class="ml-foot"><button type="button" class="ml-btn" onclick="bpCloseModal()">Close</button></div>'); $('mlCopy').select(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, no); else no();
  };
  M.qr = function () {
    sheet('Your QR code', '<canvas id="mlQr" width="720" height="720" role="img" aria-label="QR code that opens your listing"></canvas><p class="ml-mut">Scanning it opens your listing. Print it on cards, yard signs or invoices.</p><div class="ml-foot"><button type="button" class="ml-btn" onclick="bpCloseModal()">Close</button><button type="button" class="ml-btn p" onclick="bpMyListing.qrSave()">Save picture</button></div>');
    var c = $('mlQr'), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 720, 720); if (window.bpQR) { var u = SITE + publicUrl(), n = bpQR(u).size + 8, px = Math.floor(720 / n), o = Math.floor((720 - n * px) / 2); bpQRDraw(x, u, o, o, px); }
  };
  M.qrSave = function () { $('mlQr').toBlob(function (b) { var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'my-listing-qr.png'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); }); };
  M.badge = function () {
    sheet('Your badge', '<div id="mlBdg"><p class="ml-mut">Checking your rating…</p></div><div class="ml-foot"><button type="button" class="ml-btn" onclick="bpCloseModal()">Close</button></div>');
    var put = function (h) { var e = $('mlBdg'); if (e) e.innerHTML = h; }, lic = licNo();
    (window.bpBadge ? Promise.resolve() : script('badge.js?v=20261227f')).then(function () { return bpBadge.info(lic); }).then(function (d) {
      if (!d) throw 0;
      if (!d.earned) return put('<p>The badge is for a BuilderPro rating of ' + d.need.toFixed(1) + ' or more. Yours is <b>' + d.r.toFixed(1) + '</b> right now. Reviews from past customers are the quickest way to raise it.</p>');
      return bpBadge.code(d, '').then(function (c) { put('<label for="mlCode">Paste this into your website where you want the badge.</label><textarea id="mlCode" rows="5" readonly onclick="this.select()">' + esc(c.code) + '</textarea>'); });
    }).catch(function () { put('<p>We couldn’t check your rating. Try again in a minute.</p>'); });
  };
})();
