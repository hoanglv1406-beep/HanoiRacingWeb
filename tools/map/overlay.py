"""Ảnh chồng 2 lớp: lớp dưới là ảnh game nhìn thẳng từ trên xuống, lớp trên là OSM GỐC vẽ lại từ kinh/vĩ độ.

Lớp trên đọc thẳng osm.xml và chiếu bằng công thức PROJ, không dùng kết quả của build.py.
"""
import sys
import xml.etree.ElementTree as ET

from PIL import Image, ImageDraw
from pyproj import Proj

from common import RAW, ROOT

OUT = ROOT / "artifacts" / "gd1"
# Phải khớp với scripts/shots.mjs: tên ảnh, x, z, nửa chiều cao (m).
VIEWS = [("ho", 0, 0, 420), ("nga-tu", 79, 366, 90), ("cau", 230, -720, 130), ("toan-map", 0, -77, 850)]
CARS = {"primary", "secondary", "tertiary", "residential", "service", "living_street", "pedestrian", "unclassified", "primary_link", "secondary_link", "tertiary_link"}


def main():
    root = ET.parse(RAW / "osm.xml").getroot()
    utm = Proj("+proj=utm +zone=48 +ellps=WGS84 +units=m")
    e0, n0 = (round(v) for v in utm(105.8525, 21.0288))
    ids = [n.get("id") for n in root.findall("node")]
    e, n = utm([float(x.get("lon")) for x in root.findall("node")], [float(x.get("lat")) for x in root.findall("node")])
    place = {i: (a - e0, -(b - n0)) for i, a, b in zip(ids, e, n)}
    ways = [({t.get("k"): t.get("v") for t in w.findall("tag")}, [place[r.get("ref")] for r in w.findall("nd") if r.get("ref") in place]) for w in root.findall("way")]
    lake = {m.get("ref") for r in root.findall("relation") if r.get("id") == "198437" for m in r.findall("member")}
    shores = [[place[r.get("ref")] for r in w.findall("nd")] for w in root.findall("way") if w.get("id") in lake]
    for name, x, z, half in VIEWS:
        image = Image.open(OUT / f"tren-xuong-{name}.png").convert("RGB")
        width, height = image.size
        scale = height / 2 / half
        at = lambda pts: [((px - x) * scale + width / 2, (pz - z) * scale + height / 2) for px, pz in pts]
        layer = Image.new("RGBA", image.size)
        draw = ImageDraw.Draw(layer)
        thick = 2 if half < 200 else 1
        for tags, pts in ways:
            if "building" in tags:
                draw.line(at(pts), fill=(0, 255, 255, 150), width=1)
            elif "area:highway" in tags and tags["area:highway"] != "footway":
                draw.line(at(pts), fill=(255, 0, 255, 230), width=thick)
        for pts in shores:
            draw.line(at(pts), fill=(120, 200, 255, 255), width=thick + 1)
        for tags, pts in ways:
            if tags.get("highway") in CARS:
                draw.line(at(pts), fill=(255, 230, 0, 255), width=thick + (tags["highway"] != "service"))
        Image.alpha_composite(image.convert("RGBA"), layer).convert("RGB").save(OUT / f"chong-lop-{name}.png")
        print(f"artifacts/gd1/chong-lop-{name}.png")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
