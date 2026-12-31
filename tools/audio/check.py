"""Đo file đã nén trong public/sound: chỗ nối vòng lặp có gãy không, đỉnh có vỡ không, độ to có đều không. Thoát mã 1 nếu có lỗi.
Chạy: .venv/Scripts/python tools/audio/check.py. Chỉ đo được bằng số; hay dở vẫn phải có người nghe (/nghe-thu.html)."""
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

OUT = Path(__file__).resolve().parents[2] / "public" / "sound"
bad = 0; total = 0
for name, sheet in json.loads((OUT / "index.json").read_text(encoding="utf-8")).items():
    path = OUT / sheet["file"]; total += path.stat().st_size; x, rate = sf.read(path)
    for key, p in sheet["parts"].items():
        a, n = int(round(p["at"] * rate)), int(round(p["long"] * rate)); y = x[a:a + n]; notes = []; size = np.sqrt(np.mean(y ** 2)); top = np.abs(y).max()
        if p.get("loop"):
            # Nhạc mở đầu bằng một nốt gảy nên không so độ to hai đầu. Bước nhảy và độ gãy ở chỗ nối so với bước nhảy thường gặp trong chính đoạn đó.
            step = np.abs(np.diff(y, 2)); seam = np.concatenate([y[-3:], y[:3]]); ratio = np.abs(np.diff(seam, 2)).max() / np.percentile(step, 99.9)
            if ratio > 1.3: notes.append(f"chỗ nối gãy {ratio:.1f}")
            k = int(0.05 * rate); ends = np.sqrt(np.mean(y[-k:] ** 2)) / max(np.sqrt(np.mean(y[:k] ** 2)), 1e-6)
            if name != "nhac-menu" and not 0.4 < ends < 2.5: notes.append(f"đầu và cuối to nhỏ khác nhau {ends:.2f}")
        if top > 0.99: notes.append(f"chạm trần {top:.2f}")
        if abs(y.mean()) > 0.01: notes.append("lệch một chiều")
        if len(y) < n: notes.append("thiếu mẫu")
        bad += len(notes); print(f"{name:13} {key:9} {n / rate:6.2f}s  độ to {20 * np.log10(size):6.1f} dB  đỉnh {top:.2f}  {'; '.join(notes) or 'đạt'}")
print(f"tổng {total / 1e6:.2f} MB, {bad} lỗi"); sys.exit(1 if bad or total > 10e6 else 0)
