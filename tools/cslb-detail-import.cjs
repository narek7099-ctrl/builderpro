#!/usr/bin/env node
/* Load the rest of the state license record into public.ca_license_detail
 * (supabase/migrations/20261218000000_ca_license_detail.sql).
 *
 *   1. Download the "License Master" CSV (free):
 *      https://www.cslb.ca.gov/OnlineServices/DataPortal/DownLoadFile.ashx?fName=MasterLicenseData&type=C
 *      (about 77 MB and 241,000 lines; a shorter file is a cut-off download, try again)
 *   2. Arm the loader: put the SHA-256 of a long random key in public.ai_config
 *      (key 'ca_detail_import_sha'). --make-key writes a new key to the file named by CA_DETAIL_KEY_FILE
 *      and prints only its SHA-256.
 *   3. CA_DETAIL_KEY_FILE=<that file> node tools/cslb-detail-import.cjs master.csv [--dry] [--as-of 2026-12-09]
 *   4. Disarm: set that ai_config value back to ''.
 *
 * Every license in the file is sent, in good standing or not. Keeps city, ZIP and county, never the street
 * address. --dry prints a few rows and the counts, and sends nothing.
 */
const fs = require('fs');
const crypto = require('crypto');
const KEYFILE = process.env.CA_DETAIL_KEY_FILE || '';
if (process.argv.includes('--make-key')) {
  if (!KEYFILE) { console.error('set CA_DETAIL_KEY_FILE'); process.exit(1); }
  const k = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(KEYFILE, k, { mode: 0o600 });
  console.log(crypto.createHash('sha256').update(k).digest('hex'));
  process.exit(0);
}
const FILE = process.argv[2];
const DRY = process.argv.includes('--dry');
const ASOF = process.argv.includes('--as-of') ? process.argv[process.argv.indexOf('--as-of') + 1] : '';
const URL = process.env.CA_DETAIL_URL || 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/ca-detail-import';
if (!FILE) { console.error('usage: node tools/cslb-detail-import.cjs master.csv [--dry] [--as-of YYYY-MM-DD]'); process.exit(1); }
const KEY = !DRY && KEYFILE ? fs.readFileSync(KEYFILE, 'utf8').trim() : '';
if (!DRY && !KEY) { console.error('set CA_DETAIL_KEY_FILE'); process.exit(1); }

function* records(text) {
  let i = 0, f = '', row = [], q = false;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; yield row; row = []; }
    else f += c;
  }
  if (f || row.length) { row.push(f); yield row; }
}
const day = (s) => { // " 01/31/2027" -> "2027-01-31"
  const m = /^(\d{1,2})\/(\d{1,2})\/((?:19|20)\d{2})$/.exec(String(s || '').trim());
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
};
const classes = (s) => [...new Set(String(s || '').toUpperCase().split(/[|,;]+/).map((x) => x.replace(/[\s-]+/g, '')).filter((x) => /^(A|B\d?|C\d{1,2}|D\d{1,2}|ASB|HAZ)$/.test(x)))];
const int = (s) => { const t = String(s || '').replace(/[^\d.]/g, ''); return t ? Math.round(Number(t)) : null; };

const text = fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '');
const it = records(text);
const head = it.next().value.map((h) => h.trim());
const need = ['LicenseNo', 'LastUpdate', 'BusinessName', 'FullBusinessName', 'City', 'County', 'ZIPCode', 'BusinessPhone', 'BusinessType', 'IssueDate', 'ReissueDate', 'ExpirationDate', 'InactivationDate', 'ReactivationDate', 'PendingSuspension', 'PendingClassRemoval', 'PrimaryStatus', 'SecondaryStatus', 'Classifications(s)', 'AsbestosReg', 'WorkersCompCoverageType', 'WCInsuranceCompany', 'WCEffectiveDate', 'WCExpirationDate', 'WCCancellationDate', 'WCSuspendDate', 'CBSuretyCompany', 'CBEffectiveDate', 'CBCancellationDate', 'CBAmount', 'WBSuretyCompany', 'WBEffectiveDate', 'WBCancellationDate', 'WBAmount', 'DBSuretyCompany', 'DBEffectiveDate', 'DBCancellationDate', 'DBAmount', 'DateRequired', 'DBBondReason', 'DBCaseNo'];
const ix = {}; for (const n of need) { ix[n] = head.indexOf(n); if (ix[n] < 0) { console.error('column not found:', n, '\nheader:', head.join(' | ')); process.exit(1); } }
const loadedAt = (ASOF && /^\d{4}-\d\d-\d\d$/.test(ASOF) ? ASOF + 'T12:00:00Z' : new Date().toISOString().replace(/\.\d+Z$/, 'Z'));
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
    updated: day(g('LastUpdate')), loaded_at: loadedAt,
  });
}
console.log(`read ${seen} licenses, sending ${rows.length}; in good standing ${st.CLEAR || 0}, not ${rows.length - (st.CLEAR || 0)}`);
if (seen < 200000) { console.error('fewer than 200,000 licenses: the download was probably cut off. Nothing sent.'); process.exit(1); }
if (DRY) { console.log(JSON.stringify(rows.filter((x) => x.db_reason).slice(0, 2).concat(rows.slice(0, 1)), null, 1)); process.exit(0); }

(async () => {
  for (let i = 0; i < rows.length; i += 2000) {
    const batch = rows.slice(i, i + 2000);
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-import-key': KEY }, body: JSON.stringify({ rows: batch }) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.ok) break;
        if (r.status === 401 || r.status === 403) { console.error('refused:', d.error || r.status); process.exit(1); }
        throw new Error(`${r.status} ${d.error || ''}`);
      } catch (e) {
        if (attempt >= 4) { console.error('failed at row', i, String(e.message || e)); process.exit(1); }
        await new Promise((res) => setTimeout(res, 3000 * attempt));
      }
    }
    if ((i / 2000) % 10 === 0) console.log('sent', Math.min(i + 2000, rows.length));
  }
  console.log('done, sent', rows.length);
})();
