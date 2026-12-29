"""Vạch sơn: nối các đoạn cùng phố thành tuyến liền, chia làn theo mép đường thật, chừa giao lộ và vạch sang đường.

OSM cắt một phố thành nhiều đoạn 4 đến 100 m. Vẽ vạch theo từng đoạn thì nhịp vạch bị vỡ và chỗ đổi số làn bị gãy,
nên ở đây vẽ theo cả tuyến. Số làn đổi giữa đoạn đường thông thì vạch chuyển dần trong 40 m, làn mất đi nằm bên phải (giả định).
"""
from __future__ import annotations

from collections import defaultdict

import numpy as np
import shapely
from scipy.ndimage import gaussian_filter1d, percentile_filter
from shapely import LineString, Point, Polygon, STRtree, unary_union

import roads as roadnet

DASH, GAP, HALF = 3.0, 6.0, 0.075
BLEND = 20.0  # nửa chiều dài đoạn chuyển số làn
ARROW_BEFORE = 9.0  # tâm mũi tên cách chỗ hết vạch
QUIET = {"service", "pedestrian"}  # lối vào sân, ngõ: vạch chạy qua, không coi là giao lộ
HEAD = [(0.38, 0.4), (0, 1.6), (-0.38, 0.4)]
SHAFT = Polygon([(-0.08, -1.6), (0.08, -1.6), (0.08, 0.45), (-0.08, 0.45)])
TURN = unary_union([Polygon([(-0.08, -1.6), (0.08, -1.6), (0.08, 0.3), (-0.45, 0.3), (-0.45, 0.14), (-0.08, 0.14)]), Polygon([(-0.4, -0.16), (-1.0, 0.22), (-0.4, 0.6)])])
ARROWS = {"through": unary_union([SHAFT, Polygon(HEAD)]), "left": TURN, "right": shapely.transform(TURN, lambda p: p * [-1, 1])}


def chains(roads):
    """Danh sách tuyến; mỗi tuyến là [(đường, đi xuôi?)]. Nối khi cùng tên, cùng kiểu cầu, gần thẳng hàng."""
    pool = [r for r in roads if r.kind in roadnet.MAJOR and r.way.tags.get("lane_markings") != "no" and not r.way.tags.get("junction")]
    ends = defaultdict(list)
    for r in pool:
        ends[r.way.nodes[0]].append((r, True)); ends[r.way.nodes[-1]].append((r, False))

    def heading(r, at_start, leaving):
        a, b = (r.line.interpolate(0), r.line.interpolate(min(8, r.line.length))) if at_start else (r.line.interpolate(r.line.length), r.line.interpolate(max(r.line.length - 8, 0)))
        d = np.array([b.x - a.x, b.y - a.y]); d /= np.hypot(*d)
        return d if leaving else -d

    def follow(r, forward, used):
        """Đoạn kế tiếp sau r khi đi theo chiều forward."""
        node = r.way.nodes[-1 if forward else 0]
        came = heading(r, not forward, False)
        best, score = None, np.cos(np.radians(40))
        for other, at_start in ends[node]:
            if id(other) in used or other.way.tags.get("name") != r.way.tags.get("name") or other.bridge != r.bridge or other.oneway != r.oneway or (r.oneway and at_start != forward):
                continue
            fit = float(heading(other, at_start, True) @ came)
            if fit > score:
                best, score = (other, at_start), fit
        return best

    used, out = set(), []
    for r in sorted(pool, key=lambda r: -r.line.length):
        if id(r) in used:
            continue
        used.add(id(r)); chain = [(r, True)]
        while step := follow(*chain[-1], used):
            used.add(id(step[0])); chain.append(step)
        while step := follow(chain[0][0], not chain[0][1], used):
            used.add(id(step[0])); chain.insert(0, (step[0], not step[1]))
        out.append(chain)
    return out


def spans(mask):
    edge = np.flatnonzero(np.diff(np.concatenate([[0], mask.astype(int), [0]])))
    return list(zip(edge[::2], edge[1::2]))


