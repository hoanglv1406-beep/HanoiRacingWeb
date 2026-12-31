/** Một khung hình trong bài đo, đơn vị ms. */
export interface BenchFrame {
  /** Từ khung này tới khung kế. */ gap: number;
  /** Game làm việc trên CPU trong khung này. */ cpu: number;
  /** Card đồ họa vẽ khung này, null nếu trình duyệt không cho đo. */ gpu: number | null;
  /** Khung kế bắt đầu trễ bao lâu so với nhịp màn hình: luồng chính đang kẹt việc khác. */ late: number;
}
export type Blame = "game" | "machine" | "unsure";
export interface BenchResult {
  seconds: number; fps: number; low1: number; worst: number; calls: number; triangles: number; cpu: number; gpu: number | null;
  /** Số khung khựng theo nguyên nhân. */ slow: Record<Blame, number>;
  /** Khung khựng mỗi phút lúc màn hình đứng yên, game không làm gì. */ idleSlow: number;
}

const middle = (values: number[]): number => { const sorted = [...values].sort((a, b) => a - b); return sorted[sorted.length >> 1] ?? 0; };
const mean = (values: number[]): number => values.reduce((sum, v) => sum + v, 0) / Math.max(values.length, 1);

/** Khung khựng: dài hơn hẳn nhịp thường, lệch ít nhất 5 ms nên mắt nhận ra được. */
export const slowLimit = (usual: number): number => Math.max(usual * 1.6, usual + 5);

/**
 * Khung khựng do ai: phần thời gian dư ra so với nhịp thường mà CPU hoặc GPU của game cũng dư ra ít nhất một nửa thì do game.
 * Game làm nhanh như mọi khi mà khung vẫn tới muộn thì do máy bận việc khác. Luồng chính kẹt ngoài phần game đo được
 * (dọn rác, tiện ích trình duyệt) thì không kết luận.
 */
export function blame(frame: BenchFrame, previous: BenchFrame | undefined, usual: { gap: number; cpu: number; gpu: number }): Blame {
  const extra = (frame.gap - usual.gap) / 2, gpu = Math.max(frame.gpu ?? 0, previous?.gpu ?? 0);
  if (frame.cpu - usual.cpu >= extra || gpu - usual.gpu >= extra) return "game";
  return frame.late >= extra || frame.gpu === null ? "unsure" : "machine";
}

export function summarize(frames: BenchFrame[], idle: number[], peak: { calls: number; triangles: number }): BenchResult {
  const gaps = frames.map(({ gap }) => gap), gpus = frames.flatMap(({ gpu }) => gpu ?? []), usual = { gap: middle(gaps), cpu: middle(frames.map(({ cpu }) => cpu)), gpu: middle(gpus) };
  const slow = { game: 0, machine: 0, unsure: 0 }, limit = slowLimit(usual.gap), total = gaps.reduce((a, b) => a + b, 0);
  frames.forEach((frame, i) => { if (frame.gap > limit) slow[blame(frame, frames[i - 1], usual)] += 1; });
  const worst = [...gaps].sort((a, b) => b - a), idleLimit = slowLimit(middle(idle)), idleTotal = idle.reduce((a, b) => a + b, 0);
  return {
    seconds: total / 1000, fps: 1000 / mean(gaps), low1: 1000 / mean(worst.slice(0, Math.ceil(worst.length / 100))), worst: worst[0] ?? 0, ...peak,
    cpu: mean(frames.map(({ cpu }) => cpu)), gpu: gpus.length ? mean(gpus) : null, slow, idleSlow: idleTotal ? idle.filter((gap) => gap > idleLimit).length / (idleTotal / 60000) : 0,
  };
}

