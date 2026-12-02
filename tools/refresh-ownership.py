#!/usr/bin/env python3
"""Import XMax's latest complete quarterly cohort from the SEC Form 13F bulk archives."""

import argparse
import collections
import csv
import datetime as dt
import io
import json
import os
import re
import tempfile
import urllib.parse
import urllib.request
import zipfile
from html.parser import HTMLParser
from pathlib import Path

INDEX = "https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets"
DEFAULT_UA = "XMax Inc. Investor Relations IR@XMax.com"
DEFAULT_CUSIP = "66979P300"
ARCHIVE_COUNT = 3
ARCHIVE_LIMIT = 350 * 1024 * 1024
ARCHIVE_DATES = re.compile(r"\d{2}[a-z]{3}\d{4}-(\d{2}[a-z]{3}\d{4})_form13f\.zip$", re.I)
QUARTERS = {(3, 31), (6, 30), (9, 30), (12, 31)}
MONTHS = {name: i for i, name in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), 1)}


class Archives(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href") if tag == "a" else None
        if href:
            url = urllib.parse.urljoin(INDEX, href)
            parsed = urllib.parse.urlsplit(url)
            if parsed.scheme == "https" and parsed.hostname == "www.sec.gov" and "/form-13f-data-sets/" in parsed.path and ARCHIVE_DATES.search(parsed.path):
                self.urls.append(url)


def date_of(value):
    value = (value or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return value
    match = re.fullmatch(r"(\d{2})-?([a-zA-Z]{3})-?(\d{4})", value)
    if not match or match[2].lower() not in MONTHS:
        return ""
    return dt.date(int(match[3]), MONTHS[match[2].lower()], int(match[1])).isoformat()


def members(archive):
    return {Path(name).stem.upper(): name for name in archive.namelist() if name.lower().endswith(".tsv")}


def headers_and_rows(archive, name):
    with archive.open(name) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", errors="replace", newline="") as stream:
        yield from csv.DictReader(stream, delimiter="\t", quoting=csv.QUOTE_NONE)


def digits(value):
    return int(value.strip()) if (value or "").strip().isdigit() else None


def parse_archive(local, cusip):
    with zipfile.ZipFile(local) as archive:
        names = members(archive)
        submissions = {}
        for row in headers_and_rows(archive, names["SUBMISSION"]):
            if row["SUBMISSIONTYPE"] not in {"13F-HR", "13F-HR/A", "13F-NT", "13F-NT/A"}:
                continue
            submissions[row["ACCESSION_NUMBER"]] = {
                "cik": row["CIK"].lstrip("0"), "type": row["SUBMISSIONTYPE"], "filed": date_of(row["FILING_DATE"]),
                "period": date_of(row["PERIODOFREPORT"]), "name": "", "amendment": "", "amendmentNo": 0,
            }
        for row in headers_and_rows(archive, names["COVERPAGE"]):
            filing = submissions.get(row["ACCESSION_NUMBER"])
            if filing is None:
                continue
            filing.update(name=row.get("FILINGMANAGER_NAME", "").strip(), period=date_of(row.get("REPORTCALENDARORQUARTER")) or filing["period"],
                          amendment=row.get("AMENDMENTTYPE", "").upper(), amendmentNo=digits(row.get("AMENDMENTNO")) or 0)
        positions = collections.defaultdict(lambda: [0, 0])
        needle = b"\t" + cusip.encode("ascii") + b"\t"
        with archive.open(names["INFOTABLE"]) as table:
            fields = table.readline().decode("utf-8-sig").rstrip("\r\n").split("\t")
            required = {"ACCESSION_NUMBER", "CUSIP", "SSHPRNAMT", "SSHPRNAMTTYPE", "VALUE", "PUTCALL"}
            if not required.issubset(fields):
                raise ValueError("Unrecognized SEC INFOTABLE columns")
            for line in table:
                if needle not in line.upper():
                    continue
                row = dict(zip(fields, line.decode("utf-8", errors="replace").rstrip("\r\n").split("\t")))
                if row.get("CUSIP", "").strip().upper() != cusip or row.get("PUTCALL", "").strip() or row.get("SSHPRNAMTTYPE", "").strip().upper() != "SH":
                    continue
                shares = digits(row.get("SSHPRNAMT"))
                value = digits(row.get("VALUE"))
                if not shares or value is None:
                    continue
                position = positions[row["ACCESSION_NUMBER"]]
                position[0] += shares
                position[1] += value
        return {"filings": submissions, "positions": dict(positions)}


def aggregate(archives, through, cusip, prior_periods=2):
    filings = {}
    positions = {}
    for archive in archives:
        filings.update(archive["filings"])
        positions.update(archive["positions"])
    grouped = collections.defaultdict(list)
    for accession, record in filings.items():
        period = record["period"]
        if not period or period > through or not record["cik"]:
            continue
        date = dt.date.fromisoformat(period)
        if (date.month, date.day) in QUARTERS:
            grouped[(period, record["cik"])].append((accession, record))
    quarter_ends = sorted({period for period, _ in grouped}, reverse=True)[:prior_periods]
    holdings = {period: {} for period in quarter_ends}
    for (period, cik), reports in grouped.items():
        if period not in holdings:
            continue
        shares, value, name, filed = 0, 0, "", ""
        for accession, record in sorted(reports, key=lambda pair: (pair[1]["filed"], pair[1]["amendmentNo"], pair[0])):
            if "NEW" not in record["amendment"]:
                shares = value = 0
            addition = positions.get(accession)
            if addition:
                shares += addition[0]
                value += addition[1]
                name = record["name"] or name
                filed = record["filed"]
        if shares:
            holdings[period][cik] = {"cik": cik, "name": name or ("CIK " + cik), "shares": shares, "value": value, "filed": filed}
    if not quarter_ends:
        raise ValueError("No complete report period available")
    period = quarter_ends[0]
    previous = quarter_ends[1] if len(quarter_ends) > 1 else None
    return {"period": period, "previousPeriod": previous, "cusip": cusip, "source": INDEX,
            "holders": sorted(holdings[period].values(), key=lambda row: -row["shares"]),
            "previous": sorted(holdings.get(previous, {}).values(), key=lambda row: -row["shares"])}


def write_json(file, data):
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=file.parent, delete=False) as handle:
        path = Path(handle.name)
        try:
            json.dump(data, handle, ensure_ascii=False, separators=(",", ":"))
            handle.flush()
            os.replace(path, file)
        finally:
            path.unlink(missing_ok=True)


def request(url, ua):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": ua}), timeout=45)


def refresh(storage, ua, cusip):
    cache = storage / "ownership-import"
    cache.mkdir(parents=True, exist_ok=True)
    with request(INDEX, ua) as response:
        listing = Archives()
        listing.feed(response.read(4 * 1024 * 1024).decode("utf-8", errors="replace"))
    urls = sorted(set(listing.urls), key=lambda u: date_of(ARCHIVE_DATES.search(u)[1]), reverse=True)[:ARCHIVE_COUNT]
    if not urls:
        raise ValueError("SEC archive links were not recognized")
    archive_end = dt.date.fromisoformat(date_of(ARCHIVE_DATES.search(urls[0])[1]))
    complete = (archive_end - dt.timedelta(days=45)).isoformat()
    archives = []
    expected = set()
    for url in reversed(urls):
        key = cache / (Path(urllib.parse.urlsplit(url).path).stem + "-" + cusip + "-v1.json")
        expected.add(key)
        if not key.exists():
            with tempfile.TemporaryFile() as archive, request(url, ua) as response:
                declared = digits(response.headers.get("Content-Length"))
                if declared and declared > ARCHIVE_LIMIT:
                    raise ValueError("SEC archive is larger than configured limit")
                total = 0
                while chunk := response.read(1024 * 1024):
                    total += len(chunk)
                    if total > ARCHIVE_LIMIT:
                        raise ValueError("SEC archive is larger than configured limit")
                    archive.write(chunk)
                archive.seek(0)
                write_json(key, parse_archive(archive, cusip))
        archives.append(json.loads(key.read_text(encoding="utf-8")))
    result = aggregate(archives, complete, cusip)
    target = storage / "ownership.json"
    if target.exists():
        old = json.loads(target.read_text(encoding="utf-8"))
        if old["period"] > result["period"] and old.get("cusip") == cusip:
            return
    if not result["holders"]:
        raise ValueError("No XMax positions for the latest complete period; preserving previous data")
    result["updated"] = dt.datetime.now(dt.timezone.utc).isoformat()
    write_json(target, result)
    for path in cache.glob("*.json"):
        if path not in expected:
            path.unlink()
    print(f"{result['period']}: imported {len(result['holders'])} managers from SEC 13F bulk data")


def config():
    path = Path(__file__).resolve().parent.parent / ".env"
    values = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                key, value = line.split("=", 1)
                if key.strip() in {"STORAGE_DIR", "SEC_UA", "OWNERSHIP_CUSIP"}:
                    values[key.strip()] = value.strip().strip("\042\047")
    return values | os.environ


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--storage-dir", type=Path, help="override STORAGE_DIR for a local check")
    args = parser.parse_args()
    settings = config()
    cusip = settings.get("OWNERSHIP_CUSIP", DEFAULT_CUSIP).upper()
    if not re.fullmatch(r"[A-Z0-9]{9}", cusip):
        raise SystemExit("OWNERSHIP_CUSIP must be a 9-character security identifier")
    refresh(args.storage_dir or Path(settings.get("STORAGE_DIR", "/var/lib/xmax-ir")),
            settings.get("SEC_UA", DEFAULT_UA), cusip)
