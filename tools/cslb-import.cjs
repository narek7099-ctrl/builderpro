#!/usr/bin/env node
/* Load the California license board's list into public.ca_licenses (Find a Pro).
 *
 *   1. Download the "License Master" CSV (free) from
 *      https://www.cslb.ca.gov/onlineservices/dataportal/ContractorList
 *   2. CA_IMPORT_KEY=<the loader's one-time key> node tools/cslb-import.cjs master.csv [--dry]
 *
 * Keeps licenses in good standing that haven't expired. Keeps city, ZIP and
 * county, never the street address. Sends rows in batches of 1000 to the
 * temporary `ca-import` edge function, which only writes the board's columns
 * (an account's connection to its license is never touched by a reload).
 * --dry prints what it would send and stops.
 */
const fs = require('fs');

const FILE = process.argv[2];
const DRY = process.argv.includes('--dry');
const KEY = process.env.CA_IMPORT_KEY || '';
const URL = process.env.CA_IMPORT_URL || 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/ca-import';
if (!FILE) { console.error('usage: node tools/cslb-import.cjs master.csv [--dry]'); process.exit(1); }
if (!DRY && !KEY) { console.error('set CA_IMPORT_KEY'); process.exit(1); }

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
const day = (s) => { // "01/31/2027" or "2027-01-31" -> "2027-01-31"
  const t = String(s || '').trim(); let m;
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) return m[0];
  return null;
};
// "C-4| C16| C36| HAZ" or "C10| D63" -> ["C4","C16","C36","HAZ"], ["C10","D63"] (D = a limited specialty, e.g. D49 tree service)
const classes = (s) => [...new Set(String(s || '').toUpperCase().split(/[|,;]+/).map((x) => x.replace(/[\s-]+/g, '')).filter((x) => /^(A|B\d?|C\d{1,2}|D\d{1,2}|ASB|HAZ)$/.test(x)))];

const text = fs.readFileSync(FILE, 'utf8').replace(/^﻿/, '');
const it = records(text);
const head = it.next().value.map((h) => h.trim());
const col = (...names) => { for (const n of names) { const i = head.findIndex((h) => h.toLowerCase().replace(/[^a-z0-9]/g, '') === n.toLowerCase().replace(/[^a-z0-9]/g, '')); if (i >= 0) return i; } return -1; };
const C = {
  lic: col('LicenseNo', 'LicenseNumber', 'License Number'),
  name: col('BusinessName', 'Business Name'),
  legal: col('BUS-NAME-2', 'BusName2'), full: col('FullBusinessName', 'Full Business Name'),
  city: col('City'), zip: col('ZIPCode', 'Zip', 'ZipCode'), county: col('County'),
  phone: col('BusinessPhone', 'Phone', 'Business Phone'),
  status: col('PrimaryStatus', 'Primary Status', 'Status'),
  cls: col('Classifications(s)', 'Classifications', 'Classification(s)', 'Classification'),
  issued: col('IssueDate', 'Issue Date'), expires: col('ExpirationDate', 'Expiration Date'),
  wc: col('WorkersCompCoverageType', 'WCCoverageType', 'Workers Comp Coverage Type'),
  bond: col('CBSuretyCompany', 'CBNumber', 'ContractorBondSuretyCompany'),
};
const missing = Object.entries(C).filter(([k, v]) => v < 0 && !['legal', 'full', 'county', 'wc', 'bond'].includes(k)).map(([k]) => k);
if (missing.length) { console.error('columns not found:', missing.join(', '), '\nheader:', head.join(' | ')); process.exit(1); }

const today = new Date().toISOString().slice(0, 10);
const now = new Date().toISOString();
const rows = []; let seen = 0, skipped = 0;
for (const r of it) {
  if (r.length < 3) continue;
  seen++;
  const g = (k) => (C[k] >= 0 ? String(r[C[k]] || '').trim() : '');
  const status = g('status').toUpperCase(), exp = day(g('expires'));
  if (!/^(CLEAR|ACTIVE)/.test(status) || !exp || exp < today) { skipped++; continue; }
  // BusinessName is the name they trade under ("ARENA CONSTRUCTION CLEANUP"); BUS-NAME-2 the company's legal
  // name ("ARENA CONSTRUCTION SERVICES INC"); FullBusinessName a sole owner's name in reading order
  // ("RANDALL MARK DOCKERY" for "DOCKERY RANDALL MARK"). All of them match; the shown name is the trade
  // name, or the owner's name read normally.
  const name = g('name'), legal = g('legal'), full = g('full');
  const shown = full || name;
  const norms = [...new Set([norm(name), norm(legal), norm(full)].filter((x) => x.length >= 3))];
  const wcType = g('wc');
  rows.push({
    lic: g('lic').replace(/\D/g, ''), name: shown.slice(0, 160), dba: '', norms,
    city: g('city').slice(0, 80), zip: g('zip').slice(0, 5), county: g('county').slice(0, 60),
    phone: g('phone').replace(/\D/g, '').slice(-10), classes: classes(g('cls')), status: status.slice(0, 30),
    issued: day(g('issued')), expires: exp, wc: !wcType ? '' : /exempt/i.test(wcType) ? 'exempt' : 'insured', bonded: !!g('bond'), loaded_at: now,
  });
}
const good = rows.filter((x) => x.lic);
console.log(`read ${seen} licenses, kept ${good.length} in good standing, skipped ${skipped}`);
if (DRY) { console.log(JSON.stringify(good.slice(0, 3), null, 1)); process.exit(0); }

(async () => {
  let sent = 0;
  for (let i = 0; i < good.length; i += 1000) {
    const batch = good.slice(i, i + 1000);
    for (let tries = 0; ; tries++) {
      try {
        const r = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: KEY, rows: batch }) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.ok) break;
        throw new Error(r.status + ' ' + (d.err || ''));
      } catch (e) {
        if (tries >= 4) { console.error('batch at', i, 'failed:', e.message); process.exit(1); }
        await new Promise((s) => setTimeout(s, 2000 * (tries + 1)));
      }
    }
    sent += batch.length;
    if ((i / 1000) % 20 === 0) console.log('sent', sent);
  }
  console.log('done, sent', sent);
})();
