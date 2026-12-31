"""Bày đồ trên vỉa hè sát tuyến đua: xe máy, xe đạp, xe đẩy, bàn ghế nhựa, thùng rác, chậu cây; khán giả và rào quanh vạch xuất phát.
Không phải khảo sát: rải theo quy tắc trước đúng các gian cửa hàng đã dựng (data/build/shops.json, houses.py ghi ra), ghi trong DATA_GAPS.md.
Luật: sát tường, cách mép đường ít nhất CLEAR mét, không chồng lên cây, đèn, ghế, không lấn hành lang đua.
"""
from __future__ import annotations

import json
from collections import Counter, defaultdict

import numpy as np
import shapely
from shapely import LineString, unary_union

from colliders import load as load_layer
from common import BUILD, PUBLIC
from dress import Ground, Region, cm

BIKE, SCOOTER, BICYCLE, CART, STOOL, TABLE, BIN, POT = range(8)
RADIUS = {BIKE: 0.36, SCOOTER: 0.38, BICYCLE: 0.32, CART: 0.6, STOOL: 0.17, TABLE: 0.32, BIN: 0.3, POT: 0.26}
CLEAR = 1.5
COFFEE, CLOTHES, GROCERY, PHO, GLASSES, PHONE, GIFT, DRUG = range(8)


