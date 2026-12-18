#!/usr/bin/env python3
# permit-outcomes.py - how many of a contractor's building permits did the city sign off?
#
# WHAT IT DOES
#   Downloads public building-permit records from free city open-data sites (Socrata),
#   groups them by California contractor license number (CSLB), and writes one line of
#   JSON per license into out-<src>.ndjson. Nothing is uploaded and no database is touched:
#   the files are for a later import. No API keys, logins or accounts. Python 3 standard
#   library only. Street addresses and people's names are never downloaded (each request
#   selects only the columns listed below).
#
# HOW TO RUN
#   python3 tools/permit-outcomes.py --src all --dir /some/work/folder
#   --src la | la2 | sf | sdc | all   which source(s) to build
#   --dir                         where page caches (DIR/cache) and outputs (DIR/out-*.ndjson) go
#   --today YYYY-MM-DD            the "as of" date (default: today)
#   --purge-cache                 delete a source's cached pages after its output is written
#   Resumable: every downloaded page is saved to DIR/cache/<src>/<dataset>/ and is skipped
#   the next time. At most 3 downloads run at once. A 403/407 from a host stops that host.
#
# DEFINITIONS (all relative to --today)
#   permits   distinct (permit, license) pairs. One permit listed twice for a license counts once.
#   judged    permits issued at least 2 years ago whose latest status is done, expired or open.
#   done      judged permits the city signed off (final inspection passed / certificate issued).
#   expired   judged permits that expired without a sign-off.
#   open      judged - done - expired: still just "issued" after 2+ years (not written out).
#   Cancelled, withdrawn, revoked, suspended, closed-without-final, never-issued and unknown
#   statuses are left out of judged entirely. A permit with no status row is not judged.
#   recent    permits issued in the last 3 years.
#   homes     permits on one- or two-family houses.
#   avg_value average stated job value over permits that state one (> 0).
#   kinds     the 8 most common kinds of permit for the license.
#
# LICENSE NUMBERS
#   Normalised exactly like supabase/functions/pro-facts normLic: "0888104", "B-773805",
#   "1075064-C10" -> "888104", "773805", "1075064". "0", blanks, OWNER / OWNER-BUILDER /
#   NONE and permit numbers typed into the license box are dropped. One addition: a result
#   that still starts with 0 ("0012" -> "012", "0000" -> "000") is dropped as junk.
#
# SOURCES
#   la   Los Angeles (data.lacity.org), outcomes only.
#        Permit -> license from hbkd-qubn (LADBS permits 2013-01..2023-05).
#        Latest status per permit from six LADBS files with the same columns:
#          pi9x-tg5x building 2020+   ysqd-apz7 electrical 2020+   67is-svtd mechanical 2020+
#          dyxf-7hc4 building 2010-19 yaaf-cyfa electrical 2010-19 5m3t-xjex mechanical 2010-19
#        A permit found in more than one file takes the row with the latest status date.
#          done    = Permit Finaled, CofO Issued, CofC Issued, CofO Corrected, CofC Corrected
#                    (a corrected certificate is still an issued certificate)
#          expired = Permit Expired
#          open    = Issued, Intent to Revoke
#          left out: Permit Closed, Refund in Progress, Re-Activate Permit, CofO in Progress,
#                    OK for CofC, TCO Issued and every other state
#        Row: {"lic","src":"la","done","judged","expired"} for every license with at least
#        one permit in hbkd-qubn (zeros allowed). The other "la" columns already exist.
#   la2  Los Angeles after the old file ends: 3f9m-afei (Certificate of Occupancy permits),
#        rows dated on or after 2023-05-20 only. In this file issue_date is really the date
#        of the certificate, not of the permit, so the date alone does not keep old permits
#        out: any permit number already in hbkd-qubn is dropped as well, so nothing is
#        counted twice with "la". first_on / last_on / recent therefore use certificate dates.
#        Same status mapping. NOTE: this file only lists permits that already received a
#        certificate, so done/judged is 100% by construction. It says nothing about
#        permits that were not finished.
#   sf   San Francisco (data.sf.gov). Contacts joined to permits on permit_number:
#          building    3pee-9qhc (role = contractor)  ->  i98e-djp9
#          electrical  fdm7-jqqf (not Owner / Others)  ->  ftty-kx6y
#          plumbing    k6kv-9kix                       ->  a6aw-rudh
#          done    = complete
#          expired = expired
#          open    = issued, reinstated
#          left out: cancelled/canceled, withdrawn, revoked, suspend(ed), approved (approved
#                    but not yet issued), filed, filing, triage, plancheck, disapproved,
#                    appeal, denied and every other state
#        Only issued permits count: an issued date, or a status of issued / complete /
#        expired / reinstated. A contact whose permit is not in the permit table is not
#        counted, except old all-digit plumbing ids, which count as permits with no status
#        and no date. Issue date = the permit's issued date, else the contact's from_date;
#        dates before 1980 or after today are ignored (the permit still counts, but it has
#        no date, so it is not judged and not recent).
#        Value = revised_cost if > 0 else estimated_cost, building permits only, values
#        above 50,000,000 ignored.
#
#   sdc  San Diego County, unincorporated area (data.sandiegocounty.gov), outcomes only. Both
#        files are replaced by the county every night, so the tool notes each file's version
#        (row count + newest :updated_at) and stops if it changes while pages are downloaded.
#        Permit -> license from 4ju2-mf55 "Building Permits - Contractors" (columns
#        permit_number, contractor_license_number, contractor_license_state), read the way
#        pro-facts reads it: permit numbers that start with PDS, license state CA or blank.
#        Latest status per permit from beua-23q8 "Building Permits - Status History" (columns
#        permit_number, status, status_date, mapped_status, status_id): the row with the
#        latest status_date, and the highest status_id when two rows share a date.
#        The county's own mapped_status decides:
#          done    = Permit Finaled    (status Completed)
#          expired = Permit Expired    (Issued Expired, Issued Invalid Expired)
#          open    = Permit Issued, Inspection Phase   (Issued, Issued About to Expire)
#          left out: Application Expired (PC Expired, PC Invalid Expired: the plan check ran
#                    out before a permit was issued), In Review (Open, PC About to Expire,
#                    Issued in Plan Change) and Other. "Other" holds the plan-check records
#                    whose Completed only means the plan check is over (tract and master plan
#                    checks), the old system's codes (OPEN, DONE, ISSUED, EXPR, which nearly
#                    always sit next to a modern row with the same date), a bare Expired, and
#                    cancelled / void / withdrawn / suspended / revoked permits.
#        Issue date = the first Permit Issued row of the permit. A permit with no such row
#        (most permits of 2005-2009 only have their final rows) is taken to be 2+ years old
#        when the year in its number (PDS2019-RESALT-001234) is at least 3 years before
#        --today's year; otherwise it is not judged.
#        The status history starts in 2005: every permit numbered 2005 or later has status
#        rows, but only 1% to 57% of the permits numbered 1987-2004 do (the ones whose status
#        changed after 2004), so permits numbered before 2005 are never judged.
#        stats-sdc.json shows what they would have added.
#        Row: {"lic","src":"sdc","judged","done","expired"} for every license with at least
#        one judged permit.
#
# Full row (la2, sf):
#   {"lic","src","permits","homes","recent","first_on","last_on","avg_value","kinds",
#    "done","judged","expired"}

