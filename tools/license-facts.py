#!/usr/bin/env python3
"""Totals for the city pages and the license type pages, from a local copy of the state's license list.

  python3 tools/license-facts.py /path/to/master.csv 2026-12-09

Writes data/ca-license-facts.json. Totals only: no names, license numbers or addresses are kept.
  asof     the day the list was downloaded
  co       the same, per county ("trade|COUNTY")
  city     "trade|CITY" -> [active licenses, middle years licensed, with a workers' comp policy, exemption on file, licensed in the last year, busiest ZIPs]
  trade    the same numbers for all of California
  county   CITY -> county most of its licenses are in
  cls      license class -> [active, suspended, middle years, policy, exemption, last year, top cities, classes most often held with it]
"""
import collections, csv, datetime, io, json, os, runpy, statistics, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bp = runpy.run_path(os.path.join(ROOT, 'tools', 'build-pages.py'), run_name='facts')
TODAY = datetime.date.fromisoformat(sys.argv[2])
want = {(p['t'], p['c'], p.get('co', 0)) for p in json.load(io.open(os.path.join(ROOT, 'data', 'ca-city-pages.json'), encoding='utf-8'))['pages']}


def day(s): return datetime.datetime.strptime(s.strip(), '%m/%d/%Y').date() if s and s.strip() else None


by = {}
for t in bp['TRADES']:
    for c in t[4]: by.setdefault(c, []).append(t[0])
new = lambda: dict(n=0, s=0, y=[], ins=0, ex=0, new=0, zip=collections.Counter(), city=collections.Counter(), w=collections.Counter())
city, trade, cls, county = (collections.defaultdict(new), collections.defaultdict(new), collections.defaultdict(new), collections.defaultdict(collections.Counter))
co = collections.defaultdict(new)
csv.field_size_limit(10 ** 9)
with io.open(sys.argv[1], encoding='utf-8', errors='replace', newline='') as f:
    for r in csv.DictReader(f):
        try: end, start = day(r['ExpirationDate']), day(r['IssueDate'])
        except ValueError: continue
        if not end or end < TODAY or not start: continue
        cs = {c.strip().replace('-', '').replace(' ', '') for c in (r['Classifications(s)'] or '').replace('|', ',').split(',')} - {''}
        if not (r['PrimaryStatus'] or '').strip().startswith('CLEAR'):
            for c in cs: cls[c]['s'] += 1
            continue
        c0 = (r['City'] or '').strip().upper(); wc = (r['WorkersCompCoverageType'] or '').lower(); z = (r['ZIPCode'] or '')[:5]; ca = (r['State'] or '').strip() == 'CA'
        if ca and r['County']: county[c0][r['County'].strip()] += 1
        ts = {t for c in cs for t in by.get(c, [])}
        k0 = (r['County'] or '').strip().upper()
        for a in [city[(t, c0)] for t in ts if ca] + [co[(t, k0)] for t in ts if ca and k0] + [trade[t] for t in ts] + [cls[c] for c in cs]:
            a['n'] += 1; a['y'].append((TODAY - start).days / 365.25); a['new'] += (TODAY - start).days <= 365
            if 'exempt' in wc: a['ex'] += 1
            elif wc.strip(): a['ins'] += 1
            a['zip'][z] += 1
            if ca: a['city'][c0] += 1
        for c in cs: cls[c]['w'].update(cs - {c})
f5 = lambda a: [a['n'], round(statistics.median(a['y'])), a['ins'], a['ex'], a['new']]
out = {'asof': TODAY.isoformat(),
       'city': {'%s|%s' % k: f5(a) + [[z for z, n in a['zip'].most_common(3) if n >= 3]] for k, a in sorted(city.items()) if k + (0,) in want},
       'co': {'%s|%s' % k: f5(a) + [[z for z, n in a['zip'].most_common(3) if n >= 3]] for k, a in sorted(co.items()) if k + (1,) in want},
       'trade': {k: f5(a) for k, a in sorted(trade.items())},
       'county': {c: county[c].most_common(1)[0][0] for c in sorted({c for _, c, k in want if not k}) if county[c]},
       'cls': {k: [a['n'], a['s'], round(statistics.median(a['y'])), a['ins'], a['ex'], a['new'], a['city'].most_common(12), a['w'].most_common(4)] for k, a in sorted(cls.items()) if a['n'] >= 100}}
io.open(os.path.join(ROOT, 'data', 'ca-license-facts.json'), 'w', encoding='utf-8').write(json.dumps(out, separators=(',', ':')))
print({k: len(v) for k, v in out.items() if k != 'asof'})
