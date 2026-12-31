"""Kiểm tra map GĐ1 trên chính các GLB game tải (đã giải nén bằng scripts/decode-map.mjs).

Kết quả: artifacts/gd1-report.json, và in ra màn hình. Thoát mã 1 nếu không đạt.
"""
from __future__ import annotations

import json
import sys
from collections import Counter, defaultdict

import numpy as np
import shapely
from pyproj import Geod
from shapely import LineString, Point, STRtree, unary_union

from common import BUILD, PUBLIC, RAW, ROOT, load_osm, region, to_local, to_lonlat
from roads import node_degree

LIMIT = 1.0  # m, tiêu chí lệch tim đường


def cross(u, v):
    return u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]


def load(name):
    """(k,3,3) theo (đông, bắc, cao)."""
    t = np.fromfile(BUILD / "decoded" / f"{name}.f64").reshape(-1, 3, 3)
    return np.stack([t[..., 0], -t[..., 2], t[..., 1]], axis=-1)


def edges_of(tri):
    a, b = tri.reshape(-1, 3), np.roll(tri, -1, axis=1).reshape(-1, 3)
    q = lambda p: np.round(p * [128, 128, 1024]).astype(np.int64)
    ka, kb = q(a), q(b)
    swap = (ka[:, 0] > kb[:, 0]) | ((ka[:, 0] == kb[:, 0]) & ((ka[:, 1] > kb[:, 1]) | ((ka[:, 1] == kb[:, 1]) & (ka[:, 2] > kb[:, 2]))))
    return np.where(swap[:, None], np.hstack([kb, ka]), np.hstack([ka, kb])), a, b


def check_holes(surface, walls, area):
    """Mỗi cạnh của mặt đất phải được mặt bên cạnh hoặc vách đứng dùng lại đúng y hệt, trừ rìa bản đồ."""
    every = np.concatenate([surface, walls])
    keys, a, b = edges_of(every)
    unique, inverse, count = np.unique(keys, axis=0, return_inverse=True, return_counts=True)
    single = (count[inverse.reshape(-1)] == 1) & (np.arange(len(keys)) < len(surface) * 3)
    mid = shapely.points((a[single, :2] + b[single, :2]) / 2)
    open_edges = shapely.distance(area.boundary, mid) > 0.05
    covered = 0.5 * np.abs(cross(surface[:, 1, :2] - surface[:, 0, :2], surface[:, 2, :2] - surface[:, 0, :2])).sum()
    return int(open_edges.sum()), float(covered - area.area), a[single][open_edges][:5].round(2).tolist()


def ray_heights(tri, tree, xy, near):
    """Bắn tia đứng xuống lưới; nếu có nhiều mặt chồng nhau (cầu vượt) lấy mặt gần cao độ mong đợi nhất."""
    pi, ti = tree.query(shapely.points(xy), predicate="intersects")
    t, p = tri[ti], xy[pi]
    u, v, w = t[:, 1, :2] - t[:, 0, :2], t[:, 2, :2] - t[:, 0, :2], p - t[:, 0, :2]
    den = cross(u, v)
    s, r = cross(w, v) / den, cross(u, w) / den
    z = t[:, 0, 2] + s * (t[:, 1, 2] - t[:, 0, 2]) + r * (t[:, 2, 2] - t[:, 0, 2])
    out = np.full(len(xy), np.nan)
    order = np.argsort(-np.abs(z - near[pi]))
    out[pi[order]] = z[order]  # gán sau cùng là mặt gần nhất
    return out