import argparse
import csv
import datetime
import gzip
import io
import json
import math
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

LIMIT = 50000
MAX_PARALLEL = 3
UA = "permit-outcomes/1.0 (python-urllib)"

LA_HOST = "data.lacity.org"
SF_HOST = "data.sf.gov"
SDC_HOST = "data.sandiegocounty.gov"

LA_STATUS_SETS = ["pi9x-tg5x", "ysqd-apz7", "67is-svtd", "dyxf-7hc4", "yaaf-cyfa", "5m3t-xjex"]
LA_BUCKET = {
    "Permit Finaled": "done", "CofO Issued": "done", "CofC Issued": "done",
    "CofO Corrected": "done", "CofC Corrected": "done",
    "Permit Expired": "expired",
    "Issued": "open", "Intent to Revoke": "open",
}
LA2_FROM = "2023-05-20"

SDC_CONTRACTORS = "4ju2-mf55"
SDC_CONTRACTOR_COLS = ["permit_number", "contractor_license_number", "contractor_license_state"]
SDC_STATUS = "beua-23q8"
SDC_ISSUED = "Permit Issued"
SDC_BUCKET = {"Permit Finaled": "done", "Permit Expired": "expired",
              "Permit Issued": "open", "Inspection Phase": "open"}
SDC_FROM_YEAR = 2005                # the status history is complete from this permit-number year on

SF_BUCKET = {"complete": "done", "expired": "expired", "issued": "open", "reinstated": "open"}
SF_ISSUED_STATUS = {"issued", "complete", "expired", "reinstated"}
SF_HOME_USES = {"1 family dwelling", "2 family dwelling"}
SF_VALUE_CAP = 50000000
SF_KIND = {
    "otc alterations permit": "Alterations",
    "additions alterations or repairs": "Additions & repairs",
    "new construction wood frame": "New construction",
    "new construction": "New construction",
    "sign - erect": "Signs",
    "wall or painted sign": "Signs",
    "demolitions": "Demolition",
    "grade or quarry or fill or excavate": "Grading",
}


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, file=sys.stderr, flush=True)


# ------------------------------------------------------------------ licenses
_LIC = re.compile(r"^[A-Z]{0,3}[\s#:-]*0*(\d{3,8})(.*)$", re.ASCII)
_LIC_BAD1 = re.compile(r"^\d", re.ASCII)
_LIC_BAD2 = re.compile(r"^[A-Z]*\d{4,}", re.ASCII)
_PLACEHOLDER = re.compile(r"^(OWN|OWNER|OWNERS?[\s/-]*BUILDERS?|O[\s/-]*B|NONE|N/?A)$")


