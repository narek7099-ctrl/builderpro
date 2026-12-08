/* ==================================================================
   doc.html: a shared order list or inspection report (2026-12-08).
   builderpro-os.com/doc.html#<token>. No sign-in; the token is the key.
   Data: the doc-view function (supabase/functions/doc-view). The report
   text is written by the contractor, so only plain formatting tags are
   kept (the same list the inspection editor allows); the page's CSP
   blocks inline script as well.
   ================================================================== */
(function () {
  'use strict';
  var FN = 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/doc-view';
  var ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR0end6b3VoaXdkd2FtdWltaHBvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMxMTc2NjgsImV4cCI6MjA5ODY5MzY2OH0.oVqdHZlZLWJd_8nkgPRA9VgAqY4ytg51N1mT3Hqekso';
  var main = document.getElementById('dv');
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var KEEP = { P: 1, H2: 1, H3: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, UL: 1, OL: 1, LI: 1, BR: 1, HR: 1, BLOCKQUOTE: 1, DIV: 1, SPAN: 1 };
  function clean(html) {
    var doc = new DOMParser().parseFromString('<div>' + (html || '') + '</div>', 'text/html'), root = doc.body.firstChild;
    if (!root) return '';
    (function walk(n) {
      Array.prototype.slice.call(n.childNodes).forEach(function (c) {
        if (c.nodeType === 3) return;
        if (c.nodeType !== 1) { c.remove(); return; }
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|SVG|MATH|NOSCRIPT)$/.test(c.tagName)) { c.remove(); return; }
        walk(c);
        if (!KEEP[c.tagName]) { while (c.firstChild) c.parentNode.insertBefore(c.firstChild, c); c.remove(); return; }
        var chk = c.tagName === 'UL' && c.getAttribute('data-check') != null, done = c.tagName === 'LI' && c.getAttribute('data-done') != null;
        Array.prototype.slice.call(c.attributes).forEach(function (a) { c.removeAttribute(a.name); });
        if (chk) c.setAttribute('data-check', ''); if (done) c.setAttribute('data-done', '');
      });
    })(root);
    return root.innerHTML;
  }
  function day(d) { var x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }); }
  function gone(msg) {
    document.title = 'Link not available';
    main.innerHTML = '<section class="dv-card dv-gone"><b>This link isn’t available</b><p>' + esc(msg || 'It may have been turned off or replaced with a new one. Ask whoever sent it for a fresh link.') + '</p></section>';
  }

  var token = (location.hash || '').replace(/^#/, '').replace(/^t=/, '').split('&')[0].toLowerCase();
  if (!/^[a-f0-9]{24,64}$/.test(token)) { gone(); return; }

  fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + ANON }, body: JSON.stringify({ token: token }) })
    .then(function (r) { if (r.status === 404) return null; if (!r.ok) throw new Error('load'); return r.json(); })
    .then(function (d) { if (!d) return gone(); draw(d); })
    .catch(function () { gone('We couldn’t open it just now. Check your connection and try again.'); });

  function draw(d) {
    var co = d.company || {}, kindName = d.kind === 'inspection' ? 'Inspection report' : 'Order list';
    document.title = (d.title || kindName) + (co.name ? ' · ' + co.name : '');
    var t = d.table, tbl = '';
    if (t && t.cols && t.cols.length) {
      var n = function (i) { return t.num && t.num[i] ? ' class="n"' : ''; };
      tbl = '<div class="dv-tw"><table><thead><tr>' + t.cols.map(function (c, i) { return '<th' + n(i) + '>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>'
        + (t.rows || []).map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td' + n(i) + ' data-l="' + esc(t.cols[i] || '') + '">' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('')
        + '</tbody>' + (t.foot && t.foot.length ? '<tfoot><tr><td colspan="' + Math.max(1, t.cols.length - 1) + '" class="n">' + esc(t.foot[0] || '') + '</td><td class="n">' + esc(t.foot[1] || '') + '</td></tr></tfoot>' : '') + '</table></div>';
    }
    var photos = (d.photos || []).length ? '<h2 class="dv-h">Photos</h2><div class="dv-ph">' + d.photos.map(function (p, i) {
      return '<figure><a href="' + esc(p.url) + '" target="_blank" rel="noopener"><img src="' + esc(p.url) + '" alt="Photo ' + (i + 1) + '" loading="lazy"></a><figcaption><b>Photo ' + (i + 1) + '</b>' + (p.cap ? ' · ' + esc(p.cap) : '') + '</figcaption></figure>';
    }).join('') + '</div>' : '';
    var canShare = !!navigator.share;
    main.innerHTML = '<header class="dv-top"><div class="dv-biz">' + (co.logo ? '<img src="' + esc(co.logo) + '" alt="">' : '')
        + '<div><b>' + esc(co.name || 'Your contractor') + '</b><span>' + esc([co.phone, co.lic ? 'Lic. ' + co.lic : ''].filter(Boolean).join(' · ')) + '</span></div></div>'
        + (co.phone ? '<a class="dv-call" href="tel:' + esc(String(co.phone).replace(/[^\d+]/g, '')) + '">Call</a>' : '') + '</header>'
      + '<section class="dv-card">'
        + '<div class="dv-k">' + kindName + '</div><h1>' + esc(d.title || kindName) + '</h1>'
        + (d.sub ? '<p class="dv-sub">' + esc(d.sub) + '</p>' : '')
        + ((d.meta || []).length ? '<dl class="dv-meta">' + d.meta.map(function (m) { return '<div><dt>' + esc(m[0]) + '</dt><dd>' + esc(m[1] || '—') + '</dd></div>'; }).join('') + '</dl>' : '')
        + tbl
        + (d.html ? '<div class="dv-body">' + clean(d.html) + '</div>' : '')
        + photos
        + (d.note ? '<p class="dv-note">' + esc(d.note) + '</p>' : '')
        + '<div class="dv-acts"><button type="button" class="dv-btn" id="dv-print">Print or save as PDF</button>'
        + '<button type="button" class="dv-btn ghost" id="dv-share">' + (canShare ? 'Share' : 'Copy link') + '</button></div>'
      + '</section>'
      + '<footer class="dv-foot">' + (d.updated_at ? 'Updated ' + esc(day(d.updated_at)) + ' · ' : '') + 'Shared from <a href="https://builderpro-os.com/" target="_blank" rel="noopener">BuilderPro</a></footer>';
    document.getElementById('dv-print').onclick = function () { window.print(); };
    document.getElementById('dv-share').onclick = function () {
      var b = this, url = location.href;
      if (navigator.share) { navigator.share({ title: document.title, url: url }).catch(function () {}); return; }
      var ok = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy link'; }, 1800); };
      try { navigator.clipboard.writeText(url).then(ok, function () {}); } catch (e) {}
    };
  }
})();
