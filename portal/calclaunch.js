/* ==================================================================
   Settings → Calculators, as a launcher (2026-11-29).

   The page used to open straight into the live quote calculator, a big
   iframe the contractor had to scroll past to find anything. Now it opens
   on three cards, one per tool their trade gets (quote calculator,
   health check, damage check): what it is, what the homeowner sees first,
   how many leads it brought in over the last 30 days, and an Open button.
   Open loads that calculator (the same published page a homeowner gets)
   with the Restart / Edit prices & look buttons and the "Get it" panel
   beside it, and a back button to the cards.

   Replaces bpCalculator() from app.html and bpCalcTool() (the old tab
   switcher); the preview, embed code, QR and share links still come from
   bpCalcFrameReload() (app.html) and portal/tools-share.js.
   ================================================================== */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NAME = { quote: 'Quote calculator', health: 'Health check', damage: 'Damage check' };
  var BTN = { quote: 'Open calculator', health: 'Open health check', damage: 'Open damage check' };
  var STEP = { quote: 'Step 1 · Your ZIP code', health: 'Question 1 of 6', damage: 'Add a photo' };
  var ICO = { quote: 'calculate', health: 'monitor_heart', damage: 'photo_camera' };

  function trade() {
    var c = window.bpCalcAssigned ? bpCalcAssigned() : 'roofing', n = c;
    try { (window.BP_CALC_IDS || []).forEach(function (p) { if (p[0] === c) n = p[1]; }); } catch (e) {}
    return { id: c, name: n };
  }
  function color() {
    var h = '#006fff';
    try { var t = bpCzThemeGet('calc') || {}; if (/^#[0-9a-f]{6}$/i.test(t.primary || '')) h = t.primary; } catch (e) {}
    return h;
  }
  function tools() { return (window.BP_CALC_TOOLS || [{ id: 'quote' }, { id: 'health' }, { id: 'damage' }]).map(function (t) { return t.id; }); }
  function sub(id) { var t = (window.BP_CALC_TOOLS || []).filter(function (x) { return x.id === id; })[0]; return t ? t.s : ''; }

  /* ---------- the cards ---------- */
  function home(area) {
    var tr = trade(), c = color();
    area.innerHTML = '<div class="cq">'
      + '<div class="cq-hd"><div class="cq-hd-t"><h2>Your calculators</h2>'
      + '<p>Homeowners use these on your website to price a job, and each one who does lands in Leads. Set up for <b>' + esc(tr.name) + '</b>, from the trade in Business profile.</p></div>'
      + '<button type="button" class="cq-btn alt" onclick="bpCustomize(\'calc\')"><span class="ms">tune</span>Edit prices &amp; look</button></div>'
      + '<div class="cq-grid">' + tools().map(function (id) {
        var cp = window.bpToolCopy ? bpToolCopy(id, tr.id) : { h: NAME[id] };
        return '<article class="cq-card" data-cl="' + id + '">'
          + '<button type="button" class="cq-shot" style="--cq:' + c + '" onclick="bpCalcLaunch(\'' + id + '\')" aria-label="' + esc(BTN[id]) + '">'
          + '<span class="cq-scr"><span class="cq-chip">' + esc(STEP[id]) + '</span><span class="cq-bar"><i></i></span>'
          + '<span class="cq-h">' + esc(cp.h) + '</span><span class="cq-in"></span><span class="cq-go">Continue</span></span>'
          + '<span class="cq-play"><span class="ms">play_arrow</span></span></button>'
          + '<div class="cq-body"><div class="cq-t"><span class="cq-ic ms">' + ICO[id] + '</span><div><b>' + NAME[id] + '</b><small>' + esc(sub(id)) + '</small></div></div>'
          + '<div class="cq-n" id="cq-n-' + id + '" hidden></div>'
          + '<div class="cq-acts"><button type="button" class="cq-btn" onclick="bpCalcLaunch(\'' + id + '\')">' + BTN[id] + '</button>'
          + '<button type="button" class="cq-btn alt" onclick="bpCalcLaunch(\'' + id + '\',1)"><span class="ms">ios_share</span>Share</button></div></div>'
          + '</article>';
      }).join('') + '</div></div>';
    counts();
  }

  /* leads each tool brought in over the last 30 days (the owner's rows, by RLS) */
  function counts() {
    if (!(window.BP_LIVE && window.BP_SB)) return;
    var since = new Date(Date.now() - 30 * 864e5).toISOString();
    var put = function (id, n) {
      var el = document.getElementById('cq-n-' + id); if (!el || n == null) return;
      el.hidden = false; el.innerHTML = n ? '<b>' + n + '</b> lead' + (n === 1 ? '' : 's') + ' in the last 30 days' : 'No leads in the last 30 days yet';
      el.classList.toggle('on', !!n);
    };
    var cnt = function (q) { return Promise.resolve(q).then(function (r) { return r && !r.error ? (r.count || 0) : null; }, function () { return null; }); };
    try {
      cnt(BP_SB.from('lead_log').select('created_at', { count: 'exact', head: true }).gte('created_at', since)
        .or('source.ilike.%calc%,source.ilike.%estimat%,source.ilike.%quote%')).then(function (n) { put('quote', n); });
      cnt(BP_SB.from('roof_checks').select('created_at', { count: 'exact', head: true }).gte('created_at', since).like('calc_id', 'health:%')).then(function (n) { put('health', n); });
      cnt(BP_SB.from('roof_checks').select('created_at', { count: 'exact', head: true }).gte('created_at', since).like('calc_id', 'damage:%')).then(function (n) { put('damage', n); });
    } catch (e) {}
  }

  /* ---------- one calculator, loaded ---------- */
  function run(area, id, share) {
    var tr = trade();
    area.innerHTML = '<div class="cq cq-on">'
      + '<div class="cq-runbar"><button type="button" class="cq-back" onclick="bpCalcHome()"><span class="ms">arrow_back</span><span>All calculators</span></button>'
      + '<div class="cq-runt"><span class="cq-ic ms">' + ICO[id] + '</span><div><b>' + NAME[id] + '</b><small>' + esc(tr.name) + ' · what homeowners see</small></div></div>'
      + '<div class="cq-runacts"><button type="button" class="cq-btn alt" onclick="bpCalcFrameReload();bpCalcWatch()"><span class="ms">restart_alt</span>Restart</button>'
      + '<button type="button" class="cq-btn alt" onclick="bpCustomize(\'calc\')"><span class="ms">tune</span>Edit prices &amp; look</button></div></div>'
      + '<div class="bpt-layout"><div class="cq-stage"><div id="bpCalcPreviewBox" class="bpx-calc-frame"></div>'
      + '<div class="cq-load" aria-live="polite"><span class="cq-spin"></span>Loading your ' + NAME[id].toLowerCase() + '…</div></div>'
      + (window.bpToolGetHtml ? bpToolGetHtml(id) : '') + '</div></div>';
    if (window.bpCalcFrameReload) bpCalcFrameReload();
    if (window.bpEmbedFill) bpEmbedFill();
    bpCalcWatch();
    /* start at the top: the page, and whichever box around the view scrolls */
    try { window.scrollTo(0, 0); for (var el = area; el; el = el.parentElement) if (el.scrollTop) el.scrollTop = 0; } catch (e) {}
    if (share) setTimeout(function () { var g = document.querySelector('.bpt-get'); if (g) { g.classList.add('cq-flash'); g.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 120);
  }
  /* fade the calculator in once its page has loaded */
  window.bpCalcWatch = function () {
    var stage = document.querySelector('.cq-stage'); if (!stage) return;
    stage.classList.remove('ready');
    var tries = 0, t = setInterval(function () {
      var f = stage.querySelector('iframe');
      if (f || ++tries > 40) {
        clearInterval(t);
        if (!f) { stage.classList.add('ready'); return; }
        var done = function () { stage.classList.add('ready'); };
        f.addEventListener('load', done, { once: true });
        setTimeout(done, 8000);
      }
    }, 50);
  };

  window.bpCalculator = function () {
    var area = document.getElementById('bpxViewArea'); if (!area) return;
    var cid = window.bpCalcAssigned ? bpCalcAssigned() : 'roofing'; window._bpCalcCur = cid;
    var id = window._bpCalcRun;
    if (id) { window._bpCalcTool = id; run(area, id, window._bpCalcShare); window._bpCalcShare = 0; }
    else home(area);
  };
  window.bpCalcLaunch = function (id, share) {
    window._bpCalcRun = NAME[id] ? id : 'quote'; window._bpCalcShare = share ? 1 : 0;
    window.bpCalculator();
  };
  window.bpCalcHome = function () { window._bpCalcRun = null; window.bpCalculator(); };
  window.bpCalcTool = function (t) { window.bpCalcLaunch(t); };

  /* arriving at the page from anywhere else starts on the cards; coming back from
     Edit prices & look returns to the calculator that was open */
  var hook = function () {
    var nav = window.bpNav; if (typeof nav !== 'function' || nav._cl) return false;
    var w = function (v) {
      if (v === 'calculator' && window._bpCurView !== 'calculator' && window._bpCurView !== 'customize') window._bpCalcRun = null;
      return nav.apply(this, arguments);
    };
    w._cl = 1; for (var k in nav) if (Object.prototype.hasOwnProperty.call(nav, k) && !(k in w)) w[k] = nav[k];
    window.bpNav = w; return true;
  };
  if (!hook()) document.addEventListener('DOMContentLoaded', hook);
})();
