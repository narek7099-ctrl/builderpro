#!/usr/bin/env node
/* Recheck the public contractor records and load what changed. Runs every 3 hours on GitHub
 * (.github/workflows/data-refresh.yml); see supabase/migrations/20270101000000_data_refresh.sql.
 *
 *   node tools/data-refresh.cjs            on GitHub: check everything, load what is new
 *   node tools/data-refresh.cjs --dry      on GitHub: say what the license file would change, write nothing
 *   node tools/data-refresh.cjs --rows master.csv out.ndjson [--cut]    turn a file into rows and stop (tests)
 *
 * State license file: the first part of the file is enough to see its newest date. A new file is
 * downloaded once; the state's site ends downloads at 150 seconds, so whatever arrived is loaded (every whole
 * line is good, and the file is in license-number order) and the next run goes on for the rest.
 * Permits: San Francisco and Los Angeles are rebuilt when the city says the data changed (San Diego
 * County and Marin are done by the database's own schedule). Street addresses are never sent.
 */
const fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const FN = 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/data-refresh';
const LIST = 'https://www.cslb.ca.gov/OnlineServices/DataPortal/DownLoadFile.ashx?fName=MasterLicenseData&type=C';
const DRY = process.argv.includes('--dry');

/* one CSV record at a time (quoted fields may hold commas and line breaks) */
function* records(text) {
  let i = 0, f = '', row = [], q = false;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = ''; yield row; row = [];
    } else f += c;
  }
  if (f || row.length) { row.push(f); yield row; }
}

