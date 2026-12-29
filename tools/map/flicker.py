"""Tìm tường nhà nhấp nháy: hai mặt tường của hai nhà khác nhau, cùng quay một hướng, gần như trùng mặt và đè lên nhau.

Chạy: python tools/map/flicker.py [bán kính quanh tuyến đua, mặc định 60]. Thoát mã 1 nếu còn chỗ trùng.
"""
from __future__ import annotations

import json
import sys

import numpy as np
import shapely
from shapely import LineString, STRtree

from common import GEOJSON, PUBLIC, to_local, to_lonlat

GAP = 0.12      # hai mặt cách nhau dưới chừng này (m) thì nhìn xa sẽ nhấp nháy
OVERLAP = 0.3   # phần đè lên nhau theo chiều ngang tường (m)
RADIUS = float(sys.argv[1]) if len(sys.argv) > 1 else 60.0


def walls():
    """Mọi mặt tường: đầu, cuối, thấp, cao, chỉ số nhà. Nhà nằm bên trái khi đi từ đầu tới cuối."""
    rows, names, shapes = [], [], []
    for feature in json.loads((GEOJSON / "buildings.geojson").read_text(encoding="utf-8"))["features"]:
        p = feature["properties"]
        geometry = shapely.transform(shapely.geometry.shape(feature["geometry"]), lambda c: np.column_stack(to_local(c[:, 0], c[:, 1])))
        for poly in shapely.get_parts(geometry):
            if poly.geom_type != "Polygon":
                continue
            poly = shapely.geometry.polygon.orient(poly)
            for ring in (poly.exterior, *poly.interiors):
                xy = np.asarray(ring.coords)
                rows += [(*a, *b, p["min_height"], p["height"], len(names)) for a, b in zip(xy[:-1], xy[1:]) if np.hypot(*(b - a)) > OVERLAP]
            names.append(p); shapes.append(poly)
    return np.array(rows), names, shapes


def main() -> int:
    loop = LineString([(x, -z) for x, _, z, *_ in json.loads((PUBLIC / "race_loop.json").read_text(encoding="utf-8"))["points"]])
    rows, names, shapes = walls()
    lines = shapely.linestrings(np.stack([rows[:, :2], rows[:, 2:4]], 1))
    near = shapely.distance(lines, loop) < RADIUS
    rows, lines = rows[near], lines[near]
    d = rows[:, 2:4] - rows[:, :2]
    d /= np.hypot(*d.T)[:, None]
    i, j = STRtree(lines).query(lines, predicate="dwithin", distance=GAP)
    keep = (i < j) & (rows[i, 6] != rows[j, 6]) & (np.sum(d[i] * d[j], 1) > np.cos(np.radians(2)))
    i, j = i[keep], j[keep]
    along = lambda points: np.sum((points - rows[i, :2]) * d[i], 1)
    side = lambda points: np.abs(d[i, 0] * (points - rows[i, :2])[:, 1] - d[i, 1] * (points - rows[i, :2])[:, 0])
    length = along(rows[i, 2:4])
    shared = np.minimum(length, np.maximum(along(rows[j, :2]), along(rows[j, 2:4]))) - np.maximum(0, np.minimum(along(rows[j, :2]), along(rows[j, 2:4])))
    tall = np.minimum(rows[i, 5], rows[j, 5]) - np.maximum(rows[i, 4], rows[j, 4])
    bad = (shared > OVERLAP) & (np.maximum(side(rows[j, :2]), side(rows[j, 2:4])) < GAP * 2) & (np.minimum(side(rows[j, :2]), side(rows[j, 2:4])) < GAP) & (tall > 0.3)
    i, j, shared = i[bad], j[bad], shared[bad]

    around = [k for k, s in enumerate(shapes) if s.distance(loop) < RADIUS]
    tree = STRtree([shapes[k] for k in around])
    a, b = tree.query(tree.geometries, predicate="intersects")
    area = shapely.area(shapely.intersection(tree.geometries[a], tree.geometries[b]))
    stacked = (a < b) & (area > 0.05)
    print(f"trong {RADIUS:.0f} m quanh tuyến đua: {len(around)} khối nhà, {len(i)} cặp tường trùng mặt ({shared.sum():.0f} m), {stacked.sum()} cặp nhà chồng lên nhau ({area[stacked].sum():.0f} m2)")
    for k in np.argsort(-shared)[:12]:
        middle = (rows[i[k], :2] + rows[i[k], 2:4]) / 2
        lon, lat = to_lonlat(*middle)
        print(f"  {lat:.6f}, {lon:.6f}: {shared[k]:.1f} m, {names[int(rows[i[k], 6])]['id']} ({names[int(rows[i[k], 6])]['source']}) và {names[int(rows[j[k], 6])]['id']} ({names[int(rows[j[k], 6])]['source']})")
    return 1 if len(i) or stacked.sum() else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
