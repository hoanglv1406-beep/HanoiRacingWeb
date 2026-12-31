"""Lớp trang trí: bó vỉa, kè hồ, chi tiết mặt đường, cây, cột đèn, ghế, bồn hoa -> public/map/dress.json, và cột va chạm trong colliders.json.

Không đụng tới đường, nhà, tuyến đua. Cao độ đo trên chính lưới GLB đã xuất nên mọi thứ nằm đúng mặt đất.
Cây, ghế, bồn hoa có trong OpenStreetMap thì dùng đúng vị trí; phần còn lại rải theo quy tắc bên dưới, ghi trong DATA_GAPS.md.
"""
from __future__ import annotations

import json
import sys
from collections import Counter, defaultdict

import numpy as np
import shapely
import shapely.ops
from shapely import LineString, Point, Polygon, STRtree, unary_union

from colliders import load as load_layer
from common import PUBLIC, ROOT, TILE, load_osm, region
from verify import load as load_mesh, ray_heights

RNG = np.random.default_rng(2024)
KERB_POINT = 5.0  # đỉnh bó vỉa cách nhau tối đa
# Quy tắc rải cây theo loại phố: cách nhau bao nhiêu mét. Phố cổ hẹp và ngõ không trồng thêm.
STREET_TREES = {"primary": 9.0, "secondary": 9.0, "tertiary": 9.5, "residential": 13.0}
BIG = 10.5  # cây cao từ chừng này (m) mới tính là thân lớn, có va chạm
RACE_GAP = 1.8  # thân cây cách mép đường đua: xe AI lùi ra khỏi rào không vướng đuôi
# Cây thấp trên đảo Tháp Rùa: [lệch đông, lệch bắc, cao, loại], mét, so với tâm tháp.
ISLAND_TREES = [(-6.4, 4.6, 2.6, 2), (-7.6, -1.5, 1.7, 0), (5.6, 6.8, 3.1, 0), (7.2, -3.8, 1.9, 2), (-3.2, -8.0, 1.5, 2), (2.4, 9.2, 2.2, 1), (-5.2, 8.4, 1.6, 0)]
LAMP_EVERY, LAKE_LAMP_EVERY, BENCH_EVERY = 30.0, 26.0, 24.0
CELLS = {"manhole": 0, "drain": 1, "patch": (2, 3), "oil": (4, 5), "crack": 6, "web": 7, "skid": 8, "track": 9, "dirt": 10}


class Ground:
    """Cao độ trên lưới thật."""
    def __init__(self, *names):
        self.tri = np.concatenate([load_mesh(n) for n in names])
        n = np.cross(self.tri[:, 1] - self.tri[:, 0], self.tri[:, 2] - self.tri[:, 0])
        self.tri = self.tri[np.abs(n[:, 2]) > 1e-6]  # bỏ vách đứng
        self.tree = STRtree(shapely.polygons(self.tri[..., :2]))

    def at(self, xy):
        xy = np.asarray(xy, float).reshape(-1, 2)
        return ray_heights(self.tri, self.tree, xy, np.zeros(len(xy)))


class Region:
    """Hỏi "cách vùng này dưới d mét không" thật nhanh."""
    def __init__(self, geometry):
        self.geometry = geometry; shapely.prepare(geometry)
        self.parts = STRtree(shapely.get_parts(geometry))

    def near(self, x, y, d):
        return bool(shapely.dwithin(self.geometry, shapely.points(x, y), d))

    def distance(self, x, y):
        p = Point(x, y)
        return float(shapely.distance(self.parts.geometries[self.parts.nearest(p)], p))


def tile_key(x, y):
    return f"{int(np.floor(x / TILE))},{int(np.floor(-y / TILE))}"


def cm(values):
    return [int(round(float(v) * 100)) for v in np.ravel(values)]


def rings(geometry):
    for p in shapely.get_parts(geometry):
        if p.geom_type == "Polygon":
            p = shapely.geometry.polygon.orient(p)
            yield from (p.exterior, *p.interiors)


def edges(geometry, step):
    """Các đoạn biên (điểm đầu, điểm cuối), vùng nằm bên trái chiều đi."""
    for ring in rings(geometry):
        xy = shapely.get_coordinates(shapely.segmentize(ring, step))
        yield xy


