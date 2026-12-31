"""Dựng map: data/raw -> data/geojson (trung gian) + data/build/tiles (GLB thô) + public/map/*.json.

Chạy: npm run map (gồm cả bước nén GLB).
"""
from __future__ import annotations

import json
import pickle
import shutil
import sys
import time
from collections import Counter, defaultdict

import numpy as np
import shapely
import shapely.affinity
from shapely import LineString, Point, Polygon, STRtree, unary_union
from shapely.ops import polygonize

import landmarks
import markings as marks
import roads as roadnet
from common import BUILD, GEOJSON, ORIGIN, PUBLIC, RAW, TILE, load_osm, region, tile_of, to_lonlat
from landmarks import srgb
from mesh import GRID, Mesh, extrude, triangulate, write_glb
from terrain import Terrain

STEP = 12.5  # lưới chia nhỏ mặt đất để bám cao độ; 250 / 12,5 = 20 nên trùng mép ô
KERB = 0.15
ISLAND_SLOPE = 4.5  # gò Tháp Rùa thoải dần từ mép nước vào tới chừng này mét
LIFT = 0.02  # vạch sơn nổi trên mặt đường
STOREY = 3.4
SIDEWALK = {"primary": 3.5, "secondary": 3.5, "tertiary": 3.0, "residential": 2.0, "living_street": 1.5}

ROAD, RAMP, WATER, SIDE, PATH, GRASS, GROUND = range(7)
SURFACE_COLOR = {ROAD: "#55565a", RAMP: "#55565a", WATER: "#46685c", SIDE: "#a39a8c", PATH: "#b3a48c", GRASS: "#66804a", GROUND: "#8f8a80"}
MESH_OF = {ROAD: "road", RAMP: "road", WATER: "water", SIDE: "sidewalk", PATH: "sidewalk", GRASS: "ground", GROUND: "ground"}
WALLS = [srgb(c) for c in ("#d8cbb0", "#c9b48a", "#e0d6c4", "#b8b2a6", "#cfa77d", "#d9c4a4", "#a9b3ac", "#e6dfd0", "#c4ab96", "#bcae8e")]
ROOFS = [srgb(c) for c in ("#8d5542", "#7a7671", "#9a6a52", "#6f7a80", "#85807a")]


def log(text: str) -> None:
    print(f"[{time.perf_counter() - START:5.1f}s] {text}", flush=True)


def polygons_only(geometry):
    return unary_union([g for g in shapely.get_parts(geometry) if g.geom_type == "Polygon" and not g.is_empty])


# ---------------------------------------------------------------- lớp mặt đất 2D

def turtle_island(lake):
    """Đảo Tháp Rùa: lỗ của mặt hồ chứa chân tháp."""
    return next(Polygon(r) for p in shapely.get_parts(lake) if p.geom_type == "Polygon" for r in p.interiors if Polygon(r).contains(Point(-21.2, -103.2)))


def soften_island(lake):
    """Bờ đảo Tháp Rùa trong OSM là vài đoạn thẳng. Làm mềm thành đường cong tự nhiên, lệch bản gốc tối đa 1,7 m, tâm và diện tích giữ nguyên."""
    old = turtle_island(lake); ring = LineString(old.exterior.coords); n = 180; at = np.array([ring.interpolate(k / n, normalized=True).coords[0] for k in range(n)])
    z = np.fft.fft(at[:, 0] + 1j * at[:, 1]); k = np.fft.fftfreq(n, 1 / n); smooth = np.fft.ifft(z * np.exp(-(k / 5.0) ** 2))
    a = np.arange(n) / n * 2 * np.pi; wobble = 0.28 * np.sin(7 * a + 1.3) + 0.2 * np.sin(11 * a + 4.1) + 0.14 * np.sin(17 * a + 0.4)
    out = smooth - smooth.mean(); smooth = smooth.mean() + out * (1 + wobble / np.abs(out)); new = Polygon(np.column_stack([smooth.real, smooth.imag]))
    c = old.centroid; new = shapely.affinity.scale(new, *[np.sqrt(old.area / new.area)] * 2, origin=new.centroid); new = shapely.affinity.translate(new, c.x - new.centroid.x, c.y - new.centroid.y)
    log(f"đảo Tháp Rùa: {old.area:.0f} m2, bờ mới lệch bờ OSM tối đa {old.exterior.hausdorff_distance(new.exterior):.2f} m")
    return lake.union(old).difference(new)


