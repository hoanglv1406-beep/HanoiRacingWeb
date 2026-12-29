"""Mạng đường: bề rộng, làn, chiều chạy, mặt đường 2D, cầu vượt."""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field

import numpy as np
import shapely
from scipy.ndimage import gaussian_filter1d, maximum_filter1d
from shapely import LineString, Point, Polygon, STRtree, unary_union
from shapely.ops import substring

from common import Osm, Way, region

DRIVABLE = {"trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "service", "living_street", "pedestrian",
            "primary_link", "secondary_link", "tertiary_link"}
MAJOR = {"trunk", "primary", "secondary", "tertiary", "primary_link", "secondary_link", "tertiary_link"}
# Bề rộng khi không đo được: trung vị các phố có mép đường vẽ sẵn trong khu này (xem DATA_GAPS.md).
WIDTH_MAJOR = {1: 4.5, 2: 8.0, 3: 10.8, 4: 13.4, 5: 16.0, 6: 19.0}
# Trục chính tách chiều: 3,5 m mỗi làn. Các tim đường song song ở Trần Nhật Duật chỉ cách nhau 7,4 m nên 8 m là quá rộng.
WIDTH_TRUNK = {1: 4.5, 2: 7.0, 3: 10.5, 4: 14.0, 5: 17.5, 6: 21.0}
WIDTH_MINOR = {1: 4.0, 2: 6.0, 3: 9.0}
DEFAULT_LANES = {"service": 1, "living_street": 1, "pedestrian": 1}
FILLET = {"service": 1.5}
DECK_HEIGHT = 5.5  # mặt cầu so với đất (ước lượng, chừa khoảng 4,8 m cho xe chui)
CORE = 2.5  # nửa bề rộng tối thiểu quanh tim đường ở chỗ đã có mép OSM
ABUTMENT = 2.5  # dốc thấp hơn mức này đắp đất, cao hơn thì là cầu


@dataclass
class Road:
    way: Way
    line: LineString
    lanes: int
    lanes_known: bool
    oneway: bool
    width: float
    width_source: str
    bridge: bool
    head: float = 0.0  # bề rộng ở đầu/cuối để vuốt nối với đoạn rộng hơn
    tail: float = 0.0

    @property
    def kind(self) -> str:
        return self.way.tags["highway"]


def is_oneway(tags: dict[str, str]) -> bool:
    return tags.get("oneway") in ("yes", "1", "true") or (tags.get("junction") in ("roundabout", "circular") and tags.get("oneway") != "no")


def ribbon(line: LineString, width: float, head: float = 0, tail: float = 0) -> Polygon:
    """Dải đường quanh tim, đầu phẳng. head/tail lớn hơn width thì loe dần ở đầu/cuối."""
    body = line.buffer(width / 2, cap_style="flat", join_style="round", quad_segs=6)
    parts = [body]
    for wide, from_end in ((head, False), (tail, True)):
        reach = min(4 * (wide - width), 16.0, line.length * 0.9)
        if wide <= width + 0.05 or reach < 0.5:
            continue
        previous = None
        for t in np.linspace(0, 1, 7):
            at = line.length - t * reach if from_end else t * reach
            p, q = line.interpolate(max(at - 0.1, 0)), line.interpolate(min(at + 0.1, line.length))
            c = line.interpolate(at)
            d = np.array([q.x - p.x, q.y - p.y]); d /= np.hypot(*d)
            half = (wide + (width - wide) * (t * t * (3 - 2 * t))) / 2
            left, right = (c.x - d[1] * half, c.y + d[0] * half), (c.x + d[1] * half, c.y - d[0] * half)
            if previous:
                parts.append(shapely.MultiPoint([*previous, left, right]).convex_hull)
            previous = (left, right)
    return unary_union(parts)


def hug(band, r: "Road", mapped):
    """Phần dải đường nằm trong vùng OSM đã vẽ mép thì thu về lõi hẹp, để không nới rộng hơn bản đồ."""
    if not r.line.intersects(mapped):
        return band
    inside, outside = r.line.intersection(mapped), r.line.difference(mapped)
    core = inside.buffer(min(r.width / 2, CORE), cap_style="flat", quad_segs=6)
    return core if outside.is_empty else core.union(band.intersection(outside.buffer(r.width, cap_style="flat")))