def kerbs(road, raised, low, tiles, name, keep=None):
    """Đường viền nối liền, chia theo ô. Bên phải chiều đi là phía cao."""
    total = 0.0
    for xy in edges(road, KERB_POINT):
        a, b = xy[:-1], xy[1:]
        d = b - a; length = np.hypot(*d.T); out = np.column_stack([d[:, 1], -d[:, 0]]) / np.maximum(length, 1e-9)[:, None]
        mid = (a + b) / 2
        high, floor = raised.at(mid + out * 0.25), low.at(mid - out * 0.25) if low else np.full(len(mid), -9.0)
        good = np.isfinite(high) & (length > 0.02)
        if low:
            good &= np.isfinite(floor) & (high - floor > 0.08) & (high - floor < 0.3)
        if keep is not None:
            good &= keep(mid)
        z = np.column_stack([raised.at(a + out * 0.06), raised.at(b + out * 0.06)])
        z = np.where(np.isfinite(z), z, high[:, None])
        run, where = [], None
        for i in range(len(a)):
            key = tile_key(*mid[i])
            if not good[i] or key != where:
                if len(run) > 1:
                    tiles[where][name].append(cm(run))
                run, where = [], key
            if good[i]:
                if not run:
                    run.append((a[i, 0], z[i, 0], -a[i, 1]))
                run.append((b[i, 0], z[i, 1], -b[i, 1])); total += length[i]
        if len(run) > 1:
            tiles[where][name].append(cm(run))
    return total