def surface_layers(osm, network, buildings, lake, river, area):
    ways = osm.ways.values()
    tagged = lambda test: unary_union([p for w in ways if test(w.tags) and (p := osm.polygon(w)) is not None])
    small_water = tagged(lambda t: t.get("natural") == "water" and t.get("water") != "river" and "building" not in t)
    water = unary_union([lake, river, small_water])
    road = network.surface.difference(network.ramp)
    walk = [tagged(lambda t: t.get("area:highway") == "footway")]
    for r in network.roads:
        extra = SIDEWALK.get(r.kind.replace("_link", ""), 0)
        if extra and not r.bridge:
            line = r.line.difference(network.mapped)
            if not line.is_empty:
                walk.append(line.buffer(r.width / 2 + extra, cap_style="flat", quad_segs=4))
    # Dải phân cách trồng cỏ (rộng trung bình dưới 4 m) là cỏ thật trong OSM, không để vỉa hè tự sinh phủ lên.
    median = unary_union([p for w in ways if (w.tags.get("natural") == "grassland" or w.tags.get("landuse") == "grass")
                          and (p := osm.polygon(w)) is not None and 2 * p.area / p.length < 4])
    side = unary_union(walk).union(network.mapped.buffer(2.0, quad_segs=4).difference(median))
    # Bỏ các mẩu vỉa hè vụn dưới 0,6 m chen giữa nhà và lòng đường.
    side = side.buffer(-0.3).buffer(0.3, quad_segs=3).difference(water)
    paths = [LineString(w.xy).buffer(1.25, quad_segs=3) for w in ways
             if w.tags.get("highway") in ("footway", "path", "steps") and w.tags.get("footway") not in ("sidewalk", "crossing")
             and w.tags.get("bridge") != "yes" and w.tags.get("tunnel") is None and w.tags.get("indoor") is None]
    path = unary_union(paths).union(tagged(lambda t: t.get("highway") == "pedestrian" and t.get("area") == "yes")).difference(water)
    grass = tagged(lambda t: t.get("leisure") in ("park", "garden") or t.get("landuse") in ("grass", "forest") or t.get("natural") in ("wood", "scrub", "grassland"))
    for tags, members in osm.relations.values():
        if tags.get("type") == "multipolygon" and (tags.get("landuse") in ("grass", "forest") or tags.get("natural") in ("wood", "grassland")):
            grass = grass.union(osm.multipolygon(members))
    island = turtle_island(lake)
    grass, side, path = grass.union(island), side.difference(island), path.difference(island)
    layers = [(ROAD, road), (RAMP, network.ramp), (WATER, water), (SIDE, side), (PATH, path), (GRASS, grass)]
    return [(k, polygons_only(shapely.simplify(g.intersection(area), 0.03))) for k, g in layers]


def partition(lines, bounds, extra=None):
    """Cắt mặt phẳng bằng mọi đường biên cộng lưới STEP, trên cùng một lưới tọa độ -> các mảnh khít nhau tuyệt đối."""
    x0, y0, x1, y1 = bounds
    grid = [LineString([(x, y0), (x, y1)]) for x in np.arange(np.floor(x0 / STEP), np.ceil(x1 / STEP) + 1) * STEP]
    grid += [LineString([(x0, y), (x1, y)]) for y in np.arange(np.floor(y0 / STEP), np.ceil(y1 / STEP) + 1) * STEP]
    noded = shapely.unary_union([*lines, *grid], grid_size=GRID)
    return np.array(list(polygonize(shapely.get_parts(noded))), object)


def key_of(xy):
    q = np.round(np.asarray(xy) / GRID).astype(np.int64)
    return q[..., 0] * (1 << 32) + (q[..., 1] + (1 << 31))


class Tiles:
    def __init__(self):
        self.meshes = defaultdict(lambda: defaultdict(Mesh))

    def split(self, tri3):
        """Chỉ số ô của từng tam giác, theo trọng tâm."""
        c = tri3.mean(axis=1)
        return np.floor(c[:, 0] / TILE).astype(int), np.floor(-c[:, 1] / TILE).astype(int)

    def add(self, name, tri3, normal, color):
        tx, tz = self.split(tri3)
        code = tx * 1000 + tz
        color = np.broadcast_to(color, (len(tri3), 3))
        for value in np.unique(code):
            m = code == value
            self.meshes[(int(tx[m][0]), int(tz[m][0]))][name].add(tri3[m], normal[m], color[m])

    def flat(self, name, tri3, color):
        n = np.cross(tri3[:, 1] - tri3[:, 0], tri3[:, 2] - tri3[:, 0])
        size = np.linalg.norm(n, axis=1)
        good = size > 1e-9
        self.add(name, tri3[good], n[good] / size[good, None], np.broadcast_to(color, (len(tri3), 3))[good])


