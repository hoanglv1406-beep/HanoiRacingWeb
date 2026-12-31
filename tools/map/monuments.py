"""Hình chi tiết của sáu công trình quanh hồ, mỗi cái hai mức (gần, xa). Chỉ để nhìn: va chạm và phép đo vẫn dùng khối của landmarks.py.

Vị trí, hướng, mặt bằng: OSM. Chiều cao: như landmarks.py (nguồn ghi ở đó). Hoa văn, số cột, tỉ lệ từng phần: nhìn ảnh tham khảo mà dựng, không đo.
Ra: data/build/monuments.glb, các node `<tên>_gan` và `<tên>_xa`. Dùng: python tools/map/monuments.py
"""
from __future__ import annotations

import json
import pickle
import sys

import numpy as np
import shapely
from shapely import LineString, Point, Polygon, STRtree

from common import BUILD, PUBLIC, load_osm
from kit import ATLAS, FACADE, FLAG, GLASS, GLYPHS, METAL, PLASTER, RAILS, SMOOTH, STONE, TILE, Kit, srgb, write_glb
from landmarks import Frame
from mesh import Mesh, triangulate
import houses as H

DARK, TILES, RIDGE = srgb("#17150f"), srgb("#8c4a35"), srgb("#8f8778")


class F:
    """Hệ trục: gốc (đông, bắc, cao), u dọc tường sang phải khi nhìn từ ngoài, d nhô ra ngoài."""

    def __init__(self, o, a):
        self.o, self.a = np.asarray(o, float), np.asarray(a, float) / np.hypot(*a); self.n = np.array([self.a[1], -self.a[0]])
        self._u, self._d, self._z = np.append(self.a, 0), np.append(self.n, 0), np.array([0, 0, 1.0])

    def __call__(self, u, d, z): return self.o + self._u * u + self._d * d + self._z * z
    def move(self, u=0.0, d=0.0, z=0.0): return F(self(u, d, z), self.a)

    def sides(self, hu, hv):
        """Bốn mặt của khối hộp tâm ở gốc: (hệ trục từ mép trái, bề dài)."""
        a, n = self.a, self.n
        return [(F(self(-hu, hv, 0), a), 2 * hu), (F(self(hu, hv, 0), -n), 2 * hv), (F(self(hu, -hv, 0), -a), 2 * hu), (F(self(-hu, -hv, 0), n), 2 * hv)]