@dataclass
class Network:
    roads: list[Road]
    surface: Polygon = field(default_factory=Polygon)  # mặt đường sát đất, kể cả dốc đắp
    ramp: Polygon = field(default_factory=Polygon)
    deck: Polygon = field(default_factory=Polygon)
    junctions: list[tuple[float, float]] = field(default_factory=list)
    mapped: Polygon = field(default_factory=Polygon)  # phần có mép đường vẽ sẵn trong OSM
    lift: "DeckHeight | None" = None  # độ cao cầu vượt so với đất


def node_degree(ways: list[Way]) -> Counter:
    """Số nhánh đường gặp nhau ở mỗi nút (nút giữa way tính 2)."""
    degree: Counter = Counter()
    for w in ways:
        for i, n in enumerate(w.nodes):
            degree[n] += 1 if i in (0, len(w.nodes) - 1) else 2
    return degree


def mapped_surface(osm: Osm):
    """Lòng đường có mép vẽ sẵn trong OSM (area:highway)."""
    parts = [osm.polygon(w) for w in osm.ways.values() if w.tags.get("area:highway", "footway") not in ("footway", "traffic_island")]
    # Khe dưới 30 cm giữa hai mảnh vẽ cạnh nhau là lỗi nét vẽ, không phải dải phân cách.
    return unary_union([p for p in parts if p is not None]).buffer(0.15, join_style="mitre").buffer(-0.15, join_style="mitre")


def build(osm: Osm, buildings: Polygon) -> Network:
    area = region().buffer(60)
    ways = [w for w in osm.ways.values()
            if w.tags.get("highway") in DRIVABLE and w.tags.get("area") != "yes" and w.tags.get("tunnel") != "yes"
            and LineString(w.xy).intersects(area)]
    degree = node_degree(ways)
    junction_nodes = [n for n, d in degree.items() if d >= 3]
    junction_tree = STRtree([Point(osm.nodes[n]) for n in junction_nodes])

    areas = [(w.tags["area:highway"], osm.polygon(w)) for w in osm.ways.values() if "area:highway" in w.tags]
    mapped = mapped_surface(osm)
    islands = unary_union([p for t, p in areas if p is not None and t == "traffic_island"])

    measured = measure_widths(ways, mapped, junction_tree, len(junction_nodes))
    obstacles = STRtree(shapely.get_parts(buildings))
    roads = [make_road(w, measured, obstacles, buildings) for w in ways]
    taper(roads)

    bridges = [r for r in roads if r.bridge]
    ground = [r for r in roads if not r.bridge]
    network = Network(roads, mapped=mapped)
    network.junctions = [osm.nodes[n] for n in junction_nodes]

    # Chỗ OSM vẽ sẵn mép đường thì theo đúng mép đó, chỉ giữ một dải hẹp quanh tim cho chắc; chỗ khác dùng dải theo bề rộng.
    pieces = [mapped] + [hug(ribbon(r.line, r.width, r.head, r.tail), r, mapped) for r in ground]
    # Đĩa tròn bịt khe hình nêm ở chỗ hai đoạn gặp nhau dưới một góc.
    half_at = defaultdict(list)
    for r in ground:
        for i, n in enumerate(r.way.nodes):
            half_at[n] += [r.width / 2] * (1 if i in (0, len(r.way.nodes) - 1) else 2)
    for n, halves in half_at.items():
        if len(halves) >= 2:
            spot = Point(osm.nodes[n])
            pieces.append(spot.buffer(min(sorted(halves)[-2], CORE if mapped.contains(spot) else 99), quad_segs=8))
    surface = unary_union(pieces)

    # Bo góc vỉa hè ở giao lộ: phép đóng hình thái, chỉ giữ phần lấp nằm sát nút giao.
    minor = {n for r in ground if r.kind not in MAJOR for n in r.way.nodes}
    # Hai nút sát nhau (chỗ quay đầu qua dải phân cách) mà bo lớn thì lấp mất đảo ở giữa.
    crowded = {junction_nodes[i] for i, j in zip(*junction_tree.query(junction_tree.geometries, predicate="dwithin", distance=22)) if i != j}
    tight = minor | crowded
    for radius, nodes in ((5.0, [n for n in junction_nodes if n not in tight]), (2.5, [n for n in junction_nodes if n in tight])):
        if nodes:
            reach = unary_union([Point(osm.nodes[n]).buffer(max(half_at.get(n) or [2]) + radius * 2.2) for n in nodes])
            closed = surface.buffer(radius, quad_segs=6).buffer(-radius, quad_segs=6)
            surface = surface.union(closed.difference(surface).intersection(reach).difference(buildings.buffer(0.3)))
    # Có đảo giao thông trong OSM vẽ trùm lên cả tim đường vòng; tim đường luôn phải chạy được.
    lanes = unary_union([r.line.buffer(min(r.width / 2, 3.0)) for r in ground])
    surface = surface.difference(islands.difference(lanes))
    surface = fill_slivers(surface)
    zones = unary_union([Point(osm.nodes[n]).buffer(max(half_at.get(n) or [2]) + 6) for n in junction_nodes])
    surface = center_up(surface, ground, mapped, zones, junction_tree, buildings)

    network.lift = DeckHeight(bridges, osm, surface)
    low, high = split_bridges(bridges, osm, network.lift)
    network.ramp, network.deck = low, high.difference(low)
    network.surface = surface.union(low)
    return network


