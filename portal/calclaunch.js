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
    var h = '#16C79A';
    try { var t = bpCzThemeGet('calc') || {}; if (/^#[0-9a-f]{6}$/i.test(t.primary || '')) h = t.primary; } catch (e) {}
    return h;
  }
  function tools() { return (window.BP_CALC_TOOLS || [{ id: 'quote' }, { id: 'health' }, { id: 'damage' }]).map(function (t) { return t.id; }); }
  function sub(id) { var t = (window.BP_CALC_TOOLS || []).filter(function (x) { return x.id === id; })[0]; return t ? t.s : ''; }

  /* ---------- the list (2026-12-03: "neat and simple to understand, so they can click and open") ----------
     One row per calculator: what it is in plain words, the leads it brought in, Open and Share.
     The whole row opens it. Its styles come with it (style() below), so the page can't show
     up unstyled next to an older stylesheet. */
  var WHAT = {
    quote: 'Homeowners answer a few questions and see a price range in about a minute.',
    health: 'Six quick questions give the homeowner a score and what to fix first.',
    damage: 'The homeowner adds a photo and gets a damage report.'
  };
  function style() {
    if (document.getElementById('clStyle')) return;
    var st = document.createElement('style'); st.id = 'clStyle';
    st.textContent = [
      '#bpx .cl{max-width:980px;animation:cqIn .25s ease both}',
      '#bpx .cl-hd{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin:2px 0 16px}',
      '#bpx .cl-hd h2{margin:0 0 4px;font-size:18px;line-height:1.25;font-weight:700;letter-spacing:-.015em;color:var(--ink,#1F2125)}',
      '#bpx .cl-hd p{margin:0;max-width:560px;font-size:13.5px;line-height:1.5;color:var(--grey,#5b6678)}',
      '#bpx .cl-edit{display:inline-flex;align-items:center;gap:6px;flex:none;height:36px;margin:0;padding:0 14px;border:1px solid var(--line,#E0E5EB);border-radius:8px;background:var(--card,#fff);color:var(--ink,#1F2125);font:600 13px/1 var(--sans,inherit);cursor:pointer;white-space:nowrap}',
      '#bpx .cl-edit:hover{border-color:#16C79A}#bpx .cl-edit .ms{font-size:17px;color:var(--grey,#5b6678)}',
      '#bpx .cl-list{display:flex;flex-direction:column;gap:10px}',
      '#bpx .cl-row{display:flex;align-items:center;gap:16px;margin:0;padding:16px 18px;border:1px solid var(--line,#E0E5EB);border-radius:12px;background:var(--card,#fff);cursor:pointer;text-align:left;transition:border-color .15s,box-shadow .15s}',
      '#bpx .cl-row:hover{border-color:#AFECDC;box-shadow:0 6px 18px -10px rgba(29,31,35,.25)}',
      '#bpx .cl-row:focus-visible{outline:2px solid #16C79A;outline-offset:2px}',
      '#bpx #bpxViewArea .cl-ic{display:grid !important;place-items:center !important;flex:none;width:44px !important;height:44px !important;line-height:1 !important;border-radius:10px;background:#F1F3F6;color:#0F8A6C !important;font-size:22px !important;text-align:center}',
      '#bpx .cl-txt{flex:1;min-width:0}',
      '#bpx .cl-txt b{display:block;font:650 15px/1.3 var(--sans,inherit);color:var(--ink,#1F2125)}',
      '#bpx .cl-txt span{display:block;margin-top:2px;font-size:13px;line-height:1.45;color:var(--grey,#5b6678)}',
      '#bpx .cl-n{display:inline-flex;align-items:center;gap:5px;margin-top:8px;font-size:12px;color:var(--grey,#5b6678)}',
      '#bpx .cl-n::before{content:"";width:7px;height:7px;border-radius:50%;background:#C1CBD8}',
      '#bpx .cl-n.on{color:#087f61}#bpx .cl-n.on::before{background:#13A27E}',
      '#bpx .cl-acts{display:flex;gap:8px;flex:none}',
      '#bpx .cl-open,#bpx .cl-share{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;margin:0;padding:0 16px;border-radius:8px;font:600 13px/1 var(--sans,inherit);cursor:pointer;white-space:nowrap}',
      '#bpx .cl-open{border:1px solid #16C79A;background:#16C79A;color:#fff}',
      '#bpx .cl-share{border:1px solid var(--line,#E0E5EB);background:var(--card,#fff);color:var(--ink,#1F2125)}',
      '#bpx .cl-share:hover{border-color:#16C79A}#bpx .cl-open .ms,#bpx .cl-share .ms{font-size:17px}',
      '#bpx .cl-foot{margin:14px 2px 0;font-size:12.5px;color:var(--grey,#5b6678)}#bpx .cl-foot b{color:var(--ink,#1F2125);font-weight:600}',
      '#bpx.bpx-dark .cl-ic{background:rgba(22,199,154,.16)}',
      '@media (max-width:760px){#bpx .cl-hd{flex-direction:column;align-items:stretch}#bpx .cl-edit{align-self:flex-start}',
      '#bpx .cl-row{flex-wrap:wrap;gap:12px;padding:14px}#bpx .cl-acts{width:100%}#bpx .cl-open,#bpx .cl-share{flex:1}}'
    ].join('');
    document.head.appendChild(st);
  }
  function home(area) {
    var tr = trade();
    style();
    area.innerHTML = '<div class="cl">'
      + '<div class="cl-hd"><div><h2>Your calculators</h2>'
      + '<p>Put these on your website. Homeowners use them to get a price, and everyone who does shows up in Leads.</p></div>'
      + '<button type="button" class="cl-edit" onclick="bpCustomize(\'calc\')"><span class="ms">tune</span>Edit prices &amp; look</button></div>'
      + '<div class="cl-list">' + tools().map(function (id) {
        return '<div class="cl-row" role="button" tabindex="0" data-cl="' + id + '" aria-label="' + esc(BTN[id]) + '"'
          + ' onclick="bpCalcLaunch(\'' + id + '\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();bpCalcLaunch(\'' + id + '\')}">'
          + '<span class="cl-ic ms">' + ICO[id] + '</span>'
          + '<div class="cl-txt"><b>' + NAME[id] + '</b><span>' + WHAT[id] + '</span><div class="cl-n" id="cq-n-' + id + '" hidden></div></div>'
          + '<div class="cl-acts"><button type="button" class="cl-open" onclick="event.stopPropagation();bpCalcLaunch(\'' + id + '\')">Open</button>'
          + '<button type="button" class="cl-share" onclick="event.stopPropagation();bpCalcLaunch(\'' + id + '\',1)"><span class="ms">ios_share</span>Share</button></div>'
          + '</div>';
      }).join('') + '</div>'
      + '<p class="cl-foot">Set up for <b>' + esc(tr.name) + '</b>, the trade in Business profile.</p></div>';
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