def ground_surface(tiles, layers, area, network, height):
    lines = [g.boundary for _, g in layers] + [area.boundary]
    lines += [height.island.buffer(-d, quad_segs=3).boundary for d in (0.8, 1.8, 3.0, ISLAND_SLOPE)]  # đỉnh cho sườn gò
    faces = partition(lines, area.bounds)
    points = shapely.get_coordinates(shapely.point_on_surface(faces))
    inside = shapely.contains_xy(area, points)
    faces, points = faces[inside], points[inside]
    kind = np.full(len(faces), GROUND)
    for k, g in reversed(layers):
        shapely.prepare(g)
        kind[shapely.contains_xy(g, points)] = k
    tri, owner = triangulate(faces)
    tri_kind = kind[owner]

    def level(k, xy):
        """Cao độ mặt trên của lớp k tại các điểm."""
        flat = xy.reshape(-1, 2)
        base = height.terrain(flat[:, 0], flat[:, 1])
        if k == RAMP:
            base = base + network.lift(flat[:, 0], flat[:, 1])
        elif k == WATER:
            # Sông thấp hơn hồ nhiều; mỗi vùng nước có một mặt phẳng riêng.
            base = np.where(shapely.contains_xy(height.river_zone, flat), height.river_level, height.water_level)
        elif k != ROAD:
            base = base + KERB
            near = shapely.dwithin(height.island, shapely.points(flat), 0.08)  # hai lần làm gọn đường bờ lệch nhau tới 6 cm
            if near.any():
                t = np.clip(shapely.distance(height.island.boundary, shapely.points(flat[near])) / ISLAND_SLOPE, 0, 1)
                low = height.water_level + 0.12
                base[near] = low + (base[near] - low) * (0.35 * t + 0.65 * t * t * (3 - 2 * t))
        return base.reshape(xy.shape[:-1])

    z = np.zeros(tri.shape[:2])
    for k in np.unique(tri_kind):
        z[tri_kind == k] = level(k, tri[tri_kind == k])
    z = np.round(z * 1024) / 1024
    tri3 = np.concatenate([tri, z[..., None]], axis=2)
    for k in np.unique(tri_kind):
        m = tri_kind == k
        tiles.flat(MESH_OF[k], tri3[m], srgb(SURFACE_COLOR[k]))

    # Vách đứng ở mọi cạnh mà hai bên lệch cao độ: bó vỉa, kè hồ, tường dốc.
    a, b = tri3.reshape(-1, 3), np.roll(tri3, -1, axis=1).reshape(-1, 3)
    ka, kb = key_of(a[:, :2]), key_of(b[:, :2])
    lo, hi = np.minimum(ka, kb), np.maximum(ka, kb)
    order = np.lexsort((hi, lo))
    same = (lo[order][1:] == lo[order][:-1]) & (hi[order][1:] == hi[order][:-1])
    i, j = order[:-1][same], order[1:][same]
    # Cạnh i đi a->b, cạnh j đi b->a.
    step_a, step_b = a[i, 2] - b[j, 2], b[i, 2] - a[j, 2]
    differs = (np.abs(step_a) > 1e-6) | (np.abs(step_b) > 1e-6)
    i, j = i[differs], j[differs]
    swap = (a[i, 2] + b[i, 2]) < (a[j, 2] + b[j, 2])
    i, j = np.where(swap, j, i), np.where(swap, i, j)
    top_a, top_b, low_a, low_b = a[i], b[i], b[j], a[j]
    owner_kind = np.repeat(tri_kind, 3)
    upper, lower = owner_kind[i], owner_kind[j]
    drop = np.maximum(top_a[:, 2] - low_a[:, 2], top_b[:, 2] - low_b[:, 2])
    stone = np.where((lower == WATER)[:, None], srgb("#8a857a"), np.where((drop > KERB + 0.02)[:, None], srgb("#9a9890"), srgb("#c2bdb2")))
    quads = np.concatenate([np.stack([low_a, low_b, top_b], 1), np.stack([low_a, top_b, top_a], 1)])
    group = np.where(upper == RAMP, 0, 1)
    for g, name in ((0, "bridge"), (1, "sidewalk")):
        m = np.tile(group == g, 2)
        if m.any():
            tiles.flat(name, quads[m], np.tile(stone, (2, 1))[m])
    return faces, kind, len(tri)


# ---------------------------------------------------------------- cầu vượt

