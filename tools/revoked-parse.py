#!/usr/bin/env python3 -I
"""Parse CSLB monthly 'Licenses Revoked' lists (pdftotext -layout output).

The lists are the PDFs linked from the state board's "Licenses revoked" page, one a month
(https://www.cslb.ca.gov/Resources/Reports/Revoked/RevokedYYYYMM.pdf). Download them, run
`pdftotext -layout RevokedYYYYMM.pdf RevokedYYYYMM.txt` on each, then this script, then
tools/revoked-crosscheck.py (which marks the licenses that are in the current license file again),
and load its contractor output with: node tools/permit-put.cjs r:revoked out-revoked.ndjson
The Home Improvement Salesperson output is a different number space and is not loaded.

usage: parse.py TXT_DIR OUT_NDJSON STATS_JSON
Printed columns are only: BUSINESS NAME, LICENSE NUMBER, REVOKED DATE.
"""
import sys, os, re, json, collections, datetime

txt_dir, out_path, stats_path = sys.argv[1:4]
BASE = "https://www.cslb.ca.gov/Resources/Reports/Revoked/"

ROW = re.compile(
    r"^\s*(?P<name>\S.*?)\s+(?:(?P<pre>LIC|HIS)\s+)?(?P<num>\d{1,8})(?:\s+(?P<suf>SP))?"
    r"\s+(?P<date>\d{1,2}/\d{1,2}/\d{4}|\d{4}/\d{4}|\d\d/\d{6})\s*$"
)
HDR = re.compile(
    r"^\s*(CONTRACTORS STATE LICENSE BOARD|LICENSES REVOKED FROM .*|BUSINESS NAME\s+LICENSE NUMBER.*|DATE|"
    r"Page \d+.*|\d+)\s*$"
)
TOTAL = re.compile(r"^\s*TOTAL REVOKED LICENSES:\s*(\d+)\s*$")
PERIOD = re.compile(r"LICENSES REVOKED FROM (\d\d)/(\d\d)/(\d{4}) TO (\d\d)/(\d\d)/(\d{4})")

records = []          # every parsed row
unparsed = []         # (file, line)
per_file = {}
date_fixed = []
name_fixed = []
stray_dates = []
for fn in sorted(os.listdir(txt_dir)):
    m = re.match(r"Revoked(\d{4})(\d{2})\.txt$", fn)
    if not m:
        continue
    ym = m.group(1) + "-" + m.group(2)
    # the June 2021 list is linked on the index with a stray space before ".pdf"
    src = BASE + ("Revoked202106%20.pdf" if ym == "2021-06" else "Revoked%s%s.pdf" % m.groups())
    text = open(os.path.join(txt_dir, fn), encoding="utf-8", errors="replace").read()
    pm = PERIOD.search(text)
    period = (pm.group(3) + "-" + pm.group(1)) if pm else None
    rows = []
    total = None
    cont = 0
    for line in text.replace("\f", "\n").split("\n"):
        if not line.strip():
            continue
        t = TOTAL.match(line)
        if t:
            total = int(t.group(1))
            continue
        if HDR.match(line):
            continue
        r = ROW.match(line)
        if r:
            ds = r.group("date")
            if not re.match(r"\d{1,2}/\d{1,2}/\d{4}$", ds):
                # board typo with a missing slash, e.g. 0717/2022 or 09/082022
                dg = ds.replace("/", "")
                ds = dg[:2] + "/" + dg[2:4] + "/" + dg[4:]
                date_fixed.append((fn, r.group("num"), r.group("date")))
            mo, d, y = (int(x) for x in ds.split("/"))
            try:
                on = datetime.date(y, mo, d).isoformat()
            except ValueError:
                unparsed.append((fn, line.strip()))
                continue
            name = re.sub(r"\s+", " ", r.group("name")).strip()
            tail = " LIC " + r.group("num")
            if name.endswith(tail):  # board typo: number repeated inside the name cell
                name = name[: -len(tail)].strip()
                name_fixed.append((fn, r.group("num")))
            kind = "his" if (r.group("pre") == "HIS" or r.group("suf") == "SP") else "contractor"
            rows.append({
                "lic": str(int(r.group("num"))),
                "name": name,
                "on": on,
                "src": src,
                "kind": kind,
                "_ym": ym,
            })
            continue
        # no number/date: either a wrapped business-name continuation or junk
        s = line.strip()
        if re.match(r"\d{1,2}/\d{1,2}/\d{4}$", s):
            stray_dates.append((fn, s))  # a date cell printed alone on its own line
            continue
        if rows and re.search(r"\d{1,2}/\d{1,2}/\d{4}|\d{5,}", s) is None and len(s) <= 60:
            rows[-1]["name"] = (rows[-1]["name"] + " " + re.sub(r"\s+", " ", s)).strip()
            cont += 1
        else:
            unparsed.append((fn, s))
    per_file[fn] = {"month": ym, "period_in_header": period, "rows": len(rows),
                    "printed_total": total, "matches_total": total == len(rows),
                    "wrapped_name_lines": cont}
    records.extend(rows)

