/* BuilderPro badge for a contractor's own website, earned with a BuilderPro rating of 4.0 stars or more (BPScore.badge).
   The page carries a plain link:  <a href="https://builderpro-os.com/..." data-bp-badge="LICENSE">Business on BuilderPro</a>
   This script dresses that link and works the rating out again each time, the same way Find a Pro does, so the badge never
   shows a rating or an active license that is no longer true. It reads nothing from the page and keeps no record of the visit. */
(function () {
  var K = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR0end6b3VoaXdkd2FtdWltaHBvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMxMTc2NjgsImV4cCI6MjA5ODY5MzY2OH0.oVqdHZlZLWJd_8nkgPRA9VgAqY4ytg51N1mT3Hqekso';
  var U = 'https://ttzwzouhiwdwamuimhpo.supabase.co/rest/v1/rpc/', SITE = 'https://builderpro-os.com', me = document.currentScript && document.currentScript.src, HOME = me ? new URL(me).origin : SITE;
  var MARK = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M12 2.2l8.5 4.9v9.8L12 21.8l-8.5-4.9V7.1z" fill="#16C79A"/><path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#16C79A" d="M12 2l3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6z"/></svg>';
  var CSS = ':host{display:inline-block;vertical-align:middle;text-decoration:none!important}'
    + '.b{display:inline-flex;align-items:center;gap:10px;padding:9px 14px 9px 10px;border-radius:14px;border:1px solid #DCE3EA;background:#fff;color:#1D2530;'
    + 'font:500 13px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;text-align:left;box-shadow:0 1px 2px rgba(29,37,48,.06);transition:box-shadow .15s,border-color .15s}'
    + '.b:hover{border-color:#16C79A;box-shadow:0 3px 10px rgba(22,199,154,.18)}'
    + '.mint .b{background:#E8F9F4;border-color:#BFEBDD}'
    + '.t{display:flex;flex-direction:column;min-width:0}.n{font-weight:700;font-size:13.5px;max-width:230px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.s{color:#566373;font-size:12px}.ok{color:#0B8A69;font-weight:650}.bp{color:#566373;font-size:11px;margin-top:1px}.bp b{color:#1D2530;font-weight:700}'
    + '.small .b{padding:6px 11px 6px 7px;gap:7px;border-radius:999px}.small svg{width:22px;height:22px}.r{color:#0B8A69!important;margin-right:2px}.r svg{width:11px!important;height:11px!important;vertical-align:-1px;margin-right:2px}.small .s{display:none}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nice(s) { s = String(s || ''); return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-&.\/(])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); }) : s; }
  function draw(a, lic, d) {
    /* a link can't hold a shadow root itself, so the badge lives in a span inside it */
    var host = a.querySelector('span[data-bp-host]');
    if (!host) {
      if (!document.createElement('span').attachShadow) return;
      a.setAttribute('data-name', (a.textContent || '').replace(/\s+on BuilderPro\s*$/i, '').trim());
      host = document.createElement('span'); host.setAttribute('data-bp-host', ''); a.textContent = ''; a.appendChild(host);
      a.style.textDecoration = 'none'; a.style.display = 'inline-block';
      host.attachShadow({ mode: 'open' });
    }
    var root = host.shadowRoot;
    var name = d && d.name ? nice(d.dba || d.name) : (a.getAttribute('data-name') || '');
    var active = !!(d && d.active), earned = !!(d && d.earned);
    var line = (active ? '<span class="ok">License active</span> &middot; CA #' : 'CA license #') + esc(lic);
    var foot = earned ? '<b class="r">' + STAR + d.r.toFixed(1) + '</b> rated on <b>BuilderPro</b>' : 'See the record on <b>BuilderPro</b>';
    var st = (a.getAttribute('data-style') || '').toLowerCase();
    root.innerHTML = '<style>' + CSS + '</style><span class="' + (/mint/.test(st) ? 'mint ' : '') + (/small/.test(st) ? 'small' : '') + '"><span class="b">' + MARK
      + '<span class="t">' + (name ? '<span class="n">' + esc(name) + '</span>' : '') + '<span class="s">' + line + '</span>'
      + '<span class="bp">' + foot + '</span></span></span></span>';
    a.setAttribute('aria-label', (name ? name + ': ' : '') + (earned ? 'rated ' + d.r.toFixed(1) + ' out of 5, ' : '') + (active ? 'license active, ' : '') + 'California license ' + lic + ', on BuilderPro');
  }
  function one(a) {
    if (a.getAttribute('data-bp-on')) return; a.setAttribute('data-bp-on', '1');
    var lic = String(a.getAttribute('data-bp-badge') || '').replace(/\D/g, '').replace(/^0+/, '');
    if (!/^\d{3,8}$/.test(lic) || !/^https:\/\/(www\.)?builderpro-os\.com\//.test(a.href)) return;   /* only ever dresses a link to BuilderPro */
    draw(a, lic, null);
    var ck = 'bpBadge:' + lic, hit = null;
    try { hit = JSON.parse(sessionStorage.getItem(ck) || 'null'); } catch (e) {}
    if (hit) return draw(a, lic, hit);
    info(lic).then(function (d) { if (!d) return; try { sessionStorage.setItem(ck, JSON.stringify(d)); } catch (e) {} draw(a, lic, d); }).catch(function () {});
  }
  function rpc(n, b) { return fetch(U + n, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: K, Authorization: 'Bearer ' + K }, body: JSON.stringify(b) }).then(function (r) { if (!r.ok) throw 0; return r.json(); }); }
  var SJ = null, WAIT = {};
  function score() {
    return SJ || (SJ = new Promise(function (ok, no) {
      if (window.BPScore && BPScore.badge) return ok();
      var s = document.createElement('script'); s.src = HOME + '/assets/market/score.js?v=22412558'; s.onload = ok; s.onerror = function () { SJ = null; no(); }; document.head.appendChild(s);
    }));
  }
  /* the rating as Find a Pro shows it. null: no such license. Rejects when it can't be looked up */
  function info(lic) {
    return WAIT[lic] || (WAIT[lic] = Promise.all([rpc('market_contractor_report', { p_lic: lic }), rpc('market_review_stats', { ids: ['ca:' + lic] }).catch(function () { return null; }), score()]).then(function (d) {
      var r = d[0]; if (!r || !r.lic) return null;
      var p = BPScore.from(r), st = d[1] && d[1][p.id], x = BPScore.rate(p, st ? { avg: +st[0], n: +st[1] } : null); if (!x) return null;
      return { lic: lic, name: r.name, dba: r.dba, r: x.r, need: BPScore.badge, earned: !x.down && x.r >= BPScore.badge, active: !x.down && r.status === 'CLEAR' && (!r.expires || r.expires >= new Date().toISOString().slice(0, 10)) };
    }).catch(function (e) { delete WAIT[lic]; throw e; }));
  }
  /* what they paste. Links to their own BuilderPro page when they have one, else to their report */
  function code(d, st) {
    var name = nice(d.dba || d.name), mk = function (slug) {
      var url = SITE + (slug ? '/ca/pro/' + slug + '/' : '/?id=ca%3A' + d.lic + '&rep=1'), a = '<a href="' + url + '" data-bp-badge="' + d.lic + '"' + (st ? ' data-style="' + st + '"' : '') + '>' + esc(name) + ' on BuilderPro</a>';
      return { url: url, link: a, code: a + '\n<script async src="' + SITE + '/badge.js"></' + 'script>' };
    };
    return fetch('/data/pro-url/' + ('0' + d.lic).slice(-2) + '.json').then(function (r) { return r.ok ? r.json() : {}; }).then(function (m) { return mk(m[d.lic]); }, function () { return mk(''); });
  }
  function all() { var l = document.querySelectorAll('a[data-bp-badge]'); for (var i = 0; i < l.length; i++) one(l[i]); }
  window.bpBadge = all; all.info = info; all.code = code; all.nice = nice;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
})();
