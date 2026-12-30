"""Chuẩn bị ảnh chất liệu mặt đất từ bản gốc Poly Haven (CC0) và tự vẽ bảng chi tiết mặt đường.

Vào: data/raw/gd4 (scripts/fetch-assets.mjs). Ra: data/build/look/*.png, sau đó scripts/build-textures.mjs nén thành KTX2.
Ảnh màu được khử vùng sáng tối lớn và đưa trung bình về 0,5 (tuyến tính 0,214): shader nhân nó với màu của map, nên mảng lặp lại không lộ từ xa.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

sys.stdout.reconfigure(encoding="utf-8")
RAW, OUT = Path("data/raw/gd4"), Path("data/build/look")
OUT.mkdir(parents=True, exist_ok=True)
MEAN = 0.5


def image(path, size):
    return np.asarray(Image.open(path).convert("RGB").resize((size, size), Image.LANCZOS), np.float32) / 255


def save(name, data):
    Image.fromarray((np.clip(data, 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT / f"{name}.png")
    print(name, data.shape, data.reshape(-1, data.shape[-1]).mean(0).round(3))


def color(name, size, keep, flatten, contrast=1.0):
    """keep: giữ bao nhiêu phần màu riêng; flatten: khử vùng rộng hơn chừng này (phần của cạnh ảnh)."""
    a = image(RAW / name / "diff.jpg", size)
    grey = a.mean(2, keepdims=True)
    a = grey + (a - a.mean((0, 1)) - (grey - grey.mean())) * keep
    wide = gaussian_filter(a, (flatten * size, flatten * size, 0), mode="wrap")
    return np.clip(MEAN + (a / np.maximum(wide, 0.02) - 1) * MEAN * contrast, 0, 1)


def surface(name, size):
    """Đỏ, lục: pháp tuyến. Lam: độ nhám."""
    n, r = image(RAW / name / "nor.jpg", size), image(RAW / name / "rough.jpg", size)
    return np.dstack([n[..., 0], n[..., 1], r.mean(2)])


def noise(size, cells, seed, octaves=4):
    """Nhiễu trơn lặp khít hai chiều, 0..1."""
    rng, total, weight = np.random.default_rng(seed), np.zeros((size, size), np.float32), 0.0
    for o in range(octaves):
        n = cells * 2**o
        grid = rng.random((n, n), np.float32); at = np.arange(size) * n / size
        y, x = np.meshgrid(at, at, indexing="ij")
        total += map_coordinates(grid, [y, x], order=3, mode="grid-wrap") * 0.55**o; weight += 0.55**o
    total /= weight
    low, high = np.percentile(total, [1, 99])
    return np.clip((total - low) / (high - low), 0, 1)


def decals(cell=256):
    """Bảng 4 x 4 ô: màu kèm độ trong suốt, và pháp tuyến kèm độ nhám."""
    n = cell
    y, x = np.meshgrid((np.arange(n) + 0.5) / n * 2 - 1, (np.arange(n) + 0.5) / n * 2 - 1, indexing="ij")
    r = np.hypot(x, y)
    grain, cloud = noise(n, 48, 5, 2), noise(n, 5, 6)
    smooth = lambda a, b, v: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))
    sheet, normal = np.zeros((4 * n, 4 * n, 4), np.float32), np.zeros((4 * n, 4 * n, 3), np.float32)
    normal[:] = (0.5, 0.5, 0.9)

    def put(i, rgb, alpha, height=None, rough=0.9):
        row, col = divmod(i, 4); at = np.s_[row * n:(row + 1) * n, col * n:(col + 1) * n]
        rgb = np.broadcast_to(np.asarray(rgb, np.float32), (n, n, 3)) if np.ndim(rgb) < 3 else rgb
        sheet[at][..., :3] = rgb; sheet[at][..., 3] = alpha * (np.maximum(abs(x), abs(y)) < 0.985)
        normal[at][..., 2] = rough
        if height is not None:
            gy, gx = np.gradient(gaussian_filter(height, 0.7))
            normal[at][..., 0] = 0.5 - gx * 0.5; normal[at][..., 1] = 0.5 + gy * 0.5

    iron = lambda tone: np.stack([tone * 0.98, tone * 0.93, tone * 0.87], 2)
    # 0: nắp cống tròn, gang có gờ ô vuông, viền bê tông
    studs = ((np.sin(x * 34) > -0.1) & (np.sin(y * 34) > -0.1)).astype(np.float32) * (r < 0.70)
    lid = np.where(r < 0.78, 0.27 + 0.10 * studs + 0.08 * cloud, 0.47 + 0.10 * (grain - 0.5))
    lid = np.where(abs(r - 0.775) < 0.02, 0.10, lid); lid = np.where(abs(r - 0.955) < 0.012, 0.2, lid)
    keyhole = np.minimum(np.hypot(x - 0.45, y), np.hypot(x + 0.45, y)) < 0.055
    put(0, iron(np.where(keyhole, 0.07, lid)), smooth(0.975, 0.95, r), studs * 1.4 - 1.6 * (abs(r - 0.775) < 0.02), np.where(r < 0.77, 0.5, 0.88))
    # 1: hố thu nước sát bó vỉa, song chắn gang
    slot = (np.abs(((x * 0.5 + 0.5) * 9) % 1 - 0.5) < 0.24) & (abs(y) < 0.78) & (abs(x) < 0.86) & (abs(y) > 0.05)
    frame = np.maximum(abs(x) / 0.97, abs(y) / 0.97)
    put(1, iron(np.where(slot, 0.035, 0.29 + 0.08 * cloud)), smooth(1.0, 0.97, frame), -2.0 * slot, 0.55)
    # 2, 3: vết vá nhựa mới, mép sẫm vì tưới nhựa
    for i, seed in ((2, 11), (3, 12)):
        wob = (noise(n, 7, seed) - 0.5) * 0.05
        edge = np.maximum(abs(x), abs(y)) + wob
        inside = smooth(0.93, 0.90, edge); seam = np.exp(-((edge - 0.905) / 0.022) ** 2)
        put(i, np.dstack([0.20 + 0.05 * (grain - 0.5)] * 3), np.clip(inside * (0.42 + 0.16 * noise(n, 6, seed + 30)) + seam * 0.4, 0, 0.9), None, 0.93)
    # 4, 5: vết dầu loang
    for i, seed in ((4, 21), (5, 22)):
        blob = smooth(0.92, 0.1, r + (noise(n, 4, seed) - 0.5) * 1.0)
        drops = smooth(0.80, 0.9, noise(n, 22, seed + 40, 1)) * smooth(0.95, 0.5, r)
        put(i, (0.055, 0.052, 0.05), np.clip(blob * 0.62 * (0.6 + 0.4 * cloud) + drops * 0.45, 0, 0.75), None, 0.45)
    # 6, 7: vết nứt
    rng = np.random.default_rng(31)
    for i in (6, 7):
        crack = np.zeros((n, n), np.float32)
        for _ in range(2 if i == 6 else 5):
            px, py, a = rng.uniform(0.15, 0.85) * n, 0.03 * n, np.pi / 2 + rng.uniform(-0.3, 0.3)
            if i == 7: px, py, a = rng.uniform(0.3, 0.7) * n, rng.uniform(0.3, 0.7) * n, rng.uniform(0, 2 * np.pi)
            for _ in range(int(n * rng.uniform(0.7, 1.4))):
                a += rng.normal(0, 0.24); a += (np.pi / 2 - a) * 0.06 if i == 6 else 0
                px += np.cos(a); py += np.sin(a)
                if not (6 < px < n - 6 and 6 < py < n - 6): break
                crack[int(py), int(px)] = 1
        put(i, (0.09, 0.088, 0.085), np.clip(gaussian_filter(crack, 0.75) * 2.6, 0, 0.8) * smooth(1, 0.7, np.maximum(abs(x), abs(y))), None, 0.95)
    # 8: hai vệt phanh gấp; 9: vệt bánh xe đi lại nhiều, rất nhạt; 10: bùn đất sát mép đường
    along = smooth(1.0, 0.72, abs(y)) * smooth(-1.0, -0.2, y)
    lines = np.exp(-((abs(x) - 0.78) / 0.095) ** 4)
    put(8, (0.045, 0.045, 0.047), np.clip(lines * along * (0.45 + 0.35 * noise(n, 30, 41, 2)), 0, 0.8), None, 0.75)
    wear = np.exp(-((abs(x) - 0.52) / 0.2) ** 2) + 0.55 * np.exp(-(x / 0.16) ** 2)
    put(9, (0.10, 0.10, 0.105), np.clip(wear * smooth(1.0, 0.45, abs(y)) * (0.17 + 0.12 * cloud), 0, 0.5), None, 0.72)
    put(10, (0.34, 0.30, 0.25), np.clip(smooth(-0.9, 0.95, x) * smooth(1.0, 0.6, abs(y)) * smooth(0.3, 0.75, noise(n, 6, 44)) * 0.6 * (x < 0.98), 0, 0.6), None, 0.95)
    save("decal_c", sheet); save("decal_n", normal)


if __name__ == "__main__":
    save("asphalt_c", color("asphalt_04", 2048, 0.35, 0.05, 0.9)); save("asphalt_n", surface("asphalt_04", 2048))
    save("paving_c", color("granite_tile_04", 1024, 0.25, 0.22, 0.95)); save("paving_n", surface("granite_tile_04", 1024))
    save("grass_c", color("leafy_grass", 1024, 0.75, 0.12, 1.0)); save("grass_n", surface("leafy_grass", 1024))
    # Mảng lớn: đỏ là mặt đường loang lổ 30 m, lục là nhiễu rộng, lam là hạt đá mịn.
    big = image(RAW / "aerial_asphalt_01" / "diff.jpg", 1024).mean(2)
    big = big / gaussian_filter(big, 170, mode="wrap") - 1
    save("macro", np.dstack([np.clip(0.5 + big * 1.15, 0, 1), noise(1024, 6, 1), np.clip(0.5 + (noise(1024, 150, 2, 3) - 0.5) * 0.9, 0, 1)]))
    decals()
