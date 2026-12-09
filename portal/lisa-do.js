/* =====================================================================
   Lisa does it (2026-11-22)
   The in-app assistant (Ask AI) can return a "task" (supabase/functions/
   ai-chat, owner mode). This opens the matching screen and fills it in:
   estimate, invoice, new contact, new job, a visit, an expense.

   2026-12-09 (owner: "make sure Lisa can actually do tasks like mark expense ... anything the owner
   asks as long as it's not spending actual money"): Lisa now DOES the work. She saves expenses
   (on a job or for the business), income, contacts, jobs, to-dos, hours, a phase done, an order
   list's status, and the estimate draft, through the same save code a tap would run, then says
   what she did in the chat with Undo (or Open). Anything that reaches a customer (sending an
   estimate or invoice, booking a visit that texts them) she gets ready and the owner sends with
   one tap. Anything that spends money (wages, payouts, purchases, the plan) she won't do.

   Also here: the microphone in the Ask AI box (the phone's own speech to
   text, free and on the device when it can be), and bpLisaCtx(), the
   owner's job and customer names sent along so "invoice Bob Lee" finds Bob.
   ===================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var NAME = function () { return window.BP_AI_NAME || 'Lisa'; };
  var phone = function () { var x = $('bpx'); return !!(x && x.classList.contains('bp-m')) || window.innerWidth <= 760; };
  var low = function (s) { return String(s || '').toLowerCase().replace(/\(sample\)/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); };

  /* ------------------------------------------------ what Lisa is told --- */
  window.bpLisaCtx = function () {
    var jobs = ((window.bpJobsGet && bpJobsGet()) || []).filter(function (j) { return j && j.status !== 'archived'; }).slice(0, 40)
      .map(function (j) { var ph = (j.plan && j.plan.phases || []).filter(function (p) { return !p.doneAt; }).slice(0, 6).map(function (p) { return p.name; });
        return { id: j.id, name: j.name || '', title: j.title || '', status: j.status || '', estimate: +j.estimate || 0, collected: +j.collected || 0, phases: ph, order: j.materials && (j.materials.items || []).length ? (j.materials.status || 'draft') : '' }; });
    var contacts = (window._bpContacts || []).map(function (c) { return c && c.name; }).filter(Boolean).slice(0, 80);
    var people = (window.bpEmpsActive ? bpEmpsActive() : []).map(function (e) { return e && e.name; }).filter(Boolean).slice(0, 40);
    return { jobs: jobs, contacts: contacts, people: people };
  };

  /* ------------------------------------------------------- matching --- */
  function score(a, b) {
    a = low(a); b = low(b); if (!a || !b) return 0;
    if (a === b) return 3;
    if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return 2;
    var fa = a.split(' ')[0], wb = b.split(' ');
    return wb.indexOf(fa) >= 0 || (a.split(' ').slice(-1)[0] === wb.slice(-1)[0] && wb.length > 1) ? 1 : 0;
  }
  function best(list, name, key) {
    var top = null, s0 = 0;
    (list || []).forEach(function (x) { var s = score(name, key(x)); if (s > s0) { s0 = s; top = x; } });
    return top;
  }
  async function contactFor(name) {
    if (!name) return null;
    if (window.bpEnsureContacts) { try { await bpEnsureContacts(); } catch (e) {} }
    return best(window._bpContacts, name, function (c) { return c.name; });
  }
  function jobFor(idOrName, customer) {
    var js = (window.bpJobsGet && bpJobsGet()) || [];
    var byId = idOrName && js.filter(function (j) { return j.id === idOrName; })[0];
    if (byId) return byId;
    var live = js.filter(function (j) { return j.status === 'active' || j.status === 'quote'; });
    return best(live, idOrName || customer, function (j) { return j.name + ' ' + (j.title || ''); }) || (customer ? best(live, customer, function (j) { return j.name; }) : null);
  }
  function setVal(id, v) { var e = $(id); if (!e || v == null || v === '') return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }
  function pickOpt(id, text) {
    var e = $(id); if (!e || !text) return false;
    var o = Array.prototype.filter.call(e.options || [], function (x) { return x.value && score(text, x.textContent) > 0; })[0];
    if (!o) return false; e.value = o.value; e.dispatchEvent(new Event('change', { bubbles: true })); return true;
  }
  async function until(fn, ms) { for (var t = 0; t < (ms || 3000); t += 100) { var v = fn(); if (v) return v; await wait(100); } return null; }
  function money(n) { n = +n || 0; var c = Math.round(n * 100) % 100 !== 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: 2 }); }

  /* the owner sees what Lisa filled in, and what is left for them to do */
  function told(what, verb) {
    var t = NAME() + ' filled in ' + what + '. Check it, then tap ' + (verb || 'Save') + '.';
    if (window.bpToast) bpToast(t, 'success');
    /* a soft glow on the screen she filled */
    setTimeout(function () {
      var m = document.querySelector('.bpx-modal .bpx-modalcard') || document.querySelector('#bpxViewArea');
      if (m) { m.classList.add('bp-lisa-fill'); setTimeout(function () { m.classList.remove('bp-lisa-fill'); }, 2400); }
    }, 250);
  }

  /* ------------------------------------------------------- the tasks --- */
  var today = function () { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
  var CATS = ['Materials', 'Labor', 'Permits', 'Subcontractor', 'Equipment', 'Fuel', 'Other'];
  var cat = function (c) { c = String(c || '').trim(); return CATS.filter(function (x) { return x.toLowerCase() === c.toLowerCase(); })[0] || (c ? 'Other' : 'Materials'); };
  var r2 = function (n) { return Math.round((+n || 0) * 100) / 100; };
  function jobsAll() { return (window.bpJobsGet && bpJobsGet()) || []; }
  function anyJob(idOrName, customer) {
    var js = jobsAll(), byId = idOrName && js.filter(function (j) { return j.id === idOrName; })[0];
    return byId || best(js.filter(function (j) { return j.status !== 'archived'; }), idOrName || customer, function (j) { return j.name + ' ' + (j.title || ''); }) || null;
  }
  function closeModal() { if (window.bpCloseModal) try { bpCloseModal(); } catch (e) {} }
  /* after tapping the form's own save: the form closes when it saved; an error line under it when it didn't */
  async function saved(fieldId, ms) {
    for (var t = 0; t < (ms || 5000); t += 150) {
      if (!$(fieldId)) return { ok: true };
      var m = $('bpx-mmsg'), col = m ? getComputedStyle(m).color : '', txt = m ? m.textContent.trim() : '';
      if (txt && /181, 74, 60|180, 35, 24|#B54A3C/i.test(col + ' ' + (m.style.color || ''))) return { ok: false, why: txt };
      await wait(150);
    }
    return $(fieldId) ? { ok: false, why: 'It didn\u2019t save. Try it from the menu.' } : { ok: true };
  }
  /* what she did, in the chat: {t, undo, open, send} */
  var DO = {
    /* an expense on a job, or for the business: saved, like a receipt */
    expense: async function (t) {
      var amt = r2(t.amount); if (!(amt > 0)) return { t: 'How much was it? Tell me the amount and I’ll add it.', fail: true };
      var j = t.job ? anyJob(t.job) : null, c = cat(t.category), note = String(t.note || '').slice(0, 200), key = 'lisa' + Date.now().toString(36);
      if (j) {
        var js = jobsAll(), jj = js.filter(function (x) { return x.id === j.id; })[0];
        jj.expenses = jj.expenses || [];
        jj.expenses.push({ cat: c, amt: amt, note: note, key: key, when: Date.now(), by: NAME() });
        window.bpJobsSet(js);
        if (window.bpRedrawView) try { bpRedrawView(); } catch (e) {}
        return { t: 'Added ' + money(amt) + ' ' + c + (note ? ' (' + note + ')' : '') + ' to ' + (j.name || 'the job') + (j.title ? ' · ' + j.title : '') + '.',
          cel: ['Expense added', money(amt) + ' on ' + (j.name || 'the job')],
          undo: function () { var a = jobsAll(), x = a.filter(function (y) { return y.id === j.id; })[0]; if (x) { x.expenses = (x.expenses || []).filter(function (e) { return e.key !== key; }); bpJobsSet(a); } },
          open: function () { if (window.bpProjOpen) { bpProjOpen(j.id); setTimeout(function () { if (window.bpProjTab) bpProjTab('money'); }, 300); } } };
      }
      var fin = window.bpFinGet ? bpFinGet() : [];
      fin.unshift({ id: key, kind: 'expense', amount: amt, category: c, note: note, when: Date.now(), by: NAME() });
      window.bpFinSet(fin);
      if (window.bpRedrawView) try { bpRedrawView(); } catch (e) {}
      return { t: 'Added a ' + money(amt) + ' ' + c + ' business expense' + (note ? ' (' + note + ')' : '') + '.', cel: ['Expense added', money(amt) + ' ' + c],
        undo: function () { bpFinSet((bpFinGet() || []).filter(function (e) { return e.id !== key; })); },
        open: function () { bpNav('finexpenses'); } };
    },
    /* money in that isn't from a tracked job (a cash job, a deposit) */
    income: async function (t) {
      var amt = r2(t.amount); if (!(amt > 0)) return { t: 'How much came in? Tell me the amount.', fail: true };
      var key = 'lisa' + Date.now().toString(36), note = String(t.note || t.what || '').slice(0, 200);
      var fin = window.bpFinGet ? bpFinGet() : [];
      fin.unshift({ id: key, kind: 'income', amount: amt, category: 'Other', note: note, when: Date.now(), by: NAME() });
      window.bpFinSet(fin);
      if (window.bpRedrawView) try { bpRedrawView(); } catch (e) {}
      return { t: 'Recorded ' + money(amt) + ' income' + (note ? ' (' + note + ')' : '') + '.', cel: ['Income recorded', money(amt)],
        undo: function () { bpFinSet((bpFinGet() || []).filter(function (e) { return e.id !== key; })); }, open: function () { bpNav('finincome'); } };
    },
    contact: async function (t) {
      if (!(t.name || t.phone || t.email)) return { t: 'Who should I add? Give me a name, phone or email.', fail: true };
      bpNav('contacts'); await wait(300);
      window.bpOpenAdd(); await until(function () { return $('bpx-f-name'); });
      setVal('bpx-f-name', t.name || t.customer); setVal('bpx-f-phone', t.phone); setVal('bpx-f-email', t.email);
      var l = $('bpx-f-lisa'); if (l) l.checked = false;   /* saved quietly: no text goes out to them */
      if (window.bpSaveContact) await bpSaveContact();
      var sv = await saved('bpx-f-name', 6000); if (!sv.ok) { closeModal(); return { t: 'I couldn\u2019t add that contact: ' + sv.why, fail: true }; }
      return { t: 'Added ' + (t.name || t.phone || t.email) + ' to your contacts.' + (t.phone ? ' I didn’t text them.' : ''), cel: ['Contact added', t.name || ''], open: function () { bpNav('contacts'); } };
    },
    job: async function (t) {
      if (!(t.customer || t.name)) return { t: 'Whose job is it? Tell me the customer’s name.', fail: true };
      bpNav('activejobs'); await wait(300);
      window.bpAddJobOpen(); await until(function () { return $('bpx-nj-name'); });
      setVal('bpx-nj-name', t.customer || t.name); setVal('bpx-nj-title', t.title); if (t.price) setVal('bpx-nj-est', money(t.price));
      var before = jobsAll().map(function (j) { return j.id; });
      window.bpAddJobSave();
      var nj = jobsAll().filter(function (j) { return before.indexOf(j.id) < 0; })[0];
      if (!nj) return { t: 'I couldn’t add that job. Try it from Jobs.', fail: true };
      return { t: 'Added the job ' + (nj.title || '') + ' for ' + nj.name + (t.price ? ' at ' + money(t.price) : '') + '.', cel: ['Job added', nj.name],
        undo: function () { if (window.bpJobsSet) bpJobsSet(jobsAll().filter(function (j) { return j.id !== nj.id; })); if (window._bpCurView === 'activejobs' && window.bpActiveJobs) bpActiveJobs(); },
        open: function () { if (window.bpProjOpen) bpProjOpen(nj.id); } };
    },
    todo: async function (t) {
      var text = String(t.text || t.note || t.title || '').trim(); if (!text) return { t: 'What should the to-do say?', fail: true };
      var day = /^\d{4}-\d{2}-\d{2}$/.test(t.date || '') ? t.date : today();
      var before = (window.bpNotesGet ? bpNotesGet() : []).map(function (n) { return n.id; });
      await window.bpNoteAdd(day, 'todo', text, t.time || '');
      var n = (window.bpNotesGet ? bpNotesGet() : []).filter(function (x) { return before.indexOf(x.id) < 0; })[0];
      if (window._bpCurView === 'calendar' && window.bpDrawCalendar) try { bpDrawCalendar(); } catch (e) {}
      var when = (function () { var d = new Date(day + 'T12:00:00'), t0 = new Date(today() + 'T12:00:00'), n = Math.round((d - t0) / 864e5);
        var w = n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 && n < 7 ? d.toLocaleDateString('en-US', { weekday: 'long' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        var tm = /^(\d{1,2}):(\d{2})$/.exec(t.time || ''); if (tm) { var h = +tm[1]; w += ' at ' + ((h % 12) || 12) + (tm[2] !== '00' ? ':' + tm[2] : '') + (h < 12 ? ' AM' : ' PM'); }
        return w; })();
      return { t: 'Added a to-do for ' + when + ': ' + text + '.', cel: ['To-do added', text],
        undo: n && window.bpNoteDel ? function () { try { bpNoteDel(n.id); } catch (e) {} } : null, open: function () { bpNav('calendar'); } };
    },
    /* hours for someone on the crew, through Log hours (it works out what the day cost) */
    hours: async function (t) {
      var h = +t.hours || 0, ot = +t.ot || 0; if (!(h > 0 || ot > 0)) return { t: 'How many hours, and for who?', fail: true };
      var emps = window.bpEmpsActive ? bpEmpsActive() : [], e = best(emps, t.person, function (x) { return x.name; });
      if (!e) return { t: 'I couldn’t find ' + (t.person || 'that person') + ' under Employees. Add them there first.', fail: true };
      var j = t.job ? anyJob(t.job) : null;
      if (!window.bpHoursOpen) return { t: 'Hours aren’t available here.', fail: true };
      window.bpHoursOpen(j ? j.id : undefined); await until(function () { return $('hr-emp'); });
      setVal('hr-emp', e.id); if (j) setVal('hr-job', j.id); if (/^\d{4}-\d{2}-\d{2}$/.test(t.date || '')) setVal('hr-day', t.date);
      setVal('hr-h', h || ''); setVal('hr-ot', ot || '');
      if (window.bpHoursSave) bpHoursSave();
      var sh = await saved('hr-emp', 6000); if (!sh.ok) { closeModal(); return { t: 'I couldn\u2019t log those hours: ' + sh.why, fail: true }; }
      return { t: 'Logged ' + (h + ot) + ' hrs for ' + e.name + (j ? ' on ' + j.name : '') + (t.date && t.date !== today() ? ' (' + t.date + ')' : '') + '.', open: function () { bpNav('employees'); setTimeout(function () { if (window.bpCrewTab) bpCrewTab('hours'); }, 200); } };
    },
    /* a phase of the job's plan marked done (portal/progress.js) */
    phase: async function (t) {
      var j = anyJob(t.job, t.customer); if (!j) return { t: 'Which job? I couldn’t match it.', fail: true };
      var ph = j.plan && j.plan.phases || [];
      var p = t.phase ? best(ph, t.phase, function (x) { return x.name; }) : ph.filter(function (x) { return !x.doneAt; })[0];
      if (!p) return { t: (j.name || 'That job') + ' has no phase like that. Set up its phases on the project page.', fail: true };
      if (p.doneAt) return { t: p.name + ' on ' + j.name + ' is already done.' };
      window.bpPlanToggle(j.id, p.key);
      return { t: 'Marked ' + p.name + ' done on ' + j.name + '.', undo: function () { window.bpPlanToggle(j.id, p.key); }, open: function () { if (window.bpProjOpen) bpProjOpen(j.id); } };
    },
    /* a job's order list sent to the supplier, or the materials in */
    order: async function (t) {
      var j = anyJob(t.job, t.customer); if (!j) return { t: 'Which job’s order list?', fail: true };
      var st = /receiv|arriv|deliver|in\b/i.test(t.status || '') ? 'received' : 'sent';
      if (!(j.materials && (j.materials.items || []).length)) return { t: j.name + ' has no order list yet.', fail: true };
      var was = j.materials.status || 'draft';
      if (window.ML && ML.status) ML.status(j.id, st);
      return { t: (st === 'sent' ? 'Marked ' + j.name + '’s order list as ordered.' : 'Marked ' + j.name + '’s materials as received.'), undo: function () { if (window.ML && ML.status) ML.status(j.id, was); }, open: function () { bpNav('matlists'); setTimeout(function () { ML.open = j.id; window.bpMatLists && bpMatLists(); }, 200); } };
    },
    /* a visit: it can text the customer, so she fills it in and the owner books it */
    visit: async function (t) {
      bpNav('calendar'); await wait(500);
      if (!window.bpOpenBook) return { t: 'The calendar isn’t available here.', fail: true };
      bpOpenBook('inspection'); await until(function () { return $('bpx-bk-title'); }, 6000);
      var c = await contactFor(t.customer);
      if (c && $('bpx-bk-contact')) { $('bpx-bk-contact').value = c.id; $('bpx-bk-contact').dispatchEvent(new Event('change', { bubbles: true })); }
      var tm = t.time && t.time.length === 4 ? '0' + t.time : t.time;
      setVal('bpx-bk-title', t.title); setVal('bpx-bk-addr', t.address);
      setVal('bpx-bk-date', t.date); setVal('bpx-bk-time', tm);
      await until(function () { var el = $('bpx-bk-slots'); return $('bpx-bk-mday') || (el && (el.querySelector('.mdt3') || !/Finding/.test(el.textContent))); }, 6000);
      if ($('bpx-bk-mday')) { setVal('bpx-bk-mday', t.date); setVal('bpx-bk-mtime', tm); }
      else if (t.date) {
        var pick = function (sel) { var b = document.querySelector('#bpx-bk-slots ' + sel); if (b) b.click(); return !!b; };
        if (pick('[data-m="' + t.date.slice(0, 7) + '"]') && pick('[data-d="' + t.date + '"]') && tm) {
          var bs = document.querySelectorAll('#bpx-bk-slots [data-t]');
          Array.prototype.some.call(bs, function (b) { var d = new Date(b.getAttribute('data-t')), hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); if (hm === tm) { b.click(); return true; } return false; });
        }
      }
      told('the visit' + (t.customer ? ' for ' + t.customer : ''), 'Book');
      return { t: 'The visit' + (t.customer ? ' for ' + t.customer : '') + ' is filled in. Booking it can text them, so tap Book when it looks right.', ready: true };
    },
    /* the estimate is saved as a draft; sending it to the customer is one tap */
    estimate: async function (t) {
      if (!window.bpQuoteDraft) return { t: 'Estimates aren’t available here.', fail: true };
      var c = await contactFor(t.customer);
      var id = await bpQuoteDraft(c ? c.id : null, { customer: t.customer, title: t.title, addr: t.address, note: t.note, lines: t.lines || [] });
      var tot = (t.lines || []).reduce(function (a, l) { return a + (+l.price || 0); }, 0);
      return { t: 'Made the estimate' + (t.customer ? ' for ' + t.customer : '') + (tot ? ' (' + money(tot) + ')' : '') + '. It’s saved as a draft.', cel: ['Estimate drafted', t.customer || ''],
        open: function () { if (window.bpQuoteOpen) bpQuoteOpen(id, 'view'); },
        send: window.BPQ && BPQ.send ? function () { if (window.bpQuoteOpen) bpQuoteOpen(id, 'view'); setTimeout(function () { BPQ.send(); }, 450); } : null, sendT: 'Send it to ' + (t.customer ? String(t.customer).split(' ')[0] : 'them') };
    },
    /* the invoice, filled in; it goes to the customer, so the owner sends it */
    invoice: async function (t) {
      if (!window.bpInvOpen) return { t: 'Invoices aren’t available here.', fail: true };
      var j = jobFor(t.job, t.customer), c = (j && j.contactId) ? null : await contactFor(t.customer || (j && j.name));
      await bpInvOpen(j && j.contactId ? j.contactId : (c ? c.id : null), j ? j.id : null);
      var Q = window.BPQ;
      if (t.amount && Q && Q.inv) {
        Q.inv.lines = [{ id: 'il' + Date.now().toString(36), name: t.what || (j ? (j.title || 'Project') : 'Invoice'), desc: '', qty: 1, price: t.amount }];
        Q.inv.baseManual = false; if (Q.inv.contactId) Q.inv.step = 'amt';
        if (Q.invType) Q.invType('full');
      }
      told('the invoice' + (t.customer || (j && j.name) ? ' for ' + (t.customer || j.name) : '') + (t.amount ? ' (' + money(t.amount) + ')' : ''), 'Confirm and send');
      return { t: 'The invoice' + (t.customer || (j && j.name) ? ' for ' + (t.customer || j.name) : '') + (t.amount ? ' (' + money(t.amount) + ')' : '') + ' is ready. It goes to the customer, so tap Confirm and send when it looks right.', ready: true };
    }
  };

  /* what she did, in the chat, with Undo / Open / Send */
  function say(node, r) {
    if (!node || !node.parentNode || !r) return;
    var box = document.createElement('div'); box.className = 'oaw-did' + (r.fail ? ' no' : r.ready ? ' ready' : '');
    box.innerHTML = '<span class="oaw-did-i" aria-hidden="true">' + (r.fail ? '!' : r.ready ? '•' : '✓') + '</span><span class="oaw-did-t"></span>';
    box.querySelector('.oaw-did-t').textContent = r.t;
    var row = document.createElement('div'); row.className = 'oaw-did-b';
    var btn = function (label, fn, cls) { var b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (cls) b.className = cls; b.onclick = function () { try { fn(b); } catch (e) {} }; row.appendChild(b); return b; };
    if (r.send) btn(r.sendT || 'Send it', function (b) { b.disabled = true; r.send(); }, 'pri');
    if (r.open) btn('Open', function () { if (phone() && window.bpShell && bpShell.aiClose) bpShell.aiClose(); r.open(); });
    if (r.undo) btn('Undo', function (b) { r.undo(); b.disabled = true; b.textContent = 'Undone'; box.classList.add('undone'); });
    if (row.childNodes.length) box.appendChild(row);
    node.appendChild(box);
    var log = node.closest && node.closest('.oaw-log, .oaw-msgs, .oaw-body'); if (log) log.scrollTop = log.scrollHeight;
  }

  window.bpLisaDo = async function (task, node) {
    var list = Array.isArray(task) ? task : [task];
    for (var i = 0; i < list.length && i < 5; i++) {
      var t = list[i], f = t && DO[t.type]; if (!f) continue;
      var opens = t.type === 'visit' || t.type === 'invoice';
      if (opens && phone() && window.bpShell && bpShell.aiClose) bpShell.aiClose();   /* the form needs the screen */
      var r;
      try { r = await f(t); } catch (e) { r = { t: 'I couldn’t do that one. Try it from the menu.', fail: true }; }
      if (r && !r.fail && r.cel && window.bpCelebrate) try { bpCelebrate(r.cel[0], r.cel[1] || '', {}); } catch (e) {}
      say(node, r);
    }
  };

  /* ------------------------------------------------------- the mic --- */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function css() {
    if ($('bpLisaCss')) return;
    var s = document.createElement('style'); s.id = 'bpLisaCss';
    s.textContent = '.oaw-mic{flex:none;width:42px;height:42px;border-radius:50%;border:0;display:grid;place-items:center;cursor:pointer;background:rgba(22,199,154,.1);color:#0F8A6C;padding:0;transition:background .2s,color .2s}'
      + '.oaw-mic svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'
      + '.oaw-mic.on{background:#16C79A;color:#fff;animation:oawMic 1.2s ease-out infinite}'
      + '@keyframes oawMic{0%{box-shadow:0 0 0 0 rgba(22,199,154,.5)}80%{box-shadow:0 0 0 12px rgba(22,199,154,0)}100%{box-shadow:0 0 0 0 rgba(22,199,154,0)}}'
      + '.oaw-redo{all:unset;margin-top:6px;color:#0F8A6C;font-weight:600;cursor:pointer;font-size:14px}'
      + '.oaw-did{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px;margin-top:10px;padding:10px 12px;border-radius:14px;background:#E8F9F4;color:#1F2125;font-size:14px;line-height:1.4;white-space:normal}'
      + '.oaw-did.ready{background:#F3F5F7}.oaw-did.no{background:#F4F6F9}.oaw-did.undone{opacity:.6}'
      + '.oaw-did-i{flex:none;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#16C79A;color:#1F2125;font-weight:800;font-size:12px}'
      + '.oaw-did.ready .oaw-did-i{background:#16C79A;color:#fff}.oaw-did.no .oaw-did-i{background:#C9D2DE;color:#1F2125}'
      + '.oaw-did-t{flex:1;min-width:0}'
      + '.oaw-did-b{flex-basis:100%;display:flex;gap:6px;padding-left:28px}'
      + '.oaw-did-b button{all:unset;cursor:pointer;height:30px;padding:0 12px;border-radius:999px;background:#fff;border:1px solid #DEE3EA;font-size:13px;font-weight:650;color:#1F2125;display:inline-flex;align-items:center}'
      + '.oaw-did-b button.pri{background:#16C79A;border-color:transparent;font-weight:700}.oaw-did-b button[disabled]{opacity:.55;cursor:default}'
      + '.bpx-dark .oaw-did{background:#20302B;color:#E8ECF3}.bpx-dark .oaw-did.ready{background:#20263A}.bpx-dark .oaw-did.no{background:#24272B}.bpx-dark .oaw-did-b button{background:#24272B;border-color:#34383E;color:#E8ECF3}'
      + '.bp-lisa-fill{animation:bpLisaFill 2.2s ease-out}'
      + '@keyframes bpLisaFill{0%{box-shadow:0 0 0 0 rgba(22,199,154,.0)}20%{box-shadow:0 0 0 4px rgba(22,199,154,.45)}100%{box-shadow:0 0 0 0 rgba(22,199,154,0)}}'
      + '@media (prefers-reduced-motion:reduce){.oaw-mic.on,.bp-lisa-fill{animation:none}}';
    document.head.appendChild(s);
  }
  function mic() {
    var row = document.querySelector('.oaw-in'), inp = $('oawIn');
    if (!row || !inp || row.querySelector('.oaw-mic') || !SR) return;
    css();
    var b = document.createElement('button'); b.type = 'button'; b.className = 'oaw-mic'; b.setAttribute('aria-label', 'Talk to ' + NAME());
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
    row.insertBefore(b, inp);
    var rec = null, said = '';
    b.onclick = function () {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false; said = '';
      rec.onresult = function (e) { said = ''; for (var i = 0; i < e.results.length; i++) said += e.results[i][0].transcript; inp.value = said; };
      rec.onerror = function (e) { if (e.error === 'not-allowed' && window.bpToast) bpToast('Allow the microphone to talk to ' + NAME() + '.', 'error'); };
      rec.onend = function () { b.classList.remove('on'); rec = null; if (said.trim() && window.bpLisaAsk) window.bpLisaAsk(said.trim()); };
      b.classList.add('on'); inp.placeholder = 'Listening…';
      try { rec.start(); } catch (e) { b.classList.remove('on'); rec = null; }
      setTimeout(function () { inp.placeholder = 'Ask ' + NAME() + ' anything'; }, 6000);
    };
  }
  var tries = 0; (function go() { mic(); if (!document.querySelector('.oaw-mic') && SR && ++tries < 40) setTimeout(go, 500); })();
})();
