"""Rebuild the ODbL piste database from a local OpenSkiMap GeoJSON snapshot.

Usage: python3 tools/atlas.py /path/to/geojson
Input files are large. Stream the line-delimited features independently.
"""
from pathlib import Path
import collections
import sys
import gzip
import json

root = Path(sys.argv[1])
out = Path(__file__).resolve().parents[1] / "web/maps"
out.mkdir(exist_ok=True)
areas = {}
lines = collections.defaultdict(list)


def features(name):
    with open(root / (name + ".geojson"), encoding="utf-8") as file:
        for line in file:
            if not line.startswith('{"geometry"'):
                continue
            obj = json.loads(line.rstrip().rstrip(","))
            p = obj["properties"]
            if p.get("status") == "operating":
                yield p, obj["geometry"]


def pack(values):
    # Zigzag and split into 5-bit groups, similar to encoded polyline.
    result = bytearray()
    last = [0, 0, 0]
    distinct = 0
    for lon, lat, *alt in values:
        point = [round(lon * 100000), round(lat * 100000), round((alt[0] if alt else 0) or 0)]
        if distinct and last[:2] == point[:2]:
            continue
        distinct += 1
        for n, prev in zip(point, last):
            delta = n - prev
            code = (delta << 1) ^ (delta >> 31)
            while code >= 32:
                result.append((code & 31) + 95)
                code >>= 5
            result.append(code + 63)
        last = point
    return result.decode("ascii") if distinct >= 2 else None


def save(name, value):
    data = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    (out / (name + ".gz")).write_bytes(gzip.compress(data.encode(), compresslevel=8, mtime=0))


for props, geo in features("ski_areas"):
    if not props["name"] or "downhill" not in props["activities"] or not props.get("viewportHint"):
        continue
    places = props.get("places") or [{}]
    loc = places[0].get("localized", {}).get("en", {})
    sid = props["id"][:10]
    assert sid not in areas
    areas[sid] = dict(id=sid, name=props["name"], country=loc.get("country") or "",
                      region=loc.get("region") or "", locality=loc.get("locality") or "",
                      iso=places[0].get("iso3166_1Alpha2") or "",
                      scheme=props.get("runConvention") or "europe",
                      center=[round(x, 5) for x in props["viewportHint"]["center"]])

for typ in ["runs", "lifts"]:
    print("Reading", typ, flush=True)
    for props, geo in features(typ):
        if geo["type"] != "LineString" or len(geo["coordinates"]) < 2:
            continue
        if typ == "runs" and "downhill" not in props["uses"]:
            continue
        area_ids = {a["properties"]["id"][:10] for a in props["skiAreas"]} & areas.keys()
        if not area_ids:
            continue
        kind = props["liftType"] if typ == "lifts" else props["difficulty"]
        path = pack(geo["coordinates"])
        if not path:
            continue
        data = [1 if typ == "lifts" else 0, props.get("name") or "", props.get("ref") or "",
                kind or "", path]
        for sid in sorted(area_ids):
            lines[sid].append(data)

groups = collections.defaultdict(dict)
index = []
for sid in sorted(lines):
    vals = lines[sid]
    area = areas[sid]
    area["lifts"] = sum(row[0] for row in vals)
    area["runs"] = len(vals) - area["lifts"]
    if not area["runs"] or not area["lifts"]:
        continue
    index.append(area)
    groups[sid[:1]][sid] = vals
index.sort(key=lambda a: a["runs"], reverse=True)
save("catalog", index)
for key, data in groups.items():
    save("pistes-" + key, data)
print(len(index), "ski areas,", sum(a["runs"] for a in index), "downhill segments,",
      sum(a["lifts"] for a in index), "lifts (includes shared trails).")
