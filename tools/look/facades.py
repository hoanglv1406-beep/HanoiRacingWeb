"""Tự vẽ bảng cửa của nhà (8 x 8 ô, mỗi ô 256 điểm ảnh): ảnh màu kèm mặt nạ (chỗ trong suốt lộ màu tường), và pháp tuyến kèm độ nhám, độ kính.

Ô hàng 0 đến 3 rộng 3,0 m, cao một tầng 3,4 m. Hàng 4, 5 và phần lớn hàng 6 trải hết bề ngang gian nhà. Hàng 6, 7 là tầng trệt cao 3,7 m.
Ô chẵn và ô lẻ kế nhau là hai biến thể của cùng một kiểu; shader chọn ngẫu nhiên cho từng gian. Danh sách kiểu: tools/map/houses.py.
Dùng: .venv/Scripts/python tools/look/facades.py   Ra: data/build/look/facade_{c,n}.png
"""
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, shift

from surfaces import noise, save

N, UP = 256, 4
RNG = np.random.default_rng(17)
GRAIN = noise(N, 60, 3, 2)
WHITE, CREAM, DARK, IRON = (232, 229, 220), (222, 210, 182), (44, 46, 48), (58, 60, 62)


class Cell:
    """Một ô vẽ bằng mét, gốc ở giữa đáy. Cao độ h tính bằng mét so với mặt tường: âm là lõm vào."""

    def __init__(self, wide=3.0, tall=3.4):
        self.w, self.t = wide, tall; n = N * UP
        self.c = Image.new("RGB", (n, n), (128, 128, 128)); self.a = Image.new("L", (n, n), 0)
        self.h = Image.new("F", (n, n), 0.0); self.r = Image.new("L", (n, n), 220); self.g = Image.new("L", (n, n), 0)
        self.d = [ImageDraw.Draw(i) for i in (self.c, self.a, self.h, self.r, self.g)]

    def px(self, x, y):
        n = N * UP
        return (x / self.w + 0.5) * n, (1 - y / self.t) * n

    def shape(self, points, color, h=0.0, rough=0.85, glass=0.0, alpha=1.0):
        p = [self.px(*q) for q in points]
        for d, v in zip(self.d, (tuple(int(np.clip(k, 0, 255)) for k in color), int(alpha * 255), float(h), int(rough * 255), int(glass * 255))): d.polygon(p, fill=v)

    def rect(self, x0, x1, y0, y1, color, **k):
        self.shape([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], color, **k)

    def arch(self, x0, x1, y0, y1, rise, color, **k):
        """Hình chữ nhật có đỉnh cong cao `rise`."""
        a = np.linspace(0, np.pi, 25); m, r = (x0 + x1) / 2, (x1 - x0) / 2
        self.shape([(x0, y0), (x1, y0)] + [(m + r * np.cos(t), y1 - rise + rise * np.sin(t)) for t in a], color, **k)

    def glass(self, x0, x1, y0, y1, tint=(40, 52, 58), curtain=0.5, h=-0.13):
        """Kính tối, phía trên hắt trời, bên trong thấp thoáng rèm."""
        for k in range(12):
            t = k / 12; c = np.array(tint) * (0.62 + 0.75 * t) + np.array([10, 14, 18]) * t
            self.rect(x0, x1, y0 + (y1 - y0) * t, y0 + (y1 - y0) * (t + 1 / 12), c, h=h, rough=0.08, glass=1)
        if RNG.random() < curtain:
            tone = np.array([(168, 158, 140), (140, 148, 146), (156, 132, 112), (186, 184, 176)][RNG.integers(4)]) * 0.55
            span = (x1 - x0) * RNG.uniform(0.25, 0.7); a = x0 if RNG.random() < 0.5 else x1 - span
            for k in range(int(span / 0.07)): self.rect(a + k * 0.07, a + (k + 1) * 0.07, y0, y1, tone * (0.82 + 0.26 * (k % 2)), h=h, rough=0.2, glass=0.8)

    def grid(self, x0, x1, y0, y1, cols, rows, bar, color, h=-0.09, edge=None, **k):
        """Khung và đố cửa."""
        e = edge or bar * 1.5
        for x, w in [(x0 + e / 2, e), (x1 - e / 2, e)] + [(x0 + (x1 - x0) * i / cols, bar) for i in range(1, cols)]: self.rect(x - w / 2, x + w / 2, y0, y1, color, h=h, **k)
        for y, w in [(y0 + e / 2, e), (y1 - e / 2, e)] + [(y0 + (y1 - y0) * i / rows, bar) for i in range(1, rows)]: self.rect(x0, x1, y - w / 2, y + w / 2, color, h=h, **k)

    def louver(self, x0, x1, y0, y1, color, h=-0.05, step=0.075):
        color = np.array(color, float); self.rect(x0, x1, y0, y1, color, h=h, rough=0.7)
        f = 0.07; n = int((y1 - y0 - 2 * f) / step)
        for i in range(n):
            y = y0 + f + i * step
            self.rect(x0 + f, x1 - f, y, y + step * 0.42, color * 0.52, h=h - 0.035, rough=0.8); self.rect(x0 + f, x1 - f, y + step * 0.42, y + step, color * (1.02 + 0.06 * (i % 2)), h=h - 0.008, rough=0.7)
        m = (y0 + y1) / 2; self.rect(x0, x1, m - 0.05, m + 0.05, color, h=h, rough=0.7)

    def bars(self, x0, x1, y0, y1, step=0.13, color=IRON, across=3):
        for x in np.arange(x0 + step / 2, x1, step): self.rect(x - 0.011, x + 0.011, y0, y1, color, h=0.03, rough=0.6)
        for y in np.linspace(y0, y1, across + 2): self.rect(x0, x1, y - 0.014, y + 0.014, color, h=0.035, rough=0.6)

    def done(self):
        n = N * UP; small = lambda im: np.asarray(im.resize((N, N), Image.BOX), np.float32)
        c, a, r, g = small(self.c) / 255, small(self.a) / 255, small(self.r) / 255, small(self.g) / 255
        h = np.asarray(self.h, np.float32).reshape(N, UP, N, UP).mean((1, 3))
        # Bóng nắng từ trên trái đổ xuống chỗ lõm, và góc khuất tối dần.
        px, py = N / self.w, N / self.t; shade = np.zeros_like(h)
        for t in (0.25, 0.5, 0.75, 1.0): shade = np.maximum(shade, np.clip(shift(h, (0.13 * t * py, 0.05 * t * px), order=1, mode="nearest") - h - 0.10 * t, 0, 0.06) / 0.06)
        hollow = np.clip((gaussian_filter(h, 5) - h) * 5, 0, 0.45)
        lit = (1 - 0.50 * gaussian_filter(shade, 0.6)) * (1 - hollow)
        flat = a > 0.02
        c = np.clip(c * np.where(flat, lit, 1)[..., None] * (0.95 + 0.10 * GRAIN)[..., None], 0, 1)
        gy, gx = np.gradient(gaussian_filter(h, 0.6)); slope = lambda v, s: np.clip(0.5 + v * s * 0.32, 0.08, 0.92)
        return np.dstack([c, a]), np.dstack([slope(-gx, px), slope(gy, py), r, g])