def check_drive(road, graph):
    """Đi dọc mọi con đường, 0,5 m một điểm, ở tim đường và lệch hai bên 1 m."""
    tree = STRtree(shapely.polygons(road[..., :2]))
    miss, jumps, slopes, total, worst = 0, [], [], 0, []
    area = region().buffer(-1)
    for shift in (0.0, -1.0, 1.0):
        points, near, owner = [], [], []
        for i, e in enumerate(graph["edges"]):
            p = np.array(e["points"]); xy = np.column_stack([p[:, 0], -p[:, 2]])
            seg = np.hypot(*np.diff(xy, axis=0).T); s = np.concatenate([[0], np.cumsum(seg)])
            if s[-1] < 1:
                continue
            at = np.arange(0.25, s[-1], 0.5)
            q = np.column_stack([np.interp(at, s, xy[:, 0]), np.interp(at, s, xy[:, 1])])
            d = np.diff(xy, axis=0)[np.clip(np.searchsorted(s, at) - 1, 0, len(seg) - 1)]
            d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
            points.append(q + shift * np.column_stack([-d[:, 1], d[:, 0]])); near.append(np.interp(at, s, p[:, 1])); owner.append(np.full(len(at), i))
        xy, near, owner = np.concatenate(points), np.concatenate(near), np.concatenate(owner)
        keep = shapely.contains_xy(area, xy)
        z = ray_heights(road, tree, xy, near)
        lost = np.isnan(z) & keep
        if shift == 0:
            miss += int(lost.sum()); total += int(keep.sum())
            for k in np.flatnonzero(lost)[:5]:
                worst.append([graph["edges"][owner[k]]["name"], *xy[k].round(1).tolist()])
        gap = np.hypot(*np.diff(xy, axis=0).T)
        pair = (owner[1:] == owner[:-1]) & keep[1:] & keep[:-1] & np.isfinite(z[1:]) & np.isfinite(z[:-1]) & (gap > 0.2) & (gap < 0.8)
        # Bậc nhảy = độ gãy so với đường thẳng qua hai điểm kề; dốc đều cho 0, bậc cao h cho đúng h.
        jumps.append(np.abs(np.diff(z, 2))[pair[1:] & pair[:-1]]); slopes.append((np.abs(np.diff(z)) / np.maximum(gap, 0.1))[pair])
    jumps, slopes = np.concatenate(jumps), np.concatenate(slopes)
    return dict(samples=total, missing=miss, missing_examples=worst, max_jump_mm=round(float(jumps.max()) * 1000, 1), p99_jump_mm=round(float(np.percentile(jumps, 99)) * 1000, 1), max_slope_percent=round(float(slopes.max()) * 100, 2))


def check_centerlines(osm, road, graph):
    """Tim mặt đường đo từ lưới (giữa hai mép) so với tim đường OSM gốc, 4 m một mặt cắt."""
    a = 0.5 * np.abs(cross(road[:, 1, :2] - road[:, 0, :2], road[:, 2, :2] - road[:, 0, :2]))
    keys, p, q = edges_of(road[a > 1e-6])
    _, inverse, count = np.unique(keys, axis=0, return_inverse=True, return_counts=True)
    rim = count[inverse.reshape(-1)] == 1
    borders = shapely.linestrings(np.stack([p[rim][:, :2], q[rim][:, :2]], 1))
    high = (p[rim][:, 2] + q[rim][:, 2]) / 2
    tree = STRtree(borders)
    info = {e["way"]: e for e in graph["edges"]}
    ways = [osm.ways[i] for i in info]
    lines = [LineString(w.xy) for w in ways]
    line_tree = STRtree(lines)
    degree = node_degree(ways)
    # Vùng giao lộ: nửa bề rộng đường rộng nhất gặp ở nút, cộng 8 m cho bo góc vỉa hè.
    widest = defaultdict(float)
    for w in ways:
        for n in w.nodes:
            widest[n] = max(widest[n], info[w.id]["width"] / 2)
    knots = unary_union([Point(osm.nodes[n]).buffer(widest[n] + 8) for n, d in degree.items() if d >= 3])
    shapely.prepare(knots)
    crossing = STRtree([Point(osm.nodes[n]) for n, d in degree.items() if d >= 3])
    area = region().buffer(-5)
    rows, wide, skipped = [], [], Counter()
    for w, line in zip(ways, lines):
        e = info[w.id]
        if e["bridge"]:
            continue
        for at in np.arange(2.0, line.length - 1, 4.0):
            c = line.interpolate(at)
            if not area.contains(c):
                continue
            if knots.contains(c):
                skipped["gần giao lộ"] += 1; continue
            f, g = line.interpolate(at - 0.3), line.interpolate(at + 0.3)
            d = np.array([g.x - f.x, g.y - f.y]); d /= np.hypot(*d); n = np.array([-d[1], d[0]]); o = np.array([c.x, c.y])
            # Khúc cua gắt: mặt cắt vuông góc chạy dọc vào nhánh kế tiếp nên không đo được hai mép.
            reach = e["width"] / 2 + 6
            u, v = (np.subtract(line.interpolate(at + s * reach).coords[0], o) * s for s in (1, -1))
            if np.dot(u, v) < np.cos(np.radians(25)) * np.hypot(*u) * np.hypot(*v):
                skipped["khúc cua gắt"] += 1; continue
            side = []
            for sign in (1, -1):
                ray = LineString([o, o + sign * n * 25])
                hit = [c.distance(borders[k].intersection(ray)) for k in tree.query(ray, predicate="intersects") if high[k] < 4.5]
                side.append(min(hit) if hit else np.nan)
            if np.isnan(side).any():
                skipped["không có mép trong 25 m"] += 1; continue
            section = LineString([o + n * side[0], o - n * side[1]])
            if len(line_tree.query(section, predicate="intersects")) > 1:
                skipped["hai đường nhập làn"] += 1; continue
            if sum(side) > 1.25 * e["width"] and crossing.query(c, predicate="dwithin", distance=30).size:
                # Bo góc rộng của giao lộ cách dưới 30 m, không còn là hai mép của riêng con đường này. Liệt kê để soi lại.
                skipped["loe vào giao lộ"] += 1
                wide.append([w.tags.get("name", ""), round(sum(side), 1), e["width"], round(abs(side[0] - side[1]) / 2, 2), *o.round().tolist()]); continue
            rows.append((abs(side[0] - side[1]) / 2, w.tags.get("name", "(không tên)"), sum(side), *o.round(1).tolist()))
    off = np.array([r[0] for r in rows])
    bad = defaultdict(list)
    for r in rows:
        if r[0] > LIMIT:
            bad[r[1]].append(r)
    return dict(sections=len(rows), skipped=dict(skipped), wide_sections=wide, median=round(float(np.median(off)), 3), p95=round(float(np.percentile(off, 95)), 3),
                max=round(float(off.max()), 3), over_limit=int((off > LIMIT).sum()),
                over_list={k: dict(count=len(v), worst=round(max(x[0] for x in v), 2), at=max(v)[3:]) for k, v in bad.items()})


