/* Add expense: for a job, or for the business (2026-11-30).
   Every "Add expense" button (the phone dashboard, the quick-add menu, Finances → Expenses)
   used to open only the business form: "a cost not tied to a specific job". It now asks first:
     · For a job: pick the job, then amount, category, note and date. It lands in that job's
       expenses (job.expenses), so the job's profit and Finances both count it.
     · Business expense: the existing form (rent, fuel, software…), with repeats.
   bpFinAddOpen('expense', 'general') still opens the business form straight away (Lisa uses it);
   bpFinAddOpen('expense', 'job', jobId) opens the job form with that job picked. */
(function () {
  'use strict';
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var money = function (n) { return window.bpMoneyFmt ? bpMoneyFmt(n) : '$' + (Math.round((+n || 0) * 100) / 100).toLocaleString(); };
  function q(id) { return document.getElementById(id); }
  function jobs() { try { return bpJobsGet() || []; } catch (e) { return []; } }
  function nm(j) { return String(j.name || 'Job').replace(/\s*\((sample|test)\)\s*$/i, '') + (j.title && j.title !== 'Job' ? ' · ' + j.title : ''); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  function chooser() {
    var open = jobs().filter(function (j) { return j.status !== 'lost' && j.status !== 'archived'; }).length;
    bpModal('<div class="xc"><h3>Add expense</h3><div class="bpx-sub">What is this cost for?</div>'
      + '<button type="button" class="xc-opt" onclick="bpFinAddOpen(\'expense\',\'job\')"' + (open ? '' : ' disabled') + '>'
      + '<span class="xc-ic"><span class="ms">construction</span></span><span class="xc-t"><b>For a job</b><small>' + (open ? 'Materials, permits, crew or a sub for one job. Counts toward that job\'s profit.' : 'No jobs yet. Add a job first.') + '</small></span><span class="ms xc-go">chevron_right</span></button>'
      + '<button type="button" class="xc-opt" onclick="bpFinAddOpen(\'expense\',\'general\')">'
      + '<span class="xc-ic biz"><span class="ms">storefront</span></span><span class="xc-t"><b>Business expense</b><small>Not tied to one job: rent, fuel, software, insurance, ads. Can repeat every month.</small></span><span class="ms xc-go">chevron_right</span></button>'
      /* 2026-12-08: or straight from the paper: a receipt, an invoice, a bill (portal/receipts.js) */
      + (window.bpRcOpen ? '<button type="button" class="xc-opt" onclick="bpCloseModal();bpRcOpen()">'
        + '<span class="xc-ic"><span class="ms">document_scanner</span></span><span class="xc-t"><b>Scan a receipt or bill</b><small>A photo or PDF of a receipt, an invoice or any bill. We read it, you pick the job.</small></span><span class="ms xc-go">chevron_right</span></button>' : '')
      + '<div class="row"><button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button></div></div>');
  }

  function jobForm(pick) {
    var all = jobs();
    var act = all.filter(function (j) { return j.status === 'active' || !j.status; });
    var rest = all.filter(function (j) { return act.indexOf(j) < 0 && j.status !== 'lost' && j.status !== 'archived'; }).slice(0, 40);
    var opt = function (j) { return '<option value="' + esc(j.id) + '"' + (j.id === pick ? ' selected' : '') + '>' + esc(nm(j)) + '</option>'; };
    var sel = '<option value="">Pick a job</option>'
      + (act.length ? '<optgroup label="Active jobs">' + act.map(opt).join('') + '</optgroup>' : '')
      + (rest.length ? '<optgroup label="Finished jobs">' + rest.map(opt).join('') + '</optgroup>' : '');
    bpModal('<div class="xc"><button type="button" class="xc-back" onclick="bpFinAddOpen(\'expense\')"><span class="ms">chevron_left</span>Back</button>'
      + '<h3>Expense for a job</h3><div class="bpx-sub">It shows on the job and counts toward its profit and your Finances.</div>'
      + '<label>Job</label><select id="xc-job">' + sel + '</select>'
      + '<label>Amount</label><input id="xc-amt" inputmode="decimal" placeholder="$0">'
      + '<label>Category</label><select id="xc-cat">' + (window.bpCatOpts ? bpCatOpts('Materials') : '<option>Materials</option>') + '</select>'
      + '<label>Note</label><input id="xc-note" placeholder="e.g. ABC Supply, shingles">'
      + '<label>Date</label><input type="date" id="xc-date" value="' + today() + '" max="' + today() + '">'
      + '<div class="bpx-mmsg" id="xc-msg"></div>'
      + '<div class="row"><button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button class="bpx-btn" onclick="bpXcSave()">Add to job</button></div></div>');
    if (!pick) setTimeout(function () { var s = q('xc-job'); if (s && s.focus) try { s.focus({ preventScroll: true }); } catch (e) {} }, 50);
  }

  window.bpXcSave = function () {
    var msg = q('xc-msg'), bad = function (t) { if (msg) { msg.style.color = '#b42318'; msg.textContent = t; } };
    var id = (q('xc-job') || {}).value, amt = window.bpParseMoney ? bpParseMoney((q('xc-amt') || {}).value) : parseFloat(String((q('xc-amt') || {}).value).replace(/[^0-9.]/g, ''));
    if (!id) return bad('Pick the job this is for.');
    if (!(amt > 0)) return bad('Enter an amount.');
    var all = jobs(), j = all.filter(function (x) { return x.id === id; })[0];
    if (!j) return bad('That job is gone. Pick another one.');
    var dv = (q('xc-date') || {}).value, when = dv ? new Date(dv + 'T12:00:00').getTime() : Date.now();
    var e = { cat: (q('xc-cat') || {}).value || 'Materials', amt: Math.round(amt * 100) / 100, note: ((q('xc-note') || {}).value || '').trim(), key: 'xe' + Date.now(), when: when };
    j.expenses = (j.expenses || []).concat([e]);
    bpJobsSet(all);
    bpCloseModal();
    var who = String(j.name || 'the job').replace(/\s*\((sample|test)\)\s*$/i, '');
    if (window.bpUndo) {
      bpUndo(money(e.amt) + ' added to ' + who + '.', function () {}, function () {
        var a2 = jobs(), j2 = a2.filter(function (x) { return x.id === id; })[0];
        if (j2) { j2.expenses = (j2.expenses || []).filter(function (x) { return x.key !== e.key; }); bpJobsSet(a2); if (window.bpRedrawView) bpRedrawView(); }
      });
    } else if (window.bpToast) bpToast(money(e.amt) + ' added to ' + who + '.', 'success');
    if (window.bpRedrawView) bpRedrawView();
  };

  function hook() {
    var f = window.bpFinAddOpen; if (typeof f !== 'function' || f._xc) return false;
    var w = function (kind, mode, jobId) {
      if (kind !== 'expense' || mode === 'general') return f.call(this, kind);
      if (mode === 'job') return jobForm(jobId || '');
      return chooser();
    };
    w._xc = 1; window.bpFinAddOpen = w; return true;
  }
  if (!hook()) { var n = 0, t = setInterval(function () { if (hook() || ++n > 60) clearInterval(t); }, 250); }
})();