def center_up(surface, ground, mapped, zones, junctions, buildings, allowed: float = 0.85):
    """Chỗ mép đường OSM vẽ lệch một bên hơn mức cho phép thì nới bên hẹp ra, giữ mặt đường đúng tim."""
    boundary = surface.boundary
    shapely.prepare(mapped); shapely.prepare(zones); shapely.prepare(boundary)
    patches = []
    for r in ground:
        stops = np.arange(1.0, r.line.length - 1, 1.0)
        reach, here, across = np.zeros((2, len(stops))), np.zeros((len(stops), 2)), np.zeros((len(stops), 2))
        edge = np.zeros((2, len(stops)))
        for i, at in enumerate(stops):
            c = r.line.interpolate(at)
            if not mapped.contains(c):
                continue
            q = r.line.interpolate(at + 0.5)
            d = np.array([q.x - c.x, q.y - c.y]); d /= np.hypot(*d); n = np.array([-d[1], d[0]]); o = np.array([c.x, c.y])
            here[i], across[i] = o, n
            side = [c.distance(boundary.intersection(LineString([o, o + s * n * 25]))) for s in (1, -1)]
            if not np.isfinite(side).all() or sum(side) > 1.4 * r.width:
                continue
            edge[:, i] = side
            k = int(side[0] > side[1])
            # Gần nút mà rộng hẳn ra là miệng giao lộ loe một bên, không phải tim đường lệch (cùng quy ước với verify.py).
            flare = sum(side) > 1.25 * r.width and junctions.query(c, predicate="dwithin", distance=30).size
            if zones.contains(c) or abs(side[0] - side[1]) <= 2 * allowed or flare:
                continue
            reach[k, i] = max(side) - 2 * allowed - side[k]
        # Nới dần trên 6 m ở hai đầu, để mép đường không thành răng cưa.
        for k, sign in enumerate((1, -1)):
            if len(stops) < 3 or not reach[k].any():
                continue
            grow = gaussian_filter1d(maximum_filter1d(reach[k], 7), 1.5)
            for i in np.flatnonzero((grow[:-1] > 0.02) & (grow[1:] > 0.02) & (edge[k, :-1] > 0) & (edge[k, 1:] > 0)):
                a, b = here[i], here[i + 1]
                patches.append(Polygon([a, b, b + sign * across[i + 1] * (edge[k, i + 1] + grow[i + 1]), a + sign * across[i] * (edge[k, i] + grow[i])]).buffer(0))
    return surface.union(unary_union(patches).difference(buildings)) if patches else surface


def fill_slivers(surface):
    """Lấp đảo vụn hẹp dưới 0,8 m còn kẹt giữa các làn."""
    out = []
    for poly in shapely.get_parts(surface):
        if poly.geom_type != "Polygon":  # vệt chạm nhau không diện tích
            continue
        holes = [r for r in poly.interiors if not Polygon(r).buffer(-0.4).is_empty]
        out.append(Polygon(poly.exterior, holes))
    return unary_union(out)


