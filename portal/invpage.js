/* ==================================================================
   The customer's invoice page: #inv=<token>   (2026-12-01)

   What a customer opens from an invoice email (or the link the contractor
   texted them). No login: the token in the link is the credential, and
   everything goes through functions/invoices. They see the contractor's
   brand, every line and what's due, and pay by card on the contractor's own
   Stripe (Checkout). Paying marks the invoice paid in BuilderPro and on the
   job, and the contractor is told at once. Nothing goes through the old CRM.
   Stripe sends them back to #inv=<token>&paid=1.
   ================================================================== */
(function () {
  'use strict';
  var m = /[#&]inv=([a-f0-9]{40})\b/i.exec(location.hash || '');
  if (!m) return;
  var TOKEN = m[1].toLowerCase(), BACK = /[#&]paid=1\b/.test(location.hash || '');
  /* went to Stripe from this page and came back without paying (2027-01-02) */
  var LEFT = false; try { LEFT = !BACK && sessionStorage.getItem('bpIvGo') === TOKEN; sessionStorage.removeItem('bpIvGo'); } catch (x) {}
  var URL_FN = (window.BP_URL || 'https://ttzwzouhiwdwamuimhpo.supabase.co') + '/functions/v1/invoices';
  var S = { v: null, busy: false };
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { return '$' + (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var date = function (s) { if (!s) return ''; var d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T12:00:00' : s); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }); };
  var api = function (body) {
    var k = window.BP_ANON || '';
    var go = function () { return fetch(URL_FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: k, Authorization: 'Bearer ' + k }, body: JSON.stringify(body) }); };
    return go().catch(function () { return new Promise(function (r) { setTimeout(r, 1500); }).then(go); }).then(function (r) { return r.json(); });
  };
  function host() {
    var h = document.getElementById('bpSign');
    if (!h) { h = document.createElement('div'); h.id = 'bpSign'; document.body.appendChild(h); }
    return h;
  }
  var pow = function () { return window.bpPoweredBy ? bpPoweredBy() : ''; };
  function head() {
    var co = (S.v && S.v.business) || {};
    if (co.logo) return '<div class="sg-brand"><img class="sg-logo" src="' + esc(co.logo) + '" alt="' + esc(co.name || 'Contractor logo') + '"></div>';
    return co.name ? '<div class="sg-brand"><span class="sg-mono" aria-hidden="true">' + esc(co.name.charAt(0).toUpperCase()) + '</span><b class="sg-co">' + esc(co.name) + '</b></div>' : '';
  }
  function fail(msg) {
    host().innerHTML = '<div class="sg-wrap"><div class="sg-card">' + (S.v ? head() : '') + '<h1 class="sg-h">Invoice unavailable</h1><p class="sg-p">' + esc(msg) + '</p></div>' + pow() + '</div>';
  }
  function contact() {
    var co = (S.v && S.v.business) || {}, out = [];
    if (co.phone) out.push('<a href="tel:' + esc(co.phone) + '">' + esc(co.phone) + '</a>');
    if (co.email) out.push('<a href="mailto:' + esc(co.email) + '">' + esc(co.email) + '</a>');
    return out.join(' · ');
  }
  function start() {
    document.documentElement.classList.add('bp-signing-boot');
    document.body.classList.add('bp-signing');
    host().innerHTML = '<div class="sg-wrap"><div class="sg-card ep-card"><div class="sg-load">Loading your invoice…</div></div></div>';
    api({ op: 'get', token: TOKEN }).then(function (d) {
      if (!d || !d.ok) { fail('We couldn’t find this invoice. Check the link, or ask your contractor to send it again.'); return; }
      S.v = d.invoice; if (S.v.paid > 0) refs();
      var co = S.v.business || {}, st = window.bpBrandVars ? bpBrandVars(co.color) : '', h = host();
      if (st) { h.setAttribute('style', st); h.classList.add('br'); }
      document.title = (co.name ? co.name + ' · ' : '') + 'Invoice #' + S.v.number;
      draw();
      /* back from checkout: the card can take a few seconds to be recorded, so look again once */
      if (BACK && S.v.status !== 'paid') setTimeout(function () { api({ op: 'get', token: TOKEN }).then(function (d2) { if (d2 && d2.ok) { S.v = d2.invoice; if (S.v.paid > 0) refs(); draw(); } }).catch(function () {}); }, 4000);
    }, function () { fail('We couldn’t load your invoice just now. Check your connection and reload the page.'); });
  }
  /* the same tracking number the contractor sees (portal/moneylog.js) */
  function refs() {
    var k = window.BP_ANON || '';
    fetch((window.BP_URL || 'https://ttzwzouhiwdwamuimhpo.supabase.co') + '/rest/v1/rpc/money_log_receipt', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: k, Authorization: 'Bearer ' + k }, body: JSON.stringify({ p_token: TOKEN }) })
      .then(function (r) { return r.ok ? r.json() : []; }).then(function (a) { if (Array.isArray(a) && a.length) { S.refs = a; draw(); } }).catch(function () {});
  }
  function lines(v) {
    var it = v.items || [];
    return '<div class="ep-lines">' + it.map(function (l) {
      var q = +l.qty || 1;
      return '<div class="ep-l"><span>' + esc(l.name) + (q !== 1 ? ' <small>× ' + q + '</small>' : '') + (l.description && l.description !== l.name ? '<small class="ep-ld">' + esc(l.description) + '</small>' : '') + '</span><b>' + money(q * (+l.amount || 0)) + '</b></div>';
    }).join('')
      + (v.discount > 0 ? '<div class="ep-l"><span>Discount</span><b>&minus;' + money(v.discount) + '</b></div>' : '')
      + (v.paid > 0 && v.status !== 'paid' ? '<div class="ep-l"><span>Paid so far</span><b>&minus;' + money(v.paid) + '</b></div>' : '')
      + '</div>';
  }
  function draw() {
    var v = S.v, h = host(); if (!v) return;
    var first = String(v.customer || '').split(/\s+/)[0];
    var paid = v.status === 'paid' || v.due <= 0.004, voided = v.status === 'void';
    var late = !paid && !voided && v.dueDate && new Date(v.dueDate + 'T23:59:59') < new Date();
    var meta = '<div class="iv-meta"><div><span>Invoice</span><b>#' + esc(v.number) + '</b></div><div><span>Issued</span><b>' + esc(date(v.issued)) + '</b></div>'
      + (paid ? '<div><span>Paid</span><b>' + esc(date(v.paidAt) || 'Yes') + '</b></div>' : v.dueDate ? '<div><span>Due</span><b' + (late ? ' class="late"' : '') + '>' + esc(date(v.dueDate)) + '</b></div>' : '<div><span>Due</span><b>On receipt</b></div>')
      + '</div>';
    var top;
    if (voided) top = '<h1 class="sg-h">This invoice was cancelled</h1><p class="sg-p">There’s nothing to pay on it. Questions? Contact ' + esc((v.business || {}).name || 'your contractor') + (contact() ? ': ' + contact() : '') + '.</p>';
    else if (paid) top = '<div class="iv-paid"><span class="ms">check_circle</span><div><b>Paid in full</b><small>' + money(v.total) + (v.paidAt ? ' · ' + esc(date(v.paidAt)) : '') + '. Thank you!</small></div></div><h1 class="sg-h">' + esc(v.title || 'Invoice') + '</h1>';
    else if (BACK) top = '<div class="iv-paid wait"><span class="ms">hourglass_top</span><div><b>Thank you, your payment is going through</b><small>A receipt is on its way to your email. Card payments clear right away; bank payments take about 4 business days. This page updates once it clears.</small></div></div><h1 class="sg-h">' + esc(v.title || 'Invoice') + '</h1>';
    else top = (LEFT ? '<div class="iv-paid wait" id="ivLeft"><span class="ms">info</span><div><b>Payment not finished</b><small>You came back before paying, so nothing was charged. You can try again below whenever you\u2019re ready.</small></div></div>' : '')
      + '<h1 class="sg-h">' + esc(v.title || 'Invoice') + '</h1><p class="sg-p">' + (first ? 'For ' + esc(first) + '. ' : '') + (late ? 'This was due ' + esc(date(v.dueDate)) + '.' : v.dueDate ? 'Due ' + esc(date(v.dueDate)) + '.' : 'Due when you receive it.') + '</p>';
    var pay = '';
    if (!paid && !voided && !BACK) {
      pay = v.canPay
        ? '<div class="sg-msg" id="ivMsg"></div><button class="sg-btn" id="ivPay" onclick="bpIvPay()"><span class="ms">lock</span>Pay ' + money(v.due) + '</button>'
          + '<div class="iv-fine"><span class="ms">lock</span>Pay by card, or straight from your bank (log in to any US bank). It goes directly to ' + esc((v.business || {}).name || 'your contractor') + '; your card and bank details never reach this site.</div>'
        : '<div class="iv-fine">To pay, contact ' + esc((v.business || {}).name || 'your contractor') + (contact() ? ': ' + contact() : '') + '.</div>';
    }
    h.innerHTML = '<div class="sg-wrap"><div class="sg-card ep-card iv-card">' + head() + top + meta
      + '<div class="ep-opt ep-solo">' + lines(v)
      + '<div class="ep-tot"><span>' + (paid ? 'Total paid' : v.paid > 0 ? 'Left to pay' : 'Amount due') + '</span><b>' + money(paid ? v.total : v.due) + '</b></div></div>'
      + (S.refs ? '<div class="ep-scope iv-refs"><b>Tracking number' + (S.refs.length > 1 ? 's' : '') + '</b>' + S.refs.map(function (x) { return '<p>' + esc(x.ref) + (S.refs.length > 1 ? ' · ' + money(x.amount) + ' · ' + esc(date(x.at)) : '') + '</p>'; }).join('') + '</div>' : '')
      + (v.note ? '<div class="ep-scope"><b>Note</b><p>' + esc(v.note) + '</p></div>' : '')
      + pay
      + '<div class="iv-acts"><button type="button" class="sg-decline" onclick="window.print()"><span class="ms">print</span>Print or save as PDF</button></div>'
      + '<div class="sg-foot">' + esc((v.business || {}).name || '') + ((v.business || {}).license ? ' · License ' + esc(v.business.license) : '') + ((v.business || {}).address ? '<br>' + esc(v.business.address) : '') + (contact() ? '<br>' + contact() : '') + '</div>'
      + '</div>' + pow() + '</div>';
  }
  window.bpIvPay = function () {
    if (S.busy) return;
    var b = document.getElementById('ivPay'), e = document.getElementById('ivMsg');
    S.busy = true; if (b) { b.disabled = true; b.innerHTML = '<span class="ms">lock</span>Opening secure checkout…'; }
    api({ op: 'pay', token: TOKEN }).then(function (d) {
      /* only ever to Stripe's own checkout; the flag lets this page say "nothing was charged" if they come straight back */
      if (d && d.ok && /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.stripe\.com\//i.test(d.url || '')) { try { sessionStorage.setItem('bpIvGo', TOKEN); } catch (x) {} location.href = d.url; return; }
      if (d && d.ok && d.url) d = { error: 'The payment page couldn\u2019t be opened safely. Try again, or contact your contractor.' };
      S.busy = false;
      if (d && d.paid) { S.v.status = 'paid'; S.v.due = 0; draw(); return; }
      if (b) { b.disabled = false; b.innerHTML = '<span class="ms">lock</span>Pay ' + money(S.v.due); }
      if (e) e.textContent = (d && d.error) || 'Payment couldn’t start. Try again in a minute.';
    }, function () {
      S.busy = false;
      if (b) { b.disabled = false; b.innerHTML = '<span class="ms">lock</span>Pay ' + money(S.v.due); }
      if (e) e.textContent = 'Couldn’t reach the payment page. Check your connection and try again.';
    });
  };
  /* the browser's Back from Stripe can bring this page back exactly as it was left (button greyed out): load it fresh */
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    S.busy = false; try { if (sessionStorage.getItem('bpIvGo') === TOKEN) LEFT = true; sessionStorage.removeItem('bpIvGo'); } catch (x) {}
    start();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
