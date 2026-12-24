/* Settings > Find a Pro profile: the project portfolio (owner, 2026-12-24: "make it like Fiverr with a project
   portfolio and steps to make their appearance better"). Each project: photos, a title, what was done, where, what
   it cost and how long it took. Kept in client_settings company.projects; the database copies the ones with a photo
   to the public listing (bp_dir_projects), so there is never an empty box. Saving a project saves right away. */
(function () {
  'use strict';
  var esc = window.bpEsc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (id) { return document.getElementById(id); }, L = function () { return window.BPPROJ || (window.BPPROJ = []); };
  var COST = ['', 'Under $1,000', '$1,000 to $5,000', '$5,000 to $15,000', '$15,000 to $50,000', '$50,000 to $100,000', 'Over $100,000'];
  var TIME = ['', '1 day', '2 to 3 days', '1 week', '2 to 4 weeks', '1 to 3 months', 'Over 3 months'];
  var E = null, MAXP = 12, MAXI = 8;

  function draw() {
    var h = $('pf-host'); if (!h) return; var a = L();
    h.className = 'pf';
    h.innerHTML = '<div class="pf-h"><div><b>Your projects</b><span>' + (a.length ? a.length + ' of ' + MAXP + '. The first one is the first homeowners see.' : 'Show the work you’re proud of. Three good ones is a strong start.') + '</span></div>' + (a.length && a.length < MAXP ? '<button type="button" class="bpx-btn" data-pf="new">Add project</button>' : '') + '</div>'
      + (a.length ? '<div class="pf-g">' + a.map(function (x, i) { var n = (x.photos || []).length; return '<div class="pf-c"><button type="button" class="pf-o" data-pf="edit" data-i="' + i + '" aria-label="Edit ' + esc(x.title) + '">' + (n ? '<span class="pf-p"><img src="' + esc(x.photos[0]) + '" alt=""><i>' + n + (n === 1 ? ' photo' : ' photos') + '</i></span>' : '<span class="pf-no"><span class="ms">add_a_photo</span>Add a photo to show this one</span>')
        + '<b>' + esc(x.title) + '</b><small>' + esc([x.city, x.cost || x.year].filter(Boolean).join(' · ') || 'Add where and what it cost') + '</small></button>' + (i ? '<button type="button" class="pf-m" data-pf="up" data-i="' + i + '" aria-label="Move ' + esc(x.title) + ' earlier"><span class="ms">arrow_back</span></button>' : '') + '</div>'; }).join('') + '</div>'
        : '<button type="button" class="pf-add" data-pf="new"><span class="ms">add_photo_alternate</span><b>Add your first project</b><span>A few photos and a sentence. It takes two minutes.</span></button>');
  }
  function save(msg) { draw(); if (window.bpListPreview) bpListPreview.draw(); if (window.bpSettingsSave) bpSettingsSave(); if (msg && window.bpToast) bpToast(msg); }

  /* the editor */
  function sel(id, list, v) { return '<select id="' + id + '">' + (v && list.indexOf(v) < 0 ? list.concat(v) : list).map(function (o) { return '<option value="' + esc(o) + '"' + (o === (v || '') ? ' selected' : '') + '>' + (esc(o) || 'Don’t show') + '</option>'; }).join('') + '</select>'; }
  function pics() {
    return E.x.photos.map(function (u, i) { return '<div class="st-ph"><img src="' + esc(u) + '" alt="">' + (i ? '' : '<em>Cover</em>') + '<div class="st-ph-a">' + (i ? '<button type="button" data-pf="cover" data-i="' + i + '" aria-label="Make this the cover"><span class="ms">star</span></button>' : '') + '<button type="button" data-pf="nopic" data-i="' + i + '" aria-label="Take this photo off"><span class="ms">close</span></button></div></div>'; }).join('')
      + (E.x.photos.length < MAXI ? '<label class="st-ph-add"><input type="file" accept="image/*" multiple id="pf-file" hidden><span class="ms">add_photo_alternate</span><span>Add photos</span></label>' : '');
  }
  function open(i) {
    var o = i == null ? {} : L()[i] || {}; E = { i: i, x: JSON.parse(JSON.stringify(o)), up: 0 }; E.x.photos = (E.x.photos || []).slice(0, MAXI);
    var fd = function (id, l, c) { return '<label class="pf-f" for="' + id + '"><span>' + l + '</span>' + c + '</label>'; }, v = function (k) { return esc(o[k] || ''); };
    var yr = new Date().getFullYear(), ys = ['']; for (var y = yr; y > yr - 15; y--) ys.push(String(y));
    bpModal('<div class="pf-e"><h3>' + (i == null ? 'Add a project' : 'Edit project') + '</h3><div class="st-photos" id="pf-pics">' + pics() + '</div><p class="st-hint" id="pf-pm" aria-live="polite">Before and after shots work best. Leave out faces, house numbers and plates.</p>'
      + fd('pf-title', 'What was the project?', '<input id="pf-title" maxlength="80" value="' + v('title') + '" placeholder="Full roof replacement">')
      + fd('pf-about', 'What did you do?', '<textarea id="pf-about" rows="4" maxlength="600" placeholder="Took off two old layers, fixed the decking and put on 30-year shingles.">' + v('about') + '</textarea>')
      + '<div class="pf-2">' + fd('pf-svc', 'Type of work', '<input id="pf-svc" maxlength="60" value="' + v('service') + '" placeholder="Roof replacement">') + fd('pf-city', 'City', '<input id="pf-city" maxlength="60" value="' + v('city') + '" placeholder="Burbank, CA">')
      + fd('pf-cost', 'Project cost', sel('pf-cost', COST, o.cost)) + fd('pf-time', 'How long it took', sel('pf-time', TIME, o.time)) + fd('pf-year', 'Year finished', sel('pf-year', ys, o.year)) + '</div>'
      + '<div class="bpx-msg" id="pf-err" role="alert"></div><div class="pf-x">' + (i == null ? '' : '<button type="button" class="bpx-btn ghost pf-del" data-pf="del">Take it off</button>') + '<button type="button" class="bpx-btn ghost" onclick="bpCloseModal()">Cancel</button><button type="button" class="bpx-btn" data-pf="save">Save project</button></div></div>');
  }
  function repic() { var g = $('pf-pics'); if (g) g.innerHTML = pics(); }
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
    var g = function (id) { var e = $(id); return e ? e.value.trim() : ''; }, err = $('pf-err'), t = g('pf-title');
    var bad = E.up ? 'Your photos are still uploading.' : !t ? 'Give the project a name.' : '';
    if (bad) { err.textContent = bad; if (!t) $('pf-title').focus(); return; }
    var x = { id: E.x.id || Date.now().toString(36), title: t, about: g('pf-about'), service: g('pf-svc'), city: g('pf-city'), cost: g('pf-cost'), time: g('pf-time'), year: g('pf-year'), photos: E.x.photos };
    if (E.i == null) L().push(x); else L()[E.i] = x;
    bpCloseModal(); save(x.photos.length ? 'Project saved' : 'Saved. Add a photo and homeowners will see it');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-pf]'); if (!b) return;
    var k = b.getAttribute('data-pf'), i = +b.getAttribute('data-i');
    if (k === 'new') open(null); else if (k === 'edit') open(i); else if (k === 'save') keep();
    else if (k === 'up') { var a = L(); a.splice(i - 1, 0, a.splice(i, 1)[0]); save(); }
    else if (k === 'nopic') { E.x.photos.splice(i, 1); repic(); }
    else if (k === 'cover') { E.x.photos.unshift(E.x.photos.splice(i, 1)[0]); repic(); }
    else if (k === 'del') { var at = E.i, old = L().splice(at, 1)[0]; bpCloseModal(); save(); if (window.bpUndo) bpUndo('Took “' + old.title.slice(0, 40) + '” off your profile.', function () {}, function () { L().splice(at, 0, old); save(); }); }
  });
  document.addEventListener('change', function (e) { if (e.target && e.target.id === 'pf-file') add(e.target); });
  window.bpPortfolio = { draw: draw, open: open };
  var T = 0;
  try { new MutationObserver(function () { if (!T) T = requestAnimationFrame(function () { T = 0; var h = $('pf-host'); if (h && !h.firstChild) draw(); }); }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
})();