def measure_widths(ways, mapped, junction_tree, junction_count) -> dict:
    """Đo bề rộng thật từ mép đường vẽ sẵn: theo từng đoạn (id), và trung vị theo (tên phố, số làn) cho đoạn thiếu."""
    samples = defaultdict(list)
    boundary = mapped.boundary
    shapely.prepare(mapped)
    for w in ways:
        line = LineString(w.xy)
        for at in np.arange(1, line.length - 1, 3.0):
            p, q = line.interpolate(at), line.interpolate(at + 0.5)
            if not mapped.contains(p) or (junction_count and p.distance(junction_tree.geometries[junction_tree.nearest(p)]) < 15):
                continue
            d = np.array([q.x - p.x, q.y - p.y]); d /= np.hypot(*d)
            sides = []
            for sign in (1, -1):
                hit = boundary.intersection(LineString([(p.x, p.y), (p.x - sign * d[1] * 30, p.y + sign * d[0] * 30)]))
                sides.append(p.distance(hit) if not hit.is_empty else np.nan)
            if abs(sides[0] - sides[1]) < 3:
                samples[(w.tags.get("name"), w.tags.get("lanes"))].append(sum(sides))
                samples[w.id, None].append(sum(sides))
    return {k: float(np.median(v)) for k, v in samples.items() if len(v) >= 5 and k[0]}


def make_road(w: Way, measured: dict, obstacles: STRtree, buildings) -> Road:
    tags, kind, line = w.tags, w.tags["highway"], LineString(w.xy)
    lanes_known = tags.get("lanes", "").isdigit()
    oneway = is_oneway(tags)
    if lanes_known:
        lanes = int(tags["lanes"])
    else:
        lanes = 1 if oneway and kind not in MAJOR else DEFAULT_LANES.get(kind, 2)
    bridge = tags.get("bridge") == "yes"
    key = (tags.get("name"), tags.get("lanes"))
    if tags.get("width", "").replace(".", "", 1).isdigit():
        width, source = float(tags["width"]), "osm_width"
    elif (w.id, None) in measured or key in measured:
        width, source = measured.get((w.id, None)) or measured[key], "osm_area"
    else:
        table = WIDTH_TRUNK if kind.startswith(("primary", "trunk")) else WIDTH_MAJOR if kind in MAJOR else WIDTH_MINOR
        width, source = table.get(lanes, 3.3 * lanes), "estimate"
        if kind == "service":
            width = 3.0 if tags.get("service") == "alley" or not lanes_known else width
        if not bridge and tags.get("tunnel") != "building_passage":
            # Không để mặt đường lấn vào nhà: nhà thật cho biết lòng đường tối đa.
            clear = [p.distance(obstacles.geometries[obstacles.nearest(p)]) for p in line.interpolate(np.arange(0, line.length + 1, 3.0))]
            room = 2 * (np.percentile(clear, 25) - (1.0 if kind in MAJOR else 0.4))
            # Đường mang tên "Phố" luôn đủ cho ô tô; vài footprint vẽ lấn ra tim đường sẽ bị cắt bớt.
            street = tags.get("name", "").startswith(("Phố", "Đường")) and kind != "service"
            floor = 6.0 if kind in MAJOR and lanes >= 2 else 5.0 if street and lanes_known and lanes >= 2 else 4.0 if street else 2.4
            if room < width:
                width, source = max(room, min(floor, width)), "building_gap"
    return Road(w, line, lanes, lanes_known, oneway, round(width, 2), source, bridge)


def taper(roads: list[Road]) -> None:
    """Chỗ hai đoạn nối thẳng nhau mà khác bề rộng thì đoạn hẹp loe dần cho khớp."""
    at = defaultdict(list)
    for r in roads:
        at[r.way.nodes[0]].append((r, "head")); at[r.way.nodes[-1]].append((r, "tail"))
    for ends in at.values():
        if len(ends) == 2 and ends[0][0] is not ends[1][0]:
            (a, end_a), (b, end_b) = ends
            if a.width < b.width:
                setattr(a, end_a, b.width)
            elif b.width < a.width:
                setattr(b, end_b, a.width)


