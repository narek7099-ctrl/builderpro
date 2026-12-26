/* Invoices list, BuilderPro's own (2026-12-01; nothing outside BuilderPro).
   Every row opens an action sheet: copy the customer's link, open it the way the customer
   sees it, send a reminder, mark it paid (cash, check, bank transfer), or cancel it.
   Marking it paid also counts the money on the job, the way a card payment does.
   Also: bpLinkBox(), the "send them this link yourself" box shown whenever BuilderPro
   couldn't email (or can't text yet), and BP_SEND_WHY, the reasons in plain words. */
(function () {
  'use strict';
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var money = function (n) { return window.bpMoneyFmt2 ? bpMoneyFmt2(n) : '$' + (Math.round((+n || 0) * 100) / 100).toFixed(2); };
  var q = function (id) { return document.getElementById(id); };
  var api = function (b) { return window.bpAuthApi ? bpAuthApi(window.GHL_INV_URL, b) : Promise.reject(new Error('signin')); };

  window.BP_SEND_WHY = {
    no_texting: 'Texts from BuilderPro start once business texting is approved',
    no_email: 'There’s no email on file for this customer',
    no_mailer: 'Email sending isn’t switched on yet',
    send_failed: 'We couldn’t send it automatically'
  };
  var why = function (r) { r = String(r || ''); return BP_SEND_WHY[r] || (/^mail_failed/.test(r) ? 'The email didn’t go through' : BP_SEND_WHY.send_failed); };
  window.bpSendWhy = why;

  /* the link, to copy, open or text yourself */
  window.bpLinkBox = function (o) {
    o = o || {};
    var first = String(o.name || '').split(/\s+/)[0] || 'your customer', link = String(o.link || '');
    var sms = o.phone ? 'sms:' + String(o.phone).replace(/[^\d+]/g, '') + (/iPhone|iPad|Mac/.test(navigator.userAgent) ? '&' : '?') + 'body=' + encodeURIComponent((o.text || 'Here’s your link: ') + link) : '';
    bpModal('<h3>' + esc(o.title || 'Send them this link') + '</h3>'
      + '<p class="bpx-sub">' + (o.reason ? esc(why(o.reason)) + ', so send this link to ' + esc(first) + ' yourself.' : 'The link ' + esc(first) + ' got. Anyone with it can open it.') + (o.after ? ' ' + esc(o.after) : '') + '</p>'
      + '<div class="qg-link"><input readonly value="' + esc(link) + '" onclick="this.select()"><button class="bpx-btn" type="button" onclick="bpLinkCopy(this,\'' + esc(link) + '\')">Copy</button></div>'
      + '<div class="row">' + (sms ? '<a class="bpx-btn ghost" href="' + esc(sms) + '">Text it</a>' : '') + '<a class="bpx-btn ghost" href="' + esc(link) + '" target="_blank" rel="noopener">Open it</a><button class="bpx-btn" type="button" onclick="bpCloseModal()">Done</button></div>');
  };
  window.bpLinkCopy = function (b, link) {
    var ok = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1800); };
    try { navigator.clipboard.writeText(link).then(ok, function () { var i = b.previousElementSibling; if (i) { i.select(); document.execCommand('copy'); ok(); } }); }
    catch (e) { var i = b.previousElementSibling; if (i) { i.select(); try { document.execCommand('copy'); ok(); } catch (x) {} } }
  };

  var ST = { paid: ['Paid', 'ok'], partial: ['Part paid', 'part'], sent: ['Sent', 'sent'], viewed: ['Opened', 'sent'], overdue: ['Overdue', 'late'], void: ['Cancelled', 'off'], draft: ['Draft', 'off'] };
  var stOf = function (v) { return ST[String(v.status || 'sent').toLowerCase()] || [String(v.status || ''), 'sent']; };
  var byId = function (id) { return (window._bpInvItems || []).filter(function (v) { return v.id === id; })[0]; };
  var open = function (v) { return v && v.status !== 'paid' && v.status !== 'void'; };

  window.bpInvDraw = function () {
    var el = q('bpxInvList'); if (!el) return;
    var items = window._bpInvItems || [];
    var cnt = q('bpxInvCount'); if (cnt) cnt.textContent = items.length ? (items.length + ' sent') : '';
    if (!items.length) { el.innerHTML = '<span class="bpx-mut">No invoices yet. Send your first with + New invoice.</span>'; return; }
    var pg = bpPage('invoices', items, 8, 'bpInvDraw()');
    el.innerHTML = (window.bpInvCharts ? bpInvCharts() : '') + '<div class="ivl">' + pg.items.map(function (v) {
      var s = stOf(v), due = v.dueDate ? new Date(v.dueDate + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'On receipt';
      return '<button type="button" class="ivl-r" onclick="bpInvAct(\'' + esc(v.id) + '\')">'
        + '<span class="ivl-n">#' + esc(v.number || '') + '</span>'
        + '<span class="ivl-id"><b>' + esc(v.contact || 'Customer') + '</b><small>' + esc(v.name || 'Invoice') + '</small></span>'
        + '<span class="ivl-due"><small>' + (v.status === 'paid' ? 'Paid' : 'Due') + '</small>' + esc(v.status === 'paid' && v.paidAt ? new Date(v.paidAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : due) + '</span>'
        + '<span class="ivl-st ' + s[1] + '">' + esc(s[0]) + '</span>'
        + '<span class="ivl-amt"><b>' + money(v.total) + '</b>' + (v.status === 'partial' ? '<small>' + money(v.due) + ' left</small>' : '') + '</span>'
        + '<span class="ms ivl-go">chevron_right</span></button>';
    }).join('') + '</div>' + pg.nav;
  };

  window.bpInvAct = function (id) {
    var v = byId(id); if (!v) return;
    var s = stOf(v), o = open(v);
    var row = function (ic, t, sub, fn, cls) { return '<button type="button" class="xc-opt' + (cls ? ' ' + cls : '') + '" onclick="' + fn + '"><span class="xc-ic"><span class="ms">' + ic + '</span></span><span class="xc-t"><b>' + t + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span><span class="ms xc-go">chevron_right</span></button>'; };
    bpModal('<div class="xc"><h3>Invoice #' + esc(v.number) + '</h3>'
      + '<div class="bpx-sub">' + esc(v.contact || 'Customer') + ' · ' + esc(v.name || 'Invoice') + '</div>'
      + '<div class="ivl-sum"><div><small>Total</small><b>' + money(v.total) + '</b></div><div><small>Paid</small><b>' + money(v.paid) + '</b></div><div><small>Status</small><b class="ivl-st ' + s[1] + '">' + esc(s[0]) + '</b></div></div>'
      + (v.paid > 0 ? '<div class="ivl-refs" id="ivl-refs-' + esc(id) + '"></div>' : '')
      + (v.viewedAt && o ? '<div class="bpx-sub" style="margin:-4px 0 10px">Opened ' + esc(new Date(v.viewedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</div>' : '')
      + (o && window.bpTakePay ? row('qr_code_2', 'Take payment now', 'They scan a code on your screen', 'bpTakePay({inv:{id:\'' + esc(id) + '\'}})') : '')
      + row('ios_share', 'Share the invoice', 'Text, email, QR code or team chat', 'bpInvLink(\'' + esc(id) + '\')')
      + (o ? row('notifications', 'Send a reminder', v.email ? 'Emails ' + esc(v.email) + ' the link again' : 'Gives you the link to send', 'bpInvRemind(\'' + esc(id) + '\')') : '')
      + (o ? row('payments', 'Mark paid', 'Cash, check or bank transfer', 'bpInvPaid(\'' + esc(id) + '\')') : '')
      + (o && !(v.paid > 0) ? row('block', 'Cancel this invoice', 'The link stops taking payments', 'bpInvVoid(\'' + esc(id) + '\')', 'ivl-off') : '')
      + '<div class="row"><a class="bpx-btn ghost" href="' + esc(v.link) + '" target="_blank" rel="noopener">See what they see</a><button class="bpx-btn" type="button" onclick="bpCloseModal()">Close</button></div></div>');
    if (v.paid > 0) refs(id);
  };
  /* the payments on this invoice, each with its tracking number */
  function refs(id) {
    if (!window.bpTrackInv) return;
    bpTrackInv(id).then(function (r) { var h = q('ivl-refs-' + id); if (h && r.length) h.innerHTML = r.map(function (x) { return '<div><small>Tracking number' + (r.length > 1 ? ' · ' + money(x.amount) : '') + '</small><b>' + esc(x.ref) + '</b></div>'; }).join(''); });
  }
  window.bpInvLink = function (id) {
    var v = byId(id); if (!v) return;
    bpLinkBox({ title: 'Invoice #' + v.number, link: v.link, name: v.contact, phone: v.phone, email: v.email, text: 'Here’s your invoice: ' });
  };
  window.bpInvRemind = function (id) {
    var v = byId(id); if (!v) return;
    bpModal('<h3>Sending a reminder…</h3><div class="bpx-sub">One moment.</div>');
    api({ op: 'resend', id: id }).then(function (d) {
      if (d && d.ok && d.sent) { bpCloseModal(); if (window.bpToast) bpToast('Reminder emailed to ' + (v.contact || 'the customer') + '.', 'success'); setTimeout(bpInvReload, 800); return; }
      if (d && d.ok) { bpLinkBox({ title: 'Send the reminder yourself', link: d.link || v.link, reason: d.reason, name: v.contact, phone: v.phone, email: v.email, text: 'A reminder about your invoice: ' }); return; }
      bpCloseModal(); if (window.bpToast) bpToast((d && d.error) || 'The reminder didn’t go. Try again.', 'error');
    }, function () { bpCloseModal(); if (window.bpToast) bpToast('Couldn’t reach the server. Try again.', 'error'); });
  };
  window.bpInvPaid = function (id) {
    var v = byId(id); if (!v) return;
    bpModal('<div class="xc"><h3>Mark invoice #' + esc(v.number) + ' paid</h3><div class="bpx-sub">For money you got outside the Pay button. It counts on the job too.</div>'
      + '<label>Amount</label><input id="ivp-amt" inputmode="decimal" value="' + esc((Math.round((+v.due || 0) * 100) / 100).toFixed(2)) + '">'
      + '<label>How they paid</label><select id="ivp-how"><option value="cash">Cash</option><option value="check">Check</option><option value="bank">Bank transfer</option><option value="other">Other</option></select>'
      + '<div class="bpx-mmsg" id="ivp-msg"></div>'
      + '<div class="row"><button class="bpx-btn ghost" type="button" onclick="bpInvAct(\'' + esc(id) + '\')">Back</button><button class="bpx-btn" id="ivp-go" type="button" onclick="bpInvPaidGo(\'' + esc(id) + '\')">Mark paid</button></div></div>');
  };
  window.bpInvPaidGo = async function (id) {
    var v = byId(id); if (!v) return;
    var msg = q('ivp-msg'), btn = q('ivp-go'), how = (q('ivp-how') || {}).value || 'other';
    var amt = window.bpParseMoney ? bpParseMoney((q('ivp-amt') || {}).value) : parseFloat(String((q('ivp-amt') || {}).value).replace(/[^0-9.]/g, ''));
    var bad = function (t) { if (msg) { msg.style.color = '#b42318'; msg.textContent = t; } };
    if (!(amt > 0)) return bad('Enter the amount you got.');
    if (amt > (+v.due || 0) + 0.001) return bad('That’s more than the ' + money(v.due) + ' left on it.');
    if (window.bpMoneyOk && !(await bpMoneyOk({ kind: 'payment', title: 'Mark this paid?', amount: amt, who: 'Invoice #' + v.number + ' · ' + (v.contact || 'customer'), how: { cash: 'Paid in cash', check: 'Paid by check', bank: 'Paid by bank transfer', other: 'Paid another way' }[how], lines: [amt < v.due ? money(v.due - amt) + ' stays open' : 'Closes the invoice'], cta: 'Yes, mark paid' }))) return;
    if (btn) btn.disabled = true;
    api({ op: 'mark_paid', id: id, amount: amt, method: how }).then(function (d) {
      if (!(d && d.ok)) { if (btn) btn.disabled = false; return bad((d && d.error) || 'That didn’t save. Try again.'); }
      /* the job counts it, like a card payment (stripe-webhook creditJob) */
      if (d.jobId && window.bpJobsGet && window.bpJobsSet) {
        try { var all = bpJobsGet() || [], j = all.filter(function (x) { return x && x.id === d.jobId; })[0]; if (j) { j.collected = Math.round(((+j.collected || 0) + (+d.amount || amt)) * 100) / 100; bpJobsSet(all); } } catch (e) {}
      }
      bpCloseModal();
      var said = money(amt) + ' recorded on invoice #' + v.number + '.';
      (window.bpTrackInv ? bpTrackInv(id) : Promise.resolve([])).then(function (r) { if (window.bpToast) bpToast(said + (r[0] ? ' Tracking number ' + r[0].ref + '.' : ''), 'success'); });
      bpInvReload();
    }, function () { if (btn) btn.disabled = false; bad('Couldn’t reach the server. Try again.'); });
  };
  window.bpInvVoid = function (id) {
    var v = byId(id); if (!v) return;
    if (!confirm('Cancel invoice #' + v.number + ' for ' + money(v.total) + '? Its link stops taking payments. This can’t be undone.')) return;
    api({ op: 'void', id: id }).then(function (d) {
      bpCloseModal();
      if (d && d.ok) { if (window.bpToast) bpToast('Invoice #' + v.number + ' cancelled.', 'success'); bpInvReload(); }
      else if (window.bpToast) bpToast((d && d.error) || 'That didn’t go through.', 'error');
    }, function () { if (window.bpToast) bpToast('Couldn’t reach the server. Try again.', 'error'); });
  };
  window.bpInvReload = function () { if (window.bpInvLoad && q('bpxInvList')) bpInvLoad(); if (window.bpQbInvs) try { bpQbInvs(); } catch (e) {} if (window.bpMoneyDraw) bpMoneyDraw(); };
})();
