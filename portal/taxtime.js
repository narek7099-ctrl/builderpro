/* ==================================================================
   Tax years > a year > Tax time (2027-01-02)

   What an accountant asks for in January, worked out from what is already
   in Finances:

     1. every cost grouped under the Schedule C line it usually goes on
        (line names and numbers read off the 2026 Schedule C, Form 1040)
     2. what each subcontractor was paid in the calendar year, and who is
        over the 1099-NEC amount ($2,000 for 2026; it was $600 before)
     3. the dates: 1099-NEC by January 31, estimated tax on April 15,
        June 15, September 15 and January 15

   General information for a sole proprietor's books, not tax advice: the
   page says so, and says the accountant decides. Nothing here files
   anything.
   ================================================================== */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var money = function (n) { return window.bpMoneyFmt ? bpMoneyFmt(n) : '$' + Math.round(+n || 0).toLocaleString('en-US'); };
  var T = window.BP_TAX = {};

  /* our category -> [Schedule C line name, where it is on the 2026 form, sort order] */
  var LINES = {
    'Ads': ['Advertising', 'Line 8', 8],
    'Fuel': ['Car and truck expenses', 'Line 9', 9],
    'Vehicle': ['Car and truck expenses', 'Line 9', 9],
    'Subcontractor': ['Contract labor', 'Line 11', 11],
    'Insurance': ['Insurance (other than health)', 'Line 15', 15],
    'Loan interest': ['Interest', 'Lines 16a to 16c', 16],
    'Professional fees': ['Legal and professional services', 'Line 17', 17],
    'Office & software': ['Office expense', 'Line 18', 18],
    'Equipment rental': ['Rent or lease: vehicles, machinery, equipment', 'Line 20a', 20],
    'Rent': ['Rent or lease: other business property', 'Line 20b', 20.5],
    'Tools': ['Supplies', 'Line 22', 22],
    'Permits': ['Taxes and licenses', 'Line 23', 23],
    'Taxes & licenses': ['Taxes and licenses', 'Line 23', 23],
    'Meals & travel': ['Travel and meals', 'Lines 24a and 24b', 24],
    'Utilities': ['Utilities', 'Line 25', 25],
    'Labor / crew': ['Wages', 'Line 26', 26],
    'Materials': ['Materials and supplies', 'Part III, line 38', 38]
  };
  var OTHER = ['Other expenses', 'Line 27b', 27.5];
  T.lineOf = function (cat) { return LINES[cat] || OTHER; };
  /* the 1099-NEC amount for payments made in a calendar year */
  T.threshold = function (cy) { return cy >= 2026 ? 2000 : 600; };

  function fsStart() { var v = +(((window.bpSettingsGet && bpSettingsGet()) || {}).fiscalStart) || 1; return v >= 1 && v <= 12 ? v - 1 : 0; }
  function range(y) { var f = fsStart(); return { start: new Date(y, f, 1).getTime(), end: new Date(y, f + 12, 1).getTime() }; }

  /* costs in the business year, grouped by Schedule C line */
  T.byLine = function (y) {
    var r = range(y), fin; try { fin = bpFinData(); } catch (e) { fin = { exp: [] }; }
    var g = {}, total = 0;
    (fin.exp || []).forEach(function (x) {
      var w = +x.when || 0; if (!(w >= r.start && w < r.end)) return;
      var cat = x.type || 'Other', L = T.lineOf(cat), k = L[0], amt = +x.amt || 0;
      if (!g[k]) g[k] = { name: L[0], line: L[1], ord: L[2], amt: 0, cats: {} };
      g[k].amt += amt; g[k].cats[cat] = (g[k].cats[cat] || 0) + amt; total += amt;
    });
    var rows = Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return a.ord - b.ord; });
    return { rows: rows, total: total };
  };

  /* who a Subcontractor cost was paid to, as well as the entry can say */
  function tidy(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function payeeOfFin(f) {
    var n = tidy(f.note);
    if (f.payKey) { var m = n.match(/^Pay\s+\u2014\s+(.+?),\s/); if (m) return tidy(m[1]); }
    if (f.billId) return tidy(n.split(' \u00b7 ')[0]);
    return tidy(n.split(/\s+\u2014\s+|:\s|\s+\u00b7\s+/)[0]) || '';
  }
  function payeeOfJobExp(e) {
    if (e.subId && window.BP_SUBS && BP_SUBS.list) { var s = BP_SUBS.list.filter(function (x) { return x.id === e.subId; })[0]; if (s && s.company) return tidy(s.company); }
    var n = tidy(e.note);
    if (/^bill:/.test(e.key || '')) return tidy(n.split(' \u00b7 ')[0]);
    return tidy(n.replace(/\s+invoice(:.*)?$/i, '').split(/\s+\u2014\s+|:\s|\s+\u00b7\s+/)[0]) || '';
  }
  /* Subcontractor payments in one calendar year, per payee, biggest first */
  T.payees = function (cy) {
    var a = new Date(cy, 0, 1).getTime(), b = new Date(cy + 1, 0, 1).getTime(), g = {};
    var add = function (name, amt, w) {
      if (!(w >= a && w < b) || !(amt > 0)) return;
      var nm = name || 'No name on the entry', k = nm.toLowerCase();
      if (!g[k]) g[k] = { name: nm, total: 0, n: 0, named: !!name };
      g[k].total += amt; g[k].n++;
    };
    ((window.bpFinGet && bpFinGet()) || []).forEach(function (f) {
      if (f.kind === 'income' || f.category !== 'Subcontractor') return;
      var whens = f.recur && window.bpRecurDates ? bpRecurDates(f) : [f.when];
      whens.forEach(function (w) { add(payeeOfFin(f), +f.amount || 0, +w || 0); });
    });
    ((window.bpJobsGet && bpJobsGet()) || []).forEach(function (j) {
      (j.expenses || []).forEach(function (e) { if (e.cat === 'Subcontractor') add(payeeOfJobExp(e), +e.amt || 0, +(e.when || j.doneAt || j.wonAt) || 0); });
    });
    var th = T.threshold(cy);
    return Object.keys(g).map(function (k) { var x = g[k]; x.total = Math.round(x.total * 100) / 100; x.over = x.total >= th; return x; }).sort(function (x, y) { return y.total - x.total; });
  };
  /* the calendar year a business year's 1099s belong to: the year itself, or the year a fiscal year starts in */
  T.calYear = function (y) { return y; };

  function css() {
    if (document.getElementById('tx-css')) return;
    var c = document.createElement('style'); c.id = 'tx-css';
    c.textContent = '#bpx .tx-h{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px}#bpx .tx-h .bpx-ptitle{margin:0}#bpx .tx .bpx-ptitle .lg2{margin-left:8px}'
      + '#bpx .tx-tbl td small{display:block;margin-top:2px;font-size:12px;color:var(--grey,#5B6472)}#bpx .tx-tbl td.tx-line{color:var(--grey,#5B6472);white-space:nowrap}'
      + '#bpx .tx-tbl tr.tot td{font-weight:700;border-top:1px solid var(--line,#E3E7EC)}'
      + '#bpx .tx-tag{display:inline-block;padding:3px 9px;border-radius:999px;background:#F1F3F6;color:#1F2125;font-size:11.5px;font-weight:650;white-space:nowrap}#bpx .tx-tag.no{background:none;color:var(--grey,#5B6472);font-weight:500;padding-left:0}'
      + '#bpx .tx-fine{margin:12px 0 0;font-size:12.5px;line-height:1.5;color:var(--grey,#5B6472)}'
      + '#bpx .tx-dates{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px}#bpx .tx-dates li{padding:12px 14px;border:1px solid var(--line,#E3E7EC);border-radius:12px}#bpx .tx-dates b{display:block;font-size:14px;color:var(--ink,#1F2125)}#bpx .tx-dates span{display:block;margin-top:2px;font-size:12.5px;color:var(--grey,#5B6472)}';
    document.head.appendChild(c);
  }
  var csvBtn = function (fn, label) { return '<button class="bpx-btn ghost bpx-csv" onclick="' + fn + '">' + (window.bpCsvIcon || '') + label + '</button>'; };

  /* the three panels, for the year detail page (portal/archive.js) */
  window.bpTaxTimeHtml = function (y, label) {
    css();
    var L = T.byLine(y), cy = T.calYear(y), P = T.payees(cy), th = T.threshold(cy), over = P.filter(function (p) { return p.over; });
    var lines = L.rows.length ? L.rows.map(function (r) {
      var cats = Object.keys(r.cats).sort(function (a, b) { return r.cats[b] - r.cats[a]; });
      return '<tr><td>' + esc(r.name) + '<small>from ' + cats.map(function (c) { return esc(c) + (cats.length > 1 ? ' ' + money(r.cats[c]) : ''); }).join(', ') + '</small></td><td class="tx-line">' + esc(r.line) + '</td><td class="bpx-r bpx-num">' + money(r.amt) + '</td></tr>';
    }).join('') + '<tr class="tot"><td>All costs</td><td></td><td class="bpx-r bpx-num">' + money(L.total) + '</td></tr>'
      : '<tr><td colspan="3" class="bpx-empty2">No costs logged in this year yet.</td></tr>';
    var pay = P.length ? P.map(function (p) {
      return '<tr><td>' + esc(p.name) + (p.named ? '' : '<small>Add the name to the entry\u2019s note so it can be matched.</small>') + '</td><td class="bpx-r bpx-num">' + p.n + '</td><td class="bpx-r bpx-num">' + money(p.total) + '</td>'
        + '<td class="bpx-r"><span class="tx-tag' + (p.over ? '' : ' no') + '">' + (p.over ? money(th) + ' or more' : 'under ' + money(th)) + '</span></td></tr>';
    }).join('') : '<tr><td colspan="4" class="bpx-empty2">No costs filed under Subcontractor in ' + cy + '.</td></tr>';
    return '<div class="bpx-panel tx" id="txLines"><div class="tx-h"><div class="bpx-ptitle">Tax time: where each cost usually goes<span class="lg2">' + esc(label || String(y)) + '</span></div>' + csvBtn('BP_TAX.csvLines(' + y + ')', 'Tax summary (CSV)') + '</div>'
      + '<div class="bpx-cwrap" style="border:0;border-radius:0"><table class="bpx-ctable tx-tbl"><thead><tr><th>Schedule C line</th><th>On the 2026 form</th><th class="bpx-r">Amount</th></tr></thead><tbody>' + lines + '</tbody></table></div>'
      + '<p class="tx-fine">For a sole proprietor or single-member LLC filing Schedule C (Form 1040). Line numbers are from the 2026 form and can move from year to year. This is where these kinds of cost usually go; your accountant decides, and big tools or equipment may be written off over several years instead. General information, not tax advice.</p></div>'
      + '<div class="bpx-panel tx" id="txPay"><div class="tx-h"><div class="bpx-ptitle">Subcontractors paid in ' + cy + '<span class="lg2">' + (over.length ? over.length + ' at ' + money(th) + ' or more' : 'none at ' + money(th) + ' or more') + '</span></div>' + csvBtn('BP_TAX.csvPayees(' + y + ')', '1099 totals (CSV)') + '</div>'
      + '<div class="bpx-cwrap" style="border:0;border-radius:0"><table class="bpx-ctable tx-tbl"><thead><tr><th>Paid to</th><th class="bpx-r">Payments</th><th class="bpx-r">Total</th><th class="bpx-r">1099-NEC amount</th></tr></thead><tbody>' + pay + '</tbody></table></div>'
      + '<p class="tx-fine">Totals are the costs you filed under Subcontractor, by the name on each entry, for January to December ' + cy + '. '
      + (cy >= 2026 ? 'For 2026 the IRS reporting amount for Form 1099-NEC is $2,000 (it was $600 before, and may be adjusted for inflation from 2027).' : 'For payments before 2026 the IRS reporting amount for Form 1099-NEC was $600.')
      + ' Form 1099-NEC is due to the IRS and to the person paid by January 31. Your accountant will know which of these need one. General information, not tax advice.</p></div>'
      + '<div class="bpx-panel tx" id="txDates"><div class="bpx-ptitle">Dates to know<span class="lg2">federal</span></div><ul class="tx-dates">'
      + '<li><b>January 31</b><span>Form 1099-NEC to the IRS and to each person paid</span></li>'
      + '<li><b>April 15</b><span>Estimated tax for January to March</span></li>'
      + '<li><b>June 15</b><span>Estimated tax for April and May</span></li>'
      + '<li><b>September 15</b><span>Estimated tax for June to August</span></li>'
      + '<li><b>January 15</b><span>Estimated tax for September to December</span></li></ul>'
      + '<p class="tx-fine">Estimated tax dates are the IRS dates for individuals. A date that lands on a weekend or legal holiday moves to the next business day. Your state has its own dates.</p></div>';
  };
  T.csvLines = function (y) {
    if (!window.bpCsv) return;
    var L = T.byLine(y), rows = [];
    L.rows.forEach(function (r) { Object.keys(r.cats).forEach(function (c) { rows.push([r.name, r.line, c, Math.round(r.cats[c] * 100) / 100]); }); });
    rows.push(['All costs', '', '', Math.round(L.total * 100) / 100]);
    bpCsv('tax-summary-' + y, ['Schedule C line', 'On the 2026 form', 'Category', 'Amount'], rows);
  };
  T.csvPayees = function (y) {
    if (!window.bpCsv) return;
    var cy = T.calYear(y), th = T.threshold(cy);
    bpCsv('1099-totals-' + cy, ['Paid to', 'Payments', 'Total', 'At or over ' + th], T.payees(cy).map(function (p) { return [p.name, p.n, p.total, p.over ? 'yes' : 'no']; }));
  };
})();
