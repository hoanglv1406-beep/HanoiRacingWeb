"""Nướng bốn bầu trời Hà Nội từ HDRI gốc (Poly Haven, CC0): nửa trên, xoay cho mặt trời đúng hướng của game, thêm mù.
Dùng: .venv/Scripts/python tools/look/sky.py [trua|hoanghon|dem|mua ...]   Ảnh ra public/look/sky.webp (trưa) và sky-<tên>.webp, giá trị thật = 4 x (điểm ảnh / 255)^2."""
import sys

import numpy as np
from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")
# Hướng mặt trời trong game (x đông, z nam), trùng `sun` trong src/view/weather.ts.
SUNS = {"trua": (-0.55, 0.45), "hoanghon": (-0.95, 0.26)}
# Trời đêm quá tối thì ảnh nén vỡ ô: lưu sáng gấp chừng này, `gain` trong src/view/weather.ts chia lại.
GAIN_NIGHT = 10.0
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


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


def turned(sky: np.ndarray, sun: tuple[float, float]) -> np.ndarray:
    """Xoay để chỗ sáng nhất nằm đúng góc phương vị của nắng. Cột u ứng với góc atan2(z, x) = (u - 0.5) * 2 pi, khớp công thức trong shader."""
    height, width, _ = sky.shape
    light = sky.mean(2)
    y, x = np.unravel_index(light.argmax(), light.shape)
    print(f"  mặt trời cao {90 - (y + 0.5) / height * 90:.1f} độ, sáng nhất {light.max():.1f}, trung bình {light.mean():.3f}")
    return np.roll(sky, int(round((np.arctan2(sun[1], sun[0]) / (2 * np.pi) + 0.5) * width - x)), axis=1)


def faded(sky: np.ndarray, amount: float) -> np.ndarray:
    grey = sky @ LUMA
    return grey[..., None] + (sky - grey[..., None]) * amount


def save(sky: np.ndarray, out: str) -> None:
    code = np.sqrt(np.clip(sky / 4, 0, 1)) * 255 + np.random.default_rng(1).uniform(-0.5, 0.5, sky.shape)
    Image.fromarray(np.clip(code + 0.5, 0, 255).astype(np.uint8)).save(out, quality=88 if out.endswith("sky.webp") else 95, method=6)


def half(sky: np.ndarray) -> np.ndarray:
    return sky.reshape(sky.shape[0] // 2, 2, sky.shape[1] // 2, 2, 3).mean((1, 3))


def make(name: str) -> None:
    print(name)
    source = "sky-4k" if name == "trua" else "sky-hoanghon-4k" if name == "hoanghon" else "sky-mua-4k"
    sky = read(f"data/raw/gd4/{source}.hdr")
    height = sky.shape[0]
    elevation = (1 - (np.arange(height) + 0.5) / height)[:, None, None] * 90
    if name == "trua":
        sky = faded(turned(sky, SUNS[name]), 0.95)  # trời Hà Nội không xanh gắt
        haze = 0.03 + 0.55 * np.exp(-elevation / 9)
        sky = 1.7 * sky * (1 - haze) + np.array([1.16, 1.24, 1.30], np.float32) * haze
        save(sky, "public/look/sky.webp")
        return
    if name == "hoanghon":
        sky = turned(sky, SUNS[name])
        sky = sky / np.percentile(sky @ LUMA, 50) * 0.42
        # Mù ở chân trời: phía mặt trời cam đậm, phía đông tím xám.
        azimuth = (np.arange(sky.shape[1]) + 0.5) / sky.shape[1] * 2 * np.pi - np.pi - np.arctan2(SUNS[name][1], SUNS[name][0])
        toward = (0.5 + 0.5 * np.cos(azimuth))[None, :, None] ** 2
        glow = np.array([0.66, 0.40, 0.33], np.float32) * (1 - toward) + np.array([2.3, 0.92, 0.26], np.float32) * toward
        haze = 0.02 + 0.6 * np.exp(-elevation / 8)
        sky = sky * (1 - haze) + glow * haze
    else:
        # Trời âm u: mây dày, sáng đều. Đêm dùng chính lớp mây đó, hắt ánh đèn thành phố từ dưới lên.
        sky = sky / np.percentile(sky @ LUMA, 50)
        cloud = np.clip(sky @ LUMA, 0.3, 2.2)[..., None]
        if name == "mua":
            sky = np.clip(faded(sky, 0.35), 0, 1.7) ** 0.9 * np.array([0.86, 0.90, 0.95], np.float32) * 0.92
            haze = 0.15 + 0.8 * np.exp(-elevation / 14)
            sky = sky * (1 - haze) + np.array([0.80, 0.84, 0.87], np.float32) * haze
        else:
            low = np.exp(-elevation / 16)
            sky = cloud ** 1.5 * (np.array([0.020, 0.027, 0.052], np.float32) + np.array([0.120, 0.075, 0.045], np.float32) * low) * GAIN_NIGHT
    save(half(sky.astype(np.float32)), f"public/look/sky-{name}.webp")


for name in sys.argv[1:] or ["trua", "hoanghon", "dem", "mua"]:
    make(name)