/** Câu kết luận cho người chơi. */
export function verdictText({ slow, idleSlow, seconds }: BenchResult): string {
  const total = slow.game + slow.machine + slow.unsure, noisy = idleSlow >= 20 ? " Lúc màn hình đứng yên máy cũng khựng, nên có chương trình khác đang chiếm máy: đóng bớt rồi đo lại." : "";
  if (total === 0) return `Chạy đều, không có khung khựng nào.${noisy}`;
  const [who] = ([["do game", slow.game], ["do máy bận việc khác", slow.machine], ["chưa rõ do đâu", slow.unsure]] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
  // Dưới 9 khung mỗi phút: có thật nhưng không đáng để hạ đồ họa.
  if (total / seconds < 0.15 && !noisy) return `Gần như không khựng: ${total} khung lẻ trong cả bài đo, phần lớn ${who}.`;
  if (slow.game > total / 2) return `Khựng chủ yếu do game nặng quá sức máy: hạ một mức đồ họa.${noisy}`;
  if (slow.machine > total / 2) return `Khựng chủ yếu do máy bận việc khác, game vẫn làm xong đúng nhịp: đóng bớt trình duyệt, phần mềm nền.${noisy}`;
  return `Khựng do nhiều nguyên nhân lẫn lộn, chưa kết luận được.${noisy}`;
}

const RACE_MS = 60000, IDLE_MS = 6000, SETTLE_MS = 500;

/** Bài đo trong game: 60 giây đua thật, rồi 6 giây không vẽ gì để biết riêng máy có đang bận không. */
export class Bench {
  stage: "waiting" | "racing" | "idle" | "done" = "waiting";
  private readonly frames: BenchFrame[] = []; private readonly idle: number[] = [];
  private readonly timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly pending: { query: WebGLQuery; frame: BenchFrame }[] = [];
  private current: BenchFrame | null = null; private last = 0; private begun = 0; private stageAt = 0; private calls = 0; private triangles = 0;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly raceMs = RACE_MS, private readonly idleMs = IDLE_MS) { this.timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as typeof this.timer; }

  /** Giây còn lại của phần đang chạy. */
  left(now: number): number { return Math.max(0, Math.ceil(((this.stage === "idle" ? this.idleMs : this.raceMs) - (now - this.stageAt)) / 1000)); }

  /** Đầu mỗi khung hình. `running`: cuộc đua đã bắt đầu. */
  begin(now: number, running: boolean): void {
    const gap = now - this.last; this.last = now; this.begun = performance.now();
    if (this.stage === "waiting") { if (running) { this.stage = "racing"; this.stageAt = now; } return; }
    if (this.current) { this.current.gap = gap; this.current.late = Math.max(0, this.begun - now); this.frames.push(this.current); this.current = null; }
    else if (this.stage === "idle" && now - this.stageAt > SETTLE_MS) this.idle.push(gap);
    if (this.stage === "racing" && now - this.stageAt >= this.raceMs) { this.stage = "idle"; this.stageAt = now; }
    else if (this.stage === "idle") { this.collect(); if (now - this.stageAt >= this.idleMs) this.stage = "done"; }
    if (this.stage === "racing") this.current = { gap: 0, cpu: 0, gpu: null, late: 0 };
  }

  /** Vẽ khung hình và đo thời gian card đồ họa thật sự làm. */
  draw(work: () => void): void {
    const { gl, timer, current } = this, query = current && timer ? gl.createQuery() : null;
    if (!query || !timer || !current) { work(); return; }
    gl.beginQuery(timer.TIME_ELAPSED_EXT, query); work(); gl.endQuery(timer.TIME_ELAPSED_EXT); this.pending.push({ query, frame: current }); this.collect();
  }

  end(calls: number, triangles: number): void {
    if (!this.current) return;
    this.current.cpu = performance.now() - this.begun; this.calls = Math.max(this.calls, calls); this.triangles = Math.max(this.triangles, triangles);
  }

  private collect(): void {
    const { gl, timer } = this;
    while (this.pending.length && gl.getQueryParameter(this.pending[0]!.query, gl.QUERY_RESULT_AVAILABLE)) {
      const { query, frame } = this.pending.shift()!; if (!gl.getParameter(timer!.GPU_DISJOINT_EXT)) frame.gpu = (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6; gl.deleteQuery(query);
    }
  }

  result(): BenchResult { this.dispose(); return summarize(this.frames, this.idle, { calls: this.calls, triangles: this.triangles }); }
  /** Việc phải làm trong một khung thường gặp: 80% số khung nhẹ hơn mức này. `sure`: có số đo của card đồ họa. */
  load(): { ms: number; sure: boolean } {
    const at = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length * 0.8)] ?? 0, gpus = this.frames.flatMap(({ gpu }) => gpu ?? []);
    return { ms: Math.max(at(this.frames.map(({ cpu }) => cpu)), at(gpus)), sure: gpus.length > 10 };
  }
  dispose(): void { for (const { query } of this.pending) this.gl.deleteQuery(query); this.pending.length = 0; }
}