def norm_lic(raw):
    s = str(raw or "").upper().strip()
    if not s or _PLACEHOLDER.match(s):
        return ""
    m = _LIC.match(s)
    if not m:
        return ""
    if _LIC_BAD1.match(m.group(2)) or _LIC_BAD2.match(m.group(2)):
        return ""
    lic = m.group(1)
    if lic[0] == "0":               # "000", or "0012" -> "012": junk, a license has no leading zero
        return ""
    return lic


# ------------------------------------------------------------------ dates
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}")


def day(v):
    v = v or ""
    return sys.intern(v[:10]) if _DAY.match(v) else ""


def years_before(d, n):
    try:
        return d.replace(year=d.year - n)
    except ValueError:              # Feb 29
        return d.replace(year=d.year - n, day=28)


# ------------------------------------------------------------------ download
class HostBlocked(Exception):
    pass


_blocked = set()
_gate = threading.Semaphore(MAX_PARALLEL)


def http_get(host, path, params):
    if host in _blocked:
        raise HostBlocked(host)
    url = "https://%s%s?%s" % (host, path, urllib.parse.urlencode(params))
    last = None
    for attempt in range(7):
        if attempt:
            time.sleep(min(90, 3 * 2 ** (attempt - 1)))
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
            with _gate:
                with urllib.request.urlopen(req, timeout=300) as r:
                    body = r.read()
                    if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
                        body = gzip.decompress(body)
                    return body
        except urllib.error.HTTPError as e:
            if e.code in (403, 407):
                _blocked.add(host)
                raise HostBlocked("%s answered %s; stopping on this host" % (host, e.code))
            if e.code < 500 and e.code not in (408, 429):
                raise RuntimeError("%s %s: %s" % (url, e.code, e.read()[:300]))
            last = e
        except Exception as e:      # timeouts, resets, cut-off transfers
            last = e
        log("  retry %d for %s (%s)" % (attempt + 1, path, last))
    raise RuntimeError("gave up on %s: %s" % (url, last))


def count_rows(body):
    n = -1                          # header line
    for _ in csv.reader(io.StringIO(body.decode("utf-8"))):
        n += 1
    return max(n, 0)


class Table:
    """One Socrata dataset, a fixed list of columns, cached page by page on disk."""

    def __init__(self, root, src, host, ds, cols, where=None):
        self.host, self.ds, self.cols, self.where = host, ds, cols, where
        self.dir = os.path.join(root, "cache", src, ds)
        os.makedirs(self.dir, exist_ok=True)
        self.total = None

    def _page(self, off):
        return os.path.join(self.dir, "p%09d.csv.gz" % off)

    def _count(self):
        meta = os.path.join(self.dir, "count.json")
        want = {"cols": self.cols, "where": self.where}
        if os.path.exists(meta):
            m = json.load(open(meta))
            if m.get("query") == want:
                return m["count"]
            raise RuntimeError("cache in %s was made with other columns; delete it" % self.dir)
        p = {"$select": "count(*) as n"}
        if self.where:
            p["$where"] = self.where
        n = int(json.loads(http_get(self.host, "/resource/%s.json" % self.ds, p))[0]["n"])
        with open(meta, "w") as f:
            json.dump({"count": n, "query": want, "at": time.strftime("%Y-%m-%dT%H:%M:%S")}, f)
        return n

    def _fetch(self, off):
        path = self._page(off)
        if os.path.exists(path):
            return
        p = {"$select": ",".join(self.cols), "$order": ":id", "$limit": LIMIT, "$offset": off}
        if self.where:
            p["$where"] = self.where
        expect = min(LIMIT, self.total - off)
        for _ in range(4):
            body = http_get(self.host, "/resource/%s.csv" % self.ds, p)
            got = count_rows(body)
            if got == expect or (off + LIMIT >= self.total and got > 0):
                break
            log("  %s page %d: %d rows, expected %d; again" % (self.ds, off, got, expect))
            time.sleep(5)
        else:
            raise RuntimeError("%s page at %d keeps coming back short" % (self.ds, off))
        fd, tmp = tempfile.mkstemp(dir=self.dir, suffix=".part")
        with os.fdopen(fd, "wb") as f:
            f.write(gzip.compress(body, 5))
        os.replace(tmp, path)

    def download(self):
        self.total = self._count()
        offs = list(range(0, max(self.total, 1), LIMIT))
        todo = [o for o in offs if not os.path.exists(self._page(o))]
        log("%s/%s: %d rows, %d pages, %d to download" % (self.host, self.ds, self.total, len(offs), len(todo)))
        if todo:
            with ThreadPoolExecutor(MAX_PARALLEL) as ex:
                list(ex.map(self._fetch, todo))
        self.offs = offs
        return self

    def rows(self):
        """Every cached row as a dict. Also checks the row total against the API's count."""
        n = 0
        for o in self.offs:
            with gzip.open(self._page(o), "rt", encoding="utf-8", newline="") as f:
                for r in csv.DictReader(f):
                    n += 1
                    yield r
        self.read = n
        if n != self.total:
            log("  WARNING %s: read %d rows, the API counted %d" % (self.ds, n, self.total))