def sill(q, x0, x1, y, color=(196, 190, 178), deep=0.09): q.rect(x0 - 0.1, x1 + 0.1, y - 0.09, y, color, h=deep)
def surround(q, x0, x1, y0, y1, w, color, h=0.05): q.rect(x0 - w, x1 + w, y0, y1 + w, color, h=h)


def aluminium(v):
    q = Cell(); x, y0, y1 = 0.8, 0.95, 2.5
    sill(q, -x, x, y0); q.glass(-x, x, y0, y1); q.grid(-x, x, y0, y1, 2, 1, 0.06, WHITE, rough=0.4)
    q.rect(-x, x, y1 - 0.42, y1 - 0.36, WHITE, h=-0.09, rough=0.4)
    if v: q.rect(-x + 0.06, -0.03, y0 + 0.06, y1 - 0.42, (28, 32, 34), h=-0.2, rough=0.3, glass=0.3)
    return q
def caged(v):
    q = aluminium(1 - v); q.bars(-0.92, 0.92, 0.8, 2.6, 0.12 if v else 0.15, (206, 204, 196) if v else (74, 92, 84), 4); return q
def balcony_door(v):
    q = Cell(); frame = (238, 236, 230) if v else (104, 70, 44); q.glass(-1.05, -0.1, 0.12, 2.55); q.grid(-1.05, -0.1, 0.12, 2.55, 2, 1, 0.07, frame, rough=0.5)
    q.rect(-1.05, -0.1, 0.12, 0.72, frame, h=-0.08, rough=0.6); q.rect(-0.96, -0.62, 0.22, 0.62, np.array(frame) * 0.86, h=-0.1); q.rect(-0.52, -0.19, 0.22, 0.62, np.array(frame) * 0.86, h=-0.1)
    q.glass(0.1, 1.05, 1.0, 2.55); q.grid(0.1, 1.05, 1.0, 2.55, 2, 1, 0.06, frame, rough=0.5); sill(q, 0.1, 1.05, 1.0); return q
