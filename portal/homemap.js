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
   Employees have it too (owner, 2026-12-25), with only the jobs they're assigned to: crew_me never sends
   the others to their phone. A tap on a pin opens that job. Subcontractors don't.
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

  function role() { try { return (window.BP_TEAM || {}).role; } catch (e) { return ''; } }
  function crew() { return role() === 'crew' || role() === 'sub'; }
  function emp() { return role() === 'crew'; }
  /* an employee's jobs, each with its point: the one on the job, or one looked up once and kept on this phone */
  var ASK = {};
  function mine() {
    var G = LS.get('bpCrewGeo') || {};
    return ((window.bpCrewProjectsList && bpCrewProjectsList()) || []).map(function (j) {
      var a = String(j.addr || '').trim(); if (!a || (j.geo && isFinite(j.geo.lat) && j.geo.addr === j.addr)) return j;
      if (G[a]) { var c = {}; for (var k in j) c[k] = j[k]; c.geo = { lat: G[a].lat, lng: G[a].lng, addr: j.addr }; return c; }
      if (!ASK[a] && window.pjGeocode && navigator.onLine !== false) { ASK[a] = 1; pjGeocode(a).then(function (g) { if (!g) return; var K = LS.get('bpCrewGeo') || {}; K[a] = { lat: g.lat, lng: g.lng }; LS.set('bpCrewGeo', K); for (var n in KEPT) if (KEPT[n] && KEPT[n]._map) pins(KEPT[n]); mount(); }); }
      return j;
    });
  }
  function allowed() { try { return !window.bpTeamAllows || bpTeamAllows('activejobs'); } catch (e) { return true; } }
  function jobs() {
    if (emp()) return mine();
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
    return '<div class="bp-hmap-m" aria-hidden="true" data-no-ptr></div>'
      + (aj ? '<button type="button" class="bp-hmap-go" aria-label="Open Driving routes"><span class="ms" aria-hidden="true">route</span>Driving routes</button>' : '')
      + '<div class="bp-hmap-z" role="group" aria-label="Map"><button type="button" class="fit" data-z="fit" aria-label="Show all jobs"><span class="ms" aria-hidden="true">my_location</span></button><button type="button" data-z="in" aria-label="Zoom in"><span class="ms" aria-hidden="true">add</span></button><button type="button" data-z="out" aria-label="Zoom out"><span class="ms" aria-hidden="true">remove</span></button></div>'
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
    box._fit = fit; box._moved = false; box.classList.remove('is-moved');
    fit(); setTimeout(function () { if (!box._moved) fit(); }, 250);
    /* no pinned job yet: center on the business (looked up once, then remembered) */
    if (!P.length && !emp()) {
      var co = (window.bpSettingsGet && bpSettingsGet().company) || {}, a = String(co.address || '').trim();
      var c = LS.get('bpHmShop');
      if (c && c.a === a && isFinite(c.lat)) map.setView([c.lat, c.lng], 10, { animate: false });
      else if (a && window.pjGeocode) pjGeocode(a).then(function (g) { if (!g) return; LS.set('bpHmShop', { a: a, lat: g.lat, lng: g.lng }); if (box._map) box._map.setView([g.lat, g.lng], 10); });
    }
    /* jobs with an address but no point yet get one in the background (app.html) */
    if (!emp() && list.length > P.length && window.bpGeoFreshSoon) bpGeoFreshSoon();
  }

  /* A picture of the map as it was last drawn, kept on this device, so the map is there from the first moment, also
     after a restart or without a connection (owner, 2026-12-25: "make the map be there always and not appear").
     Only for the same jobs in the same light or dark look; the live map takes its place once it is drawn. */
  function key() { var co = (window.bpSettingsGet && bpSettingsGet().company) || {}; return sig(pts(jobs())) + '#' + String(co.address || '').trim() + (dark() ? '#d' : ''); }
  function still(box, kind) {
    var s = LS.get('bpHmPic:' + kind); if (!s || s.k !== key() || !/^data:image\//.test(s.u)) return;
    var e = document.createElement('div'); e.className = 'bp-hmap-s'; e.setAttribute('aria-hidden', 'true');
    e.style.backgroundImage = 'url(' + s.u + ')'; e.style.backgroundSize = (+s.w) + 'px ' + (+s.h) + 'px';
    (s.p || []).forEach(function (p) { var i = document.createElement('i'); i.className = 'bp-hmap-pin'; i.style.cssText = 'left:calc(50% + ' + (+p[0]) + 'px);top:calc(50% + ' + (+p[1]) + 'px)'; i.appendChild(document.createElement('span')); e.appendChild(i); });
    box.insertBefore(e, box.firstChild); box._still = e; box.classList.add('has-still');
  }
  function snap(box) {
    var map = box._map, gl = box._gl, el = box.querySelector('.bp-hmap-m'); if (!map || !gl || !el) return;
    gl.once('render', function () {
      try {
        if (box._moved) return;   /* only the view that shows every job is kept */
        var c = gl.getCanvas(), r = c.getBoundingClientRect(), b = el.getBoundingClientRect(); if (b.width < 50 || r.width < 50) return;
        var f = c.width / r.width, z = Math.min(1, 900 / b.width), o = document.createElement('canvas'); o.width = Math.round(b.width * z); o.height = Math.round(b.height * z);
        o.getContext('2d').drawImage(c, (b.left - r.left) * f, (b.top - r.top) * f, b.width * f, b.height * f, 0, 0, o.width, o.height);
        LS.set('bpHmPic:' + box._kind, { k: key(), u: o.toDataURL('image/jpeg', .6), w: Math.round(b.width), h: Math.round(b.height), p: pts(jobs()).map(function (p) { var q = map.latLngToContainerPoint([p.lat, p.lng]); return [Math.round(q.x - b.width / 2), Math.round(q.y - b.height / 2)]; }) });
      } catch (e) {}
    });
    gl.triggerRepaint();
  }
  /* the live map is on the page: the picture's pins go, and a new picture is taken when things settle */
  function settled(box) { box.classList.add('is-live'); clearTimeout(box._st); box._st = setTimeout(function () { snap(box); }, 900); }

  function draw(box) {
    var el = box.querySelector('.bp-hmap-m'); if (!el || !window.L || box._map) return;
    /* one finger or the mouse moves it, two fingers or the buttons zoom (owner, 2026-12-26: "make the map draggable and
       moveable"). The wheel still scrolls the page. A tap that isn't a drag works as before. */
    var map = L.map(el, { zoomControl: false, attributionControl: false, dragging: true, inertia: true, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: true, zoomSnap: 0.25, zoomDelta: 1, minZoom: 3, maxZoom: 18, fadeAnimation: false, zoomAnimation: false }).setView(US, 4);
    L.DomEvent.disableClickPropagation(box.querySelector('.bp-hmap-z'));
    box.querySelector('.bp-hmap-z').addEventListener('click', function (e) {
      var b = e.target.closest('button'), k = b && b.getAttribute('data-z'); if (!k) return; e.stopPropagation();
      if (k === 'fit') { box._moved = false; box.classList.remove('is-moved'); if (box._fit) box._fit(); return; }
      map.setZoom(map.getZoom() + (k === 'in' ? 1 : -1)); moved();
    });
    var moved = function () { box._moved = true; box.classList.add('is-moved'); };
    map.on('dragstart', function () { box._drag = true; moved(); });
    map.on('dragend', function () { setTimeout(function () { box._drag = false; }, 60); });
    el.addEventListener('touchstart', function (e) { if (e.touches.length > 1) { box._drag = true; moved(); } }, { passive: true });
    el.addEventListener('touchend', function (e) { if (!e.touches.length) setTimeout(function () { box._drag = false; }, 60); }, { passive: true });
    box._map = el._map = map; box._dark = dark();
    map.on('layeradd', function (e) { var gl = e.layer && e.layer.getMaplibreMap && e.layer.getMaplibreMap(); if (!gl) return; box._gl = gl; if (box._dark) night(gl); gl.on('idle', function () { if (box._gl === gl && (!box.classList.contains('is-live') || box._ps !== key())) { box._ps = key(); settled(box); } }); });
    try { bpTileLayer(map, 'street'); } catch (e) {}
    pins(box);
    box.addEventListener('click', function (e) {
      if (box._drag) return;   /* the end of a drag, not a tap */
      /* the pin under the finger opens its job; anywhere else, all of them */
      var at = map.mouseEventToContainerPoint(e), hit = null, far = emp() ? 34 : 24;
      if (e.target.closest('.bp-hmap-go')) at = L.point(-99, -99);
      pts(jobs()).forEach(function (p) { var d = map.latLngToContainerPoint([p.lat, p.lng]).distanceTo(at); if (d < far) { far = d; hit = p; } });
      if (emp()) { if (hit && window.bpCrewOpen) bpCrewOpen(hit.id); else bpNav('crewprojects'); return; }
      if (hit && window.bpProjOpen) { bpProjOpen(hit.id); return; }
      if (box.classList.contains('aj')) { if (window.bpRoutesOpen) bpRoutesOpen(); } else toJobs(); });
  }
  /* the kept map, back on the page: same tiles, only the pins catch up */
  function back(box) {
    var map = box._map; if (!map) return;
    try { map.invalidateSize(false); if (box._gl) box._gl.triggerRepaint(); } catch (e) {}
    requestAnimationFrame(function () { try { map.invalidateSize(false); } catch (e) {} pins(box); });
  }
  /* reuse the kept map for this place, or make it the first time (or after a light/dark switch) */
  function get(kind) {
    var b = KEPT[kind];
    if (b && b._map && b._dark !== dark()) { try { b._map.remove(); } catch (e) {} b = KEPT[kind] = null; }
    if (b && b._map) return { box: b, kept: true };
    b = document.createElement('section'); b.className = 'bp-hmap ' + kind; b.innerHTML = html(kind === 'aj'); b._kind = kind; try { still(b, kind); } catch (e) {}
    KEPT[kind] = b;
    return { box: b, kept: false };
  }

  function place(g, after, inside) {
    var box = g.box;
    if (inside) { after.appendChild(box); box._w = box.offsetWidth || box._w; } else after.insertAdjacentElement('afterend', box);
    if (g.kept) return back(box);
    var go = function () { if (document.contains(box)) draw(box); };
    if (window.L) return go();
    var drop = function () { if (box._still) return; box.remove(); if (!box._map) for (var k in KEPT) if (KEPT[k] === box) KEPT[k] = null; };
    if (typeof bpEnsureLeaflet !== 'function' || navigator.onLine === false) { drop(); return; }
    bpEnsureLeaflet(go);
    setTimeout(function () { if (!window.L) drop(); }, 9000);
  }

  function mount() {
    var area = document.getElementById('bpxViewArea'); if (!area) return;
    if (emp()) {
      var at = area.querySelector('.ch6 > .h6-week') || area.querySelector('.chm > .chm-hero');
      if (at && !area.querySelector('.bp-hmap') && pts(jobs()).length) place(get(at.classList.contains('h6-week') ? 'ph' : 'dk'), at);
      return;
    }
    if (crew() || !allowed()) return;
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
  /* Jobs' map waits, already drawn, out of sight: built a moment after the app opens and put back here when the
     page changes, so opening Jobs only has to slide it in */
  function park() {
    var b = KEPT.aj, x = document.getElementById('bpx'); if (!b || b.isConnected || !x) return;
    var a = document.getElementById('bpxViewArea'), p = document.getElementById('bpMapPark');
    if (!p) { p = document.createElement('div'); p.id = 'bpMapPark'; p.setAttribute('aria-hidden', 'true'); p.inert = true; x.appendChild(p); }
    var w = b._w || 0; if (!w && a) { var cs = getComputedStyle(a), ph = x.classList.contains('bp-m'); w = ph ? window.innerWidth : a.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); }
    p.style.width = Math.max(200, w) + 'px'; p.appendChild(b);
  }
  function warm() {
    if (KEPT.aj || crew() || !allowed() || navigator.onLine === false || typeof bpEnsureLeaflet !== 'function' || document.getElementById('pjkMapHost')) return;
    var g = get('aj'); park(); if (!g.box.isConnected) return;
    var go = function () { draw(g.box); }; if (window.L) go(); else bpEnsureLeaflet(go);
  }
  /* light/dark switched while it waits: draw it again in the new look */
  try { new MutationObserver(function () { var b = KEPT.aj; if (b && b._map && b._dark !== dark() && b.closest('#bpMapPark')) { try { b._map.remove(); } catch (e) {} b.remove(); KEPT.aj = null; warm(); } }).observe(document.getElementById('bpx'), { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
  var W = setInterval(function () { var x = document.getElementById('bpx'); if (!x || !x.classList.contains('open') || !document.getElementById('bpxViewArea')) return; clearInterval(W); setTimeout(function () { (window.requestIdleCallback || setTimeout)(warm, { timeout: 2500 }); }, 1500); }, 700);
  /* before the next paint, so a redrawn screen never shows without its map; Jobs' at once, in the same moment the page is drawn */
  try { new MutationObserver(function () { var h = document.getElementById('pjkMapHost'); if (h && !h.firstChild) mount(); else if (KEPT.aj && !KEPT.aj.isConnected) park(); if (!T) T = requestAnimationFrame(function () { T = 0; mount(); }); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  window.bpHomeMap = { mount: mount };
})();
