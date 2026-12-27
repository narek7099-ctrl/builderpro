#!/usr/bin/env python3
# permit-activity.py - in which years, and in which ZIP codes, did a contractor pull permits?
#
# WHAT IT DOES
#   For every California contractor license number (CSLB) it counts the building permits in
#   five public open-data sources by the calendar year the permit was issued and by the ZIP
#   code of the job site, adds the five sources together and writes ONE line of JSON per
#   license into out-activity.ndjson, plus stats-activity.json to check the result with.
#   Nothing is uploaded and no database is touched: the files are for a later import. No API
#   keys, logins or accounts. Python 3 standard library only. Street addresses and people's
#   names are never downloaded: each request selects only a permit number, a license number,
#   an issue date or a job-site ZIP code (the exact columns are listed under SOURCES).
#   Helpers (license normalisation, downloader, page cache, percentiles, output writer) are
#   loaded from permit-outcomes.py and permit-inspections.py in the same folder, so all three
#   tools behave the same way and share one page cache.
#
# HOW TO RUN
#   python3 tools/permit-activity.py --dir /some/work/folder
#   --src          all (default) or a comma list of la,la2,sf,sdc,marin. The output file holds
#                  the sources asked for; stats-activity.json says which ones.
#   --dir          where page caches (DIR/cache) and outputs go. Use the same folder as
#                  permit-outcomes.py / permit-inspections.py and their cached pages (DIR/cache/la,
#                  la2, sf, sdc, marin) are reused: only the ZIP pages (DIR/cache/act-<src>)
#                  are downloaded.
#   --today        the "as of" date; issue dates after it are ignored (default: today)
#   --by-src       also write DIR/out-activity-<src>.ndjson, the same rows before the merge
#   --purge-cache  delete the cached ZIP pages (DIR/cache/act-*) after the output is written
#   Resumable: every downloaded page is cached and skipped the next time. At most 3 downloads
#   run at once. A host that answers 403 or 407, or keeps answering 429, is stopped; nothing
#   is written unless every source asked for was built.
#
# OUTPUT
#   out-activity.ndjson, one line per license with at least one permit:
#     {"lic":"695542","n":548,"y":{"2013":31,"2014":40},"z":{"91311":31,"91352":22},"zn":73,"s":{"la":548}}
#   n    permits: distinct (permit, license) pairs, counted exactly like permit-outcomes.py
#        counts "permits" for the same source, summed over the sources.
#   y    permits per calendar year of issue. Only years with at least one permit, only years
#        from 1990 to the year of --today. A permit with no usable issue date, or issued
#        before 1990, is in n but not in y.
#   z    the (up to) 12 job-site ZIP codes with the most permits, most first.
#   zn   in how many different ZIP codes the license has permits.
#        ZIP codes are 5 digits ("92026-1234" -> "92026") and must be Californian
#        (90000-96199); a permit with no ZIP, or another one, is in n but not in z / zn.
#   s    permits per source (la, la2, sf, sdc, marin), in the merged file only. A reader needs it
#        because the sources cover different years: "la" stops in May 2023, so a license whose
#        permits are mostly "la" shows a drop after 2023 that is the end of the file, not of the work.
#   stats-activity.json: per source and for the merged file the licenses, the sum of n, how
#   many permits have no date / a year out of range / no ZIP, permits per year, and
#   percentiles of n and zn.
#
# SOURCES
#   Two kinds of file are read for a source: the permit -> license (+ issue date) pages that
#   permit-outcomes.py / permit-inspections.py already cache, with the same columns so the
#   cache is shared, and a new "permit number, ZIP" page set of the file that carries the
#   job-site ZIP. The server cannot count per license and ZIP itself: in San Francisco and San
#   Diego County the license is in one file and the ZIP in another, and "permits" are distinct
#   (permit, normalised license) pairs, which SoQL cannot build. A permit listed with more
#   than one ZIP takes the ZIP most of its rows have (the lowest one on a tie).
#
#   la     Los Angeles, data.lacity.org, hbkd-qubn (LADBS permits issued 2013-01..2023-05).
#          Columns: pcis_permit, license, issue_date (shared cache) and pcis_permit, zip_code.
#          The file ends in May 2023: a license shows no "la" permits after that.
#   la2    Los Angeles after the old file ends, 3f9m-afei (Certificate of Occupancy permits),
#          rows dated 2023-05-20 or later whose permit is not in hbkd-qubn, exactly the
#          permits permit-outcomes.py counts as "la2". Extra columns: pcis_permit, zip_code.
#          In this file the date is the date of the CERTIFICATE (the job was finished), not
#          of the permit, so y counts these permits in the year they were certified.
#   sf     San Francisco, data.sf.gov. Contacts joined to permits like permit-outcomes.py:
#            building    3pee-9qhc (role = contractor)  ->  i98e-djp9   ZIP column zipcode
#            electrical  fdm7-jqqf (not Owner / Others)  ->  ftty-kx6y   ZIP column zip_code
#            plumbing    k6kv-9kix                       ->  a6aw-rudh   ZIP column zipcode
#          Issue date = the permit's issued date, else the contact's from_date. The ZIP is
#          the permit's (job site), never the contact's own ZIP.
#   sdc    San Diego County, unincorporated area, data.sandiegocounty.gov. Permit -> license
#          from 4ju2-mf55 (permit numbers that start with PDS, license state CA or blank).
#          ZIP from red2-qccu "Building Permits" (columns record_id, zip_code, issued_date;
#          record_id is the permit number). The ZIP in 4ju2-mf55 is the contractor's own
#          address and is not used. Issue date, first one that exists:
#            1. the first "Permit Issued" row in beua-23q8 "Building Permits - Status History"
#               (what permit-outcomes.py uses),
#            2. issued_date in red2-qccu,
#            3. the year in the permit number (PDS2019-RESALT-001234 -> 2019). That is the
#               year the permit was applied for; the county has no issue date for most
#               permits before 2013. stats-activity.json counts each of the three and shows
#               how often 3 agrees with 1 / 2 where both exist. --sdc-no-number-year turns
#               3 off (those permits then have no date).
#   marin  Marin County, data.marincounty.gov, mkbn-caye "Building Permit" (licensed ODbL,
#          attribution "County of Marin, CA"). Columns permit_tracking_id, contractor_license,
#          issued_date (shared cache) and permit_tracking_id, zipcode. Read like pro-facts and
#          permit-inspections.py read it: a contractor license and an issued date must be there.
#
# LICENSE NUMBERS
#   Normalised with permit-outcomes.py norm_lic (same as supabase/functions/pro-facts normLic).