class Builder(Kit):
    def __init__(self, fine: bool):
        super().__init__(); self.fine = fine

    def beam(self, p, q, w, h, color, kind=SMOOTH, caps=False):
        p, q = np.asarray(p, float), np.asarray(q, float); d = (q - p) / np.linalg.norm(q - p); s = np.cross(d, [0, 0, 1.0]); s = s / np.linalg.norm(s) if np.linalg.norm(s) > 1e-6 else np.array([1.0, 0, 0]); t = np.cross(s, d); s, t = s * w / 2, t * h / 2
        ring = [s - t, s + t, -s + t, -s - t]
        for i in range(4): a, b = ring[i], ring[(i + 1) % 4]; self.quad(p + a, q + a, q + b, p + b, color, kind)
        if caps: self.quad(*(q + r for r in ring), color, kind); self.quad(*(p + r for r in ring[::-1]), color, kind)

    def face(self, f, shape, d, color, kind=PLASTER):
        """Mặt phẳng hình bất kỳ trong mặt tường (u, z)."""
        parts = [g for g in shapely.get_parts(shape) if g.geom_type == "Polygon" and g.area > 1e-4]
        if parts: tri, _ = triangulate(parts); self.tri(np.array([[f(u, d, z) for u, z in t] for t in tri]), color, kind, tri)

    def opening(self, center, width, base, spring, rise, pointed=False):
        n = 9 if self.fine else 5; x = np.linspace(-1, 1, n); y = 1 - np.abs(x) ** 1.35 if pointed else np.sqrt(np.clip(1 - x * x, 0, 1))
        return np.array([[center - width / 2, base], *np.column_stack([center + x * width / 2, spring + rise * y]), [center + width / 2, base]])

    def wall(self, f, long, z0, z1, holes, color, kind=PLASTER, depth=0.5, back=DARK, backing=PLASTER):
        """Tường có ô vòm thật: lỗ, thành ô, nền tối phía sau."""
        shape = shapely.box(0, z0, long, z1)
        for h in holes: shape = shape.difference(Polygon(h))
        self.face(f, shape, 0, color, kind)
        for h in holes:
            for (u0, a), (u1, b) in zip(h[:-1], h[1:]):
                if abs(u0 - u1) + abs(a - b) > 1e-6: self.quad(f(u0, 0, a), f(u0, -depth, a), f(u1, -depth, b), f(u1, 0, b), color * 0.8, kind)
            if back is not None: self.face(f, Polygon(h), -depth, back, backing)

    def roof(self, f, hu, hv, z0, z1, ridge, lift=0.0, bend=1.5, color=TILES, kind=TILE, horns=0.0, ribs=0.16, soffit=0.8):
        """Mái cong bốn phía: chân mái ở z0, đỉnh z1, nóc dài 2 x ridge, góc hất lên `lift`; `horns` là đầu đao."""
        m, n = (10, 5) if self.fine else (4, 2); s, t = np.linspace(-1, 1, m + 1), np.linspace(0, 1, n + 1)
        def at(side, s, t):
            a, b = hu + (ridge - hu) * t, hv * (1 - t); z = z0 + (z1 - z0) * t ** bend + lift * np.abs(s) ** 3.2 * (1 - t) ** 2
            return f(*{0: (s * a, b), 1: (a, -s * b), 2: (-s * a, -b), 3: (-a, s * b)}[side], z)
        for side in range(4):
            half = hu if side % 2 == 0 else hv
            for i in range(m):
                for j in range(n):
                    a, b, c, d = at(side, s[i], t[j]), at(side, s[i + 1], t[j]), at(side, s[i + 1], t[j + 1]), at(side, s[i], t[j + 1]); w, h = s[i + 1] * half, np.hypot(hv, z1 - z0) / n
                    self.quad(a, b, c, d, color, kind, [(s[i] * half, j * h), (w, j * h), (w, (j + 1) * h), (s[i] * half, (j + 1) * h)])
                a, b = at(side, s[i], 0), at(side, s[i + 1], 0); drop = np.array([0, 0, -0.14]); self.quad(a + drop, b + drop, b, a, color * 0.55, SMOOTH)
                k = 1 - soffit / max(half, soffit * 1.01); mid = f(0, 0, z0 - 0.14); inner = lambda p: mid + (p + drop - mid) * [k, k, 0]
                if self.fine: self.quad(inner(a), inner(b), b + drop, a + drop, srgb("#4a3022"), SMOOTH)
            if ribs:
                line = [at(side, 1.0, v) + [0, 0, ribs * 0.4] for v in t]
                for p, q in zip(line[:-1], line[1:]):
                    if np.linalg.norm(q - p) > 1e-3: self.beam(p, q, ribs, ribs * 1.3, RIDGE, STONE)
                if horns and self.fine:  # đầu đao cong ngược
                    out = (line[0] - line[1]) * [1, 1, 0]; out /= np.linalg.norm(out); path = [line[0], line[0] + out * horns * 0.5 + [0, 0, horns * 0.35], line[0] + out * horns * 0.62 + [0, 0, horns * 0.85], line[0] + out * horns * 0.35 + [0, 0, horns * 1.1]]
                    for k, (p, q) in enumerate(zip(path[:-1], path[1:])): self.beam(p, q, ribs * (1 - 0.22 * k), ribs * (1.2 - 0.25 * k), RIDGE, STONE, caps=True)
        if ribs and ridge > 0.05:
            self.beam(f(-ridge, 0, z1 + ribs * 0.7), f(ridge, 0, z1 + ribs * 0.7), ribs * 1.2, ribs * 2.2, RIDGE, STONE, caps=True)
            if self.fine and horns:
                for g in (-1, 1): self.beam(f(g * ridge, 0, z1 + ribs), f(g * (ridge + horns * 0.35), 0, z1 + horns * 0.8), ribs, ribs * 1.4, RIDGE, STONE, caps=True); self.beam(f(g * (ridge + horns * 0.35), 0, z1 + horns * 0.8), f(g * (ridge - horns * 0.1), 0, z1 + horns * 1.15), ribs * 0.8, ribs, RIDGE, STONE, caps=True)

    def column(self, f, u, d, r, z0, z1, color, kind=PLASTER, plain=False):
        sides = 12 if self.fine else 6
        self.lathe(f, u, d, [(r, z0), (r * 0.86, z1)] if plain or not self.fine else [(r * 1.35, z0), (r * 1.35, z0 + r * 0.5), (r, z0 + r * 0.8), (r * 0.86, z1 - r * 1.2), (r * 1.25, z1 - r * 0.6), (r * 1.25, z1)], color, kind, sides=sides, cap=False)

    def bays(self, f, long, levels, color, bay=3.6, margin=0.4, trim=None, proud=0.12, kind=PLASTER):
        """Tường nhiều gian: levels là (z0, z1, ô cửa hoặc None). `trim` là màu trụ áp tường giữa các gian."""
        count = max(1, round((long - 2 * margin) / bay)); w = (long - 2 * margin) / count
        for k, (z0, z1, cell) in enumerate(levels):
            if cell is None or long < 2.2: self.quad(f(0, 0, z0), f(long, 0, z0), f(long, 0, z1), f(0, 0, z1), color, kind); continue
            for a, b in ((0, margin), (long - margin, long)):
                if margin > 0: self.quad(f(a, 0, z0), f(b, 0, z0), f(b, 0, z1), f(a, 0, z1), color, kind)
            for i in range(count):
                c = cell + (i * 7 + k * 3 + int(long)) % 3 // 2; u = margin + i * w; self.quad(f(u, 0, z0), f(u + w, 0, z0), f(u + w, 0, z1), f(u, 0, z1), color, FACADE, Kit.atlas((c % 8 * 256, c // 8 * 256, 256, 256)))
        if trim is not None and self.fine and long > 4:
            for i in range(count + 1): u = np.clip(margin + i * w, 0.25, long - 0.25); self.box(f, u - 0.22, u + 0.22, 0, proud, levels[0][0], levels[-1][1], trim, skip="btd")

    def band(self, f, long, z0, z1, out, color, kind=PLASTER, ends=True):
        self.box(f, -out if ends else 0, long + out if ends else long, 0, out, z0, z1, color, kind, skip="b")

    def rail(self, f, u0, u1, d, z, style=2, high=0.95):
        n = max(1, int(np.ceil((u1 - u0) / 4)))
        for k in range(n): a, b = u0 + (u1 - u0) * k / n, u0 + (u1 - u0) * (k + 1) / n; self.quad(f(a, d, z), f(b, d, z), f(b, d, z + high), f(a, d, z + high), np.ones(3), ATLAS, Kit.atlas(RAILS[style], (b - a) / 4), both=True)

    def cap(self, poly, z, color, kind=STONE):
        tri, _ = triangulate(shapely.get_parts(poly)); self.tri(np.concatenate([tri, np.full((*tri.shape[:2], 1), z)], 2), color, kind, tri)


def edges(poly):
    """(hệ trục, dài) của từng cạnh; gốc ở cao độ 0."""
    xy = np.asarray(shapely.geometry.polygon.orient(poly).exterior.coords)
    return [(F((*a, 0.0), b - a), float(np.hypot(*(b - a)))) for a, b in zip(xy[:-1], xy[1:]) if np.hypot(*(b - a)) > 0.05]


class Site:
    def __init__(self):
        self.osm = load_osm(); self.spots = {m["name"]: m["position"][1] for m in json.loads((PUBLIC / "manifest.json").read_text(encoding="utf-8"))["landmarks"]}
        t = np.concatenate([np.fromfile(BUILD / "decoded" / f"{n}.f64").reshape(-1, 3, 3) for n in ("ground", "sidewalk")]); self.t = t; self.tree = STRtree(shapely.polygons(np.stack([t[..., 0], -t[..., 2]], 2)))

    def ground(self, e, n):
        """Cao độ mặt đất thật trong game."""
        hit = self.tree.query(Point(e, n), predicate="intersects")
        if not len(hit): raise ValueError(f"không có đất ở {e:.1f}, {n:.1f}")
        a, b, c = self.t[hit[0]]; k = np.cross(b - a, c - a); return float(a[1] - (k[0] * (e - a[0]) + k[2] * (-n - a[2])) / k[1])

    def poly(self, way): return self.osm.polygon(self.osm.ways[way])


