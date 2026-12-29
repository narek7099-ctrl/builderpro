/* Settings > Find a Pro profile: the project portfolio (owner, 2026-12-24: "make it like Fiverr with a project
   portfolio and steps to make their appearance better"). Each project: photos, a title, what was done, where, what
   it cost and how long it took. Kept in client_settings company.projects; the database copies the ones with a photo
   to the public listing (bp_dir_projects), so there is never an empty box. Saving a project saves right away.
   Step by step since the second pass the same day; the page around it is portal/prolist.js. */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (id) { return document.getElementById(id); }, L = function () { return window.BPPROJ || (window.BPPROJ = []); };
  var COST = ['', 'Under $1,000', '$1,000 to $5,000', '$5,000 to $15,000', '$15,000 to $50,000', '$50,000 to $100,000', 'Over $100,000'];
  var TIME = ['', '1 day', '2 to 3 days', '1 week', '2 to 4 weeks', '1 to 3 months', 'Over 3 months'];
  var E = null, DR = null, MAXP = 5, MAXI = 5;   /* five latest projects, up to five photos each (owner, 2026-12-29) */
  var ST = [['Photos', 'Add 4 or 5 photos of the finished job', 'Before and after shots work best. Leave out faces, house numbers and plates.'],
    ['Name', 'What was the job?', 'Name it the way a homeowner would.'],
    ['Story', 'What did you do?', 'Two or three sentences is plenty.'],
    ['Details', 'A few details', 'All optional. They help homeowners picture their own job.']];

  function draw() {
    var h = $('pf-host'); if (!h) return; var a = L(), miss = Math.max(0, 3 - a.length);
    h.className = 'pf';
    h.innerHTML = '<div class="pf-g">' + a.map(function (x, i) { var n = (x.photos || []).length; return '<div class="pf-c"><button type="button" class="pf-o" data-pf="edit" data-i="' + i + '" aria-label="Edit ' + esc(x.title) + '">' + (n ? '<span class="pf-p"><img src="' + esc(window.bpPic ? bpPic(x.photos[0]) : x.photos[0]) + '" alt="" decoding="async"><i>' + n + (n === 1 ? ' photo' : ' photos') + '</i></span>' : '<span class="pf-no"><span class="ms">add_a_photo</span>Add a photo to show this one</span>')
        + '<b>' + esc(x.title) + '</b><small>' + esc([x.city, x.cost || x.year].filter(Boolean).join(' · ') || 'Add where and what it cost') + '</small></button>' + (i ? '<button type="button" class="pf-m" data-pf="up" data-i="' + i + '" aria-label="Move ' + esc(x.title) + ' earlier"><span class="ms">arrow_back</span></button>' : '') + '</div>'; }).join('')
      + (a.length < MAXP ? '<button type="button" class="pf-add" data-pf="new"><span class="ms">add</span><b>' + (DR ? 'Finish your project' : a.length ? 'Add another project' : 'Add your first project') + '</b><span>' + (DR ? 'Pick up where you left off.' : miss && a.length ? miss + ' more for a strong start' : a.length ? a.length + ' of ' + MAXP + ' added' : 'Four short steps, about two minutes') + '</span></button>' : '') + '</div>'
      + (a.length > 1 ? '<p class="pf-tip">The first project shows first. Use the arrow to move one earlier.</p>' : '');
  }
  function save(msg) { draw(); if (window.bpPro) { bpPro.sync(true); bpPro.save(); } else if (window.bpSettingsSave) bpSettingsSave(); if (msg && window.bpToast) bpToast(msg); }

  /* one project, in four steps: photos, name, story, details. A new one that gets closed halfway is kept (DR). */
  function pics() {
    var n = E.x.photos.length;
    return E.x.photos.map(function (u, i) { return '<div class="st-ph"><img src="' + esc(window.bpPic ? bpPic(u) : u) + '" alt="" decoding="async">' + (i ? '' : '<em>Cover</em>') + '<div class="st-ph-a">' + (i ? '<button type="button" data-pf="cover" data-i="' + i + '" aria-label="Make this the cover"><span class="ms">star</span></button>' : '') + '<button type="button" data-pf="nopic" data-i="' + i + '" aria-label="Take this photo off"><span class="ms">close</span></button></div></div>'; }).join('')
      + (n < MAXI ? '<label class="st-ph-add' + (n ? '' : ' big') + '"><input type="file" accept="image/*" multiple id="pf-file" class="sr"><span class="ms">add_photo_alternate</span><span>' + (n ? 'Add more' : 'Choose photos') + '</span></label>' : '');
  }
  function pick(k, label, list) {
    var v = E.x[k] || ''; if (v && list.indexOf(v) < 0) list = list.concat(v);
    return '<div class="pf-f" role="group" aria-label="' + label + '"><span>' + label + '</span><div class="pf-pick">' + list.map(function (o) { return '<button type="button" data-pf="pick" data-k="' + k + '" data-v="' + esc(o) + '" aria-pressed="' + (o === v) + '">' + esc(o) + '</button>'; }).join('') + '</div></div>';
  }
  function cityOf() { var d = window.bpListPreview ? bpListPreview.data() : {}; return d.city ? d.city + (d.state ? ', ' + d.state : '') : ''; }
  function body() {
    var x = E.x, v = function (k) { return esc(x[k] || ''); }, box = function (k, l, c) { return '<label class="pf-f" for="pf-' + k + '"><span>' + l + '</span>' + c + '</label>'; };
    if (E.s === 0) return '<div class="st-photos" id="pf-pics">' + pics() + '</div>';
    if (E.s === 1) {
      var sv = (window.bpListPreview ? bpListPreview.data().services : []).filter(function (s) { return s !== x.service; }).slice(0, 6);
      return box('title', 'Project name', '<input id="pf-title" data-k="title" maxlength="80" value="' + v('title') + '" placeholder="Full roof replacement">')
        + box('service', 'Type of work', '<input id="pf-service" data-k="service" maxlength="60" value="' + v('service') + '" placeholder="Roof replacement">')
        + (sv.length ? '<div class="pf-pick">' + sv.map(function (s) { return '<button type="button" data-pf="fill" data-k="service" data-v="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') + '</div>' : '');
    }
    if (E.s === 2) return box('about', 'The story', '<textarea id="pf-about" data-k="about" rows="7" maxlength="600" placeholder="The old roof had two layers and was leaking by the chimney. We took both off, fixed the decking and put on 30-year shingles. No leaks through the winter.">' + v('about') + '</textarea>')
      + '<ul class="pl-tips"><li>What was wrong, or what did they want?</li><li>What did you do about it?</li><li>How did it turn out?</li></ul>';
    var yr = new Date().getFullYear(), c = cityOf();
    return box('city', 'City', '<input id="pf-city" data-k="city" maxlength="60" value="' + v('city') + '" placeholder="Burbank, CA">') + (c && !x.city ? '<div class="pf-pick"><button type="button" data-pf="fill" data-k="city" data-v="' + esc(c) + '">' + esc(c) + '</button></div>' : '')
      + pick('cost', 'What it cost', COST.slice(1)) + pick('time', 'How long it took', TIME.slice(1)) + pick('year', 'Year finished', [0, 1, 2, 3, 4].map(function (n) { return String(yr - n); }));
  }
  function paint(first) {
    var h = $('pf-e'); if (!h) return; var t = ST[E.s], edit = E.i != null, last = E.s === ST.length - 1;
    h.innerHTML = '<div class="pl-bar-t"><span><b>' + (edit ? 'Edit project' : 'New project') + '</b><em>' + (E.s + 1) + ' of ' + ST.length + '</em></span><button type="button" class="pl-x" data-pf="close">Close</button></div>'
      + '<ol class="pl-seg">' + ST.map(function (y, i) { return '<li><button type="button" data-pf="to" data-i="' + i + '" class="' + (i === E.s ? 'on' : i < E.s || edit ? 'ok' : '') + '"' + (i === E.s ? ' aria-current="step"' : '') + '><i></i><span>' + y[0] + '</span></button></li>'; }).join('') + '</ol>'
      + '<div class="pf-s pl-rise"><h3 tabindex="-1">' + t[1] + '</h3><p class="pl-lead" id="pf-pm" aria-live="polite">' + t[2] + '</p>' + body() + '<div class="bpx-msg" id="pf-err" role="alert"></div></div>'
      + '<div class="pf-x">' + (edit ? '<button type="button" class="bpx-btn ghost pf-del" data-pf="del">Take it off</button>' : E.s ? '<button type="button" class="bpx-btn ghost pf-del" data-pf="prev">Back</button>' : '<span class="pf-del"></span>')
      + (edit && !last ? '<button type="button" class="bpx-btn ghost" data-pf="nxt">Next</button>' : '') + '<button type="button" class="bpx-btn" data-pf="' + (edit || last ? 'save' : 'nxt') + '" id="pf-go">' + (edit || last ? 'Save project' : label()) + '</button></div>';
    var c = h.closest('.bpx-modalcard'); if (c) c.scrollTop = 0;
    if (!first) { var f = h.querySelector('h3'); try { f.focus({ preventScroll: true }); } catch (e) {} }
  }
  function label() { return (E.s === 0 && !E.x.photos.length) || (E.s === 2 && !E.x.about) ? 'Skip for now' : 'Continue'; }
  function relabel() { var b = $('pf-go'); if (b && b.getAttribute('data-pf') === 'nxt') b.textContent = label(); }
  function to(i) {
    if (i > 1 && !(E.x.title || '').trim()) { if (E.s !== 1) { E.s = 1; paint(); } $('pf-err').textContent = 'Give the project a name.'; $('pf-title').focus(); return; }
    E.s = i; paint();
  }
  function open(i) {
    var o = i == null ? {} : L()[i] || {};
    if (i == null && DR) E = DR; else { E = { i: i, s: 0, x: JSON.parse(JSON.stringify(o)), up: 0 }; E.x.photos = (E.x.photos || []).slice(0, MAXI); if (i == null) DR = E; }
    bpModal('<div class="pf-e" id="pf-e"></div>'); paint(true);
  }
  function repic() { var g = $('pf-pics'); if (g) g.innerHTML = pics(); relabel(); }
  function pm(t, bad) { var m = $('pf-pm'); if (m) { m.textContent = t; m.style.color = bad ? '#B54A3C' : ''; } }
  async function add(inp) {
    var ed = E, fs = [].slice.call(inp.files || []).filter(function (f) { return /^image\//.test(f.type); }).slice(0, MAXI - ed.x.photos.length); if (!fs.length) return;
    var u = await bpSetUser(); if (!u) return pm('Sign in to add photos.', true);
    var ok = 0; ed.up++;
    for (var i = 0; i < fs.length; i++) {
      pm('Uploading ' + (i + 1) + ' of ' + fs.length + '…');
      try {
        var blob = await bpImgShrink(fs[i], 1600), path = u.id + '/listing/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.jpg';
        var up = await bpSetSB.storage.from('client-logos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }); if (up.error) throw up.error;
        var pub = bpSetSB.storage.from('client-logos').getPublicUrl(path); if (pub.data && pub.data.publicUrl) { ed.x.photos.push(pub.data.publicUrl); ok++; if (E === ed) repic(); }
      } catch (e) {}
    }
    ed.up--;
    if (E === ed) pm(ok === fs.length ? ok + (ok === 1 ? ' photo' : ' photos') + ' added.' : (ok ? ok + ' added, ' + (fs.length - ok) : 'Those photos') + ' couldn’t be uploaded. Try a JPG or PNG.', ok !== fs.length);
  }
  function keep() {
    var t = (E.x.title || '').trim(); if (E.up) { $('pf-err').textContent = 'Your photos are still uploading.'; return; }
    if (!t) return to(2);
    var g = function (k) { return String(E.x[k] || '').trim(); };
    var x = { id: E.x.id || Date.now().toString(36), title: t, about: g('about'), service: g('service'), city: g('city'), cost: g('cost'), time: g('time'), year: g('year'), photos: E.x.photos };
    if (E.i == null) { L().push(x); DR = null; } else L()[E.i] = x;
    bpCloseModal(); save(x.photos.length ? 'Project saved' : 'Saved. Add a photo and homeowners will see it');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-pf]'); if (!b) return;
    var k = b.getAttribute('data-pf'), i = +b.getAttribute('data-i'), f = b.getAttribute('data-k'), v = b.getAttribute('data-v');
    if (k === 'new') open(null); else if (k === 'edit') open(i); else if (k === 'save') keep();
    else if (k === 'nxt') to(E.s + 1); else if (k === 'prev') to(E.s - 1); else if (k === 'to') to(i);
    else if (k === 'close') { bpCloseModal(); draw(); }
    else if (k === 'fill') { E.x[f] = v; var inp = $('pf-' + f); if (inp) { inp.value = v; inp.focus(); } }
    else if (k === 'pick') { E.x[f] = E.x[f] === v ? '' : v; b.parentNode.querySelectorAll('button').forEach(function (y) { y.setAttribute('aria-pressed', y.getAttribute('data-v') === E.x[f]); }); }
    else if (k === 'up') { var a = L(); a.splice(i - 1, 0, a.splice(i, 1)[0]); save(); }
    else if (k === 'nopic') { E.x.photos.splice(i, 1); repic(); }
    else if (k === 'cover') { E.x.photos.unshift(E.x.photos.splice(i, 1)[0]); repic(); }
    else if (k === 'del') { var at = E.i, old = L().splice(at, 1)[0]; bpCloseModal(); save(); if (window.bpUndo) bpUndo('Took “' + old.title.slice(0, 40) + '” off your profile.', function () {}, function () { L().splice(at, 0, old); save(); }); }
  });
  document.addEventListener('input', function (e) { var k = E && e.target && e.target.closest && e.target.closest('#pf-e') && e.target.getAttribute('data-k'); if (k) { E.x[k] = e.target.value; var m = $('pf-err'); if (m) m.textContent = ''; relabel(); } });
  document.addEventListener('change', function (e) { if (e.target && e.target.id === 'pf-file') add(e.target); });
  window.bpPortfolio = { draw: draw, open: open };
  var T = 0;
  try { new MutationObserver(function () { if (!T) T = requestAnimationFrame(function () { T = 0; var h = $('pf-host'); if (h && !h.firstChild) draw(); }); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
})();
