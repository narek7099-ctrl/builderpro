#!/usr/bin/env python3
# permit-prices.py - what value do permits state for each kind of job, in each area?
#
# WHAT IT DOES
#   Reads the same cached pages permit-jobs.py was built from (nothing is downloaded when the
#   caches are there) and, for every kind of job and every area, works out the quartiles of the
#   value written on the permits of the last six years the area has. Homes only where the
#   source states a use. The result is one small JSON file for the website:
#     {"as_of": "...", "areas": {"la": "City of Los Angeles", ...},
#      "kinds": {"Roofing": {"all": [n, v25, v50, v75], "la": [n, v25, v50, v75, y0, y1], ...}}}
#   A kind is written for an area from MIN permits with a value on. "all" pools the areas.
#   No names, addresses or license numbers are read into the output.
#
# HOW TO RUN
#   python3 -I tools/permit-prices.py --dir /the/folder/permit-jobs.py/worked/in --out data/job-values.json
import argparse, datetime, importlib.util, json, os, sys

MIN = 40
YEARS = 6
AREAS = {"la": "City of Los Angeles", "la2": "City of Los Angeles", "sf": "San Francisco",
         "sdc": "San Diego County", "marin": "Marin County"}
FOLD = {"la2": "la"}        # two files of the same city


def load(name, module):
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), name)
    spec = importlib.util.spec_from_file_location(module, path)
    mod = importlib.util.module_from_spec(spec)
    sys.dont_write_bytecode = True
    spec.loader.exec_module(mod)
    return mod


def pct(v, q):
    i = q * (len(v) - 1)
    lo = int(i)
    hi = min(lo + 1, len(v) - 1)
    return v[lo] + (v[hi] - v[lo]) * (i - lo)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    pj = load("permit-jobs.py", "permit_jobs")
    with open(os.path.join(a.dir, "stats-activity.json")) as f:
        as_of = json.load(f)["as_of"]
    today = datetime.date.fromisoformat(as_of)
    cfg = {"today": today.isoformat(), "first_year": str(pj.pa.FIRST_YEAR), "last_year": str(today.year), "sdc_number_year": True}
    seen = []                 # (area, kind, year, value)
    real_add = pj.add

    def add(aggs, tot, lic, when, cfg, kind=None, raw=None, val=0.0, res=None):
        if kind and val and when and res is not False:
            seen.append((FOLD.get(pj._now[0], pj._now[0]), kind, int(when[:4]), val))
        return real_add(aggs, tot, lic, when, cfg, kind, raw, val, res)
    pj.add = add
    for s in pj.SOURCES:
        pj._now[0] = s
        pj.BUILD[s](a.dir, cfg)
    last = {}
    for area, _, y, _ in seen:
        last[area] = max(last.get(area, 0), y)
    kinds = {}
    for area, kind, y, v in seen:
        if kind in ("Other", "Fire sprinklers") or y <= last[area] - YEARS:
            continue
        kinds.setdefault(kind, {}).setdefault(area, []).append(v)
    out = {"as_of": as_of, "areas": {k: v for k, v in AREAS.items() if k not in FOLD}, "years": {k: [last[k] - YEARS + 1, last[k]] for k in last}, "kinds": {}}
    for kind in pj.BUCKETS:
        per = kinds.get(kind)
        if not per:
            continue
        row, pool = {}, []
        for area, vals in per.items():
            pool += vals
            if len(vals) >= MIN:
                vals.sort()
                row[area] = [len(vals)] + [int(round(pct(vals, q))) for q in (.25, .5, .75)]
        if len(pool) >= MIN:
            pool.sort()
            row["all"] = [len(pool)] + [int(round(pct(pool, q))) for q in (.25, .5, .75)]
            out["kinds"][kind] = row
    with open(a.out, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    for k, r in out["kinds"].items():
        print(k, r)


if __name__ == "__main__":
    main()
