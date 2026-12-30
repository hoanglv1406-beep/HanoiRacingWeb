"""Ghép ảnh cho cây cối: khóm lá (nướng từ cây quét), vỏ cây, và tự vẽ khóm cỏ, khóm hoa. Ra: data/build/look/{leaf_c,bark_c,bark_n,small_c}.png."""
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, label

from surfaces import OUT, color, save, surface

RNG = np.random.default_rng(9)


def spread(a):
    """Kéo màu lá ra ngoài mép để ảnh thu nhỏ không bị viền đen."""
    nearest = distance_transform_edt(a[..., 3] < 0.5, return_distances=False, return_indices=True)
    a[..., :3] = a[..., :3][nearest[0], nearest[1]]
    return a


def leaves(path, size, tint, calm):
    im = Image.open(path).convert("RGBA").resize((size, size), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    a[..., 3] = np.clip((a[..., 3] - 0.35) * 2.6, 0, 1); 
    blobs, n = label(a[..., 3] > 0.3); sizes = np.bincount(blobs.ravel())  # mẩu lá rời nhìn gần thành vệt đen lơ lửng
    a[..., 3] *= np.isin(blobs, np.flatnonzero(sizes > sizes[1:].max() * 0.03)); a = spread(a)
    grey = a[..., :3].mean(2, keepdims=True)
    a[..., :3] = np.clip((grey + (a[..., :3] - grey) * calm) * tint, 0, 1)
    a[:3] = a[-3:] = 0; a[:, :3] = a[:, -3:] = 0
    return a


def tuft(size, blades, tall, width, tone, flowers=None):
    """Khóm cỏ hoặc hoa mọc từ mép dưới ảnh, vẽ to gấp ba rồi thu nhỏ cho mịn."""
    n = size * 3; im = Image.new("RGBA", (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im); tips = []
    for _ in range(blades):
        x, h, bend = RNG.uniform(0.16, 0.84) * n, RNG.uniform(0.45, 1) * tall * n, RNG.normal(0, 0.16) * n
        shade = RNG.uniform(0.6, 1.15); w = width * n * RNG.uniform(0.7, 1.2)
        rows = [(x + bend * t * t, n - h * t, w * (1 - t) ** 0.7) for t in np.linspace(0, 1, 9)]
        for (ax, ay, aw), (bx, by, bw) in zip(rows[:-1], rows[1:]):
            t = 1 - ay / n; c = tuple(int(np.clip(v * shade * (0.5 + 0.7 * t), 0, 255)) for v in tone)
            d.polygon([(ax - aw, ay), (ax + aw, ay), (bx + bw, by), (bx - bw, by)], fill=(*c, 255))
        tips.append(rows[-1][:2])
    for x, y in (tips if flowers else [])[:: 1]:
        r = RNG.uniform(0.028, 0.045) * n; c = flowers[RNG.integers(len(flowers))]; k = RNG.uniform(0.82, 1.1); y = max(y, r * 1.6)
        for a in np.linspace(0, 2 * np.pi, 6)[:-1] + RNG.uniform(0, 1):
            px, py = x + np.cos(a) * r * 0.75, y + np.sin(a) * r * 0.55
            d.ellipse([px - r * 0.62, py - r * 0.5, px + r * 0.62, py + r * 0.5], fill=(*(int(min(v * k, 255)) for v in c), 255))
        d.ellipse([x - r * 0.24, y - r * 0.2, x + r * 0.24, y + r * 0.2], fill=(214, 170, 60, 255))
    return spread(np.asarray(im.resize((size, size), Image.LANCZOS), np.float32) / 255)


if __name__ == "__main__":
    s = 512; sheet = np.zeros((2 * s, 2 * s, 4), np.float32)
    for i, (tint, calm) in enumerate([((0.78, 0.92, 0.76), 0.54), ((0.78, 0.92, 0.76), 0.54), ((0.98, 1.2, 0.98), 0.62), ((0.98, 1.2, 0.98), 0.62)]):
        y, x = divmod(i, 2); sheet[y * s:(y + 1) * s, x * s:(x + 1) * s] = leaves(OUT / f"leaf-{i}.png", s, np.array(tint, np.float32), calm)
    save("leaf_c", sheet)
    save("bark_c", color("japanese_camphor_bark", 1024, 0.4, 0.2)); save("bark_n", surface("japanese_camphor_bark", 1024))
    s = 256; green = (74, 104, 44); small = np.zeros((2 * s, 4 * s, 4), np.float32)
    cells = [tuft(s, 70, 0.62, 0.016, green, c) for c in ([(214, 60, 52), (226, 92, 60)], [(238, 190, 60), (244, 214, 110)], [(196, 78, 150), (222, 130, 180)], [(240, 236, 226), (228, 214, 224)])]
    cells += [tuft(s, 60, 0.95, 0.010, (112, 132, 58)), tuft(s, 44, 0.8, 0.011, (134, 140, 70)), tuft(s, 110, 0.9, 0.020, (58, 92, 40)), tuft(s, 80, 0.7, 0.014, (96, 122, 52))]
    for i, c in enumerate(cells):
        y, x = divmod(i, 4); c[:2] = 0; c[:, :2] = c[:, -2:] = 0; small[y * s:(y + 1) * s, x * s:(x + 1) * s] = c
    save("small_c", small)
