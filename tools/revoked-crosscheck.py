#!/usr/bin/env python3 -I
"""Cross-check parsed revocations against the local CSLB master file.

usage: crosscheck.py ALL_NDJSON MASTER_CSV OUT_CONTRACTOR_NDJSON OUT_HIS_NDJSON STATS_JSON
Only LicenseNo, BusinessName, FullBusinessName, PrimaryStatus, SecondaryStatus,
ReissueDate, LastUpdate are read from the master file. Nothing leaves this machine.
"""
import sys, csv, json, re, collections, datetime

all_path, master_path, out_con, out_his, stats_path = sys.argv[1:6]
recs = [json.loads(l) for l in open(all_path, encoding="utf-8")]
con = [r for r in recs if r["kind"] == "contractor"]
his = [r for r in recs if r["kind"] == "his"]
want = {r["lic"] for r in con}
his_nums = {r["lic"] for r in his}

master = {}
his_collide = set()
n_master = 0
with open(master_path, encoding="utf-8", errors="replace", newline="") as f:
    for row in csv.DictReader(f):
        n_master += 1
        lic = row["LicenseNo"].strip().lstrip("0")
        if lic in his_nums:
            his_collide.add(lic)
        if lic in want:
            master[lic] = {k: (row.get(k) or "").strip() for k in (
                "BusinessName", "FullBusinessName", "PrimaryStatus", "SecondaryStatus",
                "ReissueDate", "LastUpdate", "IssueDate")}


def norm(s):
    return re.sub(r"[^A-Z0-9]", "", s.upper())


def toks(s):
    return set(re.findall(r"[A-Z0-9]+", s.upper()))


def pdate(s):
    for fmt in ("%m/%d/%Y", "%Y-%m-%d", "%m/%d/%y"):
        try:
            return datetime.datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    return None


prim = collections.Counter()
sec = collections.Counter()
by_year_in = collections.Counter()
by_year_all = collections.Counter(r["on"][:4] for r in con)
name_match = collections.Counter()
clear = []
reissued_after = 0
in_master = []
for r in con:
    m = master.get(r["lic"])
    if not m:
        continue
    in_master.append(r)
    prim[m["PrimaryStatus"]] += 1
    for s in (m["SecondaryStatus"].split("|") if m["SecondaryStatus"] else ["(none)"]):
        sec[s.strip()] += 1
    by_year_in[r["on"][:4]] += 1
    a, b = norm(r["name"]), norm(m["BusinessName"])
    fb = norm(m["FullBusinessName"])
    ta = toks(r["name"])
    tb = toks(m["BusinessName"]) | toks(m["FullBusinessName"])
    if a == b or (a and (a in fb or b in a)):
        nm = "same"
    elif ta and len(ta & tb) / len(ta) >= 0.5:
        nm = "similar"
    else:
        nm = "different"
    name_match[nm] += 1
    r["_nm"] = nm
    rd = pdate(m["ReissueDate"])
    if rd and rd > datetime.date.fromisoformat(r["on"]):
        reissued_after += 1
        r["_reissued_after"] = True
    # flag: the license is in the board's current master file, so the listed
    # revocation is not what a licence check shows today
    r["stayed"] = True
    r["stayed_basis"] = "in current master file as " + m["PrimaryStatus"] + (
        " / " + m["SecondaryStatus"] if m["SecondaryStatus"] else "")
    if m["PrimaryStatus"] == "CLEAR":
        clear.append((r, m))

clear.sort(key=lambda x: x[0]["on"], reverse=True)
examples = [{"lic": r["lic"], "name_on_list": r["name"], "revoked_on": r["on"],
             "master_name": m["BusinessName"], "master_primary": m["PrimaryStatus"],
             "master_secondary": m["SecondaryStatus"], "master_reissue_date": m["ReissueDate"],
             "name_match": r["_nm"], "src": r["src"]} for r, m in clear]
# spread examples over the period rather than only the newest
step = max(1, len(examples) // 10)
ex10 = examples[::step][:10]

multi = [r for r in con if r.get("times_listed", 1) > 1 and r.get("earlier")]

stats = {
    "master_rows": n_master,
    "revoked_contractor_licenses": len(con),
    "revoked_his_registrations_not_cross_checked": len(his),
    "his_numbers_equal_to_a_contractor_license_number_in_master": len(his_collide),
    "revoked_found_in_master": len(in_master),
    "revoked_not_in_master": len(con) - len(in_master),
    "found_by_primary_status": dict(prim.most_common()),
    "found_by_secondary_status": dict(sec.most_common()),
    "found_clear": len(clear),
    "found_with_reissue_date_after_revocation": reissued_after,
    "found_by_revocation_year": dict(sorted(by_year_in.items())),
    "all_by_revocation_year": dict(sorted(by_year_all.items())),
    "name_on_list_vs_master_name": dict(name_match),
    "licenses_revoked_more_than_once_on_different_dates": len(multi),
    "of_those_in_master_now": sum(1 for r in multi if r.get("stayed")),
    "clear_examples_10": ex10,
    "stayed_flag_rule": "stayed=true when the licence number is present in the current master file "
                        "(the board states that file excludes cancelled, revoked and expired non-renewable licences, so presence means the licence was reinstated or reissued, or the revocation was stayed or set aside); "
                        "the monthly lists themselves never print reinstatements or stays",
}
json.dump(stats, open(stats_path, "w"), indent=1)


def emit(path, rows, drop=("kind",)):
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            o = {k: v for k, v in r.items() if not k.startswith("_") and k not in drop}
            f.write(json.dumps(o, ensure_ascii=False, separators=(",", ":")) + "\n")


emit(out_con, con)
emit(out_his, his, drop=())
print(json.dumps(stats, indent=1))
