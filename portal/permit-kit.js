/* ==================================================================
   Permit help (2026-11-29), at the top of every job's Permits tab.

   1. Checklist: pick the city and the kind of work and see the papers a
      building department usually asks for. What BuilderPro already has
      (the license and insurance in Settings, the job's value and scope,
      photos, plans) is ticked on its own; the rest you tick as you get it.
      Saved on the job as job.permitKit = {city, kind, checks:{key:true}}.
   2. Permit packet: one printable cover sheet with the job, the owner,
      your company, license and insurance, the scope and value, and where
      the checklist stands, ready to print or save as a PDF.
   3. Fill the city's form: open the city's fillable PDF; BuilderPro reads
      its boxes, the permit-fill function suggests what goes in each one
      from this job and your company (AI), you check every box, then
      download the filled form. Nothing is sent to the city from here.
      Signatures and anything it does not know are left blank.

   Every city differs, so the checklist is a starting point, and the
   panel says so with a link to the city's own permit page.
   ================================================================== */
(function () {
  'use strict';
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var money = function (n) { return window.bpMoneyFmt ? bpMoneyFmt(n) : '$' + Math.round(+n || 0).toLocaleString(); };
  function job(id) { return (window.bpJobsGet ? bpJobsGet() : []).filter(function (x) { return x.id === (id || window._bpProjId); })[0]; }
  function save() { try { bpJobsSet(bpJobsGet()); } catch (e) {} }
  function settings() { try { return bpSettingsGet() || {}; } catch (e) { return {}; } }
  function lic(rx) { var L = settings().licenses; return (Array.isArray(L) ? L : []).filter(function (l) { return rx.test(l.type || ''); })[0] || null; }
  function md(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[2] + '/' + m[3] + '/' + m[1] : String(iso || ''); }
  function today() { var d = new Date(); return (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear(); }

  /* ------------------------------------------------------------ kinds --- */
  var KINDS = [
    ['roof', 'Roofing (re-roof or repair)', /roof|shingle|tile|tpo|metal roof|gutter/],
    ['elec', 'Electrical', /electric|panel|wiring|ev charger|generator|lighting/],
    ['plumb', 'Plumbing', /plumb|water heater|repipe|sewer|drain|gas line/],
    ['hvac', 'HVAC / mechanical', /hvac|furnace|air condition|\bac\b|heat pump|duct|mini.?split/],
    ['remodel', 'Kitchen or bath remodel', /kitchen|bath|remodel|renovat/],
    ['addition', 'Addition or new building', /addition|adu|new build|garage conversion|new construction/],
    ['solar', 'Solar', /solar/],
    ['deck', 'Deck, fence or patio cover', /deck|fence|patio|pergola/],
    ['concrete', 'Concrete or driveway', /concrete|driveway|flatwork|sidewalk|paver/],
    ['demo', 'Demolition', /demo/],
    ['other', 'Something else', /./]
  ];
  function guessKind(j) {
    var t = String((j.title || '') + ' ' + (j.trade || '') + ' ' + ((settings().company || {}).trade || '')).toLowerCase();
    for (var i = 0; i < KINDS.length; i++) if (KINDS[i][2].test(t)) return KINDS[i][0];
    return 'other';
  }
  function guessCity(j) {
    var p = String(j.addr || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    return p.length >= 2 ? p[1] + (p[2] ? ', ' + p[2].replace(/\s*\d{5}(-\d{4})?$/, '') : '') : '';
  }

  /* ---------------------------------------------------------- checklist --- */
  /* each item: [key, label, hint, auto(j) -> true when BuilderPro already has it] */
  function has(a) { return Array.isArray(a) && a.length > 0; }
  var COMMON = [
    ['app', 'The city\'s permit application', 'Use "Fill the city\'s form" below to fill it from this job.'],
    ['owner', 'Property owner\'s name and the job address', '', function (j) { return !!(j.name && j.addr); }],
    ['scope', 'Scope of work and job value', 'Most cities base the fee on the value.', function (j) { return !!(j.title && +j.estimate > 0); }],
    ['lic', 'Your contractor license', '', function () { return !!lic(/license/i); }],
    ['gl', 'General liability insurance certificate', '', function () { return !!lic(/liability/i); }],
    ['wc', 'Workers\' comp certificate (or exemption form)', '', function () { return !!lic(/workers/i); }],
    ['auth', 'Owner authorization letter', 'Some cities want the owner to OK a contractor pulling the permit.']
  ];
  var BY_KIND = {
    roof: [['spec', 'Roofing product spec sheet (manufacturer, material, color)', ''], ['plan', 'Roof plan or sketch: squares, pitch, layers', '', function (j) { return has(j.blueprints); }],
      ['energy', 'Energy / cool-roof compliance form, if your state requires it', 'California calls it Title 24.'], ['photos', 'Photos of the existing roof', '', function (j) { return has(j.photos); }]],
    elec: [['load', 'Service size and load calculation', ''], ['oneline', 'Single-line diagram or circuit list', ''], ['spec', 'Equipment spec sheets (panel, EV charger, generator)', '']],
    plumb: [['fixtures', 'Fixture list and where each one goes', ''], ['wh', 'Water heater specs (fuel, gallons, venting)', ''], ['iso', 'Riser or isometric drawing for new lines', '']],
    hvac: [['spec', 'Equipment specs (model, BTU, efficiency rating)', ''], ['loadcalc', 'Load calculation (Manual J) if the size changes', ''], ['duct', 'Duct layout, if ducts are new or moved', '']],
    remodel: [['plan', 'Floor plan, existing and new', '', function (j) { return has(j.blueprints); }], ['mep', 'Electrical and plumbing changes marked on the plan', ''], ['struct', 'Structural notes if a wall moves', '']],
    addition: [['plans', 'Architectural plans (often stamped)', '', function (j) { return has(j.blueprints); }], ['calcs', 'Structural calculations', ''], ['site', 'Site plan with setbacks and property lines', ''], ['energy', 'Energy compliance', '']],
    solar: [['layout', 'Panel layout on a roof plan', '', function (j) { return has(j.blueprints); }], ['oneline', 'Electrical single-line diagram', ''], ['spec', 'Panel and inverter data sheets', ''], ['struct', 'Structural letter for the roof', '']],
    deck: [['site', 'Site plan with property lines and setbacks', ''], ['detail', 'Height, materials and footing details', '']],
    concrete: [['site', 'Site plan', ''], ['row', 'Street (right-of-way) permit if you touch the sidewalk or curb', '']],
    demo: [['util', 'Utility disconnect letters (gas, power, water)', ''], ['asb', 'Asbestos survey, if required', ''], ['site', 'Site plan', '']],
    other: [['plan', 'Plans or a sketch of the work', '', function (j) { return has(j.blueprints); }], ['photos', 'Photos of the area', '', function (j) { return has(j.photos); }]]
  };
  var EXTRA = [['hoa', 'HOA approval, if the home is in an HOA', '']];
  function items(j, kind) { return COMMON.concat(BY_KIND[kind] || BY_KIND.other, EXTRA); }
  function kit(j) {
    j.permitKit = j.permitKit || {};
    var k = j.permitKit;
    if (!k.kind) k.kind = guessKind(j);
    if (k.city == null) k.city = guessCity(j);
    k.checks = k.checks || {};
    return k;
  }
  function state(j) {
    var k = kit(j);
    return items(j, k.kind).map(function (it) {
      var auto = it[3] ? !!it[3](j) : false;
      return { key: it[0], label: it[1], hint: it[2], auto: auto, done: auto || !!k.checks[it[0]] };
    });
  }

  function panel(j) {
    var k = kit(j), st = state(j), done = st.filter(function (x) { return x.done; }).length;
    var q = encodeURIComponent((k.city || 'my city') + ' building permit application ' + (KINDS.filter(function (x) { return x[0] === k.kind; })[0] || [0, ''])[1]);
    return '<section class="pjs-sec pk" id="pk">'
      + '<div class="pk-h"><div><label class="pjs-h">Permit help</label><div class="bpx-mut pk-sub">What the building department usually asks for, a packet you can print, and the city\'s form filled from this job.</div></div>'
      + '<span class="pk-n"><b>' + done + '</b> of ' + st.length + ' ready</span></div>'
      + '<div class="pk-row"><label class="pk-f"><span>City or county</span><input id="pk-city" value="' + esc(k.city || '') + '" placeholder="e.g. Burbank, CA" onchange="bpPkSet(\'city\',this.value)"></label>'
      + '<label class="pk-f"><span>Kind of work</span><select id="pk-kind" onchange="bpPkSet(\'kind\',this.value)">'
      + KINDS.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === k.kind ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select></label></div>'
      + '<div class="pk-bar"><i style="width:' + Math.round(done / st.length * 100) + '%"></i></div>'
      + '<ul class="pk-list">' + st.map(function (x) {
        return '<li class="' + (x.done ? 'on' : '') + '"><label><input type="checkbox"' + (x.done ? ' checked' : '') + (x.auto ? ' disabled' : '') + ' onchange="bpPkCheck(\'' + x.key + '\',this.checked)">'
          + '<span><b>' + esc(x.label) + '</b>' + (x.auto ? '<em class="pk-auto">On file in BuilderPro</em>' : x.hint ? '<small>' + esc(x.hint) + '</small>' : '') + '</span></label></li>';
      }).join('') + '</ul>'
      + '<p class="pk-note"><span class="ms">info</span>Every city is different. Check the list against <a href="https://www.google.com/search?q=' + q + '" target="_blank" rel="noopener">' + esc(k.city || 'your city') + '\'s permit page</a> before you apply.</p>'
      + '<div class="pk-acts"><button type="button" class="pm-btn" onclick="bpPkPacket()"><span class="ms">picture_as_pdf</span>Make permit packet</button>'
      + '<button type="button" class="pm-btn ghost" onclick="bpPkFill()"><span class="ms">auto_fix_high</span>Get & fill the city\'s form</button></div>'
      + '</section>';
  }
  window.bpPkSet = function (k, v) { var j = job(); if (!j) return; kit(j)[k] = String(v || '').trim(); save(); if (window.bpPermitsRender) bpPermitsRender(j); };
  window.bpPkCheck = function (key, on) { var j = job(); if (!j) return; var k = kit(j); if (on) k.checks[key] = true; else delete k.checks[key]; save(); if (window.bpPermitsRender) bpPermitsRender(j); };

  /* put the panel under the license strip every time the Permits tab draws */
  function hook() {
    var r = window.bpPermitsRender; if (typeof r !== 'function' || r._pk) return false;
    var w = function (j) {
      var out = r.apply(this, arguments);
      try {
        var jj = j || job(), el = document.getElementById('bpx-pj-permits');
        if (el && jj && !document.getElementById('pk')) {
          var lsec = el.querySelector('.pm-licsec'), tmp = document.createElement('div'); tmp.innerHTML = panel(jj);
          if (lsec && lsec.nextSibling) el.insertBefore(tmp.firstChild, lsec.nextSibling); else el.appendChild(tmp.firstChild);
        }
        /* Add permit scrolls down to the form, past the panel: keep a way back to it on the form itself */
        var fm = el && document.getElementById('pm-form');
        if (fm && jj && !fm.querySelector('.pk-jump')) {
          var st = state(jj), dn = st.filter(function (x) { return x.done; }).length, b = document.createElement('button');
          b.type = 'button'; b.className = 'pk-jump';
          b.innerHTML = '<span class="ms">checklist</span><span><b>Permit help</b><small>' + dn + ' of ' + st.length + ' ready · checklist, packet, fill the city\'s form</small></span><span class="ms">arrow_upward</span>';
          b.onclick = function () { var p = document.getElementById('pk'); if (p) p.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
          fm.insertBefore(b, fm.firstChild);
        }
      } catch (e) {}
      return out;
    };
    w._pk = 1; window.bpPermitsRender = w; return true;
  }
  if (!hook()) { var n = 0, t = setInterval(function () { if (hook() || ++n > 60) clearInterval(t); }, 250); }

  /* ------------------------------------------------------------- facts --- */
  /* what BuilderPro knows, in plain words; the packet prints it and the form filler maps it */
  function facts(j) {
    var s = settings(), c = s.company || {}, o = s.owner || {}, L = lic(/license/i), G = lic(/liability/i), W = lic(/workers/i), k = kit(j);
    var parts = String(j.addr || '').split(',').map(function (x) { return x.trim(); });
    var sz = String(parts[2] || '').match(/^([A-Za-z .]+?)\s*(\d{5}(?:-\d{4})?)?$/) || [];
    var dates = ((j.sched && j.sched.dates) || []).slice().sort();
    var ca = String(c.address || '').split(',').map(function (x) { return x.trim(); }), cz = String(ca[2] || '').match(/^([A-Za-z .]+?)\s*(\d{5}(?:-\d{4})?)?$/) || [];
    return {
      'Today\'s date': today(),
      'Job address (street)': parts[0] || '', 'Job city': parts[1] || '', 'Job state': (sz[1] || '').trim(), 'Job ZIP': sz[2] || '',
      'Job address (full)': j.addr || '',
      'Property owner name': String(j.name || '').replace(/\s*\((sample|test)\)\s*/gi, ' ').trim(),
      'Property owner phone': j.phone || '', 'Property owner email': j.email || '',
      'Kind of work': (KINDS.filter(function (x) { return x[0] === k.kind; })[0] || [0, ''])[1],
      'Description of work': [j.title, j.scope, j.notes].filter(Boolean).join('. ').slice(0, 600),
      'Job value (valuation)': +j.estimate > 0 ? String(Math.round(+j.estimate)) : '',
      'Start date': md(dates[0] || ''), 'Finish date': md(dates[dates.length - 1] || ''),
      'Property owner mailing address': j.addr || '',
      'Contractor company name': c.name || '', 'Contractor address': c.address || '', 'Contractor street': ca[0] || '', 'Contractor city': ca[1] || '', 'Contractor state': (cz[1] || '').trim(), 'Contractor ZIP': cz[2] || '',
      'Contractor phone': c.phone || '', 'Contractor email': c.email || '',
      'Applicant': 'The contractor (' + (c.name || 'the company') + ')',
      'Contractor contact person': o.name || '',
      'Contractor license number': L ? L.number || '' : (c.license || ''), 'Contractor license class': L ? L.cls || '' : '', 'Contractor license state': L ? L.state || '' : '',
      'Contractor license expires': md(L ? L.expires || '' : ''),
      'Liability insurance policy number': G ? G.number || '' : '', 'Liability insurance expires': md(G ? G.expires || '' : ''),
      'Workers comp policy number': W ? W.number || '' : '', 'Workers comp expires': md(W ? W.expires || '' : ''),
      'Permit city or county': k.city || ''
    };
  }
  window.bpPkFacts = function (id) { var j = job(id); return j ? facts(j) : {}; };

  /* ------------------------------------------------------------ packet --- */
  window.bpPkPacket = function () {
    var j = job(); if (!j) return;
    var f = facts(j), st = state(j), s = settings(), c = s.company || {};
    var row = function (a, b) { return b ? '<tr><th>' + esc(a) + '</th><td>' + esc(b) + '</td></tr>' : ''; };
    var blk = function (title, rows) { return rows ? '<h2>' + title + '</h2><table>' + rows + '</table>' : ''; };
    var docs = (settings().licenses || []).filter(function (l) { return l.doc && l.doc.d && /^data:image|^https?:/.test(l.doc.d) && /image/.test(l.doc.t || 'image'); });
    var html = '<!doctype html><html><head><meta charset="utf-8"><title>Permit packet · ' + esc(f['Job address (street)'] || j.name || 'Job') + '</title><style>'
      + '@page{size:letter;margin:.6in}body{font:12.5px/1.5 Georgia,"Times New Roman",serif;color:#111;margin:0}'
      + 'h1{font:700 20px/1.2 Arial,sans-serif;margin:0 0 2px;letter-spacing:-.01em}.sub{color:#555;margin:0 0 16px;font:12px Arial,sans-serif}'
      + 'h2{font:700 12px Arial,sans-serif;text-transform:uppercase;letter-spacing:.06em;margin:18px 0 6px;color:#001530;border-bottom:2px solid #001530;padding-bottom:3px}'
      + 'table{width:100%;border-collapse:collapse}th{width:38%;text-align:left;font:600 11.5px Arial,sans-serif;color:#444;padding:5px 8px 5px 0;vertical-align:top;border-bottom:1px solid #ddd}td{padding:5px 0;border-bottom:1px solid #ddd}'
      + 'ul{list-style:none;padding:0;margin:0}li{padding:4px 0;border-bottom:1px solid #eee}li b{display:inline-block;width:18px}'
      + '.sig{display:flex;gap:40px;margin-top:28px}.sig div{flex:1;border-top:1px solid #111;padding-top:4px;font:11px Arial,sans-serif;color:#444}'
      + '.att{page-break-before:always}.att img{max-width:100%;max-height:8.5in;display:block;margin:10px 0}.note{font:11px Arial,sans-serif;color:#666;margin-top:16px}'
      + '</style></head><body>'
      + '<h1>Permit application packet</h1><p class="sub">' + esc(f['Kind of work']) + ' · ' + esc(f['Permit city or county'] || 'Building department') + ' · prepared ' + esc(f['Today\'s date']) + '</p>'
      + blk('Job', row('Address', f['Job address (full)']) + row('Work', f['Description of work']) + row('Job value', f['Job value (valuation)'] ? money(f['Job value (valuation)']) : '') + row('Planned dates', [f['Start date'], f['Finish date']].filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(' to ')))
      + blk('Property owner', row('Name', f['Property owner name']) + row('Phone', f['Property owner phone']) + row('Email', f['Property owner email']))
      + blk('Contractor', row('Company', f['Contractor company name']) + row('Contact', f['Contractor contact person']) + row('Address', f['Contractor address']) + row('Phone', f['Contractor phone']) + row('Email', f['Contractor email'])
        + row('License', [f['Contractor license state'], f['Contractor license class'], f['Contractor license number'] ? '#' + f['Contractor license number'] : ''].filter(Boolean).join(' ') + (f['Contractor license expires'] ? ' (expires ' + f['Contractor license expires'] + ')' : ''))
        + row('Liability insurance', f['Liability insurance policy number'] ? 'Policy ' + f['Liability insurance policy number'] + (f['Liability insurance expires'] ? ', expires ' + f['Liability insurance expires'] : '') : '')
        + row('Workers\' comp', f['Workers comp policy number'] ? 'Policy ' + f['Workers comp policy number'] + (f['Workers comp expires'] ? ', expires ' + f['Workers comp expires'] : '') : ''))
      + '<h2>What\'s included</h2><ul>' + st.map(function (x) { return '<li><b>' + (x.done ? '&#9745;' : '&#9744;') + '</b>' + esc(x.label) + '</li>'; }).join('') + '</ul>'
      + '<div class="sig"><div>Contractor signature and date</div><div>Property owner signature and date</div></div>'
      + '<p class="note">Prepared with BuilderPro. Attach the city\'s application form and the documents ticked above.</p>'
      + docs.map(function (l) { return '<div class="att"><h2>' + esc(l.type || 'Document') + '</h2><img src="' + esc(l.doc.d) + '" alt=""></div>'; }).join('')
      + '<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>';
    var w = window.open('', '_blank');
    if (!w) { if (window.bpToast) bpToast('Allow pop-ups for BuilderPro to open the packet.', 'error'); return; }
    w.document.open(); w.document.write(html); w.document.close();
  };

  /* --------------------------------------------------- fill the form --- */
  var PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
  function loadLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = PDFLIB; s.onload = function () { ok(window.PDFLib); }; s.onerror = function () { bad(new Error('Couldn’t load the PDF reader.')); }; document.head.appendChild(s); });
  }
  var F = null, Out = null; /* F: {name, bytes, fields:[{name,kind,options}], values:{}}; Out: the filled file, ready to save */
  /* Opens on top of the job window (not in place of it), so closing it goes back to the job.
     The file picker is a <label> around the input: on iPad and iPhone Safari a tap on a label
     opens the picker every time, where a script's click on a hidden input can do nothing. */
  function pkfClose() { var o = document.getElementById('pkf-ov'); if (o) o.remove(); }
  window.bpPkFillClose = pkfClose;
  window.bpPkFill = function () {
    F = null; Out = null; pkfClose();
    var j = job(), k = j ? kit(j) : {}, city = k.city || 'your city';
    var body = '<div class="pkf" id="pkf"><button type="button" class="pkf-x" onclick="bpPkFillClose()" aria-label="Close"><span class="ms">close</span></button>'
      + '<h3>Fill the city\'s form</h3>'
      + '<div id="pkf-find" class="pkf-find"></div>'
      + '<div class="pkf-own"><span>Have the form already?</span>'
      + '<label class="pm-btn ghost pkf-pick"><span class="ms">upload_file</span>Open a PDF'
      + '<input type="file" id="pkf-file" accept="application/pdf,.pdf" onchange="bpPkFillPick(event)"></label></div>'
      + '<div class="pkf-msg" id="pkf-msg" role="status"></div><div id="pkf-body"></div></div>';
    var host = document.getElementById('bpx') || document.body, o = document.createElement('div');
    o.className = 'bpx-modal pkf-ov'; o.id = 'pkf-ov';
    o.innerHTML = '<div class="bpx-modalcard">' + body + '</div>';
    o.addEventListener('click', function (e) { if (e.target === o) pkfClose(); });
    host.appendChild(o);
    findForm(j);
  };

  /* ------------------------------------------- find the city's form --- */
  /* permit-form looks the city up in BuilderPro's shared library of city forms (or searches
     the city's site once) and sends the PDF back, so the contractor never has to hunt for it */
  var Found = null;
  function kindName(k) { return ((KINDS.filter(function (x) { return x[0] === k; })[0]) || [0, 'this work'])[1]; }
  function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
  function monthYear(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); }
  function findForm(j) {
    var box = document.getElementById('pkf-find'); if (!box) return;
    Found = null;
    var k = j ? kit(j) : {}, city = (k.city || '').split(',')[0].trim();
    var gq = 'https://www.google.com/search?q=' + encodeURIComponent((city || 'my city') + ' building permit application pdf');
    var manual = function (lead) {
      box.innerHTML = '<div class="pkf-card"><span class="ms">travel_explore</span><div><b>' + lead + '</b>'
        + '<small>Download the permit application from the city\'s website, then open it below.</small></div></div>'
        + '<div class="pkf-acts2"><a class="pm-btn" href="' + gq + '" target="_blank" rel="noopener"><span class="ms">open_in_new</span>Find ' + esc(city || 'the city') + '\'s form</a></div>';
    };
    if (!city) { manual('Add the job\'s city in Permit help and BuilderPro finds its form for you.'); return; }
    var api = window.bpAuthApi, url = (window.BP_URL || '') + '/functions/v1/permit-form';
    if (!api) { manual('Sign in to find ' + esc(city) + '\'s form automatically.'); return; }
    busy('Finding ' + city + '\'s permit form for ' + kindName(k.kind).replace(/\s*\(.*\)$/, '').toLowerCase(), 20, box);
    Promise.resolve(api(url, { op: 'find', place: k.city, kind: k.kind, kindLabel: kindName(k.kind) })).then(function (d) {
      if (!document.getElementById('pkf-find')) return;
      clearInterval(busyT);
      d = d || {};
      var who = esc(d.issuer || city), meta = [d.issuer ? esc(d.issuer) : '', host(d.pdf_url || d.page_url) ? esc(host(d.pdf_url || d.page_url)) : '', d.checked_at ? 'checked ' + monthYear(d.checked_at) : ''].filter(Boolean).join(' · ');
      var note = d.note ? '<p class="pkf-note"><span class="ms">info</span>' + esc(d.note) + '</p>' : '';
      var portal = d.portal_url ? '<a class="pm-btn ghost" href="' + esc(d.portal_url) + '" target="_blank" rel="noopener"><span class="ms">language</span>Apply online</a>' : '';
      if (d.ok && d.status === 'found' && d.pdf_b64) {
        var bin = atob(d.pdf_b64), u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        var nm = (city + ' ' + (d.title || 'permit application')).replace(/[\\/:*?"<>|]+/g, ' ').trim();
        Found = { name: nm + '.pdf', bytes: u8.buffer };
        box.innerHTML = '<div class="pkf-card ok"><span class="ms">task</span><div><em>Found it</em><b>' + esc(d.title || 'Permit application') + '</b><small>' + meta + '</small></div></div>' + note
          + '<div class="pkf-acts2"><button type="button" class="pm-btn" onclick="bpPkUseFound()"><span class="ms">auto_fix_high</span>Fill this form</button>'
          + '<button type="button" class="pm-btn ghost" onclick="bpPkSaveBlank()"><span class="ms">download</span>Blank copy</button>' + portal + '</div>';
        return;
      }
      if (d.ok && d.status === 'page_only' && d.page_url) {
        box.innerHTML = '<div class="pkf-card"><span class="ms">public</span><div><b>' + who + ' keeps its forms on its own site</b><small>The city doesn\'t let apps download them. Open the page, save the ' + esc(kindName(k.kind).toLowerCase()) + ' application, then open it below.</small></div></div>' + note
          + '<div class="pkf-acts2"><a class="pm-btn" href="' + esc(d.page_url) + '" target="_blank" rel="noopener"><span class="ms">open_in_new</span>Open ' + esc(city) + '\'s forms page</a>' + portal + '</div>';
        return;
      }
      if (d.reason === 'busy') { manual('BuilderPro is busy looking up forms right now.'); return; }
      manual('BuilderPro couldn\'t find ' + esc(city) + '\'s form automatically.');
    }, function () { clearInterval(busyT); manual('Couldn\'t reach BuilderPro to find ' + esc(city) + '\'s form.'); });
  }
  window.bpPkUseFound = function () {
    if (!Found) return;
    var b0 = document.getElementById('pkf-body'); if (b0) b0.innerHTML = '';
    busy('Reading the form…', 0);
    readForm(Found.bytes.slice(0), Found.name).then(function () { var m = document.getElementById('pkf-msg'); if (m && m.scrollIntoView) m.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
  };
  window.bpPkSaveBlank = function () {
    if (!Found) return;
    var blob = new Blob([Found.bytes], { type: 'application/pdf' }), file = null;
    try { file = new File([blob], Found.name, { type: 'application/pdf' }); } catch (e) {}
    if (file && isTouch() && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: Found.name }).catch(function () {}); return; }
    saveBlob(blob, Found.name);
  };
  function isTouch() { return /iPad|iPhone|iPod|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); }
  function readBuf(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = function () { bad(new Error('Couldn’t open that file.')); }; r.readAsArrayBuffer(file); });
  }
  function say(t, bad) { clearInterval(busyT); var m = document.getElementById('pkf-msg'); if (m) { m.textContent = t || ''; m.className = 'pkf-msg' + (bad ? ' bad' : ''); } }
  /* a spinner with how long it usually takes and how long it has been, so nobody wonders if it froze */
  var busyT = null;
  function busy(t, est, el) {
    var m = el || document.getElementById('pkf-msg'); if (!m) return;
    clearInterval(busyT); var t0 = Date.now();
    if (!el) m.className = 'pkf-msg';
    m.innerHTML = '<div class="pkf-busy" role="status" aria-live="polite"><span class="pkf-spin"></span><div><b>' + esc(t) + '</b>'
      + (est ? '<small></small><span class="pkf-prog"><i></i></span>' : '') + '</div></div>';
    if (!est) return;
    var sm = m.querySelector('small'), bar = m.querySelector('.pkf-prog i');
    var tick = function () {
      if (!document.body.contains(sm)) { clearInterval(busyT); return; }
      var sec = Math.floor((Date.now() - t0) / 1000), left = est - sec;
      sm.textContent = (left > 3 ? 'About ' + (left > 60 ? Math.round(left / 60) + ' min' : (left > 10 ? Math.round(left / 5) * 5 : left) + ' seconds') + ' left' : 'Almost done, finishing up') + ' · ' + sec + 's';
      bar.style.width = Math.min(96, 100 * (1 - Math.exp(-2.2 * sec / est))) + '%';
    };
    tick(); busyT = setInterval(tick, 500);
  }
  window.bpPkFillPick = function (e) {
    var file = e.target.files && e.target.files[0]; try { e.target.value = ''; } catch (e0) {} if (!file) return;
    if (!/pdf/i.test(file.type || '') && !/\.pdf$/i.test(file.name || '')) { say('That isn\'t a PDF. Open the permit application the city gives as a PDF.', true); return; }
    var b0 = document.getElementById('pkf-body'); if (b0) b0.innerHTML = '';
    if (file.size > 15 * 1024 * 1024) { say('That PDF is over 15 MB. Use the city\'s application form on its own.', true); return; }
    busy('Reading the form…', 0);
    readBuf(file).then(function (buf) { return readForm(buf, file.name); }, function (err) { say((err && err.message) || 'Couldn’t open that file.', true); });
  };
  function readForm(buf, name) {
    return loadLib().then(function (L) { return L.PDFDocument.load(buf, { ignoreEncryption: true }).then(function (doc) { return { L: L, doc: doc, buf: buf }; }); })
    .then(function (x) {
      if (x.doc.isEncrypted) { say('The city locked this PDF, so its boxes can\'t be filled here. Print it and fill it by hand, or ask the city for an unlocked copy.', true); return; }
      var form = x.doc.getForm();
      try { if (form.hasXFA && form.hasXFA()) form.deleteXFA(); } catch (eX) {}
      var fl = form.getFields(), out = [];
      var L = x.L;   /* the library's code is minified, so types are checked with instanceof, not class names */
      var pages = x.doc.getPages();
      /* where the box sits: page number and [left, top, width, height] in percent, so the AI can read the label next to it */
      var spot = function (fd) {
        try {
          var w = fd.acroField.getWidgets()[0]; if (!w) return {};
          var r = w.getRectangle(), pref = w.P(), pi = -1;
          for (var i = 0; i < pages.length && pi < 0; i++) if (pref && pages[i].ref === pref) pi = i;
          if (pi < 0) for (var i2 = 0; i2 < pages.length && pi < 0; i2++) { var an = pages[i2].node.Annots && pages[i2].node.Annots(); if (an && an.asArray().some(function (a) { return a === w.dict || (x.doc.context.lookup(a) === w.dict); })) pi = i2; }
          var pg = pages[pi < 0 ? 0 : pi], sz = pg.getSize(), f = function (v) { return Math.round(v * 1000) / 10; };
          return { page: pi < 0 ? 0 : pi + 1, box: [f(r.x / sz.width), f((sz.height - r.y - r.height) / sz.height), f(r.width / sz.width), f(r.height / sz.height)] };
        } catch (e) { return {}; }
      };
      fl.forEach(function (fd) {
        var n = fd.getName(), kind = 'text', opts = [];
        if (fd instanceof L.PDFCheckBox) kind = 'checkbox';
        else if (fd instanceof L.PDFDropdown || fd instanceof L.PDFOptionList || fd instanceof L.PDFRadioGroup) { kind = 'choice'; try { opts = fd.getOptions(); } catch (e2) {} }
        else if (!(fd instanceof L.PDFTextField)) return;   /* signatures and buttons stay as they are */
        var at = spot(fd);
        out.push({ name: n, kind: kind, options: opts.slice(0, 40), page: at.page || 0, box: at.box || [] });
      });
      if (!out.length) { say('This form has no fill-in boxes, so BuilderPro can\'t type into it. Save a blank copy, print it and fill it by hand. The permit packet has every answer you need.', true); return; }
      F = { name: name, bytes: x.buf, fields: out.slice(0, 300), values: {}, pages: pages.length };
      return suggest();
    }).catch(function (err) { say((err && err.message) || 'Couldn’t read that PDF.', true); });
  }
  function suggest() {
    var j = job(); if (!j || !F) return;
    var api = window.bpAuthApi, url = (window.BP_URL || '') + '/functions/v1/permit-fill';
    if (!api) { say('Sign in to use this.', true); return; }
    var pdf = F.bytes.byteLength <= 6 * 1024 * 1024 ? toB64(F.bytes) : '';
    var est = Math.round(Math.min(90, Math.max(15, 12 + F.fields.length * 0.12 + (F.pages || 1) * 3 + (pdf ? 6 : 0))));
    busy('BuilderPro is reading the form and filling ' + F.fields.length + ' boxes', est);
    var mm = document.getElementById('pkf-msg'); if (mm && mm.scrollIntoView) mm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    var lock = document.querySelectorAll('#pkf-find button, .pkf-pick'); lock.forEach(function (b) { b.classList.add('pkf-off'); });
    var unlock = function () { lock.forEach(function (b) { b.classList.remove('pkf-off'); }); };
    var fx = facts(j);
    return Promise.resolve(api(url, { op: 'fill', form: F.name, fields: F.fields, facts: fx, pdf_b64: pdf })).then(function (d) {
      unlock();
      if (!d || !d.ok) { say((d && (d.reason || d.error)) || 'Couldn’t get suggestions. You can still fill the boxes yourself below.', true); review({}); return; }
      var n = Object.keys(d.values || {}).length;
      say('Filled ' + n + ' of ' + F.fields.length + ' boxes from this job. Blue ones were filled; check every box before you save.');
      review(d.values || {});
      gaps(fx);
    }, function () { unlock(); say('Couldn’t reach BuilderPro. You can still fill the boxes yourself below.', true); review({}); });
  }
  function toB64(buf) {
    var u8 = new Uint8Array(buf), s = '', C = 0x8000;
    for (var i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C));
    return btoa(s);
  }
  /* what's missing in Settings or on the job that would fill more boxes next time */
  function gaps(fx) {
    var want = [['Contractor license number', 'your license number (Settings → Licenses)'], ['Workers comp policy number', 'workers\' comp policy (Settings → Licenses)'],
      ['Contractor address', 'your company address (Settings → Company)'], ['Contractor phone', 'your company phone (Settings → Company)'],
      ['Contractor email', 'your company email (Settings → Company)'], ['Job value (valuation)', 'the job\'s price (an estimate on this job)'],
      ['Property owner phone', 'the owner\'s phone (this job\'s contact)']];
    var miss = want.filter(function (w) { return !fx[w[0]]; }).map(function (w) { return w[1]; });
    var b = document.getElementById('pkf-body'); if (!b || !miss.length) return;
    var d = document.createElement('p'); d.className = 'pkf-gap';
    d.innerHTML = '<span class="ms">lightbulb</span><span><b>Fill more boxes next time:</b> add ' + miss.map(esc).join(', ') + '.</span>';
    b.insertBefore(d, b.firstChild);
  }
  function review(vals) {
    F.values = vals;
    var h = '<div class="pkf-list">' + F.fields.map(function (fd, i) {
      var v = vals[fd.name] == null ? '' : String(vals[fd.name]), got = v !== '';
      var input = fd.kind === 'checkbox'
        ? '<input type="checkbox" data-i="' + i + '"' + (/^(true|yes|x|on|1)$/i.test(v) ? ' checked' : '') + '>'
        : fd.kind === 'choice' && fd.options.length
          ? '<select data-i="' + i + '"><option value=""></option>' + fd.options.map(function (o) { return '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>'
          : '<input data-i="' + i + '" value="' + esc(v) + '">';
      return '<label class="pkf-row' + (got ? ' got' : '') + '"><span>' + esc(fd.name) + '</span>' + input + '</label>';
    }).join('') + '</div>'
      + '<div class="pkf-acts"><button type="button" class="pm-btn ghost" onclick="bpPkFillClose()">Cancel</button><button type="button" class="pm-btn" id="pkf-dl" onclick="bpPkFillDownload()"><span class="ms">download</span>Save filled form</button></div>';
    var b = document.getElementById('pkf-body'); if (b) b.innerHTML = h;
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }
  window.bpPkFillDownload = function () {
    if (!F) return;
    var vals = {};
    document.querySelectorAll('#pkf-body [data-i]').forEach(function (el) { var fd = F.fields[+el.getAttribute('data-i')]; vals[fd.name] = el.type === 'checkbox' ? el.checked : el.value; });
    var Lib = null;
    loadLib().then(function (L) { Lib = L; return L.PDFDocument.load(F.bytes, { ignoreEncryption: true }); }).then(function (doc) {
      var form = doc.getForm();
      try { if (form.hasXFA && form.hasXFA()) form.deleteXFA(); } catch (eX) {}   /* so readers show the filled boxes, not the old XFA copy */
      F.fields.forEach(function (fd) {
        var v = vals[fd.name]; if (v === '' || v == null) return;
        try {
          var x = form.getField(fd.name);
          if (x instanceof Lib.PDFCheckBox) { if (v === true || /^(true|yes|on|x|1)$/i.test(String(v))) x.check(); else x.uncheck(); }
          else if (x instanceof Lib.PDFDropdown || x instanceof Lib.PDFOptionList || x instanceof Lib.PDFRadioGroup) x.select(String(v));
          else if (x instanceof Lib.PDFTextField) x.setText(String(v));
        } catch (e) {}
      });
      return doc.save();
    }).then(function (bytes) {
      var name = F.name.replace(/\.pdf$/i, '') + ' (filled).pdf';
      Out = { name: name, blob: new Blob([bytes], { type: 'application/pdf' }) };
      var j = job(); if (j) { kit(j).checks.app = true; save(); }
      var file = null; try { file = new File([Out.blob], name, { type: 'application/pdf' }); } catch (eF) {}
      var touch = isTouch();
      if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
        /* the share sheet needs a fresh tap, so the button turns into "Save to Files" */
        Out.file = file;
        var btn = document.getElementById('pkf-dl');
        if (btn) { btn.innerHTML = '<span class="ms">ios_share</span>Save to Files or send'; btn.onclick = function () { navigator.share({ files: [Out.file], title: name }).catch(function () {}); }; }
        say('Ready. Tap "Save to Files or send", then sign it where the city asks and submit it with the packet.');
        return;
      }
      saveBlob(Out.blob, name);
      say('Saved to your downloads. Sign it where the city asks, then submit it with the packet.');
    }).catch(function (err) { say((err && err.message) || 'Couldn’t fill that PDF.', true); });
  };
})();
