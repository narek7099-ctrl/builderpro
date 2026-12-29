#!/usr/bin/env python3
"""data/ca-city-pages.json for tools/build-pages.py, from a local copy of the state's license list.

  python3 tools/city-pages-data.py /path/to/master.csv 2026-12-09 [--check]

The same rules as public.ca_city_pages_n (supabase/migrations/20261230_pro_pages.sql): active licenses, by trade and
city, the count and the 10 longest licensed. Here for every California city, and for every county ("co": 1).
What is kept per license is what the pages show: number, business name, ZIP, phone, year issued, workers' comp,
bond, year it runs to, license types. No street addresses. --check compares with the file already there and writes nothing.
"""
import collections, csv, datetime, io, json, os, re, runpy, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'ca-city-pages.json')
TODAY = datetime.date.fromisoformat(sys.argv[2])
src = io.open(os.path.join(ROOT, 'tools', 'build-pages.py'), encoding='utf-8').read()
TRADES = eval(re.search(r'^TRADES = (\[.*?^\])', src, re.S | re.M).group(1))
by = {}
for t in TRADES:
    for c in t[4]: by.setdefault(c, []).append(t[0])


def day(s): return datetime.datetime.strptime(s.strip(), '%m/%d/%Y').date() if s and s.strip() else None


city, county, size = collections.defaultdict(list), collections.defaultdict(list), collections.Counter()
csv.field_size_limit(10 ** 9)
with io.open(sys.argv[1], encoding='utf-8', errors='replace', newline='') as f:
    for r in csv.DictReader(f):
        try: end, start = day(r['ExpirationDate']), day(r['IssueDate'])
        except ValueError: continue
        if not end or end < TODAY or not (r['PrimaryStatus'] or '').strip().startswith('CLEAR'): continue
        c = (r['City'] or '').strip().upper()
        if not c or (r['State'] or '').strip() != 'CA': continue   # a California business address
        cs = [x.strip().replace('-', '').replace(' ', '') for x in (r['Classifications(s)'] or '').replace('|', ',').split(',') if x.strip()]
        ca = (r['State'] or '').strip() == 'CA'; size[c] += 1
        wc = (r['WorkersCompCoverageType'] or '').lower()
        row = (start or datetime.date.max, r['LicenseNo'].strip(), (r['FullBusinessName'] or r['BusinessName'] or '').strip(), (r['ZIPCode'] or '').strip()[:5], re.sub(r'\D', '', r['BusinessPhone'] or ''),
               start.year if start else None, bool(wc.strip()) and 'exempt' not in wc, bool((r['CBSuretyCompany'] or '').strip()), end.year, cs)
        for t in {t for x in cs for t in by.get(x, [])}:
            city[(t, c)].append(row)
            if ca and (r['County'] or '').strip(): county[(t, r['County'].strip().upper())].append(row)
order = [c for c, _ in sorted(size.items(), key=lambda x: (-x[1], x[0]))]
pages = []
for src_, co in ((city, 0), (county, 1)):
    for (t, c), rows in sorted(src_.items(), key=lambda x: (x[0][1], x[0][0])):
        rows.sort(key=lambda r: (r[0], r[1]))
        if len(rows) < 5: continue   # too few to make a page
        p = {'c': c, 'n': len(rows), 't': t, 'rows': [list(r[1:]) for r in rows[:10]]}
        if co: p['co'] = 1
        pages.append(p)
if '--check' in sys.argv:
    old = json.load(io.open(OUT, encoding='utf-8')); new = {(p['t'], p['c']): p for p in pages if not p.get('co')}
    n = d = 0
    for p in old['pages']:
        q = new.get((p['t'], p['c'])); n += 1
        if not q or q['n'] != p['n'] or [r[0] for r in q['rows']] != [r[0] for r in p['rows']] or [r[1:] for r in q['rows']] != [r[1:] for r in p['rows']]:
            d += 1
            if d <= 4: print('differs', p['t'], p['c'], p['n'], q and q['n'], [(a, b) for a, b in zip(p['rows'], q['rows'] if q else []) if a != b][:2])
    print('compared %d pages, %d differ; city order same: %s' % (n, d, old['cities'] == order[:len(old['cities'])]))
else:
    io.open(OUT, 'w', encoding='utf-8').write(json.dumps({'asof': TODAY.isoformat(), 'cities': order, 'pages': pages}, separators=(',', ':')))
    print('%d cities, %d city pages, %d county pages' % (len(order), sum(1 for p in pages if not p.get('co')), sum(1 for p in pages if p.get('co'))))