import argparse
import datetime
import importlib.util
import os
import re
import shutil
import sys
import tempfile

FIRST_YEAR = 1990
TOP_ZIPS = 12
SOURCES = ["la", "la2", "sf", "sdc", "marin"]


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


pi = _load("permit-inspections.py", "permit_inspections")
po = pi.po                          # one copy of permit-outcomes.py: one download gate, one block list
po.UA = "permit-activity/1.0 (python-urllib)"
log = po.log

# These column lists must stay identical to permit-outcomes.py (build_la, build_sf, build_sdc),
# so that the tools share DIR/cache/la, DIR/cache/sf and DIR/cache/sdc.
LA_COLS = ["pcis_permit", "license", "issue_date"]
SF_BUILDING_COLS = ["permit_number", "status", "status_date", "issued_date", "completed_date",
                    "permit_type_definition", "existing_use", "proposed_use", "estimated_cost", "revised_cost"]
SF_TRADE_COLS = ["permit_number", "status", "issued_date", "completed_date"]
SDC_STATUS_COLS = ["permit_number", "status", "status_date", "mapped_status", "status_id"]
SDC_PERMITS = "red2-qccu"
SDC_PERMIT_COLS = ["record_id", "zip_code", "issued_date"]


# ------------------------------------------------------------------ polite downloads
_po_get = po.http_get


def http_get(host, path, params):
    """permit-outcomes.py http_get, plus: a host that keeps answering 429 is stopped as well."""
    try:
        return _po_get(host, path, params)
    except RuntimeError as e:
        if "HTTP Error 429" in str(e):
            po._blocked.add(host)
            raise po.HostBlocked("%s kept answering 429; stopping on this host" % host)
        raise


po.http_get = http_get


# ------------------------------------------------------------------ ZIP codes
_ZIP = re.compile(r"^(9[0-5]\d{3}|96[01]\d{2})(?:-?\d{4})?(?:\.0+)?$", re.ASCII)
_ZIPISH = re.compile(r"^\d{5}(?:-?\d{4})?(?:\.0+)?$", re.ASCII)


def norm_zip(raw):
    """'92026', '92026-1234', '920261234' -> '92026'; anything else, or not Californian -> ''."""
    m = _ZIP.match((raw or "").strip())
    return sys.intern(m.group(1)) if m else ""


