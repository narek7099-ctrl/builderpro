/* ==================================================================
   One way to share anything (owner, 2026-12-08: "go over the estimates,
   invoices, order lists, inspections, make sure everything is shareable
   through our software and outside of it as well").

   bpShare(o) opens the share sheet:
     outside BuilderPro: copy the link, text it, email it, the phone's own
       share sheet (AirDrop, WhatsApp, Messages...), a QR code to show or
       save, print / save as PDF
     inside BuilderPro: post it to a team chat, put it on the customer's
       homeowner page (when the caller can)
   o = { title, sub, link, text (message before the link), subject, name, phone, email,
         print: fn, printLabel, portal: { label, done, fn }, reason, after }
   With no link (a crew member sharing a list), the text itself is what's sent.

   bpDocLink(kind, ref, title, payload) keeps a private link for an order list or
   inspection report: a snapshot in shared_docs, opened at builderpro-os.com/doc.html#<token>
   (portal/docview.js + the doc-view function). Sharing again refreshes the same link.

   bpLinkBox (portal/invlist.js) now opens this sheet, so invoices and their
   reminders get every option too.
   ================================================================== */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (id) { return document.getElementById(id); };
  var SITE = 'https://builderpro-os.com/';
  var S = window.BP_SHARE = { o: null };
  function toast(m, k) { if (window.bpToast) bpToast(m, k); }
  function live() { return !!(window.BP_LIVE && window.BP_SB); }
  function apple() { return /iPhone|iPad|Macintosh|Mac OS/.test(navigator.userAgent); }
  function body(o) { return o.link ? (o.text || 'Here’s the link: ') + o.link : String(o.text || ''); }
  function smsHref(o) {
    var to = String(o.phone || '').replace(/[^\d+]/g, '');
    return 'sms:' + to + (apple() ? '&' : '?') + 'body=' + encodeURIComponent(body(o));
  }
  function mailHref(o) {
    return 'mailto:' + encodeURIComponent(String(o.email || '').trim()).replace(/%40/g, '@')
      + '?subject=' + encodeURIComponent(o.subject || o.title || 'From ' + biz())
      + '&body=' + encodeURIComponent((o.name ? 'Hi ' + String(o.name).split(/\s+/)[0] + ',\n\n' : '') + body(o) + '\n\n' + biz());
  }
  function biz() { var c = (window.bpSettingsGet && bpSettingsGet().company) || {}; return c.name || c.business || ''; }
  function hex(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function chatOk() { return live() && typeof window.bpTcThreads === 'function' && !(window.bpTeamIsSub && bpTeamIsSub()); }
  function tile(icon, label, attrs) { return '<' + (/^href=/.test(attrs) ? 'a ' : 'button type="button" ') + attrs + ' class="shs-t"><span class="ms" aria-hidden="true">' + icon + '</span><span>' + label + '</span></' + (/^href=/.test(attrs) ? 'a' : 'button') + '>'; }

  window.bpShare = function (o) {
    o = o || {}; S.o = o;
    var first = String(o.name || '').split(/\s+/)[0];
    var sub = o.sub != null ? o.sub
      : o.reason ? (window.bpSendWhy ? bpSendWhy(o.reason) : 'We couldn’t send it automatically') + ', so send it to ' + (first || 'them') + ' yourself.'
      : o.link ? 'Anyone with the link can open it. No password or app needed.' : '';
    var t = [];
    t.push(tile('sms', 'Text', 'href="' + esc(smsHref(o)) + '"'));
    t.push(tile('mail', 'Email', 'href="' + esc(mailHref(o)) + '"'));
    if (navigator.share) t.push(tile('ios_share', 'More…', 'onclick="bpShareNative()"'));
    if (o.link) t.push(tile('qr_code_2', 'QR code', 'onclick="bpShareQR()"'));
    if (o.print) t.push(tile('picture_as_pdf', o.printLabel || 'Print or PDF', 'onclick="bpSharePrint()"'));
    else if (o.link) t.push(tile('open_in_new', 'Open it', 'href="' + esc(o.link) + '" target="_blank" rel="noopener"'));
    var inside = [];
    if (chatOk()) inside.push('<button type="button" class="shs-row" onclick="bpShareChat()"><span class="ms" aria-hidden="true">forum</span><span><b>Send to team chat</b><small>Post it in a group or to one person</small></span><span class="ms shs-go" aria-hidden="true">chevron_right</span></button>');
    if (o.portal) inside.push('<button type="button" class="shs-row' + (o.portal.done ? ' on' : '') + '" id="shs-portal" onclick="bpSharePortal()"' + (o.portal.done ? ' disabled' : '') + '><span class="ms" aria-hidden="true">' + (o.portal.done ? 'check_circle' : 'home') + '</span><span><b>' + esc(o.portal.done ? 'On their homeowner page' : (o.portal.label || 'Add to their homeowner page')) + '</b><small>' + esc(o.portal.hint || 'Shows under Documents on their project page') + '</small></span></button>');
    bpModal('<div class="shs"><h3>' + esc(o.title || 'Share') + '</h3>'
      + (sub ? '<p class="bpx-sub">' + esc(sub) + (o.after ? ' ' + esc(o.after) : '') + '</p>' : '')
      + (o.link ? '<div class="qg-link shs-link"><input readonly value="' + esc(o.link) + '" onclick="this.select()" aria-label="Link"><button class="bpx-btn" type="button" onclick="bpShareCopy(this)">Copy</button></div>'
        : (o.text ? '<div class="qg-link shs-link"><textarea readonly rows="4" aria-label="Text to send">' + esc(o.text) + '</textarea><button class="bpx-btn" type="button" onclick="bpShareCopy(this)">Copy</button></div>' : ''))
      + '<div class="shs-h">Outside BuilderPro</div><div class="shs-grid">' + t.join('') + '</div>'
      + '<div class="shs-qr" id="shs-qr" hidden></div>'
      + (inside.length ? '<div class="shs-h">Inside BuilderPro</div><div class="shs-in" id="shs-in">' + inside.join('') + '</div>' : '')
      + '<div class="shs-pick" id="shs-pick" hidden></div>'
      + '<div class="row"><button class="bpx-btn" type="button" onclick="bpCloseModal()">Done</button></div></div>');
    /* above full-screen editors (the inspection report sits at 3200) */
    var m = $('bpx-modal'); if (m) m.style.setProperty('z-index', '3400', 'important');
  };

  window.bpShareCopy = function (b) {
    var o = S.o || {}, v = o.link || o.text || '';
    var ok = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1800); };
    var fall = function () { var i = b.previousElementSibling; if (i) { i.select(); try { document.execCommand('copy'); ok(); } catch (e) {} } };
    try { navigator.clipboard.writeText(v).then(ok, fall); } catch (e) { fall(); }
  };
  window.bpShareNative = function () {
    var o = S.o || {}, d = { title: o.title || 'Shared from ' + biz() };
    if (o.link) { d.url = o.link; d.text = (o.text || '').replace(/[:\s]+$/, ''); } else d.text = o.text || '';
    navigator.share(d).catch(function () {});
  };
  window.bpSharePrint = function () { var o = S.o || {}; if (o.print) o.print(); };
  window.bpShareQR = function () {
    var o = S.o || {}, box = $('shs-qr'); if (!box || !o.link) return;
    if (!box.hidden) { box.hidden = true; return; }
    if (!window.bpQRDraw) { toast('The QR code isn’t ready yet. Try again in a moment.'); return; }
    var px = 6, n = (window.bpQR(o.link).size + 8) * px, c = document.createElement('canvas');
    c.width = c.height = n; bpQRDraw(c.getContext('2d'), o.link, 0, 0, px, '#0E1B2E', '#FFFFFF');
    box.innerHTML = ''; box.appendChild(c);
    var p = document.createElement('p'); p.textContent = 'Point a phone camera at it to open the link.'; box.appendChild(p);
    var a = document.createElement('a'); a.className = 'bpx-btn ghost'; a.textContent = 'Save the QR code'; a.download = (String(o.title || 'link').replace(/[^\w\- ]+/g, '').trim() || 'link') + ' QR.png'; a.href = c.toDataURL('image/png');
    box.appendChild(a); box.hidden = false;
  };
  window.bpSharePortal = function () {
    var o = S.o || {}, b = $('shs-portal'); if (!o.portal || !o.portal.fn || !b || b.disabled) return;
    b.disabled = true;
    Promise.resolve().then(o.portal.fn).then(function (msg) {
      o.portal.done = true;
      b.classList.add('on'); b.querySelector('.ms').textContent = 'check_circle'; b.querySelector('b').textContent = 'On their homeowner page';
      if (msg) b.querySelector('small').textContent = msg;
    }, function (e) { b.disabled = false; toast((e && e.message) || 'Couldn’t add it. Try again.', 'error'); });
  };
  window.bpShareChat = function () {
    var box = $('shs-pick'); if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false; box.innerHTML = '<div class="bpx-mut">Loading your chats…</div>';
    bpTcThreads().then(function (ts) {
      if (!ts.length) { box.innerHTML = '<div class="bpx-mut">No team chats yet. Start one under Conversations, Team chat.</div>'; return; }
      box.innerHTML = '<div class="shs-h">Send it to</div>' + ts.map(function (t) {
        return '<button type="button" class="shs-row" data-tid="' + esc(t.id) + '" onclick="bpShareChatTo(this)"><span class="ms" aria-hidden="true">' + (t.group ? 'group' : 'person') + '</span><span><b>' + esc(t.name) + '</b><small>' + esc(t.sub || '') + '</small></span><span class="ms shs-go" aria-hidden="true">send</span></button>';
      }).join('');
    }, function () { box.innerHTML = '<div class="bpx-mut">Couldn’t load your chats. Try again.</div>'; });
  };
  window.bpShareChatTo = function (b) {
    var o = S.o || {}, tid = b.getAttribute('data-tid'); if (b.disabled) return;
    b.disabled = true;
    var msg = (o.title || 'Shared') + (o.link ? '\n' + o.link : (o.text ? '\n' + o.text : ''));
    bpTcPost(tid, msg).then(function () {
      b.classList.add('on'); b.querySelector('.shs-go').textContent = 'check'; b.querySelector('small').textContent = 'Sent';
    }, function (e) { b.disabled = false; toast('Message not sent' + (e && e.message ? ': ' + e.message : ''), 'error'); });
  };

  /* the private link for an order list or inspection report */
  var memo = {};
  window.bpDocLink = function (kind, ref, title, payload) {
    if (!live()) return Promise.reject(new Error('Sign in to make a link.'));
    if (window.bpTeamIsCrew && bpTeamIsCrew()) return Promise.reject(new Error('Ask the owner or office to share this.'));
    var key = kind + '|' + ref, row = { kind: kind, ref: String(ref).slice(0, 200), title: String(title || '').slice(0, 200), payload: payload || {}, enabled: true, updated_at: new Date().toISOString() };
    var known = memo[key] ? Promise.resolve(memo[key])
      : Promise.resolve(BP_SB.from('shared_docs').select('token').eq('kind', kind).eq('ref', row.ref).maybeSingle()).then(function (r) { return r && r.data ? r.data.token : ''; });
    return known.then(function (tok) {
      var q = tok ? BP_SB.from('shared_docs').update(row).eq('token', tok).select('token').single()
        : BP_SB.from('shared_docs').insert(Object.assign({ token: hex(16) }, row)).select('token').single();
      return Promise.resolve(q);
    }).then(function (r) {
      if (r && r.error) throw r.error;
      var tok = r && r.data && r.data.token; if (!tok) throw new Error('No link came back. Try again.');
      memo[key] = tok;
      return SITE + 'doc.html#' + tok;
    });
  };
  window.bpDocCompany = function () {
    var c = (window.bpSettingsGet && bpSettingsGet().company) || {};
    return { name: c.name || c.business || '', phone: c.phone || '', lic: c.license || c.lic || '', logo: /^(sb:|https:)/.test(String(c.logo || '')) ? c.logo : '' };
  };

  /* invoices and their reminders (portal/invlist.js, portal/quote.js) */
  window.bpLinkBox = function (o) {
    o = o || {};
    bpShare({ title: o.title, link: o.link, name: o.name, phone: o.phone, email: o.email, text: o.text, reason: o.reason, after: o.after,
      subject: o.subject || (o.title ? o.title + (biz() ? ' from ' + biz() : '') : ''),
      print: o.link ? function () { window.open(o.link, '_blank', 'noopener'); } : null, printLabel: 'Open to print' });
  };
})();
