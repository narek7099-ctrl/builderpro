#!/usr/bin/env python3
# permit-inspections.py - how did the city's inspections of a contractor's permits turn out?
#
# WHAT IT DOES
#   Reads the City of Los Angeles building-inspection records (data.lacity.org, Socrata),
#   counts for every California contractor license number (CSLB) how many inspection results
#   on that contractor's permits were approvals and how many were corrections / not passed,
#   and writes one line of JSON per license into out-insp.ndjson plus stats-insp.json.
#   Nothing is uploaded and no database is touched: the files are for a later import. No API
#   keys, logins or accounts. Python 3 standard library only. Street addresses and people's
#   names are never downloaded: the inspection file is never read row by row, the server is
#   asked for counts per (permit, result) and nothing else.
#   Helpers (license normalisation, downloader, page cache, percentiles, output writer) are
#   loaded from permit-outcomes.py in the same folder, so both tools behave the same way.
#
#   Two more places can be built with --src: San Diego County (unincorporated area) and
#   Marin County. They are described under OTHER SOURCES at the end of this header;
#   everything before that is about Los Angeles, which stays the default.
#
# HOW TO RUN
#   python3 tools/permit-inspections.py --dir /some/work/folder
#   --src            la (default) | sdc | marin
#   --dir            where page caches (DIR/cache) and outputs (DIR/out-insp.ndjson,
#                    DIR/stats-insp.json) go. Use the same folder as permit-outcomes.py and
#                    its cached permit pages (DIR/cache/la, DIR/cache/la2) are reused.
#   --today          the "as of" date; inspection dates after it are ignored (default: today)
#   --no-la2         join to hbkd-qubn only (see PERMIT -> LICENSE below)
#   --purge-cache    delete the cached inspection pages after the output is written
#   Resumable: every downloaded page is saved to DIR/cache/insp/9w5z-rg2h/ and is skipped the
#   next time. At most 3 downloads run at once. A 403/407 from the host stops the run.
#
# THE INSPECTION FILE
#   9w5z-rg2h "Building and Safety Inspections": about 12 million rows, inspections dated
#   2013-01 onwards, replaced by the city once a week. Columns used: permit,
#   inspection_result, inspection_date. Not used: address, lat_lon, permit_status, inspection.
#   One row is ONE INSPECTION ITEM, not one site visit: an inspector who checks framing,
#   smoke detectors and the foundation on the same day writes three rows, each with its own
#   result. A re-inspection after corrections is a new row. Permits that end in a certificate
#   of occupancy also get a few paperwork rows (inspection type "CofO Issuance" /
#   "Inspection") with results such as CofO Issued or a second Permit Finaled.
#   Known hole: rows dated from late July to early December 2014 (about 276,000) and about
#   205,000 rows with no date carry no result at all, so nothing is counted for them.
#
# HOW IT IS DOWNLOADED
#   The server does the counting:
#     $select = permit, inspection_result, count(*) as n,
#               min(inspection_date) as first_on, max(inspection_date) as last_on
#     $group  = permit, inspection_result      $order = permit, inspection_result
#   (about 5.6 million groups instead of 12 million rows). The work is split by the first two
#   characters of the permit number (the year the permit was applied for), and each part is
#   paged with $limit/$offset. Before the first page the tool asks how many groups and rows
#   each part has (plan.json); every page must come back with the expected number of groups
#   and every part must add up to its row count. The file's row count and newest :updated_at
#   are checked before and after: if the city replaced the file in between, the run stops and
#   asks for the cache to be deleted, because pages from two versions cannot be mixed.
#
# PERMIT -> LICENSE
#   hbkd-qubn (LADBS permits issued 2013-01..2023-05), columns pcis_permit, license - the
#   same cached pages permit-outcomes.py --src la uses. Unless --no-la2 is given, permits in
#   3f9m-afei (certificate-of-occupancy permits, rows dated 2023-05-20 or later) that are NOT
#   in hbkd-qubn are added, exactly the permits permit-outcomes.py counts as "la2". Those are
#   only permits that already received a certificate, so they are finished jobs by
#   construction; stats-insp.json reports their share separately ("via_la2").
#   Permit numbers: the inspection file writes "14044 10000 02293" on most rows and
#   "14044-10000-02293" on about 1.16 million rows dated 2013 and 2014 (the two spellings
#   take turns by month and never repeat the same inspection); the permit files always use
#   dashes. Everything is normalised to upper case with every run of spaces or dashes turned
#   into one dash, so a permit inspected under both spellings is counted as one permit.
#   License numbers: normalised with permit-outcomes.py norm_lic (same as pro-facts normLic).
#   A permit listed under two licenses counts for both. Inspections on permits with no usable
#   license (owner-builders, "0", blanks) and on permits that are in neither file are not
#   counted for anybody; the join rate is in stats-insp.json, overall and by permit year.
#
# RESULT VALUES
#   ok   the inspection item ended in an approval:
#          Approved, Partial Approval, Conditional Approval, Approved Pending GreenApproval,
#          Permit Finaled, SGSOV Approved (seismic gas shut-off valve), Event Approved,
#          OK for CofO, OK to Issue CofO, OK for CofC, OK for TCO, OK to Issue TCO,
#          CofO Issued, TCO Issued
#   fix  the work did not pass:
#          Corrections Issued, Not Ready for Inspection, SGSOV Not Ready, Event Denied
#   left out (says nothing about the work, or is unclear):
#          not carried out   Insp Scheduled, Insp Cancelled, Cancelled, Pre-inspection
#                            Cancelled, No Access for Inspection, Pending, Pending Review,
#                            blank
#          not needed        Not Applicable, Not Required, SGSOV Not Required, SGSOV No Gas,
#                            SGSOV Gas Company, SGSOV Letter Request
#          paperwork         CofO in Progress, CofO on Hold, CofO Corrected, CofO Reactivated,
#                            CofO Superseded, CofO Revoked, TCO Renewed, Permit Expired,
#                            Permit Closed, Permit Withdrawn, Permit Revoked, OK to Expire
#                            Permit, OTC Issued, Off-Hour Fees Due, Payment Voided, Voided,
#                            No Progress, every "...-Status Void" value, Completed (all of it
#                            is "Public Counter" and storm-water paperwork)
#          unclear           Partial Inspection (the inspector did not finish; neither a pass
#                            nor a fail), Completed (special insp), Completed-MF (special
#                            insp), Permit Fianled (sic, 16 rows that travel with CofO
#                            Reactivated), and the code-enforcement results Order to Comply
#                            Issued, Violation Observed, NOV Issued, Refer to Special
#                            Investigation, No Violation (special insp), which are as often
#                            about the property as about the contractor's work
#   A value that is not in these lists (a new one the city starts using) is left out and shown
#   as "left out (new value)" in the table the tool prints.
#   Conditional Approval and Approved Pending GreenApproval are approvals with strings
#   attached (most Conditional Approvals are deputy-inspector reports on concrete, anchors
#   and welding). They count as ok; stats-insp.json also gives totals and percentiles with
#   them left out ("strict").
#
# OUTPUT
#   out-insp.ndjson, one line per license with at least one ok or fix result:
#     {"lic":"695542","n":412,"ok":301,"fix":111,"permits":150,
#      "first_on":"2013-02-01","last_on":"2023-04-30"}
#   n        ok + fix
#   permits  distinct permits of the license with at least one ok or fix result
#   first_on / last_on  earliest and latest date of an ok or fix result (null if none is dated)
#   stats-insp.json: rows read, join rate (overall and by permit year), licenses written,
#   totals of n / ok / fix, the table of result values with their bucket, and the
#   10th/25th/50th/75th/90th percentile of ok/n among licenses with n >= 20 and n >= 10.
#
# OTHER SOURCES
#   Same method (the server counts per permit and result, nothing is read row by row, no
#   address, inspector or contact column is ever selected) and the same row shape. Outputs:
#   DIR/out-insp-<src>.ndjson and DIR/stats-insp-<src>.json; page cache: DIR/cache/insp-<src>.
#   Both files are small enough to be paged in one piece. Their version (row count + newest
#   :updated_at) is checked before and after, like the Los Angeles file.
#
#   --src sdc   San Diego County, data.sandiegocounty.gov, scza-92kc "Building Inspections"
#     (about 950,000 rows, inspections since 2005, replaced every night). Columns used:
#     record_id, status, inspection_date. One row is one inspection of one kind (199 - FINAL,
#     121 - COMBO FRAME, ...) on one permit; a re-inspection is a new row.
#     Permit -> license: 4ju2-mf55 "Building Permits - Contractors", read exactly like
#     permit-outcomes.py --src sdc (same cached pages, DIR/cache/sdc): record_id equals
#     permit_number, permit numbers that start with PDS, license state CA or blank.
#       ok        Pass
#       fix       Fail
#       left out  Monitor   99.9% of them are the routine storm-water site checks (170/171/172
#                           - STORMWATER INSP LOW/MEDIUM/HIGH), which are logged as Monitor
#                           whatever the inspector saw; neither a pass nor a fail
#                 Done      office and site paperwork: 107 - PERMIT RENEWAL (IN OFFICE),
#                           102 - BUILDING SITE INSPECTION and 103 - GRADING SITE INSPECTION
#                           (the visit before work starts), 154 - COMPLAINT/INVESTIGATION,
#                           100 - PROGRESS; it records that a visit happened, not a verdict
#                 Cancel, Cancelled, In Process   the inspection was not carried out
#                 Completed (5 rows), blank
#     The county has no separate "not ready" or "no access" result: whatever it books that
#     way is inside Fail (30% of all 199 - FINAL results are Fail). It has no "partial approval"
#     either, and on big phased jobs the progress visits are booked as Fail: one commercial
#     permit carries 1,192 Fail and 31 Pass. So two kinds of permit are left out whole:
#       commercial permits (type COMPRI, COMACC, COMALT...: 46% to 68% Pass against 72% to 76%
#       on home permits, a difference in the job, not in the contractor)
#       any permit with more than 100 Pass/Fail results (a few dozen, 4% to 42% Pass)
#
#   --src marin   Marin County, data.marincounty.gov, yfwm-p533 "Building Permit Inspection"
#     (about 187,000 rows, inspections since 2014, edited daily; licensed ODbL, attribution
#     "County of Marin, CA"). Columns used: permit_tracking_id, inspection_result,
#     inspection_date. Permit -> license: mkbn-caye "Building Permit" (columns
#     permit_tracking_id, contractor_license, issued_date), read like pro-facts reads it:
#     a contractor license and an issued date must be present. Only about a third of the
#     county's permits name a contractor license.
#       ok        APPROVED, PARTAPPROV (partial approval), APPROVCOND (approved with
#                 conditions, 72 rows)
#       fix       NOTAPPROV, NOTREADY (439 rows; only permits whose id starts with B have
#                 "not ready" as a value of its own)
#       left out  CANCELINSP/NOACCESS/NOTREADY   one value, used on permits with all-digit
#                           ids, that mixes cancelled, no access and not ready; it cannot
#                           be split
#                 CANCELINSP, NOACCESS, CANCELPRMT, REVOKED   not carried out
#                 EXPIRED   an inspection request that ran out without a result
#                 NA, blank
#     The county runs two kinds of permit ids side by side: all-digit ids (70% of the
#     inspection rows, 94% of the counted ones, because few B permits name a license) and
#     ids that start with B (since 2016). Because "not ready" is hidden inside the mixed
#     value on all-digit permits, fix is undercounted there, and ok/n in Marin runs higher
#     than in Los Angeles or San Diego for that reason alone.

