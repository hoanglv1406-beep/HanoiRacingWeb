"""Tuyến đua khép kín quanh Hồ Gươm: lập tuyến, đo lòng đường mỗi 1 m trên GLB thật, ghi file cho GĐ2 và GĐ3.

Vào: public/map/roads.json, data/build/decoded (GLB giải nén), data/raw/osm.xml.
Ra: public/map/race_loop.json, data/geojson/race_loop.geojson, artifacts/race-loop-report.json.
Thoát mã 1 nếu tuyến đứt, có vật lấn đường, hẹp đột ngột, hoặc có bậc.
"""
from __future__ import annotations

import heapq
import json
import sys
from collections import defaultdict

import numpy as np
import shapely
from scipy.ndimage import gaussian_filter1d
from shapely import LineString, Point, Polygon, STRtree, unary_union

from common import GEOJSON, PUBLIC, ROOT, load_osm, to_local, to_lonlat
from build import collect_buildings
from roads import mapped_surface
from verify import cross, edges_of, load, ray_heights

STREETS = ("Phố Đinh Tiên Hoàng", "Phố Hàng Khay", "Phố Lê Thái Tổ")
# Nút OSM phải đi qua, theo chiều xe chạy (ngược kim đồng hồ): Hàng Khay/Đinh Tiên Hoàng -> Đông Kinh Nghĩa Thục -> Lê Thái Tổ/Hàng Khay.
VIA = (75617751, 1497570445, 6644523689, 75617751)
START = (103.0, -215.0)  # vạch xuất phát: đoạn thẳng 5 làn của Đinh Tiên Hoàng, (đông, bắc)
REACH = 30.0  # tia đo xa nhất; ở miệng giao lộ tia chạy vào phố bên
MIN_WIDTH = 6.0  # hai xe rộng 1,9 m đi song song, còn hở 0,7 m mỗi khe


def find_route(graph, osm) -> list[tuple[int, bool]]:
    """Danh sách (chỉ số cạnh, đi xuôi?) khép kín, chỉ dùng ba phố và đúng chiều xe chạy."""
    links = defaultdict(list)
    for i, e in enumerate(graph["edges"]):
        if e["name"] not in STREETS:
            continue
        p = np.array(e["points"])
        # Ưu tiên lòng đường chính, không rẽ vào làn phụ 1 làn chạy song song.
        cost = float(np.hypot(*np.diff(p[:, [0, 2]], axis=0).T).sum()) * (1.5 if e["lanes"] == 1 else 1.0)
        links[e["from"]].append((e["to"], cost, i, True))
        if not e["oneway"]:
            links[e["to"]].append((e["from"], cost, i, False))
    nodes = np.array(graph["nodes"])
    index = lambda ref: int(np.hypot(*(nodes - np.array(osm.nodes[ref]) * [1, -1]).T).argmin())
    route = []
    for a, b in zip(VIA[:-1], VIA[1:]):
        start, goal, best, queue = index(a), index(b), {index(a): 0.0}, [(0.0, index(a), [])]
        while queue:
            cost, node, path = heapq.heappop(queue)
            if node == goal and path:
                route += path
                break
            for to, length, i, forward in links[node]:
                if cost + length < best.get(to, 1e9):
                    best[to] = cost + length
                    heapq.heappush(queue, (cost + length, to, path + [(i, forward)]))
        else:
            raise ValueError(f"Tuyến đứt giữa nút {a} và {b} (từ {start} tới {goal})")
    return route


def radius_of(center):
    step = np.roll(center, -4, axis=0) - center
    turn = np.arctan2(step[:, 1], step[:, 0])
    bend = np.abs(np.angle(np.exp(1j * (np.roll(turn, -4) - turn)))) / 4
    return 1 / np.maximum(gaussian_filter1d(np.roll(bend, 4), 2, mode="wrap"), 1e-4)


