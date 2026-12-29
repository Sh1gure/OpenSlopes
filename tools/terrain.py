"""Make the bundled relief grids from public Mapzen Skadi 1 arc-second HGT data.
Run with: python3 tools/terrain.py <download-cache> [--download]
The application reads only locally bundled assets. No tiles are fetched at run time.
"""
import array
import gzip
import json
import math
from pathlib import Path
import struct
import subprocess
import sys

cache = Path(sys.argv[1])
cache.mkdir(exist_ok=True, parents=True)
out = Path(__file__).resolve().parents[1] / "web/maps"
# west, south, east, north, sampling stride in arc seconds.
# Most Alpine resorts share one of these regions. A closer inset around Zermatt
# preserves glacial ridges and cliffs in the sample recording.
regions = {
    "ore": (12.78, 50.27, 13.14, 50.53, 1),
    "matterhorn": (7.50, 45.79, 7.94, 46.12, 1),
    "savoie": (6.14, 45.10, 7, 46, 3),
    "valais": (6.38, 46, 8, 46.7, 3),
    "bernina": (9, 46.27, 10, 47, 3),
    "tyrol": (10, 47, 12, 47.62, 3),
    "salzburg": (12, 47, 13.46, 47.65, 3),
    "dolomites": (10.62, 46.21, 12.35, 47, 3),
    "whistler": (-123, 50.0, -122.81, 50.17, 1),
    "colorado": (-106.99, 39.05, -106, 39.78, 3),
    "utah": (-111.75, 40.51, -111.42, 40.80, 2),
    "niseko": (140.55, 42.78, 140.82, 42.94, 1)
}


def hgt(x, y):
    row = f'{"N" if y >= 0 else "S"}{abs(y):02d}'
    name = f'{row}{"E" if x >= 0 else "W"}{abs(x):03d}.hgt.gz'
    path = cache / name
    if not path.exists() and "--download" in sys.argv:
        print("Downloading", name, flush=True)
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/skadi/{row}/{name}'
        temp = path.with_suffix(".partial")
        subprocess.run(["curl", "-L", "-fsS", "--retry", "2", url, "-o", str(temp)], check=True)
        temp.rename(path)
    tile = array.array("h", gzip.decompress(path.read_bytes()))
    assert len(tile) == 3601 * 3601
    if sys.byteorder == "little":
        tile.byteswap()
    return tile


def extract(key, spec):
    west, south, east, north, step = spec
    width = round(3600 * (east - west) / step) + 1
    height = round(3600 * (north - south) / step) + 1
    tiles = {(x, y): hgt(x, y) for y in range(math.floor(south), math.ceil(north))
             for x in range(math.floor(west), math.ceil(east))}
    # Predict each altitude from its west neighbour. Store 2-metre units.
    # Group low and high bytes separately for better deflate compression.
    lo, hi = bytearray(), bytearray()
    cols = []
    for i in range(width):
        sx = round(west * 3600) + step * i
        x = min(sx // 3600, math.ceil(east) - 1)
        cols.append((x, sx - x * 3600))
    for j in range(height):
        sy = round(north * 3600) - step * j
        y = min(sy // 3600, math.ceil(north) - 1)
        start = ((y+1) * 3600 - sy) * 3601
        left = 0
        for x, u in cols:
            v = tiles[x,y][start+u] // 2
            if v < -600:
                v = left
            delta = v - left
            lo.append(delta & 255)
            hi.append((delta >> 8) & 255)
            left = v
    grid = struct.pack("<HH", width, height) + lo + hi
    data = gzip.compress(grid, compresslevel=6, mtime=0)
    print(key, width, height, len(data), flush=True)
    (out / f"dem-{key}.gz").write_bytes(data)


if '--ore-only' in sys.argv:
    extract('ore', regions['ore'])
    current = json.loads((out / 'terrain.json').read_text())
    current['ore'] = regions['ore']
    regions = current
else:
    for name, spec in regions.items():
        extract(name, spec)
(out / "terrain.json").write_text(json.dumps(regions, indent=2) + "\n")