def fingerprint(host, ds):
    """The version of a dataset: its row count and its newest :updated_at."""
    r = json.loads(http_get(host, "/resource/%s.json" % ds, {"$select": "count(*) as n, max(:updated_at) as u"}))[0]
    return {"rows": int(r["n"]), "updated_at": r.get("u") or ""}


def download_whole(t):
    """Table.download() for a file its owner replaces or edits every day: all pages must come
    from one version. The version is kept in file.json next to the pages; a complete cache is
    reused as it is, a half-downloaded one is only continued while the version is the same."""
    meta = os.path.join(t.dir, "file.json")
    stale = RuntimeError("%s/%s changed while it was being downloaded; delete %s and run again" % (t.host, t.ds, t.dir))
    fresh = not os.path.exists(meta)
    if fresh:
        if os.listdir(t.dir):
            raise RuntimeError("cache in %s was made without a version note; delete it" % t.dir)
        ver = fingerprint(t.host, t.ds)
        fd, tmp = tempfile.mkstemp(dir=t.dir, suffix=".part")
        with os.fdopen(fd, "w") as f:
            json.dump(ver, f)
        os.replace(tmp, meta)
    else:
        ver = json.load(open(meta))
    n = t._count()
    if n != ver["rows"]:
        raise stale
    missing = any(not os.path.exists(t._page(o)) for o in range(0, max(n, 1), LIMIT))
    if missing and not fresh and fingerprint(t.host, t.ds) != ver:
        raise stale
    t.download()
    if missing and fingerprint(t.host, t.ds) != ver:
        raise stale
    t.file = ver
    return t


# ------------------------------------------------------------------ aggregation
class Agg:
    __slots__ = ("permits", "homes", "recent", "first", "last", "vs", "vn", "kinds", "done", "judged", "expired")

    def __init__(self):
        self.permits = self.homes = self.recent = self.vn = self.done = self.judged = self.expired = 0
        self.vs = 0.0
        self.first = self.last = ""
        self.kinds = {}

    def add(self, when, bucket, cfg, home=False, value=0.0, kind=""):
        self.permits += 1
        if home:
            self.homes += 1
        if value > 0:
            self.vs += value
            self.vn += 1
        if kind:
            self.kinds[kind] = self.kinds.get(kind, 0) + 1
        if when:
            if not self.first or when < self.first:
                self.first = when
            if when > self.last:
                self.last = when
            if when >= cfg["recent_from"]:
                self.recent += 1
            if bucket and when <= cfg["judged_to"]:
                self.judged += 1
                if bucket == "done":
                    self.done += 1
                elif bucket == "expired":
                    self.expired += 1

    def full(self, lic, src):
        top = sorted(self.kinds.items(), key=lambda kv: (-kv[1], kv[0]))[:8]
        return {"lic": lic, "src": src, "permits": self.permits, "homes": self.homes, "recent": self.recent,
                "first_on": self.first or None, "last_on": self.last or None,
                "avg_value": int(round(self.vs / self.vn)) if self.vn else None,
                "kinds": dict(top), "done": self.done, "judged": self.judged, "expired": self.expired}

    def outcome(self, lic, src):
        return {"lic": lic, "src": src, "done": self.done, "judged": self.judged, "expired": self.expired}


def valid_day(d, cfg):
    return d if d and "1980-01-01" <= d <= cfg["today"] else ""


def num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else 0.0
    except (TypeError, ValueError):
        return 0.0


def pct(sorted_vals, q):
    if not sorted_vals:
        return None
    k = (len(sorted_vals) - 1) * q
    lo, hi = int(math.floor(k)), int(math.ceil(k))
    return round(sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo), 4)


def summarize(src, aggs, extra):
    j = sum(a.judged for a in aggs.values())
    d = sum(a.done for a in aggs.values())
    e = sum(a.expired for a in aggs.values())
    big = [a for a in aggs.values() if a.judged >= 10]
    dr = sorted(a.done / a.judged for a in big)
    er = sorted(a.expired / a.judged for a in big)
    qs = (0.10, 0.25, 0.50, 0.75, 0.90)
    s = {
        "src": src, "licenses": len(aggs), "permits": sum(a.permits for a in aggs.values()),
        "judged": j, "done": d, "expired": e, "open": j - d - e,
        "done_rate": round(d / j, 4) if j else None, "expired_rate": round(e / j, 4) if j else None,
        "licenses_judged_ge5": sum(1 for a in aggs.values() if a.judged >= 5),
        "licenses_judged_ge10": len(big),
        "licenses_judged_ge25": sum(1 for a in aggs.values() if a.judged >= 25),
        "done_rate_p10_p25_p50_p75_p90": [pct(dr, q) for q in qs],
        "expired_rate_p10_p25_p50_p75_p90": [pct(er, q) for q in qs],
    }
    s.update(extra)
    return s