def center_frame(poly, z, toward=None):
    f, lu, lv = Frame.of(Mesh(), poly, z, toward); return F((*f.o, z), f.u), lu, lv


# ---------------------------------------------------------------- từng công trình

def rua(k, site):
    f, lu, lv = center_frame(site.poly(178995269), site.spots["Tháp Rùa"]); old, pale, p = srgb("#c2bcac"), srgb("#aea898"), 0.8
    k.box(f, -lu / 2 - 0.55, lu / 2 + 0.55, -lv / 2 - 0.55, lv / 2 + 0.55, -0.6, p - 0.35, pale, STONE, skip="d"); k.box(f, -lu / 2 - 0.28, lu / 2 + 0.28, -lv / 2 - 0.28, lv / 2 + 0.28, p - 0.35, p, old, STONE, skip="d")
    for (hu, hv), z0, z1, scale in (((3.14, 2.27), p, p + 3.1, 1.0), ((2.4, 1.82), p + 3.1, p + 5.16, 0.68)):
        for i, (g, long) in enumerate(f.sides(hu, hv)):
            spots = [(long * q, w) for q, w in (((0.17, 0.82), (0.5, 1.35), (0.83, 0.82)) if i % 2 == 0 else ((0.28, 0.85), (0.72, 0.85)))]
            holes = [k.opening(u, w * (1 if scale == 1 else 0.8), z0 + (0.02 if scale == 1 else 0.12), z0 + 1.45 * scale, (0.95 if w > 1 else 0.72) * scale, True) for u, w in spots]; k.wall(g, long, z0, z1, holes, old, STONE, 0.42)
            if k.fine:
                for u, w in spots:  # gờ chân vòm
                    w *= 1 if scale == 1 else 0.8
                    for s in (-1, 1): k.box(g, u + s * (w / 2 + 0.1) - 0.09, u + s * (w / 2 + 0.1) + 0.09, 0, 0.06, z0 + 1.38 * scale, z0 + 1.5 * scale, pale, STONE, skip="b")
        for out, a, b in ((0.1, 0.42, 0.3), (0.2, 0.3, 0.16), (0.32, 0.16, 0.0)): k.box(f, -hu - out, hu + out, -hv - out, hv + out, z1 - a, z1 - b, old, STONE)
        for g, long in f.sides(hu + 0.16, hv + 0.16):  # lan can thấp có trụ
            k.box(g, 0, long, -0.12, 0, z1 + 0.28, z1 + 0.36, old, STONE)
            for u in np.linspace(0.08, long - 0.08, 7 if k.fine else 3): k.box(g, u - 0.08, u + 0.08, -0.16, 0, z1, z1 + (0.55 if u < 0.1 or u > long - 0.1 else 0.3), old, STONE, skip="d")
    hu, hv, z = 1.48, 1.05, p + 5.16
    for i, (g, long) in enumerate(f.sides(hu, hv)): k.wall(g, long, z, z + 1.2, [k.opening(long / 2, 0.62, z + 0.3, z + 0.62, 0.3)], old, STONE, 0.3)
    k.box(f, -hu - 0.14, hu + 0.14, -hv - 0.14, hv + 0.14, z + 1.1, z + 1.22, old, STONE)
    k.roof(f, hu + 0.5, hv + 0.5, z + 1.2, z + 1.72, 1.0, 0.24, color=srgb("#6b5d50"), horns=0.42, ribs=0.1, soffit=0.4); k.box(f, -1.0, 1.0, -0.62, 0.62, z + 1.5, z + 1.95, old, STONE, skip="d")
    k.roof(f, 1.35, 0.98, z + 1.92, z + 2.6, 0.72, 0.26, color=srgb("#6b5d50"), horns=0.5, ribs=0.1, soffit=0.35)
    if k.fine: k.lathe(f, 0, 0, [(0.1, z + 2.62), (0.2, z + 2.76), (0.05, z + 2.95), (0.02, z + 3.1)], RIDGE, STONE, 8)


RED, DECK = srgb("#c23a20"), srgb("#b98f66")


def huc(k, site):
    way = site.osm.ways[9566542]; line = LineString(way.xy); a, b = way.xy[0], way.xy[-1]; f = F((*a, 0.0), b - a); long = line.length
    ends = [site.ground(*(p + (q - p) / long * -1.0)) for p, q in ((a, b), (b, a))]
    deck = lambda s: ends[0] + 0.06 + (ends[1] - ends[0]) * s / long + 0.9 * np.sin(np.pi * np.clip(s / long, 0, 1)); half, stops = 1.5, np.linspace(0, long, 31 if k.fine else 11)
    for s0, s1 in zip(stops[:-1], stops[1:]):
        z0, z1 = float(deck(s0)), float(deck(s1)); P = lambda s, d, z: f(s, d, (z0 if s == s0 else z1) + z)
        n = 5 if k.fine else 1
        for i in range(n):  # ván ngang, xen kẽ đậm nhạt
            u0, u1 = s0 + (s1 - s0) * i / n, s0 + (s1 - s0) * (i + 1) / n; w0, w1 = (z0 + (z1 - z0) * v / n for v in (i, i + 1)); k.quad(f(u0, half, w0), f(u1, half, w1), f(u1, -half, w1), f(u0, -half, w0), DECK * (0.86 + 0.09 * ((i * 3 + int(s0 * 5)) % 4)), SMOOTH)
        for d in (-half, half):
            k.beam(P(s0, d, -0.16), P(s1, d, -0.16), 0.14, 0.34, RED); k.beam(P(s0, d, 1.0), P(s1, d, 1.0), 0.11, 0.09, RED); k.beam(P(s0, d, 0.2), P(s1, d, 0.2), 0.07, 0.07, RED)
            if k.fine: k.beam(P(s0, d, 0.24), P(s1, d, 0.96), 0.05, 0.06, RED); k.beam(P(s0, d, 0.96), P(s1, d, 0.24), 0.05, 0.06, RED); k.beam(P(s0, d, 0.62), P(s1, d, 0.62), 0.045, 0.05, RED)
        k.quad(P(s0, -half, -0.3), P(s1, -half, -0.3), P(s1, half, -0.3), P(s0, half, -0.3), RED * 0.6, SMOOTH)
    for s in stops:
        for d in (-half, half): z = float(deck(s)); k.box(f, s - 0.075, s + 0.075, d - 0.075, d + 0.075, z - 0.1, z + 1.16, RED, SMOOTH, skip="d"); k.fine and k.box(f, s - 0.1, s + 0.1, d - 0.1, d + 0.1, z + 1.16, z + 1.22, RED, SMOOTH)
    rows = {}
    for i in range(1547378101, 1547378133):
        if i in site.osm.ways: c = site.poly(i).centroid; q = np.array([c.x, c.y]) - a; s, d = float(q @ f.a), float(q @ f.n); k.lathe(f, s, d, [(0.17, -3.0), (0.15, float(deck(s)) - 0.3)], RED, SMOOTH, 8 if k.fine else 5, cap=False); rows.setdefault(round(s / 1.6), []).append((s, d))
    for row in rows.values():  # xà nối từng cặp cột
        if len(row) > 1: s = np.mean([r[0] for r in row]); z = float(deck(s)); k.beam(f(s, -half - 0.2, z - 0.42), f(s, half + 0.2, z - 0.42), 0.2, 0.24, RED, caps=True); k.fine and k.beam(f(s, min(r[1] for r in row), z - 1.25), f(s, max(r[1] for r in row), z - 1.25), 0.1, 0.14, RED)


