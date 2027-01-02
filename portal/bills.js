/* ==================================================================
   Finances > Bills: what the business owes, and when (2027-01-02)

   A bill is a supplier invoice, the rent, the insurance: money that has to
   go out by a date. It is not an expense until it is paid, so an open bill
   never touches the profit numbers. "Mark paid" books it in Finances as a
   normal expense (on the job, when the bill belongs to one) and, for a bill
   that repeats, puts the next one on the list.

   Nothing here moves money. It is the list, the due dates and the books.

   Rows live in public.portal_bills (owner and office staff only). A bill
   taken off the list is kept with status 'void', never removed. In the
   signed-out sample app the list lives in this browser only.
   ================================================================== */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var money = function (n) { return window.bpMoneyFmt ? bpMoneyFmt(n) : '$' + (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US'); };
  var $ = function (id) { return document.getElementById(id); };
  var B = window.BP_BILLS = { list: null, busy: false, err: '', paidShown: 10, owner: null };
  var DAY = 864e5;
  var REPEAT = { weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };
  var PAID_WITH = ['Bank transfer', 'Check', 'Debit card', 'Credit card', 'Cash', 'Other'];

  function live() { return !!(window.BP_LIVE && window.BP_SB && BP_SB.from); }
  function crew() { return !!(window.bpTeamIsCrew && bpTeamIsCrew()); }
  function owner() { return (window.bpOwnerId && bpOwnerId()) || null; }
  function area() { return $('bpxViewArea'); }
  function toast(t, kind) { if (window.bpToast) bpToast(t, kind || 'success'); }
  function ymd(t) { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function at(s) { return new Date(String(s).slice(0, 10) + 'T12:00:00').getTime(); }
  function today() { return ymd(Date.now()); }
  function daysTo(due) { return Math.round((at(due) - at(today())) / DAY); }
  function pretty(s) { var d = new Date(at(s)), y = d.getFullYear() !== new Date().getFullYear(); return d.toLocaleDateString('en-US', y ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' }); }
  function uid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'b' + Date.now() + Math.random().toString(16).slice(2, 8); }
  /* the next due date of a repeating bill: same day next period, clamped to the month's length */
  function nextDue(due, repeat) {
    var d = new Date(at(due));
    if (repeat === 'weekly') return ymd(d.getTime() + 7 * DAY);
    if (repeat === 'yearly') { var y = new Date(d.getFullYear() + 1, d.getMonth(), 1, 12), ly = new Date(y.getFullYear(), y.getMonth() + 1, 0).getDate(); return ymd(new Date(y.getFullYear(), y.getMonth(), Math.min(d.getDate(), ly), 12).getTime()); }
    var m = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12), last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    return ymd(new Date(m.getFullYear(), m.getMonth(), Math.min(d.getDate(), last), 12).getTime());
  }
  B.nextDue = nextDue;

  /* ---------------------------------------------------------------- data --- */
  var LS = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  function cacheKey() { return live() ? 'bpBillsCache:' + (owner() || '') : 'bpBillsLocal'; }
  function keep() { LS.set(cacheKey(), B.list || []); }
  function clean(r) {
    return { id: r.id, vendor: String(r.vendor || ''), amount: +r.amount || 0, due: String(r.due || '').slice(0, 10), category: r.category || 'Other', job_id: r.job_id || '', job_name: r.job_name || '',
      note: r.note || '', repeat: REPEAT[r.repeat] ? r.repeat : '', status: r.status === 'paid' ? 'paid' : r.status === 'void' ? 'void' : 'open', paid_at: r.paid_at || null, paid_with: r.paid_with || '', book_key: r.book_key || '' };
  }
  function load() {
    if (!live()) { B.list = (LS.get('bpBillsLocal') || []).map(clean); B.err = ''; return Promise.resolve(); }
    if (B.owner !== owner()) { B.owner = owner(); B.list = null; }
    if (!B.list) { var c = LS.get(cacheKey()); if (c) B.list = c.map(clean); }
    return BP_SB.from('portal_bills').select('*').neq('status', 'void').order('due', { ascending: true }).limit(1000).then(function (r) {
      if (r.error) { B.err = 'Your bills couldn\u2019t be loaded just now. Check your connection and open this page again.'; if (!B.list) B.list = []; return; }
      B.err = ''; B.list = (r.data || []).map(clean); keep();
    }, function () { B.err = 'Your bills couldn\u2019t be loaded just now. Check your connection and open this page again.'; if (!B.list) B.list = []; });
  }
  /* every write goes to the server first; the list on screen changes only when it is saved */
  function put(row, isNew) {
    if (!live()) { var l = B.list || (B.list = []); var i = l.findIndex(function (x) { return x.id === row.id; }); if (i < 0) l.push(clean(row)); else l[i] = clean(Object.assign({}, l[i], row)); keep(); return Promise.resolve(true); }
    var q = isNew ? BP_SB.from('portal_bills').insert(Object.assign({ owner: owner() }, row)).select('*').single()
      : BP_SB.from('portal_bills').update(row).eq('id', row.id).select('*').single();
    return q.then(function (r) {
      if (r.error || !r.data) return false;
      var l = B.list || (B.list = []), c = clean(r.data), i = l.findIndex(function (x) { return x.id === c.id; });
      if (i < 0) l.push(c); else l[i] = c;
      keep(); return true;
    }, function () { return false; });
  }
  function byId(id) { return (B.list || []).filter(function (x) { return x.id === id; })[0]; }

  /* ---------------------------------------------------------- the books --- */
  function noteOf(b) { return b.vendor + (b.note ? ' \u00b7 ' + b.note : ''); }
  /* paid: one expense, on the job when the bill names one that still exists, in Finances otherwise */
  function book(b, when, paidWith) {
    var amt = Math.round(b.amount * 100) / 100;
    if (b.job_id && window.bpJobsGet && window.bpJobsSet) {
      var jobs = bpJobsGet(), j = jobs.filter(function (x) { return String(x.id) === String(b.job_id); })[0];
      if (j) {
        j.expenses = (j.expenses || []).filter(function (e) { return e.key !== 'bill:' + b.id; });
        j.expenses.push({ cat: b.category, amt: amt, note: noteOf(b), key: 'bill:' + b.id, when: when, paidWith: paidWith || '' });
        bpJobsSet(jobs); return 'job:' + j.id;
      }
    }
    if (!window.bpFinGet || !window.bpFinSet) return '';
    var fin = bpFinGet().filter(function (f) { return f.billId !== b.id; });
    var e = { id: 'f' + Date.now(), kind: 'expense', amount: amt, category: b.category, note: noteOf(b), when: when, billId: b.id, paidWith: paidWith || '' };
    fin.unshift(e); bpFinSet(fin); return 'fin:' + e.id;
  }
  function unbook(b) {
    if (window.bpJobsGet && window.bpJobsSet) {
      var jobs = bpJobsGet(), hit = false;
      jobs.forEach(function (j) { var n = (j.expenses || []).length; if (n) { j.expenses = j.expenses.filter(function (e) { return e.key !== 'bill:' + b.id; }); if (j.expenses.length !== n) hit = true; } });
      if (hit) bpJobsSet(jobs);
    }
    if (window.bpFinGet && window.bpFinSet) {
      var fin = bpFinGet(), left = fin.filter(function (f) { return f.billId !== b.id; });
      if (left.length !== fin.length) bpFinSet(left);
    }
  }

  /* --------------------------------------------------------------- page --- */
  function sums() {
    var l = (B.list || []).filter(function (x) { return x.status !== 'void'; }), open = l.filter(function (x) { return x.status === 'open'; }), paid = l.filter(function (x) { return x.status === 'paid'; });
    var t = function (a) { return a.reduce(function (s, x) { return s + x.amount; }, 0); };
    var late = open.filter(function (x) { return daysTo(x.due) < 0; }), week = open.filter(function (x) { var d = daysTo(x.due); return d >= 0 && d <= 7; });
    var m0 = new Date(); m0 = new Date(m0.getFullYear(), m0.getMonth(), 1).getTime();
    var pm = paid.filter(function (x) { return x.paid_at && new Date(x.paid_at).getTime() >= m0; });
    open.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
    paid.sort(function (a, b) { return String(b.paid_at || '').localeCompare(String(a.paid_at || '')); });
    return { open: open, paid: paid, late: late, week: week, owed: t(open), lateAmt: t(late), weekAmt: t(week), paidMonth: t(pm), paidMonthN: pm.length };
  }
  B.sums = function () { return B.list ? sums() : null; };
  function whenText(b) {
    var d = daysTo(b.due);
    if (d < 0) return '<b class="bl-late">' + (-d) + (d === -1 ? ' day' : ' days') + ' late</b>';
    if (d === 0) return '<b class="bl-late">due today</b>';
    if (d === 1) return 'due tomorrow';
    if (d <= 14) return 'due in ' + d + ' days';
    return 'due ' + esc(pretty(b.due));
  }
  function row(b) {
    var paid = b.status === 'paid';
    var sub = [esc(b.category), paid ? 'paid ' + esc(pretty(ymd(new Date(b.paid_at || Date.now()).getTime()))) + (b.paid_with ? ' \u00b7 ' + esc(b.paid_with) : '') : whenText(b) + (daysTo(b.due) <= 14 ? ' \u00b7 ' + esc(pretty(b.due)) : ''),
      b.job_name ? esc(b.job_name) : '', b.repeat ? esc(REPEAT[b.repeat].toLowerCase()) : ''].filter(Boolean).join(' \u00b7 ');
    return '<div class="bl-row' + (paid ? ' paid' : '') + '" data-bill="' + esc(b.id) + '"><span class="bl-ic"><span class="ms">' + (paid ? 'check' : b.repeat ? 'event_repeat' : 'receipt_long') + '</span></span>'
      + '<div class="bl-t"><b>' + esc(b.vendor) + '</b><small>' + sub + '</small>' + (b.note ? '<small class="bl-note">' + esc(b.note) + '</small>' : '') + '</div>'
      + '<div class="bl-a">' + money(b.amount) + '</div>'
      + '<div class="bl-acts">' + (paid ? '<button class="bpx-rowbtn" onclick="BP_BILLS.unpay(\'' + esc(b.id) + '\')">Undo paid</button>'
        : '<button class="bl-pay" onclick="BP_BILLS.payOpen(\'' + esc(b.id) + '\')"><span class="ms">check</span>Mark paid</button>'
          + '<button class="bpx-rowbtn" onclick="BP_BILLS.edit(\'' + esc(b.id) + '\')">Edit</button>') + '</div></div>';
  }
  function group(title, items, note) {
    if (!items.length) return '';
    return '<div class="bl-grp"><span>' + title + '</span><span>' + (note || '') + money(items.reduce(function (s, x) { return s + x.amount; }, 0)) + '</span></div>' + items.map(row).join('');
  }
  function css() {
    if ($('bl-css')) return;
    var c = document.createElement('style'); c.id = 'bl-css';
    c.textContent = '#bpx .bl-grp{display:flex;justify-content:space-between;gap:12px;margin:16px 0 6px;font-size:12px;font-weight:650;letter-spacing:.02em;color:var(--grey,#5B6472)}#bpx .bl-grp:first-child{margin-top:0}'
      + '#bpx .bl-row{display:flex;align-items:center;gap:12px;padding:12px 14px;margin-top:8px;border:1px solid var(--line,#E3E7EC);border-radius:14px;background:var(--card,#fff)}'
      + '#bpx .bl-ic{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:10px;background:#F1F3F6;color:#1F2125}#bpx .bl-ic .ms{font-size:20px}'
      + '#bpx .bl-t{flex:1;min-width:0}#bpx .bl-t b{display:block;font-size:14.5px;font-weight:650;color:var(--ink,#1F2125);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '#bpx .bl-t small{display:block;margin-top:2px;font-size:12.5px;color:var(--grey,#5B6472)}#bpx .bl-t small b.bl-late{display:inline;font-size:inherit;color:var(--ink,#1F2125);font-weight:700}#bpx .bl-t small.bl-note{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '#bpx .bl-a{flex:none;font-size:15px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ink,#1F2125)}'
      + '#bpx .bl-acts{flex:none;display:flex;gap:6px;align-items:center}#bpx .bl-acts .bpx-rowbtn{margin:0}'
      + '#bpx .bl-pay{display:inline-flex;align-items:center;gap:5px;padding:7px 12px;border:0;border-radius:999px;background:#17C796;color:#07402F;font:650 13px/1 inherit;cursor:pointer}#bpx .bl-pay .ms{font-size:16px}#bpx .bl-pay:hover{background:#13B98A}#bpx .bl-pay:active{transform:translateY(1px)}'
      + '#bpx .bl-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}#bpx .bl-addbtn{padding:9px 15px;font-size:13.5px}'
      + '#bpx .bl-row.paid .bl-a{color:var(--grey,#5B6472)}'
      + '#bpx .bl-more{display:block;margin:12px auto 0}'
      + '#bpx .bl-fine{margin:12px 0 0;font-size:12.5px;color:var(--grey,#5B6472)}'
      + '#bpx .bl-err{margin:0 0 12px;padding:12px 14px;border-radius:12px;background:#F1F3F6;font-size:13.5px;color:var(--ink,#1F2125)}'
      + '#bpx .bl-strip{display:flex;align-items:center;gap:12px;width:100%;margin:0 0 14px;padding:12px 14px;border:1px solid var(--line,#E3E7EC);border-radius:14px;background:var(--card,#fff);font:inherit;text-align:left;color:var(--ink,#1F2125);cursor:pointer}#bpx .bl-strip:hover{border-color:#C9D0D8}'
      + '#bpx .bl-strip>.ms:first-child{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#F1F3F6;font-size:20px}#bpx .bl-strip>span:nth-child(2){flex:1;min-width:0}#bpx .bl-strip b{display:block;font-size:14px;font-weight:650}#bpx .bl-strip small{display:block;margin-top:2px;font-size:12.5px;color:var(--grey,#5B6472)}#bpx .bl-strip>.ms:last-child{color:var(--grey,#5B6472)}'
      + '.bl-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.bl-form select,.bl-form input{width:100%;padding:11px 12px;border:1px solid var(--line,#E3E7EC);border-radius:9px;font-family:inherit;font-size:14px;background:#fff;color:var(--ink,#1F2125);box-sizing:border-box}'
      + '.bl-form .bl-hint{margin:8px 0 0;font-size:12.5px;color:var(--grey,#5B6472)}.bl-form .bl-del{margin-right:auto}'
      + '@media (max-width:640px){#bpx .bl-row{flex-wrap:wrap}#bpx .bl-acts{width:100%;padding-left:50px}.bl-two{grid-template-columns:1fr}}';
    document.head.appendChild(c);
  }
  function draw() {
    var el = area(); if (!el) return; css();
    if (crew()) { el.innerHTML = '<div class="bpx-panel"><div class="bpx-empty2">Bills are for the owner and office staff.</div></div>'; if (window.bpSpin) bpSpin(false); return; }
    var S = sums(), now = new Date();
    var st = function (l, v, n) { return '<div class="bpx-stat"><div class="lbl">' + l + '</div><div class="val">' + v + '</div><div class="note">' + n + '</div></div>'; };
    var soon = S.open.filter(function (x) { var d = daysTo(x.due); return d >= 0 && d <= 7; }), later = S.open.filter(function (x) { return daysTo(x.due) > 7; });
    var kpi = '<div class="bpx-stats">'
      + st('To pay', money(S.owed), S.open.length + (S.open.length === 1 ? ' open bill' : ' open bills'))
      + st('Late', money(S.lateAmt), S.late.length ? S.late.length + (S.late.length === 1 ? ' bill past its date' : ' bills past their date') : 'nothing late')
      + st('Due in 7 days', money(S.weekAmt), S.week.length + (S.week.length === 1 ? ' bill' : ' bills'))
      + st('Paid this month', money(S.paidMonth), S.paidMonthN + ' in ' + now.toLocaleDateString('en-US', { month: 'long' }))
      + '</div>';
    var open = S.open.length ? group('Late', S.late) + group('Due in the next 7 days', soon) + group('Later', later)
      : '<div class="fl-empty">No bills waiting. Add one when a supplier invoice, the rent or the insurance comes in, and it shows here with its due date.</div>';
    var paid = S.paid.slice(0, B.paidShown);
    el.innerHTML = '<div class="bl">' + (B.err ? '<div class="bl-err">' + esc(B.err) + '</div>' : '') + kpi
      + '<div class="bpx-panel"><div class="bl-head"><div class="bpx-ptitle" style="margin:0">Bills to pay<span class="lg2" style="margin-left:8px">soonest first</span></div>'
      + '<button type="button" class="bl-pay bl-addbtn" onclick="BP_BILLS.add()"><span class="ms">add</span>Add a bill</button></div>' + open
      + '<p class="bl-fine">A bill counts as an expense on the day you mark it paid, so your profit shows money that has really gone out. Marking a bill paid records it in your books; it does not move money.</p></div>'
      + (S.paid.length ? '<div class="bpx-panel"><div class="bpx-ptitle">Paid<span class="lg2">' + S.paid.length + (S.paid.length === 1 ? ' bill' : ' bills') + ', newest first</span></div>' + paid.map(row).join('')
        + (S.paid.length > paid.length ? '<button class="bpx-btn ghost bl-more" onclick="BP_BILLS.more()">Show more</button>' : '') + '</div>' : '')
      + '</div>';
    if (window.bpSpin) bpSpin(false);
  }
  window.bpBills = function () {
    css();
    if (B.list) draw();
    load().then(function () { if (window._bpCurView === 'finbills' || !window._bpCurView) draw(); });
  };
  B.more = function () { B.paidShown += 20; draw(); };

  /* ------------------------------------------------------- add and edit --- */
  function vendors() {
    var seen = {}, out = [];
    (B.list || []).forEach(function (x) { var k = x.vendor.toLowerCase(); if (x.vendor && !seen[k]) { seen[k] = 1; out.push(x.vendor); } });
    return out.slice(0, 60);
  }
  function jobOpts(sel) {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var act = jobs.filter(function (j) { return j.status !== 'done' || String(j.id) === String(sel); }).slice(0, 80);
    return '<option value="">Not for one job</option>' + act.map(function (j) { return '<option value="' + esc(j.id) + '"' + (String(j.id) === String(sel) ? ' selected' : '') + '>' + esc((j.name || 'Job') + (j.title ? ' \u2014 ' + j.title : '')) + '</option>'; }).join('');
  }
  function form(b) {
    var isNew = !b; b = b || { vendor: '', amount: '', due: today(), category: 'Materials', job_id: '', repeat: '', note: '' };
    var cats = window.bpCatOpts ? bpCatOpts(b.category) : '<option>' + esc(b.category) + '</option>';
    window.bpModal('<div class="bl-form"><h3>' + (isNew ? 'Add a bill' : 'Edit bill') + '</h3><div class="bpx-sub">Something you owe and when it is due. It becomes an expense when you mark it paid.</div>'
      + '<label for="bl-vendor">Who it is from</label><input id="bl-vendor" list="bl-vendors" maxlength="120" placeholder="e.g. ABC Supply" value="' + esc(b.vendor) + '"><datalist id="bl-vendors">' + vendors().map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>'
      + '<div class="bl-two"><div><label for="bl-amt">Amount</label><input id="bl-amt" inputmode="decimal" placeholder="$0" value="' + (b.amount ? esc(b.amount) : '') + '"></div>'
      + '<div><label for="bl-due">Due</label><input type="date" id="bl-due" value="' + esc(b.due) + '"></div></div>'
      + '<div class="bl-two"><div><label for="bl-cat">Category</label><select id="bl-cat">' + cats + '</select></div>'
      + '<div><label for="bl-rep">Repeats</label><select id="bl-rep"><option value="">One time</option>' + Object.keys(REPEAT).map(function (k) { return '<option value="' + k + '"' + (b.repeat === k ? ' selected' : '') + '>' + REPEAT[k] + '</option>'; }).join('') + '</select></div></div>'
      + '<label for="bl-job">Job</label><select id="bl-job">' + jobOpts(b.job_id) + '</select>'
      + '<label for="bl-note">Note</label><input id="bl-note" maxlength="500" placeholder="Invoice number, what it was for" value="' + esc(b.note) + '">'
      + '<p class="bl-hint">A bill that repeats puts the next one on the list each time you mark it paid.</p>'
      + '<div class="bpx-mmsg" id="bpx-mmsg"></div>'
      + '<div class="row">' + (isNew ? '' : '<button class="bpx-btn ghost bl-del" onclick="BP_BILLS.remove(\'' + esc(b.id) + '\')">Remove</button>')
      + '<button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button class="bpx-btn" id="bl-save" onclick="BP_BILLS.save(\'' + (isNew ? '' : esc(b.id)) + '\')">' + (isNew ? 'Add bill' : 'Save') + '</button></div></div>');
    var v = $('bl-vendor'); if (v && isNew) try { v.focus(); } catch (e) {}
  }
  function say(t) { var m = $('bpx-mmsg'); if (m) { m.style.color = '#1F2125'; m.textContent = t; } }
  function lock(id, on, label) { var b = $(id); if (b) { b.disabled = !!on; if (label) b.textContent = label; } }
  B.add = function () { css(); form(null); };
  B.edit = function (id) { var b = byId(id); if (b) { css(); form(b); } };
  B.save = function (id) {
    if (B.busy) return;
    var vendor = String(($('bl-vendor') || {}).value || '').trim(), amt = window.bpParseMoney ? bpParseMoney(($('bl-amt') || {}).value) : +($('bl-amt') || {}).value || 0, due = ($('bl-due') || {}).value || '';
    if (!vendor) return say('Say who the bill is from.');
    if (!(amt > 0)) return say('Enter the amount.');
    if (amt > 9999999) return say('That amount is too large.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return say('Pick the date it is due.');
    var jid = ($('bl-job') || {}).value || '', jobs = (window.bpJobsGet && bpJobsGet()) || [], j = jobs.filter(function (x) { return String(x.id) === String(jid); })[0];
    var row = { id: id || uid(), vendor: vendor.slice(0, 120), amount: Math.round(amt * 100) / 100, due: due, category: ($('bl-cat') || {}).value || 'Other', job_id: j ? String(j.id) : null, job_name: j ? String((j.name || 'Job') + (j.title ? ' \u2014 ' + j.title : '')).slice(0, 160) : null,
      repeat: ($('bl-rep') || {}).value || null, note: String(($('bl-note') || {}).value || '').trim().slice(0, 500) || null };
    if (!id) row.status = 'open';
    B.busy = true; lock('bl-save', true, 'Saving\u2026');
    put(row, !id).then(function (ok) {
      B.busy = false;
      if (!ok) { lock('bl-save', false, id ? 'Save' : 'Add bill'); return say('That didn\u2019t save. Check your connection and try again.'); }
      bpCloseModal(); draw(); toast(id ? 'Bill saved.' : 'Bill added. Due ' + pretty(due) + '.');
    });
  };
  B.remove = function (id) {
    var b = byId(id); if (!b || B.busy) return;
    if (!confirm('Remove the ' + money(b.amount) + ' bill from ' + b.vendor + '? It comes off your list. Nothing was paid, so your books don\u2019t change.')) return;
    B.busy = true;
    put({ id: id, status: 'void' }, false).then(function (ok) {
      B.busy = false;
      if (!ok) return say('That didn\u2019t save. Check your connection and try again.');
      B.list = (B.list || []).filter(function (x) { return x.id !== id; }); keep();
      bpCloseModal(); draw(); toast('Bill removed.');
    });
  };

  /* ------------------------------------------------------------ paying --- */
  B.payOpen = function (id) {
    var b = byId(id); if (!b) return; css();
    window.bpModal('<div class="bl-form"><h3>Mark paid</h3><div class="bpx-sub">' + esc(b.vendor) + ' \u00b7 ' + money(b.amount) + '. This records the payment in your books as ' + esc(b.category) + (b.job_name ? ' on ' + esc(b.job_name) : '') + '. It does not move money.</div>'
      + '<div class="bl-two"><div><label for="bl-pon">Paid on</label><input type="date" id="bl-pon" max="' + today() + '" value="' + today() + '"></div>'
      + '<div><label for="bl-pw">Paid with</label><select id="bl-pw">' + PAID_WITH.map(function (p) { return '<option>' + p + '</option>'; }).join('') + '</select></div></div>'
      + '<label for="bl-pref">Check number or last four digits (optional)</label><input id="bl-pref" maxlength="20" inputmode="numeric" placeholder="e.g. 1042">'
      + (b.repeat ? '<p class="bl-hint">This bill repeats ' + esc(REPEAT[b.repeat].toLowerCase()) + ': the next one goes on your list, due ' + esc(pretty(nextDue(b.due, b.repeat))) + '.</p>' : '')
      + '<div class="bpx-mmsg" id="bpx-mmsg"></div>'
      + '<div class="row"><button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button class="bpx-btn" id="bl-paybtn" onclick="BP_BILLS.pay(\'' + esc(b.id) + '\')">Mark paid</button></div></div>');
  };
  B.pay = function (id) {
    var b = byId(id); if (!b || B.busy || b.status === 'paid') return;
    var on = ($('bl-pon') || {}).value || today();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on > today()) return say('Pick the day it was paid, today or earlier.');
    var ref = String(($('bl-pref') || {}).value || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 20), pw = (($('bl-pw') || {}).value || 'Other') + (ref ? ' #' + ref : '');
    var when = on === today() ? Date.now() : at(on);
    B.busy = true; lock('bl-paybtn', true, 'Saving\u2026');
    put({ id: id, status: 'paid', paid_at: new Date(when).toISOString(), paid_with: pw.slice(0, 60) }, false).then(function (ok) {
      if (!ok) { B.busy = false; lock('bl-paybtn', false, 'Mark paid'); return say('That didn\u2019t save. Check your connection and try again.'); }
      var key = book(byId(id) || b, when, pw);
      var after = key ? put({ id: id, book_key: key }, false) : Promise.resolve(true);
      var nxt = b.repeat ? nextDue(b.due, b.repeat) : '';
      return after.then(function () {
        if (!nxt) return true;
        return put({ id: uid(), vendor: b.vendor, amount: b.amount, due: nxt, category: b.category, job_id: b.job_id || null, job_name: b.job_name || null, repeat: b.repeat, note: b.note || null, status: 'open' }, true);
      }).then(function (ok2) {
        B.busy = false; bpCloseModal(); draw();
        toast(nxt ? (ok2 ? 'Paid and in your books. The next one is due ' + pretty(nxt) + '.' : 'Paid and in your books. The next one couldn\u2019t be added; add it by hand.') : 'Paid and in your books.', nxt && !ok2 ? 'error' : 'success');
      });
    });
  };
  B.unpay = function (id) {
    var b = byId(id); if (!b || B.busy) return;
    if (!confirm('Undo paid for the ' + money(b.amount) + ' bill from ' + b.vendor + '? It goes back on your to-pay list and the expense comes out of your books.')) return;
    B.busy = true;
    put({ id: id, status: 'open', paid_at: null, paid_with: null, book_key: null }, false).then(function (ok) {
      B.busy = false;
      if (!ok) return toast('That didn\u2019t save. Check your connection and try again.', 'error');
      unbook(b); draw(); toast('Back on your to-pay list.');
    });
  };

  /* --------------------------------------- a line for the Finances overview --- */
  /* "3 bills to pay · $1,240 · 1 late": drawn by the overview when there is anything open */
  window.bpBillsStrip = function () {
    if (crew()) return '';
    if (!B.list) { var c = LS.get(cacheKey()); if (c) B.list = c.map(clean); }
    if (!B._asked && live()) { B._asked = true; load().then(function () { var h = $('blStrip'); if (h) h.outerHTML = window.bpBillsStrip() || '<span id="blStrip"></span>'; }); }
    if (!B.list) return '<span id="blStrip"></span>';
    var S = sums(); if (!S.open.length) return '<span id="blStrip"></span>';
    css();
    return '<button type="button" id="blStrip" class="bl-strip" onclick="bpNav(\'finbills\')"><span class="ms">receipt_long</span><span><b>' + S.open.length + (S.open.length === 1 ? ' bill' : ' bills') + ' to pay \u00b7 ' + money(S.owed) + '</b>'
      + '<small>' + (S.late.length ? S.late.length + ' late' : 'nothing late') + (S.week.length ? ' \u00b7 ' + S.week.length + ' due in the next 7 days' : '') + '</small></span><span class="ms">chevron_right</span></button>';
  };
})();