def pinches_of(side, nominal, reach=40):
    """Chỗ mép đường thụt vào hơn 0,5 m trong 3 m, so với mép quen thuộc quanh đó.
    Mép vừa hiện lại sau miệng phố bên không tính, vì nó chỉ trở về vị trí cũ."""
    n, found = len(side), []
    for k, name in enumerate(("trái", "phải")):
        d = side[:, k]
        around = np.stack([np.roll(d, j) for j in range(-reach, reach + 1)])
        around = np.where(around < 0.75 * nominal, around, np.nan)  # bỏ các tia lọt vào miệng phố bên
        usual = np.nanmedian(around, axis=0)
        capped = np.minimum(d, usual)
        drop = np.max([np.roll(capped, j) for j in (1, 2, 3)], axis=0) - capped
        for i, length in runs(drop > 0.5):
            ahead = np.take(d, range(i, i + length + 10), mode="wrap")
            after_mouth = (np.take(d, range(i - 8, i), mode="wrap") > np.take(nominal, range(i - 8, i), mode="wrap") * 0.75).any()
            if after_mouth and np.min(ahead) > np.min(ahead[-4:]) - 0.4:
                continue  # góc bo của phố bên: mép vào tới chỗ cũ rồi đứng yên, không lồi ra rồi thụt lại
            found.append(dict(s=i, side=name, drop=round(float(np.take(drop, range(i, i + length), mode="wrap").max()), 2)))
    return found


def stations(graph, route):
    """Điểm cách nhau 1 m trên đường khép kín đã làm mượt, kèm cạnh đồ thị của từng điểm."""
    xy, owner = [], []
    for i, forward in route:
        p = np.array(graph["edges"][i]["points"])[:: 1 if forward else -1]
        xy.append(np.column_stack([p[:-1, 0], -p[:-1, 2]])); owner += [i] * (len(p) - 1)
    raw = np.concatenate(xy)
    ring = np.vstack([raw, raw[:1]])
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(ring, axis=0).T))])
    count = int(round(s[-1]))
    at = np.arange(count) * s[-1] / count
    dense = np.column_stack([np.interp(at, s, ring[:, k]) for k in (0, 1)])
    # Tim đường OSM gấp khúc ở nút; xe cần đường cong liên tục.
    smooth, soft = (gaussian_filter1d(dense, k, axis=0, mode="wrap") for k in (4.0, 12.0))
    # Góc phố gần vuông: ôm cua rộng hơn qua lòng giao lộ thay vì bẻ góc tại nút.
    corner = np.clip(gaussian_filter1d((radius_of(smooth) < 18).astype(float), 8, mode="wrap") * 2.5, 0, 1)[:, None]
    smooth = gaussian_filter1d(smooth * (1 - corner) + soft * corner, 3.0, axis=0, mode="wrap")
    edge = np.array(owner)[np.clip(np.searchsorted(s, at, side="right") - 1, 0, len(owner) - 1)]
    # Làm mềm góc cua khiến điểm dồn lại, nên chia đều lần nữa.
    ring = np.vstack([smooth, smooth[:1]])
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(ring, axis=0).T))])
    count = int(round(s[-1])); at = np.arange(count) * s[-1] / count
    even = np.column_stack([np.interp(at, s, ring[:, k]) for k in (0, 1)])
    edge = edge[np.round(np.interp(at, s, np.arange(len(ring)))).astype(int) % len(edge)]
    shift = int(np.hypot(*(even - np.array(START)).T).argmin())
    return np.roll(even, -shift, axis=0), np.roll(edge, -shift)


def road_borders(road):
    """Mép lòng đường: cạnh chỉ thuộc một tam giác mặt đường. Bỏ mặt cầu vượt."""
    size = np.abs(cross(road[:, 1, :2] - road[:, 0, :2], road[:, 2, :2] - road[:, 0, :2]))
    keys, p, q = edges_of(road[size > 1e-9])
    _, inverse, count = np.unique(keys, axis=0, return_inverse=True, return_counts=True)
    rim = count[inverse.reshape(-1)] == 1
    return np.stack([p[rim][:, :2], q[rim][:, :2]], axis=1)


def solids(center):
    """Hình chiếu của nhà, công trình, trụ cầu quanh tuyến."""
    corridor = LineString(np.vstack([center, center[:1]])).buffer(35)
    shapely.prepare(corridor)
    out = {}
    for name in ("building", "landmark"):
        t = load(name)[..., :2]
        size = np.abs(cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]))
        t = t[size > 1e-4]
        t = t[shapely.contains_xy(corridor, t.mean(axis=1))]
        out[name] = unary_union(shapely.polygons(t)).buffer(0)
    return out