def ngoc_son(k, site):
    poly = site.poly(178995262); g = site.spots["Đền Ngọc Sơn"]; wall, wood, grey = srgb("#d3b77c"), srgb("#5b3423"), srgb("#a39e93")
    # Đền chính: tường theo mặt bằng OSM, mặt trước nhìn về đình Trấn Ba (phía nam) là dãy cửa gỗ.
    for e, long in edges(poly):
        e = e.move(z=g); front = e.n @ np.array([0.16, -0.99]) > 0.8; k.bays(e, long, [(-0.5, 0.45, None), (0.45, 4.2, H.PLANKS if front else H.SHUT_BROWN)], wall, 3.0, 0.3, trim=wood if front else None)
        k.band(e, long, -0.5, 0.45, 0.35, srgb("#a59f92"), STONE); k.band(e, long, 4.0, 4.3, 0.12, wood, SMOOTH)
    f, lu, lv = center_frame(poly, g); k.roof(f, lu / 2 + 0.9, lv / 2 + 0.9, 4.1, 7.4, lu / 4, 0.55, horns=0.9, soffit=1.2)
    for e, long in f.sides(lu / 4 + 0.4, lv / 5 + 0.2): k.bays(e, long, [(5.6, 8.7, H.SMALL)], wall, 3.0, 0.3, trim=wood)
    k.roof(f, lu / 4 + 1.7, lv / 5 + 1.6, 8.5, 11.8, lu / 6, 0.6, horns=1.0, soffit=1.0)
    # Đình Trấn Ba: hai tầng mái, tám cột, không tường.
    pav = site.poly(178995271); p, lu, lv = center_frame(pav, site.ground(pav.centroid.x, pav.centroid.y)); k.box(p, -lu / 2, lu / 2, -lv / 2, lv / 2, -0.6, 0.45, srgb("#a59f92"), STONE, skip="d")
    for u in (-1, 1):
        for v in (-1, 1): k.box(p, u * lu * 0.4 - 0.19, u * lu * 0.4 + 0.19, v * lv * 0.4 - 0.19, v * lv * 0.4 + 0.19, 0.45, 3.5, grey, STONE, skip="td"); k.column(p, u * lu * 0.2, v * lv * 0.2, 0.2, 0.45, 5.0, wood, SMOOTH)
    k.roof(p, lu / 2 + 0.1, lv / 2 + 0.1, 3.4, 4.9, lu / 4, 0.42, horns=0.7); k.box(p, -lu / 4.2, lu / 4.2, -lv / 4.2, lv / 4.2, 4.3, 5.0, wood, SMOOTH, skip="td"); k.roof(p, lu / 3.4, lv / 3.4, 4.9, 6.5, lu / 8, 0.42, horns=0.7)
    # Lầu Đắc Nguyệt: cổng ở đầu cầu phía đảo.
    xy = site.osm.ways[9566542].xy; west, east = (xy[0], xy[-1]) if xy[0][0] < xy[-1][0] else (xy[-1], xy[0]); out = (east - west) / np.linalg.norm(east - west); c = west - out * 2.0; z = site.ground(*c); q = F((*c, z), np.array([-out[1], out[0]])); hu, hv = 2.3, 1.25
    for i, (e, long) in enumerate(q.sides(hu, hv)):
        k.wall(e, long, -0.4, 3.5, [k.opening(long / 2, 1.75, -0.4, 2.35, 0.25)] if i % 2 == 0 else [], grey, STONE, 1.1, back=None if i % 2 == 0 else DARK)
        k.wall(e, long, 3.5, 5.3, [np.array([[long / 2 + 0.55 * np.sin(t), 4.45 - 0.55 * np.cos(t)] for t in np.linspace(0, -2 * np.pi, 17)])] if i % 2 == 0 else [], srgb("#b8b3a7"), STONE, 0.3)
        if i % 2 == 0:
            for u in (0.25, long - 0.25): k.box(e, u - 0.25, u + 0.25, 0, 0.16, -0.4, 5.3, grey * 1.1, STONE, skip="btd"); k.fine and k.box(e, u - 0.15, u + 0.15, 0.16, 0.18, 0.6, 3.0, srgb("#e6e3da"), SMOOTH, skip="b")
    k.box(q, -hu - 0.15, hu + 0.15, -hv - 0.15, hv + 0.15, 3.4, 3.62, grey, STONE); k.roof(q, hu + 0.55, hv + 0.55, 5.2, 6.0, 1.7, 0.4, horns=0.7, ribs=0.12, soffit=0.5); k.box(q, -1.55, 1.55, -0.75, 0.75, 5.7, 6.4, srgb("#8d3a26"), SMOOTH, skip="td"); k.roof(q, 2.15, 1.35, 6.3, 7.3, 1.1, 0.45, horns=0.8, ribs=0.12, soffit=0.5)
    for s in (-1, 1): k.box(q, *sorted((s * hu, s * (hu + 2.6))), -0.2, 0.2, -0.4, 2.3, grey, STONE, skip="d"); k.box(q, *sorted((s * (hu + 2.3), s * (hu + 2.8))), -0.28, 0.28, -0.4, 3.0, grey, STONE, skip="d")
    # Đài Nghiên: cổng thấp phía bờ, mặt bằng và chiều cao 6 m theo OSM.
    gate = site.poly(1220021892); r, long, _ = center_frame(gate, site.ground(gate.centroid.x + 1.5, gate.centroid.y)); hu = long / 2
    for e, w in (r.sides(hu, 0.45)[0], r.sides(hu, 0.45)[2]): k.wall(e, w, -0.4, 4.4, [k.opening(w / 2, 2.2, -0.4, 2.3, 0.9)], grey, STONE, 0.45, back=None)
    for s in (-1, 1): k.box(r, *sorted((s * hu, s * (hu - 0.6))), -0.6, 0.6, -0.4, 5.0, grey, STONE, skip="d"); k.lathe(r, s * (hu - 0.3), 0, [(0.34, 5.0), (0.42, 5.2), (0.2, 5.5), (0.05, 5.9)], RIDGE, STONE, 8)
    k.box(r, -hu, hu, -0.6, 0.6, 4.4, 4.65, grey, STONE); k.lathe(r, 0, 0, [(0.5, 4.65), (0.95, 5.1), (1.05, 5.6), (0.9, 6.0), (0.75, 5.85)], srgb("#6f6e69"), STONE, 14 if k.fine else 7, squash=0.6)