def modern(v):
    q = Cell(); q.glass(-1.2, 1.2, 0.35, 2.75, (34, 48, 56), 0.7); q.grid(-1.2, 1.2, 0.35, 2.75, 3 if v else 2, 1, 0.05, DARK, rough=0.35)
    q.rect(-1.2, 1.2, 0.95, 1.0, DARK, h=-0.09, rough=0.35); return q
def wooden(v):
    q = Cell(); wood = np.array((116, 74, 44) if v else (92, 58, 38)); sill(q, -0.75, 0.75, 0.9); q.glass(-0.75, 0.75, 0.9, 2.5); q.grid(-0.75, 0.75, 0.9, 2.5, 4, 3, 0.045, wood, edge=0.09); q.rect(-0.05, 0.05, 0.9, 2.5, wood, h=-0.07); return q
def triple(v):
    q = Cell(); q.glass(-1.15, 1.15, 0.9, 2.6, (30, 62, 84) if v else (38, 66, 60), 0.4); q.grid(-1.15, 1.15, 0.9, 2.6, 3, 1, 0.07, WHITE, rough=0.4); q.rect(-1.15, 1.15, 2.1, 2.16, WHITE, h=-0.09); sill(q, -1.15, 1.15, 0.9); return q
def small(v):
    q = Cell(); w = 0.35 + 0.1 * v; q.glass(-w, w, 1.3, 2.3, curtain=0.2); q.grid(-w, w, 1.3, 2.3, 1 + v, 1, 0.05, WHITE); sill(q, -w, w, 1.3)
    if v: q.bars(-w, w, 1.3, 2.3, 0.14)
    return q
def blocks(v):
    q = Cell(); q.rect(-0.62, 0.62, 0.75, 2.7, (188, 180, 164), h=0.03)
    for i in range(6):
        for j in range(9):
            x, y = -0.6 + i * 0.2 + 0.1, 0.78 + j * 0.21 + 0.105
            if v: q.shape([(x - 0.075, y), (x, y - 0.08), (x + 0.075, y), (x, y + 0.08)], (34, 33, 32), h=-0.1)
            else: q.rect(x - 0.075, x + 0.075, y - 0.08, y - 0.012, (34, 33, 32), h=-0.1); q.rect(x - 0.075, x + 0.075, y + 0.012, y + 0.08, (38, 37, 35), h=-0.1)
    return q