def footprint(tri, around, reach):
    """Hình chiếu bằng của phần lưới quanh một điểm."""
    c = tri[..., :2].mean(axis=1)
    t = tri[np.hypot(*(c - around).T) < reach]
    size = 0.5 * np.abs(cross(t[:, 1, :2] - t[:, 0, :2], t[:, 2, :2] - t[:, 0, :2]))
    return unary_union(shapely.polygons(t[size > 1e-4][..., :2]))


def microsoft():
    shapes = []
    for line in (RAW / "microsoft_buildings.geojsonl").read_text(encoding="utf-8").splitlines():
        g = shapely.geometry.shape(json.loads(line)["geometry"])
        shapes.append(shapely.transform(g, lambda c: np.column_stack(to_local(c[:, 0], c[:, 1]))).buffer(0))
    return shapes


def check_landmarks(osm, road, graph):
    # Đo trên hình người chơi thấy (tools/map/monuments.py), không phải khối va chạm.
    building = load("building"); seen = {n: load(f"{n}_gan") for n in ("rua", "huc", "ngoc_son", "but", "buu_dien", "plaza", "nha_hat")}
    reference = microsoft()
    ref_tree = STRtree(reference)
    items = [("Tháp Rùa", 178995269, seen["rua"], 6), ("Đền Ngọc Sơn", 178995262, seen["ngoc_son"], 18), ("Tháp Bút (gò)", 1580455261, seen["but"], 8),
             ("Nhà hát Lớn", 37933050, seen["nha_hat"], 60), ("Tràng Tiền Plaza", 1582903212, seen["plaza"], 75), ("Tháp Hòa Phong", 1219991538, building, 6),
             ("Bưu điện Hà Nội", 704153620, np.concatenate([building, seen["buu_dien"]]), 80), ("Ngân hàng Nhà nước", 170207454, building, 80)]
    geod, home = Geod(ellps="WGS84"), to_lonlat(0.0, 0.0)
    rows = []

    def row(name, game, truth, note, other=None):
        lon, lat = to_lonlat(*game)
        # Khoảng cách trắc địa tới gốc so với khoảng cách trong game: kiểm tra tỉ lệ 1:1 và hướng, không qua phép chiếu.
        az, _, real = geod.inv(home[0], home[1], *truth_lonlat(truth))
        rows.append(dict(name=name, game=[round(game[0], 2), round(-game[1], 2)], lat=round(float(lat), 6), lon=round(float(lon), 6),
                         error=round(float(np.hypot(game[0] - truth[0], game[1] - truth[1])), 2),
                         scale_error=round(float(abs(np.hypot(*game) - real)), 2), independent=other, note=note))

    def truth_lonlat(p):
        lon, lat = to_lonlat(*p)
        return float(lon), float(lat)

    for name, way, mesh, reach in items:
        poly = osm.polygon(osm.ways[way])
        c = np.array(poly.centroid.coords[0])
        shape = footprint(mesh, c, reach)
        # Bỏ phần không thuộc footprint: nhà liền kề, bậc thềm, mái đua.
        # Bưu điện chỉ có hình mới ở khối góc (mái đua 0,5 m, bậc thềm): tính cả phần đua ra thì trọng tâm lệch giả 1,7 m.
        shape = shape.intersection(poly.buffer(0.2 if name.startswith("Bưu điện") else 1.5))
        assert shape.area > 0.97 * poly.area, f"{name}: hình chỉ phủ {shape.area / poly.area:.0%} mặt bằng"
        got = shape.centroid
        best = max(((reference[k].intersection(poly).area / reference[k].union(poly).area, k) for k in ref_tree.query(poly, predicate="intersects")), default=(0, None))
        other = round(float(reference[best[1]].centroid.distance(poly.centroid)), 2) if best[0] > 0.4 else None
        row(name, (got.x, got.y), c, "tâm footprint", other)
    bridge = osm.ways[9566542]
    c = bridge.xy.mean(axis=0)
    got = footprint(seen["huc"], c, 26).buffer(0).difference(osm.polygon(osm.ways[1580455261]).buffer(1)).centroid
    row("Cầu Thê Húc", (got.x, got.y), c, "giữa cầu")
    # Giao lộ Đinh Tiên Hoàng, Hàng Khay, Tràng Tiền, Hàng Bài: nút trong đồ thị đường so với nút OSM gốc.
    node = np.array(osm.nodes[75617751])
    nodes = np.array(graph["nodes"]) * [1, -1]
    got = nodes[np.hypot(*(nodes - node).T).argmin()]
    row("Ngã tư Hàng Khay - Đinh Tiên Hoàng", tuple(got), node, "nút giao")

    # Đối chiếu độc lập trên diện rộng: footprint Microsoft vẽ từ ảnh vệ tinh, không từ OSM.
    pairs = []
    for w in osm.ways.values():
        if "building" not in w.tags or (p := osm.polygon(w)) is None or p.area < 150:
            continue
        for k in ref_tree.query(p, predicate="intersects"):
            r = reference[k]
            if r.intersection(p).area / r.union(p).area > 0.7:
                pairs.append((p.centroid.x - r.centroid.x, p.centroid.y - r.centroid.y))
    pairs = np.array(pairs)
    return rows, dict(matched=len(pairs), median_shift=[round(float(v), 2) for v in np.median(pairs, axis=0)], median_distance=round(float(np.median(np.hypot(*pairs.T))), 2), p90_distance=round(float(np.percentile(np.hypot(*pairs.T), 90)), 2))