class DeckHeight:
    """Độ cao cầu vượt so với đất. Nhánh có một đầu chạm đất là dốc; các đoạn khác cao cố định."""

    def __init__(self, bridges: list[Road], osm: Osm, ground):
        grounded = {n for w in osm.ways.values() if w.tags.get("highway") in DRIVABLE and w.tags.get("bridge") != "yes" for n in w.nodes}
        self.roads = bridges
        self.ramps = {}
        touches = lambda r: (r.way.nodes[0] in grounded, r.way.nodes[-1] in grounded)
        level = unary_union([ribbon(r.line, r.width) for r in bridges if not any(touches(r))])
        for r in bridges:
            first, last = touches(r)
            if first or last:
                # Chỉ lên dốc ở đoạn tách hẳn khỏi đường dưới và chưa nhập vào vành cầu.
                self.ramps[r.way.id] = (first, self._free_from(r, first, ground), self._free_from(r, not first, level))

        # Chiếu lên tim đường gấp khúc thì quãng đường nhảy cóc ở phía trong khúc cong; tim đã làm mượt thì không.
        self.smooth = {}
        for r in bridges:
            points = shapely.get_coordinates(r.line.interpolate(np.linspace(0, r.line.length, max(int(r.line.length), 2) + 1)))
            self.smooth[r.way.id] = LineString(gaussian_filter1d(points, 5.0, axis=0, mode="nearest"))

    def along(self, r: Road, points):
        line = self.smooth[r.way.id]
        return shapely.line_locate_point(line, points) * r.line.length / line.length

    @staticmethod
    def _free_from(r: Road, first: bool, ground) -> float:
        """Quãng đường tính từ một đầu dốc tới chỗ dốc tách hẳn khỏi mặt đường `ground`."""
        for s in np.arange(2.0, 60.0, 1.0):
            at = s if first else r.line.length - s
            p, q = r.line.interpolate(at - 0.2), r.line.interpolate(at + 0.2)
            d = np.array([q.x - p.x, q.y - p.y]); d /= np.hypot(*d)
            c, half = np.array([(p.x + q.x) / 2, (p.y + q.y) / 2]), r.width / 2 * np.array([-d[1], d[0]])
            if LineString([c - half, c + half]).intersection(ground).length < 0.2:
                return float(s)
        raise ValueError(f"Dốc {r.way.id} không tách khỏi mặt đường")

    def value(self, r: Road, along):
        """Độ cao tại quãng đường `along` tính từ đầu way."""
        along = np.asarray(along, float)
        if r.way.id not in self.ramps:
            return np.full(along.shape, DECK_HEIGHT)
        first, start, end = self.ramps[r.way.id]
        t = np.clip(((along if first else r.line.length - along) - start) / (r.line.length - start - end), 0, 1)
        # Dốc đều ở giữa, bo cong 20% ở hai đầu.
        a, s = 0.2, np.minimum(t, 1 - t)
        rise = np.where(s < a, s * s / (2 * a), s - a / 2) / (1 - a)
        return DECK_HEIGHT * np.where(t <= 0.5, rise, 1 - rise)

    def __call__(self, e, n):
        e, n = np.atleast_1d(e).astype(float), np.atleast_1d(n).astype(float)
        points = shapely.points(e, n)
        total, weight = np.zeros(len(e)), np.zeros(len(e))
        best, best_d = np.zeros(len(e)), np.full(len(e), np.inf)
        for r in self.roads:
            d = shapely.distance(r.line, points)
            near = d < r.width / 2 + 12
            if not near.any():
                continue
            value = self.value(r, self.along(r, points[near]))
            closer = d[near] < best_d[near]
            index = np.flatnonzero(near)
            best[index[closer]], best_d[index[closer]] = value[closer], d[near][closer]
            # Chỉ các làn thật sự phủ lên điểm mới góp phần, nên hàm liên tục ở chỗ nhập làn.
            w = np.maximum(r.width / 2 + 0.6 - d[near], 0) ** 2
            total[index] += w * value; weight[index] += w
        return np.where(weight > 1e-9, total / np.maximum(weight, 1e-9), best)


def split_bridges(bridges: list[Road], osm: Osm, height: DeckHeight):
    low, high = [], []
    for r in bridges:
        fine = np.linspace(0, r.line.length, max(int(r.line.length), 2) + 1)
        is_low = height.value(r, fine) < ABUTMENT
        start = 0
        for i in range(1, len(fine) + 1):
            if i == len(fine) or is_low[i] != is_low[start]:
                piece = substring(r.line, fine[start], fine[min(i, len(fine) - 1)])
                if piece.length > 0.5:
                    (low if is_low[start] else high).append(ribbon(piece, r.width))
                start = i
    joints = defaultdict(list)
    for r in bridges:
        for n in (r.way.nodes[0], r.way.nodes[-1]):
            joints[n].append(r.width / 2)
    high += [Point(osm.nodes[n]).buffer(min(v), quad_segs=8) for n, v in joints.items() if len(v) >= 2]
    low, high = unary_union(low), unary_union(high)
    # Vuốt chỗ đổi bề rộng, gọt mấu nhọn. Làm trên cả khối để mối nối cầu và dốc vẫn khít.
    smooth = low.union(high).buffer(4).buffer(-5.5).buffer(1.5)
    return low, smooth.difference(low).union(high.intersection(low.buffer(4)))
