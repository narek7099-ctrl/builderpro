/* Settings > Find a Pro profile, step by step (owner, 2026-12-24: "make the project portfolio and the whole pro
   listing page over again, make it step by step").
     first time   one step at a time: seven short screens, each saved when you go on
     after that   an overview: how strong the profile is, the seven steps as rows (tap one to change it)
   The homeowner's view sits next to it on a computer and behind "Preview" on a phone (portal/lstprev.js draws it).
   Projects and their own steps are portal/portfolio.js. Every box keeps the id bpSettingsSave reads; the ones that
   belong to Business profile (name, trade, address, phone, website, license, area) are copies that write back to it. */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (id) { return document.getElementById(id); };
  var S = { view: '', i: 0, n: 0, one: false };
  var STEPS = [
    ['basics', 'Your business', 'storefront', 'Start with the basics', 'This is the first line homeowners read.'],
    ['services', 'What you do', 'construction', 'What do you do, and where?', 'Homeowners find you by the job they need and the town they live in.'],
    ['story', 'Your story', 'edit_note', 'Tell homeowners who you are', 'A headline and a few honest sentences. Write it the way you’d say it.'],
    ['projects', 'Your projects', 'photo_library', 'Show your best work', 'Add finished jobs one at a time. Three different kinds is a strong start.'],
    ['photos', 'Cover and logo', 'image', 'Add your cover image and logo', 'The cover sits at the top of your page. Your logo sits next to your name.'],
    ['trust', 'Contact and trust', 'verified_user', 'Help homeowners trust you', 'How to reach you, your license and your reviews.'],
    ['check', 'Check and go live', 'rocket_launch', 'Look it over', 'This is what homeowners will see.']
  ];
  var IDX = {}; STEPS.forEach(function (x, i) { IDX[x[0]] = i; });
  /* which step holds the box behind each part of the preview, and the box to put the cursor in */
  var WHERE = { 'set-cname': ['basics', 'pl-name'], 'set-ctrade': ['basics', 'pl-trade'], 'set-caddr': ['basics', 'pl-addr'], 'set-csvc': ['services', 'pl-svcin'], 'set-carea': ['services', 'pl-area'],
    'set-ctag': ['story', 'set-ctag'], 'set-cabout': ['story', 'set-cabout'], 'pf-host': ['projects', ''], 'st-photos': ['photos', ''],
    'set-cphone': ['trust', 'pl-phone'], 'set-cweb': ['trust', 'pl-web'], 'set-clic': ['trust', 'pl-lic'], 'set-calic': ['trust', 'pl-lic'], 'set-cyelp': ['trust', 'set-cyelp'] };
  var SUG = {
    roof: ['Roof repair', 'Roof replacement', 'Leak repair', 'Gutters', 'Skylights', 'Roof inspection', 'Flat roofs', 'Tile roofs'],
    plumb: ['Drain cleaning', 'Leak repair', 'Water heaters', 'Repiping', 'Sewer lines', 'Toilets and faucets', 'Gas lines'],
    electric: ['Panel upgrades', 'EV chargers', 'Rewiring', 'Outlets and switches', 'Lighting', 'Ceiling fans'],
    hvac: ['AC repair', 'AC installation', 'Heating repair', 'Furnace replacement', 'Ductwork', 'Heat pumps', 'Tune-ups'],
    paint: ['Interior painting', 'Exterior painting', 'Cabinet painting', 'Drywall repair', 'Staining'],
    landscap: ['Landscape design', 'Irrigation', 'Lawn care', 'Tree trimming', 'Pavers', 'Artificial turf'],
    concrete: ['Driveways', 'Patios', 'Foundations', 'Retaining walls', 'Stamped concrete', 'Walkways'],
    floor: ['Hardwood floors', 'Tile', 'Laminate and vinyl', 'Carpet', 'Floor refinishing'],
    pool: ['Pool construction', 'Pool remodeling', 'Pool resurfacing', 'Equipment repair', 'Pool cleaning'],
    counter: ['Quartz countertops', 'Granite countertops', 'Backsplashes', 'Sink cutouts'],
    trim: ['Baseboards', 'Crown molding', 'Door installation', 'Window trim'],
    general: ['Kitchen remodeling', 'Bathroom remodeling', 'Home additions', 'ADUs', 'Garage conversions', 'Whole-home remodeling']
  };
  var ALIAS = [[/roof|gutter/i, 'roof'], [/plumb|drain/i, 'plumb'], [/electr/i, 'electric'], [/hvac|heat|air|cool/i, 'hvac'], [/paint/i, 'paint'], [/landscap|lawn|garden|tree/i, 'landscap'], [/concrete|pav|mason/i, 'concrete'], [/floor|tile|carpet/i, 'floor'], [/pool|spa/i, 'pool'], [/counter|stone/i, 'counter'], [/trim|carpent|millwork/i, 'trim'], [/general|remodel|build|construct|gc\b/i, 'general']];

  function val(id) { var e = $(id); return e ? String(e.value || '').trim() : ''; }
  function D() { return window.bpListPreview ? bpListPreview.data() : { services: [], projects: [], photos: [] }; }
  function lic() { return window.bpListPreview ? bpListPreview.verLic() : ''; }
  function srv() { return (window.bpListPreview && bpListPreview.srv()) || null; }
  function svcs() { return val('set-csvc').split(/[,;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean); }

  /* how far along each step is (0 to 1), what it is worth, and one line about it */
  function score(d) {
    var np = d.projects.length, v = lic(), rev = !!(d.yelp || (srv() || {}).bp_count > 0), loc = d.city ? d.city + (d.state ? ', ' + d.state : '') : '';
    var trust = (v ? .5 : 0) + (d.phone ? .2 : 0) + (rev ? .2 : 0) + (d.web ? .1 : 0);
    var need = [!d.phone && 'phone', d.lic && !v ? 'license match' : !v && 'license', !rev && 'reviews', !d.web && 'website'].filter(Boolean);
    return {
      basics: [15, ((d.name ? 1 : 0) + (d.trade ? 1 : 0) + (d.city ? 1 : 0)) / 3, d.name ? [d.trade, loc].filter(Boolean).join(' in ') || 'Add your trade and city' : 'Name, trade and city'],
      services: [15, Math.min(d.services.length, 3) / 3 * .7 + (d.area ? .3 : 0), d.services.length ? d.services.length + (d.services.length === 1 ? ' service' : ' services') + (d.area ? ' · ' + d.area : ' · add the area you cover') : 'Services and the area you cover'],
      story: [15, (d.tagline ? .4 : 0) + (d.about.length > 60 ? .6 : d.about ? .3 : 0), d.tagline || (d.about ? 'Add a headline' : 'A headline and a few sentences')],
      projects: [25, Math.min(np, 3) / 3, np ? np + (np === 1 ? ' project' : ' projects') + ' showing' + (np < 3 ? ' · 3 is a strong start' : '') : 'Finished jobs, with photos'],
      photos: [10, (d.photos.length ? .6 : 0) + (d.logo ? .4 : 0), d.photos.length && d.logo ? 'Cover and logo added' : d.photos.length ? 'Add your logo' : d.logo ? 'Add a cover image' : np ? 'Using a project photo for now' : 'The first thing on your page'],
      trust: [20, trust, need.length ? (d.lic && !v && window.bpListPreview && bpListPreview.licKnown() ? 'Your license number has to match the state’s record' : 'Still to add: ' + need.join(', ')) : 'License verified, reviews linked']
    };
  }
  function pts(s) { return Math.round(Object.keys(s).reduce(function (n, k) { return n + s[k][0] * s[k][1]; }, 0)); }
  function done(s, k) { return s[k] ? s[k][1] >= .999 : S.set; }
  function next(s) { var o = STEPS.filter(function (x) { return s[x[0]] && !done(s, x[0]); }); return o[0] || null; }

  /* draw only what changed: a box that would come out the same is left alone (2026-12-25, it lagged with photos) */
  function put(h, x) { if (h && (h._x !== x || !h.firstChild)) { h._x = x; h.innerHTML = x; } }
  /* ---- the page ---- */
  function fld(id, label, hint, ctl) { return '<div class="pl-f"><label for="' + id + '">' + label + '</label>' + (hint ? '<p>' + hint + '</p>' : '') + ctl + '</div>'; }
  function mir(id, to, v, ph, type, x) { return '<input id="' + id + '" data-m="' + to + '" type="' + (type || 'text') + '" value="' + esc(v || '') + '" placeholder="' + ph + '"' + (x || '') + '>'; }
  window.bpProHtml = function (c, H) {
    S.set = !!c.proSetup; window.BPPROSET = S.set;
    var B = {
      basics: fld('pl-name', 'Business name', '', mir('pl-name', 'set-cname', c.name, 'Acme Roofing', 'text', ' autocomplete="organization"'))
        + fld('pl-trade', 'Trade', '', mir('pl-trade', 'set-ctrade', c.trade, 'Roofing', 'text', ' list="bpTradeList"'))
        + fld('pl-addr', 'Business address', 'Homeowners only see the city, never the street.', mir('pl-addr', 'set-caddr', c.address, '123 Main St, City, ST', 'text', ' autocomplete="street-address"')),
      services: '<div class="pl-f"><label for="pl-svcin">Services</label><p>Add at least three.</p><input type="hidden" id="set-csvc" value="' + esc(c.services || '') + '"><div class="pl-chips" id="pl-svcs"></div>'
        + '<div class="pl-in"><input id="pl-svcin" maxlength="60" placeholder="Type a service" enterkeyhint="done"><button type="button" class="bpx-btn ghost" data-pl="svc">Add</button></div><div class="pl-sug" id="pl-sug"></div></div>'
        + fld('pl-area', 'Where you work', 'Towns or ZIP codes, with commas between them.', mir('pl-area', 'set-carea', c.serviceArea, 'Burbank, Glendale, 91502')),
      story: fld('set-ctag', 'Headline', 'One line under your name.', '<input id="set-ctag" maxlength="90" value="' + esc(c.tagline || '') + '" placeholder="Roof repairs done right, in one day"><small class="pl-n" data-n="set-ctag" data-max="90"></small>') + '<div class="pl-sug" id="pl-tags"></div>'
        + fld('set-cabout', 'About your business', '', '<textarea id="set-cabout" rows="6" maxlength="600" placeholder="Family-owned since 2009. We show up when we say, keep the site clean and leave you photos of the finished job.">' + esc(c.about || '') + '</textarea><small class="pl-n" data-n="set-cabout" data-max="600"></small>')
        + '<ul class="pl-tips"><li>How long have you been doing this?</li><li>What happens from the first call to the last day?</li><li>What do customers thank you for?</li></ul>',
      projects: '<div id="pf-host"></div>',
      photos: '<div class="pl-f"><label>Cover image</label><p>One wide photo of your best finished job.</p><div id="pl-ph">' + H.photos() + '</div></div><div id="pl-from"></div>'
        + '<div class="pl-f"><label for="set-logofile">Logo</label><p>A square image works best. Under 1 MB.</p><div class="pl-logo"><span class="pl-logo-pv" id="set-logopv">' + (window.BPLOGO ? '<img id="set-logoimg" src="' + esc(window.BPLOGO) + '" alt="">' : '<span id="set-logoimg">Logo</span>') + '</span>'
        + '<label class="bpx-btn ghost"><input type="file" id="set-logofile" accept="image/png,image/jpeg,image/webp" class="sr">Choose a logo</label><button type="button" class="bpx-btn ghost" id="set-logorm" data-pl="logorm"' + (window.BPLOGO ? '' : ' hidden') + '>Remove</button></div><div id="pl-logo-m" class="st-hint" aria-live="polite"></div></div>',
      trust: fld('pl-phone', 'Business phone', 'You need this to show up in search.', mir('pl-phone', 'set-cphone', c.phone, '(555) 555-5555', 'tel', ' autocomplete="tel"'))
        + fld('pl-web', 'Website', 'Optional.', mir('pl-web', 'set-cweb', c.website, 'yourcompany.com', 'text', ' inputmode="url"'))
        + fld('pl-lic', 'License number', 'When it matches the state’s record, your page says “License verified”.', mir('pl-lic', 'set-clic', c.license, '1234567'))
        + '<div id="set-calic" class="st-calic" aria-live="polite"></div>'
        + fld('set-cyelp', 'Yelp page', 'Paste the link to show your rating there.', '<div class="pl-in"><input id="set-cyelp" type="url" value="' + esc(c.yelp || '') + '" placeholder="https://www.yelp.com/biz/your-business"><button type="button" class="bpx-btn ghost" onclick="bpYelpCheck()">Check</button></div><div id="set-cyelp-m" class="st-hint" aria-live="polite"></div>'),
      check: '<div id="pl-todo"></div><div class="pl-live"><div><label for="set-clisted">Show my business in Find a Pro</label><p>Homeowners can find you and ask for a quote. Requests land in Leads.</p></div><label class="st-tog"><input type="checkbox" id="set-clisted"' + (c.listed === false ? '' : ' checked') + '><span class="sr">Listed</span></label></div><div id="set-lststat" class="st-lststat" aria-live="polite"></div>'
    };
    return '<div class="pl" id="pl"><div class="pl-bar" id="pl-bar"></div><div class="pl-cols"><div class="pl-main"><div class="pl-hub" id="pl-hub" hidden></div>'
      + STEPS.map(function (x) { return '<section class="pl-step" id="pl-' + x[0] + '" aria-labelledby="pl-t-' + x[0] + '" hidden><h3 id="pl-t-' + x[0] + '" tabindex="-1">' + x[3] + '</h3><p class="pl-lead">' + x[4] + '</p>' + B[x[0]] + '</section>'; }).join('')
      + '<div class="pl-nav" id="pl-nav"></div></div><aside class="pl-side" aria-label="How homeowners see you"><div id="lp-prev" class="lp"></div></aside></div></div>';
  };

  function bar(d) {
    var h = $('pl-bar'), n = $('pl-nav'); if (!h) return;
    if (S.view === 'hub') { put(h, ''); put(n, ''); return; }
    var s = score(d), x = STEPS[S.i], last = S.i === STEPS.length - 1;
    put(h, '<div class="pl-bar-t"><span><b>Step ' + (S.i + 1) + ' of ' + STEPS.length + '</b><em id="pl-saved" aria-live="polite">' + (S.msg || '') + '</em></span><button type="button" class="pl-x pl-eye" data-pl="eye"><span class="ms">visibility</span>Preview</button><button type="button" class="pl-x" data-pl="exit">' + (S.set ? 'All steps' : 'Save and exit') + '</button></div>'
      + '<ol class="pl-seg">' + STEPS.map(function (y, i) { return '<li><button type="button" data-pl="step" data-i="' + i + '" class="' + (i === S.i ? 'on' : done(s, y[0]) ? 'ok' : '') + '"' + (i === S.i ? ' aria-current="step"' : '') + ' aria-label="Step ' + (i + 1) + ', ' + y[1] + (done(s, y[0]) && i !== S.i ? ', done' : '') + '"><i></i><span>' + y[1] + '</span></button></li>'; }).join('') + '</ol>');
    put(n, (S.i && !S.one ? '<button type="button" class="bpx-btn ghost" data-pl="back">Back</button>' : '<span></span>')
      + '<button type="button" class="bpx-btn" data-pl="' + (S.one ? 'one' : last ? 'finish' : 'next') + '">' + (S.one ? 'Save' : last ? 'Finish' : s[x[0]] && s[x[0]][1] === 0 && x[0] !== 'basics' ? 'Skip for now' : 'Save and continue') + '</button>');
  }
  function hub(d) {
    var h = $('pl-hub'); if (!h || S.view !== 'hub') return;
    var s = score(d), p = pts(s), nx = next(s), L = srv(), n = STEPS.filter(function (x) { return s[x[0]] && done(s, x[0]); }).length, all = Object.keys(s).length;
    var st = !d.listed ? ['', 'Hidden'] : L && L.listed ? ['ok', 'Live'] : L && L.block ? ['bad', 'Not showing yet'] : null;
    put(h, '<div class="pl-card pl-top"><div class="pl-top-h"><div><h3>Profile strength: ' + (p >= 100 ? 'complete' : p >= 75 ? 'strong' : p >= 45 ? 'good start' : 'just getting going') + '</h3><p>' + n + ' of ' + all + ' steps finished</p></div><strong>' + p + '%</strong></div>'
      + '<div class="lp-bar" role="img" aria-label="Profile ' + p + ' percent complete"><i style="width:' + p + '%"></i></div>'
      + '<div class="pl-top-a">' + (nx ? '<button type="button" class="bpx-btn" data-pl="step" data-i="' + IDX[nx[0]] + '" data-one="1">Next: ' + nx[1] + '</button>' : '<button type="button" class="bpx-btn" data-pl="step" data-i="' + IDX.projects + '" data-one="1">Add a new project</button>')
      + (L && L.id && L.listed ? '<a class="bpx-btn ghost" href="/?id=' + encodeURIComponent(L.id) + '" target="_blank" rel="noopener">Open my page</a>' : '') + '<button type="button" class="bpx-btn ghost pl-eye" data-pl="eye">Preview</button></div></div>'
      + '<div class="pl-card pl-rows">' + STEPS.map(function (x, i) {
        var k = x[0], ok = k === 'check' ? st && st[0] === 'ok' : done(s, k);
        return '<button type="button" class="pl-row" data-pl="step" data-i="' + i + '" data-one="1"><span class="pl-num' + (ok ? ' ok' : '') + '">' + (ok ? '<span class="ms">check</span>' : i + 1) + '</span><span class="pl-row-t"><b>' + (k === 'check' ? 'Visibility' : x[1]) + '</b><small>' + esc(k === 'check' ? (st ? st[1] + (st[0] === 'bad' ? '. Tap to see why' : st[0] ? ' on Find a Pro' : ' from homeowners') : 'Show or hide your page') : s[k][2]) + '</small></span><span class="ms pl-go">chevron_right</span></button>';
      }).join('') + '</div>'
      + (lic() ? '<div class="pl-card pl-grow"><h3>Bring homeowners to your page</h3><p>Rated 4.0 stars or more on BuilderPro? You’ve earned a badge for your website. It shows your rating and links to your page.</p><div class="pl-top-a">'
        + '<a class="bpx-btn" href="/contractors-badge.html?lic=' + encodeURIComponent(lic()) + '" target="_blank" rel="noopener">Get my badge</a>'
        + (L && L.id && L.listed ? '<button type="button" class="bpx-btn ghost" data-pl="sharepage" data-u="/?id=' + encodeURIComponent(L.id) + '">Share my page</button>' : '') + '</div></div>' : '')
      + (window.bpListPreview ? bpListPreview.stats() : '') + '<button type="button" class="pl-x pl-again" data-pl="again">Go through all the steps again</button>');
  }
  function chips() {
    var h = $('pl-svcs'); if (!h) return; var a = svcs(), low = a.map(function (x) { return x.toLowerCase(); }), t = val('set-ctrade'), al = ALIAS.filter(function (x) { return x[0].test(t); })[0];
    h.innerHTML = a.map(function (x, i) { return '<button type="button" data-pl="unsvc" data-i="' + i + '" aria-label="Remove ' + esc(x) + '">' + esc(x) + '<span class="ms">close</span></button>'; }).join('');
    var g = (al ? SUG[al[1]] : []).filter(function (x) { return low.indexOf(x.toLowerCase()) < 0; });
    $('pl-sug').innerHTML = g.length ? '<small>Tap to add</small>' + g.map(function (x) { return '<button type="button" data-pl="addsvc" data-v="' + esc(x) + '"><span class="ms">add</span>' + esc(x) + '</button>'; }).join('') : '';
  }
  function setSvcs(a) { var e = $('set-csvc'); e.value = a.join(', '); chips(); sync(true); }
  function addSvc(v) { var a = svcs(), low = a.map(function (x) { return x.toLowerCase(); }); String(v || '').split(/[,;\n]+/).forEach(function (x) { x = x.trim(); if (x && low.indexOf(x.toLowerCase()) < 0 && a.length < 20) { a.push(x); low.push(x.toLowerCase()); } }); setSvcs(a); }
  function tags(d) {
    var h = $('pl-tags'); if (!h) return; if (val('set-ctag') || !d.trade) { h.innerHTML = ''; return; }
    var a = [d.trade + (d.city ? ' in ' + d.city + ' and nearby' : ' near you'), d.services.length > 1 ? d.services.slice(0, 2).join(' and ').toLowerCase().replace(/^./, function (m) { return m.toUpperCase(); }) : '', 'Clear quotes and clean job sites'].filter(Boolean);
    h.innerHTML = '<small>Or start from one of these</small>' + a.map(function (x) { return '<button type="button" data-pl="tag" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join('');
  }
  function from(d) {
    var h = $('pl-from'); if (!h) return; var have = window.BPPHOTOS || [], a = [];
    d.projects.forEach(function (x) { x.photos.forEach(function (u) { if (have.indexOf(u) < 0 && a.indexOf(u) < 0) a.push(u); }); });
    S.from = a; put(h, a.length && have.length < 1 ? '<div class="pl-f"><label>From your projects</label><p>Tap one to use it here.' + (have.length ? '' : ' Until you pick, we use the first photo of each project.') + '</p><div class="pl-strip">' + a.slice(0, 12).map(function (u, i) { return '<button type="button" data-pl="use" data-i="' + i + '" aria-label="Use this photo"><img src="' + esc(window.bpPic ? bpPic(u) : u) + '" alt="" decoding="async"></button>'; }).join('') + '</div></div>' : '');
  }
  function todo(d) {
    var h = $('pl-todo'); if (!h) return; var s = score(d), o = STEPS.filter(function (x) { return s[x[0]] && !done(s, x[0]); });
    h.innerHTML = o.length ? '<div class="pl-left"><b>You can finish now and add these later</b>' + o.map(function (x) { return '<button type="button" class="pl-row" data-pl="step" data-i="' + IDX[x[0]] + '"><span class="pl-num">' + (IDX[x[0]] + 1) + '</span><span class="pl-row-t"><b>' + x[1] + '</b><small>' + esc(s[x[0]][2]) + '</small></span><span class="ms pl-go">chevron_right</span></button>'; }).join('') + '</div>' : '<p class="pl-good"><span class="ms">check_circle</span>Every step is done.</p>';
  }
  function count() { document.querySelectorAll('#pl .pl-n').forEach(function (e) { e.textContent = String(($(e.getAttribute('data-n')) || {}).value || '').length + ' of ' + e.getAttribute('data-max'); }); }
  /* everything that follows what was typed; pv = the preview too */
  function sync(pv) {
    if (!$('pl')) return; var d = D(), k = S.view === 'step' ? STEPS[S.i][0] : '';
    if (k === 'story') { count(); tags(d); } if (k === 'photos') from(d); if (k === 'check') todo(d);
    if (S.view === 'hub') hub(d); else bar(d); if (pv && window.bpListPreview) bpListPreview.draw();
  }

  /* ---- moving around ---- */
  function show(view, i, o) {
    var root = $('pl'); if (!root) return; o = o || {};
    S.view = view; if (view === 'step') { S.i = i; S.one = !!o.one; }
    root.className = 'pl ' + (view === 'hub' ? 'is-hub' : 'is-step is-' + STEPS[S.i][0]);
    var sec = $('set-sec-listing'); if (sec) sec.classList.toggle('pl-in-step', view === 'step');
    $('pl-hub').hidden = view !== 'hub';
    STEPS.forEach(function (x, k) { var e = $('pl-' + x[0]); e.hidden = !(view === 'step' && k === S.i); });
    var k = view === 'step' ? STEPS[S.i][0] : '';
    if (window.bpListPreview) bpListPreview.focus(k ? Object.keys(WHERE).filter(function (f) { return WHERE[f][0] === k; }) : [], k === 'basics' || k === 'services' ? 'card' : 'full');
    if (k === 'services') chips();
    if (k === 'projects' && window.bpPortfolio) bpPortfolio.draw();
    if (k === 'trust' && window.bpCaLicStatus) bpCaLicStatus();
    if (k === 'check' && window.bpListingStatus) bpListingStatus();
    sync();
    var el = view === 'hub' ? $('pl-hub') : $('pl-' + k);
    STEPS.forEach(function (x) { $('pl-' + x[0]).classList.remove('pl-rise'); }); $('pl-hub').classList.remove('pl-rise');
    requestAnimationFrame(function () { el.classList.add('pl-rise'); });
    if (!o.quiet) { var b = root.getBoundingClientRect().top; if (b < 0 || b > 300) try { root.scrollIntoView({ block: 'start' }); } catch (e) {} var t = el.querySelector('h3'); if (t && !o.focus) { t.setAttribute('tabindex', '-1'); try { t.focus({ preventScroll: true }); } catch (e) {} } }
    if (o.focus) setTimeout(function () { var f = $(o.focus); if (f) { try { f.focus({ preventScroll: true }); f.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} } }, 60);
  }
  function note(t) { S.msg = t; var e = $('pl-saved'); if (e) e.textContent = t; }
  /* saves everything typed so far. false: something typed can't be saved, so stay here */
  function save() {
    if (!window.bpSettingsSave) return true;
    var n = ++S.n, r = bpSettingsSave(); if (r === false) return false; S.typed = false;
    note('Saving…');
    Promise.resolve(r).then(function (ok) {
      if (n !== S.n) return; note(ok === false ? 'Saved on this device' : 'Saved'); if (window.bpListPreview) bpListPreview.refresh();
      if (S.view === 'step' && STEPS[S.i][0] === 'check' && window.bpListingStatus) bpListingStatus();
    });
    return true;
  }
  function okStep() {
    if (STEPS[S.i][0] === 'services' && val('pl-svcin')) { addSvc(val('pl-svcin')); $('pl-svcin').value = ''; }
    if (STEPS[S.i][0] !== 'basics' || val('pl-name')) return true;
    var f = $('pl-name'); f.setAttribute('aria-invalid', 'true'); f.focus(); if (window.bpToast) bpToast('Add your business name first.', 'error'); return false;
  }
  function eye(on) { var r = $('pl'); on = on == null ? !r.classList.contains('see') : on; r.classList.toggle('see', on); if (on) { r.scrollIntoView({ block: 'start' }); if (window.bpListPreview) bpListPreview.draw(); } }
  var ACT = {
    next: function () { if (okStep() && save()) show('step', Math.min(S.i + 1, STEPS.length - 1)); },
    back: function () { if (save()) show('step', Math.max(0, S.i - 1)); },
    one: function () { if (okStep() && save()) show('hub'); },
    exit: function () { if (okStep() && save()) show('hub'); },
    finish: function () { window.BPPROSET = S.set = true; if (!save()) return; show('hub'); if (window.bpToast) bpToast('Your profile is saved'); },
    again: function () { show('step', 0); },
    sharepage: function (b) {
      var u = location.origin + b.getAttribute('data-u') + '&utm_source=proshare', say = function (m) { if (window.bpToast) bpToast(m); };
      if (navigator.share) { navigator.share({ title: 'My page on BuilderPro', url: u }).catch(function () {}); return; }
      try { navigator.clipboard.writeText(u).then(function () { say('Link copied'); }, function () { say(u); }); } catch (e) { say(u); }
    },
    step: function (b) { if (S.view === 'step' && !(okStep() && save())) return; show('step', +b.getAttribute('data-i'), { one: S.view === 'hub' || (S.one && !!b.closest('#pl-bar')) }); },
    eye: function () { eye(); },
    svc: function () { var e = $('pl-svcin'); if (e.value.trim()) { addSvc(e.value); e.value = ''; } e.focus(); },
    addsvc: function (b) { addSvc(b.getAttribute('data-v')); },
    unsvc: function (b) { var a = svcs(); a.splice(+b.getAttribute('data-i'), 1); setSvcs(a); },
    tag: function (b) { var e = $('set-ctag'); e.value = b.getAttribute('data-v'); sync(true); e.focus(); },
    use: function (b) { if ((window.BPPHOTOS || []).length >= 1) return; BPPHOTOS.push(S.from[+b.getAttribute('data-i')]); if (window.bpListPhotosDraw) bpListPhotosDraw(); photos(); },
    logorm: function () { if (window.bpLogoRemove) bpLogoRemove(); photos(); }
  };
  function photos() { sync(true); save(); }
  /* the logo: picked here, shown next to the name on the public page (owner, 2026-12-29) */
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || t.id !== 'set-logofile' || !t.closest('#pl')) return; var f = t.files && t.files[0], m = $('pl-logo-m'); if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 1200000) { if (m) m.textContent = 'Pick a PNG or JPG under 1 MB.'; t.value = ''; return; }
    var r = new FileReader(); r.onload = function () { if (window.bpLogoSet) bpLogoSet(String(r.result)); if (m) m.textContent = 'Logo added.'; photos(); }; r.readAsDataURL(f);
  });
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('#pl [data-pl]'); if (b && ACT[b.getAttribute('data-pl')]) { e.preventDefault(); S.moved = true; ACT[b.getAttribute('data-pl')](b); } });
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t || !t.closest || !t.closest('#pl')) return; S.typed = true;
    var m = t.getAttribute('data-m'); if (m && $(m)) { $(m).value = t.value; t.removeAttribute('aria-invalid'); }
    if (t.id !== 'pl-svcin') { clearTimeout(S.t); S.t = setTimeout(function () { sync(true); }, 140); }
  });
  document.addEventListener('change', function (e) { if (e.target && e.target.id === 'set-clisted' && $('pl')) { sync(true); save(); } });
  document.addEventListener('keydown', function (e) { if (e.target && e.target.id === 'pl-svcin' && (e.key === 'Enter' || e.key === ',')) { e.preventDefault(); ACT.svc(); } });

  /* the boxes in Business profile are the real ones: read them again whenever this page opens */
  function pull() { document.querySelectorAll('#pl [data-m]').forEach(function (e) { var o = $(e.getAttribute('data-m')); if (o && e !== document.activeElement) e.value = o.value; }); }
  function start() {
    pull(); S.typed = false;
    var d = D(), s = score(d);
    /* drawn again while they were on it: the same step, not the start (2026-12-25) */
    if (S.moved && Date.now() - (window.__bpRedraw || 0) < 2500) { show(S.view, S.i, { quiet: true, one: S.one }); return; }
    /* anyone who already filled in most of it goes to the overview; everyone else starts with the first open step */
    if (S.set || pts(s) >= 45) { S.set = true; show('hub', 0, { quiet: true }); } else { var n = next(s); show('step', n ? IDX[n[0]] : 0, { quiet: true }); }
    if (window.bpListPreview) bpListPreview.refresh();
  }
  window.bpPro = { sync: sync, photos: photos, save: save, busy: function () { var r = $('pl'); return !!(S.typed && r && r.getClientRects().length); }, go: function (f) { var w = WHERE[f]; if (!w) return; eye(false); if (S.view === 'step' && !save()) return; show('step', IDX[w[0]], { one: S.view === 'hub' || S.one, focus: w[1] }); } };
  var T = 0, was = null, vis = false;
  try { new MutationObserver(function () { if (!T) T = requestAnimationFrame(function () { T = 0; var r = $('pl'), sc = r && r.closest('.st-sec'), on = !!(sc && sc.style.display !== 'none'); if (r && (r !== was)) { was = r; vis = on; start(); } else if (r && on && !vis) { vis = true; pull(); sync(true); } else if (!on) vis = false; }); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] }); } catch (e) {}
})();
