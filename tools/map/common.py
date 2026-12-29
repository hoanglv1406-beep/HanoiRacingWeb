"""Phần dùng chung: đường dẫn, phép chiếu, đọc OSM."""
from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from pyproj import Transformer
from shapely import Polygon, box, make_valid, unary_union
from shapely.ops import polygonize

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
GEOJSON = ROOT / "data" / "geojson"
BUILD = ROOT / "data" / "build"
PUBLIC = ROOT / "public" / "map"

# Phạm vi GĐ1 (độ).
SOUTH, WEST, NORTH, EAST = 21.0220, 105.8460, 21.0370, 105.8590
TILE = 250.0

_to_utm = Transformer.from_crs(4326, 32648, always_xy=True)
_to_wgs = Transformer.from_crs(32648, 4326, always_xy=True)
# Gốc: tâm Hồ Hoàn Kiếm, làm tròn tới mét chẵn để engine khác dùng lại không mất số lẻ.
ORIGIN = tuple(round(v) for v in _to_utm.transform(105.8525, 21.0288))


def to_local(lon, lat):
    """Kinh/vĩ độ -> (đông, bắc) tính bằng mét từ gốc."""
    e, n = _to_utm.transform(lon, lat)
    return np.asarray(e) - ORIGIN[0], np.asarray(n) - ORIGIN[1]


def to_lonlat(e, n):
    return _to_wgs.transform(np.asarray(e) + ORIGIN[0], np.asarray(n) + ORIGIN[1])


def region() -> Polygon:
    lon = [WEST, EAST, EAST, WEST]
    lat = [SOUTH, SOUTH, NORTH, NORTH]
    return Polygon(np.column_stack(to_local(lon, lat)))


def tile_of(e: float, n: float) -> tuple[int, int]:
    """Chỉ số ô (tx, tz) theo trục game: x = đông, z = -bắc."""
    return int(np.floor(e / TILE)), int(np.floor(-n / TILE))


def tile_box(tx: int, tz: int) -> Polygon:
    return box(tx * TILE, -(tz + 1) * TILE, (tx + 1) * TILE, -tz * TILE)


@dataclass
class Way:
    id: int
    nodes: list[int]
    tags: dict[str, str]
    xy: np.ndarray = field(repr=False)


@dataclass
class Osm:
    nodes: dict[int, tuple[float, float]]
    lonlat: dict[int, tuple[float, float]]
    node_tags: dict[int, dict[str, str]]
    ways: dict[int, Way]
    relations: dict[int, tuple[dict[str, str], list[tuple[str, int, str]]]]

    def polygon(self, way: Way):
        if len(way.nodes) < 4 or way.nodes[0] != way.nodes[-1]:
            return None
        poly = Polygon(way.xy)
        return poly if poly.is_valid else make_valid(poly)

    def multipolygon(self, members) -> Polygon:
        """Ghép vòng ngoài trừ vòng trong của một relation multipolygon."""
        def rings(role):
            lines = [self.ways[r].xy for t, r, x in members if t == "way" and x == role and r in self.ways]
            from shapely import linestrings
            return unary_union(list(polygonize(unary_union([linestrings(l) for l in lines])))) if lines else Polygon()
        return rings("outer").difference(rings("inner"))


def load_osm(path: Path = RAW / "osm.xml") -> Osm:
    root = ET.parse(path).getroot()
    tags = lambda el: {t.get("k"): t.get("v") for t in el.findall("tag")}
    ids, lon, lat, node_tags = [], [], [], {}
    for n in root.findall("node"):
        i = int(n.get("id"))
        ids.append(i); lon.append(float(n.get("lon"))); lat.append(float(n.get("lat")))
        if n.find("tag") is not None:
            node_tags[i] = tags(n)
    e, no = to_local(np.array(lon), np.array(lat))
    nodes = dict(zip(ids, zip(e.tolist(), no.tolist())))
    ways = {}
    for w in root.findall("way"):
        refs = [int(x.get("ref")) for x in w.findall("nd")]
        refs = [r for r in refs if r in nodes]
        if len(refs) >= 2:
            ways[int(w.get("id"))] = Way(int(w.get("id")), refs, tags(w), np.array([nodes[r] for r in refs]))
    relations = {
        int(r.get("id")): (tags(r), [(m.get("type"), int(m.get("ref")), m.get("role")) for m in r.findall("member")])
        for r in root.findall("relation")
    }
    return Osm(nodes, dict(zip(ids, zip(lon, lat))), node_tags, ways, relations)