def shutters(color, half, y0, y1, trim, arch=0.0, open_=False, head=False):
    q = Cell()
    if trim:
        (q.arch(-half - 0.17, half + 0.17, y0, y1 + 0.17, arch + 0.1, trim, h=0.05) if arch else surround(q, -half, half, y0, y1, 0.15, trim)); sill(q, -half - 0.08, half + 0.08, y0, trim, 0.12)
        if head: q.rect(-half - 0.32, half + 0.32, y1 + 0.22, y1 + 0.34, trim, h=0.16); q.rect(-half - 0.24, half + 0.24, y1 + 0.14, y1 + 0.22, trim, h=0.09)
        if arch: q.shape([(-0.1, y1 - 0.02), (0.1, y1 - 0.02), (0.14, y1 + 0.24), (-0.14, y1 + 0.24)], trim, h=0.1)
    if arch: q.arch(-half, half, y0, y1, arch, np.array(color) * 0.8, h=-0.05)
    top = y1 - arch * (1 if arch else 0)
    if open_:
        q.glass(-half, half, y0, top, (32, 36, 36), 0.6); q.grid(-half, half, y0, top, 2, 4, 0.045, np.array(color) * 0.95, edge=0.08)
        for s in (-1, 1): q.louver(*(sorted((s * half, s * (half + half * 0.86)))), y0, top, color, h=0.06)
    else:
        q.louver(-half, -0.012, y0, top, color); q.louver(0.012, half, y0, top, color)
    if arch:  # ô kính nan quạt trên vòm
        q.arch(-half + 0.07, half - 0.07, top, y1 - 0.07, arch - 0.07, (46, 56, 58), h=-0.1, rough=0.1, glass=1)
        for a in np.linspace(0, np.pi, 6)[1:-1]: q.shape([(np.cos(a) * 0.1 - 0.018, top), (np.cos(a) * 0.1 + 0.018, top), (np.cos(a) * half * 0.92 + 0.018, top + np.sin(a) * arch * 0.95), (np.cos(a) * half * 0.92 - 0.018, top + np.sin(a) * arch * 0.95)], color, h=-0.06)
    return q
GREEN, TEAL, BROWN = (52, 98, 76), (74, 124, 112), (104, 68, 44)
def panes(v):
    q = Cell(); q.arch(-0.85, 0.85, 0.6, 2.95, 0.5, WHITE, h=0.05); q.arch(-0.68, 0.68, 0.7, 2.8, 0.45, (40, 42, 44), h=-0.12); q.glass(-0.68, 0.68, 0.7, 2.3); q.grid(-0.68, 0.68, 0.7, 2.35, 4, 5, 0.035, CREAM if v else (56, 58, 58), edge=0.08); q.arch(-0.6, 0.6, 2.4, 2.72, 0.36, (52, 62, 66), h=-0.12, rough=0.1, glass=1); sill(q, -0.8, 0.8, 0.66, WHITE, 0.13); return q
def fins(v):
    q = Cell(); q.rect(-1.5, 1.5, 0, 3.4, (178, 174, 164), h=0); q.glass(-1.5, 1.5, 0.95, 2.75, (36, 46, 50), 0.6); q.grid(-1.5, 1.5, 0.95, 2.75, 4, 1, 0.05, (120, 122, 120)); q.rect(-1.5, 1.5, 2.2, 2.25, (120, 122, 120), h=-0.09); q.rect(-1.5, 1.5, 0.85, 0.95, (196, 192, 182), h=0.1); q.rect(-1.5, 1.5, 2.75, 2.95, (196, 192, 182), h=0.14)
    for x in ((-1.42, 0.0, 1.42) if v else (-1.42, 1.42)): q.rect(x - 0.08, x + 0.08, 0, 3.4, (204, 200, 190), h=0.2)
    return q
def panel(v):
    q = Cell(); q.glass(-1.1, 1.1, 0.85, 2.6, (40, 52, 54), 0.6); q.grid(-1.1, 1.1, 0.85, 2.6, 2 + v, 2, 0.055, (206, 206, 200), rough=0.4); sill(q, -1.1, 1.1, 0.85, WHITE, 0.12); q.rect(-1.25, 1.25, 2.68, 2.78, WHITE, h=0.18)
    for i in range(8): q.rect(-1.1 + i * 0.275 + 0.01, -1.1 + (i + 1) * 0.275 - 0.01, 0.2, 0.7, (168, 112, 88) if v else (150, 160, 158), h=0.012, rough=0.4)
    return q
