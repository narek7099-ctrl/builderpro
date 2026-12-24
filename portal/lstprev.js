/* ==================================================================
   Settings > Find a Pro listing: a live preview of the listing
   (owner, 2026-12-08: "show the actual listing preview so they can see
   what to edit and what to change").

   Two views, the same as homeowners get on builderpro-os.com (2026-12-21):
     In search    the row next to the map (site/market.html card)
     Full listing the company page, /?id=<listing id>
   Built from what is typed in Settings right now, so it changes as you
   type. Tap any part (name, photos, about, services...) to jump to the
   box that changes it; parts that are missing show what to add.
   Ratings and the listing id come from bp_my_listing (the server knows
   those); everything else is the form.
   2026-12-12: above the preview, what the listing did on builderpro-os.com in the last 30 days
   (my_listing_stats: shown in searches, opened, phone taps, quote requests), from the website's
   own counts (public.market_events).
   ================================================================== */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (id) { return document.getElementById(id); };
  var V = { tab: 'card', srv: null, stats: null, lic: null, asked: false, t: 0 };
  var FIELDS = ['set-cname', 'set-ctrade', 'set-caddr', 'set-carea', 'set-cphone', 'set-cweb', 'set-csvc', 'set-cabout', 'set-ctag', 'set-cyelp', 'set-clic', 'set-clisted'];

  function val(id) { var e = $(id); return e ? String(e.value || '').trim() : ''; }
  function co() { return (window.bpSettingsGet && bpSettingsGet().company) || {}; }
  function data() {
    var c = co(), addr = val('set-caddr') || c.address || '';
    var m = /([^,]+),\s*([A-Za-z]{2})\.?\s*(\d{5})?(?:-\d{4})?\s*$/.exec(addr);
    var name = val('set-cname') || c.name || '', trade = val('set-ctrade') || c.trade || '';
    var svcs = (val('set-csvc') || c.services || '').split(/[,;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8);
    var photos = (window.BPPHOTOS || []).slice(0, 10);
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
    if (!out) out = d.yelp ? '<span class="lp-rate none">Your Yelp rating shows here once you save</span>' : (full ? '<span class="lp-rate none">No reviews yet</span>' : '');
    return out ? ed('set-cyelp', '<span class="lp-rates">' + out + '</span>', 'lp-ed-block', 'reviews (Yelp page)') : '';
  }
  function logoHtml(d) {
    var inner = d.logo ? '<span class="lp-logo has"><img src="' + esc(d.logo) + '" alt=""></span>'
      : '<span class="lp-logo"' + (d.color ? ' style="background:' + d.color + '"' : '') + '>' + esc(initials(d.name || 'Your business')) + '</span>';
    return ed('set-logopv', inner, 'lp-ed-logo', 'logo');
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
  /* the website and calculator links, as they sit under the name on builderpro-os.com */
  function links(d) {
    var out = (calcOn() ? '<span class="lp-lk"><span class="ms">calculate</span>Price calculator</span>' : '')
      + (d.web ? ed('set-cweb', '<span class="lp-lk"><span class="ms">language</span>' + 'Website' + '</span>', '', 'website') : missing('set-cweb', 'Add your website', 'website'));
    return '<span class="lp-lks">' + out + '</span>';
  }
  function place(d) {
    var loc = d.city ? d.city : '';
    return '<span class="lp-sub">' + (d.trade ? ed('set-ctrade', esc(d.trade), '', 'trade') : missing('set-ctrade', 'Trade', 'trade'))
      + '<i>·</i>' + (loc ? ed('set-caddr', esc(loc), '', 'address') : missing('set-caddr', 'City, ST', 'address (city and state)'))
      + '<span class="lp-zip">In your ZIP</span></span>';
  }
  /* (2026-12-21) "License verified" only when the account is connected to a California license in good
     standing (bp_my_license, the same rule the website uses: ca_licenses.user_id, status CLEAR or ACTIVE).
     A number typed in Settings alone is not enough. */
  function verLic() { var L = V.lic; return L && L.lic && /^(CLEAR|ACTIVE)$/i.test(String(L.status || '')) ? String(L.lic) : ''; }
  function licLine(d) {
    if (verLic()) return ed('set-calic', '<span class="lp-ok"><span class="ms">check</span>License verified</span>', '', 'license');
    return d.lic ? '' : missing('set-clic', 'Add your license #', 'license');
  }
  /* "In search": the row homeowners see next to the map */
  function card(d) {
    return '<div class="lp-row"><div class="lp-r-main">'
      + (d.name ? ed('set-cname', '<b class="lp-nm">' + esc(d.name) + '</b>', '', 'business name') : missing('set-cname', 'Add your business name', 'business name'))
      + place(d) + rates(d) + links(d)
      + licLine(d)
      + '</div><div class="lp-r-side"><span class="lp-fq"><span class="ms">bolt</span>Free quotes</span>'
      + '<span class="lp-btn pri">Get a quote</span><span class="lp-btn ic" aria-hidden="true"><span class="ms">favorite</span></span><span class="lp-btn"><span class="ms">add</span>Compare</span></div></div>';
  }
  /* "Full listing": the company page (builderpro-os.com/?id=...) */
  function full(d) {
    var own = d.photos.length > 0; if (!own) d.photos = d.projects.map(function (x) { return x.photos[0]; });   /* the website does the same */
    var gal = d.photos.length ? ed(own ? 'st-photos' : 'pf-host', '<span class="lp-gal n' + Math.min(d.photos.length, 3) + '">' + d.photos.slice(0, 3).map(function (u) { return '<img src="' + esc(u) + '" alt="">'; }).join('') + (d.photos.length > 3 ? '<span class="lp-pc"><span class="ms">photo_library</span>' + d.photos.length + '</span>' : '') + '</span>', 'lp-ed-block', 'listing photos') : '';
    var acts = '<span class="lp-acts"><span class="lp-btn pri"><span class="ms">request_quote</span>Get a quote</span>'
      + (d.phone ? ed('set-cphone', '<span class="lp-btn"><span class="ms">call</span>Call</span>', '', 'business phone') : '')
      + (calcOn() ? '<span class="lp-btn"><span class="ms">calculate</span>Price calculator</span>' : '')
      + (d.web ? ed('set-cweb', '<span class="lp-btn"><span class="ms">language</span>Website</span>', '', 'website') : '') + '</span>';
    return '<div class="lp-full">' + gal + '<div class="lp-body"><div class="lp-top">' + logoHtml(d) + '<span class="lp-who">'
      + (d.name ? ed('set-cname', '<b>' + esc(d.name) + '</b>', '', 'business name') : missing('set-cname', 'Add your business name', 'business name'))
      + (d.tagline ? ed('set-ctag', '<span class="lp-tagl">' + esc(d.tagline) + '</span>', 'lp-ed-block', 'headline') : missing('set-ctag', 'Add a headline', 'headline'))
      + place(d) + '</span></div>' + rates(d, true) + acts
      + (d.phone ? '' : '<span class="lp-need">' + missing('set-cphone', 'Add a phone so they can call', 'business phone') + '</span>')
      + (d.web ? '' : '<span class="lp-need">' + missing('set-cweb', 'Add your website', 'website') + '</span>')
      + (d.photos.length ? '' : '<span class="lp-need">' + missing('st-photos', 'Add photos of your work', 'listing photos') + '</span>')
      + (d.projects.length ? '<h4>Projects</h4>' + ed('pf-host', '<span class="lp-pj">' + d.projects.slice(0, 4).map(function (x) { return '<span><img src="' + esc(x.photos[0]) + '" alt=""><b>' + esc(x.title) + '</b></span>'; }).join('') + '</span>', 'lp-ed-block', 'projects') : '')
      + '<h4>About</h4>' + (d.about ? ed('set-cabout', '<p class="lp-about">' + esc(d.about) + '</p>', 'lp-ed-block', 'about') : missing('set-cabout', 'Add a sentence or two about your business', 'about'))
      + '<h4>Services</h4>' + chips(d, 8)
      + '<h4>Where they work</h4>' + (d.area ? ed('set-carea', '<p class="lp-about">' + esc(d.area) + '</p>', 'lp-ed-block', 'service area') : missing('set-carea', 'Add the towns or ZIP codes you serve', 'service area'))
      + (verLic() ? '<p class="lp-small">' + ed('set-calic', '<span class="ms">verified_user</span>CA license #' + esc(verLic()) + ' verified', '', 'license') + '</p>' : '<p class="lp-small">' + licLine(d) + '</p>')
      + '</div></div>';
  }
  /* the steps to a strong profile, in the order that helps most (2026-12-24). Each is done or not, worth points,
     and opens the box that finishes it. The score is only a guide for the contractor: homeowners never see it. */
  function steps(d) {
    var n = d.projects.length, lic = !!verLic(), ph = d.photos.length;
    return [
      ['set-cname', 'Name, trade and city', 'So homeowners near you find you.', !!(d.name && d.trade && d.city), 15],
      ['pf-host', n ? 'Show 3 projects' : 'Add your first project', n && n < 3 ? n + ' of 3 added. Different kinds of jobs work best.' : 'Photos of finished work are what people look at first.', n >= 3, 25, Math.min(n, 3) / 3],
      ['set-cabout', 'Say who you are', 'A headline, and a few sentences about how you work.', !!(d.tagline && d.about.length > 60), 15, ((d.tagline ? 1 : 0) + (d.about ? 1 : 0)) / 2 * .9],
      ['set-csvc', 'List at least 3 services', 'This is what homeowners type into search.', d.services.length >= 3, 10, Math.min(d.services.length, 3) / 3],
      [d.lic ? 'set-calic' : 'set-clic', 'Verify your license', d.lic ? 'The number, name or phone has to match the state’s record.' : 'Adds “License verified” to your profile.', lic, 15],
      ['st-photos', 'Pick a cover photo', 'It’s the first thing on your page.', ph > 0, 10],
      ['set-cyelp', 'Show your reviews', 'Link your Yelp page, or ask a finished customer to review you.', !!(d.yelp || (V.srv || {}).bp_count > 0), 5],
      [d.phone ? 'set-cweb' : 'set-cphone', 'Phone and website', 'Two more ways to reach you.', !!(d.phone && d.web), 5, ((d.phone ? 1 : 0) + (d.web ? 1 : 0)) / 2]
    ];
  }
  function strength(d) {
    var a = steps(d), pts = Math.round(a.reduce(function (n, x) { return n + (x[3] ? x[4] : x[4] * (x[5] || 0)); }, 0)), left = a.filter(function (x) { return !x[3]; });
    /* a license number that doesn't match the state's record comes first: homeowners look for that line */
    if (d.lic && V.lic !== null && !verLic()) left.sort(function (x, y) { return (y[0] === 'set-calic') - (x[0] === 'set-calic'); });
    var word = pts >= 100 ? 'Complete' : pts >= 75 ? 'Strong' : pts >= 45 ? 'Good start' : 'Just getting going';
    return '<div class="lp-str"><div class="lp-str-h"><div><b>Profile strength: ' + word + '</b><span>' + (left.length ? (a.length - left.length) + ' of ' + a.length + ' steps done' : 'Every step is done. Keep adding new projects.') + '</span></div><strong>' + pts + '%</strong></div>'
      + '<div class="lp-bar" role="img" aria-label="Profile ' + pts + ' percent complete"><i style="width:' + pts + '%"></i></div>'
      + (left.length ? '<ol>' + left.slice(0, 3).map(function (x, i) { return '<li><button type="button" data-edit="' + x[0] + '"><i>' + (a.indexOf(x) + 1) + '</i><span><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></span><span class="ms">chevron_right</span></button></li>'; }).join('') + '</ol>' : '') + '</div>';
  }
  /* the listing's last 30 days on the website */
  function stats() {
    var x = V.stats; if (!x) return '';
    var n = function (v) { return Number(v || 0).toLocaleString(); };
    var cells = [['search', 'In searches', x.shown], ['visibility', 'Opened', x.views], ['call', 'Phone taps', x.calls], ['request_quote', 'Quote requests', x.quotes]];
    return '<div class="lp-stats"><div class="lp-st-h"><b>Your listing, last ' + (x.days || 30) + ' days</b><span>On builderpro-os.com</span></div><div class="lp-st-g">'
      + cells.map(function (c) { return '<div><span class="ms">' + c[0] + '</span><b>' + n(c[2]) + '</b><small>' + c[1] + '</small></div>'; }).join('') + '</div>'
      + (!x.shown && !x.views ? '<p>No visits yet. Add photos and at least 3 services so you show up in more searches.</p>' : '') + '</div>';
  }
  function html() {
    var d = data(), s = V.srv || {};
    var link = s.id && s.listed ? '<a class="lp-open" href="/?id=' + encodeURIComponent(s.id) + '" target="_blank" rel="noopener"><span class="ms">open_in_new</span>Open my real listing</a>' : '';
    return strength(d) + stats() + '<div class="lp-head"><div><b>How homeowners see you</b><span>Tap any part to change it.</span></div>'
      + '<div class="lp-seg" role="group" aria-label="Preview">' + [['card', 'In search'], ['full', 'Full listing']].map(function (x) { return '<button type="button" data-lp-tab="' + x[0] + '" class="' + (V.tab === x[0] ? 'on' : '') + '" aria-pressed="' + (V.tab === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div></div>'
      + (d.listed ? '' : '<div class="lp-off"><span class="ms">visibility_off</span>Turned off: homeowners can’t see this right now. Switch on “Show my business in Find a Pro” below.</div>')
      + '<div class="lp-stage' + (d.listed ? '' : ' off') + '">' + (V.tab === 'card' ? card(d) : full(d)) + '</div>'
      + (link ? '<div class="lp-foot">' + link + '<span>Changes show there after you save.</span></div>' : '<div class="lp-foot"><span>Changes show on your listing after you save.</span></div>');
  }
  function draw() {
    var host = $('lp-prev'); if (!host) return;
    host.innerHTML = html();
  }
  function soon() { clearTimeout(V.t); V.t = setTimeout(draw, 120); }

  /* the box behind a part: this section's own, or the Business profile one */
  function go(field) {
    var el = $(field);
    if (!el) return;
    var sec = el.closest && el.closest('.st-sec');
    var here = $('set-sec-listing');
    if (sec && sec !== here && window.bpSetTab) {
      bpSetTab(sec.id.replace('set-sec-', ''));
      if (window.bpToast) bpToast('That’s set under ' + ((sec.querySelector('.st-head h2') || {}).textContent || 'Business profile') + '. It shows on your listing too.');
    }
    setTimeout(function () {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      var f = el.matches && el.matches('input,textarea,select') ? el : el.querySelector && el.querySelector('input:not([type=file]),textarea,label');
      if (f && f.focus) setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (e) {} }, 350);
      var row = el.closest ? (el.closest('.st-row') || el) : el;
      row.classList.add('lp-flash'); setTimeout(function () { row.classList.remove('lp-flash'); }, 1600);
    }, sec && sec !== here ? 80 : 0);
  }

  function mount() {
    var sec = $('set-sec-listing'); if (!sec || $('lp-prev')) return;
    var head = sec.querySelector('.st-head');
    var box = document.createElement('div'); box.id = 'lp-prev'; box.className = 'lp';
    if (head && head.nextSibling) sec.insertBefore(box, head.nextSibling); else sec.appendChild(box);
    draw();
    if (!V.asked && window.BP_SB && BP_SB.rpc) {
      V.asked = true;
      Promise.resolve(BP_SB.rpc('bp_my_listing')).then(function (r) { V.srv = (r && r.data) || null; setTimeout(function () { V.asked = false; }, 60000); draw(); }, function () { V.asked = false; });
      Promise.resolve(BP_SB.rpc('bp_my_license')).then(function (r) { if (r && !r.error) { V.lic = (r.data && r.data.linked) || false; draw(); } }, function () {});
      Promise.resolve(BP_SB.rpc('my_listing_stats', { days: 30 })).then(function (r) { if (r && r.data && !r.error) { V.stats = r.data; draw(); } }, function () {});
    }
  }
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
      ['bpListPhotoDel', 'bpListPhotoMove'].forEach(function (n) { var f = window[n]; if (typeof f !== 'function') return; window[n] = function () { var r = f.apply(this, arguments); soon(); return r; }; window[n]._lp = 1; });
    }
  };
  var T = 0;
  try { new MutationObserver(function () { if (!T) T = requestAnimationFrame(function () { T = 0; hookPhotos(); mount(); var ph = $('st-photos'), k = (window.BPPHOTOS || []).join('|') + (window.BPPROJ || []).length + '#' + String(window.BPLOGO || '').slice(-40); if ($('lp-prev') && V.k !== k) { V.k = k; soon(); } }); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  window.bpListPreview = { draw: draw };
})();
