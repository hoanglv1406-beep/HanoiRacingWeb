"""Dựng mọi âm thanh của game -> public/sound/*.ogg và index.json. Chạy: .venv/Scripts/python tools/audio/build.py [may|nen|va|nhac ...]

- Tiếng máy, gió, lốp lăn, va chạm, nhạc menu: tự tổng hợp ở đây.
- Tiếng nền, lốp rít, tiếng kim loại: bản ghi CC0 của BigSoundBank (scripts/fetch-sounds.mjs), lọc và cắt thành vòng lặp.
Vòng lặp nào cũng được chép dư PAD giây ở hai đầu: bộ giải nén có lệch vài mili giây thì đoạn phát vẫn trọn đúng một chu kỳ, không nghe tiếng "tách".
"""
from __future__ import annotations

import json
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.fft import next_fast_len
from scipy.signal import butter, resample_poly, sosfiltfilt

ROOT = Path(__file__).resolve().parents[2]
RAW, OUT = ROOT / "data" / "raw" / "audio", ROOT / "public" / "sound"
RATE, PAD = 44100, 0.12
index: dict = {}


# ---- dụng cụ. Tín hiệu của vòng lặp luôn coi là vòng tròn: lọc bằng FFT nên đầu và cuối nối nhau sẵn.
def freqs(n): return np.fft.rfftfreq(n, 1 / RATE)
def shape(x, curve): return np.fft.irfft(np.fft.rfft(x) * curve(freqs(len(x))), len(x))
def low(f0, order=2): return lambda f: 1 / np.sqrt(1 + (f / f0) ** (2 * order))
def high(f0, order=2): return lambda f: 1 / np.sqrt(1 + (f0 / np.maximum(f, 1e-3)) ** (2 * order))
def band(a, b, order=2): return lambda f: high(a, order)(f) * low(b, order)(f)
def peak(f0, q, gain): return lambda f: 1 + gain / (1 + (q * (f / f0 - f0 / np.maximum(f, 1e-3))) ** 2)
def mul(*curves): return lambda f: np.prod([c(f) for c in curves], axis=0)
def noise(n, rng): return rng.standard_normal(n)
def rms(x): return float(np.sqrt(np.mean(x ** 2)))
def level(x, target, top=0.93):
    x = x - np.mean(x); x = x * target / max(rms(x), 1e-9); return x * min(1, top / np.abs(x).max())


def write(name, segments, quality=0.5, **about):
    """segments: [(tên, tín hiệu, lặp)]. Ghép chung một file; mục lục ghi chỗ bắt đầu và độ dài (giây)."""
    parts, at, table, pad = [], 0, {}, int(PAD * RATE)
    for key, x, loops in segments:
        whole = np.concatenate([x[-pad:], x, x[:pad]]) if loops else np.concatenate([np.zeros(pad), x, np.zeros(pad)])
        table[key] = {"at": round((at + pad) / RATE, 5), "long": round(len(x) / RATE, 7), **({"loop": True} if loops else {})}; parts.append(whole); at += len(whole)
    data = np.concatenate(parts).astype(np.float32); OUT.mkdir(parents=True, exist_ok=True); path = OUT / f"{name}.ogg"
    # Ghi từng khúc: bản libsndfile này tràn ngăn xếp nếu nén Vorbis một mảng dài trong một lần.
    with sf.SoundFile(path, "w", RATE, 1, format="OGG", subtype="VORBIS", compression_level=1 - quality) as f:
        for i in range(0, len(data), 8192): f.write(data[i:i + 8192])
    index[name] = {"file": path.name, "parts": table, **about}; print(f"{name}: {len(data) / RATE:.1f} giây, {path.stat().st_size / 1e3:.0f} KB, đỉnh {np.abs(data).max():.2f}")