def but(k, site):
    mound, shaft = site.poly(1580455261), site.poly(1580455262); f, side, _ = center_frame(shaft, site.ground(mound.centroid.x + 6.5, mound.centroid.y)); radius = float(np.sqrt(mound.area / np.pi)); stone, dark = srgb("#7b7972"), srgb("#56544e"); rng = np.random.default_rng(4)
    k.lathe(f, 0, 0, [(radius * 0.96, -0.5), (radius * 0.8, 1.2), (radius * 0.52, 3.0), (radius * 0.3, 4.05)], srgb("#4c4a45"), STONE, 14, smooth=False)
    gold = (1 + 5 ** 0.5) / 2; v = np.array([(-1, gold, 0), (1, gold, 0), (-1, -gold, 0), (1, -gold, 0), (0, -1, gold), (0, 1, gold), (0, -1, -gold), (0, 1, -gold), (gold, 0, -1), (gold, 0, 1), (-gold, 0, -1), (-gold, 0, 1)]) / 1.9
    faces = np.array([(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)])
    for i in range(210 if k.fine else 26):  # đá hộc xếp thành gò
        t = np.sqrt(rng.uniform(0.07, 1)); a = rng.uniform(0, 2 * np.pi); r = radius * t; z = np.interp(r / radius, [0.3, 0.52, 0.8, 1.0], [4.0, 3.0, 1.2, -0.1]); s = rng.uniform(0.32, 0.62) * (1 if k.fine else 1.7)
        q = v * rng.uniform(0.65, 1.15, (12, 1)) * s * rng.uniform(0.7, 1.2, 3); k.tri((q + f(r * np.cos(a), r * np.sin(a), z))[faces], srgb(["#8b8982", "#77756e", "#9a978e", "#68665f"][i % 4]), STONE)
    z, size, tier = 4.0, side, (12.0 - 0.9) / 5
    for level in range(5):
        h0, h1 = size / 2, size * 0.45; top = z + tier - 0.2
        for i, (e, long) in enumerate(f.sides(h0, h0)):
            lean = h0 - h1; P = lambda u, d, zz, e=e, long=long: e(u + (long / 2 - u) * (zz - z) / tier * lean / (long / 2), d - lean * (zz - z) / tier, zz)
            u0, u1, a, b = long * 0.24, long * 0.76, z + tier * 0.17, z + tier * 0.72
            for x0, x1, y0, y1 in ((0, u0, z, top), (u1, long, z, top), (u0, u1, z, a), (u0, u1, b, top)): k.quad(P(x0, 0, y0), P(x1, 0, y0), P(x1, 0, y1), P(x0, 0, y1), stone, STONE)
            k.quad(P(u0, -0.07, a), P(u1, -0.07, a), P(u1, -0.07, b), P(u0, -0.07, b), stone * 0.82, STONE)
            for p, q in (((u0, a), (u0, b)), ((u0, b), (u1, b)), ((u1, b), (u1, a)), ((u1, a), (u0, a))): k.quad(P(p[0], 0, p[1]), P(p[0], -0.07, p[1]), P(q[0], -0.07, q[1]), P(q[0], 0, q[1]), dark, STONE)
            if level < 3 and i % 2 == 0: m, w = (a + b) / 2, (b - a) * 0.46; k.quad(P(long / 2 - w, -0.055, m - w), P(long / 2 + w, -0.055, m - w), P(long / 2 + w, -0.055, m + w), P(long / 2 - w, -0.055, m + w), np.ones(3), ATLAS, Kit.atlas(GLYPHS[2 - level]))
        for out, y0, y1 in ((0.05, 0.2, 0.13), (0.13, 0.13, 0.05), (0.07, 0.05, 0.0)): h = h1 + out; k.box(f, -h, h, -h, h, z + tier - y0, z + tier - y1, dark, STONE)
        z += tier; size *= 0.84
    k.lathe(f, 0, 0, [(0.3, z), (0.3, z + 0.12), (0.13, z + 0.18), (0.11, z + 0.36), (0.2, z + 0.5), (0.19, z + 0.62), (0.08, z + 0.8), (0.01, z + 0.95)], stone, STONE, 10 if k.fine else 6)


