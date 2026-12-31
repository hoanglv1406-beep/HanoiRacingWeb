/** Phần việc của một khung hình, để biết khung hình chậm là do đâu. */
export const PARTS = ["physics", "ground", "audio", "effects", "view", "hud", "stream", "render"] as const;
type Part = (typeof PARTS)[number];

/** Ghi mỗi khung hình tốn bao lâu ở từng phần. Chỉ ghi khi bài đo bật lên, lúc chơi thì gần như không tốn gì. */
export class FrameLog {
  private rows: number[][] | null = null;
  private readonly now = new Float64Array(PARTS.length);
  private last = 0;

  start(): void { this.rows = []; }
  /** Trả về các hàng [khoảng cách tới khung hình trước, ms từng phần...]. */
  stop(): number[][] { const rows = this.rows ?? []; this.rows = null; return rows; }

  /** Chạy một phần việc và cộng thời gian của nó vào khung hình này. */
  time(part: Part, work: () => void): void {
    if (!this.rows) { work(); return; }
    const begin = performance.now();
    work();
    this.now[PARTS.indexOf(part)]! += performance.now() - begin;
  }

  /** Gọi ở đầu mỗi khung hình với mốc thời gian của requestAnimationFrame. */
  frame(at: number): void {
    if (this.rows && this.last) this.rows.push([at - this.last, ...this.now]);
    this.last = at; this.now.fill(0);
  }
}