def road_details(graph, road, surface, tiles, junctions):
    """Nắp cống, vết vá, dầu, nứt, vệt phanh, vệt bánh: rải ngẫu nhiên theo làn, có nhịp theo loại phố."""
    count = Counter()
    inner = road.buffer(-0.1); shapely.prepare(inner)

    def put(kind, x, y, heading, width, length):
        cell = CELLS[kind]; cell = cell if isinstance(cell, int) else int(RNG.choice(cell))
        f = np.array([np.sin(heading), np.cos(heading)]) * length / 2; s = np.array([np.cos(heading), -np.sin(heading)]) * width / 2
        c = np.array([x, y]); corners = np.array([c - f - s, c - f + s, c + f - s, c + f + s])
        if not shapely.contains_xy(inner, corners).all():
            return
        z = surface.at(corners)
        if not np.isfinite(z).all() or np.ptp(z) > 0.6:
            return
        tiles[tile_key(x, y)]["decals"].append([cell, *cm(np.column_stack([corners[:, 0], z, -corners[:, 1]]))]); count[kind] += 1

    for e in graph["edges"]:
        if e["bridge"] or e["kind"] in ("service", "living_street"):
            continue
        p = np.array(e["points"]); line = LineString(np.column_stack([p[:, 0], -p[:, 2]])); total = line.length
        main = e["kind"] != "residential"; lanes, width = max(e["lanes"], 1), e["width"]
        lane = width / lanes
        def spot(s, side):
            a, b = line.interpolate(max(s - 1, 0)), line.interpolate(min(s + 1, total)); d = np.array([b.x - a.x, b.y - a.y]); d /= max(np.hypot(*d), 1e-9)
            c = line.interpolate(s); return c.x + d[1] * side, c.y - d[0] * side, float(np.arctan2(d[0], d[1]))
        def scatter(kind, per100, size, shift, turn=0.0):
            for s in RNG.uniform(0, total, RNG.poisson(total * lanes * per100 / 100)):
                i = RNG.integers(lanes); x, y, h = spot(s, (i + 0.5) * lane - width / 2 + shift()); w, l = size(); put(kind, x, y, h + RNG.normal(0, turn) if turn else h, w, l)
        u = RNG.uniform
        scatter("patch", 0.9, lambda: (u(0.9, 2.2), u(1.4, 5.5)), lambda: u(-0.5, 0.5), 0.02)
        scatter("patch", 0.18, lambda: (u(0.5, 0.8), u(7, 14)), lambda: u(-1, 1), 0.01)  # rãnh chôn ống
        scatter("manhole", 0.75, lambda: (0.86, 0.86), lambda: u(-0.7, 0.7), 1.0)
        scatter("oil", 1.1 if main else 0.5, lambda: (u(0.5, 1.3), u(0.6, 1.9)), lambda: RNG.normal(0, 0.18), 0.4)
        scatter("crack", 0.8, lambda: (u(0.8, 1.6), u(2.5, 5)), lambda: u(-1.2, 1.2), 0.15)
        scatter("web", 0.4, lambda: (u(1.0, 2.0), u(1.2, 2.4)), lambda: u(-1, 1), 0.8)
        if main:
            scatter("skid", 0.22, lambda: (1.75, u(6, 13)), lambda: u(-0.3, 0.3), 0.03)
            for i in range(lanes):
                for s in np.arange(4, total - 3, 7.0):
                    x, y, h = spot(s, (i + 0.5) * lane - width / 2); put("track", x, y, h, 2.9, 10.5)
            near = junctions.query(line, predicate="dwithin", distance=1)
            if len(near) and total > 25:  # xe chờ đèn nhỏ dầu, phanh gấp trước giao lộ
                for i in range(lanes):
                    for s in total - u(4, 16, 2):
                        x, y, h = spot(s, (i + 0.5) * lane - width / 2); put("oil", x, y, h, u(0.6, 1.1), u(1.2, 2.4))
    # Hố thu nước sát bó vỉa, 28 m một cái, và đất bụi dồn mép đường.
    for xy in edges(road, 400):
        line = LineString(xy)
        for s in np.arange(9, line.length, 14.0):
            a, b = line.interpolate(s - 0.5), line.interpolate(s + 0.5); d = np.array([b.x - a.x, b.y - a.y]); d /= max(np.hypot(*d), 1e-9)
            left = np.array([-d[1], d[0]]); h = float(np.arctan2(-d[0], -d[1]))
            if int(s // 14) % 2 == 0:
                c = np.array([line.interpolate(s).x, line.interpolate(s).y]) + left * 0.36; put("drain", *c, float(np.arctan2(left[0], left[1])), 0.8, 0.46)
            elif RNG.random() < 0.7:
                w = u(0.5, 1.0); c = np.array([line.interpolate(s).x, line.interpolate(s).y]) + left * (w / 2 + 0.11); put("dirt", *c, h + np.pi, w, u(3, 8))
    return count


class Planter:
    """Đặt vật xuống đất nếu chỗ đó còn trống."""
    def __init__(self, ground, road, solid, water, sights, race):
        self.ground, self.road, self.solid, self.water, self.sights, self.race = ground, road, solid, water, sights, race
        self.cells, self.why = defaultdict(list), Counter()

    def crowded(self, x, y, gap):
        i, j, reach = int(x // 5), int(y // 5), int(gap // 5) + 1
        return any((px - x) ** 2 + (py - y) ** 2 < gap * gap for a in range(i - reach, i + reach + 1) for b in range(j - reach, j + reach + 1) for px, py in self.cells.get((a, b), ()))

    def free(self, x, y, gap, road=0.7, wall=1.4, race=RACE_GAP, kind="cây"):
        for why, bad in (("quá gần vật khác", lambda: self.crowded(x, y, gap)), ("giữa lòng đường", lambda: self.road.near(x, y, road)), ("sát nhà", lambda: self.solid.near(x, y, wall)),
                         ("dưới nước", lambda: self.water.near(x, y, 0.35)), ("sát đường đua", lambda: self.race.near(x, y, race)), ("che khuất cua", lambda: self.sights.near(x, y, 1.0))):
            if bad():
                self.why[f"{kind}: {why}"] += 1
                return None
        z = float(self.ground.at([(x, y)])[0])
        return z if np.isfinite(z) else None

    def take(self, x, y):
        self.cells[(int(x // 5), int(y // 5))].append((x, y))


def island_shore(island):
    """Đá kè tự nhiên và cỏ nước quanh đảo Tháp Rùa: chỗ dày chỗ thưa, không phải khảo sát. Bộ số ngẫu nhiên riêng để cây chỗ khác không đổi."""
    water_level = json.loads((PUBLIC / "manifest.json").read_text(encoding="utf-8"))["waterLevel"]
    luck, rocks, reeds, edge, s = np.random.default_rng(77), [], [], island.exterior, 0.0
    while s < edge.length:
        a, b = edge.interpolate(s), edge.interpolate((s + 0.5) % edge.length); d = np.array([b.x - a.x, b.y - a.y]); d /= np.hypot(*d); n = np.array([d[1], -d[0]]); n = n if not island.contains(Point(a.x + n[0] * 0.3, a.y + n[1] * 0.3)) else -n
        crowd = 0.5 + 0.5 * np.sin(s * 0.33) + 0.4 * np.sin(s * 0.9 + 2)  # đá mọc từng cụm
        size = luck.uniform(0.22, 0.42) + max(crowd - 0.5, 0) * luck.uniform(0, 0.5); off = luck.uniform(-0.35, 0.3)
        if luck.random() < 0.45 + 0.5 * crowd: rocks.append((a.x + n[0] * off, a.y + n[1] * off, water_level + 0.02 + luck.uniform(-0.1, 0.08), size, luck.uniform(0, 360)))
        for _ in range(3):
            q = np.array([a.x, a.y]) - n * abs(luck.normal(0.25, 0.5)) + d * luck.uniform(-0.4, 0.4)
            if luck.random() < 0.95 - 0.45 * crowd: reeds.append((*q, water_level + 0.08, luck.uniform(0.8, 1.7), 4 + int(luck.integers(4))))
        s += luck.uniform(0.35, 0.8)
    print(f"bờ đảo: {len(rocks)} hòn đá, {len(reeds)} khóm cỏ nước")
    return rocks, reeds


def put_shore(tiles, rocks, reeds):
    for x, y, z, size, kind in reeds: tiles[tile_key(x, y)].setdefault("flowers", []).append([*cm((x, z, -y, size)), kind])
    for x, y, z, size, turn in rocks: tiles[tile_key(x, y)].setdefault("rocks", []).append([*cm((x, z, -y, size)), round(float(turn))])


def island_trees(raised):
    """Vài cây thấp và bụi quanh chân tháp, vị trí ước theo ảnh chụp, không phải khảo sát."""
    return [(-21.2 + dx, -103.2 + dy, float(raised.at([(-21.2 + dx, -103.2 + dy)])[0]), tall, 40.0 * k, 0.0, kind) for k, (dx, dy, tall, kind) in enumerate(ISLAND_TREES)]


def only_island():
    """`dress.py dao`: chỉ dựng lại cây, đá, cỏ trên đảo Tháp Rùa, mọi thứ khác trong dress.json giữ nguyên từng con số."""
    from PIL import Image
    water = unary_union([g for props, g in load_layer("surfaces") if props["layer"] == "water"])
    island = next(Polygon(r) for p in shapely.get_parts(water) for r in p.interiors if Polygon(r).contains(Point(-21.2, -103.2)))
    path = PUBLIC / "dress.json"; data = json.loads(path.read_text(encoding="utf-8")); tiles = data["tiles"]
    for tile in tiles.values():
        tile.pop("rocks", None); near = island.buffer(3)
        if "flowers" in tile: tile["flowers"] = [f for f in tile["flowers"] if f[4] < 4]
        if "trees" in tile: tile["trees"] = [t for t in tile["trees"] if not near.contains(Point(t[0] / 100, -t[2] / 100))]
    for x, y, z, height, heading, lean, kind in island_trees(Ground("sidewalk", "ground")): tiles[tile_key(x, y)]["trees"].append([*cm((x, z, -y, height)), round(float(heading)) % 360, round(float(lean)), kind])
    put_shore(tiles, *island_shore(island)); path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    file = ROOT / "public" / "look" / "lawn.png"; lawn = np.array(Image.open(file).convert("L")); left, top, wide, high = data["lawn"]
    gx, gy = np.meshgrid(np.arange(left, left + wide) + 0.5, -(np.arange(top, top + high) + 0.5)); lawn[shapely.contains_xy(island.buffer(3), gx, gy)] = 0; lawn[shapely.contains_xy(island.buffer(-1.5), gx, gy)] = 255
    Image.fromarray(lawn).convert("1").save(file, optimize=True)


def main():
    layers = defaultdict(list)
    for props, g in load_layer("surfaces"):
        layers[props["layer"]].append(g)
    layer = {k: unary_union(v) for k, v in layers.items()}
    buildings = unary_union([g for _, g in load_layer("buildings")])
    built = load_mesh("landmark"); flat = shapely.polygons(built[..., :2])
    marks = unary_union(shapely.buffer(flat[shapely.area(flat) > 1e-4], 0.6))  # Tháp Rùa, cầu Thê Húc, đền Ngọc Sơn...
    road, water = layer["road"], layer["water"]
    lake = max(shapely.get_parts(water), key=lambda g: g.area if Point(0, 0).distance(g) < 200 else 0)
    drive_area = unary_union([road, layer["ramp"], layer["bridge_deck"]]); drive = Region(drive_area)
    solid = Region(unary_union([buildings, marks]))
    graph = json.loads((PUBLIC / "roads.json").read_text(encoding="utf-8"))
    track = np.array(json.loads((PUBLIC / "race_loop.json").read_text(encoding="utf-8"))["points"]); loop = track[:, [0, 2]] * [1, -1]
    ahead = np.roll(loop, -1, 0) - loop; ahead /= np.hypot(*ahead.T)[:, None]; across = np.column_stack([-ahead[:, 1], ahead[:, 0]])
    race = Region(unary_union([LineString([c + n * min(l, 14), c - n * min(r, 14)]).buffer(0.6, cap_style="flat") for c, n, l, r in zip(loop, across, track[:, 3], track[:, 4])]).buffer(0.01))
    # Tầm nhìn khi đua: từ mỗi điểm trên tuyến phải thấy đường 45 m phía trước.
    sights = unary_union([LineString([loop[i], loop[(i + 45) % len(loop)]]) for i in range(0, len(loop), 3)])
    raised, surface = Ground("sidewalk", "ground"), Ground("road")
    tiles = defaultdict(lambda: defaultdict(list))

    island = next(Polygon(r) for r in lake.interiors if Polygon(r).contains(Point(-21.2, -103.2)))  # đảo Tháp Rùa
    kerb = kerbs(road, raised, surface, tiles, "kerbs")
    bank = kerbs(lake, raised, None, tiles, "banks", keep=lambda mid: (shapely.distance(marks, shapely.points(mid)) > 1) & ~shapely.dwithin(island, shapely.points(mid), 1))
    print(f"bó vỉa {kerb / 1000:.1f} km, kè hồ {bank:.0f} m")

    osm = load_osm()
    degree = Counter(n for e in graph["edges"] if e["kind"] != "service" for n in (e["from"], e["to"]))
    nodes = np.array(graph["nodes"])
    junctions = STRtree([Point(nodes[i][0], -nodes[i][1]) for i, d in degree.items() if d >= 3])
    print("chi tiết mặt đường", dict(road_details(graph, road, surface, tiles, junctions)))

    # ---- cây: [x, z, y, cao, hướng, nghiêng, loại], đơn vị cm và độ
    plan = Planter(raised, drive, solid, Region(water), Region(sights), race)
    shore, green = lake.boundary, layer["grass"].difference(island.buffer(0.1))
    trees, count = [], Counter()

    def tree(x, y, source, gap, height=None, lean=0.0, heading=None, **limits):
        z = plan.free(x, y, gap, **limits)
        if z is None:
            return False
        plan.take(x, y)
        room = solid.distance(x, y)
        by_lake = shapely.distance(shore, Point(x, y)) < 70
        height = height or RNG.uniform(10.5, 15.5) if by_lake else RNG.uniform(8.5, 12.5)
        height = min(height, 5.5 + room * 1.9)  # sát nhà thì tán phải nhỏ
        kind = int(RNG.choice(3, p=[0.45, 0.3, 0.25] if by_lake else [0.3, 0.25, 0.45]))
        trees.append((x, y, z, height, RNG.uniform(0, 360) if heading is None else heading, lean, kind)); count[source] += 1
        return True

    for i, tags in osm.node_tags.items():
        if tags.get("natural") != "tree":
            continue
        x, y = osm.nodes[i]
        d = shapely.distance(shore, Point(x, y))
        lean, heading = 0.0, None
        if d < 5:  # cây sát mép hồ vươn ra mặt nước, như cây thật quanh Hồ Gươm
            q = shapely.get_coordinates(shapely.ops.nearest_points(shore, Point(x, y))[0])[0]
            side = 1 if not lake.contains(Point(x, y)) else -1
            heading, lean = np.degrees(np.arctan2(*(side * (q - [x, y])))), RNG.uniform(5, 17)
        if race.near(x, y, RACE_GAP):  # dịch ra tối đa 1,5 m, nhỏ hơn sai số vị trí của OSM
            near = shapely.get_coordinates(shapely.ops.nearest_points(race.geometry, Point(x, y))[0])[0]; away = np.array([x, y]) - near; size = np.hypot(*away)
            if 0.3 < size: x, y = near + away / size * (RACE_GAP + 0.02)
        tree(x, y, "OSM", 1.6, lean=lean, heading=heading, wall=0.8)
    for w in osm.ways.values():
        if w.tags.get("natural") == "tree_row":
            line = LineString(w.xy)
            for s in np.arange(1, line.length, 7.0):
                p = line.interpolate(s); tree(p.x, p.y, "hàng cây OSM", 4)
    # Vài cây nghiêng hẳn ra mặt hồ, thân ngay sau bờ kè.
    line = LineString(shapely.get_coordinates(lake.exterior))
    for s in np.arange(12, line.length, 34.0):
        s += RNG.uniform(-6, 6); a, b = line.interpolate(max(s - 1, 0)), line.interpolate(s + 1); d = np.array([b.x - a.x, b.y - a.y]); d /= np.hypot(*d)
        n = np.array([d[1], -d[0]]); c = np.array([line.interpolate(s).x, line.interpolate(s).y])
        n = n if not lake.contains(Point(c + n)) else -n
        tree(*(c + n * 1.3), "nghiêng ra hồ", 5.5, height=RNG.uniform(7.5, 11), lean=RNG.uniform(18, 30), heading=np.degrees(np.arctan2(*-n)), wall=3)
    # Dọc phố: giữa vỉa hè, cách bó vỉa 1 m, mỗi loại phố một nhịp.
    pave = unary_union([layer["sidewalk"], layer["path"], green]); shapely.prepare(pave)
    for e in graph["edges"]:
        every = STREET_TREES.get(e["kind"])
        if not every or e["bridge"]:
            continue
        p = np.array(e["points"]); line = LineString(np.column_stack([p[:, 0], -p[:, 2]]))
        for s in np.arange(RNG.uniform(2, every), line.length, every):
            c, ahead = line.interpolate(s), line.interpolate(min(s + 1, line.length)); d = np.array([ahead.x - c.x, ahead.y - c.y])
            if np.hypot(*d) < 0.5 or len(junctions.query(c, predicate="dwithin", distance=14)):
                continue
            d /= np.hypot(*d)
            for side in (1, -1):
                n = np.array([d[1], -d[0]]) * side
                for off in np.arange(e["width"] / 2 - 1, e["width"] / 2 + 9, 0.25):
                    q = np.array([c.x, c.y]) + n * off
                    if not drive.near(*q, 1.0):
                        if shapely.contains_xy(pave, *q) and shapely.contains_xy(pave, *(q + n * 0.6)):
                            tree(*q, "dọc phố", 6.5, wall=1.7)
                        break
    # Trong vườn hoa, công viên: thưa, không chen vào lối đi.
    x0, y0, x1, y1 = green.bounds
    for x, y in RNG.permutation(np.stack(np.meshgrid(np.arange(x0, x1, 7.5), np.arange(y0, y1, 7.5)), -1).reshape(-1, 2)) + RNG.uniform(-3, 3, (1, 2)):
        x, y = x + RNG.uniform(-2.5, 2.5), y + RNG.uniform(-2.5, 2.5)
        if shapely.contains_xy(green, x, y) and shapely.distance(green.boundary, Point(x, y)) > 1.2:
            tree(x, y, "trong vườn hoa", 9.5, road=2.5, wall=2.5)
    print("cây", dict(count), "bỏ", dict(plan.why))

    count["đảo Tháp Rùa"] = len(ISLAND_TREES)
    small = island_trees(raised)

    rocks, reeds = island_shore(island)

    # ---- cột đèn: [x, z, y, hướng, loại]; ghế: [x, z, y, hướng]
    lamps, benches = [], []
    for e in graph["edges"]:
        if e["kind"] not in ("primary", "secondary", "tertiary") or e["bridge"]:
            continue
        p = np.array(e["points"]); line = LineString(np.column_stack([p[:, 0], -p[:, 2]]))
        for k, s in enumerate(np.arange(LAMP_EVERY / 2, line.length, LAMP_EVERY)):
            for nudge in (0, 2, -2, 4):  # vướng cây thì xê dịch
                c, ahead = line.interpolate(s + nudge), line.interpolate(min(s + nudge + 1, line.length)); d = np.array([ahead.x - c.x, ahead.y - c.y])
                if np.hypot(*d) < 0.5: continue
                d /= np.hypot(*d); n = np.array([d[1], -d[0]]) * (1 if k % 2 or e["oneway"] else -1); done = False
                for off in np.arange(e["width"] / 2 - 1, e["width"] / 2 + 6, 0.2):
                    q = np.array([c.x, c.y]) + n * off
                    if not drive.near(*q, 0.55) and not race.near(*q, RACE_GAP):
                        z = plan.free(*q, 1.8, road=0.5, wall=0.5, kind="đèn")
                        if z is not None and shapely.contains_xy(pave, *q): plan.take(*q); lamps.append((*q, z, np.degrees(np.arctan2(*-n)), 0)); done = True
                        break
                if done: break
    line = LineString(shapely.get_coordinates(lake.exterior))
    def along(s, off):
        a, b = line.interpolate(max(s - 1, 0)), line.interpolate(min(s + 1, line.length)); d = np.array([b.x - a.x, b.y - a.y]); d /= np.hypot(*d)
        c = np.array([line.interpolate(s).x, line.interpolate(s).y]); n = np.array([d[1], -d[0]]); n = n if not lake.contains(Point(c + n)) else -n
        return c + n * off, np.degrees(np.arctan2(*-n))
    for s in np.arange(6, line.length, LAKE_LAMP_EVERY):
        q, face = along(s, 1.0)
        z = plan.free(*q, 1.6, wall=1, kind="đèn")
        if z is not None: plan.take(*q); lamps.append((*q, z, face, 1))
    for i, tags in osm.node_tags.items():
        if tags.get("amenity") == "bench":
            x, y = osm.nodes[i]; z = plan.free(x, y, 0.8, wall=0.3, kind="ghế")
            if z is not None:
                q = shapely.get_coordinates(shapely.ops.nearest_points(shore, Point(x, y))[0])[0]
                plan.take(x, y); benches.append((x, y, z, np.degrees(np.arctan2(*(q - [x, y])))))
    real = len(benches)
    for s in np.arange(15, line.length, BENCH_EVERY):
        for nudge in (0, 3, -3):
            q, face = along(s + nudge, 3.0)
            z = plan.free(*q, 1.5, road=1.5, wall=1.2, kind="ghế")
            if z is not None: plan.take(*q); benches.append((*q, z, face)); break
    print(f"đèn {len(lamps)}, ghế {len(benches)} (OSM {real})")

    # ---- bồn hoa: đa giác thật trong OSM, và luống hẹp giữa thảm cỏ quanh hồ. Khóm hoa: [x, z, y, cỡ, màu]
    beds = [p for w in osm.ways.values() if w.tags.get("landuse") == "flowerbed" and (p := osm.polygon(w)) is not None]
    real = len(beds)
    for g in shapely.get_parts(green):
        if g.geom_type != "Polygon" or shapely.distance(shore, g) > 60 or g.area < 90: continue
        ring = LineString(shapely.get_coordinates(g.buffer(-1.1).exterior)) if g.buffer(-1.1).geom_type == "Polygon" and not g.buffer(-1.1).is_empty else None
        if ring is None: continue
        for s in np.arange(RNG.uniform(3, 9), ring.length - 5, 19):
            bed = shapely.ops.substring(ring, s, s + 4.6).buffer(0.55, cap_style="round")
            if g.buffer(-0.3).contains(bed): beds.append(bed)
    flowers = []
    for k, bed in enumerate(beds):
        if shapely.distance(drive_area, bed) < 0.6: bed = bed.difference(drive_area.buffer(0.8))
        if bed.is_empty: continue
        kerbs(bed, raised, None, tiles, "beds")
        x0, y0, x1, y1 = bed.bounds; inner = bed.buffer(-0.12)
        for x, y in np.stack(np.meshgrid(np.arange(x0, x1, 0.55), np.arange(y0, y1, 0.55)), -1).reshape(-1, 2) + RNG.uniform(-0.12, 0.12, 2):
            if not shapely.contains_xy(inner, x, y): continue
            z = float(raised.at([(x, y)])[0])
            if np.isfinite(z) and not plan.crowded(x, y, 0.6):
                flowers.append((x, y, z, RNG.uniform(0.75, 1.2), k % 4))
    print(f"bồn hoa {len(beds)} (OSM {real}), khóm hoa {len(flowers)}")

    for x, y, z, height, heading, lean, kind in trees + small:
        tiles[tile_key(x, y)]["trees"].append([*cm((x, z, -y, height)), round(float(heading)) % 360, round(float(lean)), kind])
    for x, y, z, heading, kind in lamps:
        tiles[tile_key(x, y)]["lamps"].append([*cm((x, z, -y)), round(float(heading)) % 360, kind])
    for x, y, z, heading in benches:
        tiles[tile_key(x, y)]["benches"].append([*cm((x, z, -y)), round(float(heading)) % 360])
    for x, y, z, size, kind in flowers:
        tiles[tile_key(x, y)]["flowers"].append([*cm((x, z, -y, size)), kind])
    put_shore(tiles, rocks, reeds)
    # Bản đồ cỏ: 1 điểm ảnh một mét vuông, để game tự rải khóm cỏ quanh xe.
    from PIL import Image
    x0, y0, x1, y1 = [int(v) for v in (*np.floor(region().bounds[:2]), *np.ceil(region().bounds[2:]))]
    lawn = green.union(island.buffer(-1.2)).difference(unary_union([b.buffer(0.2) for b in beds])).difference(layer["path"]).buffer(-0.35); shapely.prepare(lawn)
    gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y1, y0, -1) - 0.5)
    Image.fromarray((shapely.contains_xy(lawn, gx, gy) * 255).astype(np.uint8)).convert("1").save(ROOT / "public" / "look" / "lawn.png", optimize=True)
    path = PUBLIC / "dress.json"
    path.write_text(json.dumps({"lawn": [x0, -y1, x1 - x0, y1 - y0], "tiles": tiles}, separators=(",", ":")), encoding="utf-8")
    print(f"{path.name}: {path.stat().st_size / 1e6:.2f} MB")

    # ---- cột va chạm: thân cây lớn và cột đèn. [x, z, bán kính, đáy, đỉnh]
    file = PUBLIC / "colliders.json"; solids = json.loads(file.read_text(encoding="utf-8"))
    for tile in solids.values(): tile.pop("posts", None)
    total = 0
    for x, y, z, height, _, lean, _ in trees:
        key = tile_key(x, y)
        if key in solids and height >= BIG: solids[key].setdefault("posts", []).append([round(v, 2) for v in (x, -y, 0.026 * height, z - 0.3, z + 8)]); total += 1
    for x, y, z, _, _ in lamps:
        key = tile_key(x, y)
        if key in solids: solids[key].setdefault("posts", []).append([round(v, 2) for v in (x, -y, 0.09, z - 0.3, z + 8)]); total += 1
    file.write_text(json.dumps(solids, separators=(",", ":")), encoding="utf-8")
    print(f"cột va chạm {total}")


if __name__ == "__main__":
    only_island() if "dao" in sys.argv else main()