def main() -> int:
    osm, area = load_osm(), region()
    graph = json.loads((PUBLIC / "roads.json").read_text(encoding="utf-8"))
    road, side, ground, water, bridge = (load(n) for n in ("road", "sidewalk", "ground", "water", "bridge"))
    flat = lambda t: np.abs(cross(t[:, 1, :2] - t[:, 0, :2], t[:, 2, :2] - t[:, 0, :2])) > 1e-9
    # Mặt cầu nằm trên một lớp riêng phía trên mặt đất.
    top = [t[flat(t)] for t in (road, side, ground, water)]
    deck_zone = [g for g in json.loads((ROOT / "data/geojson/surfaces.geojson").read_text(encoding="utf-8"))["features"] if g["properties"]["layer"] == "bridge_deck"]
    deck = unary_union([shapely.transform(shapely.geometry.shape(g["geometry"]), lambda c: np.column_stack(to_local(c[:, 0], c[:, 1]))) for g in deck_zone])
    c = road.mean(axis=1)
    on_deck = shapely.contains_xy(deck.buffer(0.01), c[:, :2]) & (c[:, 2] > 0.5)
    ground_level = np.concatenate([road[~on_deck & flat(road)], *top[1:]])
    walls = np.concatenate([side[~flat(side)], bridge])
    report = {}
    holes, spare, where = check_holes(ground_level, walls, area)
    report["holes"] = dict(open_edges=holes, area_difference_m2=round(spare, 3), examples=where, triangles=len(ground_level))
    report["drive"] = check_drive(road[flat(road)], graph)
    report["centerline"] = check_centerlines(osm, road[flat(road)], graph)
    report["landmarks"], report["independent"] = check_landmarks(osm, road, graph)
    (ROOT / "artifacts").mkdir(exist_ok=True)
    (ROOT / "artifacts" / "gd1-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=1))
    ok = (holes == 0 and abs(spare) < 1 and report["drive"]["missing"] == 0 and report["drive"]["max_jump_mm"] < 30
          and report["centerline"]["max"] <= LIMIT and all(r["error"] <= LIMIT for r in report["landmarks"]))
    print("ĐẠT" if ok else "CHƯA ĐẠT")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