def bridge_deck(tiles, network, area, height, buildings):
    deck = polygons_only(shapely.simplify(network.deck.intersection(area), 0.03))
    faces = partition([deck.boundary, network.ramp.boundary, area.boundary], deck.bounds)
    faces = faces[shapely.contains_xy(deck, shapely.get_coordinates(shapely.point_on_surface(faces)))]
    tri, _ = triangulate(faces)
    top = lambda xy: np.round((height.terrain(xy[:, 0], xy[:, 1]) + network.lift(xy[:, 0], xy[:, 1])) * 1024) / 1024
    z = top(tri.reshape(-1, 2)).reshape(tri.shape[:2])
    upper = np.concatenate([tri, z[..., None]], axis=2)
    tiles.flat("road", upper, srgb(SURFACE_COLOR[ROAD]))
    under = upper[:, ::-1].copy(); under[..., 2] -= 0.7
    tiles.flat("bridge", under, srgb("#8f8d86"))

    joint = network.ramp.buffer(0.3)
    whole = deck.union(polygons_only(network.ramp.intersection(area)))
    for ring in [r for p in shapely.get_parts(whole.buffer(0.01).buffer(-0.01)) for r in (shapely.geometry.polygon.orient(p).exterior, *shapely.geometry.polygon.orient(p).interiors)]:
        xy = shapely.get_coordinates(shapely.segmentize(ring, STEP))
        zs = top(xy)
        lift = network.lift(xy[:, 0], xy[:, 1])
        mid = shapely.points((xy[:-1] + xy[1:]) / 2)
        on_edge = shapely.distance(area.boundary, mid) < 0.5
        rail = (np.minimum(lift[:-1], lift[1:]) > 0.4) & ~on_edge
        deck_side = shapely.distance(joint, mid) > 0
        p, q = np.column_stack([xy[:-1], zs[:-1]]), np.column_stack([xy[1:], zs[1:]])
        up, down = np.array([0, 0, 0.85]), np.array([0, 0, -0.7])
        d = (q - p)[:, :2]; d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
        inward = np.column_stack([-d[:, 1], d[:, 0], np.zeros(len(d))]) * 0.25
        concrete = srgb("#b4b1a8")
        bottom = np.where(deck_side[:, None], down, 0 * down)
        outer = np.concatenate([np.stack([p + bottom, q + bottom, q + up], 1), np.stack([p + bottom, q + up, p + up], 1)])
        inner = np.concatenate([np.stack([q + inward, p + inward, p + inward + up], 1), np.stack([q + inward, p + inward + up, q + inward + up], 1)])
        cap = np.concatenate([np.stack([p + up, q + up, q + inward + up], 1), np.stack([p + up, q + inward + up, p + inward + up], 1)])
        for part in (outer, inner, cap):
            tiles.flat("bridge", part[np.tile(rail, 2)], concrete)

    ground_road = network.surface.buffer(0.8)
    piers = 0
    for r in network.roads:
        if not r.bridge:
            continue
        for s in np.arange(12, r.line.length, 24.0):
            c = r.line.interpolate(s)
            if not deck.buffer(-1.5).contains(c) or ground_road.contains(c) or buildings.intersects(c.buffer(1)):
                continue
            mesh = Mesh()
            base = float(height.terrain([c.x], [c.y])[0])
            extrude(mesh, c.buffer(0.7, quad_segs=3), base - 0.3, float(top(np.array([[c.x, c.y]]))[0]) - 0.6, srgb("#a5a39b"))
            tiles.flat("bridge", mesh.p[0].reshape(-1, 3, 3), srgb("#a5a39b")); piers += 1
    return deck, piers


# ---------------------------------------------------------------- vạch sơn

def markings(tiles, osm, network, area, deck, height):
    shapes, crossings, _ = marks.build(osm, network)
    white = srgb("#e4e2da")
    road = network.surface.difference(network.ramp).intersection(area).buffer(-0.05)
    for on_deck, target in ((False, road), (True, deck.union(network.ramp).intersection(area).buffer(-0.3))):
        chosen = np.array([p for b, p in shapes if b == on_deck], object)
        shapely.prepare(target)
        chosen = chosen[shapely.contains(target, chosen)]
        tri, _ = triangulate(chosen)
        flat = tri.reshape(-1, 2)
        z = height.terrain(flat[:, 0], flat[:, 1]) + LIFT + (network.lift(flat[:, 0], flat[:, 1]) + 0.01 if on_deck else 0)
        tiles.flat("marking", np.concatenate([tri, z.reshape(*tri.shape[:2], 1)], axis=2), white)
    return crossings


# ---------------------------------------------------------------- nhà