def ribbon(v):
    q = Cell(); q.rect(-1.5, 1.5, 0, 3.4, (208, 204, 194) if v else (190, 186, 176)); q.glass(-1.5, 1.5, 1.0, 2.7, (34, 48, 54), 0.5); q.grid(-1.5, 1.5, 1.0, 2.7, 3, 1, 0.045, (86, 90, 92), edge=0.05); q.rect(-1.5, 1.5, 0.92, 1.0, WHITE, h=0.05)
    for y in (0.3, 0.6): q.rect(-1.5, 1.5, y, y + 0.02, (140, 136, 128), h=-0.02)
    return q
def slots(v):
    q = Cell(); q.rect(-1.5, 1.5, 0, 3.4, (198, 190, 172), h=0.12)
    for x in (-1.0, 0.0, 1.0):
        q.rect(x - 0.33, x + 0.33, 0, 3.4, (150, 144, 130), h=-0.02); q.glass(x - 0.3, x + 0.3, 0.7, 3.0, (36, 46, 50), 0.4); q.grid(x - 0.3, x + 0.3, 0.7, 3.0, 1, 3, 0.045, (92, 94, 92))
        if v: q.rect(x - 0.33, x + 0.33, 0.1, 0.62, (132, 78, 60), h=0.0)
    return q
def curtain(tint, frame, v):
    q = Cell(); q.glass(-1.5, 1.5, 0, 3.4, tint, 0.0, h=0.0)
    for i in range(2):
        for (y0, y1) in ((0.75, 3.4),): q.glass(-1.5 + i * 1.5, i * 1.5, y0, y1, np.array(tint) * RNG.uniform(0.8, 1.25), 0.25 if v else 0.1, h=-0.01)
    q.rect(-1.5, 1.5, 0, 0.75, np.array(tint) * 0.72, h=0.0, rough=0.18, glass=0.9)
    for x in (-1.5, 0, 1.5): q.rect(x - 0.035, x + 0.035, 0, 3.4, frame, h=0.06, rough=0.35)
    for y in (0.0, 0.75, 3.4): q.rect(-1.5, 1.5, y - 0.03, y + 0.03, frame, h=0.05, rough=0.35)
    if v: q.rect(-1.5, 1.5, 2.1, 2.13, frame, h=0.03, rough=0.35)
    return q
def composite(v):
    q = Cell(); q.rect(-1.5, 1.5, 0, 3.4, (214, 214, 210) if v else (176, 180, 182), rough=0.35, h=0.03); q.glass(-1.46, 1.46, 1.0, 2.85, (36, 56, 68), 0.3); q.grid(-1.46, 1.46, 1.0, 2.85, 2, 1, 0.05, DARK)
    for y in (0.0, 0.5, 1.0, 2.9, 3.4): q.rect(-1.5, 1.5, y - 0.012, y + 0.012, (90, 92, 92), h=-0.01)
    for x in (-1.5, 1.5): q.rect(x - 0.012, x + 0.012, 0, 3.4, (90, 92, 92), h=-0.01)
    return q


# ---- tầng trệt, cao 3,7 m
def pier(q, color=(190, 184, 172)):
    q.rect(-1.8, 1.8, 0, 3.7, color)
def roller(color, v):
    q = Cell(3.6, 3.7); q.rect(-1.62, 1.62, 0, 2.95, np.array(color) * 0.7, h=-0.12)
    for i, y in enumerate(np.arange(0.02, 2.72, 0.085)): q.rect(-1.55, 1.55, y, y + 0.05, np.array(color) * RNG.uniform(0.94, 1.03), h=-0.07, rough=0.5); q.rect(-1.55, 1.55, y + 0.05, y + 0.085, np.array(color) * 0.72, h=-0.1, rough=0.5)
    q.rect(-1.62, 1.62, 2.7, 3.0, np.array(color) * 0.9, h=0.05, rough=0.5); q.rect(-1.55, 1.55, 0, 0.09, (70, 70, 70), h=-0.05)
    if v:  # số điện thoại khoan cắt bê tông
        for x in RNG.uniform(-1.3, 1.1, 4): q.rect(x, x + 0.34, RNG.uniform(0.7, 1.6), RNG.uniform(1.65, 1.75), np.array(color) * 0.88, h=-0.07)
    return q