def post_office(k, site):
    """Khối góc Đinh Tiên Hoàng - Đinh Lễ. Mặt bằng OSM; cao bằng khối nhà 5 tầng liền kề (17,8 m)."""
    mass = [b for b in pickle.loads((BUILD / "mass.pkl").read_bytes())]; body = max((b for b in mass if b["id"] == "w704153620"), key=lambda b: b["poly"].area); top = next(b["top"] for b in mass if b["id"] == "w910882952")
    poly, g = body["poly"], float(body["ground"].mean()) + 0.15; cream, white = srgb("#e6d6ae"), srgb("#eee3c8"); ring = np.asarray(poly.exterior.coords)
    arc = [p for p in ((113.2, -299.1), (110.6, -297.7), (109.1, -295.7), (108.5, -293.5), (108.7, -291.0), (109.0, -288.2))]; a, b = np.array(arc[0]), np.array(arc[-1]); chord = np.hypot(*(b - a)); mid = (a + b) / 2; f = F((*mid, g), a - b)
    if f.n @ (np.array(poly.centroid.coords[0]) - mid) > 0: f = F((*mid, g), b - a)
    others = shapely.union_all([m["poly"] for m in mass if m["id"] != "w704153620" and m["poly"].distance(poly) < 1])
    hollow = Point(*(f(0, 1.2, 0)[:2])).buffer(chord * 0.47, 12 if k.fine else 5); shell = shapely.get_parts(poly.difference(hollow)); shell = max(shell, key=lambda s: s.area); high = top - g; storey = (high - 4.6) / 4
    rounds = [min((abs(float((e(l / 2, 0, 0)[:2] - mid) @ f.a) - s * chord * 0.41), i) for i, (e, l) in enumerate(edges(shell)) if hollow.buffer(0.02).contains(Point(*e(l / 2, 0, 0)[:2])))[1] for s in (-1, 1)]
    for number, (e, long) in enumerate(edges(shell)):
        m = Point(*e(long / 2, 0.4, 0)[:2]); e = e.move(z=g); curved = hollow.buffer(0.02).contains(Point(*e(long / 2, 0, 0)[:2]))
        if others.contains(m) and not curved: k.quad(e(0, 0, -0.5), e(long, 0, -0.5), e(long, 0, high), e(0, 0, high), cream, PLASTER); continue
        if curved:  # vách lõm: cửa kính từng tầng, cửa vào ở tầng trệt
            u = float(np.dot(np.array(e(long / 2, 0, 0)[:2]) - mid, f.a)); door = abs(u) < 1.3
            k.quad(e(0, 0, -0.4), e(long, 0, -0.4), e(long, 0, 0.8), e(0, 0, 0.8), cream, PLASTER); cells = [(0.8, 4.6)] + [(4.6 + storey * i, 4.6 + storey * (i + 1)) for i in range(4)]
            for i, (z0, z1) in enumerate(cells):
                k.quad(e(0, 0, z0), e(long, 0, z0), e(long, 0, z1), e(0, 0, z1), cream, PLASTER)
                if i == 0 and door: k.quad(e(0.02, 0.04, z0), e(long - 0.02, 0.04, z0), e(long - 0.02, 0.04, z0 + 2.7), e(0.02, 0.04, z0 + 2.7), srgb("#8a5a2c"), SMOOTH); k.quad(e(0.12, 0.06, z0 + 0.3), e(long - 0.12, 0.06, z0 + 0.3), e(long - 0.12, 0.06, z0 + 2.3), e(0.12, 0.06, z0 + 2.3), srgb("#26343a"), GLASS)
                elif abs(u) < chord * 0.33: h = (z1 - z0); k.quad(e(0.08, 0.03, z0 + h * 0.28), e(long - 0.08, 0.03, z0 + h * 0.28), e(long - 0.08, 0.03, z0 + h * 0.8), e(0.08, 0.03, z0 + h * 0.8), srgb("#34474e"), GLASS); k.box(e, 0, long, 0, 0.22, z0 + h * 0.18, z0 + h * 0.27, white, skip="b"); k.box(e, -0.07, 0.07, 0, 0.16, z0, z1, white, skip="btd")
                elif i and number in rounds:  # cửa sổ tròn, mỗi bên một cột
                    r = 0.42; t = np.linspace(0, 2 * np.pi, 13 if k.fine else 7); m = (z0 + z1) / 2; k.face(e, Polygon(np.column_stack([long / 2 + (r + 0.1) * np.cos(t), m + (r + 0.1) * np.sin(t)])), 0.03, white); k.face(e, Polygon(np.column_stack([long / 2 + r * np.cos(t), m + r * np.sin(t)])), 0.05, srgb("#23404a"), GLASS)
        else: k.bays(e, long, [(-0.5, 0.6, None), (0.6, 4.6, H.BARRED), *[(4.6 + storey * i, 4.6 + storey * (i + 1), H.SLOTS) for i in range(4)]], cream, 3.6, 0.3, trim=white); k.band(e, long, 4.3, 4.6, 0.5, white)
    # Mái phẳng mỏng, đua ra và uốn theo góc nhà.
    slab = poly.union(Point(*f(0, -chord * 0.1, 0)[:2]).buffer(chord * 0.60, 16)).difference(others.buffer(0.02)); slab = max(shapely.get_parts(slab), key=lambda s: s.area); lid = Polygon(slab.exterior).buffer(0.55, join_style="mitre").difference(others.buffer(0.02)); lid = max(shapely.get_parts(lid), key=lambda s: s.area)
    k.cap(lid, top + 0.42, srgb("#b9b09a")); tri, _ = triangulate([lid]); k.tri(np.concatenate([tri[:, ::-1], np.full((*tri.shape[:2], 1), top - 0.02)], 2), white, PLASTER, tri[:, ::-1])
    for e, long in edges(lid): k.quad(e(0, 0, top - 0.02), e(long, 0, top - 0.02), e(long, 0, top + 0.42), e(0, 0, top + 0.42), white, PLASTER)
    r = chord * 0.56
    for t in (-0.88, -0.3, 0.3, 0.88): k.column(f, r * np.sin(t), r * np.cos(t) - chord * 0.12, 0.46, 0.75, high, white, plain=True)
    for i in range(5): k.lathe(f, 0, -chord * 0.12, [(chord * 0.56 + 2.3 - i * 0.4, -0.4 if i == 0 else 0.15 * i), (chord * 0.56 + 2.3 - i * 0.4, 0.15 * (i + 1))], srgb("#b9a994"), STONE, 24 if k.fine else 10, start=0, sweep=np.pi, smooth=False)