def number(text):
    try:
        return float(str(text).replace("m", "").strip())
    except (TypeError, ValueError):
        return None


def collect_buildings(osm):
    """(mã, đa giác, tag, nguồn). OSM trước, Overture chỉ bù các nhà không có gốc OSM."""
    out = []
    for w in osm.ways.values():
        if "building" in w.tags and w.id not in landmarks.OWN_FOOTPRINTS and w.tags["building"] not in ("no", "bridge") and w.tags.get("location") != "underground":
            if (p := osm.polygon(w)) is not None:
                out.append((f"w{w.id}", p, w.tags, "osm"))
    for i, (tags, members) in osm.relations.items():
        if tags.get("type") == "multipolygon" and "building" in tags:
            out.append((f"r{i}", osm.multipolygon(members), tags, "osm"))
    known = STRtree([p for _, p, _, _ in out] + [osm.polygon(osm.ways[i]) for i in landmarks.OWN_FOOTPRINTS])
    from common import to_local
    mapped = roadnet.mapped_surface(osm)
    for f in json.loads((RAW / "overture_buildings.geojson").read_text(encoding="utf-8"))["features"]:
        source = {s["dataset"] for s in f["properties"]["sources"]}
        if "OpenStreetMap" in source or f["properties"].get("is_underground"):
            continue
        g = shapely.geometry.shape(f["geometry"])
        g = shapely.transform(g, lambda c: np.column_stack(to_local(c[:, 0], c[:, 1])))
        if g.intersection(mapped).area > 0.5 * g.area:
            continue  # máy nhận diện nhầm xe hoặc mái che giữa lòng đường thành nhà
        near = known.query(g, predicate="intersects")
        if len(near) and unary_union(known.geometries[near]).intersection(g).area > 0.2 * g.area:
            continue
        out.append((f["id"], g, f["properties"], " + ".join(sorted(source))))
    return out


def chop(geometry, size=50.0):
    """Chia đa giác lớn thành mảnh nhỏ có chỉ mục, để cắt từng nhà cho nhanh."""
    x0, y0, x1, y1 = geometry.bounds
    xs, ys = np.meshgrid(np.arange(x0, x1, size), np.arange(y0, y1, size))
    cells = shapely.box(xs.ravel(), ys.ravel(), xs.ravel() + size, ys.ravel() + size)
    pieces = shapely.intersection(geometry, cells)
    return STRtree(pieces[~shapely.is_empty(pieces)])


def building_mass(buildings, area, network, water, terrain):
    passages = unary_union([r.line.buffer(r.width / 2) for r in network.roads if r.way.tags.get("tunnel") == "building_passage"])
    deck = network.deck.buffer(0.3)
    centers = shapely.get_coordinates(shapely.centroid([b[1] for b in buildings]))
    near = STRtree([b[1].buffer(0) for b in buildings])
    blockers = chop(network.surface.buffer(0.05).union(water))
    # Tỉ lệ đất có nhà trong ô 40 m quanh mỗi nhà: cộng diện tích từng nhà cắt ô, nhanh hơn cắt với cả khu.
    cells = shapely.box(centers[:, 0] - 20, centers[:, 1] - 20, centers[:, 0] + 20, centers[:, 1] + 20)
    shapes = near.geometries
    cell_index, shape_index = near.query(cells, predicate="intersects")
    overlap = shapely.area(shapely.intersection(shapes[shape_index], cells[cell_index]))
    cover = np.clip(np.bincount(cell_index, overlap, len(cells)) / 1600, 0.6, 1)
    dsm = terrain.building_height(centers[:, 0], centers[:, 1]) / cover
    out, stats = [], Counter()
    for (code, poly, tags, source), rough in zip(buildings, dsm):
        if not area.contains(poly.centroid):
            continue
        height, levels = number(tags.get("height")), number(tags.get("building:levels") or tags.get("num_floors"))
        if height:
            origin = "height"
        elif levels:
            height, origin = levels * STOREY + 0.6, "levels"
        else:
            spread = 0.8 + 0.4 * (int("".join(ch for ch in code if ch.isalnum())[-6:], 36) % 997) / 997
            floors = np.clip(round(rough * spread / STOREY), 1, 6 if poly.area < 150 else 8 if poly.area < 600 else 12)
            if poly.area < 12:
                floors = 1
            height, origin = floors * STOREY + 0.4, "dsm"
        hits = blockers.query(poly, predicate="intersects")
        body = poly.difference(unary_union(blockers.geometries[hits])) if len(hits) else poly
        lost = poly.area - body.area
        stats["trimmed_m2"] += lost
        for piece in shapely.get_parts(body):
            if piece.geom_type != "Polygon" or piece.area < 3 or (piece.intersects(deck) and height > 4.5 and piece.intersection(deck).area > 1):
                stats["skipped"] += piece.area >= 3
                continue
            out.append(dict(id=code, poly=shapely.simplify(piece, 0.05), low=None, height=float(height), origin=origin, source=source, tags=tags))
        gate = poly.intersection(passages)
        if gate.area > 2 and height > 6:
            out.append(dict(id=code, poly=polygons_only(gate).convex_hull.intersection(poly), low=4.2, height=float(height), origin=origin, source=source, tags=tags))
        stats[origin] += 1; stats[source] += 1
    return out, stats


