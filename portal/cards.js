/* Cards on file (2027-01-02; owner: "the ability to add cards securely and secure checkouts").
   Settings > Plan & billing. A card is typed on Stripe's own page and kept by Stripe: BuilderPro only ever reads
   the brand, the last four digits and the expiry (functions/account-signup, ops cards / card_add / card_done /
   card_default / card_remove / pay_due). One card is the default and pays for the plan; others are spares.
   Paying an overdue bill asks twice (bpMoneyOk), like everything else that moves money.
     bpCardsHtml()  the block inside Plan & billing (app.html draws it, this file fills it)
     back from Stripe: app.html?portal=1&card=<session> | cancel | open */
(function () {
  'use strict';
  var esc = function (s) { return window.bpEsc ? bpEsc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var usd = function (n) { return '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var URL_ = function () { return window.BP_URL + '/functions/v1/account-signup'; };
  var S = { at: 0, busy: '', cards: null, next: null, due: null, err: '', note: '', load: null };
  var BRAND = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover', diners: 'Diners Club', jcb: 'JCB', unionpay: 'UnionPay' };
  var WALLET = { apple_pay: 'Apple Pay', google_pay: 'Google Pay' };
  var native = function () { var C = window.Capacitor; return !!(C && C.isNativePlatform && C.isNativePlatform()); };
  var acct = function () { return window._bpAcct || {}; };
  var day = function (iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };

  function css() {
    if (document.getElementById('cd-css')) return;
    var c = document.createElement('style'); c.id = 'cd-css';
    c.textContent = '#bpx .cd{display:block;margin-top:14px;padding:18px 20px;border:1px solid var(--line,#E3E7EC);border-radius:16px;background:var(--card,#fff);box-shadow:inset 0 1px 0 var(--edge,transparent),0 1px 2px rgba(31,33,37,.05)}#bpx.bp-m .cd{padding:14px 0;border:0;border-radius:0;background:none;box-shadow:none}#bpx .cd-h{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}#bpx .cd-h b{font-size:15px;margin:0}'
      + '#bpx .cd-l{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:8px}'
      + '#bpx .cd-r{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--line,#E3E7EC);border-radius:14px;background:var(--card,#fff)}'
      + '#bpx .cd-b{flex:none;display:grid;place-items:center;width:46px;height:30px;border-radius:7px;background:#F1F3F6;color:#1F2125;font:700 10px/1 var(--sans,inherit);letter-spacing:.04em;text-transform:uppercase}'
      + '#bpx .cd-t{flex:1;min-width:0}#bpx .cd-t b{display:block;font-size:14px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#bpx .cd-t span{display:block;margin-top:2px;font-size:12.5px;color:var(--grey,#5B6472)}'
      + '#bpx .cd-def{flex:none;padding:4px 9px;border-radius:999px;background:#F1F3F6;color:#1F2125;font-size:11.5px;font-weight:650}'
      + '#bpx .cd-a{flex:none;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}#bpx .cd-a .bpx-rowbtn{margin:0}'
      + '#bpx .cd p.cd-fine{display:flex;gap:8px;align-items:flex-start;margin:14px 0 0;font-size:12.5px;line-height:1.45;color:var(--grey,#5B6472)}#bpx .cd-fine .ms{flex:none;font-size:16px;margin-top:1px}'
      + '#bpx .cd p.cd-next{margin:14px 0 0;font-size:13px;color:var(--ink,#1F2125)}'
      + '#bpx .cd-due{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:14px;padding:12px 14px;border-radius:14px;background:#F1F3F6;font-size:13.5px;color:var(--ink,#1F2125)}'
      + '#bpx .cd p.cd-msg{margin:10px 0 0;font-size:13px;color:var(--ink,#1F2125)}#bpx .cd p.cd-empty{margin:14px 0 0;padding:14px;border:1px dashed var(--line,#DDE2E8);border-radius:14px;font-size:13.5px;color:var(--grey,#5B6472)}'
      + '#bpx .cd-sk{height:56px;margin-top:14px;border-radius:14px;background:linear-gradient(90deg,#F1F3F6,#F7F8FA,#F1F3F6);background-size:200% 100%;animation:cdSk 1.2s linear infinite}@keyframes cdSk{to{background-position:-200% 0}}'
      + '#bpx .cd button[disabled]{opacity:.55;cursor:default}'
      + '@media (max-width:560px){#bpx .cd-r{flex-wrap:wrap}#bpx .cd-a{width:100%;justify-content:flex-start;padding-left:58px}}'
      + '@media (prefers-reduced-motion:reduce){#bpx .cd-sk{animation:none}}';
    document.head.appendChild(c);
  }

  function row(c, n) {
    var now = new Date(), gone = c.exp_year < now.getFullYear() || (c.exp_year === now.getFullYear() && c.exp_month < now.getMonth() + 1);
    var soon = !gone && (c.exp_year * 12 + c.exp_month) - (now.getFullYear() * 12 + now.getMonth() + 1) <= 1;
    var name = (BRAND[c.brand] || 'Card') + ' ending ' + esc(c.last4);
    var exp = 'Expires ' + ('0' + c.exp_month).slice(-2) + '/' + String(c.exp_year).slice(-2);
    var b = S.busy;
    return '<li class="cd-r"><span class="cd-b" aria-hidden="true">' + esc((BRAND[c.brand] || 'Card').split(' ')[0].slice(0, 6)) + '</span>'
      + '<span class="cd-t"><b>' + name + '</b><span>' + (gone ? 'Expired ' + exp.slice(8) + '. Add a new card.' : exp + (soon ? ' · expires soon' : '')) + (WALLET[c.wallet] ? ' · ' + WALLET[c.wallet] : '') + '</span></span>'
      + (c.default ? '<span class="cd-def">Pays for your plan</span>' : '')
      + '<span class="cd-a">' + (c.default ? '' : '<button type="button" class="bpx-rowbtn" ' + (b ? 'disabled ' : '') + 'onclick="bpCardDefault(\'' + esc(c.id) + '\')">Use for my plan</button>')
      + (n > 1 || !c.default ? '<button type="button" class="bpx-rowbtn" ' + (b ? 'disabled ' : '') + 'onclick="bpCardRemove(\'' + esc(c.id) + '\')">Remove</button>' : '') + '</span></li>';
  }
  function inner() {
    var head = function (btn) { return '<div class="cd-h"><b>Cards on file</b>' + (btn || '') + '</div>'; };
    var fine = '<p class="cd-fine"><span class="ms">lock</span><span>Cards are typed on Stripe\'s secure page and kept by Stripe. BuilderPro never sees or stores the full number, only the last four digits.</span></p>';
    var help = '<p class="cd-msg">Question about a bill? <a href="mailto:support@builderpro-os.com?subject=' + encodeURIComponent('Question about my BuilderPro plan') + '">Contact us about billing</a></p>';
    if (native()) return head() + '<p class="cd-empty">Cards are managed on the website. Sign in at builderpro-os.com in your phone\'s browser or on a computer.</p>';
    if (S.cards === null && !S.err) return head() + '<div class="cd-sk" aria-label="Loading cards"></div>';
    if (S.cards === null) return head() + '<p class="cd-empty">' + esc(S.err) + '</p>' + help;
    var add = '<button type="button" class="bpx-btn" style="margin:0" ' + (S.busy ? 'disabled ' : '') + 'onclick="bpCardAdd()"><span class="ms" style="font-size:17px;vertical-align:-3px;margin-right:4px">lock</span>' + (S.busy === 'add' ? 'Opening Stripe…' : 'Add a card') + '</button>';
    var h = head(add);
    if (S.due) h += '<div class="cd-due"><span><b>' + usd(S.due.amount) + ' is overdue.</b> Your last payment did not go through.</span><button type="button" class="bpx-btn" style="margin:0" ' + (S.busy || !S.cards.length ? 'disabled ' : '') + 'onclick="bpCardPayDue()">' + (S.busy === 'pay' ? 'Paying…' : 'Pay ' + usd(S.due.amount) + ' now') + '</button></div>';
    h += S.cards.length ? '<ul class="cd-l">' + S.cards.map(function (c) { return row(c, S.cards.length); }).join('') + '</ul>'
      : '<p class="cd-empty">No card on file yet.' + (acct().plan === 'free' ? ' You don\'t need one on Free. Add one now and starting a paid plan later takes one step less.' : ' Add one to keep your plan running.') + '</p>';
    var def = S.cards.filter(function (c) { return c.default; })[0];
    if (S.next && S.next.amount > 0 && !S.due) h += '<p class="cd-next">Next bill: <b>' + usd(S.next.amount) + '</b> on ' + esc(day(S.next.at)) + (def ? ', to the ' + esc(BRAND[def.brand] || 'card') + ' ending ' + esc(def.last4) : '') + '.</p>';
    if (S.note) h += '<p class="cd-msg" role="status">' + esc(S.note) + '</p>';
    return h + fine + help;
  }
  function paint() { var el = document.getElementById('bpCards'); if (el) el.innerHTML = inner(); }
  function take(d) { S.cards = d.cards || []; S.next = d.next || null; S.due = d.due || null; S.err = ''; S.at = Date.now(); }
  function api(body) { return Promise.resolve(window.bpAuthApi(URL_(), body)); }
  function load(force) {
    if (native()) return Promise.resolve();
    if (S.load) return S.load;
    if (!force && S.cards && Date.now() - S.at < 60000) return Promise.resolve();
    S.load = api({ op: 'cards' }).then(function (d) {
      if (d && d.ok && Array.isArray(d.cards)) take(d);
      else if (S.cards === null) S.err = 'Your cards can\'t be shown right now. Try again in a minute.';
    }, function () { if (S.cards === null) S.err = 'Your cards can\'t be shown right now. Check your connection and try again.'; })
      .then(function () { S.load = null; paint(); });
    return S.load;
  }
  function act(busy, body, okNote) {
    if (S.busy) return Promise.resolve(false);
    S.busy = busy; S.note = ''; paint();
    return api(body).then(function (d) {
      S.busy = '';
      if (d && d.ok && Array.isArray(d.cards)) { take(d); S.note = typeof okNote === 'function' ? okNote(d) : okNote; paint(); if (window.bpAcctLoad) Promise.resolve(bpAcctLoad()).then(function () { if (window.bpBillBanner) bpBillBanner(); }, function () {}); return d; }
      S.note = (d && d.error) || 'That didn\'t go through. Try again.'; paint(); return false;
    }, function () { S.busy = ''; S.note = 'That didn\'t go through. Check your connection and try again.'; paint(); return false; });
  }

  /* from the "payment did not go through" bar: the cards, in view, with the bar out of the way */
  window.bpCardsOpen = function () {
    var bar = document.getElementById('bpBill'); if (bar) bar.style.display = 'none';
    if (window.bpSetOpen) bpSetOpen('plan');
    setTimeout(function () { var el = document.getElementById('bpCards'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }, 350);
  };
  window.bpCardsHtml = function () { css(); setTimeout(function () { load(false); }, 0); return '<div class="cd" id="bpCards">' + inner() + '</div>'; };
  window.bpCardAdd = function () {
    if (S.busy) return;
    S.busy = 'add'; S.note = ''; paint();
    api({ op: 'card_add' }).then(function (d) {
      if (d && d.ok && /^https:\/\/[a-z0-9.-]*stripe\.com\//i.test(d.url || '')) { location.href = d.url; return; }
      S.busy = ''; S.note = (d && d.error) || 'Stripe could not be opened. Try again in a minute.'; paint();
    }, function () { S.busy = ''; S.note = 'Stripe could not be opened. Check your connection and try again.'; paint(); });
  };
  window.bpCardDefault = function (id) {
    var c = (S.cards || []).filter(function (x) { return x.id === id; })[0]; if (!c) return;
    act('def', { op: 'card_default', id: id }, 'Your plan is now billed to the ' + (BRAND[c.brand] || 'card') + ' ending ' + c.last4 + '.');
  };
  window.bpCardRemove = function (id) {
    var c = (S.cards || []).filter(function (x) { return x.id === id; })[0]; if (!c) return;
    if (!confirm('Remove the ' + (BRAND[c.brand] || 'card') + ' ending ' + c.last4 + '?' + (c.default ? ' Your plan moves to your other card.' : ''))) return;
    act('rm', { op: 'card_remove', id: id }, 'Card removed.');
  };
  window.bpCardPayDue = function () {
    if (!S.due || S.busy) return;
    var def = (S.cards || []).filter(function (c) { return c.default; })[0]; if (!def) return;
    var amt = S.due.amount, who = (BRAND[def.brand] || 'Card') + ' ending ' + def.last4;
    var ask = window.bpMoneyOk ? bpMoneyOk({ title: 'Pay your overdue bill?', amount: amt, who: who, how: 'BuilderPro plan', lines: ['Your card is charged ' + usd(amt) + ' now.', 'Your account goes back to normal as soon as it clears.'], cta: 'Yes, pay ' + usd(amt), kind: 'pay' })
      : Promise.resolve(confirm('Charge ' + usd(amt) + ' to the ' + who + ' now?'));
    Promise.resolve(ask).then(function (yes) { if (yes) act('pay', { op: 'pay_due' }, function (d) { return d.paid ? 'Paid. Thank you, your account is back to normal.' : (d.note || 'Nothing is overdue.'); }); });
  };

  /* back from Stripe (or sent here by the past-due banner) */
  (function () {
    var m = /[?&]card=([A-Za-z0-9_]+)/.exec(location.search || ''); if (!m) return;
    var v = m[1];
    try { var q = location.search.replace(/([?&])card=[A-Za-z0-9_]+&?/, '$1').replace(/[?&]$/, ''); history.replaceState(null, '', location.pathname + q + location.hash); } catch (e) {}
    var n = 0, t = setInterval(function () {
      if (++n > 120) { clearInterval(t); return; }
      if (!window.bpNav || !window._bpCurView || !window.bpSetOpen || !window.bpAuthApi || !acct().user_id) return;
      clearInterval(t);
      var open = function () { bpSetOpen('plan'); };
      var show = function () { setTimeout(function () { var el = document.getElementById('bpCards'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }, 350); };
      if (v === 'cancel') { open(); if (window.bpToast) bpToast('No card was added.', 'info'); return; }
      if (v === 'open') { open(); show(); return; }
      S.busy = 'done'; open();
      api({ op: 'card_done', session: v }).then(function (d) {
        S.busy = '';
        if (d && d.ok && Array.isArray(d.cards)) { take(d); S.note = d.due ? 'Card saved. Your overdue bill can be paid with it now.' : 'Card saved. It now pays for your plan.'; if (window.bpToast) bpToast('Card saved.', 'success'); }
        else S.note = (d && d.error) || 'That card wasn\'t saved. Try adding it again.';
        paint(); if (!document.getElementById('bpCards')) open();
        show();
      }, function () { S.busy = ''; S.note = 'We couldn\'t confirm the card. Check the list below, and add it again if it isn\'t there.'; paint(); load(true); });
    }, 250);
  })();
  window._bpCardsState = S;
})();
