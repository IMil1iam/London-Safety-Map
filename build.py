"""Rebuild the standalone page or extract the public data using Python 3.10+."""
from __future__ import annotations
from pathlib import Path
import argparse
import base64
import json
import struct
import hashlib
import zipfile
from datetime import datetime

ROOT = Path(__file__).resolve().parent
INDEX = ROOT / "index.html"
BLOCKS = {"early": 0, "middle": 12, "points": 24}
SITE_FILES = ("LICENSE", "README.md", "SECURITY.md", "SOURCES.md",
              "app.js", "build.py", "index.html", "style.css")


def part(html, start, end):
    if html.count(start) != 1:
        raise ValueError("Missing or repeated block " + start[:35])
    a = html.index(start) + len(start)
    b = html.index(end, a)
    return html[a:b]


DIGESTS = {
    "points": "f2853d5e36abdc267699311a01244da441699759291a4aec0fb8e9008c08542a",
    "middle": "76a26adad4564ad535eac091ce2e51ff445c4d0bba6e972e01ad158845da7cb9",
    "early": "a640337a5d537e1b511f7153f7849a0d4286be80689e49e0247c25cf9420a03e"
}

# Dates are part of the release. Do not move these anchors without reconciling
# the new source files. The JS uses the two calendars independently.
STREET_END = "2026-10"
MPS_END = "2026-11"


def check_calendar(months, size, end):
    if len(months) != size or months[-1] != end:
        raise ValueError("Unexpected month range")
    dates = [datetime.strptime(m, "%Y-%m") for m in months]
    numbers = [d.year * 12 + d.month for d in dates]
    if (numbers != list(range(numbers[0], numbers[0] + size)) or
            any(d.strftime("%Y-%m") != m for d, m in zip(dates, months))):
        raise ValueError("Missing, repeated or invalid month")


def verify_mps(data):
    check_calendar(data["mpsMonths"], 24, MPS_END)
    rows = data["metFull"]
    if len(rows) != len(data["names"]) or len(set(data["names"])) != 33:
        raise ValueError("Check borough inventory")
    if [name for name, row in zip(data["names"], rows) if row is None] != ["City of London"]:
        raise ValueError("Check MPS coverage")
    for row in rows:
        if row is not None and (len(row) != 24 or any(type(n) is not int or n < 0 for n in row)):
            raise ValueError("Invalid borough series")
    if sum(sum(r[-12:]) for r in rows if r) != 21842:
        raise ValueError("Reconcile MPS headline")
    wards = data["wards"]
    if len(wards) != 679 or len({r[2] for r in wards}) != len(wards):
        raise ValueError("Check active ward codes")
    if any(not r[0] or any(i not in range(33) or rows[i] is None for i in r[0])
           or len(r) < 5 or any(type(n) is not int or n < 0 for n in r[3:5]) for r in wards):
        raise ValueError("Invalid ward data")

# Restore exactly the original little-endian annual blocks for verification and reuse.
def stream(html, key):
    s = part(html, '<script id="'+key+'" type="text/plain">', '</script>')
    return iter(base64.b64decode(s.strip(), validate=True))


def uint(it):
    value = 0
    for shift in range(0, 29, 7):
        v = next(it)
        value += (v & 127) << shift
        if v < 128:
            return value
    raise ValueError("Bad integer")


def signed(it):
    x = uint(it)
    return (x >> 1) ^ -(x & 1)


def positions(html):
    lat = lon = 0
    it = stream(html, "locations")
    coords = []
    for borough in it:
        lat += signed(it)
        lon += signed(it)
        coords.append((lat, lon, borough))
    return coords


def restore(html, key, coords):
    it = stream(html, key)
    raw = bytearray()
    for lat, lon, borough in coords:
        n = uint(it)
        if n == 0:
            continue
        raw.extend(struct.pack("<iiBH", lat, lon, borough, n))
        offset = len(raw)
        code = 0
        while len(raw) < offset + n:
            tok = next(it)
            if tok < 168:
                code += tok
                if code >= 168:
                    raise ValueError("Invalid month/category code")
                raw.append(code)
            else:
                count = tok - 166
                if len(raw) == offset or len(raw) + count > offset + n:
                    raise ValueError("Invalid repeat count")
                raw.extend([code] * count)
    if next(it, None) is not None or hashlib.sha256(raw).hexdigest() != DIGESTS[key]:
        raise ValueError("Annual data integrity check failed")
    return bytes(raw)