def measure(center, borders):
    ahead = np.roll(center, -2, axis=0) - np.roll(center, 2, axis=0)
    ahead /= np.hypot(*ahead.T)[:, None]
    normal = np.column_stack([-ahead[:, 1], ahead[:, 0]])  # bên trái
    lines = shapely.linestrings(borders)
    tree = STRtree(lines)
    side, hits = np.full((len(center), 2), REACH), np.full((len(center), 2, 2), np.nan)
    for k, sign in enumerate((1, -1)):
        rays = shapely.linestrings(np.stack([center, center + sign * normal * REACH], axis=1))
        ri, li = tree.query(rays, predicate="intersects")
        cut = shapely.intersection(rays[ri], lines[li])
        distance = shapely.distance(shapely.points(center[ri]), cut)
        for r, d in zip(ri, distance):
            side[r, k] = min(side[r, k], d)
        closed = side[:, k] < REACH
        hits[closed, k] = (center + sign * normal * side[:, [k]])[closed]
    free = shapely.distance(shapely.points(center), lines[tree.nearest(shapely.points(center))])
    return side, hits, free, normal


def runs(mask):
    """Các đoạn liên tiếp True trên vòng kín: [(bắt đầu, độ dài)]."""
    n = len(mask)
    if mask.all():
        return [(0, n)]
    base = int(np.flatnonzero(~mask)[0]) if mask.any() else 0
    out, i = [], 0
    while i < n:
        if mask[(base + i) % n]:
            j = i
            while j < n and mask[(base + j) % n]:
                j += 1
            out.append(((base + i) % n, j - i)); i = j
        else:
            i += 1
    return out