def zip_of(table, permit_col, zip_col, norm=lambda p: p.strip(), more=None):
    """permit -> job-site ZIP from a cached "permit, ZIP" table. A permit with rows in several
    ZIPs takes the one most of its rows have, the lowest on a tie. `more` (optional) is called
    with (permit, row) for every row, to pick up another column of the same pages."""
    one, many = {}, {}
    info = {"dataset": table.ds, "rows": 0, "rows_without_zip": 0, "rows_with_other_zip": 0}
    for r in table.rows():
        info["rows"] += 1
        p = norm(r[permit_col] or "")
        if not p:
            continue
        if more:
            more(p, r)
        raw = (r[zip_col] or "").strip()
        z = norm_zip(raw)
        if not z:
            info["rows_without_zip" if not raw else "rows_with_other_zip"] += 1
            if raw and not _ZIPISH.match(raw):
                info["rows_with_zip_not_5_digits"] = info.get("rows_with_zip_not_5_digits", 0) + 1
            continue
        c = many.get(p)
        if c is not None:
            c[z] = c.get(z, 0) + 1
        elif p not in one:
            one[p] = z
        elif one[p] != z:
            many[p] = {one[p]: 1, z: 1}
        else:
            many[p] = {z: 2}
    split = 0
    for p, c in many.items():
        if len(c) > 1:
            split += 1
            one[p] = min(c.items(), key=lambda kv: (-kv[1], kv[0]))[0]
    info["permits_with_zip"] = len(one)
    info["permits_listed_in_two_or_more_zips"] = split
    info["distinct_zips"] = len(set(one.values()))
    if getattr(table, "file", None):
        info["file"] = table.file
    return one, info


# ------------------------------------------------------------------ counting
def tally():
    return {"n": 0, "no_date": 0, "year_out_of_range": 0, "with_zip": 0}


def add(aggs, tot, lic, when, z, cfg):
    """One permit of one license. `when` is an issue day ("2019-04-02"), a year ("2019") or ""."""
    a = aggs.get(lic)
    if a is None:
        a = aggs[lic] = [0, {}, {}]         # permits, year -> permits, ZIP -> permits
    a[0] += 1
    tot["n"] += 1
    if not when:
        tot["no_date"] += 1
    else:
        y = when[:4]
        if cfg["first_year"] <= y <= cfg["last_year"]:
            a[1][y] = a[1].get(y, 0) + 1
        else:
            tot["year_out_of_range"] += 1
    if z:
        a[2][z] = a[2].get(z, 0) + 1
        tot["with_zip"] += 1


def row(lic, a):
    top = sorted(a[2].items(), key=lambda kv: (-kv[1], kv[0]))[:TOP_ZIPS]
    return {"lic": lic, "n": a[0], "y": dict(sorted(a[1].items())), "z": dict(top), "zn": len(a[2])}


def summarize(aggs, tot=None):
    years = {}
    for a in aggs.values():
        for y, c in a[1].items():
            years[y] = years.get(y, 0) + c
    ns = sorted(a[0] for a in aggs.values())
    zs = sorted(len(a[2]) for a in aggs.values() if a[2])
    qs = (0.50, 0.75, 0.90, 0.99)
    s = {
        "licenses": len(aggs), "n": sum(ns), "sum_of_y": sum(years.values()),
        "licenses_with_y": sum(1 for a in aggs.values() if a[1]),
        "licenses_with_z": len(zs),
        "licenses_n_ge10": sum(1 for n in ns if n >= 10),
        "licenses_n_ge100": sum(1 for n in ns if n >= 100),
        "n_p50_p75_p90_p99": [po.pct(ns, q) for q in qs], "n_max": ns[-1] if ns else None,
        "zn_p50_p75_p90_p99": [po.pct(zs, q) for q in qs], "zn_max": zs[-1] if zs else None,
        "permits_by_year": dict(sorted(years.items())),
    }
    if tot is not None:
        s.update({"permits_without_issue_date": tot["no_date"],
                  "permits_with_year_out_of_range": tot["year_out_of_range"],
                  "permits_with_zip": tot["with_zip"],
                  "share_with_zip": round(tot["with_zip"] / tot["n"], 4) if tot["n"] else None})
        assert s["n"] == tot["n"] and s["sum_of_y"] == tot["n"] - tot["no_date"] - tot["year_out_of_range"]
    return s


