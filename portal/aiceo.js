/* ==================================================================
   AI CEO: the first tab of the AI Team page, the "Recommended" panel on
   a project's Crew tab, and the morning-briefing card on the dashboard.
   Owner and office only. Backend: supabase/functions/ai-ceo (rules when
   no Claude key is set, Claude-written text when one is).

     bpCeoRender(host)   the AI CEO tab (briefing, numbers, needs
                         attention, ask, past reports)
     bpCeoReco(job)      ranked people for a project, one-tap Assign
                         (bpProjCrewSet), Assign crew (bpJobSetCrew: j.crew)
                         or Assign sub (bpSubAssign form).
                         Never assigns on its own.
     bpCeoDashCard(row)  the dashboard card for the latest ceo_reports row
   ================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { n = Math.round(+n || 0); return (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US'); };
  var C = window.BP_CEO = { st: null, cur: null, busy: false, route: {}, asks: [] };
  var allowed = function () { return !(window.bpTeamIsCrew && bpTeamIsCrew()); };

  function css() {
    if ($('bpCeoCss')) return;
    var s = document.createElement('style'); s.id = 'bpCeoCss';
    s.textContent = [
      '.ai-side .ceo-rh{display:flex;align-items:center;justify-content:space-between;margin-top:6px}',
      '.ai-side .ceo-rh .ceo-runl{padding:2px 6px;font-size:12px;font-weight:600;color:var(--a,#096D4F);flex:none}',
      '.ai-side .ceo-more{color:var(--mu,#788493);font-size:12.5px}',
      '.ceo{display:grid;gap:14px;min-width:0}',
      '.ceo-card{background:var(--card,#fff);border:1px solid var(--line,#E2E8F0);border-radius:14px;padding:18px;min-width:0}',
      '.ceo-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px 12px;margin-bottom:14px}',
      '.ceo-ic{width:38px;height:38px;border-radius:10px;background:var(--blue-l,#E2F5F0);color:var(--blue,#0A7454);display:grid;place-items:center;flex:none}',
      '.ceo-ic .ms{font-size:21px}',
      '.ceo-head h2{margin:0;font-size:18px;letter-spacing:-.01em;line-height:1.25}',
      '.ceo-head .ceo-sub{font-size:12.5px;color:var(--mu,#6b7a90)}',
      '.ceo-head .ceo-act{margin-left:auto;display:flex;gap:8px;align-items:center}',
      '.ceo-src{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:600;border-radius:99px;padding:2px 9px;background:var(--soft,#F7F8FA);color:var(--mu,#6b7a90);border:1px solid var(--line,#E2E8F0);vertical-align:middle}',
      '.ceo-src.ai{background:var(--blue-l,#E2F5F0);color:var(--blue,#0A7454);border-color:transparent}',
      '.ceo-src .ms{font-size:14px}',
      '.ceo-btn{display:inline-flex;align-items:center;gap:6px;width:auto !important;margin:0 !important;padding:8px 14px !important;font-size:13px !important}',
      '.ceo-btn .ms{font-size:18px}',
      '.ceo-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px}',
      '.ceo-tile{background:var(--soft,#F7F8FA);border:1px solid var(--line-2,#ECF0F5);border-radius:12px;padding:12px 14px;min-width:0}',
      '.ceo-tile small{display:block;font-size:12px;color:var(--mu,#6b7a90);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.ceo-tile b{display:block;font-size:21px;font-weight:600;letter-spacing:-.02em;margin-top:2px;font-variant-numeric:tabular-nums}',
      '.ceo-tile em{display:block;font-style:normal;font-size:11.5px;color:var(--mu,#6b7a90);margin-top:2px}',
      '.ceo-tile em.up{color:#087F61}.ceo-tile em.down{color:#07503A}',
      '.ceo-grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:16px;align-items:start}',
      '.ceo-rep{font-size:14px;line-height:1.6;min-width:0;overflow-wrap:anywhere}',
      '.ceo-rep h4{margin:14px 0 4px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--mu,#6b7a90)}',
      '.ceo-rep h4:first-child{margin-top:0}',
      '.ceo-rep p{margin:0 0 6px}.ceo-rep ul,.ceo-rep ol{margin:0;padding-left:18px}.ceo-rep li{margin:2px 0}',
      '.ceo-rep ol li{font-weight:500}',
      '.ceo-att h3,.ceo-card h3{margin:0 0 8px;font-size:14px;display:flex;align-items:center;gap:8px}',
      '.ceo-att h3 .n{background:#E4F6F1;color:#07503A;border-radius:99px;font-size:11.5px;padding:0 8px}',
      '.ceo-att ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}',
      '.ceo-it{display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;background:var(--card,#fff);border:1px solid var(--line,#E2E8F0);border-radius:10px;padding:9px 11px;cursor:pointer;font:inherit;color:inherit}',
      '.ceo-it:hover{border-color:var(--blue,#0A7454)}',
      '.ceo-it .ms{font-size:19px;color:var(--mu,#6b7a90);margin-top:1px}',
      '.ceo-it.hi .ms{color:#07503A}',
      '.ceo-it b{display:block;font-size:13.5px;font-weight:600;line-height:1.35}',
      '.ceo-it span.d{display:block;font-size:12px;color:var(--mu,#6b7a90);line-height:1.4;overflow-wrap:anywhere}',
      '.ceo-it .go{margin-left:auto;font-size:17px;align-self:center}',
      '.ceo-row2{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:14px;align-items:start}',
      '.ceo-ask textarea{box-sizing:border-box;width:100%;min-height:64px;resize:vertical;border:1px solid var(--line,#E2E8F0);border-radius:10px;padding:10px 12px;font:inherit;font-size:14px;background:var(--card,#fff);color:inherit}',
      '.ceo-ask textarea:disabled{background:var(--soft,#F7F8FA);cursor:not-allowed}',
      '.ceo-ask .row{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}',
      '.ceo-note{display:flex;gap:8px;align-items:flex-start;font-size:12.5px;color:var(--mu,#6b7a90);background:var(--soft,#F7F8FA);border-radius:10px;padding:9px 11px;margin-top:8px}',
      '.ceo-note .ms{font-size:17px}',
      '.ceo-qa{margin-top:10px;display:grid;gap:8px}',
      '.ceo-q{font-weight:600;font-size:13.5px}.ceo-a{font-size:14px;line-height:1.55;white-space:pre-wrap}',
      '.ceo-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
      '.ceo-chips button{border:1px solid var(--line,#E2E8F0);background:var(--soft,#F7F8FA);border-radius:99px;padding:5px 11px;font:inherit;font-size:12.5px;cursor:pointer;color:inherit}',
      '.ceo-chips button:disabled{opacity:.55;cursor:not-allowed}',
      '.ceo-past{list-style:none;margin:0;padding:0;display:grid;gap:2px}',
      '.ceo-past button{display:flex;justify-content:space-between;gap:8px;width:100%;border:0;background:none;text-align:left;padding:8px 10px;border-radius:8px;font:inherit;font-size:13.5px;cursor:pointer;color:inherit}',
      '.ceo-past button:hover,.ceo-past button.on{background:var(--soft,#F7F8FA)}',
      '.ceo-empty{text-align:center;padding:26px 10px}.ceo-empty .ms{font-size:34px;color:var(--blue,#0A7454)}.ceo-empty b{display:block;margin:6px 0 4px}',
      '.ceo-wait{animation:ceoblink 1.2s ease-in-out infinite}@keyframes ceoblink{50%{opacity:.45}}',
      /* recommended panel (project sheet) */
      '.rc-list{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-top:8px}',
      '.rc-row{border:1px solid var(--line,#E2E8F0);border-radius:12px;padding:11px 12px;background:var(--card,#fff);display:grid;grid-template-columns:36px minmax(0,1fr) auto;gap:4px 11px;align-items:center}',
      '.rc-av{width:36px;height:36px;border-radius:50%;background:var(--blue-l,#E2F5F0);color:var(--blue,#0A7454);display:grid;place-items:center;font-size:12.5px;font-weight:600}',
      '.rc-row.sub .rc-av{background:#E0F5EE;color:#0A7051}',
      '.rc-n{min-width:0}.rc-n b{font-size:14px}.rc-n .t{font-size:12px;color:var(--mu,#6b7a90)}',
      '.rc-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:3px}',
      '.rc-tag{font-size:11px;font-weight:600;border-radius:6px;padding:1px 6px;background:var(--soft,#F7F8FA);color:var(--mu,#6b7a90)}',
      '.rc-tag.ok{background:#E8F9F4;color:#087F61}.rc-tag.bad{background:#E4F6F1;color:#07503A}.rc-tag.warn{background:#E6F7F2;color:#07503A}',
      '.rc-sc{grid-column:2 / 4;display:flex;align-items:center;gap:8px}',
      '.rc-bar{display:block;flex:1;height:7px;border-radius:7px;background:var(--line-2,#ECF0F5);overflow:hidden}.rc-bar i{display:block;height:100%;border-radius:7px;background:var(--blue,#0A7454)}',
      '.rc-sc b{font-size:12.5px;font-variant-numeric:tabular-nums;min-width:26px;text-align:right}',
      '.rc-bd{grid-column:2 / 4;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px 10px;min-width:0}',
      '@media (max-width:640px){.rc-bd{grid-template-columns:repeat(3,minmax(0,1fr))}}',
      '.rc-dif{display:flex;align-items:center;gap:12px;margin:8px 0 6px;padding:10px 12px;border-radius:12px;background:var(--soft,#F7F8FA);border:1px solid var(--line,#E2E8F0)}',
      '.rc-dif-l{flex:1;min-width:0}.rc-dif-l b{display:block;font-size:14px;font-weight:700;color:var(--ink,#1F2125)}.rc-dif-l small{display:block;font-size:12px;color:var(--mu,#6b7a90);margin-top:2px;line-height:1.4}',
      '.rc-dif.lv4,.rc-dif.lv5{background:#EEF9F6;border-color:#B9E8DA}.rc-dif.lv4 b,.rc-dif.lv5 b{color:#07503A}.rc-dif.lv1 b{color:#087F61}',
      '.rc-dif-s{display:flex;flex-direction:column;gap:2px;font-size:11px;font-weight:600;color:var(--mu,#6b7a90)}.rc-dif-s select{font:inherit;font-size:13px;font-weight:600;color:var(--ink,#1F2125);border:1px solid var(--line,#E2E8F0);border-radius:8px;padding:6px 8px;background:var(--card,#fff)}',
      '#bpx.bpx-dark .rc-dif.lv4,#bpx.bpx-dark .rc-dif.lv5{background:rgba(10,110,80,.1);border-color:rgba(10,110,80,.35)}#bpx.bpx-dark .rc-dif.lv4 b,#bpx.bpx-dark .rc-dif.lv5 b{color:#51BF9E}',
      '@media (max-width:560px){.rc-dif{flex-direction:column;align-items:stretch}}',
      '.rc-bd div{font-size:10.5px;color:var(--mu,#6b7a90)}.rc-bd i{display:block;height:3px;border-radius:3px;background:var(--line-2,#ECF0F5);margin-top:2px;overflow:hidden}.rc-bd i u{display:block;height:100%;background:#94a3b8;text-decoration:none}',
      '.rc-why{grid-column:2 / 4;font-size:12.5px;line-height:1.45;color:var(--ink-2,#2d3136);overflow-wrap:anywhere}',
      '.rc-btn{grid-row:1;grid-column:3;white-space:nowrap}',
      '.rc-btn .bpx-btn{width:auto !important;margin:0 !important;padding:7px 12px !important;font-size:12.5px !important}',
      '.rc-btn .done{font-size:12.5px;font-weight:600;color:#087F61;display:inline-flex;align-items:center;gap:3px}',
      '.rc-row.crew .rc-av,.pjm-grp.crew .rc-av{background:var(--cc,#0A7454);color:#fff}',
      '.rc-row.crew .rc-av .ms,.pjm-grp.crew .rc-av .ms{font-size:18px}',
      '.rc-crew{display:flex;align-items:center;gap:8px;margin-top:4px;min-width:0}',
      '.rc-crew .pjc-av{display:inline-flex;flex:none}',
      '.rc-crew .pjc-av i{width:22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-style:normal;font-size:9.5px;font-weight:700;color:#fff;border:2px solid var(--card,#fff);margin-left:-6px}',
      '.rc-crew .pjc-av i:first-child{margin-left:0}',
      '.rc-crew small{font-size:11.5px;color:var(--mu,#6b7a90);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1 1 0}',
      '.rc-cdot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:0}',
      '.rp{border:1px solid var(--line,#E2E8F0);border-radius:16px;padding:18px;margin-top:8px;background:var(--card,#fff)}',
      '.rp-p{display:flex;align-items:center;gap:11px;min-width:0}.rp-p>span:last-child{min-width:0}.rp-p b{display:block;font-size:14.5px;font-weight:600}.rp-p small{display:block;font-size:13px;color:var(--mu,#6b7a90);overflow-wrap:anywhere}',
      '.rp-p.big .rc-av{width:46px;height:46px;font-size:15px}.rp-p.big .rc-av .ms{font-size:22px}.rp-p.big b{font-size:18px;letter-spacing:-.01em}',
      '.rp-p .rc-av{flex:none}.rp-on{display:flex;flex-wrap:wrap;gap:14px 26px;margin-top:8px}',
      '.rp-why{margin:14px 0 0;font-size:14.5px;line-height:1.5}.rp-note{margin:4px 0 0;font-size:13px;line-height:1.5;color:var(--mu,#6b7a90)}',
      '#bpx .rp-go{width:auto;margin:16px 0 0;padding:12px 22px}@media (max-width:560px){#bpx .rp-go{width:100%}}',
      '.rp-more{display:inline-flex;align-items:center;gap:4px;margin-top:12px;padding:8px 0;border:0;background:none;font:inherit;font-size:14px;font-weight:600;color:var(--blue,#0A7454);cursor:pointer}.rp-more .ms{font-size:20px;transition:transform .2s}.rp-more[aria-expanded=true] .ms{transform:rotate(180deg)}',
      '.rp-more:focus-visible{outline:2px solid var(--blue,#0A7454);outline-offset:3px;border-radius:6px}',
      '.rc-foot{font-size:12px;color:var(--mu,#6b7a90);margin-top:8px;line-height:1.5}',
      '.ceo-file{display:flex;align-items:center;gap:12px;width:100%;max-width:420px;margin-top:10px;text-align:left;background:#fff;border:1px solid var(--line,#E2E8F0);border-radius:14px;padding:10px 12px;font:inherit;color:inherit;cursor:pointer}',
      '.ceo-file:hover{border-color:var(--blue,#0A7454)}.ceo-fic{width:40px;height:40px;border-radius:10px;background:#E2F5F0;color:#0A7454;display:grid;place-items:center;flex:none}',
      '.ceo-fx{flex:1;min-width:0}.ceo-fx b{display:block;font-size:14px}.ceo-fx small{font-size:12px;color:var(--mu,#6b7a90)}.ceo-fo{font-size:13px;font-weight:600;color:#0A7454}',
      '.ceo-doc{min-width:0}.bpx-modalcard:has(.ceo-doc){max-width:min(1100px,96vw);width:100%}',
      '#bpx.bpx-dark .ceo-file{background:#1D1F23;border-color:#34393e}',
      /* dashboard card */
      '.ceo-dash{margin:0 0 16px;display:grid;gap:10px;min-width:0}',
      '.cd-top{display:flex;align-items:center;gap:10px}.cd-who{flex:1;min-width:0}.cd-who b{display:block;font-size:14px}.cd-who small{font-size:12px;color:var(--mu,#6b7a90)}',
      '.cd-av{width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#0A7454,#0B825E);color:#fff;display:grid;place-items:center;flex:none}.cd-av .ms{font-size:18px}',
      '.cd-msg{margin:0;font-size:14.5px;line-height:1.5}',
      '.cd-list{display:grid;gap:6px}',
      '.cd-more{display:grid;gap:10px}.cd-more[hidden]{display:none}.ceo-dash:not(.on){gap:0}',
      '.cd-top{width:100%;background:none;border:0;padding:0;font:inherit;color:inherit;text-align:left;cursor:pointer}.cd-tl{font-size:13px;font-weight:600;color:var(--blue,#0A7454)}',
      '.cd-chev{color:var(--blue,#0A7454);transition:transform .2s}.cd-top[aria-expanded=true] .cd-chev{transform:rotate(180deg)}.cd-open{justify-self:start;font-size:13px}',
      '.cd-it{display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:var(--bg2,#F7F8FA);border:1px solid var(--line,#E2E8F0);border-radius:10px;padding:8px 10px;font:inherit;cursor:pointer;color:inherit;min-width:0}',
      '.cd-it:hover{border-color:var(--blue,#0A7454)}.cd-it>.ms{color:var(--blue,#0A7454);font-size:19px}.cd-it.hi>.ms:first-child{color:#07503A}.cd-it .go{color:var(--mu,#6b7a90);margin-left:auto}',
      '.cd-tx{min-width:0;flex:1}.cd-tx b{display:block;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cd-tx small{display:block;font-size:12px;color:var(--mu,#6b7a90);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.cd-ask{display:flex;align-items:center;gap:6px;border:1px solid var(--line,#E2E8F0);border-radius:999px;padding:4px 4px 4px 14px;background:var(--card,#fff)}',
      '.cd-ask:focus-within{border-color:var(--blue,#0A7454)}.cd-ask input,#bpx .cd-ask input{flex:1;box-shadow:none;padding:6px 0;height:auto;border-radius:0;min-width:0;border:0!important;outline:0;background:none;font:inherit;font-size:14px;color:inherit}',
      '.cd-ask button{width:32px;height:32px;border-radius:50%;border:0;background:var(--blue,#0A7454);color:#fff;display:grid;place-items:center;cursor:pointer;flex:none}.cd-ask button .ms{font-size:18px}',
      '#bpx.bpx-dark .cd-it{background:#202327;border-color:#34393e}',
      '#bpx.bpx-dark .ceo-it.hi .ms,#bpx.bpx-dark .rc-tag.bad{color:#0D966D}#bpx.bpx-dark .rc-tag.bad,#bpx.bpx-dark .ceo-att h3 .n{background:#3b1717}',
      '#bpx.bpx-dark .rc-tag.ok{background:#0B2E26;color:#8EE5CC}#bpx.bpx-dark .rc-tag.warn{background:#24272b;color:#3CA183}#bpx.bpx-dark .rc-row.sub .rc-av{background:#303439;color:#96DCC7}',
      '@media(max-width:900px){.ceo-grid,.ceo-row2{grid-template-columns:minmax(0,1fr)}.ceo-head .ceo-act{margin-left:0;width:100%}}',
      '@media(max-width:520px){.ceo-card{padding:14px}.ceo-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.ceo-tile b{font-size:18px}.rc-bd{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    ].join('\n');
    document.head.appendChild(s);
  }

  async function api(body) {
    var tok = '';
    try { var s = await BP_SB.auth.getSession(); tok = s.data.session ? s.data.session.access_token : ''; } catch (e) {}
    try {
      var r = await fetch(BP_URL + '/functions/v1/ai-ceo', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: BP_ANON, Authorization: 'Bearer ' + (tok || BP_ANON) }, body: JSON.stringify(body) });
      return await r.json();
    } catch (e) { return { ok: false, error: 'Network error. Check your connection.' }; }
  }
  C.api = api;

  function fmtDay(iso) { var d = new Date(String(iso).slice(0, 10) + 'T12:00:00'); return isNaN(d) ? esc(iso) : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
  function srcBadge(src) { return src === 'claude' ? '<span class="ceo-src ai" title="Written by Claude from your numbers"><span class="ms">auto_awesome</span>Claude</span>' : '<span class="ceo-src" title="Written by rules from your numbers"><span class="ms">rule</span>Rules</span>'; }
  /* the report is plain text: CAPS lines are headings, "- " bullets, "1. " the actions */
  function repHtml(t) {
    var out = [], list = null;
    String(t || '').split('\n').forEach(function (l) {
      var b = l.match(/^\s*[-•] (.*)/), n = !b && l.match(/^\s*\d+[.)] (.*)/);
      if (b || n) { var tg = b ? 'ul' : 'ol'; if (list !== tg) { if (list) out.push('</' + list + '>'); out.push('<' + tg + '>'); list = tg; } out.push('<li>' + esc((b || n)[1]) + '</li>'); return; }
      if (list) { out.push('</' + list + '>'); list = null; }
      var s = l.trim(); if (!s) return;
      if (/^[A-Z0-9 &'/,-]{4,40}:?$/.test(s) && /[A-Z]{3}/.test(s)) out.push('<h4>' + esc(s.replace(/:$/, '')) + '</h4>'); else out.push('<p>' + esc(s) + '</p>');
    });
    if (list) out.push('</' + list + '>');
    return out.join('');
  }
  function follow(link, job) {
    if (window.bpNotify && bpNotify.follow) return bpNotify.follow(link, job);
    if (job) { bpNav('activejobs'); setTimeout(function () { if (window.bpProjOpen) bpProjOpen(job); }, 80); }
  }

  /* ------------------------------------------------------- the AI CEO tab --- */
  window.bpCeoRender = async function (host) {
    css(); if (!host) return;
    if (!allowed()) { host.innerHTML = '<div class="ceo-card bpx-mut">The AI CEO is for the owner and office.</div>'; return; }
    C.host = host;
    host.innerHTML = '<div class="ceo"><div class="ceo-card"><div class="bpx-mut ceo-wait">Reading your business…</div></div></div>';
    C.st = await api({ op: 'status' });
    if (C.host !== host || !document.contains(host)) return;
    if (!C.st.ok) { host.innerHTML = '<div class="ceo"><div class="ceo-card"><div class="bpx-mut">' + esc(C.st.error || 'Could not load the AI CEO.') + '</div></div></div>'; return; }
    C.cur = C.st.latest || null;
    /* saved questions and answers come back on the next visit (once per page load) */
    if (!C.loaded && C.st.ai) {
      C.loaded = true;
      var h = await api({ op: 'asks' });
      if (h.ok && h.asks && !C.asks.length) C.asks = h.asks.slice(0, 20).map(function (x) { return { q: x.question, a: x.answer }; });
      if (C.host !== host || !document.contains(host)) return;
    }
    draw();
  };

  function tilesHtml(st) {
    var t = (st && st.tiles) || {};
    var ch = t.collected_last_month > 0 ? Math.round((t.collected_month - t.collected_last_month) / t.collected_last_month * 100) : null;
    var tile = function (l, v, note, cls) { return '<div class="ceo-tile"><small>' + l + '</small><b>' + v + '</b>' + (note ? '<em class="' + (cls || '') + '">' + note + '</em>' : '') + '</div>'; };
    return '<div class="ceo-tiles">'
      + tile('Collected this month', money(t.collected_month), ch == null ? (t.collected_last_month ? '' : 'nothing last month') : (ch >= 0 ? '▲ ' : '▼ ') + Math.abs(ch) + '% vs last month', ch == null ? '' : ch >= 0 ? 'up' : 'down')
      + tile('Spent this month', money(t.expenses_month), 'net ' + money((t.collected_month || 0) - (t.expenses_month || 0)))
      + tile('Still owed', money(t.outstanding), 'on active projects')
      + tile('Active projects', String(t.active_projects || 0), (st.critical ? st.critical + ' need you today' : 'nothing urgent'), st.critical ? 'down' : 'up')
      + tile('New leads', String(t.leads_7d || 0), (t.leads_24h || 0) + ' in the last 24h')
      + tile('Crew hours', String(Math.round((t.hours_week || 0) * 10) / 10), 'this week')
      + '</div>';
  }
  function attHtml(items) {
    items = items || [];
    var hi = items.filter(function (x) { return x.sev === 'high'; }).length;
    return '<div class="ceo-att"><h3><span class="ms">priority_high</span>Needs attention' + (hi ? '<span class="n">' + hi + ' urgent</span>' : '') + '</h3>'
      + (items.length ? '<ul>' + items.slice(0, 12).map(function (x, i) {
        return '<li><button type="button" class="ceo-it' + (x.sev === 'high' ? ' hi' : '') + '" data-att="' + i + '"><span class="ms">' + esc(x.icon || 'flag') + '</span><span><b>' + esc(x.title) + '</b><span class="d">' + esc(x.detail || '') + '</span></span><span class="ms go">chevron_right</span></button></li>';
      }).join('') + '</ul>' + (items.length > 12 ? '<div class="bpx-mut" style="font-size:12px;margin-top:6px">+' + (items.length - 12) + ' more in the briefing</div>' : '')
        : '<div class="ceo-note"><span class="ms">check_circle</span>Nothing is overdue, expiring or waiting on you.</div>')
      + '</div>';
  }
  var AV = '<span class="ai-av"><span class="ms">auto_awesome</span></span>';
  /* the AI CEO is a chat; each briefing arrives as a file card you open */
  function fileCard(r) {
    var st = r.stats || {}, n = (st.attention || []).length, c = +st.critical || 0;
    return '<button type="button" class="ceo-file" data-rep="' + esc(r.id) + '"><span class="ceo-fic"><span class="ms">description</span></span>'
      + '<span class="ceo-fx"><b>Morning briefing · ' + fmtDay(r.day) + '</b><small>Report · ' + (c ? c + ' urgent · ' : '') + n + ' item' + (n === 1 ? '' : 's') + (r.kind === 'adhoc' ? ' · run by hand' : '') + '</small></span><span class="ceo-fo">Open</span></button>';
  }
  function introHtml(r) {
    var st = (r && r.stats) || {}, c = +st.critical || 0, top = (st.attention || []).slice(0, 3);
    if (!r) return '<div class="ai-hello">' + AV + '<h2>Your AI CEO</h2><div class="bpx-mut" style="max-width:52ch;margin:0 auto">Every morning I check money, leads, projects, permits, inspections, contracts, messages and your team, then write you a briefing. Run the first one now.</div><div style="margin-top:14px"><button type="button" class="bpx-btn" data-run>Write my first briefing</button></div></div>';
    return '<div class="ai-m a">' + AV + '<div><p>' + (c ? 'Here’s your briefing. ' + c + ' thing' + (c > 1 ? 's need' : ' needs') + ' you today:' : 'Here’s your briefing. Nothing urgent today.') + '</p>'
      + (top.length ? '<ol>' + top.map(function (x, i) { return '<li><a href="#" data-att="' + i + '">' + esc(x.title) + '</a></li>'; }).join('') + '</ol>' : '')
      + fileCard(r) + '</div></div>';
  }
  function draw() {
    var host = C.host; if (!host) return;
    var r = C.cur, ai = !!(C.st && C.st.ai), past = C.st.reports || [];
    host.innerHTML = bpChatShell({ ph: ai ? 'Ask your AI CEO…' : 'Connect Claude to ask questions', off: !ai,
      fine: ai ? 'Your AI CEO reads your live numbers. Check anything important.' : 'Add ANTHROPIC_API_KEY under Supabase → Edge Functions → Secrets to turn on questions. Briefings already work.' });
    var side = host.querySelector('#aiSide');
    /* same rail as the other assistants: New chat on top, then a short list */
    var shown = C.allReps ? past : past.slice(0, 5);
    side.innerHTML = '<button class="ai-new" data-new><span class="ms">edit_square</span>New chat</button>'
      + '<small class="ceo-rh">Briefings<button type="button" class="ceo-runl" data-run>Run now</button></small>'
      + shown.map(function (p) { return '<button data-rep="' + esc(p.id) + '" class="' + (r && r.id === p.id ? 'on' : '') + '">' + fmtDay(p.day) + (p.kind === 'adhoc' ? ' · by hand' : '') + '</button>'; }).join('')
      + (past.length > 5 ? '<button type="button" class="ceo-more" data-allreps>' + (C.allReps ? 'Show less' : 'Show all ' + past.length) + '</button>' : '');
    side.classList.toggle('ceo-all', !!C.allReps);
    host.querySelectorAll('[data-new]').forEach(function (b) { b.onclick = function () { if (C.busy) return; C.asks = []; draw(); var q = $('aiIn'); if (q && !q.disabled) q.focus(); }; });
    host.querySelectorAll('[data-allreps]').forEach(function (b) { b.onclick = function () { C.allReps = !C.allReps; draw(); }; });
    var col = host.querySelector('#aiCol');
    col.innerHTML = introHtml(r) + C.asks.slice().reverse().map(qaHtml).join('')
      + (r && ai && !C.asks.length ? '<div class="ai-hint">' + ['Which projects are at risk this week?', 'Who is my best roofer right now?', 'Where is money stuck?'].map(function (q) { return '<button type="button" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>' : '');
    host.querySelectorAll('[data-run]').forEach(function (b) { b.onclick = run; });
    host.querySelectorAll('[data-att]').forEach(function (b) { b.onclick = function (e) { e.preventDefault(); var x = ((r && r.stats && r.stats.attention) || [])[+b.getAttribute('data-att')]; if (x) follow(x.link, x.job); }; });
    host.querySelectorAll('[data-rep]').forEach(function (b) { b.onclick = function () { openRep(b.getAttribute('data-rep')); }; });
    host.querySelectorAll('[data-q]').forEach(function (b) { b.onclick = function () { $('aiIn').value = b.getAttribute('data-q'); ask(); }; });
    bpChatWire(ask);
    var m = host.querySelector('#aiMsgs'); if (m) m.scrollTop = m.scrollHeight;
    var q = $('aiIn');
    if (C.prefill && q && !q.disabled) { q.value = C.prefill; C.prefill = ''; ask(); } else if (q && C.prefill === '' && !q.disabled) { C.prefill = null; q.focus(); }
  }
  function qaHtml(x) { return '<div class="ai-m u">' + esc(x.q) + '</div><div class="ai-m a">' + AV + '<div class="' + (x.wait ? 'ai-wait bpx-mut' : '') + '">' + (x.wait ? esc(x.a) : repHtml(x.a)) + '</div></div>'; }
  /* the report itself, opened from its file card */
  function showRep(r) {
    var st = r.stats || {};
    window.bpModal('<div class="ceo-doc"><div class="ceo-head"><span class="ceo-ic"><span class="ms">description</span></span><div><h2>Morning briefing ' + srcBadge(r.source) + '</h2><div class="ceo-sub">' + fmtDay(r.day) + (r.kind === 'adhoc' ? ' · run by hand' : '') + '</div></div>'
      + '<div class="ceo-act"><button type="button" class="bpx-btn ghost" onclick="window.print()"><span class="ms">print</span>Print</button><button type="button" class="bpx-btn ghost" onclick="bpCloseModal()">Close</button></div></div>'
      + tilesHtml(st) + '<div class="ceo-grid"><div class="ceo-rep">' + repHtml(r.text) + '</div>' + attHtml(st.attention) + '</div></div>');
    document.querySelectorAll('.ceo-doc [data-att]').forEach(function (b) { b.onclick = function () { var x = (st.attention || [])[+b.getAttribute('data-att')]; if (x) { window.bpCloseModal(); follow(x.link, x.job); } }; });
  }
  async function run() {
    if (C.busy) return;
    C.busy = true; C.host.querySelectorAll('[data-run]').forEach(function (b) { b.disabled = true; b.innerHTML = '<span class="ms">hourglass_top</span>Writing…'; });
    var r = await api({ op: 'daily' });
    C.busy = false;
    if (!r.ok) { draw(); if (window.bpToast) bpToast(r.error || 'Could not run the briefing.'); return; }
    C.cur = r.report; if (typeof r.ai === 'boolean') C.st.ai = r.ai;
    C.st.reports = [{ id: r.report.id, day: r.report.day, kind: r.report.kind, source: r.report.source, created_at: r.report.created_at }]
      .concat((C.st.reports || []).filter(function (p) { return !(p.day === r.report.day && p.kind === r.report.kind) && p.id !== r.report.id; })).slice(0, 14);
    C.st.latest = C.cur; draw();
    if (window.bpToast) bpToast('New briefing ready.');
  }
  async function openRep(id) {
    if (C.cur && C.cur.id === id) return showRep(C.cur);
    var r = await api({ op: 'report', id: id });
    if (r.ok) showRep(r.report); else if (window.bpToast) bpToast(r.error || 'Could not open that briefing.');
  }
  async function ask() {
    var q = $('aiIn'); if (!q || q.disabled || C.busy) return;
    var t = q.value.trim(); if (!t) return;
    C.busy = true; q.value = ''; if (q.bpFit) q.bpFit();
    var item = { q: t, a: 'Thinking…', wait: true }; C.asks.unshift(item); C.asks = C.asks.slice(0, 20);
    draw();
    var r = await api({ op: 'ask', question: t });
    C.busy = false;
    if (r.needsKey) { C.st.ai = false; C.asks.shift(); draw(); return; }
    item.wait = false; item.a = r.ok ? r.answer : (r.error || 'Could not answer.');
    draw();
  }

  /* ---------------------------------------- project sheet: Recommended --- */
  function initials(n) { var p = String(n || '').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase(); }
  function onJob(j, c) {
    if (!j) return false;
    if (c.kind === 'sub') return (Array.isArray(j.subs) ? j.subs : []).some(function (x) { return x.subId === c.id; });
    if (c.kind === 'crew') return typeof j.crew === 'string' && j.crew === c.id;
    return (window.bpJobAssignees ? bpJobAssignees(j) : (j.assignees || [])).some(function (a) { return a.employeeId === c.id; });
  }
  function curJob(id) { return ((window.bpJobsGet && bpJobsGet()) || []).filter(function (x) { return x.id === id; })[0]; }
  /* a crew candidate: color dot avatar, member avatars, "Roofing crew · 3 people" */
  function crewAv(c) { return '<span class="rc-av" aria-hidden="true" style="--cc:' + esc(c.color || '#0A7454') + '"><span class="ms">groups</span></span>'; }
  function crewTrade(c) { var t = String(c.trade || ''); return (t ? t.charAt(0).toUpperCase() + t.slice(1) + ' crew' : 'Crew') + ' · ' + (+c.size || (c.members || []).length) + ' people'; }
  function crewMembers(c) {
    var m = c.members || [];
    var av = window.bpCrewAvatars ? bpCrewAvatars(m, c.color, 4)
      : '<span class="pjc-av">' + m.slice(0, 4).map(function (p) { return '<i style="background:' + esc(c.color || '#64748b') + '">' + esc(initials(p.name)) + '</i>'; }).join('') + '</span>';
    return '<div class="rc-crew">' + av + '<small>' + esc(m.map(function (p) { return p.name + (p.trade ? ' (' + p.trade + ')' : ''); }).join(', ')) + '</small></div>';
  }
  /* Assign crew: the Crew tab's own path (bpJobSetCrew sets j.crew and drops the cached ranking) */
  function assignCrew(jobId, crewId) {
    if (!window.bpJobSetCrew || !jobId || !crewId) return false;
    var okk = bpJobSetCrew(jobId, crewId);
    delete C.route[jobId];
    if (okk && window._bpProjId === jobId && window.bpProjCrewRender) bpProjCrewRender();
    return okk && onJob(curJob(jobId), { kind: 'crew', id: crewId });
  }
  /* how hard the job is (bp_job_difficulty): read from the job, or set by the contractor */
  var DIF = ['Easy', 'Standard', 'Skilled', 'Hard', 'Expert'], DIFN = [0, 1, 2, 4, 7];
  function difBar(j) {
    var d = j.difficulty; if (!d || !d.level) return '';
    var opts = '<option value=""' + (d.auto ? ' selected' : '') + '>Auto (' + esc(d.label) + ')</option>'
      + DIF.map(function (t, i) { return '<option value="' + (i + 1) + '"' + (!d.auto && d.level === i + 1 ? ' selected' : '') + '>' + t + (DIFN[i] ? ' · ' + DIFN[i] + '+ yrs' : '') + '</option>'; }).join('');
    return '<div class="rc-dif lv' + d.level + '"><span class="rc-dif-l"><b>' + esc(d.label) + ' ' + esc(j.trade && j.trade !== 'general' ? j.trade + ' ' : '') + 'job</b>'
      + '<small>' + (d.need_years ? 'Needs someone with about ' + d.need_years + '+ yrs. ' : 'Anyone on the crew can do it. ') + esc(d.auto ? d.why + '.' : 'You set this.') + '</small></span>'
      + '<label class="rc-dif-s"><span>How hard</span><select data-rc-dif aria-label="How hard is this job">' + opts + '</select></label></div>';
  }
  function setDifficulty(jobId, v) {
    if (!window.bpJobsGet || !window.bpJobsSet) return;
    var all = bpJobsGet(), x = all.filter(function (y) { return y.id === jobId; })[0]; if (!x) return;
    if (v) x.difficulty = +v; else delete x.difficulty;
    bpJobsSet(all);
  }
  C.difBar = difBar; C.setDifficulty = setDifficulty;
  /* the Crew tab (owner, 2026-12-28: "make it look simple and offer what crew we think is best, if they
     don't want it let them choose"): who is on the job, or one pick with a plain reason. The app's own
     crew and people lists sit below, closed until "Choose someone else". */
  function whyPick(c, j) {
    var fl = c.flags || [], has = function (f) { return fl.indexOf(f) >= 0; }, y = [], n = '';
    if (!has('trade_mismatch') && j.trade && j.trade !== 'general') y.push('right trade');
    if (j.dates && j.dates.length && !has('busy')) y.push('free those days');
    if (c.rating != null && +c.reviews) y.push((+c.rating).toFixed(1) + '★ from ' + c.reviews + (+c.reviews === 1 ? ' review' : ' reviews'));
    if (+c.years) y.push(c.years + (+c.years === 1 ? ' year' : ' years') + ' of experience');
    if (c.miles != null && +c.miles <= 15) y.push(+c.miles <= 1 ? 'next door' : c.miles + ' miles away');
    if (!y.length) y.push('closest match on your team');
    if (has('coi_expired')) n = 'Their insurance has expired.';
    else if (has('coi_missing')) n = 'No insurance on file for them.';
    else if (has('busy')) n = 'They already have work on some of those days.';
    else if (has('trade_mismatch')) n = 'This isn’t their usual trade.';
    else if (has('under_experienced')) n = 'This looks like a harder job. ' + (+c.years ? 'Someone with ' + (+c.need_years || 4) + '+ years would be ideal.' : 'We don’t have their years of experience on file.');
    y = y.slice(0, 3).join(', ');
    return '<p class="rp-why">' + esc(y.charAt(0).toUpperCase() + y.slice(1)) + '.</p>' + (n ? '<p class="rp-note">' + esc(n) + '</p>' : '');
  }
  function recoPane() { var h = $('pjs-reco'); return h && h.parentNode; }
  /* close or open the lists under the pick; the choice holds while this job is open */
  function recoShut(shut) { 
    var p = recoPane(); if (!p) return;
    /* set on the elements themselves: the phone layout's own display rules would win over a class */
    Array.prototype.forEach.call(p.children, function (x) { if (x.id === 'pjs-reco') return; if (shut) x.style.setProperty('display', 'none', 'important'); else x.style.removeProperty('display'); });
  }
  function moreBtn(jid, t) {
    var o = C.openPick === jid;
    return '<button type="button" class="rp-more" data-rp-more aria-expanded="' + o + '" data-t="' + esc(t) + '"><span>' + (o ? 'Close the list' : esc(t)) + '</span><span class="ms" aria-hidden="true">expand_more</span></button>';
  }
  function wireMore(host, jid) {
    recoShut(C.openPick !== jid);
    var b = host.querySelector('[data-rp-more]'); if (!b) return;
    b.onclick = function () {
      var o = C.openPick !== jid; C.openPick = o ? jid : null; recoShut(!o);
      b.setAttribute('aria-expanded', String(o)); b.firstChild.textContent = o ? 'Close the list' : b.getAttribute('data-t');
    };
  }
  /* who is on it now, from the job itself */
  function onNow(j) {
    var out = [], cr = typeof j.crew === 'string' && window.pjCrew ? pjCrew(j.crew) : null;
    if (cr) { var n = (window.bpCrewPeople ? bpCrewPeople(cr) : (cr.members || [])).length; out.push({ crew: 1, color: cr.color, name: cr.name, sub: n + (n === 1 ? ' person' : ' people') }); }
    (window.bpJobAssignees ? bpJobAssignees(j) : (j.assignees || [])).forEach(function (a) {
      var e = window.bpEmpById ? bpEmpById(a.employeeId) : null, nm = (e && e.name) || a.name; if (nm) out.push({ name: nm, sub: (e && e.trade) || '' });
    });
    return out;
  }
  function drawOn(host, j, list) {
    var t = window.bpProjHours ? bpProjHours(j.id) : null, h = t ? (+t.hours || 0) + (+t.ot || 0) : 0;
    host.innerHTML = '<div class="pjs-h">On this job</div><div class="rp-on">' + list.map(function (x) {
        return '<div class="rp-p">' + (x.crew ? crewAv(x) : '<span class="rc-av" aria-hidden="true">' + esc(initials(x.name)) + '</span>') + '<span><b>' + esc(x.name) + '</b>' + (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</span></div>';
      }).join('') + '</div>' + (h ? '<p class="rp-note">' + h + (h === 1 ? ' hour' : ' hours') + ' logged so far.</p>' : '') + moreBtn(j.id, 'Add or change people');
    wireMore(host, j.id);
  }
  /* no pick to show: the lists stay open, also while people are being ticked */
  function plain(host, jid) { host.hidden = true; C.openPick = jid; recoShut(false); }
  function recoDraw(host, d) {
    var j = d.job || {}, jid = window._bpProjId, c = (d.candidates || [])[0];
    if (!c) return plain(host, jid);
    var crew = c.kind === 'crew', isSub = c.kind === 'sub', m = c.members || [];
    host.innerHTML = '<div class="pjs-h">' + (crew ? 'Best crew for this job' : 'Best person for this job') + '</div>'
      + '<div class="rp"><div class="rp-p big">' + (crew ? crewAv(c) : '<span class="rc-av" aria-hidden="true">' + esc(initials(c.name)) + '</span>')
      + '<span><b>' + esc(c.name) + '</b><small>' + esc(crew ? m.map(function (x) { return x.name; }).join(', ') : (c.trade || 'Employee') + (isSub ? ' · Subcontractor' : '')) + '</small></span></div>'
      + whyPick(c, j)
      + '<button type="button" class="bpx-btn rp-go" data-rp-go>Assign ' + esc(crew ? c.name : String(c.name).split(' ')[0]) + '</button></div>'
      + moreBtn(jid, 'Choose someone else');
    wireMore(host, jid);
    host.querySelector('[data-rp-go]').onclick = function () {
      if (isSub) {
        if (window.bpProjTab) bpProjTab('subs');
        /* the Subs tab's own form, with this sub picked: price, scope and dates, then Assign */
        var S = window.BP_SUBS;
        Promise.all([S && S.load ? S.load() : null, window.bpSubsRefresh ? bpSubsRefresh() : null]).then(function () {
          if (window.bpSubsTab) bpSubsTab(curJob(window._bpProjId));
          if (window.bpSubAssign) bpSubAssign(c.id);
        });
        return;
      }
      if (crew) { if (!assignCrew(jid, c.id)) { if (window.bpToast) bpToast('Could not assign the crew. Choose it from the list.'); C.openPick = jid; recoDraw(host, d); return; } }
      else { if (!window.bpProjCrewSet) return; bpProjCrewSet(c.id, true); }   /* the Crew tab's own path: j.assignees, saved with bpJobsSet */
      if (window.bpToast) bpToast(c.name + ' is on this job.');
      window.bpCeoReco(curJob(jid));
    };
  }
  window.bpCeoReco = async function (j) {
    css();
    var host = $('pjs-reco'); if (!host || !j) return;
    if (!allowed()) return plain(host, j.id);
    j = curJob(j.id) || j;
    var on = onNow(j); host.hidden = false;
    if (on.length) return drawOn(host, j, on);
    if (!window.BP_LIVE) return plain(host, j.id);
    var hit = C.route[j.id];
    if (hit && Date.now() - (hit._at || 0) < 120000) return recoDraw(host, hit);
    host.innerHTML = '<div class="pjs-h">Best crew for this job</div><div class="bpx-mut ceo-wait" style="font-size:13px">Finding the best fit…</div>' + moreBtn(j.id, 'Choose someone else');
    wireMore(host, j.id);
    var d = await api({ op: 'route', job: j.id });
    if (!document.contains(host) || window._bpProjId !== j.id) return;
    if (onNow(curJob(j.id) || j).length) return drawOn(host, curJob(j.id), onNow(curJob(j.id)));
    if (!d.ok) return plain(host, j.id);
    d._at = Date.now(); C.route[j.id] = d; recoDraw(host, d);
  };

  /* One-tap Assign for a job that is not open in the project sheet (the map's
     panel and Plan the day): the same bpProjCrewSet path the Crew tab uses,
     pointed at that job for the call. Drops the cached ranking for the job. */
  function assignEmp(jobId, empId) {
    if (!window.bpProjCrewSet || !jobId || !empId) return false;
    var was = window._bpProjId;
    window._bpProjId = jobId;
    try { bpProjCrewSet(empId, true); } finally { window._bpProjId = was; }
    delete C.route[jobId];
    return onJob(curJob(jobId), { kind: 'employee', id: empId });
  }
  /* shared with portal/aiceo-map.js */
  C.css = css; C.esc = esc; C.money = money; C.srcBadge = srcBadge; C.initials = initials;
  C.follow = follow; C.onJob = onJob; C.curJob = curJob; C.allowed = allowed; C.assignEmp = assignEmp;
  C.assignCrew = assignCrew; C.crewAv = crewAv; C.crewTrade = crewTrade; C.crewMembers = crewMembers;

  /* ------------------------------------------------------ dashboard card --- */
  window.bpCeoDashCard = function (row) {
    css();
    if (!allowed() || row === undefined) return '';
    var st = (row && row.stats) || {}, all = st.attention || [], items = all.slice(0, 3), crit = +st.critical || 0;
    C.dash = items;
    var open = false; try { open = localStorage.getItem('bp-cd-bar') === '1'; } catch (e) {}
    var it = function (x, i) { return '<button type="button" class="cd-it' + (x.sev === 'high' ? ' hi' : '') + '" data-cd="' + i + '"><span class="ms">' + esc(x.icon || 'flag') + '</span><span class="cd-tx"><b>' + esc(x.title) + '</b><small>' + esc(x.detail || '') + '</small></span><span class="ms go">chevron_right</span></button>'; };
    var msg = !row ? 'I haven’t read your business yet. Open me and I’ll tell you the 3 things to do first.'
      : crit ? crit + ' thing' + (crit > 1 ? 's need' : ' needs') + ' you today. Start here:'
      : items.length ? 'Nothing urgent. A few things worth a look:' : 'Nothing urgent today. You’re clear.';
    setTimeout(wireDash, 0);
    return '<section class="bpx-panel ceo-dash' + (open ? ' on' : '') + '" aria-label="AI CEO">'
      + '<button type="button" class="cd-top" id="cdTog" aria-expanded="' + open + '" aria-controls="cdMore"><span class="cd-av"><span class="ms">auto_awesome</span></span><span class="cd-who"><b>AI CEO</b><small>' + (row ? (crit ? crit + ' need' + (crit > 1 ? '' : 's') + ' you today · ' : '') + 'Briefing · ' + fmtDay(row.day) : 'Not run yet') + '</small></span>'
      + '<span class="cd-tl">' + (open ? 'Show less' : 'Show more') + '</span><span class="ms cd-chev">expand_more</span></button>'
      + '<div class="cd-more" id="cdMore"' + (open ? '' : ' hidden') + '>'
      + '<p class="cd-msg">' + msg + '</p>'
      + (items.length ? '<div class="cd-list">' + items.map(it).join('') + '</div>' : '')
      + '<form class="cd-ask" onsubmit="return false"><input id="cdQ" maxlength="1000" placeholder="Ask your AI CEO…" aria-label="Ask your AI CEO"><button type="submit" aria-label="Send"><span class="ms">arrow_upward</span></button></form>'
      + '<button type="button" class="bpx-linkbtn cd-open" onclick="bpNav(\'aiteam\')">Open the AI CEO</button>'
      + '</div></section>';
  };
  function wireDash() {
    document.querySelectorAll('[data-cd]').forEach(function (b) { b.onclick = function () { var x = (C.dash || [])[+b.getAttribute('data-cd')]; if (x) follow(x.link, x.job); }; });
    var t = $('cdTog'), m = $('cdMore');
    if (t && m) t.onclick = function () {
      var o = m.hidden; m.hidden = !o; t.parentNode.classList.toggle('on', o); t.setAttribute('aria-expanded', o); t.querySelector('.cd-tl').textContent = o ? 'Show less' : 'Show more';
      if (o && $('cdQ')) $('cdQ').focus();
      try { localStorage.setItem('bp-cd-bar', o ? '1' : '0'); } catch (e) {}
    };
    var f = document.querySelector('.cd-ask'); if (!f) return;
    f.onsubmit = function (e) { e.preventDefault(); C.prefill = ($('cdQ').value || '').trim(); bpNav('aiteam'); return false; };
  }
})();
