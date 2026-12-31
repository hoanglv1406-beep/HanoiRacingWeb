"""Vẽ 4 khóm lá, từng chiếc lá một, vào data/build/look/leaf-*.png (có độ trong suốt). plants.py ghép lại thành leaf_c.

0, 1: lá kiểu sấu, xà cừ. 2: lá kép lông chim kiểu phượng, muồng. 3: lá nhỏ dày kiểu si, sanh.
Một ô ảnh là mảnh lá rộng khoảng 2,2 m trong game, nên lá dài 0,05 ô là 11 cm; lá thật dài 8 đến 15 cm.
Khóm vẽ tay không có cành to và không đặc kín như bản chụp từ cây quét, nên phóng to không thành mảng nhòe.
Dùng: .venv/Scripts/python tools/look/leaves.py
"""
import numpy as np
from PIL import Image, ImageDraw

from surfaces import OUT

SIZE, BIG = 1024, 2560
RNG = np.random.default_rng(41)


def blade(d, x, y, angle, length, width, tone, fold):
    """Một chiếc lá: hai nửa sáng tối khác nhau hai bên gân giữa."""
    t = np.linspace(0, 1, 7); w = width * np.sin(np.pi * t ** 0.8) ** 0.8; bend = 0.18 * length * t * t
    c, s = np.cos(angle), np.sin(angle)
    at = lambda u, v: (x + c * u - s * v, y + s * u + c * v)
    mid = [at(length * a, b) for a, b in zip(t, bend)]
    for sign, shade in ((1, 1 + fold), (-1, 1 - fold)):
        edge = [at(length * a, b + sign * k) for a, b, k in zip(t, bend, w)]
        d.polygon(mid + edge[::-1], fill=tuple(int(np.clip(v * shade, 0, 255)) for v in tone) + (255,))


def tone(depth, hue):
    """depth 0 ở sâu trong khóm (tối), 1 ở ngoài."""
    base = np.array([[80, 106, 48], [98, 118, 54], [68, 96, 50], [118, 126, 62]][RNG.choice(4, p=hue)], float)
    return base * (0.36 + 0.78 * depth) * RNG.uniform(0.86, 1.14)


def cluster(count, length, width, hue, frond=0, reach=0.40):
    im = Image.new("RGBA", (BIG, BIG), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    # Khóm gồm nhiều nhánh con tỏa ra: mép lồi lõm, giữa các nhánh có kẽ hở nhìn xuyên được.
    sprigs = [(a + RNG.normal(0, 0.2), RNG.uniform(0.18, 0.84) ** 0.8) for a in np.linspace(0, 2 * np.pi, 34)[:-1]] + [(RNG.uniform(0, 6.3), RNG.uniform(0, 0.7)) for _ in range(26)]
    jobs = []
    for angle, far in sprigs:
        cx, cy = BIG / 2 + np.cos(angle) * far * BIG * reach, BIG / 2 + np.sin(angle) * far * BIG * reach
        if frond:
            for _ in range(frond):
                a = angle + RNG.normal(0, 1.1); r = abs(RNG.normal(0, 0.07)) * BIG; b = RNG.uniform(0, 6.3); jobs.append((RNG.uniform(0, 1), "frond", cx + np.cos(b) * r, cy + np.sin(b) * r, a))
        else:
            for _ in range(count // len(sprigs)):
                r = abs(RNG.normal(0, 0.062)) * BIG; b = RNG.uniform(0, 6.3); x, y = cx + np.cos(b) * r, cy + np.sin(b) * r
                jobs.append((RNG.uniform(0, 1), "leaf", x, y, angle + RNG.normal(0, 0.95)))
    for depth, kind, x, y, a in sorted(jobs):
        if kind == "leaf": blade(d, x, y, a, length * BIG * RNG.uniform(0.7, 1.2), width * BIG * RNG.uniform(0.75, 1.15), tone(depth, hue), RNG.uniform(0.04, 0.16)); continue
        spine, c = length * BIG * RNG.uniform(0.8, 1.2), tone(depth, hue)
        for k in np.linspace(0.08, 1, 9):
            px, py = x + np.cos(a) * spine * k, y + np.sin(a) * spine * k; side_reach = spine * 0.42 * np.sin(np.pi * (0.14 + 0.8 * k))
            for side in (1, -1): blade(d, px, py, a + side * 1.15, side_reach, width * BIG, c * RNG.uniform(0.9, 1.1), 0.07)
    im = im.resize((SIZE, SIZE), Image.LANCZOS); a = np.asarray(im).copy(); a[:6] = a[-6:] = 0; a[:, :6] = a[:, -6:] = 0
    return Image.fromarray(a)


for i, picture in enumerate([cluster(2500, 0.049, 0.0098, [0.45, 0.25, 0.28, 0.02]), cluster(2150, 0.054, 0.0108, [0.4, 0.3, 0.24, 0.06]),
                             cluster(0, 0.072, 0.0032, [0.34, 0.42, 0.14, 0.10], 26, 0.38), cluster(3300, 0.038, 0.0092, [0.38, 0.2, 0.42, 0.0])]):
    picture.save(OUT / f"leaf-{i}.png"); print(i, "phần đặc", round(float((np.asarray(picture)[..., 3] > 128).mean()), 2))