def write_out(root, src, rows, stats):
    out = os.path.join(root, "out-%s.ndjson" % src)
    tmp = out + ".part"
    with open(tmp, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, separators=(",", ":"), ensure_ascii=False) + "\n")
    os.replace(tmp, out)
    stats["rows_written"] = len(rows)
    stats["bytes"] = os.path.getsize(out)
    with open(os.path.join(root, "stats-%s.json" % src), "w") as f:
        json.dump(stats, f, indent=1, sort_keys=True)
    log("wrote %s: %d rows, %d bytes" % (out, len(rows), stats["bytes"]))
    print(json.dumps(stats, indent=1, sort_keys=True))


def lic_sort(l):
    return (len(l), l)


# ------------------------------------------------------------------ la
def build_la(root, cfg):
    src = "la"
    base = Table(root, src, LA_HOST, "hbkd-qubn", ["pcis_permit", "license", "issue_date"]).download()
    stat_tabs = [Table(root, src, LA_HOST, ds, ["permit_nbr", "status_desc", "status_date", "issue_date"]).download()
                 for ds in LA_STATUS_SETS]

    permits = {}                    # permit -> [issue day, license, license, ...]
    rows = junk = dup_pairs = 0
    for r in base.rows():
        rows += 1
        p = (r["pcis_permit"] or "").strip()
        if not p:
            continue
        rec = permits.get(p)
        if rec is None:
            rec = permits[p] = [day(r["issue_date"])]
        elif not rec[0]:
            rec[0] = day(r["issue_date"])
        lic = norm_lic(r["license"])
        if not lic:
            junk += 1
        elif lic in rec[1:]:
            dup_pairs += 1
        else:
            rec.append(sys.intern(lic))
    log("la: %d rows, %d permits, %d rows without a usable license" % (rows, len(permits), junk))

    status = {}                     # permit -> (status day, status, issue day)   latest status day wins
    raw_counts, multi = {}, 0
    for t in stat_tabs:
        c = raw_counts[t.ds] = {}
        for r in t.rows():
            sd = r["status_desc"] or ""
            c[sd] = c.get(sd, 0) + 1
            p = (r["permit_nbr"] or "").strip()
            if p not in permits:
                continue
            new = (day(r["status_date"]), sys.intern(sd), day(r["issue_date"]))
            old = status.get(p)
            if old is None:
                status[p] = new
            else:
                multi += 1
                if new[0] > old[0]:
                    status[p] = new

    aggs, by_year, joined = {}, {}, {}
    for p, rec in permits.items():
        st = status.get(p)
        when = valid_day(rec[0], cfg) or (valid_day(st[2], cfg) if st else "")
        y = by_year.setdefault(when[:4] or "none", [0, 0])
        y[0] += 1
        bucket = ""
        if st:
            y[1] += 1
            bucket = LA_BUCKET.get(st[1], "")
            joined[st[1]] = joined.get(st[1], 0) + 1
        for lic in rec[1:]:
            a = aggs.get(lic)
            if a is None:
                a = aggs[lic] = Agg()
            a.add(when, bucket, cfg)

    stats = summarize(src, aggs, {
        "source_rows": rows, "distinct_permits": len(permits), "rows_without_usable_license": junk,
        "duplicate_permit_license_rows": dup_pairs,
        "permits_with_status_row": len(status), "extra_status_rows_for_same_permit": multi,
        "status_coverage_by_issue_year": {k: {"permits": v[0], "with_status": v[1], "share": round(v[1] / v[0], 4)}
                                          for k, v in sorted(by_year.items())},
        "status_of_joined_permits": dict(sorted(joined.items(), key=lambda kv: -kv[1])),
        "status_counts_per_dataset": raw_counts,
        "mapping": LA_BUCKET,
    })
    write_out(root, src, [aggs[l].outcome(l, src) for l in sorted(aggs, key=lic_sort)], stats)


