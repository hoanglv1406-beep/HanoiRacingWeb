"""Lập khối va chạm đơn giản cho nhà và tường vô hình: data/geojson + landmarks -> public/map/colliders.json.

Nhà: gộp footprint, lấp khe dưới 0,8 m để xe không mắc kẹt, rồi chia thành các khối lồi.
Tường vô hình: quanh hồ, sông, ao và mép map. Mặt đường, vỉa hè, cầu KHÔNG có ở đây: game lấy thẳng từ mesh.
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict

import numpy as np
import shapely
from shapely import LineString, Polygon, STRtree, unary_union
from shapely.geometry.polygon import orient

from common import BUILD, GEOJSON, PUBLIC, TILE, region, tile_of, to_local
from mesh import triangulate

GAP = 0.4  # nửa bề rộng khe giữa hai nhà được lấp kín
SHORE = 0.6  # tường vô hình đứng cách mép nước chừng này
WALL_HEIGHT = 6.0
CLEARANCE = 2.2  # khối nào cao hơn mặt đất từ mức này trở lên thì xe chui lọt, bỏ qua


def load(name):
    out = []
    for f in json.loads((GEOJSON / f"{name}.geojson").read_text(encoding="utf-8"))["features"]:
        g = shapely.transform(shapely.geometry.shape(f["geometry"]), lambda c: np.column_stack(to_local(c[:, 0], c[:, 1])))
        out.append((f["properties"], g.buffer(0)))
    return out


def parts(geometry):
    return [g for g in shapely.get_parts(geometry) if g.geom_type == "Polygon" and g.area > 0.05]


def convex_pieces(poly: Polygon) -> list[Polygon]:
    """Tam giác hóa rồi gộp tham lam các mảnh kề nhau chừng nào kết quả còn lồi."""
    tri, _ = triangulate([poly])
    pieces = {i: Polygon(t) for i, t in enumerate(tri)}
    edges = defaultdict(list)
    for i, t in enumerate(np.round(tri, 6)):
        for k in range(3):
            edges[tuple(sorted((tuple(t[k]), tuple(t[(k + 1) % 3]))))].append(i)
    owner = list(range(len(tri)))

    def find(i):
        while owner[i] != i:
            owner[i] = owner[owner[i]]; i = owner[i]
        return i

    # Bỏ cạnh dài trước thì các khối ra gọn hơn.
    for (a, b), pair in sorted(edges.items(), key=lambda e: -np.hypot(e[0][0][0] - e[0][1][0], e[0][0][1] - e[0][1][1])):
        if len(pair) != 2:
            continue
        i, j = find(pair[0]), find(pair[1])
        if i == j:
            continue
        hull = shapely.multipoints(np.concatenate([shapely.get_coordinates(pieces[i]), shapely.get_coordinates(pieces[j])])).convex_hull
        if hull.area - pieces[i].area - pieces[j].area < 0.02:
            pieces[i] = hull; owner[j] = i; del pieces[j]
    return [p for p in pieces.values() if p.area > 0.05]


def main() -> None:
    manifest = json.loads((PUBLIC / "manifest.json").read_text(encoding="utf-8"))
    grid = manifest["terrain"]
    heights = np.array(grid["heights"]).reshape(grid["rows"], grid["columns"])

    def ground(xy):
        """Cao độ đất tại các điểm (đông, bắc), nội suy lưới 25 m."""
        u = np.clip((xy[:, 0] - grid["x"]) / grid["step"], 0, grid["columns"] - 1.001)
        v = np.clip((-xy[:, 1] - grid["z"]) / grid["step"], 0, grid["rows"] - 1.001)
        i, j = u.astype(int), v.astype(int); fu, fv = u - i, v - j
        return (heights[j, i] * (1 - fu) + heights[j, i + 1] * fu) * (1 - fv) + (heights[j + 1, i] * (1 - fu) + heights[j + 1, i + 1] * fu) * fv

    surfaces = load("surfaces")
    layer = lambda *names: unary_union([g for p, g in surfaces if p["layer"] in names])
    road, deck, water = layer("road", "ramp"), layer("bridge_deck"), layer("water")
    lake = max(parts(water), key=lambda g: g.area)
    basin = Polygon(lake.exterior)  # tính cả đảo: đền Ngọc Sơn và Tháp Rùa nằm trong tường

    solid = [(g, p["height"]) for p, g in load("buildings") if p["min_height"] < CLEARANCE]
    # Công trình riêng: chiếu phần sát đất của mesh xuống mặt bằng.
    tri = np.fromfile(BUILD / "decoded" / "landmark.f64").reshape(-1, 3, 3)
    xy = np.stack([tri[..., 0], -tri[..., 2]], axis=-1)
    above = tri[..., 1].min(axis=1) - ground(xy.reshape(-1, 2)).reshape(-1, 3).mean(axis=1)
    flat = [Polygon(t) for t in xy[above < CLEARANCE]]
    solid += [(g, 12.0) for g in parts(unary_union([p.buffer(0.02) for p in flat if p.area > 1e-4])) if not basin.intersects(g)]

    index = STRtree([g for g, _ in solid])
    mass = unary_union([g for g, _ in solid])
    mass = mass.buffer(GAP, join_style="mitre", mitre_limit=2).buffer(-GAP, join_style="mitre", mitre_limit=2)
    mass = shapely.simplify(mass, 0.15).difference(road.union(basin))
    tiles = defaultdict(lambda: {"hulls": [], "walls": []})
    count = 0
    largest = 0.0
    for poly in parts(mass):
        # Cắt theo lưới ô để khối dài không vượt xa ô của nó.
        for cell in cut(poly):
            for piece in convex_pieces(shapely.simplify(cell, 0.05)):
                ring = shapely.get_coordinates(orient(piece).exterior)[:-1]
                g = ground(ring)
                near = index.query(piece, predicate="intersects")
                top = max((solid[i][1] for i in near), default=4.0)
                c = piece.centroid
                tx, tz = tile_of(c.x, c.y)
                flat_ring = np.round(np.column_stack([ring[:, 0], -ring[:, 1]]), 2).ravel().tolist()
                tiles[(tx, tz)]["hulls"].append([round(float(g.min()) - 1, 2), round(float(g.mean()) + top, 2), *flat_ring])
                largest = max(largest, float(np.ptp(ring, axis=0).max())); count += 1

    # Tường vô hình.
    rings = [(shapely.simplify(Polygon(g.exterior).buffer(SHORE), 0.25).exterior, WALL_HEIGHT) for g in parts(water)]
    # Vùng map là hình tứ giác hơi xéo theo lưới UTM, không phải khung `bounds`.
    edge = region().buffer(-1.5, join_style="mitre").exterior
    rings.append((edge, 20.0))
    walls = 0
    length = 0.0
    for ring, high in rings:
        line = LineString(shapely.get_coordinates(ring))
        if high < 10 and line.intersection(road).length > 0.01:
            raise SystemExit(f"Tường vô hình cắt ngang đường: {line.intersection(road).length:.2f} m")
        points = shapely.get_coordinates(shapely.segmentize(line, 25.0))
        for a, b in zip(points[:-1], points[1:]):
            if np.hypot(*(b - a)) < 0.02:
                continue
            g = ground(np.array([a, b]))
            # Dưới gầm cầu thì tường phải thấp hơn mặt cầu.
            top = 3.0 if high < 10 and LineString([a, b]).intersects(deck.buffer(1)) else high
            m = (a + b) / 2
            tiles[tile_of(*m)]["walls"].append([*np.round([a[0], -a[1], b[0], -b[1], g.min() - 3, g.max() + top], 2).tolist()])
            walls += 1; length += float(np.hypot(*(b - a)))

    # Tự kiểm tra: tuyến đua phải thoáng, hồ phải kín.
    loop = json.loads((PUBLIC / "race_loop.json").read_text(encoding="utf-8"))["points"]
    track = LineString([(p[0], -p[2]) for p in loop] + [(loop[0][0], -loop[0][2])])
    clearance = min(track.distance(mass), track.distance(rings[max(range(len(rings) - 1), key=lambda i: rings[i][0].length)][0]))
    covered = mass.intersection(road).area
    if clearance < 3 or covered > 1:
        raise SystemExit(f"Vật cản lấn đường: cách tim tuyến đua {clearance:.2f} m, đè lên đường {covered:.2f} m2")
    out = {f"{tx},{tz}": t for (tx, tz), t in sorted(tiles.items())}
    path = PUBLIC / "colliders.json"
    path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8", newline="\n")
    most = max(len(t["hulls"]) for t in tiles.values())
    print(f"va chạm: {count} khối nhà (nhiều nhất {most} mỗi ô, dài nhất {largest:.0f} m), {walls} đoạn tường vô hình dài {length:.0f} m, "
          f"vật cản gần tim tuyến đua nhất {clearance:.2f} m, {path.stat().st_size / 1e3:.0f} KB")


def cut(poly, size=TILE / 5):
    x0, y0, x1, y1 = poly.bounds
    if x1 - x0 <= size and y1 - y0 <= size:
        return [poly]
    xs, ys = np.arange(np.floor(x0 / size), np.ceil(x1 / size)) * size, np.arange(np.floor(y0 / size), np.ceil(y1 / size)) * size
    return [p for x in xs for y in ys for p in parts(poly.intersection(shapely.box(x, y, x + size, y + size)))]


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
