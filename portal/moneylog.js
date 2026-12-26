/* A tracking number for every payment (owner, 2026-12-26: "make sure every transaction has a tracking number").
   Card and bank payments, and invoices marked paid, get theirs on the server (table money_log). Everything recorded by
   hand here gets one from bpMoneyTrack(): the number is made on the device, so it shows at once and works without a signal.
   Lines are never changed or removed: an undo is its own line, with its own number.

     bpMoneyTrack({ amount, dir:'in'|'out', method, who, note, job }) -> 'BP-7K4M-92QX'   (a minus amount is an undo)
     bpTrackInv(invoiceId) -> Promise<[{ref, amount, method, at}]>                    the numbers on one invoice
     bpMoneyDraw()  Finances > Invoices > Payments       bpMoneyJob(id, el)  a project's Money tab */
(function () {
  'use strict';
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var usd = function (n) { n = Math.round((+n || 0) * 100) / 100; return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var $ = function (id) { return document.getElementById(id); };
  var on = function () { return !!(window.BP_LIVE && window.BP_SB && BP_SB.rpc && !window._bpDemo) && !(window.bpTeamIsSub && bpTeamIsSub()); };
  var crew = function () { return !!(window.bpTeamIsCrew && bpTeamIsCrew()); };
  var A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var L = [], mine = [], state = '', find = '', n = 8;   /* L: from the server, mine: recorded on this screen just now */
  var HOW = { online: 'Paid online', cash: 'Cash', check: 'Check', bank: 'Bank transfer', other: 'Another way', hand: 'Cash, check or transfer', lender: 'From the lender', insurer: 'From the insurer', typed: 'Typed on the project', finances: 'Added in Finances', pay: 'Crew pay', sub: 'Subcontractor', cost: 'Job cost', receipt: 'Receipt or bill' };

  function make() {
    var b = new Uint8Array(16), r = '', i = 0;
    while (r.length < 8) { if (i % 16 === 0) crypto.getRandomValues(b); if (b[i % 16] < 248) r += A[b[i % 16] % 31]; i++; }
    return 'BP-' + r.slice(0, 4) + '-' + r.slice(4);
  }
  window.bpMoneyTrack = function (o) {
    var amt = Math.round((+(o && o.amount) || 0) * 100) / 100, j = o && o.job; if (!amt || crew() || (j && j.sample)) return '';
    var x = { ref: make(), dir: o.dir === 'out' ? 'out' : 'in', amount: amt, method: o.method || 'other', who: String(o.who || (j && j.name) || '').slice(0, 120), note: String(o.note || (j && j.title) || '').slice(0, 200), job_id: j ? String(j.id) : null, at: new Date().toISOString() };
    mine.unshift(x);
    if (on()) send(x, 0);
    setTimeout(function () { draw(); jobDraw(); }, 0);
    return x.ref;
  };
  /* every save of the jobs and of Finances comes through here first (app.html bpTrackSave), so an expense, a receipt,
     crew pay or side income gets its number wherever it was added: by hand, by Lisa, from a scan or a supply order.
     snap: how things looked at the last save. Entries from before tracking numbers are left alone. */
  window.bpTrackSaved = function (kind, snap, list, str) {
    if (crew()) return;
    var old = function (id) { var p = snap[id]; try { return p ? JSON.parse(p.s) : null; } catch (e) { return null; } }, c = function (v) { return Math.round((+v || 0) * 100); };
    if (kind === 'fin') {
      var here = {}, add = [];
      var line = function (x, amt) { var pay = !!x.payKey, m = pay && /^Pay — (.+?), (.+)$/.exec(x.note || ''); return bpMoneyTrack({ amount: amt, dir: x.kind === 'income' ? 'in' : 'out', method: pay ? 'pay' : x.receiptId ? 'receipt' : 'finances', who: m ? m[1] : x.note || x.category, note: m ? 'Pay, ' + m[2] : x.category }); };
      list.forEach(function (x) {
        if (!x || x.id == null) return; here[x.id] = 1; if (x.recur || x.sample) return;
        if (!snap[x.id]) { add.push(x); return; }
        if (!x.ref || snap[x.id].s === str(x)) return;
        var o = old(x.id); if (o && c(o.amount) !== c(x.amount)) line(x, (c(x.amount) - c(o.amount)) / 100);
      });
      if (add.length <= 20) add.forEach(function (x) { x.ref = line(x, x.amount) || undefined; });   /* more than that is an import, not payments */
      Object.keys(snap).forEach(function (id) { if (here[id]) return; var o = old(id); if (o && o.ref && !o.recur) line(o, -o.amount); });
      return;
    }
    /* costs on a job. A subcontractor's invoice is counted when it's paid, and a lender's fee isn't a payment */
    list.forEach(function (j) {
      if (!j || j.sample || !Array.isArray(j.expenses) && !snap[j.id] || !snap[j.id] || snap[j.id].s === str(j)) return;
      var o = old(j.id); if (!o) return;
      var skip = function (e) { return !e || /^(subinv|finfee):/.test(e.key || ''); }, was = (o.expenses || []).filter(function (e) { return !skip(e); }), fresh = [];
      var take = function (f) { for (var i = 0; i < was.length; i++) if (f(was[i])) return was.splice(i, 1)[0]; return null; };
      var line = function (e, amt) { return bpMoneyTrack({ amount: amt, dir: 'out', method: e.receiptId ? 'receipt' : 'cost', who: e.note || e.cat, note: e.cat, job: j }); };
      (j.expenses || []).filter(function (e) { return !skip(e); }).map(function (e) {
        return [e, e.key ? take(function (w) { return w.key === e.key; }) : take(function (w) { return !w.key && (e.ref ? w.ref === e.ref : w.cat === e.cat && (w.note || '') === (e.note || '') && c(w.amt) === c(e.amt)); })];
      }).forEach(function (p) {
        var e = p[0], w = p[1]; if (!w) { fresh.push(e); return; }
        if (w.ref) { e.ref = w.ref; if (c(w.amt) !== c(e.amt)) line(e, (c(e.amt) - c(w.amt)) / 100); }
      });
      if (fresh.length <= 20) fresh.forEach(function (e) { var r = line(e, e.amt); if (r) e.ref = r; });
      was.forEach(function (w) { if (w.ref) line(w, -w.amt); });
    });
  };
  function send(x, k) {
    var again = function () { if (k < 3) setTimeout(function () { send(x, k + 1); }, 2000 * Math.pow(3, k)); };
    Promise.resolve(BP_SB.rpc('money_log_add', { p: Object.assign({}, x, { amount: x.amount.toFixed(2) }) })).then(function (r) { if (r && r.error) again(); }, again);
  }
  window.bpTrackInv = function (id) {
    if (!on() || !id) return Promise.resolve([]);
    return Promise.resolve(BP_SB.rpc('money_log_invoice_refs', { p_invoice: id })).then(function (r) { return r && Array.isArray(r.data) ? r.data : []; }, function () { return []; });
  };
  function all() { var had = {}; L.forEach(function (x) { had[x.ref] = 1; }); return mine.filter(function (x) { return !had[x.ref]; }).concat(L); }
  function load() {
    if (!on() || crew()) { state = 'ok'; return draw(); }
    if (!L.length && state !== 'ok') state = 'wait';
    Promise.resolve(BP_SB.rpc('money_log_list', { p_limit: 1000 })).then(function (r) {
      if (r && Array.isArray(r.data)) { L = r.data; state = 'ok'; } else if (!L.length) state = 'bad';
      draw(); jobDraw();
    }, function () { if (!L.length) state = 'bad'; draw(); });
  }
  /* signed in as someone else: nothing carries over */
  window.bpMoneyForget = function () { L = []; mine = []; state = ''; find = ''; };

  function day(t) { var d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); }
  function what(x) { return x.amount < 0 ? 'Undone or lowered' : x.dir === 'out' ? 'Paid out' : 'Money in'; }
  function rows(a) {
    return '<div class="ml-l">' + a.map(function (x) {
      var out = (x.dir === 'out') !== (x.amount < 0);
      return '<button type="button" class="ml-r" data-ml="' + esc(x.ref) + '"><span class="ml-ic ' + (x.amount < 0 ? 'un' : out ? 'out' : 'in') + '"><span class="ms">' + (x.amount < 0 ? 'undo' : out ? 'north_east' : 'south_west') + '</span></span>'
        + '<span class="ml-t"><b>' + esc(x.who || x.note || what(x)) + '</b><small>' + esc([x.amount < 0 ? 'Undone or lowered' : HOW[x.method] || '', day(x.at)].filter(Boolean).join(' · ')) + '</small></span>'
        + '<span class="ml-a"><b>' + (out ? '−' : '+') + usd(Math.abs(x.amount)) + '</b><small>' + esc(x.ref) + '</small></span></button>';
    }).join('') + '</div>';
  }
  var flat = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9.]/g, ''); };
  function hit(x, q) { return [x.ref, x.who, x.note, x.invoice_no, Math.abs(+x.amount).toFixed(2)].some(function (v) { return flat(v).indexOf(q) >= 0; }); }
  function list() { var q = flat(find.replace(/^#/, '')); return q ? all().filter(function (x) { return hit(x, q); }) : all(); }
  function body() {
    var a = list();
    if (state === 'wait' && !a.length) return '<p class="ml-e">Loading payments…</p>';
    if (state === 'bad' && !a.length) return '<p class="ml-e">Payments couldn’t be loaded. <button type="button" class="bpx-linkbtn" data-mlx="again">Try again</button></p>';
    if (!a.length) return '<p class="ml-e">' + (find ? 'Nothing matches “' + esc(find) + '”.' : 'No payments yet. Each one shows here with its own tracking number.') + '</p>';
    return rows(a.slice(0, n)) + (a.length > n ? '<button type="button" class="bpx-rowbtn ml-more" data-mlx="more">Show more</button>' : '');
  }
  function draw() {
    var h = $('bpxMoneyLog'); if (!h) return;
    if (!h.firstChild) h.innerHTML = '<div class="bpx-panel ml"><div class="bpx-ptitle">Payments<span class="lg2">every one has a tracking number</span></div>'
      + '<label class="ml-f"><span class="ms" aria-hidden="true">search</span><input id="ml-q" type="search" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Tracking number, name or amount" aria-label="Find a payment" value="' + esc(find) + '"></label><div id="ml-b"></div></div>';
    $('ml-b').innerHTML = body();
  }
  window.bpMoneyDraw = function () { if (crew() || !$('bpxMoneyLog')) return; draw(); load(); };

  /* a project's Money tab */
  var JB = null;
  function jobDraw() {
    if (!JB || !document.contains(JB.el)) return;
    var a = all().filter(function (x) { return x.job_id && String(x.job_id) === JB.id; });
    JB.el.innerHTML = a.length ? '<h3 class="ml-h">Payments on this job</h3><div class="ml">' + rows(a.slice(0, JB.n)) + (a.length > JB.n ? '<button type="button" class="bpx-rowbtn ml-more" data-mlx="jmore">Show more</button>' : '') + '</div>' : '';
  }
  window.bpMoneyJob = function (id, el) { if (crew() || !el) return; JB = { id: String(id), el: el, n: 6 }; jobDraw(); if (on()) load(); };

  function one(ref) {
    var x = all().filter(function (y) { return y.ref === ref; })[0]; if (!x || !window.bpModal) return;
    var j = x.job_id && window.bpJobsGet ? bpJobsGet().filter(function (y) { return y && String(y.id) === String(x.job_id); })[0] : null;
    var row = function (k, v) { return v ? '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>' : ''; };
    bpModal('<div class="ml-one"><small class="ml-k">' + what(x) + '</small><b class="ml-big">' + usd(Math.abs(x.amount)) + '</b>'
      + '<button type="button" class="ml-ref" data-mlc="' + esc(x.ref) + '" aria-label="Copy tracking number ' + esc(x.ref) + '"><span><small>Tracking number</small><b>' + esc(x.ref) + '</b></span><em><span class="ms">content_copy</span><i>Copy</i></em></button>'
      + '<dl>' + row(x.dir === 'out' ? 'To' : 'From', x.who) + row('For', x.note) + row('Job', j && (j.title || j.name)) + row('Invoice', x.invoice_no ? '#' + x.invoice_no : '') + row('How', HOW[x.method]) + row('When', new Date(x.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</dl>'
      + '<button type="button" class="bpx-btn ml-ok" onclick="bpCloseModal()">Done</button></div>');
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-ml],[data-mlx],[data-mlc]'); if (!t) return;
    var x = t.getAttribute('data-mlx'), c = t.getAttribute('data-mlc');
    if (x === 'more') { n += 20; draw(); } else if (x === 'jmore') { JB.n += 20; jobDraw(); } else if (x === 'again') { state = ''; load(); draw(); }
    else if (c) { var i = t.querySelector('i'), ok = function () { if (i) { i.textContent = 'Copied'; setTimeout(function () { i.textContent = 'Copy'; }, 1600); } }; try { navigator.clipboard.writeText(c).then(ok, function () {}); } catch (er) {} }
    else one(t.getAttribute('data-ml'));
  });
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'ml-q') { find = e.target.value; n = 8; $('ml-b').innerHTML = body(); } });
})();
