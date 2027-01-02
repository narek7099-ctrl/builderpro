/* ==================================================================
   Today's weather next to the greeting (owner, 2026-12-06: "add the weather next to the good morning").
   bpWeather.mount(hostEl, address) puts a small chip in the greeting: an icon, the temperature, the
   conditions, or "Rain likely 2 PM" when rain is coming. It asks the weather
   function (supabase/functions/weather: Census geocoder + National Weather Service, both free) and keeps
   the answer for 20 minutes on the device. With no address it offers "Show weather", which uses the
   device's location once (and remembers it).
   ================================================================== */
(function () {
  'use strict';
  var FN = 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/weather';
  var ICON = { sun: 'sunny', moon: 'clear_night', partly_day: 'partly_cloudy_day', partly_night: 'partly_cloudy_night', cloud: 'cloud', rain: 'rainy', thunderstorm: 'thunderstorm', snow: 'weather_snowy', fog: 'foggy', wind: 'air' };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var LS = { get: function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  var anon = function () { return window.BP_ANON || ''; };
  var MISS = {}, BUSY = {};
  function ask(body) {
    var key = 'bpWx:' + (body.address ? body.address.toLowerCase() : (+body.lat).toFixed(2) + ',' + (+body.lon).toFixed(2));
    var c = LS.get(key);
    if (c && Date.now() - c.at < 20 * 6e4) return Promise.resolve(c.v);
    /* an address the weather service can't place is not asked about again for a while (it was asked in a loop) */
    if (MISS[key] && Date.now() - MISS[key] < 20 * 6e4) return Promise.resolve(null);
    if (BUSY[key]) return BUSY[key];
    var h = { 'Content-Type': 'application/json' }; if (anon()) { h.apikey = anon(); h.Authorization = 'Bearer ' + anon(); }
    return BUSY[key] = fetch(FN, { method: 'POST', headers: h, body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (v) {
      delete BUSY[key];
      if (v && v.ok) LS.set(key, { at: Date.now(), v: v }); else MISS[key] = Date.now();
      return v;
    }, function (e) { delete BUSY[key]; MISS[key] = Date.now(); throw e; });
  }
  function hour(t) { var d = new Date(t); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: 'numeric' }).replace(':00', ''); }
  function chip(v) {
    var wet = v.rain >= 50 && v.rainAt;
    var cold = /rain|thunder|snow|fog|cloud|wind|moon|night/.test(v.kind);
    return '<span class="bp-wx-i"><span class="ms"' + (cold ? ' data-k="1"' : '') + '>' + (ICON[v.kind] || 'partly_cloudy_day') + '</span></span>'
      + '<b class="bp-wx-t">' + esc(v.temp) + '°</b>'
      /* 2026-12-07 (owner: "don't show high and low"): the sky and the temperature; rain only when it's coming */
      + '<span class="bp-wx-s"><span>' + esc(v.text) + '</span>' + (wet ? '<small>Rain <i>likely </i>' + esc(hour(v.rainAt)) + '</small>' : '') + '</span>';
  }
  function paint(el, body) {
    el.classList.add('busy');
    ask(body).then(function (v) {
      el.classList.remove('busy');
      /* hidden, not removed: taking it out of the page made the greeting mount a new one and ask again */
      if (!v || !v.ok) { el.style.display = 'none'; return; }
      el.innerHTML = chip(v); el.classList.add('on');
      el.title = (v.place ? v.place + ': ' : '') + v.text + (v.hi != null ? ', high ' + v.hi + '°, low ' + v.lo + '°' : '') + (v.rain ? ', ' + v.rain + '% chance of rain' : '');
      if (v.rain >= 50) el.classList.add('wet');
    }).catch(function () { el.classList.remove('busy'); el.style.display = 'none'; });
  }
  /* the computer's dashboard greeting (portal/dash.js topline): a chip beside the date, in line */
  function deskMount() {
    var g = document.querySelector('#bpxViewArea .db-top > div:first-child'); if (!g || g.querySelector('.bp-wx')) return;
    var co = (window.bpSettingsGet && bpSettingsGet().company) || {};
    g.classList.add('bp-wx-inline'); window.bpWeather.mount(g, co.address || co.serviceArea || '');
  }
  /* the crew's computer home (portal/crewapp.js): the weather where their first job is */
  function crewMount() {
    var g = document.querySelector('#bpxViewArea .chm-hero > div:last-child'); if (!g || g.querySelector('.bp-wx')) return;
    var j = ((window.bpCrewProjectsList && bpCrewProjectsList()) || [])[0] || {};
    g.classList.add('bp-wx-inline', 'crew'); window.bpWeather.mount(g, j.addr || '');
  }
  try { new MutationObserver(function () { deskMount(); crewMount(); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  window.bpWeather = {
    /* host: the greeting header; address: the business (or job) address, if there is one */
    mount: function (host, address) {
      if (!host || host.querySelector('.bp-wx')) return;
      var el = document.createElement('button'); el.type = 'button'; el.className = 'bp-wx';
      el.setAttribute('aria-label', 'Today’s weather');
      /* next to the date, in the same line (owner, 2026-12-07: "just put the weather next to the date
         without any background holder"): the phone greeting's date is its first <small> */
      var wh = host.classList.contains('h6-wh') ? host.querySelector(':scope > span') : null;
      if (wh) { wh.insertAdjacentElement('afterend', el); host.classList.add('bp-wx-host'); }
      var dt = wh ? null : host.querySelector(':scope > small');
      if (dt && !host.classList.contains('bp-wx-inline')) {
        var line = document.createElement('div'); line.className = 'bp-wx-line';
        host.insertBefore(line, dt); line.appendChild(dt); line.appendChild(el);
      } else if (!wh) host.appendChild(el);
      host.classList.add('bp-wx-host');
      var here = LS.get('bpWxHere'), a = String(address || '').trim();
      if (a.length >= 3) return paint(el, { address: a });
      if (here) return paint(el, here);
      /* no address on file: one tap uses where the phone is */
      el.classList.add('ask'); el.innerHTML = '<span class="bp-wx-i"><span class="ms">partly_cloudy_day</span></span><span class="bp-wx-s"><span>Weather</span><small>Tap to show</small></span>';
      el.onclick = function () {
        if (!navigator.geolocation) return;
        el.classList.add('busy');
        navigator.geolocation.getCurrentPosition(function (p) {
          var pt = { lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100 };
          LS.set('bpWxHere', pt); el.onclick = null; el.classList.remove('ask'); paint(el, pt);
        }, function () { el.classList.remove('busy'); el.querySelector('small').textContent = 'Location is off'; }, { timeout: 10000, maximumAge: 36e5 });
      };
    }
  };
})();
