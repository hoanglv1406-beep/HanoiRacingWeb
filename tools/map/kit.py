"""Bộ dựng chi tiết nhỏ và công trình: hộp, tấm, trụ, mái, kèm mã chất liệu. Một chất liệu duy nhất trong game (src/world/houses.ts) đọc mã này."""
from __future__ import annotations

import json
import struct
from functools import lru_cache
from pathlib import Path

import numpy as np

# Mã chất liệu, chở trong kênh alpha của màu đỉnh (nhân 16).
PLASTER, ATLAS, TILE, METAL, STONE, SMOOTH, GLASS, WIRE, GRASS, FACADE, SHOPROOM = range(11)
# uv của từng mẫu trong kit_c (điểm ảnh, góc trên trái và cỡ), xem scripts/build-signs.mjs
SIGNS = [((i % 4) * 512, i // 4 * 128, 512, 128) for i in range(40)]
BLADES = [(i * 128, 1280, 128, 384) for i in range(16)]
RAILS = [(i * 512, 1664, 512, 128) for i in range(4)]
AWNINGS = [(i * 256, 1792, 256, 256) for i in range(4)]
GLYPHS = [(1536 + i * 77, 1971, 77, 77) for i in range(3)]  # ba chữ trên Tháp Bút, từ trên xuống
POTS, FLAG, CAGE = [(1024, 1792, 256, 256), (1280, 1792, 256, 256)], (1536, 1800, 256, 171), (1792, 1792, 256, 256)


@lru_cache(None)
def srgb(code) -> np.ndarray:
    v = np.array([int(code[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


class Kit:
    """Gom tam giác theo (đông, bắc, cao). Mọi hàm nhận hệ trục `at(u, d, z)`: u dọc tường, d nhô ra, z cao."""

    def __init__(self):
        self.p, self.n, self.c, self.t = [], [], [], []

    @property
    def triangles(self):
        return sum(len(p) for p in self.p) // 3

    def tri(self, points, color, kind, uv=None, normal=None):
        """points (k,3,3); uv (k,3,2)."""
        points = np.asarray(points, float).reshape(-1, 3, 3)
        n = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0]); size = np.linalg.norm(n, axis=1); good = size > 1e-10
        n = np.repeat((n[good] / size[good, None])[:, None], 3, axis=1) if normal is None else np.asarray(normal, float).reshape(-1, 3, 3)[good]
        uv = np.zeros((len(points), 3, 2)) if uv is None else np.asarray(uv, float).reshape(-1, 3, 2)
        color = np.broadcast_to(np.append(color, (kind * 16 + 8) / 255), (int(good.sum()) * 3, 4))
        self.p.append(points[good].reshape(-1, 3)); self.n.append(n.reshape(-1, 3)); self.c.append(color); self.t.append(uv[good].reshape(-1, 2))

    def quad(self, a, b, c, d, color, kind, uv=None, both=False):
        """a b c d ngược chiều kim đồng hồ nhìn từ mặt ngoài. uv: bốn cặp, hoặc None thì tính bằng mét."""
        a, b, c, d = (np.asarray(v, float) for v in (a, b, c, d))
        if uv is None:
            w, h = np.linalg.norm(b - a), np.linalg.norm(d - a); uv = [(0, 0), (w, 0), (w, h), (0, h)]
        t = np.asarray(uv, float); self.tri([a, b, c, a, c, d], color, kind, t[[0, 1, 2, 0, 2, 3]])
        if both: self.tri([a, c, b, a, d, c], color, kind, t[[0, 2, 1, 0, 3, 2]])

    @staticmethod
    def atlas(cell, repeat=1.0, flip=False):
        """uv bốn góc (dưới trái, dưới phải, trên phải, trên trái) của một mẫu, có thể lấy một phần bề ngang."""
        x, y, w, h = cell; e = 1.5; u0, u1 = (x + e) / 2048, (x + e + (w - 2 * e) * repeat) / 2048; v0, v1 = (y + h - e) / 2048, (y + e) / 2048
        if flip: u0, u1 = u1, u0
        return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]

    def box(self, at, u0, u1, d0, d1, z0, z1, color, kind=PLASTER, skip=""):
        """Hộp; `skip` bỏ mặt khuất: b sau, f trước, l trái, r phải, t trên, d dưới. +u nhìn từ ngoài vào là sang phải."""
        P = lambda u, d, z: at(u, d, z)
        faces = {"f": (P(u0, d1, z0), P(u1, d1, z0), P(u1, d1, z1), P(u0, d1, z1)), "b": (P(u1, d0, z0), P(u0, d0, z0), P(u0, d0, z1), P(u1, d0, z1)),
                 "l": (P(u0, d0, z0), P(u0, d1, z0), P(u0, d1, z1), P(u0, d0, z1)), "r": (P(u1, d1, z0), P(u1, d0, z0), P(u1, d0, z1), P(u1, d1, z1)),
                 "t": (P(u0, d1, z1), P(u1, d1, z1), P(u1, d0, z1), P(u0, d0, z1)), "d": (P(u0, d0, z0), P(u1, d0, z0), P(u1, d1, z0), P(u0, d1, z0))}
        for name, f in faces.items():
            if name not in skip: self.quad(*f, color, kind)

    def lathe(self, at, u, d, rings, color, kind=PLASTER, sides=12, turn=0.0, start=0.0, sweep=2 * np.pi, smooth=True, cap=True, squash=1.0):
        """Khối tròn xoay quanh trục đứng tại (u, d): rings là các (bán kính, cao)."""
        a = np.linspace(start, start + sweep, sides + 1) + turn; r, z = np.array(rings, float).T
        grid = np.array([[at(u + ri * np.cos(t), d + ri * np.sin(t) * squash, zi) for t in a] for ri, zi in zip(r, z)])
        o, x, y = at(u, d, 0.0), at(u + 1, d, 0.0), at(u, d + 1, 0.0); sign = np.sign(np.cross(x - o, y - o)[2])
        for i in range(len(r) - 1):
            if z[i] == z[i + 1] and r[i] == r[i + 1]: continue
            slope = np.arctan2(r[i] - r[i + 1], z[i + 1] - z[i]) if z[i + 1] != z[i] or r[i + 1] != r[i] else 0
            N = np.array([(x - o) * np.cos(t) * np.cos(slope) + (y - o) * np.sin(t) * np.cos(slope) + np.array([0, 0, np.sin(slope)]) for t in a])
            A, B, C, D = grid[i, :-1], grid[i, 1:], grid[i + 1, 1:], grid[i + 1, :-1]; NA, NB = N[:-1], N[1:]
            s = np.cumsum(np.r_[0, np.linalg.norm(np.diff(grid[i] if r[i] > r[i + 1] else grid[i + 1], axis=0), axis=1)]); up = lambda k: float(np.sum(np.hypot(np.diff(r[:k + 1]), np.diff(z[:k + 1]))))
            ta, tb, tc, td = (np.column_stack([q, np.full(sides, w)]) for q, w in ((s[:-1], up(i)), (s[1:], up(i)), (s[1:], up(i + 1)), (s[:-1], up(i + 1))))
            if sign < 0: A, B, C, D, NA, NB, ta, tb, tc, td = B, A, D, C, NB, NA, tb, ta, td, tc
            self.tri(np.concatenate([np.stack([A, B, C], 1), np.stack([A, C, D], 1)]), color, kind, np.concatenate([np.stack([ta, tb, tc], 1), np.stack([ta, tc, td], 1)]),
                     np.concatenate([np.stack([NA, NB, NB], 1), np.stack([NA, NB, NA], 1)]) if smooth else None)
        if cap and r[-1] > 1e-3:
            c = at(u, d, z[-1]); A, B = grid[-1, :-1], grid[-1, 1:]
            if sign < 0: A, B = B, A
            self.tri(np.stack([np.repeat(c[None], sides, 0), A, B], 1), color, kind)

    def arrays(self, origin):
        p, n, c, t = (np.concatenate(v) for v in (self.p, self.n, self.c, self.t))
        pos = (np.column_stack([p[:, 0], p[:, 2], -p[:, 1]]) - origin).astype(np.float32)
        nor = np.clip(np.round(np.column_stack([n[:, 0], n[:, 2], -n[:, 1], np.zeros(len(n))]) * 127), -127, 127).astype(np.int8)
        return {"POSITION": pos, "NORMAL": nor, "COLOR_0": np.round(np.clip(c, 0, 1) * 255).astype(np.uint8), "TEXCOORD_0": t.astype(np.float32)}


def frame(origin, along, out):
    """Hệ trục của một bức tường: gốc (đông, bắc, cao), hướng dọc tường, hướng nhô ra (đơn vị)."""
    o, a, n = np.asarray(origin, float), np.append(along, 0.0), np.append(out, 0.0); up = np.array([0, 0, 1.0])
    return lambda u, d, z: o + a * u + n * d + up * z


def weld(arrays):
    """Gộp đỉnh trùng, trả (mảng, chỉ số)."""
    raw = np.concatenate([np.ascontiguousarray(a).view(np.uint8).reshape(len(a), -1) for a in arrays.values()], axis=1)
    keys = np.ascontiguousarray(raw).view(np.dtype((np.void, raw.shape[1]))).reshape(-1)
    _, first, inverse = np.unique(keys, return_index=True, return_inverse=True)
    return {k: a[first] for k, a in arrays.items()}, inverse.reshape(-1).astype(np.uint32)


TYPE = {np.dtype(np.float32): 5126, np.dtype(np.int8): 5120, np.dtype(np.uint8): 5121}


def write_glb(path: Path, nodes: dict, origin=(0.0, 0.0, 0.0)) -> int:
    """nodes: tên -> dict thuộc tính (đã theo trục game, trừ gốc)."""
    blob, views, accessors, meshes, out, total = bytearray(), [], [], [], [], 0

    def push(array, target):
        while len(blob) % 4: blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": array.nbytes, "target": target, **({"byteStride": array.strides[0]} if target == 34962 else {})}); blob.extend(array.tobytes()); return len(views) - 1

    for name, arrays in nodes.items():
        arrays, index = weld(arrays); attributes = {}
        for key, a in arrays.items():
            a = np.ascontiguousarray(a); item = {"bufferView": push(a, 34962), "componentType": TYPE[a.dtype], "count": len(a), "type": f"VEC{3 if key == 'NORMAL' else a.shape[1]}"}
            if key in ("NORMAL", "COLOR_0"): item["normalized"] = True
            if key == "POSITION": item |= {"min": a.min(0).tolist(), "max": a.max(0).tolist()}
            attributes[key] = len(accessors); accessors.append(item)
        accessors.append({"bufferView": push(index, 34963), "componentType": 5125, "count": len(index), "type": "SCALAR"})
        meshes.append({"name": name, "primitives": [{"attributes": attributes, "indices": len(accessors) - 1}]}); out.append({"name": name, "mesh": len(meshes) - 1, "translation": [float(v) for v in origin]}); total += len(index) // 3
    while len(blob) % 4: blob.append(0)
    gltf = {"asset": {"version": "2.0", "generator": "tools/map/kit.py"}, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"], "scene": 0,
            "scenes": [{"nodes": list(range(len(out)))}], "nodes": out, "meshes": meshes, "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    text = json.dumps(gltf, separators=(",", ":")).encode(); text += b" " * (-len(text) % 4); path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(blob), b"BIN\0") + bytes(blob))
    return total
