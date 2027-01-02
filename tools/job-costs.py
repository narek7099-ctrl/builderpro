#!/usr/bin/env python3
"""data/job-costs.json: what one kind of home job costs and how long it takes, from Los Angeles and San Francisco permits.

  python3 tools/job-costs.py            (about a minute, nothing but the two cities' open data)

Values of $501 or less are left out: Los Angeles writes $501 when nobody stated one. The city picks the permits by the words in the work description (one- and two-family homes, issued 2021 to 2026); what is
downloaded per permit is the stated value, the dates and the neighborhood. No address, name, license or description.
"""
import collections, concurrent.futures as cf, datetime, io, json, os, statistics as st, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
Y0, Y1 = 2021, 2026
ADU = "(D like '%ADU%' or D like '%ACCESSORY DWELLING%')"
MIX = "not D like '%ADDITION%' and not D like '%ADU%' and not D like '%ACCESSORY DWELLING%' and not D like '%CONVERT%' and not D like '%CONVERSION%'"
JOBS = {
    'roof-replacement': "(D like '%REROOF%' or D like '%RE-ROOF%' or D like '%ROOFING%') and not D like '%SOLAR%' and not D like '%KITCHEN%' and not D like '%BATH%' and " + MIX,
    'kitchen-remodel': "D like '%KITCHEN%' and (D like '%REMODEL%' or D like '%RENOVAT%') and not D like '%BATH%' and " + MIX,
    'bathroom-remodel': "D like '%BATH%' and (D like '%REMODEL%' or D like '%RENOVAT%') and not D like '%KITCHEN%' and " + MIX,
    'kitchen-and-bath-remodel': "D like '%KITCHEN%' and D like '%BATH%' and (D like '%REMODEL%' or D like '%RENOVAT%') and " + MIX,
    'window-replacement': "D like '%WINDOW%' and D like '%REPLAC%' and not D like '%KITCHEN%' and not D like '%BATH%' and not D like '%ROOF%' and " + MIX,
    'deck': "D like '%DECK%' and not D like '%POOL%' and not D like '%KITCHEN%' and not D like '%BATH%' and not D like '%ROOFING%' and " + MIX,
    'foundation': "D like '%FOUNDATION%' and (D like '%REPLAC%' or D like '%REPAIR%' or D like '%BOLT%' or D like '%RETROFIT%') and not D like '%KITCHEN%' and not D like '%BATH%' and " + MIX,
    'siding-and-stucco': "(D like '%SIDING%' or D like '%STUCCO%') and not D like '%KITCHEN%' and not D like '%BATH%' and not D like '%ROOF%' and " + MIX,
    'stairs': "D like '%STAIR%' and (D like '%REPLAC%' or D like '%REPAIR%') and not D like '%DECK%' and not D like '%KITCHEN%' and not D like '%BATH%' and " + MIX,
    'garage-conversion': "D like '%GARAGE%' and D like '%CONVER%' and not D like '%ADDITION%'",
    'adu': ADU + " and not D like '%CONVER%' and not D like '%KITCHEN REMODEL%'",
    'room-addition': "D like '%ADDITION%' and not D like '%ADU%' and not D like '%ACCESSORY DWELLING%' and not D like '%IN ADDITION%'",
    'swimming-pool': "D like '%POOL%' and not D like '%DEMO%' and not D like '%FENCE%'",
}
CITY = {
    'los-angeles': dict(u='https://data.lacity.org/resource/pi9x-tg5x.csv', d='work_desc', sel='valuation as v,submitted_date as f,issue_date as i,status_desc as s,status_date as c,cpa as h', i='issue_date', use="permit_sub_type='1 or 2 Family Dwelling'", done={'Permit Finaled', 'CofO Issued', 'CofC Issued'}),
    'san-francisco': dict(u='https://data.sf.gov/resource/i98e-djp9.csv', d='description', sel='coalesce(revised_cost,estimated_cost) as v,filed_date as f,issued_date as i,status as s,completed_date as c,neighborhoods_analysis_boundaries as h', i='issued_date', use="proposed_use in('1 family dwelling','2 family dwelling')", done={'complete'}),
}
TYPE = {('los-angeles', 'swimming-pool'): " and permit_type like '%Pool%'", ('los-angeles', 'adu'): " and permit_type='Bldg-New'", ('los-angeles', 'room-addition'): " and permit_type='Bldg-Addition'"}