def main() -> int:
    osm = load_osm()
    graph = json.loads((PUBLIC / "roads.json").read_text(encoding="utf-8"))
    route = find_route(graph, osm)
    center, edge = stations(graph, route)
    n = len(center)
    info = [graph["edges"][i] for i in edge]
    street = [e["name"] for e in info]
    road = load("road")
    side, hits, free, normal = measure(center, road_borders(road))
    width = side.sum(axis=1)

    # Miệng giao lộ: ít nhất một bên không có mép trong tầm, hoặc rộng vọt lên do phố bên mở vào.
    nominal = np.array([e["width"] for e in info])
    mouth = (side >= REACH).any(axis=1) | (width > 1.35 * nominal)

    # Mép nào nằm đúng trên mép đường OSM vẽ, mép nào do ta ước lượng.
    mapped = mapped_surface(osm)
    off = np.zeros((n, 2))
    for k in (0, 1):
        ok = np.isfinite(hits[:, k, 0])
        off[ok, k] = shapely.distance(mapped.boundary, shapely.points(hits[ok, k]))
    guessed = (off > 0.3) & np.isfinite(hits[..., 0])

    # Chỗ thụt vào mà bên đó vẫn còn rộng hơn nửa đường tiêu chuẩn (quảng trường, ngã tư lớn) chỉ ghi lại, không tính lỗi.
    notches = [dict(p, width=round(float(width[p["s"]]), 2)) for p in pinches_of(side, nominal)]
    # Mép trùng mép OSM thì đó là hình dạng thật của góc phố: ghi lại. Mép do ta dựng mà thụt vào mới là lỗi.
    pinch = []
    for p in notches:
        k = 0 if p["side"] == "trái" else 1
        p["on_osm_kerb"] = bool(np.take(off[:, k], range(p["s"], p["s"] + 4), mode="wrap").max() <= 0.3)
        if not p["on_osm_kerb"] and np.take(side[:, k] - nominal / 2, range(p["s"], p["s"] + 4), mode="wrap").min() < 0:
            pinch.append(p)

    solid = solids(center)
    corridor = unary_union([Polygon([center[i] + normal[i] * min(side[i, 0], nominal[i]), center[(i + 1) % n] + normal[(i + 1) % n] * min(side[(i + 1) % n, 0], nominal[i]),
                                     center[(i + 1) % n] - normal[(i + 1) % n] * min(side[(i + 1) % n, 1], nominal[i]), center[i] - normal[i] * min(side[i, 1], nominal[i])]).buffer(0) for i in range(n)])
    intrusions = [dict(kind=name, area=round(float(g.area), 2), s=int(np.hypot(*(center - np.array(g.centroid.coords[0])).T).argmin()))
                  for name, shape in solid.items() for g in shapely.get_parts(shape.intersection(corridor)) if g.area > 0.05]
    # Nhà mà footprint gốc đè lên lòng đường: bản dựng đã cắt bớt, nhưng vị trí đáng ngờ nên ghi ra.
    trimmed = []
    for name, p, _, _ in collect_buildings(osm):
        inside = p.intersection(corridor)
        if inside.area > 0.3:
            trimmed.append(dict(name=name, area=round(float(inside.area), 1), depth=round(float(shapely.hausdorff_distance(inside, inside.intersection(corridor.boundary))), 2) if inside.intersects(corridor.boundary) else None,
                                s=int(np.hypot(*(center - np.array(inside.centroid.coords[0])).T).argmin())))
    walls = {name: float(shapely.distance(shapely.points(center), shape).min()) for name, shape in solid.items() if not shape.is_empty}

    flat = road[np.abs(cross(road[:, 1, :2] - road[:, 0, :2], road[:, 2, :2] - road[:, 0, :2])) > 1e-9]
    near = np.full(n, 0.5)
    tree = STRtree(shapely.polygons(flat[..., :2]))
    y = ray_heights(flat, tree, center, near)
    lanes3 = [ray_heights(flat, tree, center + normal * o, near) for o in (-2.0, 0.0, 2.0)]
    jump = max(float(np.nanmax(np.abs(np.roll(z, -1) - 2 * z + np.roll(z, 1)))) for z in lanes3)
    lost = int(sum(np.isnan(z).sum() for z in lanes3))

    radius = radius_of(center)

    lon, lat = to_lonlat(center[:, 0], center[:, 1])
    where = lambda i: dict(s=int(i), street=street[i], lat=round(float(lat[i]), 6), lon=round(float(lon[i]), 6), x=round(float(center[i, 0]), 1), z=round(float(-center[i, 1]), 1))
    by_street = {}
    for name in STREETS:
        m = np.array([v == name for v in street])
        i = int(np.flatnonzero(m)[width[m].argmin()])
        by_street[name] = dict(length=int(m.sum()), min=round(float(width[m].min()), 2), median=round(float(np.median(width[m & ~mouth])), 2), at=where(i))
    narrow = int(width.argmin())
    guess = []
    for i, length in runs(guessed.any(axis=1)):
        seg = [(i + j) % n for j in range(length)]
        sides = [t for k, t in enumerate(("trái", "phải")) if guessed[seg, k].any()]
        guess.append(dict(start=i, length=length, street=street[i], sides=sides, max_off=round(float(off[seg][guessed[seg]].max()), 2), at=where(i)))
    report = dict(length=n, edges=len(route), missing_surface=lost, max_jump_mm=round(jump * 1000, 1), narrowest=dict(width=round(float(width[narrow]), 2), **where(narrow)),
                  clearance_min=dict(value=round(float(free.min()), 2), **where(int(free.argmin()))), by_street=by_street, mouth_stations=int(mouth.sum()),
                  pinches=pinch, notches=notches, trimmed_buildings=trimmed, intrusions=intrusions, nearest_wall={k: round(v, 2) for k, v in walls.items()}, guessed=guess, guessed_m=int(guessed.any(axis=1).sum()),
                  tightest_radius=dict(value=round(float(radius.min()), 1), **where(int(radius.argmin()))))
    (ROOT / "artifacts").mkdir(exist_ok=True)
    (ROOT / "artifacts" / "race-loop-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

    rows = np.round(np.column_stack([center[:, 0], y, -center[:, 1], np.minimum(side, REACH)]), 2).tolist()
    sections, first = [], 0
    for i in range(1, n + 1):
        if i == n or edge[i] != edge[first]:
            e = info[first]
            sections.append(dict(start=first, end=i, edge=int(edge[first]), name=e["name"], lanes=e["lanes"], oneway=e["oneway"], speed=e["speed"]))
            first = i
    data = dict(name="Vòng Hồ Gươm", closed=True, spacing=1, length=n, columns=["x", "y", "z", "left", "right"], reach=REACH,
                guessed=[[g["start"], g["length"]] for g in guess], sections=sections, points=rows)
    (PUBLIC / "race_loop.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
    ring = np.round(np.column_stack([np.append(lon, lon[0]), np.append(lat, lat[0])]), 7).tolist()
    feature = {"type": "Feature", "properties": {"name": data["name"], "length": n, "direction": "nguoc kim dong ho"}, "geometry": {"type": "LineString", "coordinates": ring}}
    (GEOJSON / "race_loop.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": [feature]}, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")

    ok = lost == 0 and jump < 0.03 and not pinch and not intrusions and width.min() >= MIN_WIDTH
    print(json.dumps(report, ensure_ascii=False, indent=1) if "-v" in sys.argv else f"Tuyến đua {n} m, hẹp nhất {width.min():.2f} m tại s={narrow} ({street[narrow]})")
    print("TUYẾN ĐẠT" if ok else "TUYẾN CHƯA ĐẠT")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
