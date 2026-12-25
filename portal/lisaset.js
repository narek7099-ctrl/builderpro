/* Settings > Lisa, one step at a time (owner, 2026-12-25: "make Lisa in settings steps too").
     first time   seven short steps, each saved when you go on; the last one is a test chat and Publish
     after that   an overview: is she live, what is new this month, the seven steps as rows (tap one to change it)
   It replaced five tabs (Knowledge, Voice, Test, Performance, Learns from your work) and their two Publish buttons:
   there is one now, and it always sends everything (portal/aibrain.js puts it together).
   Looks and moves like the Find a Pro steps: the classes are portal/profile.css's .pl-*, extras in lisaset.css. */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (id) { return document.getElementById(id); };
  var NAME = function () { return window.BP_AI_NAME || 'Lisa'; };
  var S = { view: '', i: 0, n: 0, one: false, msg: '' };
  function steps() {
    var n = esc(NAME());
    return [
      ['voice', 'Voice', 'Who answers your phone?', 'Pick a name and how she sounds. It’s the same on calls and texts.'],
      ['services', 'What you do', 'What work do you do?', 'Say it the way you’d tell a new person in your office. Include what you don’t do.'],
      ['pricing', 'Prices', 'What can she say about price?', 'Rough ranges only. ' + n + ' never makes up an exact price.'],
      ['faq', 'Questions', 'What do customers always ask?', 'Write the question and how you’d answer it.'],
      ['rules', 'Your rules', 'Anything she should always or never do?', 'Rules she follows on every call and text.'],
      ['learn', 'Learning', 'What can she learn from your work?', 'BuilderPro already knows some of this. Turn off anything you don’t want her to say.'],
      ['test', 'Test', 'Try her out', 'Ask what a customer would. Nothing here is saved, booked or texted to anyone.']
    ];
  }
  var KEYS = ['voice', 'services', 'pricing', 'faq', 'rules', 'learn', 'test'], LAST = KEYS.length - 1;
  var TONES = [['Friendly', 'Warm and upbeat. Uses first names.'], ['Professional', 'Calm and precise. No slang.'], ['Bold', 'Confident. Moves fast to booking.']];
  var ASKS = ['How much does it cost?', 'Are you licensed and insured?', 'Can you come out Saturday?', 'What areas do you cover?'];
  var QS = ['Are you licensed and insured?', 'Do you offer financing?', 'How soon can you start?', 'Is the estimate free?', 'Do you give a warranty?'];
  var RULES = ['Always offer a free estimate.', 'Never promise a start date.', 'Never give an exact price before we visit.', 'Always ask for the address.'];

  var D = function () { return window.bpRgDraft ? bpRgDraft() : {}; };
  var B = function () { return bpBrain.get(); };
  var open = function (b) { return b.qs.filter(function (q) { return !(q.a && q.a.trim()); }).length; };

  /* is what customers hear the same as what is written here? */
  function state() {
    var b = B(), r = window._bpRgRemote, at = b.taughtAt || (r && r.published_at) || 0;
    if (!at) return { k: 'new' };
    var same = b.sig ? b.sig === bpBrain.sig() : (D().updated || 0) <= new Date(at).getTime();
    return { k: same ? 'live' : 'dirty', at: at };
  }
  function done(k) {
    var d = D(), b = B(), x = b.extras;
    if (k === 'voice') return !!(d.tone || b.setup);
    if (k === 'services') return !!d.services;
    if (k === 'pricing') return !!(d.pricing || (b.src.calc && bpBrain.text('calc')));
    if (k === 'faq') return !open(b) && !!(d.faq || b.qs.length);
    if (k === 'rules') return !!(d.rules || Object.keys(x).some(function (y) { return x[y]; }));
    if (k === 'learn') return !!(b.docs || (S.seen || b.setup));
    return state().k === 'live';
  }
  function line(k) {
    var d = D(), b = B(), one = function (t) { return String(t || '').replace(/\s+/g, ' ').slice(0, 90); }, o = open(b);
    if (k === 'voice') return NAME() + ', ' + String(d.tone || 'Friendly').toLowerCase();
    if (k === 'services') return one(d.services) || 'Tell her what you do and don’t do';
    if (k === 'pricing') return one(d.pricing) || (done(k) ? 'Using your calculator prices' : 'Rough ranges she can give');
    if (k === 'faq') return o ? o + (o === 1 ? ' question needs' : ' questions need') + ' your answer' : one(d.faq) || (b.qs.length ? b.qs.length + ' answered' : 'What customers always ask');
    if (k === 'rules') return one(d.rules || b.extras.dos || b.extras.afterhours) || (done(k) ? 'Rules added' : 'What she must always or never do');
    if (k === 'learn') { var n = bpBrain.sources.filter(function (x) { return b.src[x[0]]; }).length; return n + ' of ' + bpBrain.sources.length + ' on' + (b.docs ? ' · documents added' : ''); }
    return 'Chat with her the way a customer would';
  }

  /* ---- the boxes ---- */
  function area(f, label, hint, v, ph, rows) { var id = 'ls-' + f.replace('.', '-'); return '<div class="pl-f"><label for="' + id + '">' + label + '</label>' + (hint ? '<p>' + hint + '</p>' : '') + '<textarea id="' + id + '" data-f="' + f + '" rows="' + (rows || 5) + '" maxlength="6000" placeholder="' + esc(ph || '') + '">' + esc(v || '') + '</textarea></div>'; }
  function chipsHtml(act, a, t) { return '<div class="pl-sug"><small>' + t + '</small>' + a.map(function (x) { return '<button type="button" data-ls="' + act + '" data-v="' + esc(x) + '"><span class="ms">add</span>' + esc(x) + '</button>'; }).join('') + '</div>'; }
  function src(k) {
    var x = bpBrain.sources.filter(function (y) { return y[0] === k; })[0], on = B().src[k], t = bpBrain.text(k);
    return '<div class="ls-src"><div class="ls-src-h"><div><label for="ls-src-' + k + '">' + esc(x[1]) + '</label><p>' + esc(x[3]) + '</p></div><label class="st-tog"><input type="checkbox" id="ls-src-' + k + '" data-src="' + k + '"' + (on ? ' checked' : '') + '><span class="sr">' + esc(x[1]) + '</span></label></div>'
      + (t ? '<details' + (S['o_' + k] ? ' open' : '') + ' data-o="' + k + '"><summary>See what she learns</summary><div class="ls-pv">' + esc(t) + '</div></details>' : '<p class="ls-none">' + esc(bpBrain.empty[k]) + '</p>') + '</div>';
  }
  function qsHtml() {
    var b = B(), n = esc(NAME());
    return (b.qs.length ? '<div class="pl-f"><label>Questions she couldn’t answer</label><p>Answer once and she’ll know next time.</p>' + b.qs.map(function (q) {
      return '<div class="ls-q"><div class="ls-q-h"><b>' + esc(q.q) + '</b><button type="button" class="pl-x" data-ls="qdel" data-v="' + esc(q.id) + '" aria-label="Remove this question"><span class="ms">close</span></button></div><textarea data-f="q.' + esc(q.id) + '" rows="2" maxlength="600" aria-label="Your answer" placeholder="Your answer">' + esc(q.a || '') + '</textarea></div>'; }).join('') + '</div>' : '')
      + '<div class="pl-f"><label for="ls-newq">Add one question</label><p>When ' + n + ' gets stuck in a test chat, the question lands here too.</p><div class="pl-in"><input id="ls-newq" maxlength="200" placeholder="Do you do gutter guards?" enterkeyhint="done"><button type="button" class="bpx-btn ghost" data-ls="qadd">Add</button></div></div>';
  }
  function known() {
    var c = window.bpRgCompany ? bpRgCompany() : {}, a = [['Business', c.name], ['Trade', c.trade], ['Phone', c.phone], ['Area', c.serviceArea], ['Hours', c.hours]], no = a.filter(function (x) { return !x[1]; }).map(function (x) { return x[0].toLowerCase(); });
    return '<div class="ls-know"><b>She already knows</b><dl>' + a.filter(function (x) { return x[1]; }).map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') + '</dl>'
      + (no.length ? '<p>Not filled in yet: ' + no.join(', ') + '.</p>' : '') + '<button type="button" class="pl-x" data-ls="biz">' + (no.length ? 'Fill in business details' : 'Change these') + '</button></div>';
  }
  function greet() { return window.bpRgGreeting ? bpRgGreeting(D().tone || 'Friendly', bpSettingsGet().company || {}) : ''; }
  function body(k) {
    var d = D(), b = B(), x = b.extras, n = esc(NAME());
    if (k === 'voice') return '<div class="pl-f"><label for="ls-name">Name</label><p>Short and easy to say on the phone.</p><input id="ls-name" maxlength="24" autocomplete="off" value="' + n + '" placeholder="Lisa"></div>'
      + '<div class="pl-f"><label id="ls-tl">How she sounds</label><div class="ls-tones" role="radiogroup" aria-labelledby="ls-tl">' + TONES.map(function (t) { var on = (d.tone || 'Friendly') === t[0]; return '<button type="button" role="radio" aria-checked="' + on + '" data-ls="tone" data-v="' + t[0] + '"><b>' + t[0] + '</b><span>' + t[1] + '</span></button>'; }).join('') + '</div></div>'
      + '<div class="pl-f"><label>How a call starts</label><div class="ls-greet" id="ls-greet" aria-live="polite">' + esc(greet()) + '</div></div>';
    if (k === 'services') { var s = (bpSettingsGet().company || {}).services; return area('d.services', 'Your services', '', d.services, 'Full roof replacements, repairs, leaks and gutters. We don’t do flat commercial roofs.', 6) + (s && !d.services ? '<div class="pl-sug" id="ls-usesvc"><button type="button" data-ls="usesvc"><span class="ms">add</span>Use the services on your Find a Pro page</button></div>' : '') + known(); }
    if (k === 'pricing') return area('d.pricing', 'Prices she can give', '', d.pricing, 'Repairs from $450. Full replacements $9,000 to $25,000 depending on size and material. Estimates are free.') + src('calc');
    if (k === 'faq') return area('d.faq', 'Questions and answers', '', d.faq, 'Are you licensed and insured? Yes, fully.\nDo you offer financing? Yes, for jobs over $5,000.', 6) + chipsHtml('addq', QS, 'Tap to start one') + '<div id="ls-qs">' + qsHtml() + '</div>';
    if (k === 'rules') return area('d.rules', 'Always and never', '', [d.rules, x.dos].filter(Boolean).join('\n'), 'Always offer the free estimate.\nNever promise a start date.', 4) + chipsHtml('addr', RULES, 'Tap to add')
      + area('x.afterhours', 'Emergencies and after hours', 'What counts, whether you come out at night, and what it costs.', x.afterhours, 'Active leaks only. We come out until 10pm for a $150 call-out.', 2)
      + '<details class="ls-more"' + (x.objPrice || x.objThink || x.phrases || x.financing ? ' open' : '') + '><summary>More for tricky calls</summary>'
      + area('x.objPrice', 'When they say it’s too expensive', '', x.objPrice, '', 2) + area('x.objThink', 'When they need to think about it', '', x.objThink, '', 2) + area('x.financing', 'Financing', 'Who you use and the terms. Leave it empty if you don’t offer it.', x.financing, '', 2) + area('x.phrases', 'Words to use or avoid', '', x.phrases, 'Say “free estimate”, not “quote”.', 2) + '</details>';
    if (k === 'learn') return bpBrain.sources.filter(function (y) { return y[0] !== 'calc'; }).map(function (y) { return src(y[0]); }).join('')
      + '<div class="ls-docs">' + area('docs', 'Paste in a document', 'A warranty, brochure or price sheet. Put the most important part first.', b.docs, '', 4).replace('6000', '20000') + '<label class="pl-x ls-file"><span class="ms">upload_file</span>Add a .txt file<input type="file" accept=".txt,text/plain" class="sr" id="ls-file"></label><span id="ls-filemsg" role="status"></span></div>'
      + '<div class="ls-src ls-wk"><div class="ls-src-h"><div><label for="ls-weekly">Keep her up to date</label><p>Once a week, when you open BuilderPro, she learns your new jobs and prices.</p></div><label class="st-tog"><input type="checkbox" id="ls-weekly"' + (b.weekly ? ' checked' : '') + '><span class="sr">Keep her up to date</span></label></div></div>';
    var h = window._bpRgHist || [], ph = window.BP_ATLAS_PHONE || '';
    return '<div class="bpx-rg-chat" id="bpx-rg-chat" aria-live="polite">' + (h.length ? h.map(function (m) { return '<div class="bpx-rg-msg ' + (m.role === 'user' ? 'me' : 'ai') + '">' + esc(m.content) + '</div>'; }).join('') : '<div class="bpx-rg-msg ai">' + esc(greet()) + '</div>') + '</div>'
      + '<div class="pl-sug ls-asks">' + ASKS.map(function (x) { return '<button type="button" data-ls="ask" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>'
      + '<div class="bpx-rg-input"><input id="bpx-rg-in" aria-label="Your message" placeholder="Ask like a customer would" enterkeyhint="send"><button type="button" class="bpx-btn" data-ls="send">Send</button></div>'
      + (ph ? '<p class="ls-call">Want to hear her voice? <a href="tel:' + esc(ph) + '">Call your line</a> or <a href="sms:' + esc(ph) + '">text it</a>.</p>' : '')
      + '<div id="ls-pub"></div>';
  }

  /* ---- the page ---- */
  function put(h, x) { if (h && (h._x !== x || !h.firstChild)) { h._x = x; h.innerHTML = x; } }
  function draw() {
    var host = $('bpx-rg-host'); if (!host) return;
    host.innerHTML = '<div class="pl ls" id="ls"><div class="pl-bar" id="ls-bar"></div><div class="pl-hub" id="ls-hub" hidden></div><section class="pl-step" id="ls-step" hidden></section><div class="pl-nav" id="ls-nav"></div></div>';
    start();
  }
  function bar() {
    if (S.view !== 'step') { put($('ls-bar'), ''); put($('ls-nav'), ''); return; }
    var L = steps(), k = KEYS[S.i], setup = !!B().setup, empty = /services|pricing|faq|rules/.test(k) && !done(k), st = state().k;
    put($('ls-bar'), '<div class="pl-bar-t"><span><b>Step ' + (S.i + 1) + ' of ' + L.length + '</b><em id="ls-saved" aria-live="polite">' + S.msg + '</em></span><button type="button" class="pl-x" data-ls="exit">' + (setup ? 'All steps' : 'Save and exit') + '</button></div>'
      + '<ol class="pl-seg">' + L.map(function (y, i) { var ok = i !== S.i && done(y[0]); return '<li><button type="button" data-ls="step" data-i="' + i + '" class="' + (i === S.i ? 'on' : ok ? 'ok' : '') + '"' + (i === S.i ? ' aria-current="step"' : '') + ' aria-label="Step ' + (i + 1) + ', ' + y[1] + (ok ? ', done' : '') + '"><i></i><span>' + y[1] + '</span></button></li>'; }).join('') + '</ol>');
    var pub = k === 'test' && st !== 'live';
    put($('ls-nav'), (S.i && !S.one ? '<button type="button" class="bpx-btn ghost" data-ls="back">Back</button>' : pub && S.one ? '<button type="button" class="bpx-btn ghost" data-ls="exit">Not now</button>' : '<span></span>')
      + '<button type="button" class="bpx-btn" id="ls-go" data-ls="' + (pub ? 'publish' : S.one || k === 'test' ? 'exit' : 'next') + '">' + (pub ? 'Publish' : k === 'test' ? 'Done' : S.one ? 'Save' : empty ? 'Skip for now' : 'Save and continue') + '</button>');
    if (k === 'test') put($('ls-pub'), cut());
  }
  /* she reads a set amount of each part; say so when some of the owner's own words won't fit */
  function cut() {
    var c = bpBrain.compile(), T = { services: 'What you do', pricing: 'Prices', faq: 'Questions', rules: 'Your rules' }, a = Object.keys(T).filter(function (k) { return c.raw[k] > bpBrain.limit[k]; }).map(function (k) { return T[k]; });
    return a.length ? '<p class="ls-cut"><b>' + a.join(' and ') + (a.length > 1 ? ' are' : ' is') + ' longer than she can remember.</b> She reads from the top, so keep the most important part first.</p>' : '';
  }
  function hub() {
    var h = $('ls-hub'); if (!h || S.view !== 'hub') return;
    var L = steps(), n = esc(NAME()), st = state(), l = B().last, fin = L.filter(function (x) { return done(x[0]); }).length;
    var T = st.k === 'live' ? [n + ' is live', 'Up to date on calls and texts. Published ' + (window.bpRgAgo ? bpRgAgo(st.at) : '') + '.'] : st.k === 'dirty' ? ['You have changes that aren’t live yet', 'Customers still hear the last version until you publish.'] : [n + ' answers with your Settings for now', 'Publish so she can use everything you’ve written here.'];
    if (l && !l.ok) T[1] = 'The last try didn’t go through. ' + (l.msg || ''); else if (l && l.ok && l.ghl && l.ghl !== 'synced' && st.k === 'live') T[1] = bpBrain.status(l);
    put(h, '<div class="pl-card pl-top"><div class="pl-top-h"><div><h3>' + T[0] + '</h3><p id="ls-hmsg" role="status">' + esc(T[1]) + '</p></div><span class="ls-st ' + st.k + '">' + (st.k === 'live' ? 'Live' : st.k === 'dirty' ? 'Not published' : 'Basic') + '</span></div><div class="pl-top-a">'
      + (st.k === 'live' ? '' : '<button type="button" class="bpx-btn" id="ls-go" data-ls="publish">Publish</button>') + '<button type="button" class="bpx-btn' + (st.k === 'live' ? '' : ' ghost') + '" data-ls="step" data-i="' + LAST + '">Test ' + n + '</button></div></div>'
      + '<div class="pl-card pl-rows" role="group" aria-label="' + fin + ' of ' + L.length + ' steps finished">' + L.slice(0, LAST).map(function (x, i) { var ok = done(x[0]); return '<button type="button" class="pl-row" data-ls="step" data-i="' + i + '"><span class="pl-num' + (ok ? ' ok' : '') + '">' + (ok ? '<span class="ms">check</span>' : i + 1) + '</span><span class="pl-row-t"><b>' + x[1] + '</b><small>' + esc(line(x[0])) + '</small></span><span class="ms pl-go">chevron_right</span></button>'; }).join('') + '</div>'
      + '<div class="pl-card ls-mo"><h4>This month</h4><dl><div><dt>Missed calls she texted back</dt><dd id="bpxAtCalls">—</dd></div><div><dt>Unanswered texts she picked up</dt><dd id="bpxAtTexts">—</dd></div><div><dt>Quiet leads she reached again</dt><dd id="bpxAtReact">—</dd></div><div><dt>Appointments she booked</dt><dd id="bpxAtAppts">—</dd></div></dl></div>'
      + '<button type="button" class="pl-x pl-again" data-ls="again">Go through all the steps again</button>');
  }

  /* ---- saving ---- */
  function keep() {
    var root = $('ls'); if (!root || S.view !== 'step') return;
    var s = bpSettingsGet(), b = B(), old = D(), d = { services: old.services || '', pricing: old.pricing || '', faq: old.faq || '', rules: old.rules || '', tone: old.tone || '', updated: old.updated || 0 }, was = JSON.stringify([d, b, s.ai]);
    root.querySelectorAll('[data-f]').forEach(function (e) {
      var f = e.getAttribute('data-f'), v = e.value.trim(), k = f.slice(2);
      if (f === 'docs') b.docs = v; else if (f[0] === 'd') { d[k] = v; if (k === 'rules') b.extras.dos = ''; }   /* the two "always and never" boxes are one now */
      else if (f[0] === 'x') b.extras[k] = v.slice(0, 1500); else if (f[0] === 'q') b.qs.forEach(function (q) { if (q.id === k) q.a = v.slice(0, 600); });
    });
    var nm = $('ls-name'); if (nm) { s.ai = s.ai || {}; var v = nm.value.replace(/[^A-Za-z0-9 .'-]/g, '').trim().slice(0, 24); if (v !== NAME() || s.ai.name) s.ai.name = v === window.BP_AI_DEFAULT ? '' : v; }
    if (S.tone) { d.tone = S.tone; S.tone = ''; }
    if (JSON.stringify([d, b, s.ai]) === was) return false;
    d.updated = Date.now(); s.ridge = d; delete s.atlas; s.brain = b; bpSettingsSet(s); return true;
  }
  function note(t) { S.msg = t; var e = $('ls-saved'); if (e) e.textContent = t; }
  function save(force) {
    clearTimeout(S.t); var ch = keep(), n = ++S.n; if (!ch && !S.typed && !force) return;
    S.typed = false; note('Saving…');
    Promise.resolve(window.bpSettingsPush ? bpSettingsPush(bpSettingsGet()) : false).then(function (ok) { if (n === S.n) note(ok === false ? 'Saved on this device' : 'Saved'); }, function () { if (n === S.n) note('Saved on this device'); });
  }

  /* ---- moving around ---- */
  function show(view, i, o) {
    var root = $('ls'); if (!root) return; o = o || {}; S.view = view; S.one = view === 'step' && !!o.one;
    var h = $('ls-hub'), st = $('ls-step'), el = view === 'hub' ? h : st;
    bpBrain.seed();   /* a question she got stuck on in the test chat waits under Questions */
    if (view === 'step') { S.i = i; if (KEYS[i] === 'learn') S.seen = true; var x = steps()[i]; st.innerHTML = '<h3 tabindex="-1">' + x[2] + '</h3><p class="pl-lead">' + x[3] + '</p>' + body(x[0]); } else st.innerHTML = '';
    root.className = 'pl ls ' + (view === 'hub' ? 'is-hub' : 'is-step is-' + KEYS[S.i]);
    var sec = $('set-sec-ridge'); if (sec) sec.classList.toggle('pl-in-step', view === 'step');
    h.hidden = view !== 'hub'; st.hidden = view !== 'step';
    if (view === 'hub') { hub(); if (window.bpRgStats) bpRgStats(); }
    bar();
    el.classList.remove('pl-rise'); requestAnimationFrame(function () { el.classList.add('pl-rise'); });
    if (KEYS[S.i] === 'test' && view === 'step') { var c = $('bpx-rg-chat'); c.scrollTop = c.scrollHeight; }
    var ti = sec && sec.querySelector('.st-head h2'); if (ti) ti.textContent = NAME() + ' (receptionist)';
    if (!o.quiet && view === 'hub') { var m = document.querySelector('#bpx .bpx-main'); if (m) m.scrollTop = 0; window.scrollTo(0, 0); }
    if (!o.quiet) { var y = root.getBoundingClientRect().top; if (y < 0 || y > 300) try { root.scrollIntoView({ block: 'start' }); } catch (e) {} var t = el.querySelector('h3'); if (t) { t.setAttribute('tabindex', '-1'); try { t.focus({ preventScroll: true }); } catch (e) {} } }
  }
  function publish(btn) {
    save(); if (S.pub) return; S.pub = true; btn.disabled = true; btn.textContent = 'Publishing…';
    bpBrain.publish().then(function (r) {
      S.pub = false; var ok = r && r.ok, b = B();
      if (ok && !b.setup) { b.setup = true; bpBrain.save(b, true); }
      if (!$('ls')) return;
      if (ok) { S.moved = true; show('hub'); if (window.bpHaptic) bpHaptic('success'); if (window.bpToast) bpToast(r.ghl === 'synced' ? NAME() + ' is live on calls and texts.' : bpBrain.status(B().last)); return; }
      S.view === 'hub' ? hub() : bar(); var g = $('ls-go'); if (g) { g.disabled = false; g.textContent = 'Publish'; }
      if (window.bpToast) bpToast((r && r.error) || 'That didn’t go through. Try again.', 'error');
    });
  }
  function add(id, t) { var e = $(id); if (!e) return; if (e.value.indexOf(t) < 0) e.value = (e.value.trim() ? e.value.trim() + '\n' : '') + t; e.focus(); e.setSelectionRange(e.value.length, e.value.length); typed(); }
  function qs() { put($('ls-qs'), qsHtml()); bar(); }
  var ACT = {
    next: function () { save(); show('step', Math.min(S.i + 1, LAST)); },
    back: function () { save(); show('step', Math.max(0, S.i - 1)); },
    exit: function () { save(); show('hub'); },
    again: function () { show('step', 0); },
    step: function (b) { var one = S.view === 'hub' || S.one; save(); show('step', +b.getAttribute('data-i'), { one: one }); },
    publish: publish,
    tone: function (b) { S.tone = b.getAttribute('data-v'); $('ls').querySelectorAll('[data-ls=tone]').forEach(function (x) { x.setAttribute('aria-checked', x === b); }); save(); $('ls-greet').textContent = greet(); bar(); },
    addq: function (b) { add('ls-d-faq', b.getAttribute('data-v') + ' '); },
    addr: function (b) { add('ls-d-rules', b.getAttribute('data-v')); },
    usesvc: function () { add('ls-d-services', (bpSettingsGet().company || {}).services || ''); $('ls-usesvc').hidden = true; },
    qadd: function () { var e = $('ls-newq'), v = e.value.trim(); if (!v) { e.focus(); return; } keep(); var b = B(); bpBrain.add(b, v); bpBrain.save(b, false); qs(); save(true); var a = $('ls-qs').querySelector('textarea'); if (a) a.focus(); },
    qdel: function (x) { keep(); var b = B(), id = x.getAttribute('data-v'); b.qs = b.qs.filter(function (q) { return q.id !== id; }); bpBrain.save(b, false); qs(); save(true); },
    ask: function (b) { bpRgAsk(b.getAttribute('data-v')); },
    send: function () { bpRgSend(); },
    biz: function () { save(); bpSetOpen('business'); }
  };
  function typed() { S.typed = true; clearTimeout(S.t); S.t = setTimeout(function () { keep(); var g = $('ls-greet'); if (g) g.textContent = greet(); bar(); }, 200); }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('#ls [data-ls]'); if (!b) return; e.preventDefault(); S.moved = true; ACT[b.getAttribute('data-ls')](b); });
  document.addEventListener('input', function (e) { var t = e.target; if (t && t.closest && t.closest('#ls') && (t.hasAttribute('data-f') || t.id === 'ls-name')) { S.moved = true; typed(); } });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.closest || !t.closest('#ls')) return;
    if (t.hasAttribute('data-src')) { keep(); var b = B(); b.src[t.getAttribute('data-src')] = t.checked; bpBrain.save(b, false); save(true); bar(); }
    else if (t.id === 'ls-weekly') { keep(); var w = B(); w.weekly = t.checked; bpBrain.save(w, false); save(true); }
    else if (t.id === 'ls-file') file(t);
    else if (t.hasAttribute('data-f') || t.id === 'ls-name') save();
  });
  document.addEventListener('toggle', function (e) { var k = e.target.getAttribute && e.target.getAttribute('data-o'); if (k) S['o_' + k] = e.target.open; }, true);
  document.addEventListener('keydown', function (e) {
    var t = e.target; if (!t || !t.closest || !t.closest('#ls')) return;
    if (e.key === 'Enter' && t.id === 'ls-newq') { e.preventDefault(); ACT.qadd(); } else if (e.key === 'Enter' && t.id === 'bpx-rg-in') { e.preventDefault(); bpRgSend(); }
    else if (t.getAttribute('role') === 'radio' && /^Arrow/.test(e.key)) { e.preventDefault(); var a = [].slice.call(t.parentNode.children), n = a[(a.indexOf(t) + (/Down|Right/.test(e.key) ? 1 : a.length - 1)) % a.length]; n.focus(); ACT.tone(n); }
  });
  function file(t) {
    var f = t.files && t.files[0], m = $('ls-filemsg'); if (!f) return; t.value = '';
    if (f.size > 500000) { m.textContent = 'That file is too big. Paste the key part instead.'; return; }
    var r = new FileReader(); r.onload = function () { var d = $('ls-docs'); if (!d) return; d.value = ((d.value.trim() ? d.value.trim() + '\n\n' : '') + String(r.result || '')).slice(0, 20000); save(); m.textContent = 'Added ' + f.name; }; r.readAsText(f);
  }

  function start() {
    S.typed = false; S.tone = ''; S.msg = '';
    if (S.view && S.moved && Date.now() - (window.__bpRedraw || 0) < 2500) { show(S.view, S.i, { quiet: true, one: S.one }); return; }
    S.moved = false; var b = B(), d = D(), set = b.setup || state().k !== 'new' || [d.services, d.pricing, d.faq, d.rules].filter(Boolean).length > 1;
    if (set) show('hub', 0, { quiet: true }); else { var n = d.updated ? KEYS.filter(function (k) { return !done(k); })[0] : 'voice'; show('step', Math.max(0, KEYS.indexOf(n)), { quiet: true }); }
  }
  /* the server's copy came in, or a question was added while the page is open */
  function fresh() { if (!$('ls')) return; if (!S.moved) start(); else if (S.view === 'hub') hub(); }
  window.bpLisaSet = { draw: draw, fresh: fresh, busy: function () { var r = $('ls'); return !!(S.typed && r && r.getClientRects().length); }, go: function (k) { if (!$('ls')) return; S.moved = true; show('step', Math.max(0, KEYS.indexOf(k)), { one: true }); } };
})();