# ------------------------------------------------------------------ la2
def build_la2(root, cfg):
    src = "la2"
    t = Table(root, src, LA_HOST, "3f9m-afei",
              ["license", "pcis_permit", "permit_type", "permit_sub_type", "issue_date", "cofo_issue_date",
               "latest_status", "status_date", "valuation", "of_residential_dwelling_units"],
              "issue_date >= '%s' or (issue_date is null and cofo_issue_date >= '%s')" % (LA2_FROM, LA2_FROM)).download()
    # In this file issue_date is really the certificate date (it equals cofo_issue_date on 98%
    # of rows), so a permit pulled in 2019 and certified in 2024 passes the date filter and is
    # also in hbkd-qubn. Drop every permit number the old file already has.
    old = Table(root, "la", LA_HOST, "hbkd-qubn", ["pcis_permit", "license", "issue_date"]).download()
    seen = set((r["pcis_permit"] or "").strip() for r in old.rows())
    best, rows, junk, overlap, statuses = {}, 0, 0, 0, {}
    for r in t.rows():
        rows += 1
        statuses[r["latest_status"]] = statuses.get(r["latest_status"], 0) + 1
        when = day(r["issue_date"]) or day(r["cofo_issue_date"])
        if when < LA2_FROM:
            continue
        lic = norm_lic(r["license"])
        if not lic:
            junk += 1
            continue
        if (r["pcis_permit"] or "").strip() in seen:
            overlap += 1
            continue
        key = ((r["pcis_permit"] or "").strip(), lic)
        sd = day(r["status_date"])
        if key not in best or sd > best[key][0]:
            best[key] = (sd, r, when)
    aggs = {}
    for (p, lic), (sd, r, when) in best.items():
        a = aggs.get(lic)
        if a is None:
            a = aggs[lic] = Agg()
        a.add(valid_day(when, cfg), LA_BUCKET.get(r["latest_status"] or "", ""), cfg,
              home=(r["permit_sub_type"] == "1 or 2 Family Dwelling"),
              value=num(r["valuation"]), kind=(r["permit_type"] or "Other"))
    stats = summarize(src, aggs, {
        "source_rows": rows, "rows_without_usable_license": junk,
        "rows_dropped_already_in_hbkd_qubn": overlap,
        "duplicate_permit_license_rows": rows - junk - overlap - len(best),
        "status_counts": dict(sorted(statuses.items(), key=lambda kv: -kv[1])), "mapping": LA_BUCKET,
    })
    write_out(root, src, [aggs[l].full(l, src) for l in sorted(aggs, key=lic_sort)], stats)


# ------------------------------------------------------------------ sf
def sf_kind(ptd):
    ptd = (ptd or "").strip().lower()
    if not ptd:
        return "Other"
    return SF_KIND.get(ptd) or ptd.title()


def build_sf(root, cfg):
    src = "sf"
    T = lambda ds, cols, where=None: Table(root, src, SF_HOST, ds, cols, where).download()
    b_con = T("3pee-9qhc", ["permit_number", "license1", "from_date"], "role='contractor'")
    b_per = T("i98e-djp9", ["permit_number", "status", "status_date", "issued_date", "completed_date",
                            "permit_type_definition", "existing_use", "proposed_use", "estimated_cost", "revised_cost"])
    e_con = T("fdm7-jqqf", ["license_number", "permit_number", "contact_type"])
    e_per = T("ftty-kx6y", ["permit_number", "status", "issued_date", "completed_date"])
    p_con = T("k6kv-9kix", ["license_number", "permit_number"])
    p_per = T("a6aw-rudh", ["permit_number", "status", "issued_date", "completed_date"])

    info = {"status_counts": {}, "mapping": SF_BUCKET, "tables": {}}

    def load_permits(tab, name, building=False):
        """permit_number -> (status, issued day, kind, home, value); the latest row wins for repeats."""
        out, rank, counts, dups = {}, {}, {}, 0
        for r in tab.rows():
            st = (r["status"] or "").strip().lower()
            counts[st or "(none)"] = counts.get(st or "(none)", 0) + 1
            p = (r["permit_number"] or "").strip()
            if not p:
                continue
            k = (day(r.get("status_date")), day(r["completed_date"]), day(r["issued_date"]))
            if p in out:
                dups += 1
                if k <= rank[p]:
                    continue
            rank[p] = k
            if building:
                v = num(r["revised_cost"])
                if v <= 0:
                    v = num(r["estimated_cost"])
                if v > SF_VALUE_CAP:
                    v = 0.0
                home = ((r["existing_use"] or "").strip().lower() in SF_HOME_USES
                        or (r["proposed_use"] or "").strip().lower() in SF_HOME_USES)
                out[p] = (sys.intern(st), day(r["issued_date"]), sys.intern(sf_kind(r["permit_type_definition"])), home, v)
            else:
                out[p] = (sys.intern(st), day(r["issued_date"]), name, False, 0.0)
        info["status_counts"][tab.ds] = dict(sorted(counts.items(), key=lambda kv: -kv[1]))
        info["tables"][name] = {"permit_rows": tab.read, "distinct_permits": len(out), "repeat_rows": dups}
        return out

    aggs = {}

    def join(con, per, name, lic_col, date_col=None, keep=None, legacy_numeric=False):
        pairs, rows, junk, skipped = {}, 0, 0, 0
        for r in con.rows():
            rows += 1
            if keep and not keep(r):
                skipped += 1
                continue
            lic = norm_lic(r[lic_col])
            p = (r["permit_number"] or "").strip()
            if not lic or not p:
                junk += 1
                continue
            d = valid_day(day(r[date_col]), cfg) if date_col else ""
            old = pairs.get((p, lic))
            if old is None or (d and (not old or d < old)):
                pairs[(p, lic)] = d
        t = info["tables"][name]
        t.update({"contact_rows": rows, "contact_rows_skipped_by_role": skipped, "contact_rows_without_usable_license": junk,
                  "distinct_permit_license_pairs": len(pairs), "pairs_not_in_permit_table": 0,
                  "legacy_pairs_counted_without_status": 0, "pairs_never_issued": 0, "pairs_counted": 0,
                  "pairs_counted_without_date": 0, "pairs_judged": 0})
        for (p, lic), from_day in pairs.items():
            rec = per.get(p)
            if rec is None:
                t["pairs_not_in_permit_table"] += 1
                if not (legacy_numeric and p.isdigit()):
                    continue
                t["legacy_pairs_counted_without_status"] += 1
                st, when, kind, home, value = "", "", name, False, 0.0
            else:
                st, issued, kind, home, value = rec
                if not issued and st not in SF_ISSUED_STATUS:
                    t["pairs_never_issued"] += 1
                    continue
                when = valid_day(issued, cfg) or from_day
            a = aggs.get(lic)
            if a is None:
                a = aggs[lic] = Agg()
            before = a.judged
            a.add(when, SF_BUCKET.get(st, ""), cfg, home=home, value=value, kind=kind)
            t["pairs_counted"] += 1
            t["pairs_counted_without_date"] += 0 if when else 1
            t["pairs_judged"] += a.judged - before

    per = load_permits(b_per, "Building", building=True)
    join(b_con, per, "Building", "license1", date_col="from_date")
    per = load_permits(e_per, "Electrical")
    join(e_con, per, "Electrical", "license_number",
         keep=lambda r: (r["contact_type"] or "").strip().lower() not in ("owner", "others"))
    per = load_permits(p_per, "Plumbing")
    join(p_con, per, "Plumbing", "license_number", legacy_numeric=True)
    del per

    stats = summarize(src, aggs, info)
    write_out(root, src, [aggs[l].full(l, src) for l in sorted(aggs, key=lic_sort)], stats)


