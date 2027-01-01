/* Made by tools/build-score.py from site/market.html: do not edit. */
window.BPScore=(function(){'use strict';
function title(s) { return String(s || '').toLowerCase().replace(/\b([a-z])/g, function (m) { return m.toUpperCase(); }).replace(/\b(Llc|Inc|Hvac|Dba|Ii|Iii|Usa|Ca)\b/g, function (m) { return m.toUpperCase(); }).replace(/\bDBA\b/g, 'dba').replace(/(['\u2019])([A-Z])\b/g, function (m, q, c) { return q + c.toLowerCase(); }); }
var S = { home: false, nearGuess: false, num: {}, q: '', near: '', id: '', view: '', res: null, busy: false, err: '', shown: 12, f: {}, sort: 'best', session: null, saved: [], savedLoaded: false, menu: false, mapOn: false };
function meta() { return S.session && S.session.user && S.session.user.user_metadata || {}; }
function first() { var n = String(meta().full_name || '').trim(); return n ? n.split(/\s+/)[0] : ''; }
var phone = function () { return window.matchMedia('(max-width:640px)').matches; };
var CA_LABEL = { A: 'General engineering', B: 'General building', B2: 'Residential remodeling', C2: 'Insulation', C4: 'Boilers', C5: 'Framing', C6: 'Cabinets & millwork', C7: 'Low voltage', C8: 'Concrete', C9: 'Drywall', C10: 'Electrical', C11: 'Elevators', C12: 'Grading & paving',
  C13: 'Fencing', C15: 'Flooring', C16: 'Fire protection', C17: 'Glass & windows', C20: 'HVAC', C21: 'Demolition', C22: 'Asbestos', C23: 'Ornamental metal', C27: 'Landscaping', C28: 'Locks & security', C29: 'Masonry', C31: 'Traffic control', C32: 'Parking & highway',
  C33: 'Painting', C34: 'Pipelines', C35: 'Plastering', C36: 'Plumbing', C38: 'Refrigeration', C39: 'Roofing', C42: 'Sanitation', C43: 'Sheet metal', C45: 'Signs', C46: 'Solar', C47: 'Manufactured housing', C49: 'Tree service', C50: 'Reinforcing steel',
  C51: 'Structural steel', C53: 'Swimming pools', C54: 'Tile', C55: 'Water treatment', C57: 'Well drilling', C60: 'Welding', C61: 'Specialty' };
var LC = { q: '', busy: false, rows: null, pros: {} };
function lcYears(d) { var y = d ? new Date().getFullYear() - (+String(d).slice(0, 4)) : 0; return y > 0 ? y : 0; }
function lcPro(r) {
  var labels = (r.classes || []).map(function (c) { return CA_LABEL[c] || ''; }).filter(Boolean);
  var p = { kind: 'l', id: 'ca:' + r.lic, name: title(r.name), trade: labels.slice(0, 2).join(' · ') || (r.status === 'REVOKED' ? 'Contractor license' : 'Licensed contractor'), city: r.city || '', state: 'CA', zip: '', years: lcYears(r.issued), since: r.issued ? String(r.issued).slice(0, 4) : '', expires: r.expires || '', issued: r.issued || '', status: r.status || '', off: licOff(r.status),
    workers: r.wc === 'insured', bonded: !!r.bonded, lic: String(r.lic), phone: '', check: 'https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/LicenseDetail.aspx?LicNum=' + encodeURIComponent(r.lic), match: '', rvOn: typeof r.revoked === 'string' ? r.revoked : '', rvOff: r.status === 'REVOKED' };
  LC.pros[p.id] = p; return p;
}
var ST_WHY = { 'Contr Bond Susp': 'no contractor bond is on file', 'Work Comp Susp': 'no workers\' comp coverage is on file', 'Liab Ins Susp': 'the liability insurance an LLC must carry isn\'t on file', 'Susp - No Qualifier': 'nobody is listed as the license\'s qualifying person', 'EMP/WK Bnd Susp': 'the worker bond an LLC must carry isn\'t on file' };
var ST_HIDE = /fam/i;
function licOff(s) { return !!s && !/^(clear|active)$/i.test(String(s)); }
function dAt(s) { var d = s ? new Date(String(s).slice(0, 10) + 'T12:00:00') : null; return d && !isNaN(d) ? d : null; }
var IN_MIN = 10, IN_ASK_MIN = 20, IN_ASK_PERMITS = 5;   /* show from 10 results; judge from 20, and call it low only across 5+ permits (one hard job isn't a pattern) */
var IN_AREA = { insp: ['City of Los Angeles', 'Los Angeles', .55, .72, .64, .81], insp_sdc: ['San Diego County', 'San Diego County', .54, .72, .63, .80, ' Commercial permits aren\'t counted here: the county books progress visits on big jobs as fails.'], insp_marin: ['Marin County', 'Marin County', .84, .95, .91, .99] };
function inspAll(p) {
  var E = (p && p.extra) || {}, out = [];
  Object.keys(IN_AREA).forEach(function (k) {
    var x = E[k], n = x ? +x.n || 0 : 0, A = IN_AREA[k]; if (n < IN_MIN) return;
    var ok = Math.min(+x.ok || 0, n), r = ok / n;
    out.push({ k: k, where: A[0], who: A[1], more: A[6] || '', typ: [Math.round(100 * A[4]), Math.round(100 * A[5])], n: n, ok: ok, fix: n - ok, pct: Math.round(100 * r), low: n >= IN_ASK_MIN && (+x.permits || 0) >= IN_ASK_PERMITS && r < A[2], high: n >= IN_ASK_MIN && r >= A[3], permits: +x.permits || 0, first: x.first_on || '', last: x.last_on || '' });
  });
  return out.sort(function (a, b) { return b.n - a.n; });
}
function inspOf(p) {
  var a = inspAll(p); if (!a.length) return null;
  var lo = a.filter(function (x) { return x.low; })[0];
  return Object.assign({}, lo || a[0], { low: !!lo, high: !lo && a[0].high, areas: a });
}
function solarOf(p) { var x = p && p.extra && p.extra.solar; return x && +x.n >= 1 ? x : null; }
function debarOf(p) {
  var a = ((p && p.flags) || []).filter(function (g) { return g && g.kind === 'debar' && dAt(g.from); }), now = new Date();
  var live = a.filter(function (g) { return !dAt(g.to) || dAt(g.to) >= now; });
  return { all: a, on: live.filter(function (g) { return !g.stayed; })[0] || null, stayed: live.filter(function (g) { return g.stayed; })[0] || null, past: a.filter(function (g) { return dAt(g.to) && dAt(g.to) < now; }) };
}
function recFlags(p) {
  var m = p.more || {}, st = String(p.status || m.status || ''), off = licOff(st), file = dAt(p.asOf) || new Date();
  var s2 = String(m.status2 || '').split('|').map(function (x) { return x.trim(); }).filter(Boolean);
  var has = function (re) { return s2.some(function (x) { return re.test(x); }); };
  var db = m.db && (m.db.required || m.db.from || m.db.reason) ? m.db : null, dbEnd = db ? dAt(db.cancel) : null;
  var ps = dAt(m.pend_susp), ina = dAt(m.inactive_on), rea = dAt(m.reactive_on), wcTo = dAt(m.wc_to);
  return { off: off, label: off && !ST_HIDE.test(st) ? st : '', why: ST_WHY[st] || '', db: db, dbOpen: !!(db && (!dbEnd || dbEnd > file)),
    prob: has(/7073/), pcase: has(/pending case/i), renew: has(/^renewal rec/i),
    psusp: ps && ps >= file ? m.pend_susp : '', inactive: !off && ina && (!rea || rea < ina) ? m.inactive_on : '',
    wcPend: has(/^wc susp pend/i) || !!(p.workers && /insurance/i.test(m.wc_type || '') && wcTo && wcTo < file),
    pend: s2.filter(function (x) { return /pend|pnd/i.test(x) && !/^wc susp pend|pending case/i.test(x) && !ST_HIDE.test(x); }) };
}
function fmtTel(s) { var d = String(s || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : String(s || ''); }
function soon(pr, ms) { return Promise.race([pr, new Promise(function (ok) { setTimeout(function () { ok(null); }, ms); })]); }
var BS = [['lic', 25, 'verified', 'License in good standing', 'Full points for an active license with nothing flagged by the state. Fewer if it expires within 60 days, if the board lists a disciplinary bond, probation, or a pending case or suspension, if the state Labor Commissioner has barred them from public works jobs, or if the board listed the license as revoked in the past. None if it shows as expired, suspended or revoked.'],
  ['yrs', 25, 'workspace_premium', 'Years licensed', 'More years with a California license earn more, up to 25 years.'],
  ['wc', 15, 'health_and_safety', 'Workers\' comp', 'Full points when workers\' comp insurance is on file with the state. About half when they\'re exempt because they have no employees. None when the state says there\'s no current coverage.'],
  ['bond', 10, 'shield', 'Contractor bond', 'Full points when the bond California requires is on file.'],
  ['permits', 15, 'description', 'Permits and inspections', 'More permits on record, and recent ones, earn more. Where a city or county publishes how the work turned out, work that inspectors signed off earns a little more, and many expired permits or far more corrections than most earns less. No permits in the areas we cover counts as the middle, not zero.'],
  ['rev', 10, 'star', 'Homeowner reviews', 'Reviews left here by homeowners. No reviews yet counts as the middle, not zero.']];
function bscore(p, rvd) {
  if (!p || (p.kind === 'm' && !p.rec) || !p.lic) return null;
  var rn = rvd && rvd.n ? +rvd.n : p.ext ? 0 : +p.count || 0, ra = rvd && rvd.n ? +rvd.avg : p.ext ? 0 : +p.rating || 0, key = rn + ':' + ra + ':' + (p.facts ? 1 : 0) + ':' + (p.more ? 1 : 0) + ':' + (p.extra ? 1 : 0) + ':' + (p.flags ? 1 : 0) + ':' + (p.revoked ? 1 : 0) + ':' + (p.status || '');
  if (p._bk === key && p._bs) return p._bs;
  var exp = p.expires ? new Date(p.expires + 'T12:00:00') : null, now = Date.now(), ok = exp && !isNaN(exp);
  var fl = recFlags(p), off = fl.off, expired = !!(ok && exp < now), soon = !!(ok && !expired && exp - now < 60 * 864e5 && !fl.renew);
  var F = p.facts && +p.facts.permits ? p.facts : null, yrs = Math.max(0, +p.years || 0), pt = {}, mid = {}, held = 0;
  pt.lic = expired || off || p.rvOff ? 0 : soon ? 18 : 25;
  if (pt.lic) {   /* the most serious thing the board has flagged sets the ceiling for this part */
    var top = fl.inactive ? 10 : fl.dbOpen ? 12 : fl.prob || fl.pcase || debarOf(p).on || p.revoked ? 15 : fl.psusp ? 18 : fl.db || fl.pend.length ? 20 : 25;
    if (top < pt.lic) { pt.lic = top; held = 1; }
  }
  pt.yrs = Math.round(5 + 20 * Math.sqrt(Math.min(yrs, 25) / 25));  /* a brand-new license alone never drops below "limited record" */
  pt.wc = p.wc === 'none' ? 0 : p.workers ? (fl.wcPend ? 10 : 15) : 8;
  pt.bond = p.bonded ? 10 : 0;
  if (p.rvOff) pt.yrs = pt.wc = pt.bond = 0;   /* a revoked license earns nothing for the license itself */
  /* work on record: permits, or solar systems when the state lists more of those. Where a city publishes how the
     work turned out, it moves this part a little: up to 1 more for work that was signed off and inspections that
     passed, and up to 4 fewer for many expired permits or far more corrections than most. */
  var sol = solarOf(p), vol = Math.max(F ? +F.permits : 0, sol ? +sol.n : 0), rec = !!((F && +F.recent > 0) || (sol && +sol.recent > 0)), q = 0, so = signoff(F), ins = inspOf(p);
  if (so && so.j >= PO_ASK_MIN) q += so.ask ? -3 : so.pct >= 80 ? 1 : 0;
  if (ins) q += ins.low ? -2 : ins.high ? 1 : 0;
  q = Math.max(-4, Math.min(1, q));
  if (vol) pt.permits = Math.max(0, Math.min(15, Math.round(7 + 6 * Math.min(1, Math.log(1 + vol) / Math.log(151)) + (rec ? 2 : 0)) + q)); else { pt.permits = 7; mid.permits = 1; }
  if (rn) pt.rev = Math.max(0, Math.min(10, Math.round((10 + ra * 2 * rn) / (2 + rn)))); else { pt.rev = 5; mid.rev = 1; }
  var sum = 0; BS.forEach(function (b) { sum += pt[b[0]]; });
  var down = expired || off || p.rvOff, sc = down ? Math.min(sum, 40) : sum;
  var label = p.rvOff ? 'License revoked' : off ? 'License suspended' : expired ? 'License not current' : sc >= 90 ? 'Excellent record' : sc >= 80 ? 'Strong record' : sc >= 70 ? 'Good record' : sc >= 60 ? 'Limited record' : 'Needs a closer look';
  p._bk = key; p._bs = { s: sc, pt: pt, mid: mid, q: q, cap: down && sum > 40, off: off, rv: !!p.rvOff, held: held, label: label, t: sc >= 80 ? 'hi' : sc >= 70 ? 'mid' : 'lo' };
  return p._bs;
}
var BR_REC = 5, BR_W = { bp: 1 };
function brate(p, rvd) {
  var b = bscore(p, rvd); if (!b) return null;
  var down = /^License (revoked|suspended|not current)/.test(b.label);
  var rec = b.s - b.pt.rev + 5; if (down) rec = Math.min(rec, 40);
  var rs = Math.max(1, Math.min(5, rec / 20));
  var rn = rvd && rvd.n ? +rvd.n : p.ext ? 0 : +p.count || 0, ra = rvd && rvd.n ? +rvd.avg : p.ext ? 0 : +p.rating || 0, w = rn * BR_W.bp;
  var r = rn && ra ? (rs * BR_REC + ra * w) / (BR_REC + w) : rs;
  if (down) r = Math.min(r, 2);
  r = Math.max(1, Math.min(5, Math.round(r * 10) / 10));
  return { r: r, n: rn, rec: Math.round(rs * 10) / 10, down: down };
}
var PO_MIN = 5, PO_ASK_MIN = 10, PO_ASK = 1 / 3;   /* ask when a third or more expired: about 1 in 10 San Francisco contractors, 1 in 7 in San Diego County, fewer in Los Angeles */
function signoff(F) {
  var j = F ? +F.judged || 0 : 0; if (j < PO_MIN) return null;
  var d = +F.done || 0, x = +F.expired || 0;
  return { j: j, d: d, x: x, pct: Math.round(100 * d / j), ask: j >= PO_ASK_MIN && x / j >= PO_ASK };
}
var A = { mode: 'up', why: '', then: null, err: '', busy: false };
function fromReport(r){var p = Object.assign({}, lcPro(r)); p.phone = fmtTel(r.phone); p.zip = r.zip || ''; p.wc = r.wc || ''; p.facts = r.facts || null; p.asOf = r.as_of || ''; p.more = r.more || null; p.dba = r.dba ? title(r.dba) : ''; p.classes = r.classes || []; p.linked = r.linked || null; p.peers = r.peers || null; p.extra = r.extra || null; p.flags = r.flags || null;      p.revoked = r.revoked && r.revoked.on ? r.revoked : null; p.gone = !!r.gone; p.rvOff = !!(p.revoked && !p.revoked.back); if (p.rvOff) p.off = true;  return p;}
return {parts:BS,score:bscore,rate:brate,flags:recFlags,from:fromReport,badge:4};})();   /* badge: the stars a contractor needs to earn the website badge */