def verify_data(html):
    data = json.loads(part(html, '<script id="meta" type="application/json">', '</script>'))
    if set(data) != {"bor","tube","cats","months","mpsMonths","names","n","history","denom","outer","metFull","wards","parks","pois","search"}:
        raise ValueError("Unexpected metadata schema")
    check_calendar(data["months"], 12, STREET_END)
    verify_mps(data)
    if (len(data["history"]), len(data["names"]), len(data["cats"])) != (36, 33, 14):
        raise ValueError("Unexpected data dimensions")
    all_pts = data["pois"] + data["parks"]
    if len({(p["kind"],p["x"],p["y"]) for p in all_pts}) != len(all_pts):
        raise ValueError("Repeated location")
    for kind, n in {"gym":32, "station":602, "park":42, "landmark":71, "area":3, "bridge":1}.items():
        if sum(p["kind"] == kind for p in all_pts) != n:
            raise ValueError("Check " + kind + " count")
    # The square and the station are separate records with different centres.
    piccadilly = {p["kind"] for p in all_pts if p["n"] == "Piccadilly Circus"}
    if piccadilly != {"landmark", "station"}:
        raise ValueError("Check the Piccadilly Circus square and station points")
    fields = {"x","y","kind","n","addr","url","src","alias","area","basis"}
    for p in all_pts:
        if set(p) - fields or not p["src"].startswith("https://"):
            raise ValueError("Check location fields")
    table = [[0] * 14 for _ in range(36)]
    blobs = {}
    coords = positions(html)
    for key, offset in BLOCKS.items():
        raw = restore(html, key, coords)
        blobs[key] = raw
        pos = 0
        while pos < len(raw):
            lat, lon, borough, size = struct.unpack_from("<iiBH", raw, pos)
            pos += 11
            if not (51_200_000 <= lat <= 51_750_000 and -600_000 <= lon <= 400_000):
                raise ValueError("Unexpected coordinates")
            if borough >= 33 or not size or pos + size > len(raw):
                raise ValueError("Invalid block")
            for code in raw[pos:pos+size]:
                if code >= 168:
                    raise ValueError("Bad month/category code")
                table[offset + code//14][code%14] += 1
            pos += size
    if table != data["history"] or sum(map(sum,table)) != 3388194:
        raise ValueError("Reconcile monthly counts")
    if sum(row[0] for row in table[-12:]) != 30495:
        raise ValueError("Reconcile headline")
    if sum(map(sum, table[-12:])) != data["n"]:
        raise ValueError("Reconcile latest street block")
    return data, blobs


def replace_block(text, start, end, new):
    old = part(text, start, end)
    return text.replace(start + old + end, start + new + end, 1)


def package_site(destination, html, code):
    """Package only the public files, with index.html at the archive root."""
    if destination.suffix.lower() != ".zip":
        raise ValueError("Use a new .zip filename")
    files = {name: (ROOT / name).read_bytes() for name in SITE_FILES}
    if any(not content for content in files.values()):
        raise ValueError("One or more site files are empty")
    if files["index.html"] != html.encode("utf-8"):
        raise ValueError("Rebuild the standalone page before packaging")
    version = part(files["README.md"].decode("utf-8"), "**Version ", " ·")
    if "v" + version + "'" not in code:
        raise ValueError("Check that the README and the map show the same version")
    with zipfile.ZipFile(destination, "x", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    with zipfile.ZipFile(destination) as archive:
        if tuple(archive.namelist()) != SITE_FILES or archive.testzip() is not None:
            raise ValueError("Invalid archive or incorrect root layout")
        for name, data in files.items():
            if archive.read(name) != data:
                raise ValueError("Zip verification failed for " + name)
    print("Complete site verified", destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="check the existing build")
    mode.add_argument("--package", type=Path, metavar="FILE.zip",
                      help="check the existing build and create a new, complete site archive")
    mode.add_argument("--extract", type=Path, help="extract the public data to a new directory")
    args = parser.parse_args()
    html = INDEX.read_text(encoding="utf-8")
    data, blobs = verify_data(html)
    if args.extract:
        args.extract.mkdir(parents=True, exist_ok=False)
        for name, blob in blobs.items():
            (args.extract / (name + ".bin")).write_bytes(blob)
        for k, val in data.items():
            (args.extract / (k + ".json")).write_text(json.dumps(val, ensure_ascii=False, indent=2), encoding="utf-8")
        print("Extracted the snapshot. See SOURCES.md for attribution and encoding.")
        return
    code = (ROOT / "app.js").read_text(encoding="utf-8")
    css = (ROOT / "style.css").read_text(encoding="utf-8")
    if "</script" in code.lower() or "</style" in css.lower():
        raise ValueError("Escape the embedded HTML terminator")
    updated = replace_block(html, "<style>\n", "</style>", css)
    updated = replace_block(updated, "<script>\n", "</script>", code)
    if (args.check or args.package) and updated != html:
        raise SystemExit("Run python3 build.py to update the page.")
    if args.package:
        package_site(args.package, updated, code)
    elif not args.check and updated != html:
        INDEX.write_bytes(updated.encode("utf-8"))
    print("Checks passed. index.html SHA256", hashlib.sha256(updated.encode("utf-8")).hexdigest())


if __name__ == "__main__":
    main()
