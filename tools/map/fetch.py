"""Tải dữ liệu gốc vào data/raw. Dùng: python tools/map/fetch.py [osm overture dem microsoft]

File đã có thì bỏ qua; muốn tải lại thì xóa file đó.
Microsoft chỉ dùng để ĐỐI CHIẾU vị trí trong verify.py, không dùng để dựng map.
"""
from __future__ import annotations

import csv
import gzip
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

import rasterio
from rasterio.windows import from_bounds

from common import EAST, NORTH, RAW, SOUTH, WEST

AGENT = {"User-Agent": "map-build-script/1.0"}
DEM = "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N21_00_E105_00_DEM/Copernicus_DSM_COG_10_N21_00_E105_00_DEM.tif"
MS_INDEX = "https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv"
MS_QUADKEY = 132210112


def get(url: str):
    return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=120)


def osm(out: Path) -> None:
    out.write_bytes(get(f"https://api.openstreetmap.org/api/0.6/map?bbox={WEST},{SOUTH},{EAST},{NORTH}").read())


def overture(out: Path) -> None:
    exe = Path(sys.executable).with_name("overturemaps")
    subprocess.run([str(exe), "download", f"--bbox={WEST},{SOUTH},{EAST},{NORTH}", "-f", "geojson", "--type=building", "-o", str(out)], check=True)


def dem(out: Path) -> None:
    pad = 0.011
    with rasterio.open("/vsicurl/" + DEM) as src:
        window = from_bounds(WEST - pad, SOUTH - pad, EAST + pad, NORTH + pad, src.transform).round_offsets().round_lengths()
        data = src.read(1, window=window)
        profile = dict(driver="GTiff", width=data.shape[1], height=data.shape[0], count=1, dtype=data.dtype,
                       crs=src.crs, transform=src.window_transform(window), compress="deflate")
    with rasterio.open(out, "w", **profile) as dst:
        dst.write(data, 1)


def microsoft(out: Path) -> None:
    index = get(MS_INDEX).read().decode("utf-8").splitlines()
    url = next(r["Url"] for r in csv.DictReader(index) if r["Location"] == "Vietnam" and int(r["QuadKey"]) == MS_QUADKEY)
    # Đọc theo dòng: file gốc hơn 100 MB nén, chỉ giữ phần nằm trong phạm vi.
    with get(url) as response, gzip.open(response, "rt", encoding="utf-8") as lines, out.open("w", encoding="utf-8") as dst:
        for line in lines:
            start = line.find("[[[") + 3
            lon, lat = (float(v) for v in line[start:line.find("]", start)].split(",")[:2])
            if WEST <= lon <= EAST and SOUTH <= lat <= NORTH:
                dst.write(json.dumps(json.loads(line)) + "\n")


SOURCES = {"osm": (osm, "osm.xml"), "overture": (overture, "overture_buildings.geojson"),
           "dem": (dem, "dem.tif"), "microsoft": (microsoft, "microsoft_buildings.geojsonl")}

if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or SOURCES:
        fetch, filename = SOURCES[name]
        target = RAW / filename
        if target.exists():
            print(f"{name}: đã có {target.name}")
            continue
        partial = target.with_name("partial-" + filename)
        fetch(partial)
        partial.replace(target)
        print(f"{name}: {target.name} {target.stat().st_size / 1e6:.1f} MB")
