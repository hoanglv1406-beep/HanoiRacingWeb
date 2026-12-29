"""Lưới 3D và ghi GLB."""
from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np
import shapely
from shapely import Polygon

GRID = 1 / 128  # mọi đỉnh mặt đất nằm trên lưới này nên hai ô cạnh nhau dùng chung đúng một tọa độ


class Mesh:
    """Gom tam giác theo mảng; tọa độ (đông, bắc, cao), đổi sang trục game khi ghi file."""

    def __init__(self):
        self.p, self.n, self.c = [], [], []

    def add(self, tri: np.ndarray, normal: np.ndarray, color) -> None:
        """tri: (k,3,3); normal: (k,3) hoặc (k,3,3); color: (3,) hoặc (k,3), giá trị 0..1 tuyến tính."""
        k = len(tri)
        if not k:
            return
        normal = np.asarray(normal, float)
        if normal.ndim == 2:
            normal = np.repeat(normal[:, None], 3, axis=1)
        color = np.broadcast_to(np.asarray(color, float), (k, 3))
        self.p.append(np.asarray(tri, float).reshape(-1, 3)); self.n.append(normal.reshape(-1, 3)); self.c.append(np.repeat(color, 3, axis=0))

    def flat(self, tri: np.ndarray, color) -> None:
        tri = np.asarray(tri, float).reshape(-1, 3, 3)
        n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        size = np.linalg.norm(n, axis=1)
        good = size > 1e-9
        color = np.asarray(color, float)
        self.add(tri[good], n[good] / size[good, None], color[good] if color.ndim == 2 else color)

    def quads(self, a, b, c, d, color) -> None:
        """Tứ giác a-b-c-d ngược chiều kim đồng hồ nhìn từ mặt ngoài."""
        a, b, c, d = (np.asarray(v, float).reshape(-1, 3) for v in (a, b, c, d))
        color = np.asarray(color, float)
        self.flat(np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)]), np.concatenate([color, color]) if color.ndim == 2 else color)

    def arrays(self):
        """Đỉnh đã gộp trùng, theo trục game: x = đông, y = cao, z = -bắc."""
        if not self.p:
            return None
        p, n, c = np.concatenate(self.p), np.concatenate(self.n), np.concatenate(self.c)
        pos = np.column_stack([p[:, 0], p[:, 2], -p[:, 1]])
        nor = np.clip(np.round(np.column_stack([n[:, 0], n[:, 2], -n[:, 1], np.zeros(len(n))]) * 127), -127, 127).astype(np.int8)
        col = np.column_stack([np.clip(np.round(c * 255), 0, 255), np.full(len(c), 255)]).astype(np.uint8)
        key = np.column_stack([np.round(pos * 1024).astype(np.int32), nor.view(np.int32), col.view(np.int32)])
        _, first, inverse = np.unique(key, axis=0, return_index=True, return_inverse=True)
        return pos[first], nor[first], col[first], inverse.reshape(-1).astype(np.uint32)


def triangulate(polygons) -> tuple[np.ndarray, np.ndarray]:
    """Tam giác hóa giữ nguyên mọi đỉnh biên. Trả (tam giác (k,3,2) ngược chiều kim đồng hồ, chỉ số đa giác nguồn)."""
    parts, owner = shapely.get_parts(shapely.constrained_delaunay_triangles(np.asarray(polygons, object)), return_index=True)
    if not len(parts):
        return np.zeros((0, 3, 2)), np.zeros(0, int)
    xy = shapely.get_coordinates(parts).reshape(-1, 4, 2)[:, :3]
    u, v = xy[:, 1] - xy[:, 0], xy[:, 2] - xy[:, 0]
    area = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]
    xy[area < 0] = xy[area < 0][:, ::-1]
    good = np.abs(area) > 1e-9
    return xy[good], owner[good]


def extrude(mesh: Mesh, poly: Polygon, low, high: float, wall, roof=None, underside: bool = False) -> None:
    """Khối đứng: low là số hoặc hàm (e, n)."""
    base = low if callable(low) else (lambda e, n: np.full(len(e), float(low)))
    poly = shapely.geometry.polygon.orient(poly)
    for ring in (poly.exterior, *poly.interiors):
        xy = np.asarray(ring.coords)[:, :2]
        z = base(xy[:, 0], xy[:, 1])
        lo, hi = np.column_stack([xy, z]), np.column_stack([xy, np.full(len(xy), high)])
        mesh.quads(lo[:-1], lo[1:], hi[1:], hi[:-1], wall)
    tri, _ = triangulate([poly])
    top = np.concatenate([tri, np.full((*tri.shape[:2], 1), high)], axis=2)
    mesh.flat(top, wall if roof is None else roof)
    if underside:
        bottom = np.concatenate([tri, base(tri[..., 0].ravel(), tri[..., 1].ravel()).reshape(*tri.shape[:2], 1)], axis=2)
        mesh.flat(bottom[:, ::-1], wall)


def write_glb(path: Path, meshes: dict[str, Mesh], origin=(0.0, 0.0, 0.0)) -> int:
    """Mỗi Mesh thành một node cùng tên. origin (trục game) là gốc của ô, để số nhỏ và chính xác."""
    blob, views, accessors, nodes, out = bytearray(), [], [], [], []

    def push(array: np.ndarray, target: int, stride: int | None) -> int:
        while len(blob) % 4:
            blob.append(0)
        view = {"buffer": 0, "byteOffset": len(blob), "byteLength": array.nbytes, "target": target}
        if stride:
            view["byteStride"] = stride
        blob.extend(array.tobytes()); views.append(view)
        return len(views) - 1

    triangles = 0
    for name, mesh in meshes.items():
        data = mesh.arrays()
        if data is None:
            continue
        pos, nor, col, index = data
        pos = (pos - np.asarray(origin)).astype(np.float32)
        base = len(accessors)
        accessors += [
            {"bufferView": push(pos, 34962, 12), "componentType": 5126, "count": len(pos), "type": "VEC3", "min": pos.min(0).tolist(), "max": pos.max(0).tolist()},
            {"bufferView": push(nor, 34962, 4), "componentType": 5120, "normalized": True, "count": len(nor), "type": "VEC3"},
            {"bufferView": push(col, 34962, 4), "componentType": 5121, "normalized": True, "count": len(col), "type": "VEC4"},
            {"bufferView": push(index, 34963, None), "componentType": 5125, "count": len(index), "type": "SCALAR"},
        ]
        out.append({"name": name, "primitives": [{"attributes": {"POSITION": base, "NORMAL": base + 1, "COLOR_0": base + 2}, "indices": base + 3}]})
        nodes.append({"name": name, "mesh": len(out) - 1, "translation": [float(v) for v in origin]})
        triangles += len(index) // 3
    while len(blob) % 4:
        blob.append(0)
    gltf = {"asset": {"version": "2.0", "generator": "tools/map/build.py"}, "extensionsUsed": ["KHR_mesh_quantization"],
            "extensionsRequired": ["KHR_mesh_quantization"], "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}],
            "nodes": nodes, "meshes": out, "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(text) + 8 + len(blob)) + struct.pack("<I4s", len(text), b"JSON") + text
                     + struct.pack("<I4s", len(blob), b"BIN\0") + bytes(blob))
    return triangles
