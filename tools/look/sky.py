"""Nướng bầu trời trưa Hà Nội từ HDRI gốc (Poly Haven, CC0): nửa trên, xoay cho mặt trời đúng hướng của game, thêm mù.
Dùng: .venv/Scripts/python tools/look/sky.py   Ảnh ra public/look/sky.webp, giá trị thật = 4 x (điểm ảnh / 255)^2."""
import sys

import numpy as np
from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")
SOURCE, OUT = "data/raw/gd4/sky-4k.hdr", "public/look/sky.webp"
# Hướng mặt trời trong game (x đông, z nam), trùng SUN trong src/view/sky.ts.
SUN = (-0.55, 0.45)


def read(path: str) -> np.ndarray:
    data = np.fromfile(path, np.uint8).tobytes()
    start = data.index(b"\n\n") + 2
    end = data.index(b"\n", start)
    _, height, _, width = data[start:end].split()
    height, width, k = int(height), int(width), 0
    raw, out = np.frombuffer(data, np.uint8)[end + 1:], np.empty((int(height), int(width), 4), np.uint8)
    for y in range(height // 2):  # nửa dưới là mặt đất, không dùng
        k += 4
        for channel in range(4):
            x = 0
            while x < width:
                n = int(raw[k]); k += 1
                if n > 128: out[y, x:x + n - 128, channel] = raw[k]; k += 1; x += n - 128
                else: out[y, x:x + n, channel] = raw[k:k + n]; k += n; x += n
    out = out[:height // 2]
    return (out[..., :3] * np.ldexp(1.0, out[..., 3].astype(int) - 136)[..., None]).astype(np.float32)


sky = read(SOURCE)
height, width, _ = sky.shape
light = sky.mean(2)
y, x = np.unravel_index(light.argmax(), light.shape)
# Cột u của ảnh ứng với góc phương vị atan2(z, x) = (u - 0.5) * 2 pi, khớp công thức trong shader.
want = (np.arctan2(SUN[1], SUN[0]) / (2 * np.pi) + 0.5) * width
sky = np.roll(sky, int(round(want - x)), axis=1)
print(f"mặt trời cao {90 - (y + 0.5) / height * 90:.1f} độ")
grey = sky @ np.array([0.2126, 0.7152, 0.0722], np.float32)
sky = grey[..., None] + (sky - grey[..., None]) * 0.95  # trời Hà Nội không xanh gắt
elevation = (1 - (np.arange(height) + 0.5) / height)[:, None, None] * 90
haze = 0.03 + 0.55 * np.exp(-elevation / 9)
sky = 1.7 * sky * (1 - haze) + np.array([1.16, 1.24, 1.30], np.float32) * haze
code = np.sqrt(np.clip(sky / 4, 0, 1)) * 255 + np.random.default_rng(1).uniform(-0.5, 0.5, sky.shape)
Image.fromarray(np.clip(code + 0.5, 0, 255).astype(np.uint8)).save(OUT, quality=88, method=6)
