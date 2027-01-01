/* ==================================================================
   Settings > Find a Pro profile: what homeowners see (owner, 2026-12-08:
   "show the actual listing preview so they can see what to edit").
     In search   the row next to the map (site/market.html card)
     Your page   the company page, /?id=<listing id>
   Drawn into #lp-prev from what is typed right now. Tap any part and the
   step that changes it opens (portal/prolist.js, which owns the page and
   the profile strength since 2026-12-24). Ratings, the license match, the
   listing id and the 30-day numbers come from the server.
   ================================================================== */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (id) { return document.getElementById(id); };
  var V = { tab: 'card', srv: null, stats: null, lic: null, now: [], t: 0 };
  var FIELDS = ['set-cname', 'set-ctrade', 'set-caddr', 'set-carea', 'set-cphone', 'set-cweb', 'set-csvc', 'set-cabout', 'set-ctag', 'set-cyelp', 'set-clic', 'set-clisted'];

  function val(id) { var e = $(id); return e ? String(e.value || '').trim() : ''; }
  function co() { return (window.bpSettingsGet && bpSettingsGet().company) || {}; }
  function data() {
    var c = co(), addr = val('set-caddr') || c.address || '';
    var m = /([^,]+),\s*([A-Za-z]{2})\.?\s*(\d{5})?(?:-\d{4})?\s*$/.exec(addr);
    var name = val('set-cname') || c.name || '', trade = val('set-ctrade') || c.trade || '';
    var svcs = (val('set-csvc') || c.services || '').split(/[,;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8);
    var photos = (window.BPPHOTOS || []).slice(0, 1);
    var logo = window.BPLOGO || c.logo || c.logoUrl || '';
    var lst = $('set-clisted');
    return {
      name: name, trade: trade ? trade.charAt(0).toUpperCase() + trade.slice(1) : '', city: m ? m[1].trim().replace(/^.*\s{2,}/, '') : '', state: m ? m[2].toUpperCase() : '',
      area: val('set-carea') || c.serviceArea || '', phone: val('set-cphone') || c.phone || '', web: val('set-cweb') || c.website || '',
      services: svcs, about: val('set-cabout') || c.about || '', photos: photos, logo: /^(https:|data:image\/)/.test(logo) ? logo : '',
      color: /^#[0-9a-f]{6}$/i.test(c.brandColor || '') ? c.brandColor : '', yelp: val('set-cyelp') || c.yelp || '', lic: val('set-clic') || c.license || '',
      tagline: $('set-ctag') ? val('set-ctag') : c.tagline || '', projects: (window.BPPROJ || []).filter(function (x) { return x && x.title && (x.photos || []).length; }),
      listed: lst ? lst.checked : c.listed !== false
    };
  }
  function initials(n) { var p = String(n || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase(); }
  function stars(r) { r = Math.max(0, Math.min(5, +r || 0)); return '<span class="lp-stars" style="--p:' + (r / 5 * 100).toFixed(0) + '%" aria-hidden="true">★★★★★</span>'; }
  /* a part of the preview that opens the box that changes it */
  function ed(field, inner, cls, label) {
    return '<span class="lp-ed' + (cls ? ' ' + cls : '') + '" role="button" tabindex="0" data-edit="' + field + '" title="Edit ' + esc(label || '') + '" aria-label="Edit ' + esc(label || '') + '">' + inner + '<i class="ms lp-pen" aria-hidden="true">edit</i></span>';
  }
  function missing(field, text, label) { return ed(field, '<span class="lp-miss"><span class="ms" aria-hidden="true">add</span>' + esc(text) + '</span>', 'lp-ed-miss', label); }
  function rates(d, full) {
    var s = V.srv || {}, out = '';
    if (s.bp_count > 0) out += '<span class="lp-rate">' + stars(s.bp_rating) + '<b>' + (+s.bp_rating).toFixed(1) + '</b><span>(' + s.bp_count + ')</span><em><span class="ms">verified</span>BuilderPro</em></span>';
    if (s.yelp_count > 0) out += '<span class="lp-rate y">' + stars(s.yelp_rating) + '<b>' + (+s.yelp_rating).toFixed(1) + '</b><span>(' + s.yelp_count + ')</span><em>Yelp</em></span>';
    if (!out) out = d.yelp ? '<span class="lp-rate none">Your Yelp rating shows here soon</span>' : (full ? '<span class="lp-rate none">No reviews yet</span>' : '');
    return out ? ed('set-cyelp', '<span class="lp-rates">' + out + '</span>', 'lp-ed-block', 'reviews (Yelp page)') : '';
  }
  function logoHtml(d) {
    var inner = d.logo ? '<span class="lp-logo has"><img src="' + esc(d.logo) + '" alt=""></span>'
      : '<span class="lp-logo"' + (d.color ? ' style="background:' + d.color + '"' : '') + '>' + esc(initials(d.name || 'Your business')) + '</span>';
    return inner;   /* the logo is picked in the Cover and logo step (owner, 2026-12-29) */
  }
  function chips(d, n) {
    if (!d.services.length) return missing('set-csvc', 'Add the services you offer', 'services');
    var a = d.services.slice(0, n).map(function (s) { return '<span>' + esc(s) + '</span>'; }).join('') + (d.services.length > n ? '<span class="more">+' + (d.services.length - n) + '</span>' : '');
    return ed('set-csvc', '<span class="lp-svcs">' + a + '</span>', 'lp-ed-block', 'services');
  }
  /* (2026-12-21) the price calculator shows on the listing when the account is live and has calculators
     (Enterprise, or the calculators add-on), the same rule the website uses (pros edge function) */
  function calcOn() {
    var a = window._bpAcct || {};
    var add = typeof window.bpHasAddon === 'function' ? bpHasAddon('calcs') : !!(((a.profile || {}).addons || {}).calcs);
    return /^(active|trial)$/.test(String(a.status || '')) && (a.plan === 'enterprise' || add);
  }
  /* (2026-12-21) "License verified" only when the account is connected to a California license in good
     standing (bp_my_license, the same rule the website uses: ca_licenses.user_id, status CLEAR or ACTIVE).
     A number typed in Settings alone is not enough. */
  function verLic() { var L = V.lic; return L && L.lic && /^(CLEAR|ACTIVE)$/i.test(String(L.status || '')) ? String(L.lic) : ''; }
  /* "In search" (redone 2026-12-25): one clean card with only what homeowners really see. What is still
     missing is a short list under it (todo), not dashed boxes inside it. */
  /* photos kept as text in the page (not uploaded yet) are turned into a file link once; the text is huge */
  var PIC = new Map();
  function pic(u) {
    u = String(u || ''); if (u.slice(0, 5) !== 'data:') return u; if (PIC.has(u)) return PIC.get(u);
    var out = u; try { var c = u.indexOf(','), b = atob(u.slice(c + 1)), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); out = URL.createObjectURL(new Blob([a], { type: u.slice(5, u.indexOf(';')) })); } catch (e) {}
    PIC.set(u, out); return out;
  }
  window.bpPic = pic;
  function card(d) {
    var ph = d.photos[0] || (d.projects[0] && d.projects[0].photos[0]) || '', s = V.srv || {};
    var line = [d.trade ? ed('set-ctrade', esc(d.trade), '', 'trade') : '', d.city ? ed('set-caddr', esc(d.city), '', 'address') : ''].filter(Boolean).join(' · ');
    var tags = '<span class="g"><span class="ms">bolt</span>Free quotes</span>'
      + (verLic() ? ed('set-calic', '<span class="lp-t"><span class="ms">check</span>License verified</span>', '', 'license') : '')
      + (calcOn() ? '<span><span class="ms">calculate</span>Price calculator</span>' : '')
      + (d.web ? ed('set-cweb', '<span class="lp-t"><span class="ms">language</span>Website</span>', '', 'website') : '');
    return '<div class="lp-c">' + (ph ? ed(d.photos.length ? 'st-photos' : 'pf-host', '<img src="' + esc(pic(ph)) + '" alt="" decoding="async">', 'lp-ed-block lp-ed-img lp-cph', 'photos') : '')
      + '<div class="lp-cb">' + ed('set-cname', '<b class="lp-nm' + (d.name ? '' : ' no') + '">' + esc(d.name || 'Your business name') + '</b>', '', 'business name')
      + (line ? '<span class="lp-cl">' + line + '</span>' : '') + (s.bp_count > 0 || s.yelp_count > 0 ? rates(d) : '')
      + '<span class="lp-tg">' + tags + '</span></div>'
      + '<div class="lp-cf"><span class="lp-btn pri">Get a quote</span><span class="lp-btn ic" aria-hidden="true"><span class="ms">favorite</span></span><span class="lp-btn ic" aria-hidden="true"><span class="ms">compare_arrows</span></span></div></div>';
  }
  function todo(d) {
    var L = [[!d.trade, 'set-ctrade', 'construction', 'Add your trade'], [!d.city, 'set-caddr', 'location_on', 'Add your city'], [!d.photos.length && !d.projects.length, 'st-photos', 'photo_camera', 'Add photos of your work'],
      [!d.services.length, 'set-csvc', 'checklist', 'Add your services'], [!d.about, 'set-cabout', 'edit_note', 'Tell your story'], [!d.phone, 'set-cphone', 'call', 'Add a phone number'], [!d.web, 'set-cweb', 'language', 'Add your website'], [!verLic() && !d.lic, 'set-clic', 'badge', 'Add your license']].filter(function (x) { return x[0]; });
    return L.length ? '<div class="lp-todo"><b>Still to add</b><div>' + L.slice(0, 4).map(function (x) { return '<button type="button" data-edit="' + x[1] + '"><span class="ms">' + x[2] + '</span>' + x[3] + '<span class="ms">chevron_right</span></button>'; }).join('') + '</div></div>' : '';
  }
  /* "Full listing": the company page (builderpro-os.com/?id=...) */
  function full(d) {
    var own = d.photos.length > 0; if (!own) d.photos = d.projects.map(function (x) { return x.photos[0]; });   /* the website does the same */
    var gal = d.photos.length ? ed(own ? 'st-photos' : 'pf-host', '<span class="lp-gal n' + Math.min(d.photos.length, 3) + '">' + d.photos.slice(0, 3).map(function (u) { return '<img src="' + esc(pic(u)) + '" alt="" decoding="async">'; }).join('') + (d.photos.length > 3 ? '<span class="lp-pc"><span class="ms">photo_library</span>' + d.photos.length + '</span>' : '') + '</span>', 'lp-ed-block lp-ed-img', 'listing photos') : '';
    var acts = '<span class="lp-acts"><span class="lp-btn pri"><span class="ms">request_quote</span>Get a quote</span>'
      + (d.phone ? ed('set-cphone', '<span class="lp-btn"><span class="ms">call</span>Call</span>', '', 'business phone') : '')
      + (calcOn() ? '<span class="lp-btn"><span class="ms">calculate</span>Price calculator</span>' : '')
      + (d.web ? ed('set-cweb', '<span class="lp-btn"><span class="ms">language</span>Website</span>', '', 'website') : '') + '</span>';
    return '<div class="lp-full">' + gal + '<div class="lp-body"><div class="lp-top">' + logoHtml(d) + '<span class="lp-who">'
      + (d.name ? ed('set-cname', '<b>' + esc(d.name) + '</b>', '', 'business name') : ed('set-cname', '<b>Your business name</b>', '', 'business name'))
      + (d.tagline ? ed('set-ctag', '<span class="lp-tagl">' + esc(d.tagline) + '</span>', 'lp-ed-block', 'headline') : '')
      + '<span class="lp-sub">' + [d.trade ? ed('set-ctrade', esc(d.trade), '', 'trade') : '', d.city ? ed('set-caddr', esc(d.city), '', 'address') : ''].filter(Boolean).join('<i>·</i>') + '</span></span></div>' + rates(d, true) + acts
      + (d.projects.length ? '<h4>Projects</h4>' + ed('pf-host', '<span class="lp-pj">' + d.projects.slice(0, 4).map(function (x) { return '<span><img src="' + esc(pic(x.photos[0])) + '" alt="" decoding="async"><b>' + esc(x.title) + '</b></span>'; }).join('') + '</span>', 'lp-ed-block', 'projects') : '')
      + (d.about ? '<h4>About</h4>' + ed('set-cabout', '<p class="lp-about">' + esc(d.about) + '</p>', 'lp-ed-block', 'about') : '')
      + (d.services.length ? '<h4>Services</h4>' + chips(d, 8) : '')
      + (d.area ? '<h4>Where they work</h4>' + ed('set-carea', '<p class="lp-about">' + esc(d.area) + '</p>', 'lp-ed-block', 'service area') : '')
      + (verLic() ? '<p class="lp-small">' + ed('set-calic', '<span class="ms">verified_user</span>CA license #' + esc(verLic()) + ' verified', '', 'license') + '</p>' : '')
      + '</div></div>';
  }
  /* the listing's last 30 days on the website */
  function stats() {
    var x = V.stats; if (!x) return '';
    var n = function (v) { return Number(v || 0).toLocaleString(); };
    var cells = [['search', 'In searches', x.shown], ['visibility', 'Opened', x.views], ['call', 'Phone taps', x.calls], ['request_quote', 'Quote requests', x.quotes]];
    return '<div class="lp-stats"><div class="lp-st-h"><b>Your listing, last ' + (x.days || 30) + ' days</b><span>On builderpro-os.com</span></div><div class="lp-st-g">'
      + cells.map(function (c) { return '<div><span class="ms">' + c[0] + '</span><b>' + n(c[2]) + '</b><small>' + c[1] + '</small></div>'; }).join('') + '</div>'
      + (!x.shown && !x.views ? '<p>No visits yet. List your services and service area so you come up in more searches. Your place in the list depends on distance, license, insurance, experience, permits and reviews, not on your plan.</p>' : '') + '</div>';
  }
  function html() {
    var d = data();
    return '<div class="lp-head"><div><b>How homeowners see you</b><span>Tap any part to change it.</span></div>'
      + '<div class="lp-seg" role="group" aria-label="Preview">' + [['card', 'In search'], ['full', 'Your page']].map(function (x) { return '<button type="button" data-lp-tab="' + x[0] + '" class="' + (V.tab === x[0] ? 'on' : '') + '" aria-pressed="' + (V.tab === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div></div>'
      + (d.listed ? '' : '<div class="lp-off"><span class="ms">visibility_off</span>Hidden: homeowners can’t see this right now.</div>')
      + '<div class="lp-stage' + (d.listed ? '' : ' off') + '">' + (V.tab === 'card' ? card(d) : full(d)) + '</div>' + todo(d)
      + '<button type="button" class="bpx-btn ghost lp-close" data-pl="eye">Back to editing</button>';
  }
  function draw() {
    var host = $('lp-prev'); if (!host) return;
    /* only when something changed, and pictures already on screen are kept, so they are never decoded twice (2026-12-25) */
    var h = html();
    if (V.html !== h || !host.firstChild) {
      var y = host.scrollTop, box = document.createElement('template'), old = {}; box.innerHTML = h;
      host.querySelectorAll('img').forEach(function (i) { old[i.getAttribute('src')] = i; });
      box.content.querySelectorAll('img').forEach(function (i) { var k = i.getAttribute('src'), o = old[k]; if (o) { delete old[k]; o.className = i.className; i.replaceWith(o); } });
      host.replaceChildren(box.content); V.html = h; if (y) host.scrollTop = y;
    }
    host.querySelectorAll('.lp-now').forEach(function (e) { e.classList.remove('lp-now'); });
    /* the parts this step changes are outlined */
    (V.now || []).forEach(function (f) { host.querySelectorAll('.lp-ed[data-edit="' + f + '"]').forEach(function (e) { e.classList.add('lp-now'); }); });
  }
  function soon() { clearTimeout(V.t); V.t = setTimeout(function () { draw(); if (window.bpPro) bpPro.sync(); }, 120); }
  function focus(list, tab) {
    V.now = list; V.tab = tab; draw();
    var h = $('lp-prev'), e = h && h.querySelector('.lp-now'); if (h && h.scrollHeight > h.clientHeight) h.scrollTop = e ? Math.max(0, e.offsetTop - 120) : 0;
  }
  /* what only the server knows: live or not, ratings, the license match, the last 30 days */
  function refresh() {
    if (!window.BP_SB || !BP_SB.rpc) return;
    var ask = function (n, a, f) { Promise.resolve(BP_SB.rpc(n, a)).then(function (r) { if (r && !r.error) { f(r.data); soon(); } }, function () {}); };
    ask('bp_my_listing', undefined, function (x) { V.srv = x || null; });
    ask('bp_my_license', undefined, function (x) { V.lic = (x && x.linked) || false; });
    if (!V.stats) ask('my_listing_stats', { days: 30 }, function (x) { V.stats = x || null; });
  }
  function go(f) { if (window.bpPro) bpPro.go(f); }

  document.addEventListener('input', function (e) { if (e.target && FIELDS.indexOf(e.target.id) >= 0) soon(); }, true);
  document.addEventListener('change', function (e) { if (e.target && (FIELDS.indexOf(e.target.id) >= 0 || /logo|photo/i.test(e.target.id || e.target.getAttribute('onchange') || ''))) soon(); }, true);
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('#lp-prev [data-edit], #lp-prev [data-lp-tab]'); if (!t) return;
    e.preventDefault();
    if (t.hasAttribute('data-lp-tab')) { V.tab = t.getAttribute('data-lp-tab'); draw(); return; }
    go(t.getAttribute('data-edit'));
  });
  document.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('#lp-prev .lp-ed')) { e.preventDefault(); go(e.target.closest('.lp-ed').getAttribute('data-edit')); } });
  /* photos change through their own buttons (app.html bpListPhotosDraw) */
  var hookPhotos = function () {
    if (typeof window.bpCaLicStatus === 'function' && !window.bpCaLicStatus._lp) {
      var cl = window.bpCaLicStatus;
      window.bpCaLicStatus = function () {
        var r = cl.apply(this, arguments);
        if (window.BP_SB && BP_SB.rpc) Promise.resolve(BP_SB.rpc('bp_my_license')).then(function (x) { if (x && !x.error) { V.lic = (x.data && x.data.linked) || false; soon(); } }, function () {});
        return r;
      };
      window.bpCaLicStatus._lp = 1;
    }
    if (typeof window.bpListPhotoDel === 'function' && !window.bpListPhotoDel._lp) {
      ['bpListPhotoDel', 'bpListPhotoMove'].forEach(function (n) { var f = window[n]; if (typeof f !== 'function') return; window[n] = function () { var r = f.apply(this, arguments); if (window.bpPro) bpPro.photos(); else soon(); return r; }; window[n]._lp = 1; });
    }
  };
  var T = 0;
  try { new MutationObserver(function () { if (!T) T = requestAnimationFrame(function () { T = 0; hookPhotos(); if (!$('lp-prev')) return; var k = (window.BPPHOTOS || []).map(function (u) { return String(u).length + String(u).slice(-12); }).join() + (window.BPPROJ || []).length + '#' + String(window.BPLOGO || '').slice(-40); if (V.k !== k) { V.k = k; soon(); } }); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  window.bpListPreview = { draw: draw, data: data, focus: focus, refresh: refresh, stats: stats, verLic: verLic, licKnown: function () { return V.lic !== null; }, srv: function () { return V.srv; } };
})();
