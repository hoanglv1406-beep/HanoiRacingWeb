"""Xuất hình mặt nước cho minimap: data/geojson/surfaces.geojson -> public/map/water.json (tọa độ game x, z)."""
import json
import sys

import numpy as np
from shapely import unary_union
from shapely.geometry import shape

from common import GEOJSON, PUBLIC, to_local


def main():
    features = json.loads((GEOJSON / "surfaces.geojson").read_text(encoding="utf-8"))["features"]
    water = unary_union([shape(f["geometry"]) for f in features if f["properties"]["layer"] == "water"])
    flat = lambda ring: np.column_stack(to_local(*np.asarray(ring.coords)[:, :2].T)) * [1, -1]
    rings = [[[round(float(v), 1) for v in p] for p in flat(ring)] for poly in getattr(water, "geoms", [water]) for ring in (poly.exterior, *poly.interiors)]
    path = PUBLIC / "water.json"
    path.write_text(json.dumps(rings, separators=(",", ":")), encoding="utf-8", newline="\n")
    print(f"{path.name}: {len(rings)} vòng, {sum(map(len, rings))} điểm, {path.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