def plaza(k, site):
    poly = shapely.geometry.polygon.orient(site.poly(1582903212)); g = site.spots["Tràng Tiền Plaza"]; wall, white = srgb("#d9c8a6"), srgb("#ece7da"); main, attic = 15.2, 18.6
    side = [edge for edge in edges(poly)]; portal = max((e for e in side if 15 < e[1] < 25), key=lambda e: e[0].n @ np.array([-0.5, 0.86]))
    for e, long in side:
        e = e.move(z=g); k.bays(e, long, [(-0.8, 4.2, H.ENTRANCE), (4.2, 7.9, H.MODERN), (7.9, 11.5, H.MODERN), (11.5, main, H.MODERN)], wall, 4.0, 0.5, trim=white, proud=0.22)
        k.band(e, long, 4.15, 4.45, 0.3, white); k.band(e, long, main - 0.55, main - 0.2, 0.35, white); k.band(e, long, main - 0.2, main, 0.6, white)
        if long > 5:
            k.box(e, -0.6, long + 0.6, 0, 2.3, 3.75, 4.15, white, skip="b"); k.rail(e, 0, long, 0.35, main, 2)
            if k.fine:
                for u in np.arange(4.5, long - 2, 8.0): k.box(e, u - 0.2, u + 0.2, 1.75, 2.15, -0.3, 3.75, white, skip="td")
    inner = poly.buffer(-2.6, join_style="mitre"); k.cap(poly, g + main, srgb("#a39c8c"))
    for e, long in edges(inner): e = e.move(z=g); k.bays(e, long, [(main, attic, H.RIBBON)], white, 4.0, 0.2); k.box(e, -0.4, long + 0.4, -0.6, 1.7, attic, attic + 0.14, srgb("#c9c5b8"), METAL)
    k.cap(inner, g + attic + 0.4, srgb("#8d897f"))
    # Cửa chính ở mặt vát nhìn ra ngã tư Hàng Khay, phía hồ.
    e, long = portal; e = e.move(z=g); c = long / 2; w = 5.6
    k.box(e, c - w, c + w, 0, 0.9, 4.4, 19.0, wall, skip="bd"); f = e.move(d=0.9)
    for z0, z1, ww in ((5.2, 7.6, 2.9), (8.5, 11.0, 2.9), (14.6, 17.2, 2.7)): k.box(f, c - ww - 0.25, c + ww + 0.25, 0, 0.14, z0 - 0.3, z1 + 0.3, white, skip="b"); k.quad(f(c - ww, 0.16, z0), f(c + ww, 0.16, z0), f(c + ww, 0.16, z1), f(c - ww, 0.16, z1), srgb("#2f5f66"), GLASS); [k.box(f, c + x - 0.05, c + x + 0.05, 0.14, 0.22, z0, z1, white, skip="b") for x in (-ww / 3, ww / 3)]
    for u in (c - w + 0.5, c + w - 0.5): k.column(f, u, 0.45, 0.48, 4.45, 13.0, white)
    k.box(f, c - w - 0.4, c + w + 0.4, 0, 1.1, 13.0, 13.7, white, skip="b"); k.rail(f, c - w, c + w, 0.95, 13.7, 2); k.box(f, c - w - 0.3, c + w + 0.3, -1.5, 0.45, 18.4, 19.0, white)
    t = np.linspace(0, np.pi, 13 if k.fine else 6); arch = Polygon([(c + (w - 0.6) * np.cos(x), 19.0 + 1.7 * np.sin(x)) for x in t]); k.face(f, arch, 0.2, white); k.face(F(f(2 * c, 0, 0), -f.a), arch, 0.6, white); pts = [(c + (w - 0.6) * np.cos(x), 19.0 + 1.7 * np.sin(x)) for x in t[::-1]]
    for (u0, z0), (u1, z1) in zip(pts[:-1], pts[1:]): k.quad(f(u0, 0.2, z0), f(u1, 0.2, z1), f(u1, -0.6, z1), f(u0, -0.6, z0), white, PLASTER)
    k.lathe(f, c, -6.2, [(5.4, attic), (5.4, 20.9), (5.7, 20.9), (5.7, 21.2), *[(5.3 * np.cos(x), 21.2 + 3.2 * np.sin(x)) for x in np.linspace(0, 1.35, 6 if k.fine else 3)], (0.25, 24.5), (0.05, 26.2)], srgb("#4a4d52"), SMOOTH, 24 if k.fine else 10, cap=False)


