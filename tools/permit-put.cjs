#!/usr/bin/env node
/* Upload the rows tools/permit-outcomes.py worked out (one JSON object per line) into public.pro_permits,
 * through the pro-facts edge function's "put" op.
 *
 *   1. python3 tools/permit-outcomes.py --src all        (writes out-la.ndjson, out-la2.ndjson, out-sf.ndjson)
 *   2. Arm the loader: put the SHA-256 of a long random key in public.ai_config (key 'permit_import_sha').
 *      --make-key writes a new key to the file named by PERMIT_KEY_FILE and prints only its SHA-256.
 *   3. PERMIT_KEY_FILE=<that file> node tools/permit-put.cjs la out-la.ndjson [--dry]
 *      (src is la, la2, sf or sdc; "la" and "sdc" rows only carry the outcome counts and leave the rest of the row alone)
 *      Other records go to public.pro_extra the same way: node tools/permit-put.cjs x:insp out-insp.ndjson,
 *      x:insp_sdc out-insp-sdc.ndjson, x:insp_marin out-insp-marin.ndjson
 *      (rows are { lic, ...facts }; tools/permit-inspections.py writes them), and x:act out-activity.ndjson
 *      (tools/permit-activity.py), or x:act out-activity2.ndjson once tools/permit-jobs.py has added the
 *      kinds of jobs, job sizes and latest permit date to the same rows (an upload replaces the whole row,
 *      so always send the fuller file). The state board's revoked-license rows { lic, name, on, src } go to
 *      public.pro_revoked: node tools/permit-put.cjs r:revoked out-revoked.ndjson
 *   4. Disarm: set that ai_config value back to ''.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const KEYFILE = process.env.PERMIT_KEY_FILE || '';
if (process.argv.includes('--make-key')) {
  if (!KEYFILE) { console.error('set PERMIT_KEY_FILE'); process.exit(1); }
  const k = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(KEYFILE, k, { mode: 0o600 });
  console.log(crypto.createHash('sha256').update(k).digest('hex'));
  process.exit(0);
}
const [SRC, FILE] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const DRY = process.argv.includes('--dry');
const XKIND = /^x:(insp|insp_sdc|insp_marin|act)$/.test(SRC || '') ? SRC.slice(2) : '';
const REV = SRC === 'r:revoked';
if ((!XKIND && !REV && !['la', 'la2', 'sf', 'sdc'].includes(SRC)) || !FILE) { console.error('usage: node tools/permit-put.cjs la|la2|sf|sdc|x:insp|x:insp_sdc|x:insp_marin|x:act|r:revoked rows.ndjson [--dry]'); process.exit(1); }
const KEY = !DRY && KEYFILE ? fs.readFileSync(KEYFILE, 'utf8').trim() : '';
if (!DRY && !KEY) { console.error('set PERMIT_KEY_FILE'); process.exit(1); }
// the gateway wants the site's public key (the same one the site ships in app.html)
const ANON = /var BP_ANON="([^"]+)"/.exec(fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8'))[1];
const URL_ = process.env.PERMIT_PUT_URL || 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/pro-facts';

(async () => {
  const rows = fs.readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => XKIND || REV ? !!r.lic : r.src === SRC);
  const tot = rows.reduce((a, r) => { a.judged += r.judged || 0; a.done += r.done || 0; a.expired += r.expired || 0; a.permits += r.permits || 0; a.n += r.n || 0; return a; }, { judged: 0, done: 0, expired: 0, permits: 0, n: 0 });
  console.log(SRC, rows.length, 'licenses', JSON.stringify(tot));
  if (DRY) { console.log(rows.slice(0, 3)); return; }
  let sent = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    const batch = rows.slice(i, i + 1000);
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + ANON, 'x-import-key': KEY }, body: JSON.stringify(REV ? { op: 'putr', rows: batch } : XKIND ? { op: 'putx', kind: XKIND, rows: batch } : { op: 'put', src: SRC, rows: batch }) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.ok) { sent += d.upserted; break; }
        if (r.status === 401 || r.status === 400) { console.error('refused', r.status, JSON.stringify(d)); process.exit(1); }
        throw new Error(r.status + ' ' + JSON.stringify(d).slice(0, 200));
      } catch (e) {
        if (attempt >= 4) { console.error('failed at row', i, String(e)); process.exit(1); }
        await new Promise((res) => setTimeout(res, 3000 * (attempt + 1)));
      }
    }
    if ((i / 1000) % 10 === 0) console.log('  sent', sent);
  }
  console.log('done', SRC, sent, 'rows');
})();
