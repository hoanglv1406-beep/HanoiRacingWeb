"""Nhà hiện trong game: cùng các khối của build.py (mass.pkl), thêm kiểu nhà, số tầng, số gian, mái, và phần nhô ra cho nhà sát đường đua.

Va chạm và các phép đo vẫn dùng khối trơn trong data/build/tiles; mặt tường ở đây nằm đúng trên các khối đó, đỉnh mái không vượt chiều cao nhà.
Ra: data/build/houses/tile_*.glb (node `building`, `kit`) và public/map/houses.json (cục nóng, bồn nước, dây điện). Dùng: python tools/map/houses.py [gan]   (gan: chỉ dựng lại các ô có nhà sát tuyến, để xem thử khi sửa; bản cuối phải dựng đủ)
Kiểu nhà là SUY ĐOÁN theo bề ngang, diện tích, chiều cao, khu vực (xem DATA_GAPS.md); chỉ nhà có tên trên OSM mới có luật riêng.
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
from shapely import LineString, Point, STRtree

from common import BUILD, PUBLIC, TILE, tile_of
from kit import ATLAS, AWNINGS, BLADES, CAGE, FACADE, FLAG, METAL, PLASTER, POTS, RAILS, SIGNS, SHOPROOM, SMOOTH, STONE, TILE as ROOF_TILE, Kit, frame, srgb, write_glb
from mesh import triangulate

NEAR = 45.0        # nhà cách tim tuyến đua dưới chừng này có phần nhô ra
REPLACED = {"w704153620"}  # khối góc Bưu điện: hình do monuments.py dựng, va chạm vẫn là khối này
# Trong cửa hàng (scripts/build-shops.mjs): 0 cà phê, 1 quần áo, 2 tạp hóa, 3 phở, 4 kính mắt, 5 điện thoại, 6 quà lưu niệm, 7 hiệu thuốc.
# Mỗi biển trong build-signs.mjs ứng với một kiểu; None là nghề không thuộc tám kiểu này nên cửa cuốn luôn đóng.
_ = None
SHOP_OF = [3, 0, 2, 7, 3, 1, _, _, 4, 3, _, 6, 1, 0, 4, _, 0, 6, 5, _, _, 1, 3, _, 2, 6, 4, 0, _, 6, 3, _, 7, 1, _, _, 6, 1, 0, 6]
OPEN_FRONT = {0, 2, 3, 6}  # quán xá, tạp hóa: cửa mở toang; còn lại là cửa kính
CLOSED = 0.2       # phần cửa hàng đang đóng cửa cuốn, ngoài các nghề không có kiểu
KERB = 0.18        # nền nhà cao hơn mặt đất trung bình trước cửa
# Ô trong bảng cửa (tools/look/facades.py), số chẵn; shader tự chọn biến thể lẻ.
ALU, CAGED, BALCONY, MODERN, WOODEN, TRIPLE, SMALL, BLOCKS, SHUT, SHUT_BROWN, SHUT_TALL, SHUT_ARCH, FR, FR_ARCH, FR_DOOR, PANES, FINS, PANEL, RIBBON, SLOTS, G_BLUE, G_GREY, G_BRONZE, COMPOSITE, ROLL, ROLL_COLOR, SHOP, FOLD, PLANKS, ARCH_DOOR, ENTRANCE, BARRED = range(0, 64, 2)
FLAT_ROOF, TILE_ROOF, METAL_ROOF = 255, 254, 253

PALETTE = {
    "tube": ["#dcc994", "#dfd9c6", "#dcbd76", "#cfa257", "#b7c8a4", "#a6bdc8", "#d3a287", "#b8b4a8", "#b87f5c", "#c8b184", "#d2d2c4", "#a1b397"],
    "old": ["#d9c08a", "#cdb58a", "#d7cdb6", "#c9a766", "#b9b29c", "#c3c8b4", "#d6a86a", "#cfc6b2", "#bfa07a"],
    "villa": ["#dfb765", "#e2c27a", "#d9a94f", "#e5cf98", "#dcb878", "#e6dcc0"],
    "office": ["#d6d0c0", "#c9c4b6", "#dcd6c6", "#cfc2a6", "#d9d9d4", "#c8b48e", "#bfc3c2"],
    "tower": ["#a9afb1", "#b9b6ae", "#90989c", "#c4c2ba"],
    "temple": ["#c9b48c", "#cdbb98", "#bfa983"],
    "stone": ["#a9a498", "#b4aea0"],
}
# (tầng trên, tầng trệt) theo kiểu; nhiều dòng thì chọn theo số ngẫu nhiên của từng nhà.
LOOKS = {
    "tube": [(ALU, ROLL), (CAGED, ROLL_COLOR), (BALCONY, SHOP), (MODERN, SHOP), (WOODEN, FOLD), (TRIPLE, ROLL), (BALCONY, FOLD), (TRIPLE, SHOP), (ALU, FOLD), (MODERN, ROLL_COLOR), (WOODEN, SHOP), (BALCONY, ROLL)],
    "old": [(SHUT, PLANKS), (SHUT_BROWN, PLANKS), (SHUT_TALL, SHOP), (SHUT_ARCH, FOLD), (WOODEN, PLANKS), (SHUT, SHOP), (SHUT_TALL, FOLD), (SHUT_BROWN, SHOP)],
    "villa": [(FR, BARRED), (FR_ARCH, ARCH_DOOR), (FR_DOOR, BARRED), (FR, ARCH_DOOR)],
    "office": [(FINS, ENTRANCE), (PANEL, ENTRANCE), (RIBBON, ENTRANCE), (SLOTS, ENTRANCE), (COMPOSITE, ENTRANCE)],
    "hotel": [(MODERN, ENTRANCE), (PANEL, ENTRANCE), (FR_DOOR, ENTRANCE), (SLOTS, ENTRANCE)],
    "tower": [(G_BLUE, ENTRANCE), (G_GREY, ENTRANCE), (G_BRONZE, ENTRANCE), (COMPOSITE, ENTRANCE)],
    "temple": [(SMALL, PLANKS)], "stone": [(255, 255)],
}
BAY = {"tube": (3.3, 3.8, 0.15), "old": (2.5, 3.4, 0.15), "villa": (3.0, 3.0, 0.55), "office": (3.4, 3.8, 0.35), "hotel": (3.3, 3.6, 0.3), "tower": (3.2, 3.9, 0.0), "temple": (3.0, 3.2, 0.3), "stone": (9, 9, 0)}
# Nhà có tên: kiểu và cặp ô cửa cố định. Nhìn ảnh tham khảo để chọn, không phải số đo.
NAMED = {"r16523383": ("office", (SLOTS, ENTRANCE), "#dcd8cc"), "w701605966": ("villa", (FR_DOOR, ARCH_DOOR), "#e9e2cf"), "w1504279087": ("villa", (FR, ARCH_DOOR), "#e3d3a6"), "w1190941789": ("office", (PANEL, SHOP), "#d8c39a"),
         "w910882952": ("office", (SLOTS, BARRED), "#e0d0a8"), "w1219991538": ("stone", (PANES, 255), "#a99a82"), "w700853410": ("stone", (255, 255), "#a7a39a"), "w1220678563": ("stone", (255, 255), "#8f8b80")}


def number_of(code: str) -> int:
    return int("".join(ch for ch in code if ch.isalnum())[-6:], 36)


def chains(poly, bend=10):
    """Gộp các cạnh gần thẳng hàng thành một bức tường: mỗi phần tử là mảng điểm (k,2), nhà ở bên trái."""
    out = []
    for ring in (poly.exterior, *poly.interiors):
        xy = np.asarray(ring.coords)[:-1]; xy = xy[np.hypot(*(np.roll(xy, -1, 0) - xy).T) > 1e-4]; n = len(xy)
        if n < 3: continue
        d = np.roll(xy, -1, 0) - xy; size = np.hypot(*d.T); a = np.arctan2(d[:, 1], d[:, 0]); turn = np.abs((a - np.roll(a, 1) + np.pi) % (2 * np.pi) - np.pi)
        corners = np.flatnonzero(turn > np.radians(bend)); corners = corners if len(corners) else np.array([0])
        for i, c in enumerate(corners):
            e = corners[(i + 1) % len(corners)]; count = (e - c) % n or n
            out.append(xy[(c + np.arange(count + 1)) % n])
    # Ki-ốt tròn: toàn cạnh ngắn, coi cả vòng là một bức tường.
    if bend == 10 and poly.area > 10 and max((np.hypot(*np.diff(line, axis=0).T).sum() for line in out), default=9) < 1.6: return chains(poly, 50)
    return out


def first_hit(start, rays, tree, skip=None):
    """Khoảng cách từ đầu tia tới vật đầu tiên trong cây (vô cực nếu không chạm), và chỉ số vật đó (-1 nếu không có)."""
    i, j = tree.query(rays, predicate="intersects"); far = np.full(len(rays), np.inf)
    if skip is not None: keep = skip[i] != j; i, j = i[keep], j[keep]
    d = shapely.distance(start[i], shapely.intersection(rays[i], tree.geometries[j])); order = np.argsort(-d); who = np.full(len(rays), -1); far[i[order]], who[i[order]] = d[order], j[order]; return far, who


def clip(poly, point, normal, limit):
    """Phần của poly có (x - point)·normal <= limit."""
    t = np.array([-normal[1], normal[0]]); c = point + normal * limit; R = 900.0
    return poly.intersection(shapely.polygons([c + t * R, c - t * R, c - t * R - normal * R, c + t * R - normal * R]))


class Roof:
    """Mái dốc: cao độ = chân mái + độ dốc x khoảng cách nhỏ nhất tới các đường chân mái, tối đa `rise`."""

    def __init__(self, planes, slope, rise):
        self.planes, self.slope, self.rise = planes, slope, rise

    def level(self, xy):
        d = np.min([(xy - p) @ n for p, n in self.planes], axis=0); return np.clip(d * self.slope, 0, self.rise)

    def cuts(self, a, b):
        """Tham số (0..1) dọc đoạn a-b, nơi mái đổi độ dốc."""
        f = [((a - p) @ n, (b - p) @ n) for p, n in self.planes] + [(0.0, 0.0), (self.rise / self.slope,) * 2]; out = {0.0, 1.0}
        for i in range(len(f)):
            for j in range(i):
                k0, k1 = f[i][0] - f[j][0], f[i][1] - f[j][1]
                if k0 * k1 < 0: out.add(k0 / (k0 - k1))
        t = np.array(sorted(out)); return t[np.r_[True, np.diff(t) > 1e-4]]

    def pieces(self, poly):
        """(mảnh, chỉ số mặt mái hoặc None nếu phẳng)."""
        top = self.rise / self.slope
        for i, (p, n) in enumerate(self.planes):
            part = clip(clip(poly, p, n, top), p, -n, 0)
            for j, (q, m) in enumerate(self.planes):
                if j != i and not part.is_empty:
                    w = n - m; size = np.hypot(*w)
                    if size < 1e-9: continue
                    part = clip(part, np.zeros(2), w / size, (p @ n - q @ m) / size)
            yield part, i
        flat = poly
        for p, n in self.planes: flat = clip(flat, p, -n, -top)
        yield flat, None
        rest = poly
        for p, n in self.planes: rest = clip(rest, p, -n, 0)
        yield poly.difference(rest.buffer(1e-6)), None


def pitched(poly, out, style, rise_limit):
    """Các mặt mái: phố cổ và đền dốc ra trước và sau; biệt thự dốc bốn phía."""
    n = -out; t = np.array([-n[1], n[0]]); xy = np.asarray(poly.exterior.coords); d, s = xy @ n, xy @ t; depth, wide = np.ptp(d), np.ptp(s)
    if poly.area / (depth * wide) < 0.72: return None
    P = lambda dd, ss: n * dd + t * ss
    if style == "villa":
        planes = [(P(d.min(), 0), n), (P(d.max(), 0), -n), (P(0, s.min()), t), (P(0, s.max()), -t)]; half, slope = min(depth, wide) / 2, 0.62
    else:
        run = min(depth, 9.0 if style == "old" else 40.0); planes = [(P(d.min(), 0), n), (P(d.min() + run, 0), -n)]; half, slope = run / 2, 0.6
    rise = min(half * slope, rise_limit)
    return Roof(planes, max(rise / half, 0.3) if rise < half * slope and style != "villa" else slope, rise) if rise > 0.5 else None


def choose(b, near_front):
    """(kiểu, cặp ô, màu, mái dốc?) chưa xét hàng xóm."""
    c, area, tall = b["poly"].centroid, b["poly"].area, b["top"] - b["floor"]; name, kind = (b["tags"].get("name") or "").lower(), b["tags"].get("building") or ""
    luck = b["seed"] % 1000 / 1000; quarter = c.y > 215 and c.x < 330 or c.x < -150 and c.y > -150
    if b["id"] in NAMED: return NAMED[b["id"]][0]
    if any(w in name for w in ("đền", "chùa", "đình", "miếu", "am ")) or kind in ("temple", "shrine"): return "temple"
    if area < 14 and tall < 5: return "tube"
    if any(w in name for w in ("hotel", "khách sạn")) or b["tags"].get("tourism") == "hotel": return "tower" if tall > 34 else "hotel"
    if tall > 27 and area > 250: return "tower"
    if any(w in name for w in ("ngân hàng", "ủy ban", "bộ ", "sở ", "trường", "bệnh viện", "báo ", "trung tâm", "công ty", "viện")): return "office" if tall > 9 or luck < 0.4 else "villa"
    if area > 420: return "villa" if tall < 12.5 and not quarter and luck < 0.6 else "office"
    if quarter: return "old" if tall < 11.6 and luck < 0.74 else "tube"
    if tall < 12.5 and area > 110 and luck < 0.55: return "villa"
    return "villa" if luck < 0.07 else "old" if tall < 8.5 and luck > 0.8 else "tube"


def storeys(tall, style, luck, levels):
    """(cao tầng trệt, cao tầng, số tầng trên). Cửa không bao giờ chạm mép mái."""
    spare = {"tower": 0.3, "old": 0.25, "villa": 0.35}.get(style, 0.55)
    ground = 3.5 + 0.5 * luck + (0.25 if style in ("office", "hotel", "tower") else 0)
    if tall < 3.5 + spare + 2.6:  # một tầng, phần tường thừa bên trên để trơn
        return float(np.clip(tall - 0.25, 2.2, 4.2)), 3.4, 0
    ground = min(ground, tall - spare - 2.6)
    rest = tall - spare - ground; count = max(1, round(rest / (3.35 if style != "villa" else 3.6)))
    if levels and levels > 1 and 2.75 <= rest / (levels - 1) <= 4.6: count = levels - 1
    high = rest / count
    if high < 2.85 and count > 1: count -= 1; high = rest / count
    if high > 4.3: high = 4.3
    return ground, high, count


class Walls:
    """Gom đỉnh của node `building`."""

    def __init__(self):
        self.rows, self.quads = defaultdict(list), []

    def expand(self):
        """Các bức tường gom dạng số thô, trải thành sáu đỉnh mỗi bức trong một lần tính."""
        q = np.array(self.quads); corner = np.array([0, 1, 1, 0, 1, 0]); high = np.array([0, 0, 1, 0, 1, 1]); k = len(q)
        x, y, u = (np.where(corner, q[:, [b]], q[:, [a]]) for a, b in ((0, 2), (1, 3), (7, 8))); top = np.where(corner, q[:, [5]], q[:, [6]]); z = np.where(high, top, q[:, [4]]); r = self.rows; six = lambda a: np.repeat(a, 6, axis=0)
        r["p"].append(np.stack([x, y, z], 2).reshape(-1, 3)); r["n"].append(six(np.column_stack([q[:, 9:11], np.zeros(k)]))); r["c"].append(six(q[:, 11:15])); r["uv"].append(np.stack([u, z - q[:, [17]]], 2).reshape(-1, 2)); r["span"].append(six(q[:, 15:17])); r["cell"].append(six(q[:, 18:22].astype(np.uint8))); r["size"].append(six(q[:, 22:26].astype(np.uint8)))

    def add(self, p, n, color, weather, uv, span, cell, size):
        k = len(p); r = self.rows
        r["p"].append(p); r["n"].append(np.broadcast_to(n, (k, 3))); r["c"].append(np.broadcast_to(np.append(color, weather), (k, 4))); r["uv"].append(uv); r["span"].append(np.broadcast_to(span, (k, 2)))
        r["cell"].append(np.broadcast_to(np.array(cell, np.uint8), (k, 4))); r["size"].append(np.broadcast_to(np.array(size, np.uint8), (k, 4)))

    def arrays(self, origin):
        self.expand(); r = {k: np.concatenate(v) for k, v in self.rows.items()}; p, n = r["p"], r["n"]
        return {"POSITION": (np.column_stack([p[:, 0], p[:, 2], -p[:, 1]]) - origin).astype(np.float32), "NORMAL": np.clip(np.round(np.column_stack([n[:, 0], n[:, 2], -n[:, 1], np.zeros(len(n))]) * 127), -127, 127).astype(np.int8),
                "COLOR_0": np.round(np.clip(r["c"], 0, 1) * 255).astype(np.uint8), "TEXCOORD_0": np.round(r["uv"], 3).astype(np.float32), "TEXCOORD_1": np.round(r["span"], 3).astype(np.float32), "_CELL": r["cell"], "_SIZE": r["size"]}


def prepare():
    """Đọc khối nhà, tính tường, hướng quay ra đường, kiểu nhà."""
    mass = pickle.loads((BUILD / "mass.pkl").read_bytes()); polys = np.array([b["poly"] for b in mass], object)
    loop = LineString([(x, -z) for x, _, z, *_ in json.loads((PUBLIC / "race_loop.json").read_text(encoding="utf-8"))["points"]])
    edges = json.loads((PUBLIC / "roads.json").read_text(encoding="utf-8"))["edges"]
    roads = STRtree([LineString([(x, -z) for x, _, z in e["points"]]).buffer(e["width"] / 2, cap_style="flat") for e in edges])
    away = shapely.distance(polys, loop)
    if "gan" in sys.argv:
        home = [tile_of(p.centroid.x, p.centroid.y) for p in polys]; wanted = {h for h, a in zip(home, away) if a < NEAR}; keep = np.array([h in wanted for h in home]); mass, polys, away = [b for b, k in zip(mass, keep) if k], polys[keep], away[keep]
    tree = STRtree(polys); owner, middle, outward = [], [], []
    for i, b in enumerate(mass):
        b["seed"], b["away"], b["walls"] = number_of(b["id"]), float(away[i]), []
        for line in chains(b["poly"]):
            d = np.diff(line, axis=0); size = np.hypot(*d.T); long = size.sum(); k = int(np.searchsorted(np.cumsum(size), long / 2)); t = d[k] / size[k]
            w = dict(line=line, size=size, long=float(long), out=np.array([t[1], -t[0]])); b["walls"].append(w)
            owner.append(i); middle.append((line[k] + line[k + 1]) / 2); outward.append(w["out"])
    owner, middle, outward = np.array(owner), np.array(middle), np.array(outward)
    ray = lambda reach: shapely.linestrings(np.stack([middle + outward * 0.03, middle + outward * np.broadcast_to(reach, len(middle))[:, None]], 1)); start = shapely.points(middle + outward * 0.03)
    road, _ = first_hit(start, ray(40.0), roads); house, who = first_hit(start, ray(np.where(np.isfinite(road), road + 0.05, 3.0)), tree); k = 0  # chỉ cần biết có nhà nào chắn trước đường không
    for b in mass:
        for w in b["walls"]:
            w["house"], w["road"] = float(house[k]), float(road[k]); w["kind"] = "party" if w["house"] < 0.8 else "front" if w["road"] < w["house"] else "back" if w["house"] > 2 else "slit"
            if w["kind"] == "party" and who[k] >= 0 and b["top"] - mass[who[k]]["top"] > 5: w["kind"] = "court" if np.isfinite(w["road"]) else "back"  # nhô cao hơn nhà bên: phần lộ ra phải có cửa
            k += 1
        usable = [w for w in b["walls"] if w["long"] > 1.6 and w["kind"] != "party"]
        if usable and not any(w["kind"] == "front" and w["long"] > 1.6 for w in usable): max(usable, key=lambda w: (w["kind"] == "back", w["long"]))["kind"] = "court"
        if not usable and b["away"] < NEAR and b["poly"].area > 10: max(b["walls"], key=lambda w: w["long"])["kind"] = "court"  # bốn bề sát vách nhưng cao hơn nhà bên
        faces = [w for w in b["walls"] if w["kind"] in ("front", "court")]
        b["face"] = max(faces, key=lambda w: w["long"] * (1.4 if w["road"] < 12 else 1)) if faces else max(b["walls"], key=lambda w: w["long"])
        ground = b["ground"]; b["floor"] = float(ground.mean()) + KERB if not b["raised"] else b["low"]
    return mass, tree, loop


def dress(mass, tree):
    """Chọn kiểu, màu, ô cửa; đổi lựa chọn khi trùng với nhà sát vách."""
    first, second = tree.query(tree.geometries, predicate="dwithin", distance=3.0); beside = defaultdict(set)
    for i, j in zip(first, second):
        if i != j and mass[i]["id"] != mass[j]["id"]: beside[i].add(j)
    by_id, changed = {}, 0
    for i, b in enumerate(mass):
        if b["id"] in by_id: b.update({k: by_id[b["id"]][k] for k in ("style", "look", "paint", "hue")}); continue
        b["style"] = style = choose(b, b["away"] < NEAR); looks, colors = LOOKS[style], PALETTE["office" if style == "hotel" else style]; pick = b["seed"]
        taken = {mass[j]["paint"] for j in beside[i] if "paint" in mass[j]}, {mass[j]["look"] for j in beside[i] if "look" in mass[j]}
        order = lambda options, k, used: next((options[(k + i) % len(options)] for i in range(len(options)) if options[(k + i) % len(options)] not in used), options[k % len(options)])
        look, paint = order(looks, pick // 7, taken[1]), order(colors, pick // 131, taken[0]); changed += look != looks[pick // 7 % len(looks)] or paint != colors[pick // 131 % len(colors)]
        if b["id"] in NAMED: _, look, paint = NAMED[b["id"]]
        b["look"], b["paint"] = look, paint; b["hue"] = srgb(paint) * (0.88 + 0.2 * (pick // 17 % 100) / 100); by_id[b["id"]] = b
    same = sum(mass[i]["paint"] == mass[j]["paint"] and mass[i]["look"] == mass[j]["look"] and len(LOOKS[mass[i]["style"]]) > 2 for i in beside for j in beside[i] if i < j)
    return changed, same


def raise_house(b, walls):
    """Tường, mái của một nhà vào node `building`."""
    poly, style = b["poly"], b["style"]; luck = b["seed"] // 13 % 100 / 100; tall = b["top"] - b["floor"]; roof = None
    if style in ("old", "villa", "temple") and not b["raised"] and tall > 3 and poly.area > 16 and not poly.interiors: roof = pitched(poly, b["face"]["out"], style, min(2.6 if style != "temple" else 3.4, tall * (0.3 if style != "temple" else 0.45)))
    if roof is not None and max(roof.level(np.asarray(poly.exterior.coords)).max(), 0) < roof.rise - 0.02 and style != "villa": roof.rise = max(float(roof.level(shapely.get_coordinates(poly)).max()), 0.3)
    b["roof"] = roof; b["eave"] = eave = b["top"] - (roof.rise if roof else 0.0)
    levels = b["tags"].get("building:levels"); levels = int(float(levels)) if levels and levels.replace(".", "", 1).isdigit() else 0
    gh, sh, count = storeys(eave - b["floor"], style, luck, levels); b["gh"], b["sh"], b["count"] = gh, sh, count
    if b["raised"]: b["gh"] = gh = 0.02; sh = max(eave - b["floor"] - 0.3, 2.5); count = max(1, round(sh / 3.4)); sh /= count; b["sh"], b["count"] = sh, count
    weather = {"old": 0.85, "tube": 0.55, "villa": 0.5, "office": 0.4, "hotel": 0.25, "tower": 0.12, "temple": 0.8, "stone": 0.7}[style] * (0.6 + 0.6 * (b["seed"] // 29 % 100) / 100)
    seed = b["seed"] % 251; hue = b["hue"].tolist(); target, lower, margin = BAY[style]
    for w in b["walls"]:
        long, kind = w["long"], w["kind"]; upper, ground_cell = b["look"]; up = down = 0; room = max(long - 2 * margin, 0.1)
        if long > 1.6 and kind in ("front", "court"):
            up, down = max(1, round(room / target)), max(1, round(room / lower))
            if kind == "court" and ground_cell in (ROLL, ROLL_COLOR, SHOP, FOLD): ground_cell = BARRED
            if style == "villa": down = up
        elif long > 2.2 and kind in ("back", "slit"):
            if style == "tower": up = down = max(1, round(room / target))
            else:
                if style in ("tube", "old"): upper = [ALU, SMALL, BLOCKS, CAGED][(b["seed"] // 5 + len(b["walls"])) % 4] if kind == "back" else SMALL
                up = max(1, round(room / (3.6 if kind == "back" else 5.5))); down = up; ground_cell = ground_cell if ground_cell == ENTRANCE else BARRED  # nhà cơ quan: kính quanh cả tầng trệt
        if style == "stone" and b["look"][0] == 255: up = down = 0
        if ground_cell == 255: down = 0
        up, down = min(up, 250), min(down, 250); w["up"], w["down"], w["room"], w["cells"] = up, down, room, (upper, ground_cell)
        cell, size = (upper if up else 0, ground_cell if down else 0, up, down), (min(round(gh * 50), 255), min(round(sh * 50), 255), count, seed)
        run = -long / 2; tone = (*hue, weather if kind != "party" else min(weather + 0.25, 1), room, eave - b["floor"], b["floor"], *cell, *size); line = w["line"].tolist()
        for (ax, ay), (cx, cy), step in zip(line[:-1], line[1:], w["size"].tolist()):
            nx, ny = (cy - ay) / step, (ax - cx) / step
            if roof is None: walls.quads.append((ax, ay, cx, cy, b["low"], eave, eave, run, run + step, nx, ny, *tone))
            else:
                t = roof.cuts(np.array([ax, ay]), np.array([cx, cy])); xy = np.array([ax, ay]) + np.array([cx - ax, cy - ay]) * t[:, None]; top = (eave + roof.level(xy)).tolist(); xy, t = xy.tolist(), t.tolist()
                for k in range(len(t) - 1): walls.quads.append((*xy[k], *xy[k + 1], b["low"], top[k + 1], top[k], run + step * t[k], run + step * t[k + 1], nx, ny, *tone))
            run += step
    # Mái
    red = srgb(["#8a4a33", "#7d4a38", "#94553a", "#6f4436"][b["seed"] % 4]); grey = srgb(["#8d8a82", "#9a948a", "#7f7d78", "#a39c8f"][b["seed"] // 3 % 4]); sheet = srgb(["#7f8f9a", "#8c5a48", "#5f7f74", "#9aa0a2"][b["seed"] // 11 % 4])
    for part, i in (roof.pieces(poly) if roof else [(poly, None)]):
        parts = [g for g in shapely.get_parts(part) if g.geom_type == "Polygon" and g.area > 0.02]
        if not parts: continue
        tri, _ = triangulate(parts); xy = tri.reshape(-1, 2)
        if i is None:
            code = METAL_ROOF if style == "tube" and b["seed"] % 5 < 2 else FLAT_ROOF; n = [0, 0, 1]; uv = xy; color = sheet if code == METAL_ROOF else grey
        else:
            code, (p, m) = TILE_ROOF, roof.planes[i]; n = np.append(-m * roof.slope, 1.0); n /= np.linalg.norm(n); uv = np.column_stack([xy @ np.array([-m[1], m[0]]), (xy - p) @ m * np.hypot(1, roof.slope)]); color = red
        walls.add(np.column_stack([xy, eave + (roof.level(xy) if roof else np.zeros(len(xy)))]), n, color, weather, uv, (0, 0), (code, 0, 0, 0), (0, 0, 0, seed))
    if b["raised"]:
        tri, _ = triangulate([poly]); xy = tri[:, ::-1].reshape(-1, 2); walls.add(np.column_stack([xy, np.full(len(xy), b["low"])]), [0, 0, -1], grey, weather, xy, (0, 0), (FLAT_ROOF, 0, 0, 0), (0, 0, 0, seed))


# ---------------------------------------------------------------- phần nhô ra

WHITE, IRON, SLAB = srgb("#e4dfd2"), srgb("#3a3f42"), srgb("#c9c3b5")


class Extras:
    def __init__(self):
        self.ac, self.tanks, self.wires, self.signs, self.blades, self.shops, self.places = [], [], [], 0, 0, Counter(), []


def edge_frames(b, w):
    """Mỗi cạnh của tường: (hệ trục có gốc ở mép trái cao độ nền nhà, u bắt đầu, dài)."""
    u = 0.0
    for a, c, size in zip(w["line"][:-1], w["line"][1:], w["size"]):
        d = (c - a) / size; yield frame((a[0], a[1], b["floor"]), d, (d[1], -d[0])), u, size; u += size


def railing(kit, at, u0, u1, depth, z, style, high=0.95):
    """Lan can ba mặt, ảnh có lỗ."""
    for A, B in ((at(u0, 0, z), at(u0, depth, z)), (at(u0, depth, z), at(u1, depth, z)), (at(u1, depth, z), at(u1, 0, z))):
        A, B = np.asarray(A), np.asarray(B); long = np.linalg.norm(B - A); n = max(1, int(np.ceil(long / 4))); up = np.array([0, 0, high])
        for k in range(n):
            p, q = A + (B - A) * k / n, A + (B - A) * (k + 1) / n; kit.quad(p, q, q + up, p + up, np.ones(3), ATLAS, Kit.atlas(RAILS[style], min(1, round(long / n / 4 * 16) / 16 or 0.0625)), both=True)


def facade_uv(cell, y0=0.0, y1=1.0):
    """uv bốn góc của một ô trong bảng cửa."""
    u, v = cell % 8 / 8, cell // 8 / 8; e = 0.002; return [(u + e, v + 1 / 8 - y0 / 8 - e), (u + 1 / 8 - e, v + 1 / 8 - y0 / 8 - e), (u + 1 / 8 - e, v + (1 - y1) / 8 + e), (u + e, v + (1 - y1) / 8 + e)]


def shop_door(b, kit, at, u, wide, high, kind, more, rng):
    """Cửa của gian có biển hiệu: phòng bên trong đúng nghề, hoặc cửa cuốn đóng."""
    wide = min(wide - 0.1, 3.9); high = min(high, 2.75)
    if wide < 1.5 or high < 2.0: return
    a, c, d = u - wide / 2, u + wide / 2, 0.03; face = [at(a, d, 0), at(c, d, 0), at(c, d, high), at(a, d, high)]
    mid, out = at(u, 0.0, 0.0), at(u, 1.0, 0.0) - at(u, 0.0, 0.0); shut = kind is None or rng.random() < CLOSED
    more.places.append([round(float(v), 3) for v in (mid[0], mid[1], out[0], out[1], wide)] + [-1 if shut else kind])
    if shut: more.shops["đóng"] += 1; kit.quad(*face, srgb("#b9b5aa"), FACADE, facade_uv((ROLL if rng.random() < 0.6 else ROLL_COLOR) + int(rng.integers(2)), 0.0, 0.8))
    else:
        more.shops[kind] += 1; kit.quad(*face, np.array([kind, round(wide * 40), 1.0 if kind in OPEN_FRONT else 0.0]) / 255, SHOPROOM, [(0, 0), (wide, 0), (wide, high), (0, high)])
        if kind in OPEN_FRONT:  # cửa cuốn kéo lên để lộ hộp cuốn
            kit.box(at, a, c, 0.0, 0.2, high - 0.02, high + 0.22, srgb("#8d9194"), SMOOTH, skip="b")


def decorate(b, w, kit, more, rng):
    """Một mặt tiền quay ra đường: gờ, ban công, biển hiệu, mái hiên, cục nóng."""
    style, hue = b["style"], b["hue"]; gh, sh, count = b["gh"], b["sh"], b["count"]; crown = b["eave"] - b["floor"]; long = w["long"]; edges = list(edge_frames(b, w)); clear = min(w["house"], 30)
    trim = WHITE if style in ("villa", "hotel", "office") else np.clip(hue * 1.12, 0, 1); private = not b["tags"].get("name") and style in ("tube", "old")
    for at, _, size in edges:  # gờ chạy suốt mặt nhà
        if size < 0.4: continue
        if b["roof"] is None and style != "stone":
            kit.box(at, 0, size, 0, 0.22 if style != "villa" else 0.42, crown - 0.16, crown + 0.02, trim, skip="b")
            if style == "villa": kit.box(at, 0, size, 0, 0.2, crown - 0.42, crown - 0.16, trim, skip="bt")
        elif b["roof"] is not None:  # diềm mái ngói đua ra
            kit.quad(at(0, 0.62, crown - 0.32), at(size, 0.62, crown - 0.32), at(size, 0, crown + 0.03), at(0, 0, crown + 0.03), srgb("#84492f"), ROOF_TILE); kit.box(at, 0, size, 0, 0.62, crown - 0.40, crown - 0.32, srgb("#5a4030"), SMOOTH, skip="bt")
        if count and style in ("villa", "office", "hotel"): kit.box(at, 0, size, 0, 0.14, gh - 0.12, gh + 0.06, trim, skip="b")
        if style in ("villa", "office", "stone") and (style == "stone" or not w["down"]): kit.box(at, 0, size, 0, 0.07, -0.6, 0.55, srgb("#a8a294"), STONE, skip="bd")
    def slot(u, half):
        for at, start, size in edges:
            if start + half <= u <= start + size - half: return at, u - start
        return None
    if style in ("villa", "office") and w["down"]:  # bệ đá chân tường, chừa chỗ có cửa đi
        lane = w["room"] / w["down"]; centers = [long / 2 - w["room"] / 2 + lane * (i + 0.5) for i in range(w["down"])]; cell, half = w["cells"][1], 0.95
        doors = centers if cell == ARCH_DOOR else [centers[w["down"] // 2]] if cell == BARRED and w["down"] > 2 else [long / 2] if cell != BARRED else []; half = long if cell not in (ARCH_DOOR, BARRED) else half
        stops = np.array([0.0, *[v for d in doors for v in (d - half, d + half)], long]).clip(0, long)
        for a, c in zip(stops[::2], stops[1::2]):
            for at, start, size in edges:
                lo, hi = max(a - start, 0), min(c - start, size)
                if hi - lo > 0.15: kit.box(at, lo, hi, 0, 0.07, -0.6, 0.55, srgb("#a8a294"), STONE, skip="bd")
    if w["up"] == 0 or long < 2.2: return
    pitch = w["room"] / w["up"]; bays = [long / 2 - w["room"] / 2 + pitch * (i + 0.5) for i in range(w["up"])]
    if style == "villa" and long > 7:  # trụ áp tường ở hai góc
        for u in (0.28, long - 0.28):
            if (s := slot(u, 0.24)): kit.box(s[0], s[1] - 0.24, s[1] + 0.24, 0, 0.1, 0.55, crown - 0.42, WHITE, skip="btd")
    low_balcony = 0.0
    if count and style in ("tube", "old", "villa", "hotel") and clear > 2.5:
        whole = style in ("tube", "old") and long < 7; chance = {"tube": 0.8, "old": 0.5, "villa": 0.45, "hotel": 0.6}[style]; rail = {"villa": 2, "hotel": 1}.get(style, b["seed"] // 3 % 4 if style == "tube" else 1); same = rng.random() < chance
        for floor in range(count):
            if rng.random() > (0.9 if same else 0.12): continue
            z = gh + floor * sh; depth = 0.95 if whole else 0.7
            spots = [(long / 2, long / 2 - 0.12)] if whole else [(u, min(pitch / 2 - 0.12, 1.25)) for k, u in enumerate(bays) if style == "hotel" or abs(k - (len(bays) - 1) / 2) < 1.1]
            for u, half in spots:
                if (s := slot(u, half)) is None: continue
                at, u = s; kit.box(at, u - half, u + half, 0, depth, z - 0.14, z + 0.02, SLAB if style != "villa" else WHITE, skip="b"); railing(kit, at, u - half + 0.03, u + half - 0.03, depth - 0.03, z + 0.02, rail)
                if floor == 0: low_balcony = max(low_balcony, depth)
                if style == "villa":
                    for side in (-1, 1): kit.box(at, u + side * (half - 0.25) - 0.09, u + side * (half - 0.25) + 0.09, 0, 0.45, z - 0.5, z - 0.14, WHITE, skip="bt")
                if whole and rng.random() < 0.4:  # cây cảnh
                    for x in np.arange(u - half + 0.35, u + half - 0.3, rng.uniform(0.7, 1.3)):
                        if rng.random() < 0.6: h = rng.uniform(0.7, 1.1); cell = POTS[rng.integers(2)]; kit.quad(at(x - h / 2, depth - 0.25, z + 0.02), at(x + h / 2, depth - 0.25, z + 0.02), at(x + h / 2, depth - 0.25, z + h), at(x - h / 2, depth - 0.25, z + h), np.ones(3), ATLAS, Kit.atlas(cell), both=True)
                if whole and floor and rng.random() < 0.22:  # chuồng cọp
                    n = max(1, round(2 * half / 2.4))
                    for k in range(n): a, c = u - half + 2 * half * k / n, u - half + 2 * half * (k + 1) / n; kit.quad(at(a, depth, z + 0.95), at(c, depth, z + 0.95), at(c, depth, z + sh - 0.15), at(a, depth, z + sh - 0.15), np.ones(3), ATLAS, Kit.atlas(CAGE), both=True)
    if style in ("tube", "old") or style == "hotel" and long < 14:  # cục nóng điều hòa giữa các gian hoặc sát mép
        for floor in range(count):
            for u in ([0.55, long - 0.55] if len(bays) == 1 else [(a + c) / 2 for a, c in zip(bays[:-1], bays[1:])]):
                if rng.random() < (0.34 if style != "hotel" else 0.2) and (s := slot(u, 0.42)):
                    p = s[0](s[1], 0.19, gh + floor * sh + rng.choice([0.45, sh - 0.75])); n = s[0](0, 1, 0) - s[0](0, 0, 0); more.ac.append([round(float(v), 2) for v in (p[0], p[2], -p[1], np.arctan2(n[0], -n[1]))])
    # Tầng trệt: biển hiệu, mái hiên, biển dọc
    if private and w["cells"][1] in (ROLL, ROLL_COLOR, SHOP, FOLD, PLANKS) and gh > 2.7:
        lane = w["room"] / w["down"]
        for k in range(w["down"]):
            u = long / 2 - w["room"] / 2 + lane * (k + 0.5); wide = min(lane - 0.15, 4.4); high = min(wide / 4, 0.95 if count else 0.6); s = slot(u, wide / 2)
            if s is None: continue
            at, u = s
            if rng.random() < 0.82 and wide > 1.6:
                d = low_balcony + 0.04 if low_balcony else 0.12; z = gh - 0.3 if low_balcony else (gh - high * 0.55 if count else crown - high - (0.46 if b["roof"] else 0.22)); which = SIGN_ORDER[more.signs % len(SIGNS)]; cell = SIGNS[which]; more.signs += 1; shop_door(b, kit, at, u, wide, min(z - 0.12, gh - 0.45), SHOP_OF[which], more, np.random.default_rng(b["seed"] * 31 + more.signs))
                kit.box(at, u - wide / 2, u + wide / 2, d, d + 0.1, z, z + high, IRON, SMOOTH, skip="fb"); kit.quad(at(u - wide / 2, d + 0.1, z), at(u + wide / 2, d + 0.1, z), at(u + wide / 2, d + 0.1, z + high), at(u - wide / 2, d + 0.1, z + high), np.ones(3), ATLAS, Kit.atlas(cell))
            if rng.random() < 0.55 and clear > 3 and not low_balcony:
                z, out, half = gh * 0.79, rng.uniform(0.9, 1.35), lane / 2 - 0.08; a, c = at(u - half, 0.02, z), at(u + half, 0.02, z); drop = np.array([0, 0, -0.42]); o = at(0, out, 0) - at(0, 0, 0)
                if rng.random() < 0.65:
                    cell = AWNINGS[rng.integers(4)]; uv = Kit.atlas(cell); kit.quad(a + o + drop, c + o + drop, c, a, np.ones(3), ATLAS, uv, both=True); lip = np.array([0, 0, -0.2]); x, y, ww, _ = cell; kit.quad(a + o + drop + lip, c + o + drop + lip, c + o + drop, a + o + drop, np.ones(3), ATLAS, Kit.atlas((x, y + 200, ww, 50)), both=True)
                else: kit.quad(a + o + drop, c + o + drop, c, a, srgb(["#8fa0a8", "#7c4f40", "#5d7d74"][rng.integers(3)]), METAL, both=True)
        if count and rng.random() < 0.5 and clear > 4 and (s := slot(0.2 if rng.random() < 0.5 else long - 0.2, 0.1)):
            at, u = s; cell = BLADES[(more.blades * 7) % 16]; more.blades += 1; z, high, reach = gh + 0.75, min(2.1, sh * count - 1.0), 0.7
            if high > 1.4:
                d0 = max(low_balcony, 0.0) + 0.12; p, q = at(u - 0.05, d0, z), at(u - 0.05, d0 + high / 3, z); up = np.array([0, 0, high]); side = at(0.1, 0, 0) - at(0, 0, 0)
                kit.quad(p, q, q + up, p + up, np.ones(3), ATLAS, Kit.atlas(cell)); kit.quad(q + side, p + side, p + side + up, q + side + up, np.ones(3), ATLAS, Kit.atlas(cell)); kit.box(at, u - 0.05, u + 0.05, d0, d0 + high / 3, z, z + high, IRON, SMOOTH, skip="lr"); kit.box(at, u - 0.02, u + 0.02, 0, d0, z + high * 0.8, z + high * 0.8 + 0.05, IRON, SMOOTH, skip="fb")
        if count and rng.random() < 0.16 and (s := slot(long / 2 + 0.9, 0.5)):  # cờ treo chéo trước nhà
            at, u = s; a, z = at(u, low_balcony, gh + 0.9), 1.25; o = at(0, 0.9, 0) - at(0, 0, 0); kit.quad(a + o * 0.15 + [0, 0, z * 0.2], a + o + [0, 0, z * 0.2], a + o + [0, 0, z * 0.7], a + o * 0.15 + [0, 0, z * 0.7], np.ones(3), ATLAS, Kit.atlas(FLAG), both=True)
    if style in ("office", "hotel", "tower") and long > 9 and clear > 5:  # mái đón giữa nhà
        if (s := slot(long / 2, 2.6)): at, u = s; kit.box(at, u - 2.6, u + 2.6, 0, 2.2, gh - 0.42, gh - 0.16, srgb("#d9d6cd"), skip="b"); [kit.box(at, u + x - 0.12, u + x + 0.12, 1.85, 2.09, -0.3, gh - 0.42, srgb("#d9d6cd"), skip="td") for x in (-2.35, 2.35)]


def top_side(b, kit, more, rng):
    """Tum, mái tôn, bồn nước trên mái bằng; chỉ đặt lọt trong nhà nên không chạm nhà bên."""
    if b["roof"] is not None or b["poly"].area < 28 or b["style"] in ("stone", "temple", "tower"): return
    circle = shapely.maximum_inscribed_circle(b["poly"], tolerance=0.2); center, r = np.array(circle.coords[0]), circle.length
    if r < 1.5: return
    out = b["face"]["out"]; along = np.array([-out[1], out[0]]); at = frame((*center, b["eave"]), along, out); half = min(r * 0.66, 2.2); luck = rng.random()
    if luck < 0.5:
        kit.box(at, -half, half, -half, half * 0.6, 0, 2.5, np.clip(b["hue"] * 0.95, 0, 1), skip="d"); kit.box(at, -half - 0.2, half + 0.2, -half - 0.2, half * 0.6 + 0.35, 2.5, 2.62, SLAB, skip="d")
        kit.quad(at(-0.45, half * 0.6 + 0.02, 0.05), at(0.45, half * 0.6 + 0.02, 0.05), at(0.45, half * 0.6 + 0.02, 2.05), at(-0.45, half * 0.6 + 0.02, 2.05), srgb("#4d5a58"), SMOOTH)
        if rng.random() < 0.7: p = at(0, -half * 0.4, 2.62); more.tanks.append([round(float(v), 2) for v in (p[0], p[2], -p[1], rng.uniform(0, 3))])
    elif luck < 0.8:
        for u in (-half, half):
            for d in (-half, half): kit.box(at, u - 0.05, u + 0.05, d - 0.05, d + 0.05, 0, 2.3 + (0.35 if d < 0 else 0), IRON, SMOOTH, skip="td")
        kit.quad(at(-half - 0.3, half + 0.3, 2.25), at(half + 0.3, half + 0.3, 2.25), at(half + 0.3, -half - 0.3, 2.7), at(-half - 0.3, -half - 0.3, 2.7), srgb(["#7f8f9a", "#8c5a48", "#5f7f74"][rng.integers(3)]), METAL, both=True)
    if luck > 0.42 and rng.random() < 0.7: p = at(half * 0.5, -half * 0.5, 0); more.tanks.append([round(float(v), 2) for v in (p[0], p[2], -p[1], rng.uniform(0, 3))])


def string_wires(fronts, loop, more, rng):
    """Bó dây chạy dọc mặt nhà phố và nhà ống, nối sang nhà kế tiếp nếu còn gần."""
    anchors = []
    for b, w in fronts:
        if b["style"] not in ("tube", "old") or w["long"] < 2.5 or not b["count"]: continue
        first, *_, last = [*edge_frames(b, w)] if len(w["size"]) > 1 else [*edge_frames(b, w)] * 2
        anchors.append((first[0](0.25, 0.32, b["gh"] + 0.45), last[0](last[2] - 0.25, 0.32, b["gh"] + 0.45), w["out"]))
    for i, (a, c, out) in enumerate(anchors):
        links = [(a, c)]
        best = min(((np.linalg.norm(p - c), p) for j, (p, _, o) in enumerate(anchors) if j != i and o @ out > 0.8), key=lambda v: v[0], default=None)
        if best and best[0] < 14: links.append((c, best[1]))
        for p, q in links:
            for k in range(4):
                j = np.array([0, 0, k * 0.13 + rng.uniform(-0.03, 0.03)]); more.wires.append([round(float(v), 2) for v in (p[0], p[2] + j[2], -p[1], q[0], q[2] + j[2], -q[1], rng.uniform(0.02, 0.06) * np.linalg.norm(q - p))])


def main():
    begin = time.perf_counter(); mass, tree, loop = prepare(); changed, same = dress(mass, tree); print(f"[{time.perf_counter() - begin:5.1f}s] {len(mass)} khối, đổi kiểu {changed} nhà vì trùng nhà bên, còn {same} cặp trùng")
    walls, kits, more = defaultdict(Walls), defaultdict(Kit), Extras(); fronts = []
    mass = [b for b in mass if b["id"] not in REPLACED]
    for b in mass: raise_house(b, walls[tile_of(b["poly"].centroid.x, b["poly"].centroid.y)])
    # Theo thứ tự dọc tuyến đua để biển hiệu không lặp gần nhau.
    near = sorted((b for b in mass if b["away"] < NEAR and not b["raised"]), key=lambda b: loop.project(b["poly"].centroid))
    for b in near:
        kit, rng = kits[tile_of(b["poly"].centroid.x, b["poly"].centroid.y)], np.random.default_rng(b["seed"])
        for w in b["walls"]:
            if w["kind"] == "front" and w["long"] > 1.6: decorate(b, w, kit, more, rng); fronts.append((b, w))
        top_side(b, kit, more, rng)
    string_wires(fronts, loop, more, np.random.default_rng(5))
    out = BUILD / "houses"; "gan" in sys.argv or shutil.rmtree(out, ignore_errors=True); total = Counter()
    for (tx, tz), w in walls.items():
        origin = np.array([tx * TILE, 0.0, tz * TILE]); nodes = {"building": w.arrays(origin)}; total["tường"] += len(nodes["building"]["POSITION"]) // 3
        if (k := kits.get((tx, tz))) and k.p: nodes["kit"] = k.arrays(origin); total["nhô ra"] += k.triangles
        write_glb(out / f"tile_{tx}_{tz}.glb", nodes, origin)
    (PUBLIC / "houses.json").write_text(json.dumps({"ac": more.ac, "tanks": more.tanks, "wires": more.wires}, separators=(",", ":")), encoding="utf-8", newline="\n")
    bare = [(b["id"], round(b["poly"].area), round(b["top"] - b["floor"], 1), [(round(w["long"], 1), w["kind"]) for w in b["walls"]]) for b in near if b["style"] != "stone" and not any(w["up"] or w["down"] for w in b["walls"])]
    print(f"[{time.perf_counter() - begin:5.1f}s] tam giác {dict(total)}; {len(near)} nhà cách tuyến dưới {NEAR:.0f} m, {len(fronts)} mặt tiền, {len(kits)} ô có phần nhô ra; {more.signs} biển, {more.blades} biển dọc, {len(more.ac)} cục nóng, {len(more.tanks)} bồn, {len(more.wires)} dây")
    print("cửa hàng:", dict(more.shops))
    # Cho tools/map/street.py bày xe máy, bàn ghế: [đông, bắc, hướng ra đường (đông, bắc), bề ngang, kiểu đang mở hoặc -1].
    (BUILD / "shops.json").write_text(json.dumps(more.places), encoding="utf-8")
    print("kiểu nhà:", dict(Counter(b["style"] for b in mass)), "| sát tuyến:", dict(Counter(b["style"] for b in near)), "| mái dốc:", sum(b["roof"] is not None for b in mass))
    high = [b["sh"] for b in mass if b["count"]]; print(f"tầng trên cao {min(high):.2f} đến {max(high):.2f} m, tầng trệt {min(b['gh'] for b in mass if b['count'] and not b['raised']):.2f} đến {max(b['gh'] for b in mass if b['count']):.2f} m; nhà sát tuyến không có cửa nào: {bare}")


SIGN_ORDER = np.random.default_rng(3).permutation(len(SIGNS))
if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
