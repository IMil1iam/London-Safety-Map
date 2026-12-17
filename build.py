"""Rebuild the standalone page or extract the public data using Python 3.10+."""
from __future__ import annotations
from pathlib import Path
import argparse
import base64
import json
import struct
import hashlib

ROOT = Path(__file__).resolve().parent
INDEX = ROOT / "index.html"
BLOCKS = {"early": 0, "middle": 12, "points": 24}


def part(html, start, end):
    if html.count(start) != 1:
        raise ValueError("Missing or repeated block " + start[:35])
    a = html.index(start) + len(start)
    b = html.index(end, a)
    return html[a:b]


def verify_data(html):
    data = json.loads(part(html, '<script id="meta" type="application/json">', '</script>'))
    if set(data) != {"bor","tube","cats","months","names","n","history","denom","outer","metFull","wards","parks","pois","search"}:
        raise ValueError("Unexpected metadata schema")
    if (len(data["history"]), len(data["names"]), len(data["cats"])) != (36, 33, 14):
        raise ValueError("Unexpected data dimensions")
    all_pts = data["pois"] + data["parks"]
    if len({(p["kind"],p["x"],p["y"]) for p in all_pts}) != len(all_pts):
        raise ValueError("Repeated location")
    for kind, n in {"gym":32, "station":602, "park":42}.items():
        if sum(p["kind"] == kind for p in all_pts) != n:
            raise ValueError("Check " + kind + " count")
    fields = {"x","y","kind","n","addr","url","src","alias","area","basis"}
    for p in all_pts:
        if set(p) - fields or not p["src"].startswith("https://"):
            raise ValueError("Check location fields")
    table = [[0] * 14 for _ in range(36)]
    blobs = {}
    for key, offset in BLOCKS.items():
        payload = part(html, '<script id="'+key+'" type="text/plain">', '</script>')
        raw = base64.b64decode(payload.strip(), validate=True)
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
    return data, blobs


def replace_block(text, start, end, new):
    old = part(text, start, end)
    return text.replace(start + old + end, start + new + end, 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="check the existing build")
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
    if args.check and updated != html:
        raise SystemExit("Run python3 build.py to update the page.")
    if not args.check and updated != html:
        INDEX.write_bytes(updated.encode("utf-8"))
    print("Checks passed. index.html SHA256", hashlib.sha256(updated.encode("utf-8")).hexdigest())


if __name__ == "__main__":
    main()