# ------------------------------------------------------------------ sdc
_SDC_NUM = re.compile(r"^PDS(\d{4})-", re.ASCII)


def sdc_permit(raw):
    return (raw or "").strip().upper()


def sdc_licenses(root):
    """San Diego County permit -> list of licenses (an empty list: the permit is in the
    contractors file but has no usable California license). Also used by permit-inspections.py."""
    t = download_whole(Table(root, "sdc", SDC_HOST, SDC_CONTRACTORS, SDC_CONTRACTOR_COLS))
    permits = {}
    info = {"contractor_rows": 0, "rows_with_permit_number_not_starting_PDS": 0, "rows_with_other_license_state": 0,
            "rows_without_usable_license": 0, "duplicate_permit_license_rows": 0}
    for r in t.rows():
        info["contractor_rows"] += 1
        p = sdc_permit(r["permit_number"])
        if not _SDC_NUM.match(p):
            info["rows_with_permit_number_not_starting_PDS"] += 1
            continue
        rec = permits.get(p)
        if rec is None:
            rec = permits[p] = []
        if (r["contractor_license_state"] or "").strip().upper() not in ("", "CA"):
            info["rows_with_other_license_state"] += 1
            continue
        lic = norm_lic(r["contractor_license_number"])
        if not lic:
            info["rows_without_usable_license"] += 1
        elif lic in rec:
            info["duplicate_permit_license_rows"] += 1
        else:
            rec.append(sys.intern(lic))
    info["permits"] = len(permits)
    info["permits_with_usable_license"] = sum(1 for v in permits.values() if v)
    info["permits_with_two_or_more_licenses"] = sum(1 for v in permits.values() if len(v) > 1)
    info["contractors_file"] = t.file
    return permits, info


