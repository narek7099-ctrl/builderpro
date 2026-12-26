/* Payments & payouts (owner, 2026-12-24: "we need our payout system to be better, add ability to connect bank
   accounts, stripe etc."). One page: connect a bank, then see what is ready, what is on the way and which bank it
   goes to. The money side is the contractor's OWN Stripe account (functions/stripe-connect): bank details are typed
   on Stripe's page and never touch BuilderPro. Balance and payouts are read live and not stored.
   app.html keeps the plumbing (bpPayLoad, bpPayConnect, bpPayDisconnect); this file draws the page. */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var BANK = 'https://dashboard.stripe.com/settings/payouts', HOME = 'https://dashboard.stripe.com/';
  var P = function () { return window._bpPay || {}; };
  var usd = function (n) { return '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var day = function (v) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(v || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; };
  var ic = function (n) { return '<span class="ms po-ic" aria-hidden="true">' + n + '</span>'; };
  var link = function (u, t) { return '<a class="bpx-rowbtn po-b" href="' + u + '" target="_blank" rel="noopener">' + t + '</a>'; };

  window.bpPayOverview = function () {
    var p = P(); if (!p.acct || p.ovBusy) return; p.ovBusy = true; p.ovErr = '';
    Promise.resolve(bpAuthApi(STRIPE_CONNECT_URL, { op: 'overview' })).then(function (r) { if (r && r.ok && r.connected) p.ov = r; else p.ovErr = (r && (r.error || r.detail)) || 'Your balance couldn’t be loaded.'; },
      function () { p.ovErr = 'Your balance couldn’t be loaded.'; }).then(function () { p.ovBusy = false; window.bpPayRender(); });
  };
  function schedule(o) {
    var s = o && o.schedule; if (!s || !s.every) return 'Stripe sends your money on its own schedule.';
    if (s.every === 'manual') return 'You choose when money is sent, in Stripe.';
    var d = String(s.day || ''); d = d.charAt(0).toUpperCase() + d.slice(1);
    return (s.every === 'daily' ? 'Sent every business day' : s.every === 'weekly' ? 'Sent every week' + (d ? ', on ' + d : '') : 'Sent every month' + (d ? ', on day ' + d : '')) + (s.wait ? '. Each payment takes ' + s.wait + ' days to clear first.' : '.');
  }
  var ST = { paid: ['ok', 'In your bank'], in_transit: ['', 'On the way'], pending: ['', 'Scheduled'], failed: ['bad', 'Didn’t go through'], canceled: ['', 'Canceled'] };

  function connect(a) {
    var due = a ? (a.requirements_due || []).length : 0;
    var opt = function (icon, t, d, b, main) { return '<div class="po-opt">' + ic(icon) + '<b>' + t + '</b><p>' + d + '</p><button type="button" class="bpx-btn' + (main ? '' : ' ghost') + '" onclick="bpPayConnect(this)"><span>' + b + '</span></button></div>'; };
    if (a) return '<div class="bpx-panel po-c">' + ic('pending_actions') + '<div class="po-g"><b>Almost there</b><p>Your account is linked. Stripe needs ' + (due ? due + ' more ' + (due === 1 ? 'detail' : 'details') : 'a few more details') + ' before you can take a payment. It takes a minute.</p></div><button type="button" class="bpx-btn" onclick="bpPayConnect(this)"><span>Finish setup</span></button></div>';
    return '<div class="po-opts">'
      + opt('account_balance', 'Connect your bank', 'New to this? Add your business details and the bank account you want paid into. No Stripe account? We’ll set one up with you.', 'Connect bank', 1)
      + opt('link', 'Use your Stripe account', 'Already take cards with Stripe? Sign in and keep the bank and payouts you have there.', 'Connect Stripe') + '</div>'
      + '<h3 class="po-how">How you get paid</h3>' + bpSteps('payouts', [
        { s: 'They pay', t: 'Your customer pays the invoice', b: 'By card or straight from their bank, from the link you send.' },
        { s: 'You have it', t: 'It lands in your account', b: 'Under your business name. The invoice marks itself paid.' },
        { s: 'In your bank', t: 'It’s sent to your bank', b: 'Cards usually arrive in about 2 business days. Bank payments take about 4 to clear.' }], { name: 'How you get paid' });
  }
  function live(a) {
    var p = P(), o = p.ov, w = !o && !p.ovErr, sk = '<i class="bpx-skel po-sk"></i>';
    var move = o ? (o.payouts || []).filter(function (x) { return x.status === 'in_transit' || x.status === 'pending'; }) : [];
    var tile = function (t, v, s) { return '<div class="bpx-panel po-t"><span>' + t + '</span><b>' + (w ? sk : v) + '</b><small>' + s + '</small></div>'; };
    var h = '';
    if (!a.payouts_enabled) h += '<div class="bpx-panel po-c warn">' + ic('error') + '<div class="po-g"><b>Payouts are on hold</b><p>You can take payments, but Stripe needs your bank details confirmed before it sends the money.</p></div><button type="button" class="bpx-btn" onclick="bpPayConnect(this)"><span>Finish setup</span></button></div>';
    if (p.ovErr) h += '<div class="bpx-pay-band warn">' + esc(p.ovErr) + ' <button class="bpx-linkbtn" onclick="bpPayOverview()">Try again</button></div>';
    else h += '<div class="po-ts">' + tile('Ready to send', o && usd(o.available), 'Cleared and yours') + tile('Clearing', o && usd(o.pending), 'Paid, not cleared yet')
      + tile('On the way', o && usd(move.reduce(function (n, x) { return n + x.amount; }, 0)), move[0] && move[0].arrives ? 'Arrives ' + day(move[0].arrives) : 'Nothing moving right now') + '</div>';
    h += '<div class="bpx-panel po-c">' + ic('account_balance') + '<div class="po-g"><b>' + (o && o.bank && o.bank.last4 ? esc(o.bank.name || 'Bank account') + ' ending in ' + esc(o.bank.last4) : 'Your bank account') + '</b><p>' + (w ? 'Checking…' : esc(schedule(o))) + '</p></div>' + link(BANK, 'Change bank') + '</div>';
    if (o) h += '<div class="bpx-panel"><div class="bpx-ptitle">Sent to your bank</div>' + ((o.payouts || []).length ? '<ul class="po-l">' + o.payouts.map(function (x) { var s = ST[x.status] || ['', x.status]; return '<li><div><b>' + usd(x.amount) + '</b><small>' + esc([x.status === 'paid' ? 'Arrived ' + day(x.arrives) : x.arrives ? 'Due ' + day(x.arrives) : '', x.last4 ? (x.bank || 'Bank') + ' ••' + x.last4 : ''].filter(Boolean).join(' · ')) + (x.why ? '<br>' + esc(x.why) : '') + '</small></div><em class="' + s[0] + '">' + esc(s[1]) + '</em></li>'; }).join('') + '</ul>' : '<p class="po-e">Nothing sent yet. Your first payout shows here after a customer pays.</p>') + '</div>';
    h += '<div class="po-a"><button type="button" class="bpx-btn" onclick="bpTakePay()">Take payment</button><button type="button" class="bpx-rowbtn" onclick="bpNav(\'invoices\')">Send an invoice</button>' + link(HOME, 'Open Stripe') + '<button type="button" class="bpx-rowbtn po-b" onclick="bpPayDisconnect()">Disconnect</button></div>';
    return h;
  }
  function faq() {
    var q = function (t, d) { return '<details class="po-q"><summary>' + t + '<span class="ms">expand_more</span></summary><p>' + d + '</p></details>'; };
    return '<div class="bpx-panel po-f"><div class="bpx-ptitle">Common questions</div>'
      + q('What does it cost?', 'Stripe charges 2.9% + 30¢ for a card, or 0.8% (never more than $5) when your customer pays from their bank. BuilderPro adds nothing.')
      + q('Does BuilderPro hold my money?', 'No. It goes from your customer to your own account, then to your bank. We only mark the invoice paid.')
      + q('Who sees my bank details?', 'Only you and Stripe. You type them on Stripe’s page, so they never pass through BuilderPro.')
      + q('Can I still take cash or a check?', 'Yes. Mark the invoice paid yourself and it counts in Finances the same way.')
      + q('What if a customer finances the job?', 'Their lender pays you, straight to the bank account you gave the lender, less the lender’s fee. That money doesn’t show here, because it doesn’t go through Stripe. Set it up on the project: Money, then Payment plan, then Financing.')
      + q('How do I look up one payment?', 'Every payment has a tracking number, like BP-7K4M-92QX. Find it in Finances, under Invoices.')
      + q('What if a customer disputes a payment?', 'You handle it with Stripe, the same as any card payment.') + '</div>';
  }
  window.bpPayRender = function () {
    var el = document.getElementById('bpx-pay'); if (!el) return; var p = P();
    if (!p.loaded) { el.innerHTML = '<div class="bpx-panel"><div class="bpx-skel" style="width:40%"></div><div class="bpx-skel"></div></div>'; return; }
    var a = p.acct, ok = !!(a && a.charges_enabled);
    el.className = 'po';
    el.innerHTML = '<div class="po-h"><div class="po-g"><h2>' + (ok ? 'You’re set up to get paid' : a ? 'Finish setting up' : 'Get paid straight to your bank') + '</h2><p>' + (ok ? esc(a.business_name || 'Your account') + (a.livemode === false ? ' · test mode' : '') : 'Customers pay your invoices by card or bank. Payments are handled by Stripe.') + '</p></div><span class="po-st' + (ok ? ' ok' : '') + '">' + (ok ? 'Connected' : a ? 'Needs a few details' : 'Not connected') + '</span></div>'
      + (p.note ? '<div class="bpx-pay-band warn">' + esc(p.note) + ' <button class="bpx-linkbtn" onclick="bpPayRetry()">Try again</button></div>' : '')
      + (p.flash ? '<div class="bpx-pay-band ' + (p.flashOk ? 'ok' : 'warn') + '">' + esc(p.flash) + '</div>' : '')
      + (ok ? live(a) : connect(a)) + faq();
  };
})();