# ---- tiếng máy
ENGINES = {
    # firing: các nhịp nổ trong một chu trình 720 độ (0..1) và dãy ống xả của nó. pipes: chiều dài ống xả (m). cut: ống giảm thanh lọc từ tần số nào.
    "sport": {"firing": [(i / 8, i % 2) for i in range(8)], "pipes": (0.82, 0.90), "cut": 3300, "body": [(118, 1.6, 0.7), (430, 1.4, 1.2), (1150, 1.8, 0.8)], "intake": (640, 1.3, 0.55), "hiss": 0.30, "whine": 0.045, "grit": 2.6, "rpm": [950, 1900, 3200, 4700, 6200, 7600]},
    "sedan": {"firing": [(0, 0), (0.25, 0), (0.5, 0), (0.75, 0)], "pipes": (1.35,), "cut": 1500, "body": [(92, 2.0, 0.9), (240, 1.6, 0.9), (720, 2.0, 0.5)], "intake": (330, 1.5, 0.75), "hiss": 0.20, "whine": 0.02, "grit": 1.3, "rpm": [800, 1600, 2700, 3900, 5100, 6300]},
    "suv": {"firing": [(0, 0), (1 / 6 + 0.006, 1), (2 / 6, 0), (3 / 6 + 0.006, 1), (4 / 6, 0), (5 / 6 + 0.006, 1)], "pipes": (1.55, 1.85), "cut": 1150, "body": [(62, 1.8, 1.5), (155, 1.5, 1.2), (480, 1.8, 0.6)], "intake": (250, 1.4, 0.6), "hiss": 0.22, "whine": 0.015, "grit": 1.8, "rpm": [750, 1500, 2500, 3600, 4800, 6000]},
}


def engine(spec, rpm, load, seed):
    """Một vòng lặp ở vòng tua cố định. Mỗi nhịp nổ là một xung áp suất, đi qua ống xả của dãy đó rồi qua ống giảm thanh; cộng tiếng hút gió, tiếng rít của khí và tiếng cơ khí."""
    rng = np.random.default_rng(seed); cycle = 120 / rpm; rounds = max(int(round(1.45 / cycle)), 4); n = int(round(rounds * cycle * RATE)); fine = 8
    banks = np.zeros((2, n * fine)); suck = np.zeros(n * fine); own = rng.normal(0, 0.05 if load else 0.10, len(spec["firing"]))
    for turn in range(rounds):
        # Không nhịp nổ nào giống hệt nhịp nào: thiếu chút lệch này thì nghe như còi điện.
        for i, (phase, bank) in enumerate(spec["firing"]):
            size = (1 + own[i]) * (1 + rng.normal(0, 0.045 if load else 0.20)); at = (turn + phase + rng.normal(0, 0.0011 if load else 0.0030)) / rounds % 1
            banks[bank, int(at * n * fine) % (n * fine)] += size; suck[int(((at + 0.42 / rounds) % 1) * n * fine) % (n * fine)] += size * 0.9
    f = freqs(n); spin = rpm / 7000
    def train(x): return np.fft.rfft(x)[: len(f)] * np.exp(-1j * 0)
    # Xung: lên nhanh, tắt dần; đạp ga thì gắt hơn. tau tính theo góc quay nên vòng tua cao xung hẹp lại.
    tau = (0.010 if load else 0.018) * cycle + 0.00010; pulse = 1 / (1 + 2j * np.pi * f * tau) ** 2
    total = np.zeros(len(f), complex); wind = np.zeros(n)
    for bank, long in enumerate(spec["pipes"]):
        x = train(banks[bank]) * pulse; echo = 0.62 * low(1700, 1)(f) * np.exp(-2j * np.pi * f * 2 * long / 480)  # khí xả nóng, âm chạy khoảng 480 m/s
        pipe = x / (1 + echo); total += pipe
        swell = np.abs(np.fft.irfft(pipe * low(900, 2)(f), n)); wind += np.fft.irfft(np.fft.rfft(noise(n, rng) * swell / max(swell.mean(), 1e-9)) * band(700, 5200, 1)(f), n)
    exhaust = np.fft.irfft(total * mul(high(34, 2), low(spec["cut"] * (1.0 if load else 0.55), 1.6), *[peak(*b) for b in spec["body"]])(f), n); exhaust /= rms(exhaust)
    exhaust = np.tanh(exhaust * spec["grit"] * (0.75 if load else 0.4)) ; exhaust /= rms(exhaust)
    wind = wind / rms(wind) * spec["hiss"] * (0.25 + 0.75 * spin) * (1.0 if load else 0.45)
    f0, q, amount = spec["intake"]; intake = np.fft.irfft(train(suck) * pulse * mul(peak(f0, q, 5), low(f0 * 3.2, 1.5), high(90))(f), n); intake = intake / rms(intake) * amount * (0.35 + 0.9 * spin) * (1.0 if load else 0.18)
    t = np.arange(n) / n * rounds; whir = sum(np.sin(2 * np.pi * k * t + rng.uniform(0, 6.28)) * a for k, a in ((23, 1.0), (46, 0.4), (37, 0.5))) * spec["whine"] * (0.4 + spin)
    tick = np.fft.irfft(train(np.abs(suck)) * band(2600, 7600, 1.5)(f), n); tick = tick / rms(tick) * 0.03 * (1.3 - spin)
    x = exhaust + wind + intake + whir + tick; x = np.tanh(x * 0.55) / 0.55
    return level(shape(x, mul(high(30, 2), low(11000, 2))), 0.17)


