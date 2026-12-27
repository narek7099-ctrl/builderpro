#!/usr/bin/env python3
# permit-jobs.py - what kind of jobs, how big, and how recent are a contractor's permits?
#
# WHAT IT DOES
#   Takes out-activity.ndjson (written by permit-activity.py: one line per California
#   contractor license with its permits per year and per ZIP code) and adds, from the same
#   five public open-data sources, three more facts per license:
#     k     what KIND of jobs the permits are: permits per plain-English bucket
#     vn, v25, v50, v75   job size: the stated value of the permits, in whole dollars
#     last  the day the most recent permit was issued
#     res   how many of the permits are on residential property
#   The result goes to a NEW file, out-activity2.ndjson, plus stats-activity2.json to check
#   it with. out-activity.ndjson is only read. Nothing is uploaded and no database is touched.
#   No API keys, logins or accounts. Python 3 standard library only.
#   Street addresses, people's and company names, phone numbers and free-text descriptions of
#   the work are never downloaded: each request selects only a permit number, permit type /
#   sub-type / work-class / use columns and a valuation column (listed under SOURCES).
#   Helpers (license normalisation, downloader, page cache, percentiles) are loaded from
#   permit-activity.py, which loads permit-inspections.py and permit-outcomes.py, all in this
#   folder, so the four tools behave the same way and share one page cache.
#
# HOW TO RUN
#   python3 -I tools/permit-jobs.py --dir /some/work/folder
#   --dir          the folder permit-activity.py worked in. It must still hold out-activity.ndjson
#                  and the page caches it was built from (DIR/cache/la, la2, sf, sdc, marin,
#                  act-sdc); they are reused, never downloaded again. Only the new "permit
#                  number, type, value" pages (DIR/cache/job-<src>) are downloaded.
#   --today        the "as of" date; issue dates after it are ignored. Default: the as_of of
#                  DIR/stats-activity.json, so the permits are read exactly as they were for
#                  out-activity.ndjson.
#   --purge-cache  delete the cached type / value pages (DIR/cache/job-*) after the output is written
#   Resumable: every downloaded page is cached and skipped the next time. At most 3 downloads
#   run at once. A host that answers 403 or 407, or keeps answering 429, is stopped; nothing
#   is written unless every source was built.
#   Before anything is written the tool counts the permits per license and per year again and
#   compares them with n and y of every line of out-activity.ndjson. If one differs the caches
#   are not the ones the file was built from, and the tool stops.
#
# OUTPUT
#   out-activity2.ndjson: every line of out-activity.ndjson, in the same order, with its text
#   copied unchanged (lic, n, y, z, zn, s) and the new keys added at the end where known:
#     {"lic":"695542","n":548,...,"s":{"la":548},"k":{"Remodel or repair":548},
#      "vn":545,"v25":5800,"v50":9850,"v75":19800,"last":"2023-05-17","res":483}
#   k     permits (distinct permit + license pairs, as in n) per bucket, most first. The 12
#         buckets are listed under BUCKETS. A permit is in exactly one bucket. A permit the
#         source states no type for at all is in n but not in k, so the sum of k is <= n.
#   vn    how many of the permits state a usable value: more than 1 dollar and at most
#         500,000,000. Empty, zero and negative values are ignored, and so is a value of
#         exactly 1: it is a placeholder, not a price (San Francisco has it on one building
#         permit in eight). stats-activity2.json counts the rows where it was ignored.
#   v25, v50, v75   the 25th, 50th and 75th percentile of those values, rounded to dollars.
#         vn and the three percentiles are only written when vn is 5 or more.
#   last  "YYYY-MM-DD", the latest issue day of the license's permits. For "la2" permits it
#         is the day of the certificate of occupancy (see permit-activity.py). Only written
#         when its year is the latest year in y: a San Diego County permit that is dated by
#         the year in its number alone (most of them before 2013) has no day, and when such a
#         permit is the latest one there is no honest "last day" to give.
#   res   how many of the permits are on residential property (a 1 or 2 family dwelling, an
#         apartment building, or a record the source files under "residential"). Only written
#         when the sources state a use for at least 90% of the license's permits (res can then
#         be 0). San Francisco electrical and plumbing permits state no use.
#   stats-activity2.json: rows, how many have k / v50 / last / res, permits per bucket, per
#   source the permits with a type, with a value and with a stated use, the raw type values
#   with the bucket each one went to, and percentiles of v50 across licenses.
#
# BUCKETS
#   "New building", "Addition", "Remodel or repair", "Roofing", "Solar", "Electrical",
#   "Plumbing", "Heating and air", "Pool or spa", "Demolition", "Fire sprinklers", "Other".
#   The tables below (LA_TYPE, SF_TYPE, SDC_SCOPE, MARIN_FEE, MARIN_CONSTRUCTION,
#   MARIN_WORK_CLASS) map each source's own type values, read from its distinct values in
#   December 2026. General rules:
#     - A type that is not in a table, or is empty in a file that has a type column, is "Other".
#     - A class that mixes additions with alterations ("Addition/Alter To SFD/Duplex",
#       "additions alterations or repairs") is "Remodel or repair": the column does not say which.
#     - "Roofing" and "Solar" only where a type column says so. Los Angeles has no such type
#       (a re-roof there is a "Bldg-Alter/Repair", so it is "Remodel or repair").
#     - "Mechanical" permits are "Heating and air".
#     - Battery storage, car chargers, generators and service upgrades are "Electrical".
#     - Grading, signs, elevators, pressure vessels, decks, retaining walls, fences, septic,
#       mobile-home installation and moved buildings are "Other". So is a permit for two or
#       three trades at once ("Electrical & Plumbing"): it is not one kind of job.
#
# SOURCES (hosts and datasets are the ones permit-activity.py uses; see its header)
#   la     Los Angeles, data.lacity.org, hbkd-qubn. New pages: pcis_permit, permit_type,
#          permit_sub_type, valuation.
#            kind   permit_type through LA_TYPE.
#            value  valuation. Not for "Grading" permits: the city states their valuation in
#                   cubic yards of soil, not in dollars.
#            res    permit_sub_type "1 or 2 Family Dwelling" or "Apartment"; "Commercial" is a
#                   stated use that is not residential; other sub-types state no use.
#   la2    Los Angeles, 3f9m-afei. No new pages: permit_type, permit_sub_type and valuation are
#          already in the pages permit-outcomes.py cached (DIR/cache/la2). Read like "la".
#   sf     San Francisco, data.sf.gov.
#          building    i98e-djp9. permit_type_definition, existing_use, proposed_use,
#                      estimated_cost, revised_cost are already cached (DIR/cache/sf). New
#                      pages: permit_number, reroof (only the rows where reroof = 'Y').
#                        kind   permit_type_definition through SF_TYPE; an alteration permit
#                               whose reroof column is "Y" is "Roofing".
#                        value  revised_cost if it is usable, else estimated_cost.
#                        res    existing_use or proposed_use is "1 family dwelling",
#                               "2 family dwelling" or "apartments".
#          electrical  ftty-kx6y. New pages: permit_number, permit_valuation. The file has no
#                      type column; every permit in it is "Electrical".
#          plumbing    a6aw-rudh. New pages: permit_number, valuation. The file holds "all types
#                      of plumbing and mechanical permits" and has no type column. The kind is
#                      taken from the permit number: PM... (mechanical) is "Heating and air",
#                      everything else, including the old all-digit numbers, is "Plumbing"
#                      (permit-outcomes.py calls the whole file "Plumbing").
#   sdc    San Diego County, data.sandiegocounty.gov, red2-qccu "Building Permits". New pages:
#          record_id, record_category, primary_scope_code, valuation.
#            kind   primary_scope_code ("4380 - COM - Tenant Improvement") through SDC_SCOPE,
#                   by its number and group (the county re-used some numbers: "8002 - REN" is
#                   solar, "8002 - (Expired)" was electrical). Two exceptions from
#                   record_category: a "PDS Residential Minor Grading" record is "Other", and
#                   a new-structure scope filed as "... Alteration-Addn" is "Remodel or repair".
#            value  valuation.
#            res    record_category contains "Residential", or the scope code's group is RES.
#          A permit that is in the contractors file but not in red2-qccu has no kind and no value.
#          The column "use" of this file is NOT a use code: it holds free text with cross
#          streets and work descriptions, and is never selected.
#   marin  Marin County, data.marincounty.gov, mkbn-caye (ODbL, "County of Marin, CA"). New
#          pages: permit_tracking_id, type_permit, permit_work_class, construction, fee_code,
#          construction_value.
#            kind   three pick-list columns, each a list of codes: fee_code ("21,22,13", the
#                   county's fee schedule numbers) through MARIN_FEE, construction
#                   ("ReRoofing; Siding Replacement;") through MARIN_CONSTRUCTION and
#                   permit_work_class through MARIN_WORK_CLASS. When a permit lists several
#                   kinds the first one in MARIN_ORDER wins (the biggest job: a remodel with
#                   new wiring is a remodel). If that leaves a trade (electrical, plumbing,
#                   heating and air) and the permit lists another trade as well, it is "Other",
#                   like San Diego County's "Electrical & Plumbing". A permit with all three
#                   columns empty has no kind.
#            value  construction_value.
#            res    type_permit "RESIDENTIAL"; "COMMERCIAL" is a stated use that is not residential.
#   Every source has a value column, but not for every kind of permit: Los Angeles states a
#   value for building permits, hardly ever for trade permits (28% of its permits), San
#   Francisco for nine building permits in ten, 43% of the electrical and 13% of the plumbing
#   permits, San Diego County for 41%. A permit listed in several rows takes the largest
#   usable value of its rows.
#
# LICENSE NUMBERS, PERMITS, DATES
#   Exactly as in permit-activity.py: the same pages, the same joins, the same rules.

