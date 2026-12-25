/* ==================================================================
   AI Brain (part of Settings → Lisa, drawn by lisaset.js): teaches the AI receptionist from what
   the portal already knows.

   Sources (each can be switched off, each shows the text it produces):
     calc      – price ranges from the account's calculator
     business  – services, service area, hours, contact from Settings
     jobs      – summary of completed jobs (work types, sizes, price bands,
                 towns). Never customer names, addresses or phones.
     installs  – maintenance periods from Installation sign-offs
     reviews   – rating and short highlights, if reviews were loaded
   Plus: a "questions she couldn't answer" inbox (answered → FAQ),
   owner-written extras, pasted documents, and "Teach" which merges it all
   into the SAME publish payload the receptionist page sends to
   ai-brain-sync (services / pricing / faq / rules), trimmed per field.

   Everything lives in settings.brain, so it syncs with bpSettingsPush.
   The weekly re-teach runs client-side when the portal opens.
   ================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (x) { return window.bpEsc ? bpEsc(x) : String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var NAME = function () { return window.BP_AI_NAME || 'Lisa'; };
  var DAY = 864e5, WEEK = 7 * DAY;

  /* per-field limits for what goes to GHL custom values. The edge function
     accepts 6000; we stay well under so the voice prompt stays lean. */
  var LIMIT = { services: 1200, pricing: 1800, faq: 2800, rules: 2400 };

  var SOURCES = [
    ['calc', 'Calculator prices', 'calculate', 'Price ranges from your instant-quote calculator, so she can give ballparks.'],
    ['business', 'Business details', 'storefront', 'Services, service area, hours and contact info from Settings.'],
    ['jobs', 'Completed jobs', 'task_alt', 'The kinds of work you finish, typical sizes and price bands, and the towns. No customer names, addresses or phone numbers.'],
    ['installs', 'Warranty & maintenance', 'build', 'How often installed work needs service, from your Installation sign-offs.'],
    ['reviews', 'Reviews', 'star', 'Your rating and what customers praise.']
  ];
  var EXTRAS = [
    ['dos', 'Do\'s and don\'ts', 'One per line. e.g. "Always offer a free inspection" / "Never promise a same-day install".'],
    ['phrases', 'Phrases to use or avoid', 'e.g. Say "free estimate", not "quote". Avoid "cheap".'],
    ['afterhours', 'Emergency & after-hours policy', 'What counts as an emergency, whether you come out at night, and what it costs.'],
    ['objPrice', 'When the price seems too high', 'How she should answer "that\'s too expensive".'],
    ['objThink', 'When they need to think about it', 'How she should answer "I need to think about it" or "I\'m getting other quotes".'],
    ['financing', 'Financing', 'Who you finance through, terms, minimums. Leave blank if you don\'t offer it.']
  ];

  /* ---------------- state ---------------- */
  function B() {
    var s = window.bpSettingsGet ? bpSettingsGet() : {};
    var b = s.brain || {};
    b.src = b.src || {}; SOURCES.forEach(function (x) { if (b.src[x[0]] == null) b.src[x[0]] = true; });
    b.extras = b.extras || {}; b.qs = b.qs || []; b.docs = b.docs || '';
    return b;
  }
  function saveB(b, push) {
    var s = bpSettingsGet(); s.brain = b; bpSettingsSet(s);
    if (push && window.bpSettingsPush) Promise.resolve(bpSettingsPush(s)).catch(function () {});
  }
  var money = function (n) {
    n = +n || 0;
    if (n >= 1000) return '$' + (Math.round(n / 100) / 10).toString().replace(/\.0$/, '') + 'k';
    return '$' + (n % 1 ? n.toFixed(2) : n);
  };
  var clip = function (t, n) {
    t = String(t || '').trim(); if (t.length <= n) return t;
    var cut = t.slice(0, n), nl = cut.lastIndexOf('\n');
    return (nl > n * 0.6 ? cut.slice(0, nl) : cut.replace(/\s+\S*$/, '')).trim() + ' …';
  };

  /* ---------------- sources ---------------- */
  var _calcRemote = null, _calcAsked = false;
  function calcPricing(cid) {
    var loc = null; try { loc = JSON.parse(localStorage.getItem('bpPrice_' + cid) || 'null'); } catch (e) {}
    return (_calcRemote && _calcRemote.cid === cid && _calcRemote.p) || loc || null;
  }
  function askCalcRemote(cid) {
    if (_calcAsked || !window.BP_LIVE || !window.BP_SB) return; _calcAsked = true;
    try {
      BP_SB.from('calculator_pricing').select('pricing,owner').eq('calc_id', cid).then(function (r) {
        var row = r && r.data && (r.data.filter(function (x) { return x.owner; })[0] || r.data[0]);
        if (row && row.pricing) { _calcRemote = { cid: cid, p: row.pricing }; if (window.bpLisaSet) bpLisaSet.fresh(); }
      }, function () {});
    } catch (e) {}
  }
  function srcCalc() {
    if (typeof BP_CALC_DEFS === 'undefined') return '';
    var cid = window.bpCalcAssigned ? bpCalcAssigned() : 'roofing', def = BP_CALC_DEFS[cid]; if (!def) return '';
    askCalcRemote(cid);
    var ov = calcPricing(cid) || {}, out = [];
    var nm = cid; try { BP_CALC_IDS.forEach(function (p) { if (p[0] === cid) nm = p[1]; }); } catch (e) {}
    def.groups.forEach(function (g) {
      if (g.flat) return;
      var lines = g.items.map(function (it) {
        var o = (ov[g.prop] || {})[it.k] || {}, v = function (f) { return o[f] != null ? +o[f] : +it[f]; };
        if (g.fields.indexOf('baseLow') >= 0) {
          var t = money(v('baseLow')) + '–' + money(v('baseHigh'));
          if (v('perHigh') > 0) t += ' plus ' + money(v('perLow')) + '–' + money(v('perHigh')) + ' ' + def.unit.replace(/^base \+ /, '');
          return '- ' + it.l + ': ' + t;
        }
        return '- ' + it.l + ': ' + money(v('low')) + '–' + money(v('high')) + (g.prop === 'addons' ? '' : ' ' + def.unit);
      });
      out.push(g.title + ':\n' + lines.join('\n'));
    });
    if (!out.length) return '';
    return 'Price ranges (' + nm + ' calculator; ballparks only, the final price comes from an on-site estimate):\n' + out.join('\n');
  }
  function srcBusiness() {
    var s = bpSettingsGet(), c = s.company || {}, t = [];
    if (c.name) t.push('Business: ' + c.name + (c.trade ? ' (' + c.trade + ')' : ''));
    if (c.serviceArea) t.push('Service area: ' + c.serviceArea);
    var h = window.bpHoursText ? bpHoursText(s.hours) : ''; if (h) t.push('Hours: ' + h);
    if (c.phone) t.push('Phone: ' + c.phone);
    if (c.email) t.push('Email: ' + c.email);
    if (c.website) t.push('Website: ' + c.website);
    if (c.license) t.push('Licensed & insured (license ' + c.license + ')');
    return t.join('\n');
  }
  /* a town from an address, without the street: "12 Oak St, Round Rock, TX 78664" → "Round Rock" */
  function town(j) {
    if (j.city) return String(j.city).trim();
    var a = String(j.address || j.addr || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (a.length >= 3) return a[a.length - 2];
    if (a.length === 2 && !/\d/.test(a[1])) return a[1];
    return '';
  }
  function kind(j) {
    var t = String(j.title || j.trade || j.type || '').trim();
    if (!t || /^job$/i.test(t)) return '';
    /* job titles are sometimes "Roof replacement — Smith"; keep the work, drop the person */
    return t.split(/\s[—–-]\s|:|\(/)[0].trim().replace(/\b(for|at)\b.*$/i, '').trim().slice(0, 40);
  }
  function srcJobs() {
    var jobs = (window.bpJobsGet ? bpJobsGet() : []).filter(function (j) { return j.status === 'done'; });
    if (!jobs.length) return '';
    var since = Date.now() - 365 * DAY;
    var recent = jobs.filter(function (j) { return !j.doneAt || j.doneAt >= since; }); if (!recent.length) recent = jobs;
    var kinds = {}, towns = {}, vals = [];
    recent.forEach(function (j) {
      var k = kind(j); if (k) { var key = k.toLowerCase(); kinds[key] = kinds[key] || { l: k, n: 0, v: [] }; kinds[key].n++; if (+j.estimate > 0) kinds[key].v.push(+j.estimate); }
      var tw = town(j); if (tw) towns[tw] = (towns[tw] || 0) + 1;
      if (+j.estimate > 0) vals.push(+j.estimate);
    });
    var t = ['Completed ' + recent.length + ' job' + (recent.length === 1 ? '' : 's') + ' in the last year.'];
    var ks = Object.keys(kinds).map(function (k) { return kinds[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 8);
    if (ks.length) t.push('Most common work: ' + ks.map(function (k) {
      var r = ''; if (k.v.length >= 2) { k.v.sort(function (a, b) { return a - b; }); r = ' (usually ' + money(k.v[0]) + '–' + money(k.v[k.v.length - 1]) + ')'; }
      return k.l + r;
    }).join('; ') + '.');
    if (vals.length >= 3) {
      vals.sort(function (a, b) { return a - b; });
      var p = function (q) { return vals[Math.min(vals.length - 1, Math.floor(q * vals.length))]; };
      t.push('Typical job size: ' + money(p(0.25)) + ' to ' + money(p(0.75)) + ', median ' + money(p(0.5)) + '.');
    }
    var tw = Object.keys(towns).sort(function (a, b) { return towns[b] - towns[a]; }).slice(0, 8);
    if (tw.length) t.push('Recent work in: ' + tw.join(', ') + '.');
    return t.join('\n');
  }
  var PER = { 3: 'every 3 months', 6: 'every 6 months', 12: 'once a year', 24: 'every 2 years', 36: 'every 3 years', 60: 'every 5 years' };
  function srcInstalls() {
    var by = {}, add = function (it, p) { it = String(it || 'Installed work').slice(0, 50); p = +p || 0; var key = it.toLowerCase() + '|' + p; by[key] = by[key] || { it: it, p: p, n: 0 }; by[key].n++; };
    /* the Equipment records (kinds of unit, not anyone's details), else the job sign-offs */
    var eq = window.BPA && BPA.loaded ? (BPA.list || []).filter(function (a) { return a.status !== 'removed' && +a.service_months; }) : [];
    if (eq.length) eq.forEach(function (a) { add(BPA.catName ? BPA.catName(a.category) : a.category, a.service_months); });
    else (window.bpJobsGet ? bpJobsGet() : []).filter(function (j) { return j.install && j.install.date; }).forEach(function (j) { add(j.install.item || kind(j), j.install.period); });
    if (!Object.keys(by).length) return '';
    var rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 10);
    return 'Maintenance we recommend after install:\n' + rows.map(function (r) {
      return '- ' + r.it + ': ' + (r.p ? 'service ' + (PER[r.p] || 'every ' + r.p + ' months') : 'no routine maintenance needed');
    }).join('\n') + '\nCustomers can book a maintenance visit through us.';
  }
  function srcReviews() {
    var R = window._bpRep; if (!R || !R.loaded || R.demo || !R.data) return '';
    var d = R.data, parts = [], quotes = [];
    ['google', 'yelp', 'facebook'].forEach(function (k) {
      var p = d[k]; if (!p || !p.rating) return;
      parts.push((k[0].toUpperCase() + k.slice(1)) + ' ' + p.rating + '★' + (p.count ? ' (' + p.count + ' reviews)' : ''));
      (p.reviews || []).forEach(function (r) { if (+r.rating >= 5 && r.text) quotes.push(r.text); });
    });
    if (!parts.length) return '';
    var t = 'Reputation: ' + parts.join(', ') + '.';
    /* short quotes only, no reviewer names */
    quotes = quotes.slice(0, 3).map(function (q) { return '"' + clip(q.replace(/\s+/g, ' '), 140) + '"'; });
    if (quotes.length) t += '\nWhat customers say: ' + quotes.join(' ');
    return t;
  }
  var SRC_FN = { calc: srcCalc, business: srcBusiness, jobs: srcJobs, installs: srcInstalls, reviews: srcReviews };
  var EMPTY = {
    calc: 'No calculator prices yet. Set them under Calculator.',
    business: 'Nothing in Business settings yet.',
    jobs: 'No completed jobs yet. Finish a job in Active Jobs and it shows up here.',
    installs: 'No Installation sign-offs yet.',
    reviews: 'No reviews loaded. Open Reputation once to pull them in.'
  };

  /* ---------------- unanswered questions ---------------- */
  var UNSURE = /(not sure|don'?t know|do not know|i don'?t have (that|this)|no information|check with (the|our)|get back to you|have (the|our) (owner|team|office)|can'?t (answer|say)|unable to (answer|confirm))/i;
  /* seeds from the Test-Lisa chat on the receptionist page: a reply where she
     hedged makes the question before it land in the inbox */
  function seedFromChat(b) {
    var h = window._bpRgHist || (typeof _bpRgHist !== 'undefined' ? _bpRgHist : null); if (!h || !h.length) return false;
    var added = false;
    for (var i = 1; i < h.length; i++) {
      if (h[i].role !== 'assistant' || !UNSURE.test(h[i].content || '') || h[i - 1].role !== 'user') continue;
      if (addQ(b, h[i - 1].content, 'Test chat')) added = true;
    }
    return added;
  }
  function addQ(b, q, from) {
    q = String(q || '').trim().slice(0, 300); if (!q) return false;
    if (b.qs.some(function (x) { return x.q.toLowerCase() === q.toLowerCase(); })) return false;
    b.qs.unshift({ id: 'q' + Date.now() + Math.floor(Math.random() * 1e3), q: q, a: '', from: from || 'You', at: Date.now() });
    return true;
  }
  /* other parts of the app (or a future server log) can drop questions in */
  window.bpBrainNoteQuestion = function (q, from) { var b = B(); if (addQ(b, q, from || 'Conversation')) { saveB(b, true); if (window.bpLisaSet) bpLisaSet.fresh(); } };

  /* ---------------- compile ---------------- */
  function compile() {
    var b = B(), d = window.bpRgDraft ? bpRgDraft() : {}, x = b.extras, on = b.src;
    var join = function (a) { return a.filter(function (t) { return t && String(t).trim(); }).join('\n\n'); };
    var faqQA = b.qs.filter(function (q) { return q.a && q.a.trim(); }).map(function (q) { return 'Q: ' + q.q + '\nA: ' + q.a.trim(); }).join('\n');
    var parts = {
      services: join([d.services, on.business ? srcBusiness() : '']),
      pricing: join([d.pricing, on.calc ? srcCalc() : '']),
      faq: join([d.faq, faqQA,
        on.installs ? srcInstalls() : '', on.jobs ? srcJobs() : '', on.reviews ? srcReviews() : '',
        b.docs ? 'From our documents:\n' + b.docs.trim() : '']),
      rules: join([d.rules,
        x.dos ? 'Do\'s and don\'ts:\n' + x.dos : '', x.phrases ? 'Wording:\n' + x.phrases : '',
        x.afterhours ? 'Emergencies & after hours:\n' + x.afterhours : '',
        x.objPrice ? 'If the price seems too high:\n' + x.objPrice : '',
        x.objThink ? 'If they need to think about it:\n' + x.objThink : '',
        x.financing ? 'Financing:\n' + x.financing : ''])
    };
    var out = {}, raw = {};
    Object.keys(LIMIT).forEach(function (k) { raw[k] = parts[k].length; out[k] = clip(parts[k], LIMIT[k]); });
    return { fields: out, raw: raw, tone: d.tone || 'Friendly' };
  }
  window.bpBrainCompile = compile;
  /* a short mark of everything the owner wrote or switched, to tell when what is live is out of date */
  function sig() {
    var b = B(), d = window.bpRgDraft ? bpRgDraft() : {}, t = JSON.stringify([d.services || '', d.pricing || '', d.faq || '', d.rules || '', d.tone || 'Friendly', NAME(), b.src, b.docs, EXTRAS.map(function (x) { return b.extras[x[0]] || ''; }), b.qs.filter(function (q) { return q.a; }).map(function (q) { return q.q + q.a; }), window.bpRgCompany ? bpRgCompany() : 0]), h = 5381;
    for (var i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0;
    return h.toString(36) + t.length;
  }

  /* ---------------- teach (publish) ---------------- */
  var _busy = false;
  function teach(silent) {
    if (_busy) return Promise.resolve(null);
    if (!window.bpAuthApi || typeof AI_BRAIN_URL === 'undefined') return Promise.resolve(null);
    if (!silent && !window.BP_LIVE) return Promise.resolve({ ok: false, error: 'Sign in to publish.' });
    _busy = true;
    var mark = sig(), c = compile(), f = c.fields;
    var company = window.bpRgCompany ? bpRgCompany() : {};
    return Promise.resolve(bpAuthApi(AI_BRAIN_URL, { op: 'publish', brain: { services: f.services, pricing: f.pricing, faq: f.faq, rules: f.rules, tone: c.tone, assistant_name: NAME() }, company: company }))
      .then(function (r) {
        _busy = false;
        var b = B(), now = Date.now();
        if (!(r && r.ok)) {
          b.last = { at: now, ok: false, ghl: '', msg: (r && r.error) || 'The server said no.' }; saveB(b, false);
          return { ok: false, error: 'That didn’t go through: ' + b.last.msg };
        }
        b.last = { at: now, ok: true, ghl: r.ghl || '', msg: '' }; b.taughtAt = now; b.sig = mark; saveB(b, true); if (r.brain) window._bpRgRemote = r.brain;
        return r;
      }, function () {
        _busy = false; var b = B(); b.last = { at: Date.now(), ok: false, ghl: '', msg: 'No connection.' }; saveB(b, false);
        return { ok: false, error: 'Couldn’t reach the server. Check your connection and try again.' };
      });
  }
  function statusText(l) {
    if (!l) return '';
    if (!l.ok) return 'The last try didn’t go through. ' + l.msg;
    if (l.ghl === 'synced') return 'Live on calls and texts.';
    if (l.ghl === 'failed') return 'Live for texts and web. Your phone line didn’t update, so publish again in a minute.';
    return 'Live for texts and web. Your phone line isn’t linked yet.';
  }

  /* weekly auto re-teach: once per portal open, if on and older than 7 days */
  var _autoTried = false;
  function autoCheck() {
    if (_autoTried) return;
    if (!window.bpSettingsGet || !window._bpEmail) return;
    _autoTried = true;
    var b = B(); if (!b.weekly) return;
    if (b.taughtAt && Date.now() - b.taughtAt < WEEK) return;
    teach(true);
  }
  window.bpBrainAutoCheck = autoCheck;
  (function poll(n) { if (_autoTried || n > 40) return; setTimeout(function () { try { autoCheck(); } catch (e) {} poll(n + 1); }, 15000); })(0);

  /* what Settings > Lisa draws from (portal/lisaset.js) */
  window.bpBrain = {
    seed: function () { var b = B(); if (seedFromChat(b)) saveB(b, true); },
    get: B, save: saveB, add: function (b, q) { return addQ(b, q, 'You'); }, sources: SOURCES, empty: EMPTY, limit: LIMIT, compile: compile, sig: sig, status: statusText,
    text: function (k) { try { return SRC_FN[k]() || ''; } catch (e) { return ''; } }, publish: function () { return teach(false); }
  };
  window.bpBrainRender = function () { var b = B(); if (seedFromChat(b)) saveB(b, true); if (window.bpLisaSet) bpLisaSet.fresh(); };
})();