def build_engines():
    for k, (name, spec) in enumerate(ENGINES.items()):
        segments = [(f"{'ga' if load else 'nha'}{rpm}", engine(spec, rpm, load, 100 * k + i * 2 + load), True) for i, rpm in enumerate(spec["rpm"]) for load in (1, 0)]
        write(f"may-{name}", segments, 0.55, rpm=spec["rpm"])


# ---- bản ghi thật
def raw(name, start=0.0, end=None):
    x, rate = sf.read(RAW / f"{name}.mp3", start=0); x = x.mean(1) if x.ndim > 1 else x
    x = x[int(start * rate): None if end is None else int(end * rate)]; return resample_poly(x, RATE // 300, rate // 300) if rate != RATE else x
def cut(x, lo=None, hi=None, order=3):
    if lo: x = sosfiltfilt(butter(order, lo, "high", fs=RATE, output="sos"), x)
    if hi: x = sosfiltfilt(butter(order, hi, "low", fs=RATE, output="sos"), x)
    return x
def loop(x, cross):
    """Trộn đuôi vào đầu theo năng lượng đều để thành vòng kín."""
    k = int(cross * RATE); a = np.linspace(0, np.pi / 2, k); y = x[:-k].copy(); y[:k] = x[:k] * np.sin(a) + x[-k:] * np.cos(a); return y
def tame(x, times):
    """Ép các đỉnh lẻ (giọt mưa rơi ngay cạnh micro) về dưới `times` lần độ to trung bình."""
    top = times * rms(x); return np.tanh(x / top) * top
def calm(x, seconds=0.4, most=1.8):
    """Ghìm các đoạn to bất thường, để vòng lặp không có chỗ nào nổi lên nghe ra là đang lặp."""
    k = int(seconds * RATE); e = np.sqrt(np.maximum(np.fft.irfft(np.fft.rfft(x ** 2) * low(1 / seconds, 2)(freqs(len(x))), len(x)), 1e-12)); return x / np.maximum(e / (np.median(e) * most), 1)


def build_ambience():
    city = calm(loop(cut(raw("3030", 4, 25.5), 70, 1500), 1.5)); write("nen-pho", [("lap", level(city, 0.12), True)], 0.35)
    birds = loop(cut(raw("3575", 8, 31), 1300, 11000), 1.5); sparrow = loop(cut(raw("1068", 4, 27), 1500, 11000), 1.5); write("nen-chim", [("lap", level(calm(level(birds, 0.1), 0.5, 3) + 0.45 * calm(level(sparrow, 0.1), 0.5, 2.5), 0.09), True)], 0.4)
    near, far = loop(cut(raw("3187", 2, 18), 3000), 1.0), loop(cut(raw("1470", 20, 36), 3500), 1.0); write("nen-dem", [("lap", level(calm(level(far, 0.1) + 0.5 * level(near, 0.1)), 0.09), True)], 0.4)
    rain = loop(cut(raw("1290", 10, 27), 250), 1.2); n = len(rain); rng = np.random.default_rng(8); sheet = shape(noise(n, rng), band(900, 6500, 0.8)); write("nen-mua", [("lap", level(tame(calm(rain / rms(rain), 0.2, 2.2), 2.6) * 0.1 + 0.55 * level(sheet, 0.1), 0.11), True)], 0.4)
    roof = calm(loop(cut(raw("1293", 20, 33), 90, 5200), 1.0), 0.3, 1.6); write("nen-noc", [("lap", level(roof, 0.12), True)], 0.35)
    clap = level(loop(cut(raw("0021", 6, 20), 180), 1.2), 0.1); rng = np.random.default_rng(5); crowd = clap * 0.75
    for source in ("0236", "0237") * 4:  # tiếng hò reo rải đều, mỗi lần cao thấp khác nhau để không nghe ra cùng một nhóm
        yell = cut(raw(source, 0.05, 3.4), 220, 7000); step = rng.uniform(0.84, 1.12); yell = np.interp(np.arange(0, len(yell) - 1, step), np.arange(len(yell)), yell); fade = np.minimum(1, np.linspace(0, len(yell) / 9000, len(yell))) * np.minimum(1, np.linspace(len(yell) / 40000, 0, len(yell)))
        at = (np.arange(len(yell)) + int(rng.uniform(0, len(crowd)))) % len(crowd); np.add.at(crowd, at, level(yell * fade, 0.1) * rng.uniform(0.6, 1.0))
    write("nen-khan-gia", [("lap", level(calm(crowd, 0.6, 1.8), 0.13), True)], 0.4)


def build_road():
    rng = np.random.default_rng(21); n = RATE * 4
    def sway(depth, slow): return 1 + depth * level(shape(noise(n, rng), low(slow, 2)), 0.4, 1.5)
    write("lop-rit", [("dai", level(calm(loop(cut(raw("2371", 4.62, 6.35), 350, 9000), 0.35), 0.08, 1.5), 0.17), True)], 0.5)
    write("duong", [
        ("gio", level(shape(noise(n, rng), mul(band(130, 900, 1), peak(420, 1.2, 0.8))) * sway(0.5, 1.6) + 0.22 * shape(noise(n, rng), band(1500, 5000, 1)) * sway(0.6, 2.2), 0.14), True),
        ("lan", level(shape(noise(n, rng), mul(band(70, 620, 1.2), peak(190, 1.5, 1.2))) * sway(0.25, 6), 0.14), True),
        ("uot", level(shape(noise(n, rng), mul(band(1400, 7500, 1), peak(3600, 0.8, 0.6))) * sway(0.35, 9) + 0.3 * shape(noise(n, rng), band(250, 900, 1)), 0.13), True),
        ("que", level(np.tanh(2.2 * shape(noise(n, rng), mul(band(900, 7000, 1), peak(1350, 9, 5), peak(2480, 11, 5), peak(3900, 12, 3)))) * sway(1.1, 26).clip(0.05), 0.14), True)], 0.5)


# ---- tiếng ngắn
def fall(n, *stops):
    """Đường tắt dần: tổng các (độ lớn, giây)."""
    t = np.arange(n) / RATE; return sum(a * np.exp(-t / s) for a, s in stops)
def knock(n, f0, f1, tail): t = np.arange(n) / RATE; f = f1 + (f0 - f1) * np.exp(-t / 0.018); return np.sin(2 * np.pi * np.cumsum(f) / RATE) * np.exp(-t / tail)
def soft(x, k=60): x = x.copy(); x[:k] *= np.linspace(0, 1, k); m = min(int(0.03 * RATE), len(x) // 4); x[-m:] *= np.linspace(1, 0, m); return x
def fit(x, n): return np.pad(x, (0, max(0, n - len(x))))[:n]
def puff(n, rng, a, b, tail): return shape(noise(n, rng), band(a, b, 1.2)) * fall(n, (1, tail))


def build_hits():
    rng = np.random.default_rng(33); slams, bars, hits = raw("0971"), raw("1778"), []
    big = np.argsort(np.abs(slams))[::-1]; picks: list[int] = []
    for i in big:
        if all(abs(i - p) > RATE for p in picks): picks.append(int(i))
        if len(picks) == 4: break
    for k in range(4):
        n = int((0.55 if k < 2 else 0.95) * RATE); door = fit(slams[max(picks[k] - 300, 0):], n); ring = fit(bars[int(0.11 * RATE):] if k % 2 else bars[int(0.16 * RATE):], n)
        crunch = shape(noise(n, rng), band(500, 5200, 1)) * fall(n, (1, 0.03), (0.35, 0.12)) * (rng.random(n) < 0.35)
        x = 1.0 * door / np.abs(door).max() + (0.28 if k < 2 else 0.6) * ring / np.abs(ring).max() * fall(n, (1, 0.22)) + (0.35 if k < 2 else 0.8) * crunch / np.abs(crunch).max() + (0.6 if k < 2 else 1.0) * knock(n, 120, 42, 0.08 if k < 2 else 0.14)
        hits.append((f"{'nhe' if k < 2 else 'manh'}{k % 2 + 1}", soft(level(np.tanh(1.3 * x), 0.2, 0.9)), False))
    n = int(0.3 * RATE)
    for k in range(3): hits.append((f"via{k + 1}", soft(level(knock(n, 150 - 15 * k, 48 + 5 * k, 0.05) + 0.35 * puff(n, rng, 180, 1500, 0.025) + 0.25 * np.roll(knock(n, 210, 80, 0.03), int(0.045 * RATE)) * (np.arange(n) > 0.045 * RATE), 0.2, 0.9)), False))
    # Sang số: thể thao ngắt lửa một cái "bụp" rồi khí xả bật lại; hai xe kia chỉ là tiếng khớp trầm.
    n = int(0.34 * RATE); t = np.arange(n) / RATE
    pop = lambda at, size: np.roll(puff(n, rng, 160, 2600, 0.014) + 1.4 * knock(n, 190, 85, 0.02) * 0.6, int(at * RATE)) * size * (t >= at)
    hits.append(("so-sport", soft(level(np.tanh(2 * (pop(0.0, 0.7) + pop(0.075, 1.0) + pop(0.118, 0.5) + 0.25 * puff(n, rng, 2500, 7000, 0.004))), 0.17, 0.9)), False))
    hits.append(("so-sedan", soft(level(knock(n, 130, 70, 0.03) + 0.2 * puff(n, rng, 600, 2600, 0.006) + 0.3 * np.roll(knock(n, 160, 90, 0.02), 2600) * (t > 0.059), 0.13, 0.9)), False))
    hits.append(("so-suv", soft(level(knock(n, 95, 48, 0.05) + 0.16 * puff(n, rng, 300, 1600, 0.01) + 0.35 * np.roll(knock(n, 110, 55, 0.03), 3400) * (t > 0.078), 0.15, 0.9)), False))
    for k in range(3): hits.append((f"no{k + 1}", soft(level(np.tanh(2.4 * (pop(0, 1) + pop(0.03 + 0.021 * k, 0.6) + pop(0.09 + 0.017 * k, 0.35))), 0.15, 0.9)), False))
    # Bíp đếm ngược và tiếng chọn trong menu.
    def bell(f, long, tail): m = int(long * RATE); s = np.arange(m) / RATE; return soft(sum(a * np.sin(2 * np.pi * f * k * s) for k, a in ((1, 1), (2, 0.35), (3.01, 0.12))) * np.exp(-s / tail), 200)
    hits += [("dem", level(bell(523.25, 0.32, 0.12), 0.16), False), ("chay", level(bell(1046.5, 0.8, 0.3), 0.2), False)]
    write("va", hits, 0.6)


def build_music():
    """Nhạc menu: 16 ô nhịp 4/4 chậm, thang ngũ cung (Rê, Mi, Sol, La, Si), tiếng gảy kiểu đàn tranh trên nền trầm êm. Tự soạn cho game này."""
    beat = 60 / 76; bars = 16; n = next_fast_len(int(round(bars * 4 * beat * RATE)), real=True); rng = np.random.default_rng(12); mix = np.zeros(n)
    def add(x, at, gain): i = (np.arange(len(x)) + int(at * RATE)) % n; np.add.at(mix, i, x * gain)
    tone = lambda midi: 440 * 2 ** ((midi - 69) / 12)
    @lru_cache(None)
    def pluck(midi, long=2.6, bright=0.5, bend=0.0):
        # Karplus-Strong bằng cộng hài: hài càng cao tắt càng nhanh, gảy gần ngựa đàn nên hài lẻ rõ.
        m = int(long * RATE); t = np.arange(m) / RATE; f = tone(midi) * (1 + bend * 0.059 * np.exp(-t / 0.09)); phase = 2 * np.pi * np.cumsum(f) / RATE; out = np.zeros(m)
        for k in range(1, 15):
            if tone(midi) * k > 9000: break
            out += np.sin(k * phase * (1 + 0.00008 * k * k)) * np.sin(np.pi * k * 0.17) / k ** (1.35 - bright * 0.5) * np.exp(-t * (0.9 + 0.55 * k))
        return soft(out, 90)
    def pad(notes, long):
        m = int(long * RATE); t = np.arange(m) / RATE; out = np.zeros(m)
        for midi in notes:
            for cents in (-5, 4): out += sum(np.sin(2 * np.pi * tone(midi + cents / 100) * k * t + rng.uniform(0, 6)) / k ** 2.2 for k in (1, 2, 3))
        edge = int(1.1 * RATE); return out * np.minimum(1, np.minimum(np.arange(m), np.arange(m)[::-1]) / edge) ** 1.5
    chords = [(43, 55, 62, 67), (40, 52, 59, 67), (38, 50, 57, 66 + 1), (45, 57, 64, 69)]  # G, Em, D(sus4), A(sus)
    melody = {0: [(0, 74), (1.5, 76), (2, 79), (3, 76)], 1: [(0, 74), (2, 71), (3, 69)], 2: [(0, 69), (1, 71), (2, 74), (3.5, 71)], 3: [(0, 69), (2, 64)],
              4: [(0, 74), (1, 76), (2, 79), (3, 81)], 5: [(0, 83), (1.5, 81), (2.5, 79)], 6: [(0, 76), (1, 79), (2, 76), (3, 74)], 7: [(0, 74), (2, 69)],
              8: [(0.5, 67), (1.5, 69), (2.5, 71)], 9: [(0, 74), (1, 71), (2, 67)], 10: [(0.5, 69), (1.5, 71), (2.5, 74)], 11: [(0, 76), (2, 74), (3, 71)],
              12: [(0, 79), (1, 76), (2, 74), (3, 71)], 13: [(0, 74), (1.5, 71), (2, 69)], 14: [(0, 67), (1, 69), (2, 71), (3, 69)], 15: [(0, 67)]}
    for bar in range(bars):
        root, *top = chords[(bar // 1) % 4]; at = bar * 4 * beat; add(pad([root + 12, *top], 4 * beat + 2.0), at - 0.6, 0.05); add(pluck(root, 3.2, 0.1), at, 0.55); add(pluck(root, 2.4, 0.1), at + 2.5 * beat, 0.30)
        for k in range(8):  # rải êm
            add(pluck([top[0], top[1], top[2], top[1]][k % 4] + (12 if k in (3, 6) else 0), 1.8, 0.2), at + k * beat / 2 + rng.normal(0, 0.008), 0.13 + 0.03 * (k % 4 == 0))
        for when, midi in melody[bar]: add(pluck(midi, 2.8, 0.55, bend=rng.choice([0, 0, -1])), at + when * beat + rng.normal(0, 0.010), 0.42)
    # Vang nhẹ: vài tiếng dội lệch nhau, cũng theo vòng tròn.
    wet = sum(np.roll(shape(mix, low(2600 - 220 * i, 1)), int(d * RATE)) * g for i, (d, g) in enumerate([(0.083, 0.30), (0.137, 0.26), (0.211, 0.22), (0.307, 0.17), (0.431, 0.13), (0.593, 0.09)]))
    write("nhac-menu", [("lap", level(shape(mix + wet, mul(high(45), low(9000))), 0.11, 0.85), True)], 0.5)


JOBS = {"may": build_engines, "nen": build_ambience, "duong": build_road, "va": build_hits, "nhac": build_music}

if __name__ == "__main__":
    file = OUT / "index.json"
    if file.exists(): index.update(json.loads(file.read_text(encoding="utf-8")))
    for job in [a for a in sys.argv[1:] if a in JOBS] or JOBS: JOBS[job]()
    file.write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8"); print(f"tổng {sum(p.stat().st_size for p in OUT.glob('*')) / 1e6:.2f} MB")