# ------------------------------------------------------------------ la, la2
_la_memo = {}


def la_permits(root):
    """hbkd-qubn permit -> [issue day, license, license, ...], read like permit-outcomes.py build_la."""
    if root in _la_memo:
        return _la_memo[root]
    base = po.Table(root, "la", po.LA_HOST, "hbkd-qubn", LA_COLS).download()
    permits = {}
    for r in base.rows():
        p = (r["pcis_permit"] or "").strip()
        if not p:
            continue
        rec = permits.get(p)
        if rec is None:
            rec = permits[p] = [po.day(r["issue_date"])]
        elif not rec[0]:
            rec[0] = po.day(r["issue_date"])
        lic = po.norm_lic(r["license"])
        if lic and lic not in rec[1:]:
            rec.append(sys.intern(lic))
    _la_memo[root] = permits
    return permits


def build_la(root, cfg):
    permits = la_permits(root)
    zips, zinfo = zip_of(po.Table(root, "act-la", po.LA_HOST, "hbkd-qubn", ["pcis_permit", "zip_code"]).download(),
                         "pcis_permit", "zip_code")
    aggs, tot = {}, tally()
    for p, rec in permits.items():
        # permit-outcomes.py falls back on the issue date in the LADBS status files when
        # hbkd-qubn has none; no permit needs that today, so those files are not read here.
        when = po.valid_day(rec[0], cfg)
        z = zips.get(p, "")
        for lic in rec[1:]:
            add(aggs, tot, lic, when, z, cfg)
    return aggs, tot, {"zip": zinfo, "distinct_permits": len(permits), "date": "issue_date of the permit",
                       "note": "the file ends in May 2023"}


def build_la2(root, cfg):
    seen = la_permits(root)
    t = po.Table(root, "la2", po.LA_HOST, "3f9m-afei", pi.LA2_COLS, pi.LA2_WHERE).download()
    best, order = {}, 0             # (permit, license) -> (status day, day); the latest status row wins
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
            best[(p, lic)] = (sd, when)
    zips, zinfo = zip_of(po.Table(root, "act-la2", po.LA_HOST, "3f9m-afei", ["pcis_permit", "zip_code"],
                                  pi.LA2_WHERE).download(), "pcis_permit", "zip_code")
    aggs, tot = {}, tally()
    other_year = 0                  # certified in another year than the permit was applied for
    for (p, lic), (sd, when) in best.items():
        when = po.valid_day(when, cfg)
        if when and p[:2].isdigit() and p[:2] != when[2:4]:
            other_year += 1
        add(aggs, tot, lic, when, zips.get(p, ""), cfg)
    return aggs, tot, {"zip": zinfo, "date": "date of the certificate of occupancy, not of the permit",
                       "permits_certified_in_another_year_than_the_year_in_the_permit_number": other_year}


# ------------------------------------------------------------------ sf
def build_sf(root, cfg):
    T = lambda src, ds, cols, where=None: po.Table(root, src, po.SF_HOST, ds, cols, where).download()
    aggs, tot, info = {}, tally(), {"zip": {}, "trades": {}, "date": "issued date of the permit, else the contact's from_date"}

    def trade(name, con_ds, con_cols, con_where, per_ds, per_cols, zip_col, lic_col,
              date_col=None, keep=None, legacy_numeric=False):
        """One contact file joined to its permit file, step by step like permit-outcomes.py build_sf."""
        per, rank = {}, {}          # permit -> (status, issued day); the latest row wins for repeats
        for r in T("sf", per_ds, per_cols).rows():
            p = (r["permit_number"] or "").strip()
            if not p:
                continue
            k = (po.day(r.get("status_date")), po.day(r["completed_date"]), po.day(r["issued_date"]))
            if p in per and k <= rank[p]:
                continue
            rank[p] = k
            per[p] = (sys.intern((r["status"] or "").strip().lower()), po.day(r["issued_date"]))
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
        zips, info["zip"][name] = zip_of(T("act-sf", per_ds, ["permit_number", zip_col]), "permit_number", zip_col)
        before = dict(tot)
        for (p, lic), from_day in pairs.items():
            rec = per.get(p)
            if rec is None:
                if not (legacy_numeric and p.isdigit()):
                    continue
                when = ""           # an old all-digit plumbing id: a permit with no status and no date
            else:
                st, issued = rec
                if not issued and st not in po.SF_ISSUED_STATUS:
                    continue        # never issued
                when = po.valid_day(issued, cfg) or from_day
            add(aggs, tot, lic, when, zips.get(p, ""), cfg)
        info["trades"][name] = {k: tot[k] - before[k] for k in tot}

    trade("Building", "3pee-9qhc", ["permit_number", "license1", "from_date"], "role='contractor'",
          "i98e-djp9", SF_BUILDING_COLS, "zipcode", "license1", date_col="from_date")
    trade("Electrical", "fdm7-jqqf", ["license_number", "permit_number", "contact_type"], None,
          "ftty-kx6y", SF_TRADE_COLS, "zip_code", "license_number",
          keep=lambda r: (r["contact_type"] or "").strip().lower() not in ("owner", "others"))
    trade("Plumbing", "k6kv-9kix", ["license_number", "permit_number"], None,
          "a6aw-rudh", SF_TRADE_COLS, "zipcode", "license_number", legacy_numeric=True)
    return aggs, tot, info