# flag rows whose date falls outside the list's month (data-entry oddities)
odd_dates = [r for r in records if r["on"][:7] != r["_ym"]]

# dedupe: keep latest revocation per (kind, lic)
by = collections.defaultdict(list)
for r in records:
    by[(r["kind"], r["lic"])].append(r)
out = []
dups = []
for key, lst in by.items():
    lst.sort(key=lambda r: (r["on"], r["_ym"]))
    last = dict(lst[-1])
    if len(lst) > 1:
        last["times_listed"] = len(lst)
        last["earlier"] = sorted({r["on"] for r in lst[:-1]} - {last["on"]})
        if not last["earlier"]:
            del last["earlier"]  # same date printed twice (pure duplicate row)
        dups.append({"kind": key[0], "lic": key[1], "dates": [r["on"] for r in lst],
                     "lists": [r["_ym"] for r in lst]})
    out.append(last)

# contractor-license numbers that also appear as an HIS (salesperson) number
his_nums = {k[1] for k in by if k[0] == "his"}
con_nums = {k[1] for k in by if k[0] == "contractor"}
collide = sorted(his_nums & con_nums)

out.sort(key=lambda r: (r["on"], r["kind"], int(r["lic"])))
with open(out_path, "w", encoding="utf-8") as f:
    for r in out:
        r = {k: v for k, v in r.items() if not k.startswith("_")}
        f.write(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n")

stats = {
    "lists": len(per_file),
    "first_list": min(v["month"] for v in per_file.values()),
    "last_list": max(v["month"] for v in per_file.values()),
    "rows_parsed": len(records),
    "sum_printed_totals": sum(v["printed_total"] or 0 for v in per_file.values()),
    "lists_where_count_differs_from_printed_total": {k: v for k, v in per_file.items() if not v["matches_total"]},
    "unparsed_lines": len(unparsed),
    "unparsed_examples": unparsed[:20],
    "dates_with_missing_slash_repaired": date_fixed,
    "names_with_license_number_repeated_removed": name_fixed,
    "stray_date_lines_ignored": stray_dates,
    "wrapped_name_lines_joined": sum(v["wrapped_name_lines"] for v in per_file.values()),
    "unique_out_lines": len(out),
    "unique_contractor": sum(1 for r in out if r["kind"] == "contractor"),
    "unique_his": sum(1 for r in out if r["kind"] == "his"),
    "listed_more_than_once": len(dups),
    "listed_more_than_once_detail": dups,
    "his_number_same_as_a_revoked_contractor_number": collide,
    "rows_dated_outside_list_month": len(odd_dates),
    "rows_dated_outside_list_month_examples": [
        {"lic": r["lic"], "on": r["on"], "list": r["_ym"]} for r in odd_dates[:15]],
    "by_year_rows": dict(sorted(collections.Counter(r["_ym"][:4] for r in records).items())),
    "per_file": per_file,
}
json.dump(stats, open(stats_path, "w"), indent=1)
print(json.dumps({k: v for k, v in stats.items() if k not in ("per_file", "listed_more_than_once_detail")}, indent=1))