import argparse
import csv
import datetime
import gzip
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor


def _load_outcomes():
    """permit-outcomes.py has a dash in its name, so it is loaded by path (no .pyc is written)."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "permit-outcomes.py")
    spec = importlib.util.spec_from_file_location("permit_outcomes", path)
    mod = importlib.util.module_from_spec(spec)
    keep = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        spec.loader.exec_module(mod)
    finally:
        sys.dont_write_bytecode = keep
    return mod


po = _load_outcomes()
po.UA = "permit-inspections/1.0 (python-urllib)"
log = po.log

SRC = "insp"
INSP_DS = "9w5z-rg2h"
LIMIT = 50000
SELECT = ("permit, inspection_result, count(*) as n, "
          "min(inspection_date) as first_on, max(inspection_date) as last_on")
GROUP = "permit, inspection_result"

# The la2 columns and filter must stay identical to permit-outcomes.py build_la2, so that
# both tools share DIR/cache/la2.
LA2_COLS = ["license", "pcis_permit", "permit_type", "permit_sub_type", "issue_date", "cofo_issue_date",
            "latest_status", "status_date", "valuation", "of_residential_dwelling_units"]
LA2_WHERE = "issue_date >= '%s' or (issue_date is null and cofo_issue_date >= '%s')" % (po.LA2_FROM, po.LA2_FROM)

OK = [
    "Approved", "Partial Approval", "Conditional Approval", "Approved Pending GreenApproval",
    "Permit Finaled", "SGSOV Approved", "Event Approved",
    "OK for CofO", "OK to Issue CofO", "OK for CofC", "OK for TCO", "OK to Issue TCO",
    "CofO Issued", "TCO Issued",
]
SOFT_OK = {"Conditional Approval", "Approved Pending GreenApproval"}    # ok, but left out of "strict"
FIX = ["Corrections Issued", "Not Ready for Inspection", "SGSOV Not Ready", "Event Denied"]
OUT = {
    "not carried out": ["Insp Scheduled", "Insp Cancelled", "Cancelled", "Pre-inspection Cancelled",
                        "No Access for Inspection", "Pending", "Pending Review", ""],
    "not needed": ["Not Applicable", "Not Required", "SGSOV Not Required", "SGSOV No Gas",
                   "SGSOV Gas Company", "SGSOV Letter Request"],
    "paperwork": ["CofO in Progress", "CofO on Hold", "CofO Corrected", "CofO Reactivated", "CofO Superseded",
                  "CofO Revoked", "TCO Renewed", "Permit Expired", "Permit Closed", "Permit Withdrawn",
                  "Permit Revoked", "OK to Expire Permit", "OTC Issued", "Off-Hour Fees Due", "Payment Voided",
                  "Voided", "No Progress", "Completed",
                  "Permit Finaled-Status Void", "CofO Issued-Status Void", "Permit Expired-Status Void",
                  "Permit Closed-Status Void", "CofO Corrected-Status Void", "Permit Withdrawn-Status Void"],
    "unclear": ["Partial Inspection", "Completed (special insp)", "Completed-MF (special insp)", "Permit Fianled",
                "Order to Comply Issued", "Violation Observed", "NOV Issued", "Refer to Special Investigation",
                "No Violation (special insp)"],
}
BUCKET = {}
for _v in OK:
    BUCKET[_v] = "ok"
for _v in FIX:
    BUCKET[_v] = "fix"
for _why, _vals in OUT.items():
    for _v in _vals:
        BUCKET[_v] = "left out (%s)" % _why
assert len(BUCKET) == len(OK) + len(FIX) + sum(len(v) for v in OUT.values()), "a result value is listed twice"

MARIN_HOST = "data.marincounty.gov"
MARIN_PERMITS = "mkbn-caye"
MARIN_PERMIT_COLS = ["permit_tracking_id", "contractor_license", "issued_date"]
_YEAR = re.compile(r"^PDS(\d{4})-", re.ASCII)

COUNTY = {
    "sdc": {
        "host": po.SDC_HOST, "ds": "scza-92kc", "permit": "record_id", "result": "status", "date": "inspection_date",
        "ok": ["Pass"], "fix": ["Fail"],
        "out": {"storm-water site monitoring": ["Monitor"],
                "paperwork or a site visit, no verdict": ["Done", "Completed"],
                "not carried out": ["Cancel", "Cancelled", "In Process", ""]},
        "by": "permit_number_year",
        "part": lambda p: _YEAR.match(p).group(1) if _YEAR.match(p) else "other",
        "skip": lambda p, n: ("commercial permit" if re.match(r"^PDS\d{4}-COM", p, re.ASCII)
                              else "more than 100 results on one permit" if n > 100 else ""),
    },
    "marin": {
        "host": MARIN_HOST, "ds": "yfwm-p533", "permit": "permit_tracking_id", "result": "inspection_result",
        "date": "inspection_date",
        "ok": ["APPROVED", "PARTAPPROV", "APPROVCOND"], "fix": ["NOTAPPROV", "NOTREADY"],
        "out": {"cancelled, no access and not ready mixed in one value": ["CANCELINSP/NOACCESS/NOTREADY"],
                "not carried out": ["CANCELINSP", "NOACCESS", "CANCELPRMT", "REVOKED", "EXPIRED", ""],
                "not needed": ["NA"]},
        "by": "permit_id_kind",
        "part": lambda p: "id starts with B" if p[:1] == "B" else "all-digit id" if p.isdigit() else "other",
    },
}
for _c in COUNTY.values():
    _b = _c["bucket"] = {}
    for _v in _c["ok"]:
        _b[_v] = "ok"
    for _v in _c["fix"]:
        _b[_v] = "fix"
    for _why, _vals in _c["out"].items():
        for _v in _vals:
            _b[_v] = "left out (%s)" % _why
    assert len(_b) == len(_c["ok"]) + len(_c["fix"]) + sum(len(v) for v in _c["out"].values()), "a result value is listed twice"

_SEP = re.compile(r"[\s-]+")
_PART = re.compile(r"^[0-9A-Za-z]{2}$", re.ASCII)


def norm_permit(raw):
    """'14044 10000 02293' and '14044-10000-02293' -> '14044-10000-02293'."""
    return _SEP.sub("-", (raw or "").strip().upper())


def bucket_of(result):
    return BUCKET.get(result) or ("left out (paperwork)" if result.endswith("-Status Void") else "left out (new value)")


# ------------------------------------------------------------------ grouped download
class Grouped:
    """An inspection file counted per (permit, result) by the server, cached page by page.
    The defaults are Los Angeles (9w5z-rg2h, split by the first two characters of the permit
    number); split=False pages a smaller file in one piece (part "all")."""

    def __init__(self, root, src=SRC, host=po.LA_HOST, ds=INSP_DS, permit="permit", result="inspection_result",
                 date="inspection_date", split=True):
        self.host, self.ds, self.permit, self.split = host, ds, permit, split
        self.select = "%s, %s, count(*) as n, min(%s) as first_on, max(%s) as last_on" % (permit, result, date, date)
        self.group = "%s, %s" % (permit, result)
        self.dir = os.path.join(root, "cache", src, ds)
        os.makedirs(self.dir, exist_ok=True)
        self.plan = None

    def _json(self, params):
        return json.loads(po.http_get(self.host, "/resource/%s.json" % self.ds, params))

    def _fingerprint(self):
        r = self._json({"$select": "count(*) as n, max(:updated_at) as u"})[0]
        return {"rows": int(r["n"]), "updated_at": r.get("u") or ""}

    def _page(self, part, off):
        return os.path.join(self.dir, "%s-p%09d.csv.gz" % (part, off))

    def _make_plan(self):
        meta = os.path.join(self.dir, "plan.json")
        want = {"select": self.select, "group": self.group, "limit": LIMIT}
        if os.path.exists(meta):
            plan = json.load(open(meta))
            if plan.get("query") != want:
                raise RuntimeError("cache in %s was made with another query; delete it" % self.dir)
            return plan, False
        before = self._fingerprint()
        parts = {}
        if self.split:
            q = ("select substring(%s, 1, 2) as part, %s, count(*) as n group by part, %s "
                 "|> select part, count(*) as g, sum(n) as r group by part order by part limit 5000"
                 % (self.permit, self.group, self.group))
            for r in self._json({"$query": q}):
                part = r.get("part") or ""
                if not _PART.match(part):
                    raise RuntimeError("unexpected start of a permit number: %r" % part)
                parts[part] = {"groups": int(r["g"]), "rows": int(r["r"])}
        else:
            q = "select %s, count(*) as n group by %s |> select count(*) as g, sum(n) as r" % (self.group, self.group)
            r = self._json({"$query": q})[0]
            parts["all"] = {"groups": int(r["g"]), "rows": int(r.get("r") or 0)}
        if len(parts) >= 5000:
            raise RuntimeError("too many parts; the permit numbers do not start with a year any more")
        after = self._fingerprint()
        total = sum(p["rows"] for p in parts.values())
        if before != after or total != before["rows"]:
            raise RuntimeError("the inspection file changed while it was being counted "
                               "(%s -> %s, parts add up to %d); run again" % (before, after, total))
        plan = {"query": want, "file": before, "parts": parts, "at": datetime.datetime.now().isoformat(timespec="seconds")}
        fd, tmp = tempfile.mkstemp(dir=self.dir, suffix=".part")
        with os.fdopen(fd, "w") as f:
            json.dump(plan, f, indent=1, sort_keys=True)
        os.replace(tmp, meta)
        return plan, True

    def _fetch(self, job):
        part, off = job
        path = self._page(part, off)
        if os.path.exists(path):
            return
        p = {"$select": self.select, "$group": self.group, "$order": self.group, "$limit": LIMIT, "$offset": off}
        if self.split:
            p["$where"] = "starts_with(%s, '%s')" % (self.permit, part)
        expect = min(LIMIT, self.plan["parts"][part]["groups"] - off)
        for _ in range(4):
            body = po.http_get(self.host, "/resource/%s.csv" % self.ds, p)
            got = po.count_rows(body)
            if got == expect:
                break
            log("  %s part %s page %d: %d groups, expected %d; again" % (self.ds, part, off, got, expect))
            time.sleep(5)
        else:
            raise RuntimeError("%s part %s page at %d keeps coming back with the wrong size; the file may "
                               "have been replaced, delete %s and run again" % (self.ds, part, off, self.dir))
        fd, tmp = tempfile.mkstemp(dir=self.dir, suffix=".part")
        with os.fdopen(fd, "wb") as f:
            f.write(gzip.compress(body, 5))
        os.replace(tmp, path)

    def download(self):
        self.plan, fresh = self._make_plan()
        jobs = [(part, off) for part, v in sorted(self.plan["parts"].items())
                for off in range(0, max(v["groups"], 1), LIMIT)]
        todo = [j for j in jobs if not os.path.exists(self._page(*j))]
        log("%s/%s: %d rows in %d groups, %d pages, %d to download" % (
            self.host, self.ds, self.plan["file"]["rows"],
            sum(v["groups"] for v in self.plan["parts"].values()), len(jobs), len(todo)))
        if todo:
            stale = RuntimeError("the city replaced the inspection file since this cache was started; "
                                 "delete %s and run again" % self.dir)
            if not fresh and self._fingerprint() != self.plan["file"]:
                raise stale
            with ThreadPoolExecutor(po.MAX_PARALLEL) as ex:
                list(ex.map(self._fetch, todo))
            if self._fingerprint() != self.plan["file"]:
                raise stale
        self.jobs = jobs
        return self

    def rows(self):
        """Every cached group as a dict; each part is checked against the plan."""
        seen = {}
        for part, off in self.jobs:
            s = seen.setdefault(part, [0, 0])
            with gzip.open(self._page(part, off), "rt", encoding="utf-8", newline="") as f:
                for r in csv.DictReader(f):
                    s[0] += 1
                    s[1] += int(r["n"])
                    yield r
        for part, v in self.plan["parts"].items():
            if seen.get(part, [0, 0]) != [v["groups"], v["rows"]]:
                raise RuntimeError("part %s: read %s groups/rows, the plan says %d/%d; delete %s and run again"
                                   % (part, seen.get(part), v["groups"], v["rows"], self.dir))


# ------------------------------------------------------------------ permit -> license
def load_licenses(root, use_la2):
    """permit -> tuple of licenses (empty tuple: the permit is known but has no usable license)."""
    base = po.Table(root, "la", po.LA_HOST, "hbkd-qubn", ["pcis_permit", "license", "issue_date"]).download()
    tmp, info = {}, {"hbkd_qubn_rows": 0}
    for r in base.rows():
        info["hbkd_qubn_rows"] += 1
        p = norm_permit(r["pcis_permit"])
        if not p:
            continue
        rec = tmp.get(p)
        if rec is None:
            rec = tmp[p] = []
        lic = po.norm_lic(r["license"])
        if lic and lic not in rec:
            rec.append(sys.intern(lic))
    info["hbkd_qubn_permits"] = len(tmp)
    la2 = set()
    if use_la2:
        t = po.Table(root, "la2", po.LA_HOST, "3f9m-afei", LA2_COLS, LA2_WHERE).download()
        old = set(tmp)
        for r in t.rows():
            when = po.day(r["issue_date"]) or po.day(r["cofo_issue_date"])
            p = norm_permit(r["pcis_permit"])
            if when < po.LA2_FROM or not p or p in old:
                continue
            rec = tmp.get(p)
            if rec is None:
                rec = tmp[p] = []
                la2.add(p)
            lic = po.norm_lic(r["license"])
            if lic and lic not in rec:
                rec.append(sys.intern(lic))
    info["la2_permits_added"] = len(la2)
    info["permits"] = len(tmp)
    info["permits_with_usable_license"] = sum(1 for v in tmp.values() if v)
    info["permits_with_two_or_more_licenses"] = sum(1 for v in tmp.values() if len(v) > 1)
    return {p: tuple(v) for p, v in tmp.items()}, la2, info


# ------------------------------------------------------------------ build
def permit_year(part, today):
    if not part.isdigit():
        return part
    yy = int(part)
    return str((2000 if yy <= int(today[2:4]) else 1900) + yy)


def share(a, b):
    return round(a / b, 4) if b else None


def percentiles(aggs, floor, soft=False):
    vals = sorted((a[0] - (a[5] if soft else 0)) / (a[0] + a[1] - (a[5] if soft else 0))
                  for a in aggs.values() if a[0] + a[1] - (a[5] if soft else 0) >= floor)
    out = {"licenses": len(vals)}
    for name, q in (("p10", 0.10), ("p25", 0.25), ("p50", 0.50), ("p75", 0.75), ("p90", 0.90)):
        out[name] = po.pct(vals, q)
    return out


def build(root, cfg, use_la2):
    grouped = Grouped(root).download()
    lic_of, la2, map_info = load_licenses(root, use_la2)
    log("permit -> license: %(permits)d permits, %(permits_with_usable_license)d with a usable license, "
        "%(la2_permits_added)d of them only in 3f9m-afei" % map_info)

    table = {}      # result -> [rows, groups, rows on a known permit, rows on a permit with a license]
    by_part = {}    # first two characters of the permit -> same four numbers, plus classified ones
    per_permit = {}  # permit -> [ok, fix, first day, last day, soft ok]   (permits with a license only)
    groups = rows = dashed = 0
    for r in grouped.rows():
        res = (r["inspection_result"] or "").strip()
        n = int(r["n"])
        groups += 1
        rows += n
        raw = r["permit"] or ""
        if "-" in raw:
            dashed += n
        p = norm_permit(raw)
        lics = lic_of.get(p)
        b = bucket_of(res)
        cls = b in ("ok", "fix")
        t = table.get(res)
        if t is None:
            t = table[res] = [0, 0, 0, 0]
        y = by_part.get(raw[:2])
        if y is None:
            y = by_part[raw[:2]] = [0, 0, 0, 0, 0, 0]
        t[0] += n
        t[1] += 1
        y[0] += n
        if cls:
            y[3] += n
        if lics is None:
            continue
        t[2] += n
        y[1] += n
        if not lics:
            continue
        t[3] += n
        y[2] += n
        if not cls:
            continue
        y[4] += n
        rec = per_permit.get(p)
        if rec is None:
            rec = per_permit[p] = [0, 0, "", "", 0]
        if b == "ok":
            rec[0] += n
            if res in SOFT_OK:
                rec[4] += n
        else:
            rec[1] += n
        first = po.valid_day(po.day(r["first_on"]), cfg)
        last = po.valid_day(po.day(r["last_on"]), cfg)
        if first and (not rec[2] or first < rec[2]):
            rec[2] = first
        if last > rec[3]:
            rec[3] = last

    aggs = {}       # license -> [ok, fix, permits, first, last, soft ok]
    via = {"la": [0, 0, 0], "la2": [0, 0, 0]}
    for p, rec in per_permit.items():
        v = via["la2" if p in la2 else "la"]
        v[0] += rec[0]
        v[1] += rec[1]
        v[2] += 1
        for lic in lic_of[p]:
            a = aggs.get(lic)
            if a is None:
                a = aggs[lic] = [0, 0, 0, "", "", 0]
            a[0] += rec[0]
            a[1] += rec[1]
            a[2] += 1
            a[5] += rec[4]
            if rec[2] and (not a[3] or rec[2] < a[3]):
                a[3] = rec[2]
            if rec[3] > a[4]:
                a[4] = rec[3]

    out = [{"lic": lic, "n": a[0] + a[1], "ok": a[0], "fix": a[1], "permits": a[2],
            "first_on": a[3] or None, "last_on": a[4] or None}
           for lic, a in sorted(aggs.items(), key=lambda kv: po.lic_sort(kv[0]))]

    order = sorted(table.items(), key=lambda kv: -kv[1][0])
    print("%10s %10s %10s  %-28s %s" % ("rows", "on known", "with a", "bucket", "inspection_result"))
    print("%10s %10s %10s" % ("", "permit", "license"))
    for res, t in order:
        print("%10d %10d %10d  %-28s %s" % (t[0], t[2], t[3], bucket_of(res), res or "(blank)"))

    ok = sum(a[0] for a in aggs.values())
    fix = sum(a[1] for a in aggs.values())
    soft = sum(a[5] for a in aggs.values())
    rows_known = sum(t[2] for t in table.values())
    rows_lic = sum(t[3] for t in table.values())
    cls_all = sum(y[3] for y in by_part.values())
    cls_lic = sum(y[4] for y in by_part.values())
    stats = {
        "src": SRC, "dataset": INSP_DS, "as_of": cfg["today"],
        "inspection_file": grouped.plan["file"], "plan_made_at": grouped.plan["at"],
        "rows_read": rows, "groups_read": groups, "rows_with_permit_written_with_dashes": dashed,
        "rows_on_known_permit": rows_known, "rows_on_permit_with_license": rows_lic,
        "join_rate": share(rows_known, rows), "join_rate_with_license": share(rows_lic, rows),
        "ok_or_fix_rows": cls_all, "ok_or_fix_rows_on_permit_with_license": cls_lic,
        "ok_or_fix_join_rate_with_license": share(cls_lic, cls_all),
        "join_by_permit_year": {
            permit_year(k, cfg["today"]): {"rows": y[0], "on_known_permit": y[1], "with_license": y[2],
                                           "share_known": share(y[1], y[0]), "share_with_license": share(y[2], y[0])}
            for k, y in sorted(by_part.items(), key=lambda kv: permit_year(kv[0], cfg["today"]))},
        "permit_license_map": map_info,
        "permits_counted": len(per_permit),
        "via_la": {"permits": via["la"][2], "ok": via["la"][0], "fix": via["la"][1],
                   "ok_share": share(via["la"][0], via["la"][0] + via["la"][1])},
        "via_la2": {"permits": via["la2"][2], "ok": via["la2"][0], "fix": via["la2"][1],
                    "ok_share": share(via["la2"][0], via["la2"][0] + via["la2"][1])},
        "licenses": len(aggs), "n": ok + fix, "ok": ok, "fix": fix, "ok_share": share(ok, ok + fix),
        "n_note": "n, ok and fix are summed over licenses; a permit listed under two licenses is in both",
        "licenses_n_ge10": sum(1 for a in aggs.values() if a[0] + a[1] >= 10),
        "licenses_n_ge20": sum(1 for a in aggs.values() if a[0] + a[1] >= 20),
        "ok_share_percentiles": {"n_ge20": percentiles(aggs, 20), "n_ge10": percentiles(aggs, 10)},
        "strict": {
            "note": "the same with %s left out instead of counted as ok" % " and ".join(sorted(SOFT_OK)),
            "n": ok + fix - soft, "ok": ok - soft, "fix": fix, "ok_share": share(ok - soft, ok + fix - soft),
            "ok_share_percentiles": {"n_ge20": percentiles(aggs, 20, True), "n_ge10": percentiles(aggs, 10, True)},
        },
        "result_values": [{"result": res, "bucket": bucket_of(res), "rows": t[0], "groups": t[1],
                           "rows_on_known_permit": t[2], "rows_on_permit_with_license": t[3]} for res, t in order],
        "new_result_values": sorted(res for res in table if bucket_of(res) == "left out (new value)"),
    }
    po.write_out(root, SRC, out, stats)


# ------------------------------------------------------------------ San Diego County, Marin County
def marin_licenses(root):
    """Marin permit -> tuple of licenses (empty: the permit is known but has no usable license
    or no issued date), read the way pro-facts reads mkbn-caye."""
    t = po.download_whole(po.Table(root, "marin", MARIN_HOST, MARIN_PERMITS, MARIN_PERMIT_COLS))
    out = {}
    info = {"permit_rows": 0, "rows_without_contractor_license": 0, "rows_without_usable_license": 0,
            "rows_with_license_but_no_issued_date": 0}
    for r in t.rows():
        info["permit_rows"] += 1
        p = (r["permit_tracking_id"] or "").strip().upper()
        if not p:
            continue
        rec = out.get(p)
        if rec is None:
            rec = out[p] = []
        raw = (r["contractor_license"] or "").strip()
        lic = po.norm_lic(raw)
        if not raw:
            info["rows_without_contractor_license"] += 1
        elif not lic:
            info["rows_without_usable_license"] += 1
        elif not po.day(r["issued_date"]):
            info["rows_with_license_but_no_issued_date"] += 1
        elif lic not in rec:
            rec.append(sys.intern(lic))
    info["permits"] = len(out)
    info["permits_with_usable_license"] = sum(1 for v in out.values() if v)
    info["permits_with_two_or_more_licenses"] = sum(1 for v in out.values() if len(v) > 1)
    info["permits_file"] = t.file
    return {p: tuple(v) for p, v in out.items()}, info


def sdc_licenses(root):
    permits, info = po.sdc_licenses(root)
    return {p: tuple(v) for p, v in permits.items()}, info


def build_county(root, cfg, src):
    """--src sdc / marin: the Los Angeles method without the Los Angeles special cases."""
    c = COUNTY[src]
    name = "%s-%s" % (SRC, src)
    grouped = Grouped(root, name, c["host"], c["ds"], c["permit"], c["result"], c["date"], split=False).download()
    lic_of, map_info = (sdc_licenses if src == "sdc" else marin_licenses)(root)
    log("permit -> license: %(permits)d permits, %(permits_with_usable_license)d with a usable license" % map_info)
    bucket_of_ = lambda res: c["bucket"].get(res, "left out (new value)")

    table = {}      # result -> [rows, groups, rows on a known permit, rows on a permit with a license]
    by_part = {}    # kind of permit -> [rows, on a known permit, with a license, ok or fix, ok or fix with a license]
    per_permit = {}  # permit -> [ok, fix, first day, last day]   (permits with a license only)
    groups = rows = 0
    for r in grouped.rows():
        res = (r[c["result"]] or "").strip()
        n = int(r["n"])
        groups += 1
        rows += n
        p = (r[c["permit"]] or "").strip().upper()
        lics = lic_of.get(p)
        b = bucket_of_(res)
        cls = b in ("ok", "fix")
        t = table.get(res)
        if t is None:
            t = table[res] = [0, 0, 0, 0]
        y = by_part.get(c["part"](p))
        if y is None:
            y = by_part[c["part"](p)] = [0, 0, 0, 0, 0]
        t[0] += n
        t[1] += 1
        y[0] += n
        if cls:
            y[3] += n
        if lics is None:
            continue
        t[2] += n
        y[1] += n
        if not lics:
            continue
        t[3] += n
        y[2] += n
        if not cls:
            continue
        y[4] += n
        rec = per_permit.get(p)
        if rec is None:
            rec = per_permit[p] = [0, 0, "", ""]
        rec[0 if b == "ok" else 1] += n
        first = po.valid_day(po.day(r["first_on"]), cfg)
        last = po.valid_day(po.day(r["last_on"]), cfg)
        if first and (not rec[2] or first < rec[2]):
            rec[2] = first
        if last > rec[3]:
            rec[3] = last

    left = {}       # why a whole permit is left out -> [permits, ok, fix]
    if c.get("skip"):
        for p in list(per_permit):
            why = c["skip"](p, per_permit[p][0] + per_permit[p][1])
            if why:
                rec = per_permit.pop(p)
                w = left.setdefault(why, [0, 0, 0])
                w[0] += 1
                w[1] += rec[0]
                w[2] += rec[1]
        for why, w in sorted(left.items()):
            log("left out, %s: %d permits, %d ok, %d fix" % (why, w[0], w[1], w[2]))

    aggs = {}       # license -> [ok, fix, permits, first, last, 0]   (same layout as Los Angeles)
    for p, rec in per_permit.items():
        for lic in lic_of[p]:
            a = aggs.get(lic)
            if a is None:
                a = aggs[lic] = [0, 0, 0, "", "", 0]
            a[0] += rec[0]
            a[1] += rec[1]
            a[2] += 1
            if rec[2] and (not a[3] or rec[2] < a[3]):
                a[3] = rec[2]
            if rec[3] > a[4]:
                a[4] = rec[3]

    out = [{"lic": lic, "n": a[0] + a[1], "ok": a[0], "fix": a[1], "permits": a[2],
            "first_on": a[3] or None, "last_on": a[4] or None}
           for lic, a in sorted(aggs.items(), key=lambda kv: po.lic_sort(kv[0]))]

    order = sorted(table.items(), key=lambda kv: -kv[1][0])
    print("%10s %10s %10s  %-28s %s" % ("rows", "on known", "with a", "bucket", c["result"]))
    print("%10s %10s %10s" % ("", "permit", "license"))
    for res, t in order:
        print("%10d %10d %10d  %-28s %s" % (t[0], t[2], t[3], bucket_of_(res), res or "(blank)"))

    ok = sum(a[0] for a in aggs.values())
    fix = sum(a[1] for a in aggs.values())
    rows_known = sum(t[2] for t in table.values())
    rows_lic = sum(t[3] for t in table.values())
    cls_all = sum(y[3] for y in by_part.values())
    cls_lic = sum(y[4] for y in by_part.values())
    stats = {
        "src": name, "host": c["host"], "dataset": c["ds"], "as_of": cfg["today"],
        "inspection_file": grouped.plan["file"], "plan_made_at": grouped.plan["at"],
        "rows_read": rows, "groups_read": groups,
        "rows_on_known_permit": rows_known, "rows_on_permit_with_license": rows_lic,
        "join_rate": share(rows_known, rows), "join_rate_with_license": share(rows_lic, rows),
        "ok_or_fix_rows": cls_all, "ok_or_fix_rows_on_permit_with_license": cls_lic,
        "ok_or_fix_join_rate_with_license": share(cls_lic, cls_all),
        "join_by_" + c["by"]: {
            k: {"rows": y[0], "on_known_permit": y[1], "with_license": y[2],
                "share_known": share(y[1], y[0]), "share_with_license": share(y[2], y[0]),
                "ok_or_fix_rows": y[3], "ok_or_fix_with_license": y[4]}
            for k, y in sorted(by_part.items())},
        "permit_license_map": map_info,
        "permits_left_out": {why: {"permits": w[0], "ok": w[1], "fix": w[2]} for why, w in sorted(left.items())},
        "permits_counted": len(per_permit),
        "ok_on_counted_permits": sum(v[0] for v in per_permit.values()),
        "fix_on_counted_permits": sum(v[1] for v in per_permit.values()),
        "licenses": len(aggs), "n": ok + fix, "ok": ok, "fix": fix, "ok_share": share(ok, ok + fix),
        "n_note": "n, ok and fix are summed over licenses; a permit listed under two licenses is in both",
        "licenses_n_ge10": sum(1 for a in aggs.values() if a[0] + a[1] >= 10),
        "licenses_n_ge20": sum(1 for a in aggs.values() if a[0] + a[1] >= 20),
        "ok_share_percentiles": {"n_ge20": percentiles(aggs, 20), "n_ge10": percentiles(aggs, 10)},
        "result_values": [{"result": res, "bucket": bucket_of_(res), "rows": t[0], "groups": t[1],
                           "rows_on_known_permit": t[2], "rows_on_permit_with_license": t[3]} for res, t in order],
        "new_result_values": sorted(res for res in table if bucket_of_(res) == "left out (new value)"),
    }
    po.write_out(root, name, out, stats)


def main():
    ap = argparse.ArgumentParser(description="Inspection results per California contractor license (see the header of this file).")
    ap.add_argument("--src", choices=["la", "sdc", "marin"], default="la")
    ap.add_argument("--dir", default=os.environ.get("PERMIT_OUTCOMES_DIR") or os.path.join(tempfile.gettempdir(), "permit-outcomes"))
    ap.add_argument("--today", default=datetime.date.today().isoformat())
    ap.add_argument("--no-la2", action="store_true")
    ap.add_argument("--purge-cache", action="store_true")
    a = ap.parse_args()
    cfg = {"today": datetime.date.fromisoformat(a.today).isoformat()}
    os.makedirs(a.dir, exist_ok=True)
    try:
        if a.src == "la":
            build(a.dir, cfg, not a.no_la2)
        else:
            build_county(a.dir, cfg, a.src)
        if a.purge_cache:
            shutil.rmtree(os.path.join(a.dir, "cache", SRC if a.src == "la" else "%s-%s" % (SRC, a.src)), ignore_errors=True)
    except po.HostBlocked as e:
        log("STOPPED: %s" % e)
        sys.exit(1)


if __name__ == "__main__":
    main()