def goods(q, x0, x1, y0, y1, density=1.0, kind=0):
    """Bên trong cửa hiệu: tối dần vào sâu, đèn trần sáng, kệ thấp hai bên, quần áo treo hoặc thùng hàng, quầy ở giữa."""
    n = 14
    for k in range(n): t = k / n; self_tone = np.array((62, 54, 44)) * (0.45 + 0.9 * t ** 1.5); q.rect(x0, x1, y0 + (y1 - y0) * t, y0 + (y1 - y0) * (t + 1 / n), self_tone, h=-0.5, rough=0.6)
    q.shape([(x0, y0), (x1, y0), (x1 - 0.5, y0 + 0.55), (x0 + 0.5, y0 + 0.55)], (84, 78, 70), h=-0.45, rough=0.4)  # sàn
    for x in np.linspace(x0 + 0.5, x1 - 0.5, 3): q.rect(x - 0.22, x + 0.22, y1 - 0.16, y1 - 0.11, (250, 240, 214), h=-0.4)
    muted = [(120, 62, 52), (150, 126, 78), (70, 88, 98), (150, 146, 136), (84, 98, 80), (112, 84, 94), (56, 55, 58), (132, 104, 76)]
    tone = lambda: np.array(muted[RNG.integers(8)]) * RNG.uniform(0.5, 0.95)
    if kind == 0:  # quần áo treo
        for y in (y0 + 1.15, y0 + 2.05):
            q.rect(x0 + 0.1, x1 - 0.1, y + 0.02, y + 0.04, (120, 118, 112), h=-0.4); x = x0 + 0.12
            while x < x1 - 0.2:
                w, c = RNG.uniform(0.06, 0.13), tone()
                if RNG.random() < 0.86 * density + 0.1 and not -0.35 < x < 0.3: q.shape([(x, y - RNG.uniform(0.45, 0.8)), (x + w, y - 0.6), (x + w * 0.9, y), (x + w * 0.1, y)], c, h=-0.38)
                x += w + 0.01
    else:  # thùng hàng, hộp, chai lọ thấp dần ra giữa
        for side in (-1, 1):
            for row in range(5):
                x = 0.0
                while x < (x1 - x0) * 0.33:
                    w, h = RNG.uniform(0.08, 0.3), RNG.uniform(0.14, 0.34); y = y0 + 0.12 + row * 0.42; a, b_ = sorted((side * ((x1 - x0) / 2 - x), side * ((x1 - x0) / 2 - x - w))); m = (x0 + x1) / 2
                    if RNG.random() < density: q.rect(m + a, m + b_, y, y + h, tone(), h=-0.38, rough=0.5)
                    x += w + 0.01
                a, b_ = sorted((side * (x1 - x0) / 2, side * (x1 - x0) * 0.16)); q.rect((x0 + x1) / 2 + a, (x0 + x1) / 2 + b_, y0 + 0.08 + row * 0.42, y0 + 0.11 + row * 0.42, (98, 88, 72), h=-0.38)
    c = (x0 + x1) / 2; q.rect(c - 0.42, c + 0.42, y0 + 0.4, y0 + 1.05, (92, 70, 52), h=-0.3, rough=0.5); q.rect(c - 0.46, c + 0.46, y0 + 1.05, y0 + 1.1, (150, 136, 112), h=-0.28)