/* the same as public.bp_norm() in supabase/migrations/20261209000000_ca_licenses.sql */
const norm = (s) => (' ' + String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ') + ' ')
  .replace(/ (the|llc|l l c|inc|incorporated|corp|corporation|co|company|ltd|limited|lp|llp|pc|dba)(?= )/g, ' ')
  .replace(/\s+/g, ' ').trim();

const day = (s) => { // " 01/31/2027" -> "2027-01-31"
  const m = /^(\d{1,2})\/(\d{1,2})\/((?:19|20)\d{2})$/.exec(String(s || '').trim());
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
};
const classes = (s) => [...new Set(String(s || '').toUpperCase().split(/[|,;]+/).map((x) => x.replace(/[\s-]+/g, '')).filter((x) => /^(A|B\d?|C\d{1,2}|D\d{1,2}|ASB|HAZ)$/.test(x)))];
const int = (s) => { const t = String(s || '').replace(/[^\d.]/g, ''); return t ? Math.round(Number(t)) : null; };

/* the file's text -> rows, in the file's order. cut: the download stopped early, so the last line is dropped */
function licRows(text, cut) {
  text = text.replace(/^\uFEFF/, '');
  const it = records(text);
  const first = it.next().value; if (!first) return [];   // an empty file: the state's site sent nothing
  const head = first.map((h) => h.trim());
  const need = ['BUS-NAME-2', 'LicenseNo', 'LastUpdate', 'BusinessName', 'FullBusinessName', 'City', 'County', 'ZIPCode', 'BusinessPhone', 'BusinessType', 'IssueDate', 'ReissueDate', 'ExpirationDate', 'InactivationDate', 'ReactivationDate', 'PendingSuspension', 'PendingClassRemoval', 'PrimaryStatus', 'SecondaryStatus', 'Classifications(s)', 'AsbestosReg', 'WorkersCompCoverageType', 'WCInsuranceCompany', 'WCEffectiveDate', 'WCExpirationDate', 'WCCancellationDate', 'WCSuspendDate', 'CBSuretyCompany', 'CBEffectiveDate', 'CBCancellationDate', 'CBAmount', 'WBSuretyCompany', 'WBEffectiveDate', 'WBCancellationDate', 'WBAmount', 'DBSuretyCompany', 'DBEffectiveDate', 'DBCancellationDate', 'DBAmount', 'DateRequired', 'DBBondReason', 'DBCaseNo'];
  const ix = {}; for (const n of need) { ix[n] = head.indexOf(n); if (ix[n] < 0) { throw new Error('column not found: ' + n); } }
  const rows = []; let seen = 0; const st = {};
  for (const r of it) {
    if (r.length < 20) continue;
    seen++;
    const g = (n) => String(r[ix[n]] || '').replace(/\s+/g, ' ').trim();
    const lic = g('LicenseNo').replace(/\D/g, '').replace(/^0+/, '');
    if (!/^\d{3,8}$/.test(lic)) continue;
    const status = g('PrimaryStatus'); st[status] = (st[status] || 0) + 1;
    rows.push({
      lic, name: (g('FullBusinessName') || g('BusinessName')).slice(0, 160), city: g('City').slice(0, 80), zip: g('ZIPCode').slice(0, 5), county: g('County').slice(0, 60),
      phone: g('BusinessPhone').replace(/\D/g, '').slice(-10), classes: classes(g('Classifications(s)')), issued: day(g('IssueDate')), expires: day(g('ExpirationDate')),
      status, status2: g('SecondaryStatus'), btype: g('BusinessType'), reissued: day(g('ReissueDate')), inactive_on: day(g('InactivationDate')), reactive_on: day(g('ReactivationDate')),
      pend_susp: day(g('PendingSuspension')), pend_class: day(g('PendingClassRemoval')), asbestos: g('AsbestosReg'),
      wc_type: g('WorkersCompCoverageType'), wc_co: g('WCInsuranceCompany'), wc_from: day(g('WCEffectiveDate')), wc_to: day(g('WCExpirationDate')), wc_cancel: day(g('WCCancellationDate')), wc_susp: day(g('WCSuspendDate')),
      cb_co: g('CBSuretyCompany'), cb_from: day(g('CBEffectiveDate')), cb_cancel: day(g('CBCancellationDate')), cb_amount: int(g('CBAmount')),
      lb_co: g('WBSuretyCompany'), lb_from: day(g('WBEffectiveDate')), lb_cancel: day(g('WBCancellationDate')), lb_amount: int(g('WBAmount')),
      db_co: g('DBSuretyCompany'), db_from: day(g('DBEffectiveDate')), db_cancel: day(g('DBCancellationDate')), db_amount: int(g('DBAmount')), db_required: day(g('DateRequired')), db_reason: g('DBBondReason'), db_case: g('DBCaseNo'),
      updated: day(g('LastUpdate')),
      norms: [...new Set([norm(g('BusinessName')), norm(g('BUS-NAME-2')), norm(g('FullBusinessName'))].filter((x) => x.length >= 3))],
    });
  }
  if (cut) rows.pop();
  return rows;
}

async function token() {
  const u = process.env.ACTIONS_ID_TOKEN_REQUEST_URL, t = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!u || !t) throw new Error('not running on GitHub with id-token: write');
  const r = await fetch(u + '&audience=builderpro-data-refresh', { headers: { Authorization: 'bearer ' + t }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('GitHub token ' + r.status);
  return (await r.json()).value;
}
let tok = '', tokAt = 0;
async function call(body) {
  for (let n = 1; ; n++) {
    let r, d = {};
    // every wait has a limit: after the long download an old connection could hang for minutes
    try { if (Date.now() - tokAt > 180000) { tok = await token(); tokAt = Date.now(); } r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-gh-token': tok }, body: JSON.stringify(body), signal: AbortSignal.timeout(100000) }); d = await r.json().catch(() => ({})); } catch (e) { d = { error: String(e.message || e) }; }
    if (r && r.ok && d.ok) return d;
    if ((r && r.status < 500) || n >= 4 || /nearly full/.test(d.error || '')) throw new Error(`${body.op}: ${r ? r.status : ''} ${d.error || ''}`);
    await new Promise((s) => setTimeout(s, 4000 * n));
  }
}
const newest = (rows) => { const t = new Date().toISOString().slice(0, 10); return rows.map((x) => x.updated || '').filter((x) => x <= t).sort().pop() || ''; };

// one row per license, in order: when a license is listed twice the one changed last counts (the later one if the same day)
function tidy(rows) {
  const by = new Map(); let moved = 0, at = 0, twice = 0, differ = 0, prev = '';
  rows.forEach((x, i) => {
    if (x.lic <= prev) { if (!moved++) at = i; } prev = x.lic;
    const o = by.get(x.lic);
    if (o) { twice++; if (JSON.stringify(o) !== JSON.stringify(x)) differ++; if ((x.updated || '') < (o.updated || '')) return; }
    by.set(x.lic, x);
  });
  return { rows: moved ? [...by.values()].sort((a, b) => (a.lic < b.lic ? -1 : 1)) : rows, moved, at, twice, differ };
}

async function licenses(st) {
  // the first 3 MB: about 9,000 licenses, of which some change every working day
  const head = spawnSync('bash', ['-c', `curl -s -m 60 --http1.1 "${LIST}" | head -c 3000000`], { maxBuffer: 8e6 }).stdout.toString('utf8');
  const h = licRows(head, true), date = newest(h);
  if (h.length < 3000 || !date) throw new Error('the state site sent ' + (h.length ? 'only ' + h.length + ' rows' : 'an empty file') + '; trying again next time');
  const same = st.source_date === date;
  console.log(`state license file: newest change ${date}; loaded so far: ${st.source_date || 'none'}${st.complete ? ' (all of it)' : st.through ? ' up to #' + st.through : ''}`);
  if (same && st.complete && !DRY) return call({ op: 'note', src: 'lic' });
  if (st.source_date && st.source_date > date) return call({ op: 'note', src: 'lic' });
  // go easy on the state's site: at most one long download every 5 hours for the same file
  if (same && st.tried_at && Date.now() - Date.parse(st.tried_at) < 5 * 36e5 && !DRY) { console.log('tried recently, waiting'); return call({ op: 'note', src: 'lic' }); }
  const file = path.join(process.env.RUNNER_TEMP || '/tmp', 'master.csv');
  const c = spawnSync('curl', ['-s', '-m', '280', '--http1.1', '-o', file, '-w', '%{http_code} %{size_download} %{time_total}', LIST]);
  let rows = licRows(fs.readFileSync(file, 'utf8'), c.status !== 0);
  const complete = c.status === 0 && rows.length > 230000, end = rows.length ? rows[rows.length - 1].lic : '';
  console.log(`${new Date().toISOString().slice(11, 19)} downloaded ${c.stdout}: ${rows.length} licenses, ${complete ? 'complete' : 'cut off after #' + end}`);
  if (rows.length < 5000) throw new Error('unexpected file: not loaded');
  const t = tidy(rows); rows = t.rows;
  if (t.moved || t.twice) console.log(`${t.moved} rows out of order (first after row ${t.at}), ${t.twice} licenses listed twice, ${t.differ} of them with different details`);
  if (!DRY) await call({ op: 'note', src: 'lic', tried: true });
  // a whole file is always loaded whole; only a cut-off one carries on from the last place
  const from = same && !complete && !t.moved ? String(st.through || '') : '';
  rows = rows.filter((x) => x.lic > from);
  let n = 0, l = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    const part = rows.slice(i, i + 1000), d = await call({ op: 'lic', rows: part, date, dry: DRY });
    n += d.detail; l += d.licenses;
    // remember the place every so often, so a stopped run loses little
    if (!DRY && !t.moved && (i / 1000) % 20 === 19) await call({ op: 'note', src: 'lic', source_date: date, through: part[part.length - 1].lic, complete: false });
  }
  console.log(`${DRY ? 'would change' : 'changed'} ${n} license records, ${l} in the search list`);
  const through = t.moved && !complete ? '' : rows.length ? rows[rows.length - 1].lic : from;
  if (!DRY) await call({ op: 'note', src: 'lic', source_date: date, through, complete, changed: (same ? +st.changed || 0 : 0) + n });
}

const CITY = { sf: { host: 'data.sfgov.org', ids: ['i98e-djp9'], days: 1 }, la2: { host: 'data.lacity.org', ids: ['3f9m-afei'], days: 7 } };
async function permits(src, st) {
  const c = CITY[src], marks = [];
  for (const id of c.ids) {
    const r = await fetch(`https://${c.host}/resource/${id}.json?$select=max(:updated_at) as u`, { signal: AbortSignal.timeout(60000) }), d = r.ok ? await r.json() : [];
    if (!d[0] || !d[0].u) throw new Error(`${src}: no update mark (${r.status})`);
    marks.push(String(d[0].u).replace(/[^\w-]/g, ''));
  }
  const stamp = marks.join(','), fresh = st.stamp !== stamp && (!st.tried_at || Date.now() - Date.parse(st.tried_at) > (c.days - 0.2) * 864e5);
  console.log(`${src} permits: city's mark ${stamp}${fresh ? '' : ', nothing to load'}`);
  if (!fresh || DRY) return DRY ? null : call({ op: 'note', src });
  const dir = path.join(process.env.RUNNER_TEMP || '/tmp', 'permits'); fs.mkdirSync(dir, { recursive: true });
  execFileSync('python3', ['-I', path.join(__dirname, 'permit-outcomes.py'), '--src', src, '--dir', dir], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 15 * 60000 });
  const rows = fs.readFileSync(path.join(dir, `out-${src}.ndjson`), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x));
  if (rows.length < (src === 'sf' ? 25000 : 3000)) throw new Error(`${src}: only ${rows.length} contractors, not loaded`);
  for (let i = 0; i < rows.length; i += 2000) await call({ op: 'permits', src, rows: rows.slice(i, i + 2000) });
  console.log(`${src}: sent ${rows.length} contractors`);
  return call({ op: 'note', src, stamp, tried: true });
}

module.exports = { licRows, newest, tidy };
if (require.main === module) (async () => {
  const r = process.argv.indexOf('--rows');
  if (r > 0) { const x = licRows(fs.readFileSync(process.argv[r + 1], 'utf8'), process.argv.includes('--cut')); fs.writeFileSync(process.argv[r + 2], x.map((y) => JSON.stringify(y)).join('\n') + '\n'); console.log(x.length, newest(x)); return; }
  const st = Object.fromEntries((await call({ op: 'state' })).checks.map((x) => [x.src, x]));
  let bad = 0;
  for (const [name, f] of [['licenses', () => licenses(st.lic || {})], ['sf', () => permits('sf', st.sf || {})], ['la2', () => permits('la2', st.la2 || {})]]) {
    try { await f(); } catch (e) { bad++; console.error(name + ' failed:', e.message); }
  }
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
