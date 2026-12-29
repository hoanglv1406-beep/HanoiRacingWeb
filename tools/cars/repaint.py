"""Sơn lại phần màu ô liu trong texture của xe sedan thành màu bạc. Dùng: python -I repaint.py vào.webp ra.webp"""
import sys

from PIL import Image

source, target = sys.argv[1:3]
image = Image.open(source).convert("RGB")
hsv = image.convert("HSV")
out = image.load()
pixels = hsv.load()
for y in range(image.height):
    for x in range(image.width):
        h, s, v = pixels[x, y]
        # PIL chia vòng màu thành 256: vàng ô liu nằm quanh 38.
        weight = max(0.0, min(1.0, (s - 60) / 60)) if 26 <= h <= 48 else 0.0
        if weight:
            light = min(v * 1.12, 235)
            out[x, y] = tuple(round(c * (1 - weight) + light * k * weight) for c, k in zip(out[x, y], (0.93, 0.96, 1.0)))
image.save(target, "WEBP", quality=92)