# ------------------------------------------------------------------ sdc
def build_sdc(root, cfg):
    permits, linfo = po.sdc_licenses(root)
    hist = po.download_whole(po.Table(root, "sdc", po.SDC_HOST, po.SDC_STATUS, SDC_STATUS_COLS))
    first = {}                      # permit -> day of its first "Permit Issued" row (as in permit-outcomes.py)
    for r in hist.rows():
        if (r["mapped_status"] or "").strip() != po.SDC_ISSUED:
            continue
        d = po.valid_day(po.day(r["status_date"]), cfg)
        p = po.sdc_permit(r["permit_number"])
        if d and (p not in first or d < first[p]):
            first[p] = d
    issued = {}                     # permit -> earliest issued_date in red2-qccu

    def more(p, r):
        d = po.valid_day(po.day(r["issued_date"]), cfg)
        if d and (p not in issued or d < issued[p]):
            issued[p] = d

    zips, zinfo = zip_of(po.download_whole(po.Table(root, "act-sdc", po.SDC_HOST, SDC_PERMITS, SDC_PERMIT_COLS)),
                         "record_id", "zip_code", norm=po.sdc_permit, more=more)
    aggs, tot = {}, tally()
    used = {"first Permit Issued row": 0, "issued_date of %s" % SDC_PERMITS: 0, "year in the permit number": 0}
    lag = {}                        # year of issue minus year in the permit number -> permits (where both exist)
    in_file = 0
    for p, lics in permits.items():
        if not lics:
            continue
        year = po._SDC_NUM.match(p).group(1)
        when = first.get(p) or issued.get(p, "")
        if when:
            used["first Permit Issued row" if p in first else "issued_date of %s" % SDC_PERMITS] += 1
            d = int(when[:4]) - int(year)
            k = str(d) if -1 <= d <= 2 else ("3 or more" if d > 2 else "-2 or less")
            lag[k] = lag.get(k, 0) + 1
        elif cfg["sdc_number_year"]:
            used["year in the permit number"] += 1
            when = year
        if p in zips or p in issued:
            in_file += 1
        for lic in lics:
            add(aggs, tot, lic, when, zips.get(p, ""), cfg)
    return aggs, tot, {
        "zip": zinfo, "licenses_file": linfo.get("contractors_file"), "status_file": hist.file,
        "permits_with_license": linfo["permits_with_usable_license"],
        "permits_with_license_and_a_zip_or_issued_date_in_%s" % SDC_PERMITS: in_file,
        "date": "first of: first Permit Issued row, issued_date, year in the permit number",
        "date_taken_from": used,
        "year_of_issue_minus_year_in_permit_number": dict(sorted(lag.items())),
        "note": "date_taken_from and the year comparison count permits; a permit listed under two licenses is one",
    }


# ------------------------------------------------------------------ marin
def build_marin(root, cfg):
    t = po.download_whole(po.Table(root, "marin", pi.MARIN_HOST, pi.MARIN_PERMITS, pi.MARIN_PERMIT_COLS))
    permits = {}                    # permit -> [issue day, license, ...], read like permit-inspections.py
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
    zips, zinfo = zip_of(po.download_whole(po.Table(root, "act-marin", pi.MARIN_HOST, pi.MARIN_PERMITS,
                                                    ["permit_tracking_id", "zipcode"])),
                         "permit_tracking_id", "zipcode", norm=lambda p: p.strip().upper())
    aggs, tot = {}, tally()
    for p, rec in permits.items():
        for lic in rec[1:]:
            add(aggs, tot, lic, rec[0], zips.get(p, ""), cfg)
    return aggs, tot, {"zip": zinfo, "permits_file": t.file, "permits_with_license_and_issued_date": len(permits),
                       "date": "issued_date of the permit"}


