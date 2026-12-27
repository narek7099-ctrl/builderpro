/* BuilderPro badge for a contractor's own website.
   The page carries a plain link:  <a href="https://builderpro-os.com/..." data-bp-badge="LICENSE">Business on BuilderPro</a>
   This script dresses that link as a badge and asks BuilderPro for the license's status as it is today, so the badge
   never says "active" for a license that isn't. It reads nothing from the page it sits on and keeps no record of the visit. */
(function () {
  var K = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR0end6b3VoaXdkd2FtdWltaHBvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMxMTc2NjgsImV4cCI6MjA5ODY5MzY2OH0.oVqdHZlZLWJd_8nkgPRA9VgAqY4ytg51N1mT3Hqekso';
  var U = 'https://ttzwzouhiwdwamuimhpo.supabase.co/rest/v1/rpc/market_license_check';
  var MARK = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M12 2.2l8.5 4.9v9.8L12 21.8l-8.5-4.9V7.1z" fill="#16C79A"/><path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CSS = ':host{display:inline-block;vertical-align:middle;text-decoration:none!important}'
    + '.b{display:inline-flex;align-items:center;gap:10px;padding:9px 14px 9px 10px;border-radius:14px;border:1px solid #DCE3EA;background:#fff;color:#1D2530;'
    + 'font:500 13px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;text-align:left;box-shadow:0 1px 2px rgba(29,37,48,.06);transition:box-shadow .15s,border-color .15s}'
    + '.b:hover{border-color:#16C79A;box-shadow:0 3px 10px rgba(22,199,154,.18)}'
    + '.mint .b{background:#E8F9F4;border-color:#BFEBDD}'
    + '.t{display:flex;flex-direction:column;min-width:0}.n{font-weight:700;font-size:13.5px;max-width:230px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.s{color:#566373;font-size:12px}.ok{color:#0B8A69;font-weight:650}.bp{color:#566373;font-size:11px;margin-top:1px}.bp b{color:#1D2530;font-weight:700}'
    + '.small .b{padding:6px 11px 6px 7px;gap:7px;border-radius:999px}.small svg{width:22px;height:22px}.small .bp{display:none}';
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
    var active = d && d.status === 'CLEAR' && (!d.expires || d.expires >= new Date().toISOString().slice(0, 10));
    var line = active ? '<span class="ok">License active</span> &middot; CA #' + esc(lic) : 'CA license #' + esc(lic);
    var st = (a.getAttribute('data-style') || '').toLowerCase();
    root.innerHTML = '<style>' + CSS + '</style><span class="' + (/mint/.test(st) ? 'mint ' : '') + (/small/.test(st) ? 'small' : '') + '"><span class="b">' + MARK
      + '<span class="t">' + (name ? '<span class="n">' + esc(name) + '</span>' : '') + '<span class="s">' + line + '</span>'
      + '<span class="bp">' + (active ? 'Checked on ' : 'See the record on ') + '<b>BuilderPro</b></span></span></span></span>';
    a.setAttribute('aria-label', (name ? name + ': ' : '') + (active ? 'license active, ' : '') + 'California license ' + lic + ', on BuilderPro');
  }
  function one(a) {
    if (a.getAttribute('data-bp-on')) return; a.setAttribute('data-bp-on', '1');
    var lic = String(a.getAttribute('data-bp-badge') || '').replace(/\D/g, '').replace(/^0+/, '');
    if (!/^\d{3,8}$/.test(lic) || !/^https:\/\/(www\.)?builderpro-os\.com\//.test(a.href)) return;   /* only ever dresses a link to BuilderPro */
    draw(a, lic, null);
    var ck = 'bpBadge:' + lic, hit = null;
    try { hit = JSON.parse(sessionStorage.getItem(ck) || 'null'); } catch (e) {}
    if (hit) return draw(a, lic, hit);
    fetch(U, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: K, Authorization: 'Bearer ' + K }, body: JSON.stringify({ q: lic }) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rows) {
        var d = Array.isArray(rows) && rows[0] ? { name: rows[0].name, dba: rows[0].dba, status: rows[0].status, expires: rows[0].expires } : null;
        if (!d) return; try { sessionStorage.setItem(ck, JSON.stringify(d)); } catch (e) {}
        draw(a, lic, d);
      }).catch(function () {});
  }
  function all() { var l = document.querySelectorAll('a[data-bp-badge]'); for (var i = 0; i < l.length; i++) one(l[i]); }
  window.bpBadge = all;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
})();
