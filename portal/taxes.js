/* ==================================================================
   Finances > Taxes: what a contractor's business has to do about tax,
   worked out from the books already in BuilderPro (2027-01-02)

     1. what to set aside, payment period by payment period
     2. a log of the tax payments made (kept out of the expenses)
     3. a mileage log, priced at the IRS business rate for the day driven
     4. who needs a 1099-NEC, and whether their W-9 is in
     5. big purchases to show the accountant
     6. the federal dates for the kind of business this is

   Every figure and date below was read off an irs.gov page:
     self-employment tax  15.3% (12.4% + 2.9%) of 92.35% of net earnings, from
                          $400; the 12.4% part stops at $184,500 (2026) and
                          $192,300 (2027)
     estimated tax        people who expect to owe $1,000 or more (corporations
                          $500); no penalty when the year's payments cover 90% of
                          this year's tax or 100% of last year's (110% when last
                          year's adjusted gross income was over $150,000)
     mileage, business    70c (2025), 72.5c (Jan-Jun 2026), 76c (Jul-Dec 2026),
                          76.5c (2027)
     returns              Form 1040 and Form 1120: 15th day of the 4th month;
                          Form 1065 and Form 1120-S: 15th day of the 3rd month,
                          with a Schedule K-1 to each partner or shareholder
     small purchases      up to $2,500 per invoice or item (de minimis safe harbor)
     records              3 years; employment tax records 4 years

   It is an estimate to help the owner save, and general information, not
   tax advice: the page says so. Nothing here files anything or moves money.

   Rows live in public.portal_tax_payments and public.portal_mileage (owner
   and office staff only); one taken off a list is kept with status 'void'.
   The kind of business, the owner's own income tax rate and the W-9 ticks
   are in the account settings. In the signed-out sample app the two lists
   live in this browser only.
   ================================================================== */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var money = function (n) { return window.bpMoneyFmt ? bpMoneyFmt(n) : '$' + (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US'); };
  var $ = function (id) { return document.getElementById(id); };
  var X = window.BP_TAXES = { year: null, pays: null, trips: null, err: '', busy: false, owner: null, payShown: 6, tripShown: 6 };
  var DAY = 864e5;

  /* ------------------------------------------------------------ the facts --- */
  var SE_SHARE = 0.9235, SE_SS = 0.124, SE_MED = 0.029, SE_FROM = 400;
  var WAGE_BASE = { 2026: 184500, 2027: 192300 };
  /* cents a mile for business driving, from the day each rate started */
  var MILE = [['2025-01-01', 70], ['2026-01-01', 72.5], ['2026-07-01', 76], ['2027-01-01', 76.5]], MILE_END = '2028-01-01';
  var SMALL_BUY = 2500;
  var ENT = {
    sole: { l: 'Sole proprietor', form: 'Form 1040 with Schedule C', se: true },
    partner: { l: 'Partnership', form: 'Form 1065', se: true },
    scorp: { l: 'S corporation', form: 'Form 1120-S', se: false },
    ccorp: { l: 'C corporation', form: 'Form 1120', se: false }
  };
  var TO = { federal: 'Federal (IRS)', state: 'State', other: 'Other' };
  var PL = ['', 'January to March', 'April and May', 'June to August', 'September to December'];

  function live() { return !!(window.BP_LIVE && window.BP_SB && BP_SB.from); }
  function crew() { return !!(window.bpTeamIsCrew && bpTeamIsCrew()); }
  function owner() { return (window.bpOwnerId && bpOwnerId()) || null; }
  function area() { return $('bpxViewArea'); }
  function toast(t, kind) { if (window.bpToast) bpToast(t, kind || 'success'); }
  function r2(n) { return Math.round((+n || 0) * 100) / 100; }
  function ymd(t) { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function at(s) { return new Date(String(s).slice(0, 10) + 'T12:00:00').getTime(); }
  function today() { return ymd(Date.now()); }
  function nowY() { return new Date().getFullYear(); }
  function daysTo(d) { return Math.round((at(ymd(d)) - at(today())) / DAY); }
  function pretty(d, withYear) { d = new Date(typeof d === 'string' ? at(d) : d); return d.toLocaleDateString('en-US', withYear || d.getFullYear() !== nowY() ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' }); }
  function longDay(d) { return new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }); }
  function uid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 't' + Date.now() + Math.random().toString(16).slice(2, 8); }
  function inDays(n) { return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? 'in ' + n + ' days' : (-n) + (n === -1 ? ' day ago' : ' days ago'); }

  /* --------------------------------------------------- the owner's choices --- */
  function tset() { var s = (window.bpSettingsGet && bpSettingsGet()) || {}; return s.tax || {}; }
  function tsave(patch) {
    if (!window.bpSettingsGet || !window.bpSettingsSet) return;
    var s = bpSettingsGet() || {}; s.tax = Object.assign({}, s.tax || {}, patch); bpSettingsSet(s);
    if (live() && window.bpSettingsPush) { try { bpSettingsPush(s); } catch (e) {} }
  }
  function ent() { return ENT[tset().entity] || ENT.sole; }
  function entKey() { return ENT[tset().entity] ? tset().entity : 'sole'; }
  function rate() { var r = +tset().rate; return r > 0 && r <= 60 ? r : 0; }
  X.mileRate = function (day) {
    day = String(day).slice(0, 10);
    if (day >= MILE[0][0] && day < MILE_END) { var c = 0; MILE.forEach(function (m) { if (day >= m[0]) c = m[1]; }); return c; }
    var own = +((tset().mileRate || {})[day.slice(0, 4)]); return own > 0 && own < 500 ? own : 0;
  };

  /* ---------------------------------------------------------------- data --- */
  var LS = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  function cleanPay(r) { return { id: r.id, paid_on: String(r.paid_on || '').slice(0, 10), amount: +r.amount || 0, paid_to: TO[r.paid_to] ? r.paid_to : 'federal', tax_year: +r.tax_year || nowY(), period: +r.period >= 1 && +r.period <= 4 ? +r.period : 0, note: r.note || '', status: r.status === 'void' ? 'void' : 'ok' }; }
  function cleanTrip(r) { return { id: r.id, day: String(r.day || '').slice(0, 10), miles: +r.miles || 0, place: String(r.place || ''), purpose: r.purpose || '', job_id: r.job_id || '', job_name: r.job_name || '', status: r.status === 'void' ? 'void' : 'ok' }; }
  var T = {
    pays: { table: 'portal_tax_payments', local: 'bpTaxPayLocal', cache: 'bpTaxPayCache:', clean: cleanPay, order: 'paid_on' },
    trips: { table: 'portal_mileage', local: 'bpMilesLocal', cache: 'bpMilesCache:', clean: cleanTrip, order: 'day' }
  };
  function ckey(k) { return live() ? T[k].cache + (owner() || '') : T[k].local; }
  function keep(k) { LS.set(ckey(k), X[k] || []); }
  function loadOne(k) {
    var t = T[k];
    if (!live()) { X[k] = (LS.get(t.local) || []).map(t.clean); return Promise.resolve(true); }
    if (!X[k]) { var c = LS.get(ckey(k)); if (c) X[k] = c.map(t.clean); }
    return BP_SB.from(t.table).select('*').neq('status', 'void').order(t.order, { ascending: false }).limit(2000).then(function (r) {
      if (r.error) { if (!X[k]) X[k] = []; return false; }
      X[k] = (r.data || []).map(t.clean); keep(k); return true;
    }, function () { if (!X[k]) X[k] = []; return false; });
  }
  function load() {
    if (live() && X.owner !== owner()) { X.owner = owner(); X.pays = null; X.trips = null; }
    var subs = live() && window.BP_SUBS && BP_SUBS.load && !BP_SUBS.loaded ? Promise.resolve(BP_SUBS.load()).then(function () { return true; }, function () { return true; }) : Promise.resolve(true);
    return Promise.all([loadOne('pays'), loadOne('trips'), subs]).then(function (ok) {
      X.err = ok[0] && ok[1] ? '' : 'Your tax payments and mileage couldn\u2019t be loaded just now. Check your connection and open this page again.';
    });
  }
  /* every write goes to the server first; the list on screen changes only when it is saved */
  function put(k, row, isNew) {
    var t = T[k], l = X[k] || (X[k] = []);
    var merge = function (c) { var i = l.findIndex(function (x) { return x.id === c.id; }); if (c.status === 'void') { if (i >= 0) l.splice(i, 1); } else if (i < 0) l.push(c); else l[i] = c; keep(k); };
    if (!live()) { var old = l.filter(function (x) { return x.id === row.id; })[0]; merge(t.clean(Object.assign({}, old || {}, row))); return Promise.resolve(true); }
    var q = isNew ? BP_SB.from(t.table).insert(Object.assign({ owner: owner() }, row)).select('*').single() : BP_SB.from(t.table).update(row).eq('id', row.id).select('*').single();
    return q.then(function (r) { if (r.error || !r.data) return false; merge(t.clean(r.data)); return true; }, function () { return false; });
  }
  function byId(k, id) { return (X[k] || []).filter(function (x) { return x.id === id; })[0]; }

  /* ------------------------------------------------------------ the sums --- */
  function periods(y) {
    return [1, 2, 3, 4].map(function (n) {
      var a = [0, 0, 3, 5, 8][n], b = [0, 3, 5, 8, 12][n], dm = [0, 3, 5, 8, 12][n];
      return { n: n, label: PL[n], start: new Date(y, a, 1).getTime(), end: new Date(y, b, 1).getTime(), due: new Date(y, dm, 15, 12).getTime() };
    });
  }
  /* self-employment tax on a year's profit so far */
  X.seTax = function (profit, y) {
    var base = (+profit || 0) * SE_SHARE; if (!(base >= SE_FROM)) return 0;
    var cap = WAGE_BASE[y] || WAGE_BASE[Math.max.apply(null, Object.keys(WAGE_BASE).filter(function (k) { return +k <= y; }).concat([2026]))];
    return r2(Math.min(base, cap) * SE_SS + base * SE_MED);
  };
  X.calc = function (y) {
    var fin; try { fin = bpFinData(); } catch (e) { fin = { inc: [], exp: [] }; }
    var e = ent(), rt = rate(), now = Date.now(), cum = 0, seSoFar = 0;
    var sum = function (rows, a, b) { return rows.reduce(function (s, x) { var w = +x.when || 0; return w >= a && w < b ? s + (+x.amt || 0) : s; }, 0); };
    var pays = (X.pays || []).filter(function (p) { return p.status !== 'void' && p.tax_year === y; });
    var rows = periods(y).map(function (p) {
      var inc = sum(fin.inc || [], p.start, p.end), out = sum(fin.exp || [], p.start, p.end), profit = r2(inc - out);
      cum += profit;
      var se = e.se ? X.seTax(cum, y) : 0, sePart = Math.max(0, r2(se - seSoFar)); seSoFar = Math.max(seSoFar, se);
      var it = r2(Math.max(0, profit) * rt / 100), paid = r2(pays.filter(function (x) { return x.period === p.n; }).reduce(function (s, x) { return s + x.amount; }, 0));
      return { n: p.n, label: p.label, start: p.start, end: p.end, due: p.due, income: r2(inc), costs: r2(out), profit: profit, se: sePart, it: it, aside: r2(sePart + it), paid: paid, started: p.start <= now, over: p.end <= now };
    });
    var t = function (k) { return r2(rows.reduce(function (s, r) { return s + r[k]; }, 0)); };
    var paidAll = r2(pays.reduce(function (s, x) { return s + x.amount; }, 0));
    return { year: y, rows: rows, income: t('income'), costs: t('costs'), profit: t('profit'), se: t('se'), it: t('it'), aside: t('aside'), paid: paidAll, paidOther: r2(paidAll - t('paid')), rate: rt, ent: e };
  };
  X.miles = function (y) {
    var l = (X.trips || []).filter(function (t) { return t.status !== 'void' && t.day.slice(0, 4) === String(y); }), miles = 0, amt = 0, unpriced = 0;
    l.forEach(function (t) { var c = X.mileRate(t.day); miles += t.miles; if (c) amt += t.miles * c / 100; else unpriced += t.miles; });
    l.sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : 0; });
    return { list: l, miles: Math.round(miles * 10) / 10, amount: r2(amt), unpriced: Math.round(unpriced * 10) / 10 };
  };
  /* one-off buys big enough that the accountant may spread them over several years */
  X.bigBuys = function (y) {
    var fin; try { fin = bpFinData(); } catch (e) { fin = { exp: [] }; }
    var a = new Date(y, 0, 1).getTime(), b = new Date(y + 1, 0, 1).getTime(), kinds = { 'Tools': 1, 'Vehicle': 1, 'Office & software': 1 };
    return (fin.exp || []).filter(function (x) { var w = +x.when || 0; return w >= a && w < b && kinds[x.type] && !x.rec && (+x.amt || 0) > SMALL_BUY; }).sort(function (p, q) { return q.amt - p.amt; }).slice(0, 12);
  };
  /* the next date on the calendar for this kind of business */
  function dates(y) {
    var k = entKey(), out = [], add = function (when, title, sub) { out.push({ when: when, title: title, sub: sub || '' }); };
    var D = function (yy, m, d) { return new Date(yy, m, d, 12).getTime(); };
    if (k === 'sole' || k === 'partner') periods(y).forEach(function (p) { add(p.due, 'Estimated tax for ' + p.label, k === 'partner' ? 'each partner pays their own' : ''); });
    add(D(y + 1, 0, 31), 'Form 1099-NEC to the IRS and to each person paid', 'for subcontractors paid ' + money(window.BP_TAX ? BP_TAX.threshold(y) : 2000) + ' or more in ' + y);
    if (y === 2026) add(D(2027, 1, 1), 'Form W-2 to each employee and to Social Security', 'if you have employees on payroll');
    if (k === 'partner') add(D(y + 1, 2, 15), 'Form 1065 for ' + y, 'and a Schedule K-1 to each partner');
    if (k === 'scorp') add(D(y + 1, 2, 15), 'Form 1120-S for ' + y, 'and a Schedule K-1 to each shareholder');
    if (k === 'sole') add(D(y + 1, 3, 15), 'Form 1040 with Schedule C for ' + y, '');
    if (k === 'ccorp') add(D(y + 1, 3, 15), 'Form 1120 for ' + y, '');
    return out.sort(function (a, b) { return a.when - b.when; });
  }
  X.next = function () {
    var y = nowY(), all = dates(y - 1).concat(dates(y)), t0 = at(today());
    return all.filter(function (d) { return at(ymd(d.when)) >= t0; }).sort(function (a, b) { return a.when - b.when; })[0] || null;
  };

  /* ----------------------------------------------------------------- css --- */
  function css() {
    if ($('tz-css')) return;
    var c = document.createElement('style'); c.id = 'tz-css';
    c.textContent = '#bpx .tz-top{display:flex;align-items:flex-end;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px}'
      + '#bpx .tz-yrs{display:inline-flex;gap:4px;padding:4px;border-radius:12px;background:#E9ECF0}#bpx .tz-yrs button{padding:8px 16px;border:0;border-radius:9px;background:none;font:600 13.5px/1 inherit;color:#5B6472;cursor:pointer;transition:background .2s,color .2s}#bpx .tz-yrs button.on{background:#fff;color:#1F2125;box-shadow:0 1px 2px rgba(29,31,35,.08)}#bpx .tz-yrs button:active{transform:translateY(1px)}'
      + '#bpx .tz-ent{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--grey,#5B6472)}#bpx .tz-ent select{padding:9px 12px;border:1px solid var(--line,#E3E7EC);border-radius:9px;background:#fff;font:600 13.5px/1.2 inherit;color:var(--ink,#1F2125)}'
      + '#bpx .tz-h{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}#bpx .tz-h .bpx-ptitle{margin:0}#bpx .tz .bpx-ptitle .lg2{margin-left:8px}#bpx .tz-acts{display:flex;gap:8px;align-items:center;flex-wrap:wrap}'
      + '#bpx .tz-add{display:inline-flex;align-items:center;gap:5px;padding:9px 15px;border:0;border-radius:999px;background:#17C796;color:#07402F;font:650 13.5px/1 inherit;cursor:pointer}#bpx .tz-add .ms{font-size:16px}#bpx .tz-add:hover{background:#13B98A}#bpx .tz-add:active{transform:translateY(1px)}'
      + '#bpx .tz-p{display:flex;align-items:center;gap:14px;padding:13px 14px;margin-top:8px;border:1px solid var(--line,#E3E7EC);border-radius:14px;background:var(--card,#fff)}'
      + '#bpx .tz-pt{flex:1;min-width:0}#bpx .tz-pt b{display:block;font-size:14.5px;font-weight:650;color:var(--ink,#1F2125)}#bpx .tz-pt small{display:block;margin-top:2px;font-size:12.5px;color:var(--grey,#5B6472)}#bpx .tz-pt small b{display:inline;font-size:inherit;font-weight:700}'
      + '#bpx .tz-pn{flex:none;display:flex;gap:14px}#bpx .tz-pn span{display:block;min-width:92px;text-align:right}#bpx .tz-pn small{display:block;font-size:11.5px;color:var(--grey,#5B6472)}#bpx .tz-pn b{display:block;margin-top:2px;font-size:14.5px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ink,#1F2125)}'
      + '#bpx .tz-p .bpx-rowbtn{flex:none;margin:0}#bpx .tz-p.off{background:none}#bpx .tz-p.off .tz-pn{display:none}'
      + '#bpx .tz-rate{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:14px 0 0;padding:12px 14px;border-radius:12px;background:#F1F3F6;font-size:13.5px;color:var(--ink,#1F2125)}#bpx .tz-rate label{flex:1;min-width:200px}#bpx .tz-rate label{font-weight:600}#bpx .tz-rate small{display:block;margin-top:2px;font-size:12.5px;font-weight:400;color:var(--grey,#5B6472)}'
      + '#bpx .tz-rate .tz-in{display:inline-flex;align-items:center;gap:6px}#bpx .tz-rate input{width:74px;padding:9px 10px;border:1px solid var(--line,#E3E7EC);border-radius:9px;background:#fff;font:600 14px/1.2 inherit;color:var(--ink,#1F2125);text-align:right}'
      + '#bpx .tz-row{display:flex;align-items:center;gap:12px;padding:11px 2px;border-top:1px solid var(--line,#E3E7EC)}#bpx .tz-row:first-of-type{border-top:0}'
      + '#bpx .tz-ic{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#F1F3F6;color:#1F2125}#bpx .tz-ic .ms{font-size:19px}'
      + '#bpx .tz-rt{flex:1;min-width:0}#bpx .tz-rt b{display:block;font-size:14px;font-weight:650;color:var(--ink,#1F2125);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#bpx .tz-rt small{display:block;margin-top:2px;font-size:12.5px;color:var(--grey,#5B6472);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '#bpx .tz-ra{flex:none;text-align:right;font-size:14.5px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ink,#1F2125)}#bpx .tz-ra small{display:block;margin-top:2px;font-size:12px;font-weight:500;color:var(--grey,#5B6472)}'
      + '#bpx .tz-row .bpx-rowbtn{flex:none;margin:0}'
      + '#bpx .tz-fine{margin:12px 0 0;font-size:12.5px;line-height:1.55;color:var(--grey,#5B6472)}#bpx .tz-empty{padding:18px 4px;font-size:13.5px;color:var(--grey,#5B6472)}'
      + '#bpx .tz-more{display:block;margin:10px auto 0}#bpx .tz-err{margin:0 0 12px;padding:12px 14px;border-radius:12px;background:#F1F3F6;font-size:13.5px;color:var(--ink,#1F2125)}'
      + '#bpx .tz-tag{display:inline-block;padding:3px 9px;border-radius:999px;background:#F1F3F6;color:#1F2125;font-size:11.5px;font-weight:650;white-space:nowrap}#bpx .tz-tag.no{background:none;color:var(--grey,#5B6472);font-weight:500;padding:0}'
      + '#bpx .tz-w9{padding:5px 10px;border:1px solid var(--line,#E3E7EC);border-radius:8px;background:none;font:600 12px/1.2 inherit;color:var(--ink,#1F2125);cursor:pointer;white-space:nowrap}#bpx .tz-w9.on{border-color:transparent;background:#D9F5EC;color:#07402F}#bpx .tz-w9:active{transform:translateY(1px)}'
      + '#bpx .tz-dates{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px}#bpx .tz-dates li{padding:12px 14px;border:1px solid var(--line,#E3E7EC);border-radius:12px}#bpx .tz-dates li.past{opacity:.55}#bpx .tz-dates b{display:block;font-size:14px;color:var(--ink,#1F2125)}#bpx .tz-dates span{display:block;margin-top:2px;font-size:12.5px;color:var(--grey,#5B6472)}#bpx .tz-dates em{display:block;margin-top:4px;font-style:normal;font-size:12px;color:var(--grey,#5B6472)}'
      + '#bpx .tz-strip{display:flex;align-items:center;gap:12px;width:100%;margin:0 0 14px;padding:12px 14px;border:1px solid var(--line,#E3E7EC);border-radius:14px;background:var(--card,#fff);font:inherit;text-align:left;color:var(--ink,#1F2125);cursor:pointer}#bpx .tz-strip:hover{border-color:#C9D0D8}'
      + '#bpx .tz-strip>.ms:first-child{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#F1F3F6;font-size:20px}#bpx .tz-strip>span:nth-child(2){flex:1;min-width:0}#bpx .tz-strip b{display:block;font-size:14px;font-weight:650}#bpx .tz-strip small{display:block;margin-top:2px;font-size:12.5px;color:var(--grey,#5B6472)}#bpx .tz-strip>.ms:last-child{color:var(--grey,#5B6472)}'
      + '#bpx .tz-two{display:grid;grid-template-columns:1fr 1fr;gap:16px}#bpx .tz-two>.bpx-panel{margin:0}'
      + '.tz-form .tz-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.tz-form select,.tz-form input:not([type=checkbox]){width:100%;padding:11px 12px;border:1px solid var(--line,#E3E7EC);border-radius:9px;font-family:inherit;font-size:14px;background:#fff;color:var(--ink,#1F2125);box-sizing:border-box}'
      + '.tz-form .tz-hint{margin:8px 0 0;font-size:12.5px;color:var(--grey,#5B6472)}.tz-form .tz-del{margin-right:auto}.tz-form .tz-chk{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13.5px;color:var(--ink,#1F2125)}.tz-form .tz-chk input{width:18px;height:18px;accent-color:#17C796}'
      + '@media (max-width:900px){#bpx .tz-two{grid-template-columns:1fr}}'
      + '@media (max-width:640px){#bpx .tz-p{flex-wrap:wrap}#bpx .tz-pt{flex:1 0 100%}#bpx .tz-pn{flex:1;gap:0;justify-content:space-between}#bpx .tz-pn span{min-width:0;text-align:left}#bpx .tz-p .bpx-rowbtn{flex:1 0 100%;padding:9px}#bpx .tz-top{align-items:stretch}#bpx .tz-ent{flex:1 0 100%;flex-direction:column;align-items:stretch;gap:6px}#bpx .tz-ent select{width:100%}#bpx .tz-row{flex-wrap:wrap}#bpx .tz-row .bpx-rowbtn,#bpx .tz-row .tz-w9{margin-left:48px}.tz-form .tz-2{grid-template-columns:1fr}}';
    document.head.appendChild(c);
  }

  /* ---------------------------------------------------------------- page --- */
  function stat(l, v, n) { return '<div class="bpx-stat"><div class="lbl">' + l + '</div><div class="val">' + v + '</div><div class="note">' + n + '</div></div>'; }
  function periodRow(r, y) {
    var left = r2(r.aside - r.paid), d = daysTo(r.due), dueTxt = 'due ' + esc(pretty(r.due));
    if (!r.started) return '<div class="tz-p off"><div class="tz-pt"><b>' + r.label + '</b><small>starts ' + esc(pretty(r.start)) + ' \u00b7 ' + dueTxt + '</small></div></div>';
    var state = r.aside <= 0 && r.paid <= 0 ? (r.over ? 'no profit in this period' : 'no profit so far')
      : left <= 0.004 ? '<b>covered</b>'
      : d < 0 ? '<b>' + (-d) + (d === -1 ? ' day' : ' days') + ' past its date</b> \u00b7 ' + money(left) + ' short'
      : money(left) + ' to go \u00b7 ' + inDays(d);
    return '<div class="tz-p" data-p="' + r.n + '"><div class="tz-pt"><b>' + r.label + (r.over ? '' : ' <span class="tz-tag">so far</span>') + '</b><small>' + dueTxt + ' \u00b7 ' + state + '</small></div>'
      + '<div class="tz-pn"><span><small>Profit</small><b>' + money(r.profit) + '</b></span><span><small>Set aside</small><b>' + money(r.aside) + '</b></span><span><small>Paid</small><b>' + money(r.paid) + '</b></span></div>'
      + '<button class="bpx-rowbtn" onclick="BP_TAXES.payAdd(' + y + ',' + r.n + ')">Record a payment</button></div>';
  }
  function payRow(p) {
    return '<div class="tz-row" data-pay="' + esc(p.id) + '"><span class="tz-ic"><span class="ms">account_balance</span></span>'
      + '<div class="tz-rt"><b>' + esc(TO[p.paid_to]) + ' \u00b7 ' + p.tax_year + (p.period ? ', ' + PL[p.period] : '') + '</b><small>paid ' + esc(pretty(p.paid_on)) + (p.period ? '' : ' \u00b7 not an estimated payment') + (p.note ? ' \u00b7 ' + esc(p.note) : '') + '</small></div>'
      + '<div class="tz-ra">' + money(p.amount) + '</div><button class="bpx-rowbtn" onclick="BP_TAXES.payEdit(\'' + esc(p.id) + '\')">Edit</button></div>';
  }
  function tripRow(t) {
    var c = X.mileRate(t.day);
    return '<div class="tz-row" data-trip="' + esc(t.id) + '"><span class="tz-ic"><span class="ms">directions_car</span></span>'
      + '<div class="tz-rt"><b>' + esc(t.place) + '</b><small>' + esc(pretty(t.day)) + (t.purpose ? ' \u00b7 ' + esc(t.purpose) : '') + (t.job_name ? ' \u00b7 ' + esc(t.job_name) : '') + '</small></div>'
      + '<div class="tz-ra">' + (Math.round(t.miles * 10) / 10).toLocaleString('en-US') + ' mi<small>' + (c ? money(r2(t.miles * c / 100)) + ' at ' + c + '\u00a2' : 'no rate yet') + '</small></div>'
      + '<button class="bpx-rowbtn" onclick="BP_TAXES.tripEdit(\'' + esc(t.id) + '\')">Edit</button></div>';
  }
  function w9For(name) {
    var k = name.toLowerCase(), S = window.BP_SUBS;
    if (S && S.list && window.bpSubCompliance) {
      var s = S.list.filter(function (x) { return String(x.company || '').trim().toLowerCase() === k; })[0];
      if (s) { try { if (bpSubCompliance(s.id).w9) return 'file'; } catch (e) {} }
    }
    return (tset().w9 || {})[k] ? 'tick' : '';
  }
  function payeesHtml(y) {
    if (!window.BP_TAX) return '';
    var P = BP_TAX.payees(y), th = BP_TAX.threshold(y), over = P.filter(function (p) { return p.over; });
    var rows = P.slice(0, 40).map(function (p) {
      var w = p.named ? w9For(p.name) : '';
      return '<div class="tz-row"><span class="tz-ic"><span class="ms">engineering</span></span><div class="tz-rt"><b>' + esc(p.name) + '</b><small>' + p.n + (p.n === 1 ? ' payment' : ' payments') + ' \u00b7 ' + (p.over ? money(th) + ' or more: likely needs a 1099-NEC' : 'under ' + money(th)) + '</small></div>'
        + '<div class="tz-ra">' + money(p.total) + '</div>'
        + (!p.named ? '' : w === 'file' ? '<span class="tz-tag">W-9 on file</span>'
          : '<button class="tz-w9' + (w ? ' on' : '') + '" data-w9="' + esc(p.name) + '" onclick="BP_TAXES.w9(this.getAttribute(\'data-w9\'))">' + (w ? 'W-9 received' : 'Mark W-9 received') + '</button>') + '</div>';
    }).join('');
    return '<div class="bpx-panel tz" id="tzSubs"><div class="tz-h"><div class="bpx-ptitle">Subcontractors and 1099s<span class="lg2">' + (over.length ? over.length + ' at ' + money(th) + ' or more in ' + y : 'none at ' + money(th) + ' or more in ' + y) + '</span></div>'
      + (P.length ? '<button class="bpx-btn ghost bpx-csv" onclick="BP_TAX.csvPayees(' + y + ')">' + (window.bpCsvIcon || '') + '1099 totals (CSV)</button>' : '') + '</div>'
      + (rows || '<div class="tz-empty">No costs filed under Subcontractor in ' + y + '. When you pay a subcontractor, file it under Subcontractor and put their name in the note: the totals show here.</div>')
      + '<p class="tz-fine">Form W-9 is how a subcontractor gives you their taxpayer number, which the 1099-NEC needs. Ask for it before the first payment. A W-9 saved on the subcontractor\u2019s page in BuilderPro shows here on its own. '
      + (y >= 2026 ? 'The IRS reporting amount for Form 1099-NEC is $2,000 for 2026 (it was $600 before, and may be adjusted for inflation from 2027).' : 'For payments before 2026 the IRS reporting amount for Form 1099-NEC was $600.') + ' Your accountant will know which of these need one.</p></div>';
  }
  function buysHtml(y) {
    var B = X.bigBuys(y); if (!B.length) return '';
    return '<div class="bpx-panel tz" id="tzBuys"><div class="bpx-ptitle">Big purchases to show your accountant<span class="lg2">over ' + money(SMALL_BUY) + ' each</span></div>'
      + B.map(function (x) { return '<div class="tz-row"><span class="tz-ic"><span class="ms">construction</span></span><div class="tz-rt"><b>' + esc(x.name) + '</b><small>' + esc(x.type) + ' \u00b7 ' + esc(pretty(+x.when)) + '</small></div><div class="tz-ra">' + money(x.amt) + '</div></div>'; }).join('')
      + '<p class="tz-fine">A tool, vehicle or piece of equipment that lasts for years is often written off over several years instead of all at once. The IRS has a simpler rule for smaller buys: a business without an \u201capplicable financial statement\u201d can choose to deduct items costing up to $2,500 per invoice or item in the year it buys them (the de minimis safe harbor). Your accountant decides how each of these is handled.</p></div>';
  }
  function datesHtml(y) {
    var e = ent(), k = entKey(), t0 = at(today());
    var li = dates(y).map(function (d) {
      var past = at(ymd(d.when)) < t0, n = daysTo(d.when);
      return '<li' + (past ? ' class="past"' : '') + '><b>' + esc(new Date(d.when).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })) + '</b><span>' + esc(d.title) + (d.sub ? ' (' + esc(d.sub) + ')' : '') + '</span><em>' + (past ? 'passed' : inDays(n)) + '</em></li>';
    }).join('');
    var who = k === 'sole' ? 'You report the business on Schedule C with your own Form 1040, and pay estimated tax during the year.'
      : k === 'partner' ? 'The partnership files Form 1065 and gives each partner a Schedule K-1. Each partner pays estimated tax on their share during the year.'
      : k === 'scorp' ? 'The S corporation files Form 1120-S and gives each shareholder a Schedule K-1.'
      : 'The corporation files Form 1120. A corporation generally has to make estimated tax payments if it expects to owe $500 or more; ask your accountant for its dates.';
    return '<div class="bpx-panel tz" id="tzDates"><div class="bpx-ptitle">Dates for ' + y + '<span class="lg2">federal \u00b7 ' + esc(e.l.toLowerCase()) + '</span></div><ul class="tz-dates">' + li + '</ul>'
      + '<p class="tz-fine">' + who + ' Dates are for a business year that runs January to December. A date that lands on a weekend or legal holiday moves to the next business day. Your state has its own returns, payments and dates.</p></div>';
  }
  function draw() {
    var el = area(); if (!el) return; css();
    if (crew()) { el.innerHTML = '<div class="bpx-panel"><div class="bpx-empty2">Taxes are for the owner and office staff.</div></div>'; if (window.bpSpin) bpSpin(false); return; }
    var y = X.year || (X.year = nowY()), C = X.calc(y), M = X.miles(y), nx = X.next(), e = C.ent, cur = y === nowY();
    var yrs = [nowY(), nowY() - 1, nowY() - 2].map(function (v) { return '<button type="button" class="' + (v === y ? 'on' : '') + '" onclick="BP_TAXES.setYear(' + v + ')">' + v + '</button>'; }).join('');
    var ents = Object.keys(ENT).map(function (k) { return '<option value="' + k + '"' + (k === entKey() ? ' selected' : '') + '>' + ENT[k].l + ' (' + ENT[k].form + ')</option>'; }).join('');
    var asideNote = e.se ? (C.rate ? 'self-employment tax ' + money(C.se) + ' + income tax at ' + C.rate + '%' : 'self-employment tax only: add your income tax rate below')
      : (C.rate ? C.rate + '% of the profit' : 'add your tax rate below');
    var left = r2(C.aside - C.paid);
    var kpi = '<div class="bpx-stats">'
      + stat(cur ? 'Profit so far in ' + y : 'Profit in ' + y, money(C.profit), money(C.income) + ' in \u00b7 ' + money(C.costs) + ' out')
      + stat('To set aside for tax', money(C.aside), asideNote)
      + stat('Paid toward ' + y, money(C.paid), C.paid > 0 ? (left > 0.004 ? money(left) + ' still to set aside' : 'covers the estimate') : 'no payments recorded')
      + stat('Next date', nx ? esc(pretty(nx.when)) : '\u2014', nx ? esc(nx.title) + ' \u00b7 ' + inDays(daysTo(nx.when)) : 'nothing coming up')
      + '</div>';
    var pays = (X.pays || []).filter(function (p) { return p.status !== 'void' && p.tax_year === y; }).sort(function (a, b) { return a.paid_on < b.paid_on ? 1 : -1; });
    var seLine = e.se ? 'Self-employment tax is Social Security and Medicare for people who work for themselves: 15.3% of 92.35% of the profit, once that comes to $400 or more. The Social Security part stops at ' + money(WAGE_BASE[y] || WAGE_BASE[2027]) + ' of earnings' + (WAGE_BASE[y] ? ' for ' + y : '') + '. The extra 0.9% Medicare tax on high earnings is not included. '
      : 'Self-employment tax is worked out here for sole proprietors and partnerships only. For a corporation the estimate is your rate times the profit. ';
    el.innerHTML = '<div class="tz">' + (X.err ? '<div class="tz-err">' + esc(X.err) + '</div>' : '')
      + '<div class="tz-top"><div class="tz-yrs" role="group" aria-label="Tax year">' + yrs + '</div>'
      + '<label class="tz-ent">Your business files as<select id="tz-ent" onchange="BP_TAXES.setEnt(this.value)">' + ents + '</select></label></div>'
      + kpi
      + '<div class="bpx-panel tz" id="tzAside"><div class="tz-h"><div class="bpx-ptitle">What to set aside<span class="lg2">' + y + ', by payment period</span></div></div>'
      + C.rows.map(function (r) { return periodRow(r, y); }).join('')
      + '<div class="tz-rate"><label for="tz-rate">Income tax to set aside, as a share of profit<small>Federal and state together. Your accountant can give you the number; last year\u2019s income tax divided by last year\u2019s profit is a fair start.</small></label>'
      + '<span class="tz-in"><input id="tz-rate" inputmode="decimal" maxlength="5" placeholder="0" value="' + (C.rate || '') + '" onchange="BP_TAXES.setRate(this.value)">%</span></div>'
      + '<p class="tz-fine">An estimate to help you save, from the money in and costs logged in BuilderPro; it is not a tax calculation. ' + seLine
      + 'The IRS generally expects estimated payments from people who expect to owe $1,000 or more for the year. You generally avoid a penalty when your payments cover 90% of this year\u2019s tax or 100% of last year\u2019s (110% if last year\u2019s adjusted gross income was over $150,000). General information, not tax advice.</p></div>'
      + '<div class="tz-two"><div class="bpx-panel tz" id="tzPays"><div class="tz-h"><div class="bpx-ptitle">Tax payments made<span class="lg2">for ' + y + '</span></div><button type="button" class="tz-add" onclick="BP_TAXES.payAdd(' + y + ',0)"><span class="ms">add</span>Record a payment</button></div>'
      + (pays.length ? pays.slice(0, X.payShown).map(payRow).join('') + (pays.length > X.payShown ? '<button class="bpx-btn ghost tz-more" onclick="BP_TAXES.more(\'pay\')">Show more</button>' : '')
        : '<div class="tz-empty">Nothing recorded for ' + y + '. After you pay the IRS or your state, record it here so you can see what is covered.</div>')
      + '<p class="tz-fine">Recording a payment does not move money. Tax payments are kept here and not counted in your expenses, so your profit stays the profit before income tax.</p></div>'
      + '<div class="bpx-panel tz" id="tzMiles"><div class="tz-h"><div class="bpx-ptitle">Mileage<span class="lg2">' + M.miles.toLocaleString('en-US') + ' business miles \u00b7 ' + money(M.amount) + '</span></div><div class="tz-acts">'
      + (M.list.length ? '<button class="bpx-btn ghost bpx-csv" onclick="BP_TAXES.csvMiles(' + y + ')">' + (window.bpCsvIcon || '') + 'CSV</button>' : '')
      + '<button type="button" class="tz-add" onclick="BP_TAXES.tripAdd()"><span class="ms">add</span>Add a trip</button></div></div>'
      + (M.list.length ? M.list.slice(0, X.tripShown).map(tripRow).join('') + (M.list.length > X.tripShown ? '<button class="bpx-btn ghost tz-more" onclick="BP_TAXES.more(\'trip\')">Show more</button>' : '')
        : '<div class="tz-empty">No trips logged in ' + y + '. Add the drive to a job site, the supplier or an estimate, and it is priced at the IRS rate for that day.</div>')
      + (M.unpriced ? '<p class="tz-fine">' + M.unpriced.toLocaleString('en-US') + ' miles are from a year whose IRS rate is not in BuilderPro, so they are counted in miles only.</p>' : '')
      + '<p class="tz-fine">IRS business rate: ' + (y === 2026 ? '72.5\u00a2 a mile January to June 2026, 76\u00a2 July to December 2026' : y === 2027 ? '76.5\u00a2 a mile for 2027' : y === 2025 ? '70\u00a2 a mile for 2025' : 'not in BuilderPro for ' + y)
      + '. You use the mileage rate or your actual car costs (fuel, repairs, insurance), not both, so this amount is not added to your expenses. Keep the log with your records.</p></div></div>'
      + payeesHtml(y) + buysHtml(y) + datesHtml(y)
      + '<div class="bpx-panel tz" id="tzYear"><div class="tz-h"><div class="bpx-ptitle">Year-end paperwork</div><button class="bpx-btn ghost" style="padding:9px 15px" onclick="bpNav(\'finarchive\')">Open Tax years</button></div>'
      + '<p class="tz-fine" style="margin-top:0">Tax years has each finished year\u2019s profit and loss, every cost grouped by the Schedule C line it usually goes on, and the spreadsheets your accountant asks for. The IRS says to keep tax records for 3 years in most cases, and employment tax records for at least 4 years after the tax is due or paid; some situations need longer.</p></div>'
      + '</div>';
    if (window.bpSpin) bpSpin(false);
  }
  window.bpTaxes = function () {
    css();
    if (!X.year) X.year = nowY();
    if (X.pays && X.trips) draw();
    load().then(function () { if (window._bpCurView === 'fintaxes' || !window._bpCurView) draw(); });
  };
  X.setYear = function (y) { X.year = +y || nowY(); X.payShown = 6; X.tripShown = 6; draw(); };
  X.setEnt = function (k) { if (ENT[k]) { tsave({ entity: k }); draw(); toast('Saved. The dates and the estimate now fit a ' + ENT[k].l.toLowerCase() + '.'); } };
  X.setRate = function (v) {
    var n = Math.round((+String(v).replace(/[^0-9.]/g, '') || 0) * 10) / 10;
    if (n > 60) { toast('Enter a rate from 0 to 60.', 'error'); draw(); return; }
    tsave({ rate: n }); draw(); toast(n ? 'Saved. Setting aside ' + n + '% of profit for income tax.' : 'Saved. No income tax rate set.');
  };
  X.more = function (k) { if (k === 'pay') X.payShown += 20; else X.tripShown += 20; draw(); };
  X.w9 = function (name) {
    var k = String(name || '').toLowerCase(); if (!k) return;
    var m = Object.assign({}, tset().w9 || {}); if (m[k]) delete m[k]; else m[k] = 1;
    tsave({ w9: m }); draw();
  };

  /* ------------------------------------------------------------ the forms --- */
  function say(t) { var m = $('bpx-mmsg'); if (m) { m.style.color = '#1F2125'; m.textContent = t; } }
  function lock(id, on, label) { var b = $(id); if (b) { b.disabled = !!on; if (label) b.textContent = label; } }
  function val(id) { return String(($(id) || {}).value || '').trim(); }
  function payForm(p, y, n) {
    var isNew = !p; p = p || { paid_on: today(), amount: '', paid_to: 'federal', tax_year: y || nowY(), period: n || 0, note: '' };
    var years = [nowY() + 1, nowY(), nowY() - 1, nowY() - 2]; if (years.indexOf(p.tax_year) < 0) years.push(p.tax_year);
    window.bpModal('<div class="tz-form"><h3>' + (isNew ? 'Record a tax payment' : 'Edit tax payment') + '</h3><div class="bpx-sub">A payment you already made to the IRS or your state. This keeps the record; it does not move money.</div>'
      + '<div class="tz-2"><div><label for="tz-pamt">Amount</label><input id="tz-pamt" inputmode="decimal" placeholder="$0" value="' + (p.amount ? esc(p.amount) : '') + '"></div>'
      + '<div><label for="tz-pon">Paid on</label><input type="date" id="tz-pon" max="' + today() + '" value="' + esc(p.paid_on) + '"></div></div>'
      + '<div class="tz-2"><div><label for="tz-pto">Paid to</label><select id="tz-pto">' + Object.keys(TO).map(function (k) { return '<option value="' + k + '"' + (p.paid_to === k ? ' selected' : '') + '>' + TO[k] + '</option>'; }).join('') + '</select></div>'
      + '<div><label for="tz-pyr">For tax year</label><select id="tz-pyr">' + years.sort(function (a, b) { return b - a; }).map(function (v) { return '<option' + (v === p.tax_year ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select></div></div>'
      + '<label for="tz-pper">What it was for</label><select id="tz-pper">' + [1, 2, 3, 4].map(function (i) { return '<option value="' + i + '"' + (p.period === i ? ' selected' : '') + '>Estimated tax: ' + PL[i] + '</option>'; }).join('')
      + '<option value="0"' + (p.period ? '' : ' selected') + '>Something else (with the return, a balance, a notice)</option></select>'
      + '<label for="tz-pnote">Note</label><input id="tz-pnote" maxlength="300" placeholder="Confirmation number, how you paid" value="' + esc(p.note) + '">'
      + '<div class="bpx-mmsg" id="bpx-mmsg"></div>'
      + '<div class="row">' + (isNew ? '' : '<button class="bpx-btn ghost tz-del" onclick="BP_TAXES.payRemove(\'' + esc(p.id) + '\')">Remove</button>')
      + '<button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button class="bpx-btn" id="tz-psave" onclick="BP_TAXES.paySave(\'' + (isNew ? '' : esc(p.id)) + '\')">' + (isNew ? 'Record payment' : 'Save') + '</button></div></div>');
    var a = $('tz-pamt'); if (a && isNew) try { a.focus(); } catch (e) {}
  }
  X.payAdd = function (y, n) { css(); payForm(null, y, n); };
  X.payEdit = function (id) { var p = byId('pays', id); if (p) { css(); payForm(p); } };
  X.paySave = function (id) {
    if (X.busy) return;
    var amt = window.bpParseMoney ? bpParseMoney(val('tz-pamt')) : +val('tz-pamt') || 0, on = val('tz-pon');
    if (!(amt > 0)) return say('Enter the amount you paid.');
    if (amt > 9999999) return say('That amount is too large.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on > today()) return say('Pick the day you paid, today or earlier.');
    var row = { id: id || uid(), paid_on: on, amount: r2(amt), paid_to: TO[val('tz-pto')] ? val('tz-pto') : 'federal', tax_year: +val('tz-pyr') || nowY(), period: Math.max(0, Math.min(4, +val('tz-pper') || 0)), note: val('tz-pnote').slice(0, 300) || null };
    if (!id) row.status = 'ok';
    X.busy = true; lock('tz-psave', true, 'Saving\u2026');
    put('pays', row, !id).then(function (ok) {
      X.busy = false;
      if (!ok) { lock('tz-psave', false, id ? 'Save' : 'Record payment'); return say('That didn\u2019t save. Check your connection and try again.'); }
      bpCloseModal(); X.year = row.tax_year; draw(); toast(id ? 'Payment saved.' : money(row.amount) + ' recorded for ' + row.tax_year + '.');
    });
  };
  X.payRemove = function (id) {
    var p = byId('pays', id); if (!p || X.busy) return;
    if (!confirm('Remove the ' + money(p.amount) + ' payment from this list? Nothing is refunded or cancelled: it only comes off your record here.')) return;
    X.busy = true;
    put('pays', { id: id, status: 'void' }, false).then(function (ok) {
      X.busy = false;
      if (!ok) return say('That didn\u2019t save. Check your connection and try again.');
      bpCloseModal(); draw(); toast('Payment removed from the list.');
    });
  };

  function jobOpts(sel) {
    var jobs = (window.bpJobsGet && bpJobsGet()) || [];
    var act = jobs.filter(function (j) { return j.status !== 'done' || String(j.id) === String(sel); }).slice(0, 80);
    return '<option value="">Not for one job</option>' + act.map(function (j) { return '<option value="' + esc(j.id) + '"' + (String(j.id) === String(sel) ? ' selected' : '') + '>' + esc((j.name || 'Job') + (j.title ? ' \u2014 ' + j.title : '')) + '</option>'; }).join('');
  }
  function places() {
    var seen = {}, out = [];
    (X.trips || []).forEach(function (t) { var k = t.place.toLowerCase(); if (t.place && !seen[k]) { seen[k] = 1; out.push(t.place); } });
    return out.slice(0, 40);
  }
  function tripForm(t) {
    var isNew = !t; t = t || { day: today(), miles: '', place: '', purpose: '', job_id: '' };
    window.bpModal('<div class="tz-form"><h3>' + (isNew ? 'Add a trip' : 'Edit trip') + '</h3><div class="bpx-sub">A drive for the business: to a job site, the supplier, an estimate.</div>'
      + '<label for="tz-tplace">Where you went</label><input id="tz-tplace" list="tz-places" maxlength="160" placeholder="e.g. Oak St job site, ABC Supply" value="' + esc(t.place) + '"><datalist id="tz-places">' + places().map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>'
      + '<div class="tz-2"><div><label for="tz-tmi">Miles</label><input id="tz-tmi" inputmode="decimal" placeholder="0" value="' + (t.miles ? esc(t.miles) : '') + '"></div>'
      + '<div><label for="tz-tday">Day</label><input type="date" id="tz-tday" max="' + today() + '" value="' + esc(t.day) + '"></div></div>'
      + (isNew ? '<label class="tz-chk"><input type="checkbox" id="tz-tround">There and back: double the miles</label>' : '')
      + '<label for="tz-tjob">Job</label><select id="tz-tjob">' + jobOpts(t.job_id) + '</select>'
      + '<label for="tz-twhy">Why</label><input id="tz-twhy" maxlength="200" placeholder="Estimate, materials run, inspection" value="' + esc(t.purpose) + '">'
      + '<div class="bpx-mmsg" id="bpx-mmsg"></div>'
      + '<div class="row">' + (isNew ? '' : '<button class="bpx-btn ghost tz-del" onclick="BP_TAXES.tripRemove(\'' + esc(t.id) + '\')">Remove</button>')
      + '<button class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button class="bpx-btn" id="tz-tsave" onclick="BP_TAXES.tripSave(\'' + (isNew ? '' : esc(t.id)) + '\')">' + (isNew ? 'Add trip' : 'Save') + '</button></div></div>');
    var a = $('tz-tplace'); if (a && isNew) try { a.focus(); } catch (e) {}
  }
  X.tripAdd = function () { css(); tripForm(null); };
  X.tripEdit = function (id) { var t = byId('trips', id); if (t) { css(); tripForm(t); } };
  X.tripSave = function (id) {
    if (X.busy) return;
    var place = val('tz-tplace'), mi = +val('tz-tmi').replace(/[^0-9.]/g, '') || 0, day = val('tz-tday');
    if (($('tz-tround') || {}).checked) mi = mi * 2;
    mi = Math.round(mi * 10) / 10;
    if (!place) return say('Say where you went.');
    if (!(mi > 0)) return say('Enter the miles.');
    if (mi > 5000) return say('That is too many miles for one trip. Split it by day.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today()) return say('Pick the day of the trip, today or earlier.');
    var jid = val('tz-tjob'), jobs = (window.bpJobsGet && bpJobsGet()) || [], j = jobs.filter(function (x) { return String(x.id) === String(jid); })[0];
    var row = { id: id || uid(), day: day, miles: mi, place: place.slice(0, 160), purpose: val('tz-twhy').slice(0, 200) || null, job_id: j ? String(j.id) : null, job_name: j ? String((j.name || 'Job') + (j.title ? ' \u2014 ' + j.title : '')).slice(0, 160) : null };
    if (!id) row.status = 'ok';
    X.busy = true; lock('tz-tsave', true, 'Saving\u2026');
    put('trips', row, !id).then(function (ok) {
      X.busy = false;
      if (!ok) { lock('tz-tsave', false, id ? 'Save' : 'Add trip'); return say('That didn\u2019t save. Check your connection and try again.'); }
      var c = X.mileRate(day); bpCloseModal(); X.year = +day.slice(0, 4); draw();
      toast(id ? 'Trip saved.' : mi.toLocaleString('en-US') + ' miles added' + (c ? ': ' + money(r2(mi * c / 100)) + ' at the IRS rate.' : '.'));
    });
  };
  X.tripRemove = function (id) {
    var t = byId('trips', id); if (!t || X.busy) return;
    if (!confirm('Remove the ' + t.miles + ' mile trip to ' + t.place + ' from your mileage log?')) return;
    X.busy = true;
    put('trips', { id: id, status: 'void' }, false).then(function (ok) {
      X.busy = false;
      if (!ok) return say('That didn\u2019t save. Check your connection and try again.');
      bpCloseModal(); draw(); toast('Trip removed.');
    });
  };
  X.csvMiles = function (y) {
    if (!window.bpCsv) return;
    var M = X.miles(y);
    bpCsv('mileage-' + y, ['Day', 'Where', 'Why', 'Job', 'Miles', 'IRS rate (cents)', 'Amount'], M.list.slice().reverse().map(function (t) { var c = X.mileRate(t.day); return [t.day, t.place, t.purpose, t.job_name, t.miles, c || '', c ? r2(t.miles * c / 100) : '']; })
      .concat([['Total', '', '', '', M.miles, '', M.amount]]));
  };

  /* ------------------------------------ a line for the Finances overview --- */
  /* "Estimated tax for September to December · due Jan 15 · in 13 days" when a date is within 30 days */
  window.bpTaxesStrip = function () {
    if (crew()) return '';
    var nx; try { nx = X.next(); } catch (e) { nx = null; }
    if (!nx) return '';
    var n = daysTo(nx.when); if (n > 30) return '';
    css();
    return '<button type="button" id="tzStrip" class="tz-strip" onclick="bpNav(\'fintaxes\')"><span class="ms">event</span><span><b>' + esc(nx.title) + '</b><small>' + esc(longDay(nx.when)) + ' \u00b7 ' + inDays(n) + '</small></span><span class="ms">chevron_right</span></button>';
  };
})();