def opera(k, site):
    poly = shapely.geometry.polygon.orient(site.poly(37933050)); g = site.spots["Nhà hát Lớn"]; yellow, white, slate = srgb("#dda84a"), srgb("#eee8d8"), srgb("#4d5257"); eave = 15.8
    xy = np.asarray(poly.exterior.coords); south, north = np.array((514.3, -514.7)), np.array((523.4, -481.8)); front = F((*north, g), south - north); width = float(np.hypot(*(south - north)))
    if front.n[0] > 0: front = F((*south, g), north - south)
    for e, long in edges(poly):
        if e.n @ front.n > 0.95 and abs((e.o[:2] - front.o[:2]) @ front.n) < 1.5: continue
        e = e.move(z=g); k.bays(e, long, [(-0.5, 0.9, None), (0.9, 5.6, H.BARRED), (5.6, 10.4, H.FR_ARCH), (10.4, 14.4, H.FR), (14.4, eave, None)], yellow, 3.9, 0.7, trim=white, proud=0.2)
        k.band(e, long, 5.45, 5.75, 0.25, white); k.band(e, long, 14.3, 14.6, 0.25, white); k.band(e, long, 15.2, eave, 0.75, white); k.rail(e, 0, long, 0.4, eave, 2, 1.0)
    k.cap(poly, g + eave, srgb("#8c867a"))
    # Khối khán phòng phía sau, mái đá đen; cao 34 m như số liệu cũ.
    f, length, lv = center_frame(poly, g, (440, -478)); e0 = length / 2; hall = f.move(u=(e0 - 20 - e0 * 0.55) / 2); hu, hv = (e0 - 20 + e0 * 0.55) / 2, lv * 0.24
    for e, long in hall.sides(hu, hv): k.bays(e, long, [(eave, 22.6, H.PANES)], yellow, 5.0, 0.6, trim=white); k.band(e, long, 22.4, 23.0, 0.6, white)
    k.roof(hall, hu + 0.5, hv + 0.5, 23.0, 34.0, 12.0, bend=0.8, color=slate, kind=TILE, ribs=0.35, soffit=0.5)
    # Mặt tiền: hai khối góc 7 m, giữa là hiên năm gian.
    wing = 7.0; mid0, mid1 = wing, width - wing; bay = (mid1 - mid0) / 5; centers = [mid0 + bay * (i + 0.5) for i in range(5)]
    k.wall(front, width, -0.5, 5.6, [k.opening(c, 2.3, 0.95, 3.5, 1.15) for c in centers], srgb("#d09a3f"), PLASTER, 1.4)
    if k.fine:
        for z in np.arange(1.0, 5.4, 0.62):  # mạch ngang tầng trệt
            for a, b in ((0, wing), (mid1, width)): k.box(front, a, b, 0, 0.035, z, z + 0.06, srgb("#a87a30"), skip="b")
        for c in centers: k.quad(front(c - 1.15, -0.5, 0.95), front(c + 1.15, -0.5, 0.95), front(c + 1.15, -0.5, 3.3), front(c - 1.15, -0.5, 3.3), np.ones(3), ATLAS, Kit.atlas(RAILS[0], 0.6), both=True)
    k.box(front, 0, width, -0.2, 0.35, 5.55, 5.95, white)
    for a, b in ((0, wing), (mid1, width)):
        k.quad(front(a, 0, 5.6), front(b, 0, 5.6), front(b, 0, 13.2), front(a, 0, 13.2), yellow, PLASTER); c = (a + b) / 2
        for u in (a + 0.65, a + 1.55, b - 1.55, b - 0.65): k.column(front, u, 0.32, 0.36, 5.95, 13.1, white)
        k.box(front, c - 0.95, c + 0.95, 0, 0.16, 6.4, 11.8, white, skip="b"); k.quad(front(c - 0.62, 0.18, 7.0), front(c + 0.62, 0.18, 7.0), front(c + 0.62, 0.18, 10.4), front(c - 0.62, 0.18, 10.4), srgb("#4b2a1c"), SMOOTH); k.box(front, c - 1.2, c + 1.2, 0, 0.42, 11.5, 11.85, white, skip="b"); k.box(front, c - 1.2, c + 1.2, 0.0, 0.3, 1.2, 4.6, white, skip="b")
    deep = 3.0
    for i, c in enumerate(centers):  # vách sau hiên có cửa vòm
        z0, z1 = 5.95, 13.2; cell = H.FR_ARCH if i != 2 else H.PANES; u0, u1 = c - bay / 2, c + bay / 2; k.quad(front(u0, -deep, z0), front(u1, -deep, z0), front(u1, -deep, z0 + 4.8), front(u0, -deep, z0 + 4.8), yellow * 0.92, FACADE, Kit.atlas((cell % 8 * 256, cell // 8 * 256, 256, 256))); k.quad(front(u0, -deep, z0 + 4.8), front(u1, -deep, z0 + 4.8), front(u1, -deep, z1), front(u0, -deep, z1), yellow * 0.9, PLASTER); k.rail(front, c - bay / 2 + 0.4, c + bay / 2 - 0.4, 0.05, 5.95, 2, 1.0)
    k.quad(front(mid0, 0, 5.95), front(mid1, 0, 5.95), front(mid1, -deep, 5.95), front(mid0, -deep, 5.95), srgb("#b7ae9d"), STONE); k.quad(front(mid0, -deep, 13.2), front(mid1, -deep, 13.2), front(mid1, 0, 13.2), front(mid0, 0, 13.2), white, PLASTER)
    for u, s in ((mid0, 1), (mid1, -1)): p = [front(u, 0, 5.95), front(u, -deep, 5.95), front(u, -deep, 13.2), front(u, 0, 13.2)]; k.quad(*(p if s > 0 else p[::-1]), yellow, PLASTER)
    for i in range(6): k.column(front, mid0 + bay * i, 0.12, 0.42, 5.95, 13.1, white)
    k.box(front, 0, width, -0.6, 0.55, 13.1, 13.6, white); k.quad(front(0, 0.2, 13.6), front(width, 0.2, 13.6), front(width, 0.2, 15.1), front(0, 0.2, 15.1), yellow, PLASTER); k.box(front, -0.4, width + 0.4, -0.6, 1.0, 15.1, eave, white)
    if k.fine:
        for u in np.arange(0.4, width, 0.8): k.box(front, u - 0.12, u + 0.12, 0.2, 0.75, 14.75, 15.1, white, skip="bt")
    k.rail(front, 0, width, 0.6, eave, 2, 1.1)
    for u in [0.3, wing, *(mid0 + bay * i for i in range(1, 5)), mid1, width - 0.3]: k.box(front, u - 0.28, u + 0.28, 0.3, 0.86, eave, eave + 1.3, white, skip="d"); k.fine and k.lathe(front, u, 0.58, [(0.16, eave + 1.3), (0.3, eave + 1.65), (0.1, eave + 2.0), (0.03, eave + 2.2)], white, PLASTER, 8)
    for c in (wing / 2, width - wing / 2):  # hai chóp góc
        d = front.move(u=c, d=-3.4); k.box(d, -3.1, 3.1, -3.1, 3.1, eave, eave + 1.5, white, skip="d"); k.roof(d, 2.9, 2.9, eave + 1.5, eave + 5.0, 0.35, bend=0.62, color=slate, kind=TILE, ribs=0.2, soffit=0.3); k.lathe(d, 0, 0, [(0.6, eave + 4.9), (0.6, eave + 5.3), (0.35, eave + 5.7), (0.12, eave + 6.3), (0.03, eave + 7.6)], white, SMOOTH, 8)
    pole = front.move(u=width / 2, d=-1.0); k.lathe(pole, 0, 0, [(0.07, eave), (0.05, 24.0)], srgb("#b9bcbc"), SMOOTH, 6); k.quad(pole(0.06, 0, 21.8), pole(3.3, 0.3, 21.8), pole(3.3, 0.3, 23.9), pole(0.06, 0, 23.9), np.ones(3), ATLAS, Kit.atlas(FLAG), both=True)
    for i in range(7): k.box(front, mid0 - 4.2 + i * 0.3, mid1 + 4.2 - i * 0.3, 0, 5.6 - i * 0.72, -0.5 if i == 0 else 0.135 * i, 0.135 * (i + 1), srgb("#9d988c"), STONE, skip="bd")


BUILDERS = {"rua": rua, "huc": huc, "ngoc_son": ngoc_son, "but": but, "buu_dien": post_office, "plaza": plaza, "nha_hat": opera}


def main():
    site, nodes = Site(), {}
    for name, make in BUILDERS.items():
        count = []
        for level in ("gan", "xa"): k = Builder(level == "gan"); make(k, site); nodes[f"{name}_{level}"] = k.arrays(np.zeros(3)); count.append(k.triangles)
        p = nodes[f"{name}_gan"]["POSITION"]; print(f"{name}: gần {count[0]}, xa {count[1]} tam giác; hộp {np.round(p.min(0), 1).tolist()} đến {np.round(p.max(0), 1).tolist()}")
    write_glb(BUILD / "monuments.glb", nodes)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
