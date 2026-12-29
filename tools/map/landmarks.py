"""Khối tạm cho 6 công trình GĐ1. Vị trí và mặt bằng lấy từ OSM; nguồn kích thước ghi ở từng hàm."""
from __future__ import annotations

import numpy as np
import shapely
from shapely import LineString, Point, Polygon
from shapely.geometry.polygon import orient

from common import Osm
from mesh import Mesh, extrude


def srgb(code: str) -> np.ndarray:
    v = np.array([int(code[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


STONE, RED, DARK = srgb("#b9b2a0"), srgb("#b3261c"), srgb("#4a3a30")
CREAM, GLASS, SLATE, TILE_ROOF = srgb("#efdfae"), srgb("#33444f"), srgb("#6d7074"), srgb("#8d4632")


class Frame:
    """Hệ trục riêng của công trình: u dọc, v ngang, z cao."""

    def __init__(self, mesh: Mesh, center, angle: float, ground: float):
        self.mesh, self.o, self.ground = mesh, np.asarray(center, float), ground
        self.u = np.array([np.cos(angle), np.sin(angle)]); self.v = np.array([-self.u[1], self.u[0]])

    @classmethod
    def of(cls, mesh: Mesh, poly: Polygon, ground: float, toward=None):
        """Trục u theo cạnh dài; nếu có `toward` thì +u hướng về điểm đó."""
        ring = np.array(shapely.minimum_rotated_rectangle(poly).exterior.coords)
        edges = np.diff(ring, axis=0)[:2]
        d = edges[np.hypot(*edges.T).argmax()]
        c = ring[:4].mean(axis=0)
        if toward is not None and np.dot(np.asarray(toward) - c, d) < 0:
            d = -d
        frame = cls(mesh, c, float(np.arctan2(d[1], d[0])), ground)
        local = (ring[:4] - c) @ np.column_stack([frame.u, frame.v])
        return frame, float(np.ptp(local[:, 0])), float(np.ptp(local[:, 1]))

    def at(self, u, v, z):
        u, v, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float), np.asarray(z, float))
        xy = self.o + u[..., None] * self.u + v[..., None] * self.v
        return np.concatenate([xy, (z + self.ground)[..., None]], axis=-1)

    def box(self, u0, u1, v0, v1, z0, z1, color) -> None:
        self.frustum(u0, u1, v0, v1, z0, u0, u1, v0, v1, z1, color)

    def frustum(self, u0, u1, v0, v1, z0, a0, a1, b0, b1, z1, color) -> None:
        """Khối chóp cụt: đáy [u0,u1]x[v0,v1] ở z0, đỉnh [a0,a1]x[b0,b1] ở z1."""
        low = self.at([u0, u1, u1, u0], [v0, v0, v1, v1], z0)
        high = self.at([a0, a1, a1, a0], [b0, b0, b1, b1], z1)
        for i in range(4):
            j = (i + 1) % 4
            self.mesh.quads(low[i], low[j], high[j], high[i], color)
        self.mesh.quads(high[0], high[1], high[2], high[3], color)
        self.mesh.quads(low[3], low[2], low[1], low[0], color)

    def cylinder(self, u, v, radius, z0, z1, color, top=None, sides=10) -> None:
        a = np.linspace(0, 2 * np.pi, sides + 1)
        r1 = radius if top is None else top
        lo, hi = self.at(u + radius * np.cos(a), v + radius * np.sin(a), z0), self.at(u + r1 * np.cos(a), v + r1 * np.sin(a), z1)
        self.mesh.quads(lo[:-1], lo[1:], hi[1:], hi[:-1], color)
        cap = np.repeat(self.at([u], [v], z1), sides, axis=0)
        self.mesh.flat(np.stack([cap, hi[:-1], hi[1:]], 1), color)

    def hip(self, hu, hv, z0, z1, ridge, color, u=0.0, v=0.0) -> None:
        self.frustum(u - hu, u + hu, v - hv, v + hv, z0, u - ridge, u + ridge, v - 0.05, v + 0.05, z1, color)

    def arches(self, half_u, half_v, z0, height, count_u, count_v, width, color) -> None:
        """Ô cửa vòm tối màu dán sát bốn mặt."""
        for along, other, count, flip in ((half_u, half_v, count_u, False), (half_v, half_u, count_v, True)):
            for center in (np.arange(count) - (count - 1) / 2) * (2 * along / count):
                a = np.linspace(0, np.pi, 7)
                s = np.concatenate([[width / 2], width / 2 * np.cos(a), [-width / 2]]) + center
                z = np.concatenate([[z0], z0 + height - width / 2 + width / 2 * np.sin(a), [z0]])
                for sign in (-1, 1):
                    out = np.full(len(s), sign * (other + 0.03))
                    ring = self.at(out, s, z) if flip else self.at(s, out, z)
                    if (sign > 0) != flip:
                        ring = ring[::-1]
                    fan = np.stack([np.repeat(ring[:1], len(s) - 2, 0), ring[1:-1], ring[2:]], 1)
                    self.mesh.flat(fan, color)


def turtle_tower(mesh, osm, height):
    """Tháp Rùa. Cao độ từng tầng: tag height của building:part trong OSM (3,1 / 5,16 / 6,6 / 7,37 m).
    Tầng 1 dài 6,28 m rộng 4,54 m, có móng 0,8 m: theo báo chí. Tổng 8,8 m tính từ mặt gò."""
    poly = osm.polygon(osm.ways[178995269])
    f, length, width = Frame.of(mesh, poly, height(poly.centroid))
    plinth = 0.8
    f.box(-length / 2 - 0.5, length / 2 + 0.5, -width / 2 - 0.5, width / 2 + 0.5, -0.5, plinth, STONE)
    tiers = ((6.28, 4.54, 0.0, 3.1, 3, 2), (4.8, 3.64, 3.1, 5.16, 3, 2), (2.97, 1.9, 5.16, 6.6, 1, 1))
    for lu, lv, z0, z1, nu, nv in tiers:
        f.box(-lu / 2, lu / 2, -lv / 2, lv / 2, z0 + plinth, z1 + plinth, STONE)
        f.box(-lu / 2 - 0.15, lu / 2 + 0.15, -lv / 2 - 0.15, lv / 2 + 0.15, z1 + plinth - 0.15, z1 + plinth, DARK)
        f.arches(lu / 2, lv / 2, z0 + plinth + 0.05, (z1 - z0) * 0.72, nu, nv, 0.95 if nu > 1 else 0.7, DARK)
    f.box(-0.8, 0.8, -0.8, 0.8, 6.6 + plinth, 7.0 + plinth, STONE)
    f.hip(1.25, 1.25, 7.0 + plinth, 8.0 + plinth, 0.05, DARK)
    return poly.centroid


def huc_bridge(mesh, osm, height):
    """Cầu Thê Húc. Tim cầu và 32 chân cột: OSM. 15 nhịp gỗ sơn đỏ: Wikipedia. Rộng 3 m và độ vồng 0,9 m: ước lượng."""
    way = osm.ways[9566542]
    line = LineString(way.xy)
    angle = float(np.arctan2(*(way.xy[1] - way.xy[0])[::-1]))
    f = Frame(mesh, way.xy[0], angle, 0.0)
    ends = height(Point(way.xy[0])) + 0.2, height(Point(way.xy[1])) + 0.2
    deck = lambda s: ends[0] + (ends[1] - ends[0]) * s / line.length + 0.9 * np.sin(np.pi * np.clip(s / line.length, 0, 1))
    half, stops = 1.5, np.linspace(0, line.length, 31)
    for a, b in zip(stops[:-1], stops[1:]):
        za, zb = float(deck(a)), float(deck(b))
        for v0, v1, lift, thick in ((-half, half, 0.0, 0.25), (-half, -half + 0.1, 1.0, 0.1), (half - 0.1, half, 1.0, 0.1), (-half, -half + 0.08, 0.5, 0.06), (half - 0.08, half, 0.5, 0.06)):
            low = [f.at(a, v0, za + lift - thick), f.at(b, v0, zb + lift - thick), f.at(b, v1, zb + lift - thick), f.at(a, v1, za + lift - thick)]
            high = [f.at(a, v0, za + lift), f.at(b, v0, zb + lift), f.at(b, v1, zb + lift), f.at(a, v1, za + lift)]
            for i in range(4):
                j = (i + 1) % 4
                mesh.quads(low[i], low[j], high[j], high[i], RED)
            mesh.quads(*high, RED); mesh.quads(*low[::-1], RED)
        for v in (-half + 0.05, half - 0.05):
            f.box(a - 0.06, a + 0.06, v - 0.06, v + 0.06, za, za + 1.1, RED)
    pillars = [osm.polygon(osm.ways[i]).centroid for i in range(1547378101, 1547378133) if i in osm.ways]
    for p in pillars:
        s, v = float(line.project(p)), float(np.dot(np.array([p.x, p.y]) - way.xy[0], f.v))
        f.cylinder(s, v, 0.16, -3.0, float(deck(s)) - 0.2, RED, sides=8)
    return line.interpolate(0.5, normalized=True)


def ngoc_son_temple(mesh, osm, height):
    """Đền Ngọc Sơn cao 12 m, mái đỏ hình chóp (tag OSM), cùng đình Trấn Ba. Dáng mái hai tầng là khối tạm."""
    poly = osm.polygon(osm.ways[178995262])
    f, length, width = Frame.of(mesh, poly, height(poly.centroid))
    extrude(mesh, poly, f.ground - 0.5, f.ground + 4.2, srgb("#d9c08a"), TILE_ROOF)
    f.hip(length / 2 + 0.6, width / 2 + 0.6, 4.2, 7.4, length / 4, TILE_ROOF)
    f.box(-length / 4, length / 4, -width / 5, width / 5, 6.0, 8.6, srgb("#d9c08a"))
    f.hip(length / 4 + 1.2, width / 5 + 1.2, 8.6, 12.0, length / 6, TILE_ROOF)
    pavilion = osm.polygon(osm.ways[178995271])
    p, lu, lv = Frame.of(mesh, pavilion, height(pavilion.centroid))
    p.box(-lu / 2, lu / 2, -lv / 2, lv / 2, -0.5, 0.5, STONE)
    for u in (-1, 1):
        for v in (-1, 1):
            p.cylinder(u * lu * 0.4, v * lv * 0.4, 0.2, 0.5, 3.4, STONE)
            p.cylinder(u * lu * 0.2, v * lv * 0.2, 0.2, 0.5, 5.0, STONE)
    p.hip(lu / 2, lv / 2, 3.3, 4.8, lu / 4, TILE_ROOF)
    p.hip(lu / 3.4, lv / 3.4, 4.8, 6.4, lu / 8, TILE_ROOF)
    return poly.centroid


def pen_tower(mesh, osm, height):
    """Tháp Bút: 5 tầng vuông thu dần, ngòi bút 0,9 m; gò đá cao 4 m (báo Nhân Dân). Chân tháp 2,1 m và cao 12 m: tag OSM.
    Báo chí ghi 28 m, không khớp với chân tháp 2,1 m; xem DATA_GAPS.md."""
    mound, shaft = osm.polygon(osm.ways[1580455261]), osm.polygon(osm.ways[1580455262])
    f, side, _ = Frame.of(mesh, shaft, height(mound.centroid))
    radius = float(np.sqrt(mound.area / np.pi))
    f.cylinder(0, 0, radius, -0.5, 1.6, srgb("#7d7a70"), top=radius * 0.72, sides=14)
    f.cylinder(0, 0, radius * 0.72, 1.6, 4.0, srgb("#87847a"), top=radius * 0.36, sides=11)
    z, size, tier = 4.0, side, (12.0 - 0.9) / 5
    for _ in range(5):
        f.frustum(-size / 2, size / 2, -size / 2, size / 2, z, -size * 0.45, size * 0.45, -size * 0.45, size * 0.45, z + tier - 0.18, STONE)
        f.box(-size * 0.52, size * 0.52, -size * 0.52, size * 0.52, z + tier - 0.18, z + tier, DARK)
        z += tier; size *= 0.84
    f.cylinder(0, 0, 0.16, z, z + 0.45, STONE); f.cylinder(0, 0, 0.2, z + 0.45, z + 0.9, STONE, top=0.01)
    return shaft.centroid


def windows(mesh, poly, ground, floors, first, storey, color, spacing=3.6, width=1.7, share=0.6):
    """Ô cửa sổ phẳng dán lên từng mặt tường, đủ để thấy số tầng."""
    ring = np.asarray(orient(poly).exterior.coords)
    for p, q in zip(ring[:-1], ring[1:]):
        d = q - p
        length = float(np.hypot(*d))
        count = int(length // spacing)
        if not count:
            continue
        d /= length
        out = np.array([d[1], -d[0]]) * 0.04
        for i in range(count):
            c = p + d * (length * (i + 0.5) / count) + out
            a, b = c - d * width / 2, c + d * width / 2
            for k in range(floors):
                z0 = ground + first + k * storey + storey * (1 - share) / 2
                z1 = z0 + storey * share
                mesh.quads([*a, z0], [*b, z0], [*b, z1], [*a, z1], color)


def opera_house(mesh, osm, height):
    """Nhà hát Lớn. Mặt bằng: OSM. Đỉnh mái cao 34 m so với mặt đường: báo chí. Chia khối và cột: khối tạm."""
    poly = osm.polygon(osm.ways[37933050])
    f, length, width = Frame.of(mesh, poly, height(poly.centroid), toward=(440, -478))
    g = f.ground
    extrude(mesh, poly, g - 0.5, g + 15.0, CREAM, SLATE)
    extrude(mesh, poly.buffer(0.5, join_style="mitre"), g + 15.0, g + 15.8, srgb("#f7edcf"), SLATE, underside=True)
    windows(mesh, poly, g, 3, 1.5, 4.4, GLASS, spacing=4.2)
    e = length / 2
    front = e - 20
    f.box(-e * 0.55, front, -width * 0.24, width * 0.24, 15.8, 23.0, CREAM)
    f.hip((front + e * 0.55) / 2 + 0.6, width * 0.24 + 0.6, 23.0, 34.0, 12.0, SLATE, u=(front - e * 0.55) / 2)
    # Mặt tiền quay ra quảng trường 19-8: thềm, hàng cột, hai chóp góc.
    half = 14.0
    f.box(e, e + 5.0, -half - 2, half + 2, -0.5, 0.9, STONE); f.box(e + 5.0, e + 7.0, -half - 2, half + 2, -0.5, 0.45, STONE)
    for v in np.linspace(-half, half, 8):
        f.cylinder(e + 1.6, v, 0.55, 0.9, 12.5, srgb("#f7edcf"))
    f.box(e - 0.2, e + 2.6, -half - 1, half + 1, 12.5, 15.4, CREAM)
    for v in (-half - 1.5, half + 1.5):
        f.box(e - 9, e - 1, v - 4, v + 4, 15.8, 18.5, CREAM)
        f.hip(4.4, 4.4, 18.5, 25.0, 0.4, SLATE, u=e - 5, v=v)
    return poly.centroid


def trang_tien_plaza(mesh, osm, height):
    """Tràng Tiền Plaza. Mặt bằng, cao 19 m, 6 tầng: OSM. Chóp góc: khối tạm."""
    poly = osm.polygon(osm.ways[1582903212])
    g = height(poly.centroid)
    wall, trim = srgb("#e9dcc0"), srgb("#cdbb96")
    extrude(mesh, poly, g - 0.8, g + 19.0, wall, srgb("#8b8880"))
    storey = 19.0 / 6
    for level in (1, 5):
        extrude(mesh, poly.buffer(0.35, join_style="mitre"), g + level * storey - 0.2, g + level * storey + 0.2, trim, underside=True)
    windows(mesh, poly, g, 1, 0.0, storey, GLASS, spacing=5.0, width=4.0, share=0.8)
    windows(mesh, poly, g, 5, storey, storey, GLASS, spacing=3.4, width=1.7)
    # Góc nhìn ra hồ (Đinh Tiên Hoàng, Tràng Tiền).
    corner = Frame(mesh, (68.5, -492.5), np.radians(-57), g)
    inner = np.array(poly.centroid.coords[0]) - corner.o
    corner.o = corner.o + inner / np.hypot(*inner) * 8.0
    corner.cylinder(0, 0, 6.5, 19.0, 23.0, wall, sides=16); corner.cylinder(0, 0, 7.0, 23.0, 23.5, trim, sides=16)
    corner.cylinder(0, 0, 6.5, 23.5, 27.0, SLATE, top=1.2, sides=16)
    return poly.centroid


BUILDERS = {"Tháp Rùa": turtle_tower, "Cầu Thê Húc": huc_bridge, "Đền Ngọc Sơn": ngoc_son_temple,
            "Tháp Bút": pen_tower, "Nhà hát Lớn": opera_house, "Tràng Tiền Plaza": trang_tien_plaza}

# Footprint đã dựng riêng ở đây nên không dựng lại thành nhà thường.
# 1220021897 là khuôn viên cổng đền gắn nhầm tag building, trùm lên cả Tháp Bút (xem DATA_GAPS.md).
OWN_FOOTPRINTS = {178995269, 178995262, 178995271, 1580455261, 1580455262, 37933050, 1582903212, 1526333993, 1220021892, 1220021897}


def build(osm: Osm, height) -> tuple[Mesh, dict[str, Point]]:
    mesh = Mesh()
    return mesh, {name: make(mesh, osm, height) for name, make in BUILDERS.items()}