def shopfront(v):
    q = Cell(3.6, 3.7); pier(q, (74, 76, 78) if v else (206, 200, 188)); goods(q, -1.6, 1.6, 0.0, 2.75, 0.9, v); q.grid(-1.6, 1.6, 0, 2.8, 3, 1, 0.05, DARK if v else (190, 192, 192), h=-0.1, rough=0.35)
    q.rect(-0.53, 0.53, 0, 0.12, DARK, h=-0.1); q.rect(-1.6, 1.6, 2.35, 2.4, DARK if v else (190, 192, 192), h=-0.1)
    for x0, x1 in ((-1.55, -0.56), (0.56, 1.55)): q.d[4].rectangle([*q.px(x0, 2.33), *q.px(x1, 0.05)], fill=150); q.d[3].rectangle([*q.px(x0, 2.33), *q.px(x1, 0.05)], fill=40)
    return q
def folding(v):
    q = Cell(3.6, 3.7); goods(q, -1.6, 1.6, 0, 2.9, 0.7, 1); tone = np.array((86, 112, 122) if v else (112, 116, 112)); end = 1.6 if v else 0.35
    for i, x in enumerate(np.arange(-1.6, end, 0.13)): q.rect(x, x + 0.05, 0, 2.9, tone * (1.05 if i % 2 else 0.85), h=0.0 if i % 2 else -0.04, rough=0.5)
    for y in (0.5, 1.2, 1.9, 2.6):
        for x in np.arange(-1.6, end - 0.26, 0.26): q.shape([(x, y - 0.12), (x + 0.03, y - 0.12), (x + 0.26, y + 0.12), (x + 0.23, y + 0.12)], tone * 0.8, h=0.02); q.shape([(x + 0.23, y - 0.12), (x + 0.26, y - 0.12), (x + 0.03, y + 0.12), (x, y + 0.12)], tone * 0.8, h=0.02)
    q.rect(-1.65, 1.65, 2.88, 3.0, tone * 0.7, h=0.05); return q
def planks(v):
    q = Cell(3.6, 3.7); wood = np.array((112, 74, 46) if v else (96, 62, 42)); goods(q, -1.55, 1.55, 0, 2.7, 0.9, 0) if v else None
    for i, x in enumerate(np.arange(-1.55, 1.5, 0.31)):
        if v and 2 < i < 8: continue
        q.rect(x, x + 0.3, 0, 2.7, wood * (0.92 + 0.14 * (i % 2)), h=-0.05); q.rect(x + 0.05, x + 0.25, 0.25, 1.1, wood * 0.82, h=-0.075); q.rect(x + 0.05, x + 0.25, 1.3, 2.5, wood * 0.82, h=-0.075)
    q.rect(-1.65, 1.65, 2.7, 2.92, wood * 0.7, h=0.06); return q
def french_door(v):
    q = Cell(3.6, 3.7); q.arch(-1.05, 1.05, 0, 3.45, 0.75, WHITE, h=0.07); q.arch(-0.85, 0.85, 0, 3.25, 0.68, (40, 40, 40), h=-0.18); tone = GREEN if v else BROWN
    for s in (-1, 1):
        a, b = sorted((s * 0.02, s * 0.85)); q.rect(a, b, 0, 2.5, tone, h=-0.12); q.rect(a + 0.12, b - 0.12, 0.2, 0.95, np.array(tone) * 0.82, h=-0.15); q.glass(a + 0.12, b - 0.12, 1.1, 2.35, h=-0.15); q.grid(a + 0.12, b - 0.12, 1.1, 2.35, 2, 3, 0.03, tone, h=-0.12)
    q.arch(-0.75, 0.75, 2.6, 3.15, 0.56, (54, 64, 66), h=-0.16, rough=0.1, glass=1)
    for a in np.linspace(0, np.pi, 7)[1:-1]: q.shape([(-0.02, 2.6), (0.02, 2.6), (np.cos(a) * 0.72 + 0.02, 2.6 + 0.53 * np.sin(a)), (np.cos(a) * 0.72 - 0.02, 2.6 + 0.53 * np.sin(a))], tone, h=-0.12)
    q.shape([(-0.13, 3.2), (0.13, 3.2), (0.18, 3.6), (-0.18, 3.6)], WHITE, h=0.14); return q