import argparse
import datetime
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile

BUCKETS = ["New building", "Addition", "Remodel or repair", "Roofing", "Solar", "Electrical",
           "Plumbing", "Heating and air", "Pool or spa", "Demolition", "Fire sprinklers", "Other"]
NEW, ADD, REMODEL, ROOF, SOLAR, ELEC, PLUMB, HVAC, POOL, DEMO, FIRE, OTHER = BUCKETS
VALUE_MAX = 500000000
VALUE_PLACEHOLDER = 1               # "1 dollar" is typed where no value is known
MIN_VALUES = 5                      # vn, v25, v50, v75 are written from this many values on
RES_MIN_SHARE = 0.9                 # res is written when a use is stated for this share of n
SOURCES = ["la", "la2", "sf", "sdc", "marin"]
KEYS_IN = ["lic", "n", "y", "z", "zn", "s"]


def _load(name, module):
    """The other tools have a dash in their names, so they are loaded by path (no .pyc is written)."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), name)
    spec = importlib.util.spec_from_file_location(module, path)
    mod = importlib.util.module_from_spec(spec)
    keep = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        spec.loader.exec_module(mod)
    finally:
        sys.dont_write_bytecode = keep
    return mod


pa = _load("permit-activity.py", "permit_activity")
pi, po = pa.pi, pa.po               # one copy of each: one download gate, one block list, 429 stops a host
po.UA = "permit-jobs/1.0 (python-urllib)"
log = po.log

# ------------------------------------------------------------------ bucket tables
# Los Angeles (hbkd-qubn and 3f9m-afei), column permit_type. Every value of both files is listed.
LA_TYPE = {
    "Bldg-New": NEW,
    "Bldg-Addition": ADD,
    "Bldg-Alter/Repair": REMODEL,
    "Electrical": ELEC,
    "Plumbing": PLUMB,
    "HVAC": HVAC,
    "Swimming-Pool/Spa": POOL,
    "Bldg-Demolition": DEMO,
    "Nonbldg-Demolition": DEMO,
    "Fire Sprinkler": FIRE,
    "Grading": OTHER,
    "Nonbldg-New": OTHER,
    "Nonbldg-Alter/Repair": OTHER,
    "Nonbldg-Addition": OTHER,
    "Elevator": OTHER,
    "Sign": OTHER,
    "Pressure Vessel": OTHER,
    "Bldg-Relocation": OTHER,
}
LA_NO_DOLLARS = {"Grading"}         # valuation is in cubic yards
LA_RES = {"1 or 2 Family Dwelling": True, "Apartment": True, "Commercial": False}

# San Francisco building permits (i98e-djp9), column permit_type_definition, lower case.
SF_TYPE = {
    "new construction": NEW,
    "new construction wood frame": NEW,
    "additions alterations or repairs": REMODEL,
    "otc alterations permit": REMODEL,
    "demolitions": DEMO,
    "sign - erect": OTHER,
    "wall or painted sign": OTHER,
    "grade or quarry or fill or excavate": OTHER,
}
SF_REROOF_TYPES = {"additions alterations or repairs", "otc alterations permit"}
SF_RES_USES = {"1 family dwelling", "2 family dwelling", "apartments"}
SF_NO_USE = {"", "not applicable"}

# San Diego County (red2-qccu), column primary_scope_code: "NNNN - GROUP - label". The key is
# "NNNN GROUP". Every code that is not "Other" is listed; the rest (misc. structures, decks,
# retaining walls, signs, mobile homes and trailers, carports, greenhouses, grandstands, moved
# buildings, wireless sites, wind turbines, mixed-trade permits, an empty code) is "Other".
SDC_SCOPE = {}
for _b, _codes in [
    (NEW, "1010 RES, 1012 RES, 1014 RES, 1015 RES, 1018 RES, 1019 RES, 1020 RES, 1029 RES, 1030 RES, "
          "1031 RES, 1040 RES, 1040 COM, 1041 RES, 1041 COM, 1050 COM, 1051 COM, 2130 COM, 2140 COM, "
          "2141 RES, 3180 ASSY, 3181 ACC, 3190 ASSY, 3200 COM, 3201 COM, 3210 COM, 3220 COM, 3230 COM, "
          "3240 COM, 3250 COM, 3260 ASSY, 3270 COM, 3280 COM, 3281 RES, 3284 COM, 4360 RES, 4361 COM"),
    # 1016 junior ADU (inside the house), 3309 glazing replacement, 3312 major remodel, 433x-435x
    # conversions, 4340 / 4341 / 4370 / 4371 addition-or-alteration, 4380 tenant improvement
    (REMODEL, "1016 RES, 3309 RES, 3312 RES, 4330 RES, 4331 COM, 4332 RES, 4333 COM, 4334 (Expired), "
              "4335 (Expired), 4336 (Expired), 4337 (Expired), 4340 RES, 4341 COM, 4342 (Expired), "
              "4350 (Expired), 4351 (Expired), 4370 COM, 4371 RES, 4373 (Expired), 4380 COM"),
    (POOL, "3293 RES, 3294 COM"),
    (DEMO, "6450 RES, 6460 RES, 6470 RES, 6480 COM, 6490 ACC"),
    # solar photovoltaic (roof and ground mount) and solar water heaters
    (SOLAR, "8001 REN, 8002 REN, 8003 REN, 8004 REN, 8005 REN"),
    # electrical only, car chargers, main service upgrade, energy storage, emergency temporary power
    (ELEC, "8000 ACC, 8001 (Expired), 8002 (Expired), 8009 ACC, 8013 ACC, 8070 ACC, 8080 ACC, 8081 ACC, 9111 EME"),
    # plumbing only, water heater, gas line, "Plumbing - HRA Sprinkler Inst"
    (PLUMB, "8010 ACC, 8011 (Expired), 8012 (Expired), 8015 ACC, 8016 ACC, 8017 ACC"),
    # mechanical only, HVAC change out, heat pump / AC
    (HVAC, "8020 ACC, 8021 (Expired), 8022 (Expired), 8023 ACC, 8025 ACC"),
]:
    for _c in _codes.split(","):
        SDC_SCOPE[_c.strip()] = _b
_SDC_SCOPE = re.compile(r"^(\d{4})\s*-\s*(\(Expired\)|[A-Z.]+)", re.ASCII)
SDC_GRADING = "PDS Residential Minor Grading"
SDC_ALTERATION = {"Residential Alteration-Addn", "Commercial Alteration-Addn"}

# Marin County (mkbn-caye), column fee_code: the fee schedule numbers a permit was charged
# under. "20-1/3" (a house with its bedroom / bathroom count) is read as 20. Numbers that are
# not listed (11 retaining walls, 12 accessory building "new, added or remodeled", 13 decks,
# 14 fences, 20.4 / 20.5 manufactured homes, 25 multi-family "new, added or remodeled", 27
# floating homes, 36 coaches, 46 / 47 storage, 55 foundations, 65 poles, 66 tanks, 9x fees)
# are "Other".
MARIN_FEE = {
    "10": POOL,                                             # structural pool, spa or hot tub
    "20": NEW, "20.1": NEW, "20.2": NEW, "20.3": NEW,       # new single family dwelling / second unit
    "20.6": NEW, "20.7": NEW,                               # new factory or modular home / second unit
    "29": NEW,                                              # new demo and replacement unit
    "30": NEW, "35": NEW, "40": NEW,                        # new commercial, shell building, new agricultural
    "21": ADD, "21.1": ADD, "31": ADD, "41": ADD,           # additions
    "22": REMODEL, "23": REMODEL, "23.1": REMODEL,          # structural / non-structural residential remodel
    "24": REMODEL, "24.1": REMODEL,                         # remodel with change of use
    "32": REMODEL, "33": REMODEL, "34": REMODEL, "42": REMODEL,     # commercial / agricultural remodel
    "54": REMODEL,                                          # minor repairs
    "56": REMODEL, "57": REMODEL, "57.1": REMODEL,          # siding and stucco, skylights
    "58": REMODEL, "59": REMODEL,                           # windows and doors
    "50": ELEC, "60.1": ELEC,                               # electrical permits, energy storage system
    "51": HVAC,                                             # mechanical permits
    "52": PLUMB,                                            # plumbing / gas permits
    "53": ROOF,                                             # reroofing
    "60": SOLAR, "61": SOLAR, "63": SOLAR, "64": SOLAR,     # solar PV / solar thermal, roof or ground mount
    "62": DEMO,
}
_MARIN_FEE = re.compile(r"^(\d{1,2}(?:\.\d)?)(?![\d.])", re.ASCII)
# Marin County, column construction: a pick list, lower case here. "" = says nothing about the kind.
MARIN_CONSTRUCTION = {
    "reroofing": ROOF,
    "residential rooftop photovoltaic installation": SOLAR,
    "replace mechanical appliance": HVAC, "mechanical appliance": HVAC,
    "replace ductwork": HVAC, "new ductwork": HVAC,
    "service upgrade": ELEC, "new circuits / outlets": ELEC, "replace circuits / outlets": ELEC,
    "ev charging station": ELEC, "residential energy storage system": ELEC,
    "ground mount generator installation": ELEC,
    "replace plumbing fixtures(s)": PLUMB, "new plumbing fixture(s)": PLUMB, "new gas service": PLUMB,
    "non-structural door/window replacement": REMODEL, "siding replacement": REMODEL,
    "stucco replacement": REMODEL, "non-structural bathroom remodel": REMODEL,
    "non-structural kitchen remodel": REMODEL,
    "with electronic inspection": "",
}
# Marin County, column permit_work_class. Its other entries say nothing about the kind: "Land
# Develop", "Transportation", "Health" and "Rev." name reviewing offices, and "New" is on new
# solar systems, batteries and walls as much as on new houses.
MARIN_WORK_CLASS = {"remodel": REMODEL, "addition": ADD, "septic": OTHER, "sewer": OTHER}
MARIN_ORDER = [NEW, ADD, REMODEL, POOL, DEMO, SOLAR, ROOF, FIRE, HVAC, ELEC, PLUMB, OTHER]
MARIN_RES = {"RESIDENTIAL": True, "COMMERCIAL": False}
TRADES = {ELEC, PLUMB, HVAC}


# ------------------------------------------------------------------ values
placeholders = {}                   # source -> rows whose value was exactly 1 dollar
_now = [""]                         # the source that is being built


def value(raw):
    """A stated job value in dollars, or 0.0 when it is empty, zero, negative, a 1 dollar
    placeholder or absurd."""
    v = po.num((raw or "").replace("$", "").replace(",", "").strip() if isinstance(raw, str) else raw)
    if v == VALUE_PLACEHOLDER:
        placeholders[_now[0]] = placeholders.get(_now[0], 0) + 1
        return 0.0
    return v if 0 < v <= VALUE_MAX else 0.0


# ------------------------------------------------------------------ counting
class Lic:
    __slots__ = ("n", "y", "k", "vals", "last", "use", "res")

    def __init__(self):
        self.n = self.use = self.res = 0
        self.y, self.k, self.vals, self.last = {}, {}, [], ""


def tally():
    return {"n": 0, "with_type": 0, "with_value": 0, "with_use": 0, "residential": 0, "with_day": 0,
            "buckets": {}, "types": {}}


def add(aggs, tot, lic, when, cfg, kind=None, raw=None, val=0.0, res=None):
    """One permit of one license. `when` is an issue day ("2019-04-02"), a year ("2019") or "".
    kind: a bucket, or None when the source states no type for the permit. raw: the source's
    own type value (for the stats). res: True / False, or None when no use is stated."""
    a = aggs.get(lic)
    if a is None:
        a = aggs[lic] = Lic()
    a.n += 1
    tot["n"] += 1
    if when:
        y = when[:4]
        if cfg["first_year"] <= y <= cfg["last_year"]:
            a.y[y] = a.y.get(y, 0) + 1
        if len(when) == 10:
            tot["with_day"] += 1
            if when > a.last:
                a.last = when
    if kind:
        a.k[kind] = a.k.get(kind, 0) + 1
        tot["with_type"] += 1
        tot["buckets"][kind] = tot["buckets"].get(kind, 0) + 1
        t = tot["types"].get(raw)
        if t is None:
            t = tot["types"][raw] = [kind, 0]
        t[1] += 1
    if val:
        a.vals.append(val)
        tot["with_value"] += 1
    if res is not None:
        a.use += 1
        tot["with_use"] += 1
        if res:
            a.res += 1
            tot["residential"] += 1


# ------------------------------------------------------------------ la, la2
def la_job(ptype, sub, val):
    ptype, sub = (ptype or "").strip(), (sub or "").strip()
    return (LA_TYPE.get(ptype, OTHER), sys.intern(ptype or "(empty)"),
            0.0 if ptype in LA_NO_DOLLARS else value(val), LA_RES.get(sub))


def build_la(root, cfg):
    permits = pa.la_permits(root)
    t = po.Table(root, "job-la", po.LA_HOST, "hbkd-qubn",
                 ["pcis_permit", "permit_type", "permit_sub_type", "valuation"]).download()
    jobs = {}                       # permit -> (bucket, raw type, value, residential)
    for r in t.rows():
        p = (r["pcis_permit"] or "").strip()
        if not p:
            continue
        j = la_job(r["permit_type"], r["permit_sub_type"], r["valuation"])
        old = jobs.get(p)
        if old is None:
            jobs[p] = j
        elif j[2] > old[2]:         # a permit listed twice: the first row's type, the largest value
            jobs[p] = old[:2] + (j[2],) + old[3:]
    aggs, tot = {}, tally()
    for p, rec in permits.items():
        when = po.valid_day(rec[0], cfg)
        j = jobs.get(p) or (None, None, 0.0, None)
        for lic in rec[1:]:
            add(aggs, tot, lic, when, cfg, *j)
    return aggs, tot, {"type_column": "permit_type", "value_column": "valuation (not for Grading permits)",
                       "use_column": "permit_sub_type", "permits_in_type_pages": len(jobs)}


def build_la2(root, cfg):
    seen = pa.la_permits(root)
    t = po.Table(root, "la2", po.LA_HOST, "3f9m-afei", pi.LA2_COLS, pi.LA2_WHERE).download()
    best = {}                       # (permit, license) -> (status day, day, job); the latest status row wins
    for r in t.rows():
        when = po.day(r["issue_date"]) or po.day(r["cofo_issue_date"])
        if when < po.LA2_FROM:
            continue
        lic = po.norm_lic(r["license"])
        p = (r["pcis_permit"] or "").strip()
        if not lic or p in seen:
            continue
        sd = po.day(r["status_date"])
        if (p, lic) not in best or sd > best[(p, lic)][0]:
            best[(p, lic)] = (sd, when, la_job(r["permit_type"], r["permit_sub_type"], r["valuation"]))
    aggs, tot = {}, tally()
    for (p, lic), (sd, when, j) in best.items():
        add(aggs, tot, lic, po.valid_day(when, cfg), cfg, *j)
    return aggs, tot, {"type_column": "permit_type", "value_column": "valuation", "use_column": "permit_sub_type",
                       "note": "no new pages: the columns are in the pages permit-outcomes.py cached"}


# ------------------------------------------------------------------ sf
def build_sf(root, cfg):
    T = lambda src, ds, cols, where=None: po.Table(root, src, po.SF_HOST, ds, cols, where).download()
    aggs, tot, info = {}, tally(), {"trades": {}}

    reroof = set()
    for r in T("job-sf", "i98e-djp9", ["permit_number", "reroof"], "reroof='Y'").rows():
        if (r["reroof"] or "").strip().upper() == "Y":
            reroof.add((r["permit_number"] or "").strip())

    def trade_values(ds, col):
        out = {}
        for r in T("job-sf", ds, ["permit_number", col], "%s is not null" % col).rows():
            p, v = (r["permit_number"] or "").strip(), value(r[col])
            if p and v > out.get(p, 0.0):
                out[p] = v
        return out

    def building_job(p, r):
        ptd = (r["permit_type_definition"] or "").strip().lower()
        kind = SF_TYPE.get(ptd, OTHER)
        raw = ptd or "(empty)"
        if p in reroof and ptd in SF_REROOF_TYPES:
            kind, raw = ROOF, ptd + " + reroof"
        v = value(r["revised_cost"]) or value(r["estimated_cost"])
        uses = [(r["existing_use"] or "").strip().lower(), (r["proposed_use"] or "").strip().lower()]
        res = None
        if any(u not in SF_NO_USE for u in uses):
            res = any(u in SF_RES_USES for u in uses)
        return (kind, sys.intern(raw), v, res)

    def plumbing_job(p):
        return (HVAC, "plumbing file, number PM...") if p.upper().startswith("PM") else (PLUMB, "plumbing file")

    def trade(name, con_ds, con_cols, con_where, per_ds, per_cols, lic_col, job_of,
              date_col=None, keep=None, legacy_numeric=False):
        """One contact file joined to its permit file, step by step like permit-activity.py build_sf.
        job_of(permit, winning permit row or None) -> (bucket, raw type, value, residential)."""
        per, rank = {}, {}          # permit -> (status, issued day, job); the latest row wins for repeats
        for r in T("sf", per_ds, per_cols).rows():
            p = (r["permit_number"] or "").strip()
            if not p:
                continue
            k = (po.day(r.get("status_date")), po.day(r["completed_date"]), po.day(r["issued_date"]))
            if p in per and k <= rank[p]:
                continue
            rank[p] = k
            per[p] = (sys.intern((r["status"] or "").strip().lower()), po.day(r["issued_date"]), job_of(p, r))
        del rank
        pairs = {}                  # (permit, license) -> earliest contact from_date
        for r in T("sf", con_ds, con_cols, con_where).rows():
            if keep and not keep(r):
                continue
            lic = po.norm_lic(r[lic_col])
            p = (r["permit_number"] or "").strip()
            if not lic or not p:
                continue
            d = po.valid_day(po.day(r[date_col]), cfg) if date_col else ""
            old = pairs.get((p, lic))
            if old is None or (d and (not old or d < old)):
                pairs[(p, lic)] = d
        before = {k: tot[k] for k in ("n", "with_type", "with_value", "with_use", "residential")}
        for (p, lic), from_day in pairs.items():
            rec = per.get(p)
            if rec is None:
                if not (legacy_numeric and p.isdigit()):
                    continue
                when, job = "", job_of(p, None)     # an old all-digit plumbing id: no status, no date
            else:
                st, issued, job = rec
                if not issued and st not in po.SF_ISSUED_STATUS:
                    continue        # never issued
                when = po.valid_day(issued, cfg) or from_day
            add(aggs, tot, lic, when, cfg, *job)
        info["trades"][name] = {k: tot[k] - before[k] for k in before}

    trade("Building", "3pee-9qhc", ["permit_number", "license1", "from_date"], "role='contractor'",
          "i98e-djp9", pa.SF_BUILDING_COLS, "license1", building_job, date_col="from_date")
    del reroof
    ev = trade_values("ftty-kx6y", "permit_valuation")
    trade("Electrical", "fdm7-jqqf", ["license_number", "permit_number", "contact_type"], None,
          "ftty-kx6y", pa.SF_TRADE_COLS, "license_number",
          lambda p, r: (ELEC, "electrical file", ev.get(p, 0.0), None),
          keep=lambda r: (r["contact_type"] or "").strip().lower() not in ("owner", "others"))
    del ev
    pv = trade_values("a6aw-rudh", "valuation")
    trade("Plumbing", "k6kv-9kix", ["license_number", "permit_number"], None,
          "a6aw-rudh", pa.SF_TRADE_COLS, "license_number",
          lambda p, r: plumbing_job(p) + (pv.get(p, 0.0), None), legacy_numeric=True)
    info.update({"type_column": "building: permit_type_definition + reroof; electrical / plumbing: the file itself",
                 "value_column": "building: revised_cost, else estimated_cost; electrical: permit_valuation; plumbing: valuation",
                 "use_column": "building: existing_use, proposed_use; electrical / plumbing: none"})
    return aggs, tot, info


# ------------------------------------------------------------------ sdc
def sdc_job(scope, cat, val):
    scope, cat = " ".join((scope or "").split()), (cat or "").strip()
    m = _SDC_SCOPE.match(scope)
    group = m.group(2) if m else ""
    kind = SDC_SCOPE.get("%s %s" % (m.group(1), group), OTHER) if m else OTHER
    raw = scope or "(empty)"
    if cat == SDC_GRADING:
        if kind != OTHER:
            raw += " [grading record]"
        kind = OTHER
    elif kind == NEW and cat in SDC_ALTERATION:
        kind, raw = REMODEL, raw + " [filed as alteration]"
    res = None
    if cat or group:
        res = "Residential" in cat or group == "RES"
    return (kind, sys.intern(raw), value(val), res)


def build_sdc(root, cfg):
    permits, linfo = po.sdc_licenses(root)
    hist = po.download_whole(po.Table(root, "sdc", po.SDC_HOST, po.SDC_STATUS, pa.SDC_STATUS_COLS))
    first = {}                      # permit -> day of its first "Permit Issued" row
    for r in hist.rows():
        if (r["mapped_status"] or "").strip() != po.SDC_ISSUED:
            continue
        d = po.valid_day(po.day(r["status_date"]), cfg)
        p = po.sdc_permit(r["permit_number"])
        if d and (p not in first or d < first[p]):
            first[p] = d
    issued = {}                     # permit -> earliest issued_date in the pages permit-activity.py cached
    act = po.download_whole(po.Table(root, "act-sdc", po.SDC_HOST, pa.SDC_PERMITS, pa.SDC_PERMIT_COLS))
    for r in act.rows():
        p = po.sdc_permit(r["record_id"])
        d = po.valid_day(po.day(r["issued_date"]), cfg)
        if p and d and (p not in issued or d < issued[p]):
            issued[p] = d
    t = po.download_whole(po.Table(root, "job-sdc", po.SDC_HOST, pa.SDC_PERMITS,
                                   ["record_id", "record_category", "primary_scope_code", "valuation"]))
    jobs = {}
    for r in t.rows():
        p = po.sdc_permit(r["record_id"])
        if not p:
            continue
        j = sdc_job(r["primary_scope_code"], r["record_category"], r["valuation"])
        old = jobs.get(p)
        if old is None:
            jobs[p] = j
        elif j[2] > old[2]:
            jobs[p] = old[:2] + (j[2],) + old[3:]
    aggs, tot = {}, tally()
    missing = 0
    for p, lics in permits.items():
        if not lics:
            continue
        when = first.get(p) or issued.get(p, "")
        if not when and cfg["sdc_number_year"]:
            when = po._SDC_NUM.match(p).group(1)
        j = jobs.get(p)
        if j is None:
            missing += 1
            j = (None, None, 0.0, None)
        for lic in lics:
            add(aggs, tot, lic, when, cfg, *j)
    return aggs, tot, {"type_column": "primary_scope_code (+ record_category)", "value_column": "valuation",
                       "use_column": "record_category, group of primary_scope_code", "file": t.file,
                       "permits_with_license_not_in_%s" % pa.SDC_PERMITS: missing}


# ------------------------------------------------------------------ marin
def marin_job(work_class, construction, fee_code, type_permit, val):
    found, raw = set(), []
    for part in re.split(r"[;,]", fee_code or ""):
        part = part.strip()
        if part:
            m = _MARIN_FEE.match(part)
            found.add(MARIN_FEE.get(m.group(1), OTHER) if m else OTHER)
            raw.append("fee " + (m.group(1) if m else "(not a fee number)"))
    for part in re.split(r"[;,]", construction or ""):
        part = part.strip().lower()
        if part:
            b = MARIN_CONSTRUCTION.get(part, OTHER)
            if b:
                found.add(b)
                raw.append(part if part in MARIN_CONSTRUCTION else "(other construction entry)")
    for part in (work_class or "").split(";"):
        part = part.strip().lower()
        if part in MARIN_WORK_CLASS:
            found.add(MARIN_WORK_CLASS[part])
            raw.append("class " + part)
    kind = next((b for b in MARIN_ORDER if b in found), None)
    if kind in TRADES and len(found & TRADES) > 1:
        kind = OTHER                # two or three trades on one permit
    return (kind, sys.intern(" + ".join(sorted(set(raw)))) if kind else None, value(val),
            MARIN_RES.get((type_permit or "").strip().upper()))


def build_marin(root, cfg):
    t = po.download_whole(po.Table(root, "marin", pi.MARIN_HOST, pi.MARIN_PERMITS, pi.MARIN_PERMIT_COLS))
    permits = {}                    # permit -> [issue day, license, ...], read like permit-activity.py
    for r in t.rows():
        p = (r["permit_tracking_id"] or "").strip().upper()
        lic = po.norm_lic((r["contractor_license"] or "").strip())
        d = po.day(r["issued_date"])
        if not p or not lic or not d:
            continue
        d = po.valid_day(d, cfg)
        rec = permits.get(p)
        if rec is None:
            rec = permits[p] = [d]
        elif d and (not rec[0] or d < rec[0]):
            rec[0] = d
        if lic not in rec[1:]:
            rec.append(sys.intern(lic))
    j = po.download_whole(po.Table(root, "job-marin", pi.MARIN_HOST, pi.MARIN_PERMITS,
                                   ["permit_tracking_id", "type_permit", "permit_work_class", "construction",
                                    "fee_code", "construction_value"]))
    jobs = {}
    for r in j.rows():
        p = (r["permit_tracking_id"] or "").strip().upper()
        if not p:
            continue
        new = marin_job(r["permit_work_class"], r["construction"], r["fee_code"], r["type_permit"], r["construction_value"])
        old = jobs.get(p)
        if old is None or (old[0] is None and new[0] is not None):
            jobs[p] = new
        elif new[2] > old[2]:
            jobs[p] = old[:2] + (new[2],) + old[3:]
    aggs, tot = {}, tally()
    missing = 0
    for p, rec in permits.items():
        job = jobs.get(p)
        if job is None:
            missing += 1
            job = (None, None, 0.0, None)
        for lic in rec[1:]:
            add(aggs, tot, lic, rec[0], cfg, *job)
    return aggs, tot, {"type_column": "fee_code, construction, permit_work_class", "value_column": "construction_value",
                       "use_column": "type_permit", "file": j.file, "permits_not_in_type_pages": missing}


BUILD = {"la": build_la, "la2": build_la2, "sf": build_sf, "sdc": build_sdc, "marin": build_marin}


# ------------------------------------------------------------------ output
def extras(m, y_in):
    """The new keys of one license. m: the merged Lic. y_in: y of its line in out-activity.ndjson."""
    out = {}
    if m.k:
        out["k"] = dict(sorted(m.k.items(), key=lambda kv: (-kv[1], BUCKETS.index(kv[0]))))
    if len(m.vals) >= MIN_VALUES:
        v = sorted(m.vals)
        out["vn"] = len(v)
        for name, q in (("v25", 0.25), ("v50", 0.50), ("v75", 0.75)):
            out[name] = int(round(po.pct(v, q)))
    if m.last and y_in and m.last[:4] == max(y_in):
        out["last"] = m.last
    if m.use and m.use >= RES_MIN_SHARE * m.n:
        out["res"] = m.res
    return out


def main():
    ap = argparse.ArgumentParser(description="Kind of job, job value and last permit day for every license in "
                                             "out-activity.ndjson (see the header of this file).")
    ap.add_argument("--dir", default=os.environ.get("PERMIT_OUTCOMES_DIR") or os.path.join(tempfile.gettempdir(), "permit-outcomes"))
    ap.add_argument("--today", default=None)
    ap.add_argument("--purge-cache", action="store_true")
    a = ap.parse_args()
    src_file = os.path.join(a.dir, "out-activity.ndjson")
    if not os.path.exists(src_file):
        ap.error("%s is not there; run permit-activity.py first" % src_file)
    old_stats = {}
    try:
        with open(os.path.join(a.dir, "stats-activity.json")) as f:
            old_stats = json.load(f)
    except (OSError, ValueError):
        pass
    today = datetime.date.fromisoformat(a.today or old_stats.get("as_of") or datetime.date.today().isoformat())
    cfg = {"today": today.isoformat(), "first_year": str(pa.FIRST_YEAR), "last_year": str(today.year),
           "sdc_number_year": True}
    log("as of %(today)s: years %(first_year)s to %(last_year)s" % cfg)

    lines = []                      # (license, n, y, the line's text)
    used = set()
    with open(src_file, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line:
                continue
            r = json.loads(line)
            if list(r) != KEYS_IN or not line.endswith("}"):
                raise RuntimeError("unexpected line in %s: %s" % (src_file, line[:120]))
            lines.append((r["lic"], r["n"], r["y"], line))
            used.update(r["s"])
    srcs = [s for s in SOURCES if s in used]
    if used - set(SOURCES):
        raise RuntimeError("%s has sources this tool does not know: %s" % (src_file, sorted(used - set(SOURCES))))
    log("%s: %d licenses, sources %s" % (src_file, len(lines), ", ".join(srcs)))

    merged, per_src, failed = {}, {}, []
    for s in srcs:
        _now[0] = s
        try:
            aggs, tot, info = BUILD[s](a.dir, cfg)
        except po.HostBlocked as e:
            log("STOPPED %s: %s" % (s, e))
            failed.append(s)
            continue
        types = sorted(tot.pop("types").items(), key=lambda kv: -kv[1][1])
        st = {"licenses": len(aggs), "permits": tot["n"], "permits_with_type": tot["with_type"],
              "permits_with_value": tot["with_value"], "permits_with_stated_use": tot["with_use"],
              "permits_residential": tot["residential"], "permits_with_issue_day": tot["with_day"],
              "share_with_type": round(tot["with_type"] / tot["n"], 4) if tot["n"] else None,
              "share_with_value": round(tot["with_value"] / tot["n"], 4) if tot["n"] else None,
              "permits_by_bucket": {b: tot["buckets"][b] for b in BUCKETS if b in tot["buckets"]},
              "rows_with_1_dollar_value_ignored": placeholders.get(s, 0),
              "type_values": len(types),
              "types": [{"type": k, "bucket": v[0], "permits": v[1]} for k, v in types[:150]]}
        st.update(info)
        per_src[s] = st
        log("%s: %d licenses, %d permits, %d with a type, %d with a value, %d with a stated use"
            % (s, len(aggs), tot["n"], tot["with_type"], tot["with_value"], tot["with_use"]))
        for lic, x in aggs.items():
            m = merged.get(lic)
            if m is None:
                merged[lic] = x
                continue
            m.n += x.n
            m.use += x.use
            m.res += x.res
            m.vals.extend(x.vals)
            if x.last > m.last:
                m.last = x.last
            for mine, theirs in ((m.y, x.y), (m.k, x.k)):
                for k, c in theirs.items():
                    mine[k] = mine.get(k, 0) + c
        del aggs
    if failed:
        log("nothing written: %s could not be built" % ", ".join(failed))
        sys.exit(1)

    # the same permits as out-activity.ndjson? n and y must be the same for every license
    bad = [l for l, n, y, _ in lines if l not in merged or merged[l].n != n or dict(sorted(merged[l].y.items())) != y]
    extra = set(merged) - set(l for l, _, _, _ in lines)
    if bad or extra:
        log("nothing written: %d licenses differ from %s in n or y (first: %s), %d are not in it. The page "
            "caches are not the ones it was built from." % (len(bad), src_file, bad[:5], len(extra)))
        sys.exit(1)

    out = os.path.join(a.dir, "out-activity2.ndjson")
    have = {"k": 0, "v50": 0, "last": 0, "res": 0}
    buckets = {b: 0 for b in BUCKETS}
    v50s, vns, bucket_licenses = [], [], {b: 0 for b in BUCKETS}
    no_last = {"no y": 0, "no issue day at all": 0, "latest year of y has no day": 0}
    with open(out + ".part", "w", encoding="utf-8") as f:
        for lic, n, y, line in lines:
            m = merged[lic]
            x = extras(m, y)
            assert sum(x.get("k", {}).values()) <= n and all(b in buckets for b in x.get("k", {}))
            for b, c in x.get("k", {}).items():
                buckets[b] += c
                bucket_licenses[b] += 1
            for key in have:
                if key in x:
                    have[key] += 1
            if "v50" in x:
                v50s.append(x["v50"])
                vns.append(x["vn"])
            if "last" in x:
                assert x["last"] <= cfg["today"] and x["last"][:4] in y
            else:
                no_last["no y" if not y else "no issue day at all" if not m.last else "latest year of y has no day"] += 1
            if x:
                line = line[:-1] + "," + json.dumps(x, separators=(",", ":"), ensure_ascii=False)[1:]
            f.write(line + "\n")
    os.replace(out + ".part", out)

    v50s.sort()
    vns.sort()
    qs = (0.10, 0.25, 0.50, 0.75, 0.90, 0.99)
    total = sum(per_src[s]["permits"] for s in srcs)
    stats = {
        "src": "activity2", "as_of": cfg["today"], "sources": srcs, "made_from": "out-activity.ndjson",
        "rows": len(lines), "rows_written": len(lines), "bytes": os.path.getsize(out),
        "n_and_y_equal_to_out_activity_for_every_license": True,
        "rows_with_k": have["k"], "rows_with_v50": have["v50"], "rows_with_last": have["last"], "rows_with_res": have["res"],
        "rows_without_last": no_last,
        "permits": total,
        "permits_with_type": sum(per_src[s]["permits_with_type"] for s in srcs),
        "permits_with_value": sum(per_src[s]["permits_with_value"] for s in srcs),
        "permits_with_stated_use": sum(per_src[s]["permits_with_stated_use"] for s in srcs),
        "permits_residential": sum(per_src[s]["permits_residential"] for s in srcs),
        "permits_by_bucket": buckets, "licenses_by_bucket": bucket_licenses,
        "v50_p10_p25_p50_p75_p90_p99": [po.pct(v50s, q) for q in qs],
        "v50_min": v50s[0] if v50s else None, "v50_max": v50s[-1] if v50s else None,
        "vn_p10_p25_p50_p75_p90_p99": [po.pct(vns, q) for q in qs],
        "buckets": BUCKETS, "value_max": VALUE_MAX, "value_ignored_as_placeholder": VALUE_PLACEHOLDER,
        "min_values_for_percentiles": MIN_VALUES,
        "res_min_share_with_stated_use": RES_MIN_SHARE,
        "sources_with_value": [s for s in srcs if per_src[s]["permits_with_value"]],
        "counts_note": "permits are (permit, license) pairs summed over licenses, as n in out-activity.ndjson",
        "per_source": per_src,
    }
    assert stats["permits_with_type"] == sum(buckets.values())
    with open(os.path.join(a.dir, "stats-activity2.json"), "w") as f:
        json.dump(stats, f, indent=1, sort_keys=True)
    log("wrote %s: %d rows, %d bytes; %d with k, %d with v50, %d with last, %d with res"
        % (out, len(lines), stats["bytes"], have["k"], have["v50"], have["last"], have["res"]))
    if a.purge_cache:
        for s in srcs:
            shutil.rmtree(os.path.join(a.dir, "cache", "job-%s" % s), ignore_errors=True)


if __name__ == "__main__":
    main()
