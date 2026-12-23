/* ==================================================================
   The jobs map on the home screen (owner, 2026-12-07: "get our driving routes map with all active
   jobs ... make it under our dashboard"). Every active job with an address is a pin on the same
   map Jobs → Driving routes uses (the app's keyless map kit + portal/mapstyle.js colors). It has
   no frame: the edges fade into the page.
     - phone: under the week card, edge to edge (portal/mobile.js home, .h6-week)
     - computer: under the greeting on the dashboard (portal/dash.js topline, .db-top)
     - Active jobs: above the list (#pjkMapHost in app.html)
   A tap on the dashboard's map goes to the map on Active jobs; a tap there opens Driving routes,
   which is a pop-up now (2026-12-07), not a page.
   Pins come from the points the jobs already have (job.geo, kept fresh by bpGeoFresh in app.html);
   nothing is looked up here except, with no pinned job yet, the business address once (cached).
   Not for the crew: they see their own day.
   ================================================================== */
(function () {
  'use strict';
  var LS = { get: function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  var US = [39.5, -98.35];
  var T = 0;
  /* one map per place, kept between redraws (2026-12-08: "make the map stay and not reappear every time").
     The dashboard rebuilds itself when you come back to it or it refreshes; the same map is put back
     instead of a new one loading its tiles again. */
  var KEPT = {};

  function crew() { try { return !!(window.bpTeamIsCrew && bpTeamIsCrew()); } catch (e) { return false; } }
  function allowed() { try { return !window.bpTeamAllows || bpTeamAllows('activejobs'); } catch (e) { return true; } }
  function jobs() {
    var all = []; try { all = (window.bpJobsGet && bpJobsGet()) || []; } catch (e) {}
    return all.filter(function (j) { return j && j.status === 'active'; });
  }
  function pts(list) {
    return list.filter(function (j) { return j.geo && isFinite(j.geo.lat) && isFinite(j.geo.lng) && j.geo.addr === j.addr; })
      .map(function (j) { return { lat: +j.geo.lat, lng: +j.geo.lng, name: j.name || j.client || 'Job', id: j.id }; });
  }

  function dark() { var b = document.getElementById('bpx'); return !!(b && b.classList.contains('bpx-dark')); }
  /* dark mode: the same map in the app's night colors (after portal/mapstyle.js has done the day ones) */
  function night(gl) {
    var paint = function () {
      var st; try { st = gl.getStyle(); } catch (e) { return; }
      (st && st.layers || []).forEach(function (l) {
        var id = String(l.id || '').toLowerCase(), t = l.type;
        var set = function (p, v) { try { gl.setPaintProperty(l.id, p, v); } catch (e) {} };
        if (t === 'background') set('background-color', '#1F2225');
        else if (t === 'fill' && /water|ocean|lake|river/.test(id)) set('fill-color', '#33383D');
        else if (t === 'line' && /water|river|stream|canal/.test(id)) set('line-color', '#3D4249');
        else if (t === 'fill' && /park|wood|forest|grass|green|garden|cemetery|pitch|golf|landcover|scrub/.test(id)) set('fill-color', '#172A2A');
        else if (t === 'fill' && /building/.test(id)) { set('fill-color', '#272A2E'); set('fill-outline-color', '#2C2F34'); }
        else if (t === 'fill') set('fill-color', '#222428');
        else if (t === 'line' && /(highway|road|street|tunnel|bridge|motorway|trunk|primary|secondary|tertiary|minor|service|path)/.test(id)) {
          var big = /motorway|trunk/.test(id);
          set('line-color', /casing|outline/.test(id) ? '#202327' : big ? '#4C5A73' : '#363A40');
        }
        else if (t === 'line') set('line-color', '#34383E');
        else if (t === 'symbol') { set('text-color', /place|city|town|village|state|country/.test(id) ? '#C9D1DE' : '#7F8BA0'); set('text-halo-color', 'rgba(31,33,37,.9)'); }
      });
    };
    gl.on('load', function () { setTimeout(paint, 0); }); gl.on('styledata', function () { setTimeout(paint, 0); });
    try { if (gl.isStyleLoaded && gl.isStyleLoaded()) setTimeout(paint, 0); } catch (e) {}
  }

  /* the dashboard's map is just the map (2026-12-07: no "View all"); the one on Active jobs says what a tap does */
  function html(aj) {
    return '<div class="bp-hmap-m" aria-hidden="true"></div>'
      + (aj ? '<button type="button" class="bp-hmap-go" aria-label="Open Driving routes"><span class="ms" aria-hidden="true">route</span>Driving routes</button>' : '')
      + '<span class="bp-hmap-c">&copy; OpenStreetMap</span>';
  }
  /* dashboard → the map on Active jobs */
  function toJobs() {
    bpNav('activejobs');
    var n = 0, t = setInterval(function () { var h = document.getElementById('pjkMapHost'); if (h || ++n > 30) { clearInterval(t); if (h) try { h.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {} } }, 100);
  }

  function sig(P) { return P.map(function (p) { return p.id + ':' + p.lat.toFixed(5) + ',' + p.lng.toFixed(5); }).join('|'); }
  function pins(box) {
    var map = box._map; if (!map) return;
    var list = jobs(), P = pts(list), k = sig(P);
    if (box._sig === k) return;
    box._sig = k;
    if (box._pins) box._pins.clearLayers(); else box._pins = L.layerGroup().addTo(map);
    P.forEach(function (p) {
      L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'bp-hmap-pin', html: '<span></span>', iconSize: [18, 18], iconAnchor: [9, 9] }), title: p.name, keyboard: false, interactive: false }).addTo(box._pins);
    });
    var fit = function () {
      try {
        map.invalidateSize();
        if (P.length > 1) map.fitBounds(L.latLngBounds(P.map(function (p) { return [p.lat, p.lng]; })), { padding: [48, 48], maxZoom: 12, animate: false });
        else if (P.length === 1) map.setView([P[0].lat, P[0].lng], 11, { animate: false });
      } catch (e) {}
    };
    fit(); setTimeout(fit, 250);
    /* no pinned job yet: center on the business (looked up once, then remembered) */
    if (!P.length) {
      var co = (window.bpSettingsGet && bpSettingsGet().company) || {}, a = String(co.address || '').trim();
      var c = LS.get('bpHmShop');
      if (c && c.a === a && isFinite(c.lat)) map.setView([c.lat, c.lng], 10, { animate: false });
      else if (a && window.pjGeocode) pjGeocode(a).then(function (g) { if (!g) return; LS.set('bpHmShop', { a: a, lat: g.lat, lng: g.lng }); if (box._map) box._map.setView([g.lat, g.lng], 10); });
    }
    /* jobs with an address but no point yet get one in the background (app.html) */
    if (list.length > P.length && window.bpGeoFreshSoon) bpGeoFreshSoon();
  }

  function draw(box) {
    var el = box.querySelector('.bp-hmap-m'); if (!el || !window.L || box._map) return;
    var map = L.map(el, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, tap: false, zoomSnap: 0.25, fadeAnimation: false, zoomAnimation: false }).setView(US, 3);
    box._map = el._map = map; box._dark = dark();
    try { bpTileLayer(map, 'street'); } catch (e) {}
    if (box._dark) map.on('layeradd', function (e) { var gl = e.layer && e.layer.getMaplibreMap && e.layer.getMaplibreMap(); if (gl) night(gl); });
    pins(box);
    box.addEventListener('click', function () { if (box.classList.contains('aj')) { if (window.bpRoutesOpen) bpRoutesOpen(); } else toJobs(); });
  }
  /* the kept map, back on the page: same tiles, only the pins catch up */
  function back(box) {
    var map = box._map; if (!map) return;
    try { map.invalidateSize(false); } catch (e) {}
    requestAnimationFrame(function () { try { map.invalidateSize(false); } catch (e) {} pins(box); });
  }
  /* reuse the kept map for this place, or make it the first time (or after a light/dark switch) */
  function get(kind) {
    var b = KEPT[kind];
    if (b && b._map && b._dark !== dark()) { try { b._map.remove(); } catch (e) {} b = KEPT[kind] = null; }
    if (b && b._map) return { box: b, kept: true };
    b = document.createElement('section'); b.className = 'bp-hmap ' + kind; b.innerHTML = html(kind === 'aj');
    KEPT[kind] = b;
    return { box: b, kept: false };
  }

  function place(g, after, inside) {
    var box = g.box;
    if (inside) after.appendChild(box); else after.insertAdjacentElement('afterend', box);
    if (g.kept) return back(box);
    var go = function () { if (document.contains(box)) draw(box); };
    if (window.L) return go();
    var drop = function () { box.remove(); if (!box._map) for (var k in KEPT) if (KEPT[k] === box) KEPT[k] = null; };
    if (typeof bpEnsureLeaflet !== 'function' || navigator.onLine === false) { drop(); return; }
    bpEnsureLeaflet(go);
    setTimeout(function () { if (!window.L) drop(); }, 9000);
  }

  function mount() {
    if (crew() || !allowed()) return;
    var area = document.getElementById('bpxViewArea'); if (!area) return;
    /* Active jobs: the map above the list; a tap opens Driving routes (app.html bpRoutesOpen) */
    var aj = document.getElementById('pjkMapHost');
    if (aj && !aj.firstChild) return place(get('aj'), aj, true);
    /* phone: under the week card on the home screen */
    var wk = area.querySelector('.h6:not(.ch6) > .h6-week');
    if (wk && !area.querySelector('.bp-hmap') && !area.querySelector('.ch6-clock')) return place(get('ph'), wk);
    /* computer: under the greeting on the dashboard */
    var top = area.querySelector('.db4 > .dash-setup') || area.querySelector('.db4 > .db-top');   /* a new account's setup steps come first */
    if (top && !area.querySelector('.bp-hmap')) place(get('dk'), top);
  }
  /* before the next paint, so a redrawn screen never shows without its map */
  try { new MutationObserver(function () { if (!T) T = requestAnimationFrame(function () { T = 0; mount(); }); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  window.bpHomeMap = { mount: mount };
})();