def separate(mass):
    """Mỗi chỗ đất chỉ thuộc một nhà: phần chồng nhau thuộc về nhà cao hơn. Không làm vậy thì hai mặt tường trùng nhau và nhấp nháy.

    Trả về (danh sách khối mới, số nhà bị cắt, diện tích đã bỏ).
    """
    solid = [b for b in mass if b["low"] is None]
    solid.sort(key=lambda b: (-b["height"], -b["poly"].area, b["id"]))  # thứ tự cố định để lần dựng nào cũng ra một kết quả
    shapes = np.array([b["poly"].buffer(0) for b in solid], object)
    low, high = STRtree(shapes).query(shapes, predicate="intersects")
    taller = defaultdict(list)
    for i, j in zip(low[high < low], high[high < low]):
        taller[i].append(j)
    out, cut, removed = [b for b in mass if b["low"] is not None], 0, 0.0
    for i, b in enumerate(solid):
        cover = unary_union(shapes[taller[i]]) if i in taller else Polygon()
        lost = shapes[i].intersection(cover).area
        if lost < 1e-3:
            out.append(b)
            continue
        cut += 1; removed += lost
        # Bỏ luôn các dải mỏng dưới 0,6 m còn thừa ở mép: chúng cũng gây nhấp nháy khi nhìn xa.
        rest = shapes[i].difference(cover).buffer(-0.3, join_style="mitre").buffer(0.3, join_style="mitre").difference(cover)
        out += [{**b, "poly": piece} for piece in shapely.get_parts(rest) if piece.geom_type == "Polygon" and piece.area >= 3]
    return out, cut, removed