def main():
    rng = np.random.default_rng(2027)
    layer = defaultdict(list)
    for props, g in load_layer("surfaces"): layer[props["layer"]].append(g)
    drive = Region(unary_union([unary_union(layer[k]) for k in ("road", "ramp", "bridge_deck") if k in layer])); walls = Region(unary_union([g for _, g in load_layer("buildings")])); raised = Ground("sidewalk", "ground")
    track = np.array(json.loads((PUBLIC / "race_loop.json").read_text(encoding="utf-8"))["points"]); loop = track[:, [0, 2]] * [1, -1]
    ahead = np.roll(loop, -1, 0) - loop; ahead /= np.hypot(*ahead.T)[:, None]; across = np.column_stack([-ahead[:, 1], ahead[:, 0]])
    race = Region(unary_union([LineString([c + n * min(l, 14), c - n * min(r, 14)]).buffer(0.6, cap_style="flat") for c, n, l, r in zip(loop, across, track[:, 3], track[:, 4])]))
    dress = json.loads((PUBLIC / "dress.json").read_text(encoding="utf-8"))["tiles"].values()
    fixed = np.array([[o[0] / 100, -o[2] / 100, r] for t in dress for name, r in (("trees", 0.35), ("lamps", 0.2), ("benches", 0.9)) for o in t.get(name, [])]); placed = [np.zeros((0, 3))]; why = Counter()

    def free(q, r, clear=CLEAR, gap=0.05, wall=0.04):
        if drive.near(*q, clear + r): why["sát đường"] += 1; return None
        if race.near(*q, clear + r): why["sát đường đua"] += 1; return None
        if walls.near(*q, wall): why["vào tường"] += 1; return None
        if (np.hypot(*(fixed[:, :2] - q).T) < fixed[:, 2] + r).any(): why["vướng cây, đèn"] += 1; return None
        mine = np.concatenate(placed)
        if len(mine) and (np.hypot(*(mine[:, :2] - q).T) < mine[:, 2] + r + gap).any(): why["vướng đồ khác"] += 1; return None
        z = float(raised.at([q])[0])
        if not np.isfinite(z): why["ngoài vỉa hè"] += 1; return None
        return z

    items = []
    def put(kind, q, heading, out, off, gap=0.05):
        """heading: đầu xe quay về đâu; out: hướng từ tường ra đường; off: cách tường bao nhiêu, để đồ văng không lọt vào nhà."""
        z = free(q, RADIUS[kind], gap=gap)
        if z is None: return False
        # Xe dài gần hai mét: thử cả đầu và đuôi.
        if kind in (BIKE, SCOOTER, BICYCLE, CART):
            f = np.array([np.sin(heading), np.cos(heading)]) * (0.75 if kind != CART else 0.35)
            if drive.near(*(q + f), CLEAR + 0.2) or drive.near(*(q - f), CLEAR + 0.2) or walls.near(*(q + f), 0.03) or walls.near(*(q - f), 0.03): why["đầu đuôi vướng"] += 1; return False
        placed.append(np.array([[*q, RADIUS[kind]]])); items.append([*cm((q[0], z, -q[1])), round(np.degrees(heading)) % 360, kind, int(rng.integers(12)), round(np.degrees(np.arctan2(out[0], out[1]))) % 360, round(off * 100)]); return True

    shops = [(np.array(s[:2]), np.array(s[2:4]), s[4], int(s[5])) for s in json.loads((BUILD / "shops.json").read_text(encoding="utf-8"))]
    for k, (mid, n, wide, kind) in enumerate(shops):
        t = np.array([-n[1], n[0]]); half = wide / 2; outward = np.arctan2(*n); at = lambda u, d: mid + t * u + n * d
        depth = next((d for d in np.arange(0.6, 9, 0.2) if drive.near(*at(0, d), CLEAR)), 9.0)  # từ tường tới chỗ còn cách mép đường CLEAR
        def row(u0, u1, share):
            """Xe máy xếp hàng: đủ sâu thì dựng vuông góc với tường, đuôi quay vào nhà; hẹp thì nép dọc tường."""
            if depth >= 2.35:
                lean = rng.uniform(-0.16, 0.16); face = outward + (np.pi if rng.random() < 0.3 else 0)
                for u in np.arange(u0 + 0.36, u1 - 0.3, 0.76):
                    if rng.random() < share: which = BICYCLE if rng.random() < 0.09 else SCOOTER if rng.random() < 0.45 else BIKE; put(which, at(u + rng.uniform(-0.04, 0.04), 1.22 + rng.uniform(-0.08, 0.1)), face + lean + rng.normal(0, 0.05), n, 1.2)
            elif depth >= 1.0 and u1 - u0 > 1.9 and rng.random() < share: put(SCOOTER if rng.random() < 0.5 else BIKE, at((u0 + u1) / 2, 0.5), outward + np.pi / 2 * (1 if rng.random() < 0.5 else -1), n, 0.5)
        if kind == -1: row(-half, half, 0.62 if rng.random() < 0.7 else 0.0)
        elif kind in (PHO, COFFEE):
            side = 1 if rng.random() < 0.5 else -1; sets = [0.0] if wide < 2.6 else [-side * wide * 0.28, side * wide * 0.12]
            for u in sets:
                d = 0.95 + rng.uniform(0, 0.15)
                if not put(TABLE, at(u, d), rng.uniform(0, 6.3), n, d): continue
                for a in np.arange(4) * np.pi / 2 + rng.uniform(0, 1.5):
                    if rng.random() < 0.85: put(STOOL, at(u, d) + np.array([np.cos(a), np.sin(a)]) * 0.56, a, n, d, gap=0.0)
            if depth > 4.4 and rng.random() < 0.6:  # vỉa hè rộng: thêm một dãy bàn phía ngoài
                for u in sets:
                    if put(TABLE, at(u + 0.2, 2.4), 0, n, 2.4):
                        for a in np.arange(4) * np.pi / 2 + rng.uniform(0, 1.5): put(STOOL, at(u + 0.2, 2.4) + np.array([np.cos(a), np.sin(a)]) * 0.56, a, n, 2.0, gap=0.0)
            row(side * half - (0.9 if side > 0 else 0), side * half + (0 if side > 0 else 0.9), 0.8)
        else:
            row(-half, -0.6, 0.7); row(0.6, half, 0.7)
        if kind != -1 and rng.random() < 0.55:
            for s in (-1, 1): put(POT, at(s * (half - 0.12), 0.34), 0, n, 0.34)
        elif rng.random() < 0.16: put(POT, at(half - 0.1, 0.34), 0, n, 0.34)
        if k % 9 == 4: put(BIN, at(half + 0.1, 0.45), outward, n, 0.45)
        if k % 11 == 6 and depth > 2.6: put(CART, at(rng.uniform(-0.4, 0.4), min(depth - 0.7, 3.1)), outward + np.pi / 2, n, 1.6)
    print("đồ vỉa hè", len(items), dict(Counter(("xe số", "xe ga", "xe đạp", "xe đẩy", "ghế", "bàn", "thùng rác", "chậu cây")[i[4]] for i in items)), "bỏ", dict(why))

    # Khán giả quanh vạch xuất phát, đứng sau rào sắt. [x, y, z, hướng nhìn, kiểu người, màu]
    fence, crowd = [], []
    for side, edge in ((1, track[:, 3]), (-1, track[:, 4])):
        for s in np.arange(-64, 46, 2.05):
            if abs(s) < 1.6: continue
            i = int(round(s)) % len(loop); n = across[i] * side; heading = np.arctan2(*-n)
            spot = next((q for off in np.arange(1.75, 4.2, 0.2) if (q := loop[i] + n * (edge[i] + off)) is not None and all(drive.distance(*(q + ahead[i] * e)) >= CLEAR for e in (-1, 0, 1))
                         and np.isfinite(raised.at([q])[0]) and (np.hypot(*(fixed[:, :2] - q).T) > fixed[:, 2] + 0.75).all()), None)
            if spot is None: continue
            fence.append([*cm((spot[0], float(raised.at([spot])[0]), -spot[1])), round(np.degrees(heading)) % 360])
            thick = 0.95 - abs(s + 6) / 75
            for deep, share in ((0.55, 1.0), (1.05, 0.75), (1.6, 0.4)):
                for u in (-0.75, -0.25, 0.28, 0.78):
                    q = spot + n * (deep + rng.uniform(-0.1, 0.1)) + ahead[i] * (u + rng.uniform(-0.1, 0.1))
                    if rng.random() < share * thick and (z := free(q, 0.2, clear=0.8, wall=0.25)) is not None:
                        h = heading + rng.normal(0, 0.25); placed.append(np.array([[*q, 0.2]])); crowd.append([*cm((q[0], z, -q[1])), round(np.degrees(h)) % 360, int(rng.integers(6)), int(rng.integers(12))])
    path = PUBLIC / "street.json"; path.write_text(json.dumps({"items": items, "fence": fence, "crowd": crowd}, separators=(",", ":")), encoding="utf-8", newline="\n")
    print(f"rào {len(fence)} đoạn, khán giả {len(crowd)}; {path.name}: {path.stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