class Line:
    """Một tuyến đã chia điểm mỗi 1 m, kèm mép trái, mép phải, số làn, vùng giao lộ."""

    def __init__(self, chain, branches, crossings, network):
        xy, owner = [], []
        for r, forward in chain:
            p = np.array(r.line.coords)[:: 1 if forward else -1]
            xy += p[:-1].tolist(); owner += [(r, forward)] * (len(p) - 1)
        xy.append(p[-1].tolist())
        xy = np.array(xy)
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
        n = self.n = max(int(s[-1]), 3)
        at = np.linspace(0, s[-1], n)
        dense = np.column_stack([np.interp(at, s, xy[:, k]) for k in (0, 1)])
        pad = min(12, n - 1)
        wide = np.vstack([2 * dense[0] - dense[pad:0:-1], dense, 2 * dense[-1] - dense[-2:-pad - 2:-1]])
        self.p = gaussian_filter1d(wide, 3.0, axis=0)[pad:pad + n]
        d = np.gradient(self.p, axis=0); self.d = d / np.hypot(*d.T)[:, None]
        self.left = np.column_stack([-self.d[:, 1], self.d[:, 0]])
        index = np.clip(np.searchsorted(s, at, side="right") - 1, 0, len(owner) - 1)
        self.road = [owner[i] for i in index]
        self.bridge, self.oneway = chain[0][0].bridge, chain[0][0].oneway
        nominal = np.array([r.width for r, _ in self.road])
        side = np.column_stack([nominal, nominal]) / 2
        mouth = np.zeros(n, bool)
        if not self.bridge:
            inside = shapely.contains_xy(network.mapped, self.p)
            for k, sign in enumerate((1, -1)):
                rays = shapely.linestrings(np.stack([self.p, self.p + sign * self.left * 30], axis=1))
                hit = shapely.distance(shapely.points(self.p), shapely.intersection(rays, network.surface.boundary))
                hit = np.where(np.isfinite(hit), hit, 30.0)
                base = percentile_filter(np.where(inside, hit, side[:, k]), 30, size=min(41, n), mode="nearest")
                fits = hit <= base + 1.2
                mouth |= inside & ~fits
                good = ~inside | fits
                if good.any():
                    side[:, k] = np.interp(np.arange(n), np.flatnonzero(good), np.where(inside, hit, side[:, k])[good])
        self.side = gaussian_filter1d(side, 5.0, axis=0, mode="nearest")

        # Vùng không kẻ vạch: giao lộ thật và vạch sang đường.
        nodes = {}
        for r, _ in chain:
            for node, point in zip(r.way.nodes, r.way.xy):
                nodes[node] = point
        mine = {id(r) for r, _ in chain}
        self.junction, zone = np.zeros(n, bool), np.zeros(n, bool)
        steps = np.arange(n)
        for node, point in nodes.items():
            others = [r for r in branches[node] if id(r) not in mine]
            real = [r for r in others if r.kind not in QUIET]
            if not real or (len(others) == 1 and others[0].way.tags.get("name") == chain[0][0].way.tags.get("name") and node in (chain[0][0].way.nodes[0], chain[-1][0].way.nodes[-1], chain[0][0].way.nodes[-1], chain[-1][0].way.nodes[0]) and others[0].bridge != self.bridge):
                continue
            i = int(np.hypot(*(self.p - point).T).argmin())
            near = np.abs(steps - i) <= max(r.width for r in real) / 2 + 3
            for a, b in spans(mouth):  # miệng phố bên thường lệch khỏi nút vài mét
                if a <= i + 12 and b >= i - 12:
                    near[max(a, i - 35):min(b, i + 35)] = True
            zone |= near; self.junction |= near
        mid = LineString(self.p)
        for line in crossings:
            if not self.bridge and line.intersects(mid):
                c = line.intersection(mid).centroid
                zone |= np.abs(steps - int(np.hypot(*(self.p - [c.x, c.y]).T).argmin())) <= 3.5
        for a, b in spans(~zone):
            if b - a < 12 and a > 0 and b < n:  # khoảng quá ngắn giữa hai vùng: để trống cho gọn
                zone[a:b] = True
        self.zone = zone
        self.lanes = self.smooth_lanes(np.array([r.lanes for r, _ in self.road], float))

    def smooth_lanes(self, lanes):
        out = lanes.copy()
        for c in np.flatnonzero(np.diff(lanes)) + 1:
            before, after = lanes[c - 1], lanes[c]
            near = [(a, b) for a, b in spans(self.zone) if a - BLEND <= c <= b + BLEND]
            if near:  # có giao lộ sát bên: đổi số làn trong giao lộ, hai phía đều kẻ gọn
                a, b = min(near, key=lambda z: abs((z[0] + z[1]) / 2 - c)); m = int((a + b) // 2)
                out[min(m, c):max(m, c)] = before if m > c else after
            else:
                a, b = int(max(c - BLEND, 0)), int(min(c + BLEND, self.n))
                out[a:b] = np.linspace(before, after, b - a)
        return out

    def point(self, i, offset):
        """Điểm cách mép trái offset mét."""
        return self.p[i] + self.left[i] * (self.side[i, 0] - offset)

    def shapes(self):
        width = self.side.sum(axis=1)
        for a, b in spans(~self.zone):
            count = int((b - 1 - a + GAP) // (DASH + GAP))
            if count < 1:
                continue
            first = int(a + (b - 1 - a - count * (DASH + GAP) + GAP) / 2)
            for j in range(count):
                i = first + j * int(DASH + GAP); e = min(i + int(DASH), self.n - 1)
                for k in range(1, int(np.ceil(max(self.lanes[i], self.lanes[e]) - 1e-6))):
                    u, v = k * width[i] / self.lanes[i], k * width[e] / self.lanes[e]
                    if min(width[i] - u, width[e] - v) < 2.3 or min(width[i] / self.lanes[i], width[e] / self.lanes[e]) < 2.3:
                        continue
                    yield Polygon([self.point(i, u - HALF), self.point(e, v - HALF), self.point(e, v + HALF), self.point(i, u + HALF)])
            for at, forward, ahead in ((b - 1 - ARROW_BEFORE, True, b), (a + ARROW_BEFORE, False, a - 1)):
                if b - a >= 25 and 0 <= ahead < self.n and self.leads_to_junction(ahead, forward):
                    yield from self.arrows(int(round(at)), forward)

    def leads_to_junction(self, i, forward):
        """Vùng trống ngay phía trước có phải giao lộ không (hay chỉ là vạch sang đường)."""
        a, b = next(z for z in spans(self.zone) if z[0] <= i < z[1])
        return bool(self.junction[a:b].any())

    def arrows(self, i, forward):
        road, along = self.road[i]
        lanes = int(round(self.lanes[i]))
        if lanes < 2 or (self.oneway and not forward):
            return
        mine = [k for k in range(lanes) if self.oneway or (k >= lanes / 2) == forward]  # đi bên phải
        suffix = "" if self.oneway else ":forward" if along == forward else ":backward"
        marks = road.way.tags.get("turn:lanes" + suffix, "").split("|")
        width = self.side[i].sum() / self.lanes[i]
        d = self.d[i] * (1 if forward else -1); right = np.array([d[1], -d[0]])
        for order, k in enumerate(mine if forward else mine[::-1]):
            c = self.point(i, (k + 0.5) * width)
            wanted = marks[order].replace("slight_", "").split(";") if len(marks) == len(mine) else ["through"]
            shape = unary_union([ARROWS[t] for t in wanted if t in ARROWS] or [ARROWS["through"]])
            yield shapely.transform(shape, lambda p: c + p[:, [0]] * right + p[:, [1]] * d)


def zebra(line):
    for at in np.arange(0.6, line.length - 0.5, 1.0):
        a, b = line.interpolate(at - 0.1), line.interpolate(at + 0.1)
        d = np.array([b.x - a.x, b.y - a.y]); d /= np.hypot(*d); n = np.array([-d[1], d[0]]); c = np.array([a.x, a.y])
        yield Polygon([c - d * 0.25 - n * 1.5, c + d * 0.25 - n * 1.5, c + d * 0.25 + n * 1.5, c - d * 0.25 + n * 1.5])


def build(osm, network):
    """[(trên cầu?, hình)], số vạch sang đường, các tuyến đã chia điểm."""
    ground = network.surface.difference(network.ramp)
    crossings = [part for w in osm.ways.values() if w.tags.get("footway") == "crossing" and w.tags.get("crossing:markings") != "no"
                 for part in shapely.get_parts(LineString(w.xy).intersection(ground)) if part.geom_type == "LineString" and part.length >= 3]
    branches = defaultdict(list)
    for r in network.roads:
        for node in r.way.nodes:
            branches[node].append(r)
    shapely.prepare(network.mapped)
    lines = [Line(c, branches, crossings, network) for c in chains(network.roads) if sum(r.line.length for r, _ in c) > 5]
    shapes = [(line.bridge, shape) for line in lines for shape in line.shapes()]
    return shapes + [(False, s) for c in crossings for s in zebra(c)], len(crossings), lines
