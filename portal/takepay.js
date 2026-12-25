/* Take a payment in person with a QR code (owner, 2026-12-25: "build the QR code version").
     1  how much, and which job (or a name)            2  the code fills the screen; the customer scans it and pays
     3  the screen turns into "Paid" by itself
   The code is a normal BuilderPro invoice link (functions/invoices, send:"none": nobody is emailed or texted), so the
   customer pays on the contractor's own Stripe, the job counts it and it shows in Invoices like any other.
     bpTakePay()                 from + and Payouts
     bpTakePay({ job: id })      from a project
     bpTakePay({ inv: { id } })  an invoice that already exists (Invoices list): straight to the code
   Tap to pay will be a second button on step 1 when there is a store app. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var usd = function (n) { return '$' + (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var r2 = function (n) { return Math.round((+n || 0) * 100) / 100; };
  var api = function (b) { return window.bpAuthApi ? bpAuthApi(window.GHL_INV_URL, b) : Promise.reject(new Error('signin')); };
  var jobs = function () { return ((window.bpJobsGet && bpJobsGet()) || []).filter(function (j) { return j && !j.sample; }); };
  var job = function (id) { return id ? jobs().filter(function (j) { return j.id === id; })[0] : null; };
  var toast = function (t, k) { if (window.bpToast) bpToast(t, k); };
  var P = null, T = 0, lock = null;

  function parse(v) { v = String(v || '').replace(/[$,\s]/g, ''); return /^\d*(\.\d{0,2})?$/.test(v) && +v > 0 ? r2(v) : 0; }
  function left(j) { return j ? r2(Math.max(0, (+j.estimate || 0) - (+j.collected || 0))) : 0; }
  function here() { return !!$('tp'); }
  function modal(h) { bpModal('<div class="tp" id="tp">' + h + '</div>'); var m = $('bpx-modal'); if (m) m.classList.add('tp-m'); }
  function err(t) { var e = $('tp-err'); if (e) e.textContent = t || ''; }

  window.bpTakePay = function (o) {
    o = o || {}; stop();
    if (window.bpLocked && bpLocked('invoices')) { bpNav('invoices'); return; }
    var j = job(o.job);
    P = { job: j ? j.id : '', name: j ? j.name || '' : '', amt: '', note: '', inv: null, made: false, from: j && $('bpx-modal') && $('pjs-title') ? j.id : '' };
    if (o.inv) { o.inv = (window._bpInvItems || []).filter(function (v) { return v.id === o.inv.id; })[0]; if (!o.inv) return; P.inv = { id: o.inv.id, number: o.inv.number, link: o.inv.link, amount: r2(o.inv.due), name: o.inv.contact || '' , phone: o.inv.phone, email: o.inv.email }; P.name = P.inv.name; ready(function () { code(); }); return; }
    form(); ready();
  };

  /* can customers pay by card yet? If not, the bank comes first */
  function ready(then) {
    var q = P;
    if (then) modal('<h3>Take payment</h3><p class="tp-sub">One moment…</p>');
    api({ op: 'status' }).then(function (d) {
      if (q !== P || !here()) return;
      if (d && d.ok && !d.stripe) { nobank(); return; }
      if (then) then();
    }, function () { if (q === P && here() && then) then(); });
  }
  function nobank() {
    modal('<span class="tp-ic"><span class="ms">account_balance</span></span><h3>Connect your bank first</h3><p class="tp-sub">Then customers can pay you by card right from your phone. No Stripe account? We’ll set one up with you.</p>'
      + '<div class="row"><button type="button" class="bpx-btn ghost" onclick="bpCloseModal()">Not now</button><button type="button" class="bpx-btn" data-tp="bank">Connect bank</button></div>');
  }

  function form() {
    var L = jobs().filter(function (j) { return j.status === 'active' || j.id === P.job; });
    modal('<h3>Take payment</h3><p class="tp-sub">Your customer scans a code on your screen and pays on their phone.</p>'
      + '<label class="tp-amt" for="tp-amt"><span>$</span><input id="tp-amt" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="Amount" value="' + esc(P.amt) + '"></label>'
      + '<div id="tp-left"></div>'
      + (L.length ? '<label class="tp-l" for="tp-job">Job</label><select id="tp-job"><option value="">No job, just a payment</option>' + L.map(function (j) { return '<option value="' + esc(j.id) + '"' + (j.id === P.job ? ' selected' : '') + '>' + esc((j.name || 'Project') + (j.title ? ' · ' + j.title : '')) + '</option>'; }).join('') + '</select>' : '')
      + '<div id="tp-who"><label class="tp-l" for="tp-name">Customer’s name</label><input id="tp-name" maxlength="80" autocomplete="off" placeholder="So you know who paid" value="' + esc(P.job ? '' : P.name) + '"></div>'
      + '<label class="tp-l" for="tp-note">What it’s for <i>optional</i></label><input id="tp-note" maxlength="100" autocomplete="off" placeholder="Gutter repair" value="' + esc(P.note) + '">'
      + '<p class="tp-err" id="tp-err" role="alert"></p>'
      + '<button type="button" class="bpx-btn tp-go" id="tp-go" data-tp="make"><span class="ms">qr_code_2</span>Show the code</button>');
    pick(); var a = $('tp-amt'); if (a) setTimeout(function () { try { a.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function pick() {
    var j = job(P.job), n = left(j), h = $('tp-left'), w = $('tp-who');
    if (w) w.hidden = !!j;
    if (h) h.innerHTML = n > 0 ? '<button type="button" class="tp-chip" data-tp="left" data-v="' + n.toFixed(2) + '">Everything left: ' + usd(n) + '</button>' : '';
  }

  function make(btn) {
    if (P.busy) return;
    var j = job(P.job), n = parse(P.amt);
    if (!n) { err('Enter the amount, like 250 or 250.00.'); $('tp-amt').focus(); return; }
    if (n < 0.5) { err('The smallest card payment is $0.50.'); return; }
    if (n > 999999) { err('That’s more than one payment can be.'); return; }
    if (navigator.onLine === false) { err('You need a connection to take a card. Try again when you have signal.'); return; }
    err(''); P.busy = true; btn.disabled = true; btn.innerHTML = 'Making the code…';
    var q = P, name = j ? j.name || '' : P.name.trim(), note = P.note.trim(), t = note || (j && j.title ? 'Payment: ' + j.title : 'Payment');
    var back = function (m) { if (q !== P) return; P.busy = false; if (!$('tp-go')) return; btn.disabled = false; btn.innerHTML = '<span class="ms">qr_code_2</span>Show the code'; err(m); };
    api({ action: 'create', send: 'none', contactId: j && j.contactId || '', contactName: name || 'Customer', phone: j && j.phone || '', email: j && j.email || '', title: t, amount: n,
      items: [{ name: t, qty: 1, amount: n }], dueDays: 0, jobId: j ? j.id : '', kind: j ? 'progress' : 'full' }).then(function (d) {
      if (!d || !d.ok || !d.link) { back((d && d.error) || 'The code couldn’t be made. Try again.'); return; }
      bill(j, d.id, n);
      if (q !== P || !here()) { api({ op: 'void', id: d.id }).then(function () { bill(j, d.id, 0); }, function () {}); return; }   /* closed while it was being made: no stray invoice */
      P.busy = false; P.made = true; P.inv = { id: d.id, number: d.number, link: d.link, amount: n, name: name, phone: j && j.phone, email: j && j.email }; code();
    }, function () { back('Couldn’t reach the server. Try again.'); });
  }
  /* the estimate builder counts it as billed, so it isn't invoiced twice. 0 takes it off again */
  function bill(j, id, n) {
    if (!j || !window.bpJobsSet) return;
    try { var all = bpJobsGet(), x = all.filter(function (y) { return y && y.id === j.id; })[0]; if (!x || !x.quote) return; var l = (x.quote.invoices || []).filter(function (v) { return v.id !== id; }); if (n) l.push({ id: id, type: 'progress', amount: n, at: Date.now() }); x.quote.invoices = l; bpJobsSet(all); } catch (e) {}
  }

  function code() {
    var v = P.inv, c = document.createElement('canvas');
    modal('<div class="tp-top"><b class="tp-big">' + usd(v.amount) + '</b><span>' + esc([v.name, v.number ? 'Invoice #' + v.number : ''].filter(Boolean).join(' · ')) + '</span></div>'
      + '<div class="tp-qr" id="tp-qr" role="img" aria-label="Payment code for ' + usd(v.amount) + '"></div>'
      + '<p class="tp-say">Point your phone’s camera here to pay</p>'
      + '<p class="tp-st" id="tp-st" role="status"><i></i><span>Waiting for them to scan</span></p>'
      + '<div class="row tp-row"><button type="button" class="bpx-btn ghost" data-tp="link">Send the link</button><button type="button" class="bpx-btn" data-tp="done">Close</button></div>'
      + (P.made ? '<button type="button" class="tp-x" data-tp="void">Cancel this payment</button>' : ''));
    try { var px = 10, n = (bpQR(v.link).size + 4) * px; c.width = c.height = n; var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); g.translate(-2 * px, -2 * px); bpQRDraw(g, v.link, 0, 0, px, '#1F2125', '#FFFFFF'); $('tp-qr').appendChild(c); }
    catch (e) { $('tp-qr').innerHTML = '<p>The code couldn’t be drawn. Send them the link instead.</p>'; }
    awake(true); P.t0 = Date.now(); T = setTimeout(watch, 3000);
  }
  function st(t, k) { var e = $('tp-st'); if (!e) return; e.className = 'tp-st ' + (k || ''); e.querySelector('span').textContent = t; }
  function watch() {
    clearTimeout(T); if (!P || !P.inv || !$('tp-qr')) { stop(); return; }
    var q = P, gone = Date.now() - P.t0;
    var again = function () { if (q === P && $('tp-qr') && gone < 30 * 60000) T = setTimeout(watch, gone < 5 * 60000 ? 3000 : 10000); else if ($('tp-qr')) st('Not paid yet. Check Invoices later.'); };
    if (document.hidden) { T = setTimeout(watch, 3000); return; }
    api({ op: 'check', id: P.inv.id }).then(function (d) {
      if (q !== P || !$('tp-qr')) return;
      if (d && d.ok) {
        if (d.status === 'void') { stop(); bpCloseModal(); toast('That payment was cancelled.'); return; }
        if (d.status === 'paid' || d.due < P.inv.amount - 0.004) { paid(d); return; }
        if (d.viewed && P.made) st('They opened it. Waiting for the payment', 'on');
      }
      again();
    }, function () { if (q !== P) return; st('No connection. Still checking', 'off'); again(); });
  }
  function paid(d) {
    var v = P.inv, got = r2(v.amount - Math.max(0, d.due || 0)); stop();
    modal('<div class="tp-ok"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30"/><path d="M20 33l8.5 8.5L45 25"/></svg><b class="tp-big">' + usd(got) + '</b><h3 role="status">Paid</h3><p class="tp-sub">' + esc(v.name && v.name !== 'Customer' ? v.name + ' paid' : 'Your customer paid') + '. It’s on ' + (P.job ? 'the job and in Invoices.' : 'invoice #' + esc(v.number) + '.') + '</p></div>'
      + '<button type="button" class="bpx-btn tp-go" data-tp="end">Done</button>');
    if (window.bpHaptic) bpHaptic('success');
    if (window.bpInvReload) bpInvReload();
    if (window.bpLive && bpLive.now) bpLive.now('jobs');
  }
  /* finished: back to the project it was opened from */
  function end() { var f = P && P.from; stop(); bpCloseModal(); if (f && window.bpProjOpen) bpProjOpen(f); }
  function stop() { clearTimeout(T); T = 0; awake(false); }
  /* the phone doesn't dim while the customer is scanning */
  function awake(on) {
    try {
      if (on && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if ($('tp-qr')) lock = l; else l.release(); }, function () {});
      else if (lock) { lock.release(); lock = null; }
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && $('tp-qr')) { awake(true); watch(); } });

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#tp [data-tp]'); if (!b || !P) return; var k = b.getAttribute('data-tp');
    if (k === 'make') make(b);
    else if (k === 'left') { P.amt = b.getAttribute('data-v'); $('tp-amt').value = P.amt; err(''); }
    else if (k === 'bank') { bpCloseModal(); bpNav('payouts'); }
    else if (k === 'link') { var v = P.inv; stop(); bpLinkBox({ title: 'Send the payment link', link: v.link, name: v.name, phone: v.phone, email: v.email, text: 'Here’s your link to pay ' + usd(v.amount) + ': ' }); }
    else if (k === 'end') end();
    else if (k === 'done') { end(); if (P.made) toast('Not paid yet. It’s in Invoices if you need the code again.'); if (window.bpInvReload) bpInvReload(); }
    else if (k === 'void') {
      b.disabled = true; var q = P;
      api({ op: 'void', id: q.inv.id }).then(function (d) {
        if (d && d.ok) { bill(job(q.job), q.inv.id, 0); end(); toast('Payment cancelled. The code no longer works.'); if (window.bpInvReload) bpInvReload(); }
        else { b.disabled = false; toast((d && d.error) || 'That didn’t go through.', 'error'); }
      }, function () { b.disabled = false; toast('Couldn’t reach the server. Try again.', 'error'); });
    }
  });
  document.addEventListener('input', function (e) {
    var t = e.target; if (!P || !t || !t.closest || !t.closest('#tp')) return;
    if (t.id === 'tp-amt') { P.amt = t.value; err(''); } else if (t.id === 'tp-name') P.name = t.value; else if (t.id === 'tp-note') P.note = t.value;
    else if (t.id === 'tp-job') { P.job = t.value; pick(); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.closest && e.target.closest('#tp') && e.target.tagName === 'INPUT') { e.preventDefault(); var b = $('tp-go'); if (b && !b.disabled) b.click(); } });
})();