def entrance(v):
    q = Cell(3.6, 3.7); q.glass(-1.7, 1.7, 0.05, 3.1, (44, 56, 60), 0.0); q.grid(-1.7, 1.7, 0.05, 3.1, 4, 1, 0.055, (186, 188, 188) if v else DARK, rough=0.3); q.rect(-1.7, 1.7, 2.35, 2.42, (186, 188, 188) if v else DARK, h=-0.08, rough=0.3)
    for x in (-0.08, 0.08): q.rect(x - 0.02, x + 0.02, 0.8, 1.5, (210, 210, 206), h=0.0, rough=0.25)
    q.rect(-1.8, 1.8, 3.12, 3.35, (150, 150, 146), h=0.14, rough=0.4); return q
def barred(v):
    q = Cell(3.6, 3.7); surround(q, -0.7, 0.7, 1.0, 2.75, 0.16, WHITE)
    if v: q.louver(-0.7, -0.01, 1.0, 2.75, GREEN); q.louver(0.01, 0.7, 1.0, 2.75, GREEN)
    else: q.glass(-0.7, 0.7, 1.0, 2.75); q.grid(-0.7, 0.7, 1.0, 2.75, 2, 3, 0.05, CREAM); q.bars(-0.7, 0.7, 1.0, 2.75, 0.14, (50, 54, 54), 2)
    sill(q, -0.75, 0.75, 1.0, WHITE, 0.13); q.rect(-0.8, 0.8, 2.98, 3.08, WHITE, h=0.17); return q


ROWS = [[aluminium, caged, balcony_door, modern], [wooden, triple, small, blocks],
        [lambda v: shutters(GREEN if v else TEAL, 0.62, 0.8, 2.6, (206, 196, 172), open_=bool(v)), lambda v: shutters(BROWN, 0.6, 0.85, 2.55, None, open_=bool(v)), lambda v: shutters(TEAL if v else (88, 102, 96), 0.55, 0.12, 2.6, (214, 204, 180)), lambda v: shutters(GREEN, 0.6, 0.75, 2.8, (214, 204, 180), arch=0.5, open_=bool(v))],
        [lambda v: shutters(GREEN, 0.62, 0.55, 2.7, WHITE, open_=bool(v), head=True), lambda v: shutters(GREEN, 0.66, 0.5, 2.95, WHITE, arch=0.55, open_=bool(v)), lambda v: shutters((70, 108, 92) if v else GREEN, 0.68, 0.06, 2.75, WHITE, head=True, open_=bool(v)), panes],
        [fins, panel, ribbon, slots], [lambda v: curtain((44, 78, 92), (150, 156, 158), v), lambda v: curtain((52, 60, 66), (74, 78, 80), v), lambda v: curtain((92, 74, 54), (70, 60, 50), v), composite],
        [lambda v: roller((172, 174, 172), v), lambda v: roller((70, 112, 98) if v else (74, 104, 134), 0), shopfront, folding], [planks, french_door, entrance, barred]]

if __name__ == "__main__":
    color, normal = np.zeros((8 * N, 8 * N, 4), np.float32), np.zeros((8 * N, 8 * N, 4), np.float32); normal[:] = (0.5, 0.5, 0.86, 0)
    for r, row in enumerate(ROWS):
        for k, draw in enumerate(row):
            for v in (0, 1):
                at = np.s_[r * N:(r + 1) * N, (2 * k + v) * N:(2 * k + v + 1) * N]; c, n = draw(v).done()
                # Chỗ không có cửa: màu trùng màu trung bình của cửa để thu nhỏ không bị viền.
                solid = c[..., 3] > 0.5; c[..., :3] = np.where(c[..., 3:] > 0.02, c[..., :3], c[solid][:, :3].mean(0)); color[at], normal[at] = c, n
    save("facade_c", color); save("facade_n", normal)
