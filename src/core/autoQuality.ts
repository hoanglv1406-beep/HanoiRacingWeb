import type { Quality } from "../view/quality";
import { Bench } from "./bench";

/**
 * Một khung (phần nặng hơn giữa CPU và card đồ họa) tốn dưới chừng này ms thì mức đó còn dư sức.
 * 60 FPS là 16,7 ms; chỗ nặng nhất của vòng đua và lúc trời mưa tốn khoảng 1,6 lần cảnh đo.
 */
export const ROOM = 10;
/** Bỏ chừng này khung đầu của mỗi mức (dịch shader, dựng ảnh bóng), rồi đo từng này ms. */
const WARM = 25, MEASURE_MS = 1000;
const ORDER: readonly Quality[] = ["high", "medium"];

/** Đo nhanh để tự chọn mức đồ họa: chạy cảnh 6 xe ở từng mức, từ cao xuống, dừng ở mức đầu tiên còn dư sức. */
export class Grader {
  readonly ms: Partial<Record<Quality, number>> = {};
  /** Mức đã chọn, null khi còn đang đo. */
  choice: Quality | null = null;
  bench: Bench; private at = 0; private warm = WARM;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly apply: (quality: Quality) => void) { this.bench = new Bench(gl, MEASURE_MS, 0); apply(ORDER[0]!); }

  /** Gọi đầu mỗi khung hình. */
  begin(now: number): void {
    this.bench.begin(now, --this.warm <= 0);
    if (this.bench.stage !== "done") return;
    const quality = ORDER[this.at]!, { ms, sure } = this.bench.load(); this.bench.dispose(); this.ms[quality] = ms;
    // Trình duyệt không cho đo card đồ họa thì không dám chọn mức Cao.
    if (ms <= ROOM && (sure || quality !== "high")) { this.choice = quality; return; }
    this.at += 1; const next = ORDER[this.at];
    if (!next) { this.choice = "low"; return; }
    this.bench = new Bench(this.gl, MEASURE_MS, 0); this.warm = WARM; this.apply(next);
  }
}