def get(a):
    city, job = a; c = CITY[city]
    w = "%s >= '%d-01-01' and %s < '%d-01-01' and %s and (%s)%s" % (c['i'], Y0, c['i'], Y1 + 1, c['use'], JOBS[job].replace('D like', 'upper(%s) like' % c['d']), TYPE.get(a, ''))
    for _ in range(3):
        r = subprocess.run(['curl', '-s', '-m', '60', '-G', c['u'], '--data-urlencode', '$select=' + c['sel'], '--data-urlencode', '$where=' + w, '--data-urlencode', '$limit=80000'], capture_output=True, text=True).stdout
        if r.startswith('"v"'): break
    else: sys.exit('%s %s: %s' % (city, job, r[:300]))
    import csv
    return a, list(csv.DictReader(io.StringIO(r))), c


def q(v, p): v = sorted(v); i = p * (len(v) - 1); lo = int(i); hi = min(lo + 1, len(v) - 1); return round(v[lo] + (v[hi] - v[lo]) * (i - lo))
def day(s):
    try: return datetime.date.fromisoformat(s[:10])
    except ValueError: return None


def summary(rows, done):
    ok = []
    for r in rows:
        try: v = float(r['v'] or 0)
        except ValueError: continue
        if 501 < v < 5e6: ok.append((v, day(r['f']), day(r['i']), day(r['c']) if r['s'] in done else None, r['h'].strip()))
    vals = [x[0] for x in ok]
    if len(vals) < 100: return None
    by, hood = collections.defaultdict(list), collections.defaultdict(list)
    for v, f, i, c, h in ok: by[i.year].append(v); hood[h].append(v) if h else None
    wait = [(i - f).days for v, f, i, c, h in ok if f and i >= f]
    work = [(c - i).days for v, f, i, c, h in ok if c and c > i]
    return {'n': len(vals), 'q': [q(vals, p) for p in (.1, .25, .5, .75, .9)], 'y': {y: [len(v), q(v, .5)] for y, v in sorted(by.items()) if len(v) >= 20},
            'h': [[h, len(v), q(v, .25), q(v, .5), q(v, .75)] for h, v in sorted(hood.items(), key=lambda t: (-len(t[1]), t[0])) if len(v) >= 20][:20],
            'wait': [len(wait), q(wait, .25), q(wait, .5), q(wait, .75), round(100 * sum(x == 0 for x in wait) / len(wait))] if len(wait) >= 50 else None,
            'work': [len(work), q(work, .25), q(work, .5), q(work, .75)] if len(work) >= 50 else None}


def main():
    out = {'as_of': datetime.date.today().isoformat(), 'years': [Y0, Y1], 'jobs': {}}
    with cf.ThreadPoolExecutor(4) as ex:
        for (city, job), rows, c in ex.map(get, [(c, j) for c in CITY for j in JOBS]):
            s = summary(rows, c['done'])
            if s: out['jobs'].setdefault(job, {})[city] = s; print('%-26s %-14s %6d %s wait %s work %s hoods %d' % (job, city, s['n'], s['q'], s['wait'], s['work'], len(s['h'])), flush=True)
            else: print(job, city, 'too few')
    io.open(os.path.join(ROOT, 'data', 'job-costs.json'), 'w', encoding='utf-8').write(json.dumps(out, separators=(',', ':')))


if __name__ == '__main__': main()