def build_sdc(root, cfg):
    src = "sdc"
    permits, info = sdc_licenses(root)
    hist = download_whole(Table(root, src, SDC_HOST, SDC_STATUS,
                                ["permit_number", "status", "status_date", "mapped_status", "status_id"]))
    log("sdc: %(contractor_rows)d contractor rows, %(permits)d permits, %(permits_with_usable_license)d with a usable license" % info)

    last = {}                       # permit -> (status_date, status_id, status, mapped_status)   latest wins
    issued = {}                     # permit -> day of its first "Permit Issued" row
    rows_of = {}                    # (status, mapped_status) -> rows in the file
    status_rows = 0
    for r in hist.rows():
        status_rows += 1
        key = (sys.intern((r["status"] or "").strip()), sys.intern((r["mapped_status"] or "").strip()))
        rows_of[key] = rows_of.get(key, 0) + 1
        p = sdc_permit(r["permit_number"])
        try:
            sid = int(r["status_id"])
        except (TypeError, ValueError):
            sid = -1
        new = (r["status_date"] or "", sid) + key
        old = last.get(p)
        if old is None or new[:2] > old[:2]:
            last[p] = new
        if key[1] == SDC_ISSUED:
            d = valid_day(day(r["status_date"]), cfg)
            if d and (p not in issued or d < issued[p]):
                issued[p] = d

    old_year = int(cfg["today"][:4]) - 3    # a permit numbered this year or earlier is 2+ years old
    latest_all, latest_lic = {}, {}         # (status, mapped_status) -> permits whose latest row it is
    for st in last.values():
        latest_all[st[2:]] = latest_all.get(st[2:], 0) + 1

    aggs, by_year = {}, {}
    age = {"first Permit Issued row": 0, "year in the permit number": 0, "not 2+ years old": 0}
    early = {"permits": 0, "with_status": 0, "done": 0, "expired": 0, "open": 0}
    with_lic = with_status = late = late_status = 0
    for p, lics in permits.items():
        if not lics:
            continue
        with_lic += 1
        year = int(_SDC_NUM.match(p).group(1))
        st = last.get(p)
        y = by_year.setdefault(str(year), [0, 0])
        y[0] += 1
        bucket = ""
        if st:
            with_status += 1
            y[1] += 1
            latest_lic[st[2:]] = latest_lic.get(st[2:], 0) + 1
            bucket = SDC_BUCKET.get(st[3], "")
        when = issued.get(p, "")
        aged = (when <= cfg["judged_to"]) if when else (year <= old_year)
        if year < SDC_FROM_YEAR:
            early["permits"] += 1
            if st:
                early["with_status"] += 1
            if bucket and aged:
                early[bucket] += 1
            bucket = ""
        else:
            late += 1
            if st:
                late_status += 1
            if bucket:
                age["not 2+ years old" if not aged else "first Permit Issued row" if when else "year in the permit number"] += 1
        for lic in lics:
            a = aggs.get(lic)
            if a is None:
                a = aggs[lic] = Agg()
            a.permits += 1
            if bucket and aged:
                a.judged += 1
                if bucket == "done":
                    a.done += 1
                elif bucket == "expired":
                    a.expired += 1

    def why(key):
        b = SDC_BUCKET.get(key[1])
        if b:
            return b
        if key[1] == "Application Expired":
            return "left out (plan check expired, no permit issued)"
        if key[1] == "In Review":
            return "left out (in review)"
        if key[0] == "Completed":
            return "left out (plan-check record, Completed is not a sign-off)"
        return "left out (old code, cancelled or unclear)"

    info.update({
        "status_file": hist.file, "status_rows": status_rows, "permits_in_status_history": len(last),
        "permits_with_license": with_lic, "permits_with_license_and_status": with_status,
        "share_of_permits_with_status": round(with_status / with_lic, 4) if with_lic else None,
        "permits_with_license_numbered_%d_or_later" % SDC_FROM_YEAR: late,
        "share_with_status_numbered_%d_or_later" % SDC_FROM_YEAR: round(late_status / late, 4) if late else None,
        "status_coverage_by_permit_number_year": {k: {"permits": v[0], "with_status": v[1], "share": round(v[1] / v[0], 4)}
                                                  for k, v in sorted(by_year.items())},
        "mapping": SDC_BUCKET,
        "status_table": [{"status": k[0], "mapped_status": k[1], "bucket": why(k), "rows": n,
                          "latest_status_of_permits": latest_all.get(k, 0),
                          "latest_status_of_permits_with_license": latest_lic.get(k, 0)}
                         for k, n in sorted(rows_of.items(), key=lambda kv: -kv[1])],
        "age_of_permits_with_a_done_expired_or_open_status": age,
        "judged_rule": "issued on or before %s by the first Permit Issued row; with no such row, "
                       "permit number year %d or earlier" % (cfg["judged_to"], old_year),
        "numbered_before_%d_not_judged" % SDC_FROM_YEAR: early,
        "counts_note": "permits, judged, done and expired are summed over licenses; "
                       "a permit listed under two licenses is in both",
    })
    stats = summarize(src, aggs, info)
    keep = [l for l in sorted(aggs, key=lic_sort) if aggs[l].judged > 0]
    write_out(root, src, [{"lic": l, "src": src, "judged": aggs[l].judged, "done": aggs[l].done,
                           "expired": aggs[l].expired} for l in keep], stats)


BUILD = {"la": build_la, "la2": build_la2, "sf": build_sf, "sdc": build_sdc}


def main():
    ap = argparse.ArgumentParser(description="Permit outcomes per California contractor license (see the header of this file).")
    ap.add_argument("--src", choices=["la", "la2", "sf", "sdc", "all"], default="all")
    ap.add_argument("--dir", default=os.environ.get("PERMIT_OUTCOMES_DIR") or os.path.join(tempfile.gettempdir(), "permit-outcomes"))
    ap.add_argument("--today", default=datetime.date.today().isoformat())
    ap.add_argument("--purge-cache", action="store_true")
    a = ap.parse_args()
    today = datetime.date.fromisoformat(a.today)
    cfg = {"today": today.isoformat(), "judged_to": years_before(today, 2).isoformat(),
           "recent_from": years_before(today, 3).isoformat()}
    os.makedirs(a.dir, exist_ok=True)
    log("as of %(today)s: judged = issued on or before %(judged_to)s, recent = issued on or after %(recent_from)s" % cfg)
    failed = []
    for s in (["la", "la2", "sf", "sdc"] if a.src == "all" else [a.src]):
        try:
            BUILD[s](a.dir, cfg)
            if a.purge_cache:
                shutil.rmtree(os.path.join(a.dir, "cache", s), ignore_errors=True)
        except HostBlocked as e:
            log("STOPPED %s: %s" % (s, e))
            failed.append(s)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