BUILD = {"la": build_la, "la2": build_la2, "sf": build_sf, "sdc": build_sdc, "marin": build_marin}


def main():
    ap = argparse.ArgumentParser(description="Permits per year and per ZIP code for every California contractor "
                                             "license (see the header of this file).")
    ap.add_argument("--src", default="all", help="all, or a comma list of " + ",".join(SOURCES))
    ap.add_argument("--dir", default=os.environ.get("PERMIT_OUTCOMES_DIR") or os.path.join(tempfile.gettempdir(), "permit-outcomes"))
    ap.add_argument("--today", default=datetime.date.today().isoformat())
    ap.add_argument("--by-src", action="store_true")
    ap.add_argument("--sdc-no-number-year", action="store_true")
    ap.add_argument("--purge-cache", action="store_true")
    a = ap.parse_args()
    srcs = SOURCES if a.src == "all" else [s.strip() for s in a.src.split(",") if s.strip()]
    if not srcs or any(s not in BUILD for s in srcs) or len(set(srcs)) != len(srcs):
        ap.error("--src must be all or a comma list of " + ",".join(SOURCES))
    today = datetime.date.fromisoformat(a.today)
    cfg = {"today": today.isoformat(), "first_year": str(FIRST_YEAR), "last_year": str(today.year),
           "sdc_number_year": not a.sdc_no_number_year}
    os.makedirs(a.dir, exist_ok=True)
    log("as of %(today)s: years %(first_year)s to %(last_year)s" % cfg)

    merged, per_src, failed = {}, {}, []
    for s in srcs:
        try:
            aggs, tot, info = BUILD[s](a.dir, cfg)
        except po.HostBlocked as e:
            log("STOPPED %s: %s" % (s, e))
            failed.append(s)
            continue
        st = summarize(aggs, tot)
        st.update(info)
        per_src[s] = st
        log("%s: %d licenses, %d permits, %d without a date, %d with a year out of range, %d with a ZIP"
            % (s, st["licenses"], st["n"], tot["no_date"], tot["year_out_of_range"], tot["with_zip"]))
        if a.by_src:
            po.write_out(a.dir, "activity-%s" % s,
                         [dict(row(l, aggs[l]), src=s) for l in sorted(aggs, key=po.lic_sort)], dict(st, src=s))
        for lic, x in aggs.items():
            m = merged.get(lic)
            if m is None:
                m = merged[lic] = [0, {}, {}, 0, {}]
            m[0] += x[0]
            m[3] += 1
            m[4][s] = x[0]
            for i in (1, 2):
                for k, c in x[i].items():
                    m[i][k] = m[i].get(k, 0) + c
        del aggs
    if failed:
        log("nothing written: %s could not be built" % ", ".join(failed))
        sys.exit(1)

    stats = summarize(merged)
    stats.update({
        "src": "activity", "as_of": cfg["today"], "sources": srcs,
        "years": "%(first_year)s to %(last_year)s" % cfg, "top_zips": TOP_ZIPS,
        "sources_with_zip": [s for s in srcs if per_src[s]["permits_with_zip"]],
        "permits_without_issue_date": sum(per_src[s]["permits_without_issue_date"] for s in srcs),
        "permits_with_year_out_of_range": sum(per_src[s]["permits_with_year_out_of_range"] for s in srcs),
        "permits_with_zip": sum(per_src[s]["permits_with_zip"] for s in srcs),
        "licenses_in_two_or_more_sources": sum(1 for m in merged.values() if m[3] > 1),
        "n_note": "n is summed over licenses; a permit listed under two licenses is in both",
        "per_source": per_src,
    })
    assert stats["n"] == sum(per_src[s]["n"] for s in srcs)
    assert stats["sum_of_y"] == stats["n"] - stats["permits_without_issue_date"] - stats["permits_with_year_out_of_range"]
    po.write_out(a.dir, "activity", [dict(row(l, merged[l]), s=merged[l][4]) for l in sorted(merged, key=po.lic_sort)], stats)
    if a.purge_cache:
        for s in srcs:
            shutil.rmtree(os.path.join(a.dir, "cache", "act-%s" % s), ignore_errors=True)


if __name__ == "__main__":
    main()
