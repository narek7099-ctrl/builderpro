// Share-preview images (1200x630) for the homeowner pages: city/trade pages, contractor pages, guides, the contractor check.
// Same look as assets/og/default.png. Run: node tools/og-home.js [name ...]   (writes assets/og/h-*.jpg)
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, '..', 'assets', 'og');
const LOGO = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'assets', 'brand', 'logo-mark-256.png')).toString('base64');
const T = { roofers: ['roofers', 'roofer'], plumbers: ['plumbers', 'plumber'], electricians: ['electricians', 'electrician'], hvac: ['HVAC pros', 'HVAC contractor'],
  'general-contractors': ['general contractors', 'general contractor'], painters: ['painters', 'painter'], landscapers: ['landscapers', 'landscaper'], concrete: ['concrete pros', 'concrete contractor'],
  flooring: ['flooring pros', 'flooring contractor'], 'windows-doors': ['window installers', 'window installer'], solar: ['solar installers', 'solar installer'], pools: ['pool contractors', 'pool contractor'],
  'tree-service': ['tree services', 'tree service'], fencing: ['fence contractors', 'fence contractor'] };
const C = { check: ['Check a contractor', 'before you hire.', ['License', 'Insurance', 'Permit history', 'Free, no account']],
  pro: ["See this contractor's", 'license and permits.', ['State license', 'Bond', 'Permits on record', 'Free']],
  costs: ['What home jobs cost,', 'from real permits.', ['By year', 'By neighborhood', 'How long it takes']],
  numbers: ['California contractors,', 'by the numbers.', ['By trade', 'By county', 'Free to quote']] };
for (const k in T) { C['find-' + k] = ['Licensed ' + T[k][0], 'near you.', ['License', 'Insurance', 'Permit history', 'Free, no account']]; C['pro-' + k] = ["See this " + T[k][1] + "'s", 'license and permits.', ['State license', 'Bond', 'Permits on record', 'Free']]; }
const G = JSON.parse(fs.readFileSync(path.join(__dirname, 'og-guides.json'), 'utf8'));
for (const k in G) C['guide-' + k] = [G[k][0], G[k][1], ['California law', 'Plain words', 'Free guide']];
const TICK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0F8A6C" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12.5 5 5L20 6.500"/></svg>';
const html = ([a, b, chips]) => `<!doctype html><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500;600;700&display=swap" rel="stylesheet"><style>
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;font-family:"Inter Tight",sans-serif;color:#1F2125;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
background:radial-gradient(620px 420px at 92% 0,rgba(22,199,154,.32),transparent 70%),radial-gradient(640px 420px at 6% 100%,rgba(22,199,154,.28),transparent 70%),#F4FAF8}
.l{display:flex;align-items:center;gap:14px;font-weight:700;font-size:42px;letter-spacing:-.04em}.l img{width:54px}.l b{color:#0F8A6C}
h1{margin:34px 0 40px;font-size:84px;line-height:1.06;letter-spacing:-.045em;font-weight:700;white-space:nowrap}h1 span{color:#0F8A6C}
.c{display:flex;gap:13px}.c i{font-style:normal;display:flex;align-items:center;gap:9px;background:#fff;border:1px solid #E3ECE8;border-radius:99px;padding:12px 21px;font-size:24px;font-weight:500}</style>
<div class="l"><img src="${LOGO}"><span>Builder<b>Pro</b></span></div><h1>${a}<br><span>${b}</span></h1><div class="c">${chips.map(x => '<i>' + TICK + x + '</i>').join('')}</div>`;
(async () => {
  const only = process.argv.slice(2), b = await chromium.launch(), names = Object.keys(C).filter(k => !only.length || only.includes(k));
  const run = async list => { const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
    for (const k of list) { await p.setContent(html(C[k]), { waitUntil: 'networkidle' });
      const w = await p.evaluate(async () => { await document.fonts.ready; const h = document.querySelector('h1'); let s = 84; while (h.scrollWidth > 1090 || h.getBoundingClientRect().width > 1090) h.style.fontSize = (s -= 2) + 'px'; return document.fonts.check('700 84px "Inter Tight"'); });
      if (!w) throw new Error('font missing');
      await p.screenshot({ path: path.join(OUT, 'h-' + k + '.jpg'), type: 'jpeg', quality: 86 }); } };
  await Promise.all([0, 1, 2, 3].map(i => run(names.filter((_, j) => j % 4 === i))));
  await b.close(); console.log('wrote', names.length);
})();
