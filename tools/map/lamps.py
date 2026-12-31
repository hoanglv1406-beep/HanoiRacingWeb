"""Đèn bù cho đường đua: chỗ nào trên tuyến còn tối thì thêm một cột ở vỉa hè gần nhất -> dress.json và cột va chạm trong colliders.json.

Chạy sau dress.py và street.py. Chỉ thêm đèn, mọi thứ khác giữ nguyên từng con số; chạy lại không thêm gì nữa. Vị trí theo quy tắc, không phải khảo sát.
"""
from __future__ import annotations

import json
from collections import defaultdict

import numpy as np
import shapely
from shapely import LineString, unary_union

from colliders import load as load_layer
from common import PUBLIC
from dress import RACE_GAP, Ground, Region, cm, tile_key

# Độ rọi ít nhất trên tim tuyến, và hình dáng đèn: phải khớp STREET, LAKE trong src/world/lamps.ts.
ENOUGH = 0.5
STREET, LAKE = (8.6, 2.0, 32.0, 5.2), (3.1, 0.0, 13.0, 1.9)


def light(at, lamps):
    """Độ rọi tại các điểm `at` (n,2) từ các đèn [đông, bắc, hướng độ, loại]."""
    total = np.zeros(len(at))
    for x, y, heading, kind in lamps:
        up, out, reach, power = LAKE if kind else STREET; h = np.radians(heading)
        far = np.hypot(at[:, 0] - x - np.sin(h) * out, at[:, 1] - y - np.cos(h) * out)
        total += power * up ** 3 / (up * up + far * far) ** 1.5 * np.maximum(1 - (far / reach) ** 2, 0) ** 2
    return total


def main():
    layer = defaultdict(list)
    for props, g in load_layer("surfaces"): layer[props["layer"]].append(g)
    drive = Region(unary_union([unary_union(layer[k]) for k in ("road", "ramp", "bridge_deck") if k in layer])); water = Region(unary_union(layer["water"]))
    walls = Region(unary_union([g for _, g in load_layer("buildings")])); raised = Ground("sidewalk", "ground")
    track = np.array(json.loads((PUBLIC / "race_loop.json").read_text(encoding="utf-8"))["points"]); loop = track[:, [0, 2]] * [1, -1]
    ahead = np.roll(loop, -1, 0) - loop; ahead /= np.hypot(*ahead.T)[:, None]; across = np.column_stack([-ahead[:, 1], ahead[:, 0]])
    race = Region(unary_union([LineString([c + n * min(l, 14), c - n * min(r, 14)]).buffer(0.6, cap_style="flat") for c, n, l, r in zip(loop, across, track[:, 3], track[:, 4])]).buffer(0.01))
    path, file = PUBLIC / "dress.json", PUBLIC / "colliders.json"; data, solids, street = (json.loads(p.read_text(encoding="utf-8")) for p in (path, file, PUBLIC / "street.json"))
    tiles = data["tiles"].values()
    taken = np.array([[o[0] / 100, -o[2] / 100] for t in tiles for name in ("trees", "lamps", "benches") for o in t.get(name, [])] + [[o[0] / 100, -o[2] / 100] for name in ("items", "fence", "crowd") for o in street[name]])
    lamps = [(l[0] / 100, -l[2] / 100, l[3], l[4]) for t in tiles for l in t.get("lamps", [])]
    spots = loop[::3]; bright = light(spots, lamps); skipped = np.zeros(len(spots), bool); added = []
    print(f"trước: {np.mean(bright < ENOUGH):.0%} tuyến dưới {ENOUGH}, tối nhất {bright.min():.2f}")
    ring = np.array([[r * np.sin(a), r * np.cos(a)] for r in np.arange(4, 17, 0.5) for a in np.linspace(0, 2 * np.pi, 48, endpoint=False)])
    while True:
        dark = np.where((bright < ENOUGH) & ~skipped)[0]
        if not len(dark): break
        i = dark[np.argmin(bright[dark])]; found = None
        for d in ring:
            q = spots[i] + d
            if drive.near(*q, 0.55) or race.near(*q, RACE_GAP) or walls.near(*q, 0.5) or water.near(*q, 1.0) or np.hypot(*(taken - q).T).min() < 1.5: continue
            z = float(raised.at([q])[0])
            if np.isfinite(z): found = q; break
        if found is None: skipped[i] = True; continue
        # Tay đèn vươn về phía đường.
        heading = round(float(np.degrees(np.arctan2(*(spots[i] - found))))) % 360; new = (*found, heading, 0)
        added.append((*found, z)); lamps.append(new); taken = np.vstack([taken, found]); bright += light(spots, [new])
        key = tile_key(*found); data["tiles"][key].setdefault("lamps", []).append([*cm((found[0], z, -found[1])), heading, 0])
        if key in solids: solids[key].setdefault("posts", []).append([round(float(v), 2) for v in (found[0], -found[1], 0.09, z - 0.3, z + 8)])
    path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8"); file.write_text(json.dumps(solids, separators=(",", ":")), encoding="utf-8")
    print(f"thêm {len(added)} cột: " + ", ".join(f"({x:.0f}, {-y:.0f})" for x, y, _ in added)); print(f"sau: {np.mean(bright < ENOUGH):.0%} tuyến dưới {ENOUGH}, tối nhất {bright.min():.2f}, không có chỗ đặt: {int(skipped.sum())}")


if __name__ == "__main__":
    main()