def add_buildings(tiles, mass, height):
    """Khối trơn: dùng cho va chạm, đo tuyến đua và kiểm tra. Nhà hiện trong game do houses.py dựng từ cùng các khối này (mass.pkl)."""
    kept = []
    for b in mass:
        mesh = Mesh()
        seed = int("".join(ch for ch in b["id"] if ch.isalnum())[-6:], 36)
        shade = 0.85 + 0.25 * ((seed // 7) % 100) / 100
        for poly in shapely.get_parts(b["poly"]):
            if poly.geom_type != "Polygon" or poly.is_empty:
                continue
            c = poly.centroid
            xy = np.asarray(poly.exterior.coords)
            ground = height.terrain(xy[:, 0], xy[:, 1])
            top = float(ground.mean()) + b["height"]
            low = float(ground.min()) - 0.3 if b["low"] is None else float(ground.mean()) + b["low"]
            kept.append(dict(id=b["id"], poly=shapely.geometry.polygon.orient(poly), ground=ground, low=low, top=top, raised=b["low"] is not None, origin=b["origin"], tags={k: b["tags"].get(k) for k in ("name", "building", "building:levels", "amenity", "office", "tourism")}))
            extrude(mesh, poly, low, top, np.clip(WALLS[seed % len(WALLS)] * shade, 0, 1), ROOFS[seed % len(ROOFS)], underside=b["low"] is not None)
            tx, tz = tile_of(c.x, c.y)
            target = tiles.meshes[(tx, tz)]["building"]
        if mesh.p:
            target.p += mesh.p; target.n += mesh.n; target.c += mesh.c
    (BUILD / "mass.pkl").write_bytes(pickle.dumps(kept))


# ---------------------------------------------------------------- mạng đường cho game

def road_graph(osm, network, area, height):
    ways = [r for r in network.roads]
    degree = roadnet.node_degree([r.way for r in ways])
    nodes, index, edges = [], {}, []

    def node(ref):
        if ref not in index:
            index[ref] = len(nodes)
            e, n = osm.nodes[ref]
            nodes.append([e, n])
        return index[ref]

    for r in ways:
        refs = r.way.nodes
        cuts = [0] + [i for i in range(1, len(refs) - 1) if degree[refs[i]] >= 3] + [len(refs) - 1]
        for a, b in zip(cuts[:-1], cuts[1:]):
            xy = r.way.xy[a:b + 1]
            line = LineString(xy)
            if not area.intersects(line):
                continue
            # Giữ nguyên đỉnh OSM, chỉ chèn thêm đỉnh cho bám cao độ.
            pts = shapely.get_coordinates(shapely.segmentize(line, STEP))
            z = height.terrain(pts[:, 0], pts[:, 1])
            if r.bridge:
                z = z + network.lift(pts[:, 0], pts[:, 1])
            t = r.way.tags
            edges.append({"way": r.way.id, "name": t.get("name", ""), "kind": r.kind, "lanes": r.lanes, "lanesKnown": r.lanes_known,
                          "oneway": r.oneway, "width": r.width, "widthSource": r.width_source, "speed": int(number(t.get("maxspeed")) or 0),
                          "bridge": r.bridge, "from": node(refs[a]), "to": node(refs[b]),
                          "points": np.round(np.column_stack([pts[:, 0], z, -pts[:, 1]]), 3).tolist()})
    return {"nodes": np.round(np.array([[e, -n] for e, n in nodes]), 3).tolist(), "edges": edges}


# ---------------------------------------------------------------- xuất

def write_geojson(name, features):
    def lonlat(g):
        return shapely.transform(g, lambda c: np.round(np.column_stack(to_lonlat(c[:, 0], c[:, 1])), 7))
    body = [json.dumps({"type": "Feature", "properties": p, "geometry": shapely.geometry.mapping(lonlat(g))}, ensure_ascii=False, separators=(",", ":"))
            for g, p in features if not g.is_empty]
    (GEOJSON / f"{name}.geojson").write_text('{"type":"FeatureCollection","features":[\n' + ",\n".join(body) + "\n]}\n", encoding="utf-8", newline="\n")


class Height:
    def __init__(self, terrain: Terrain, river, island):
        self.island = shapely.simplify(island, 0.03)
        self.terrain = terrain.height
        self.water_level = round(terrain.water_level * 1024) / 1024
        self.river_zone = river.buffer(1)
        self.river_level = round((3.0 - terrain.base) * 1024) / 1024  # mặt sông trong GLO-30
        shapely.prepare(self.river_zone)


def terrain_grid(area, height, step=25.0) -> dict:
    """Lưới cao độ thô theo trục game, cho camera và các việc không cần chính xác tới từng tam giác."""
    x0, n0, x1, n1 = area.bounds
    xs, zs = np.arange(np.floor(x0 / step), np.ceil(x1 / step) + 1) * step, np.arange(np.floor(-n1 / step), np.ceil(-n0 / step) + 1) * step
    xx, zz = np.meshgrid(xs, zs)
    values = height.terrain(xx.ravel(), -zz.ravel())
    return {"x": float(xs[0]), "z": float(zs[0]), "step": step, "columns": len(xs), "rows": len(zs), "heights": np.round(values, 2).tolist()}


def corners(area) -> dict:
    """Kinh/vĩ độ bốn góc hình chữ nhật bao; nội suy song tuyến giữa chúng sai dưới 1 cm trong phạm vi này."""
    x0, n0, x1, n1 = area.bounds
    lon, lat = to_lonlat([x0, x1, x0, x1], [n1, n1, n0, n0])
    return {"x": [x0, x1], "z": [-n1, -n0], "lon": np.round(lon, 9).tolist(), "lat": np.round(lat, 9).tolist()}


def main() -> None:
    osm, area = load_osm(), region()
    lake = osm.multipolygon(osm.relations[198437][1])
    river = unary_union([osm.polygon(w) for w in osm.ways.values() if w.tags.get("water") == "river"])
    buildings = collect_buildings(osm)
    footprints = unary_union([p.buffer(0) for _, p, _, _ in buildings] + [osm.polygon(osm.ways[i]) for i in (37933050, 1582903212)])
    log(f"đọc xong: {len(osm.ways)} way, {len(buildings)} nhà")
    terrain = Terrain(lake, river, footprints)
    lake = soften_island(lake)  # sau khi tính cao độ, nên nền đất chỗ khác không đổi
    height = Height(terrain, river, turtle_island(lake))
    network = roadnet.build(osm, footprints)
    log(f"mạng đường: {len(network.roads)} đoạn, mặt đường {network.surface.area:.0f} m2")

    tiles = Tiles()
    layers = surface_layers(osm, network, footprints, lake, river, area)
    faces, kind, count = ground_surface(tiles, layers, area, network, height)
    log(f"mặt đất: {len(faces)} mảnh, {count} tam giác")
    deck, piers = bridge_deck(tiles, network, area, height, footprints)
    crossings = markings(tiles, osm, network, area, deck, height)
    log(f"cầu vượt {deck.area:.0f} m2, {piers} trụ; {crossings} vạch sang đường")
    mass, stats = building_mass(buildings, area, network, unary_union([lake, river]), terrain)
    mass, cut, removed = separate(mass)
    log(f"tách nhà chồng nhau: {cut} nhà bị cắt, bỏ {removed:.0f} m2 trùng")
    add_buildings(tiles, mass, height)
    log(f"nhà: {len(mass)} khối, {dict(stats)}")
    (BUILD / "spots.json").write_text(json.dumps({"water": height.water_level}))
    spot = lambda p: float(height.terrain([p.x], [p.y])[0]) + KERB
    landmark_mesh, spots = landmarks.build(osm, spot)

    raw = BUILD / "tiles"
    shutil.rmtree(raw, ignore_errors=True)
    PUBLIC.mkdir(parents=True, exist_ok=True); GEOJSON.mkdir(parents=True, exist_ok=True)
    manifest = {"crs": "EPSG:32648", "origin": ORIGIN, "axes": "x=dong, y=cao, z=-bac", "tileSize": TILE, "groundZero": terrain.base,
                "waterLevel": height.water_level, "bounds": [round(v, 2) for v in area.bounds], "terrain": terrain_grid(area, height), "corners": corners(area), "tiles": [], "landmarks": []}
    total = 0
    for (tx, tz), meshes in sorted(tiles.meshes.items()):
        name = f"tile_{tx}_{tz}.glb"
        triangles = write_glb(raw / name, meshes, (tx * TILE, 0.0, tz * TILE))
        total += triangles
        manifest["tiles"].append({"x": tx, "z": tz, "file": name, "triangles": triangles})
    total += write_glb(raw / "landmarks.glb", {"landmark": landmark_mesh})
    for name, p in spots.items():
        lon, lat = to_lonlat(p.x, p.y)
        manifest["landmarks"].append({"name": name, "lat": round(float(lat), 7), "lon": round(float(lon), 7), "position": [round(p.x, 2), round(spot(p), 2), round(-p.y, 2)]})
    graph = road_graph(osm, network, area, height)
    dump = lambda path, data: path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
    dump(PUBLIC / "manifest.json", manifest); dump(PUBLIC / "roads.json", graph)
    log(f"{len(manifest['tiles'])} ô, {total} tam giác, {len(graph['edges'])} cạnh đường")

    write_geojson("road_centerlines", [(r.line.intersection(area), {"osm": r.way.id, "name": r.way.tags.get("name"), "highway": r.kind, "lanes": r.lanes,
                  "lanes_known": r.lanes_known, "oneway": r.oneway, "width": r.width, "width_source": r.width_source, "bridge": r.bridge}) for r in network.roads])
    names = {ROAD: "road", RAMP: "ramp", WATER: "water", SIDE: "sidewalk", PATH: "path", GRASS: "grass"}
    taken, flat = Polygon(), []
    for k, g in layers:
        flat += [(p, {"layer": names[k]}) for p in shapely.get_parts(polygons_only(g.difference(taken)))]
        taken = taken.union(g)
    write_geojson("surfaces", flat + [(p, {"layer": "bridge_deck"}) for p in shapely.get_parts(deck)])
    write_geojson("buildings", [(b["poly"], {"id": b["id"], "name": b["tags"].get("name"), "height": round(b["height"], 1), "min_height": b["low"] or 0,
                  "height_source": b["origin"], "source": b["source"]}) for b in mass])
    write_geojson("landmarks", [(p, {"name": n, "ground": round(spot(p), 2)}) for n, p in spots.items()])
    grid = np.arange(-800, 1001, 50.0)
    ee, nn = np.meshgrid(grid, grid)
    zz = terrain.height(ee, nn) + terrain.base
    write_geojson("terrain_points", [(Point(e, n), {"elevation": round(float(z), 2)}) for e, n, z in zip(ee.ravel(), nn.ravel(), zz.ravel())])
    known = Counter("đo/tag" if r.width_source.startswith("osm") else r.width_source for r in network.roads)
    dump(BUILD / "stats.json", {"width_source": known, "lanes_missing": sorted({r.way.tags["name"] for r in network.roads if not r.lanes_known and "name" in r.way.tags}),
                                "ways": len(network.roads), "lanes_known": sum(r.lanes_known for r in network.roads), "buildings": stats})
    log("xong")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    START = time.perf_counter()
    main()
