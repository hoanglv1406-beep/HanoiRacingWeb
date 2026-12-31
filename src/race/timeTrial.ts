import type { Vehicle } from "../vehicle/vehicle";
import { type GhostLap, GhostRecorder } from "./ghost";
import { LapTracker, type LapResult } from "./lapTracker";
import { type LapRecord, loadRecord, saveRecord, type Store } from "./records";
import type { GridSlot, Track } from "./track";

/** Đếm ngược 3-2-1, mỗi số một giây. */
const COUNTDOWN = 3;

export type TrialEvent =
  | { kind: "count"; left: number } | { kind: "go" }
  /** `delta` so với kỷ lục trước đó tại cùng checkpoint, null nếu chưa có kỷ lục. */
  | { kind: "gate"; time: number; delta: number | null }
  | { kind: "lap"; result: LapResult; record: boolean; delta: number | null; /** Vì sao không được làm kỷ lục. */ why: "" | "cut" | "tuned" | "pilot" }
  | { kind: "cut"; seconds: number }
  | { kind: "return"; seconds: number; forced: boolean; spot: GridSlot };

/** Một lượt Tính giờ: đếm ngược, chạy bao nhiêu vòng tùy thích, giữ vòng tốt nhất của xe đó. */
export class TimeTrial {
  readonly tracker: LapTracker;
  best: LapRecord | null;
  last: LapResult | null = null;
  /** Kỷ lục không lưu được vào trình duyệt. */
  unsaved = false;
  readonly events: TrialEvent[] = [];
  /** Tự chạy trong bài thử: vòng vẫn tính nhưng không lập kỷ lục. */
  piloted = false;
  private readonly recorder = new GhostRecorder();
  /** Trong vòng này có lúc nào xe bị chỉnh thông số không. */
  private tuned = false;
  private wait = COUNTDOWN;
  private shown = COUNTDOWN + 1;

  constructor(readonly track: Track, private readonly store: Store, readonly car: string, /** Xe còn đúng thông số gốc không. */ private readonly stock: () => boolean, /** Đường ướt có kỷ lục và bóng mờ riêng. */ readonly wet = false) {
    this.tracker = new LapTracker(track);
    this.best = loadRecord(store, car, track.gates.length, wet);
  }

  /** Chỗ đứng khi xuất phát. */
  get start(): GridSlot { return this.track.grid[0]!; }
  get running(): boolean { return this.wait <= 0; }
  /** Bóng mờ của kỷ lục, chạy từ đầu mỗi vòng. */
  get ghost(): GhostLap | null { return this.running ? this.best?.ghost ?? null : null; }

  /** Chạy lại từ đầu, xe đã được đặt vào chỗ xuất phát. */
  restart(): void {
    this.wait = COUNTDOWN; this.shown = COUNTDOWN + 1; this.last = null; this.events.length = 0; this.piloted = false; this.tuned = false;
    this.tracker.start(this.start.x, this.start.z); this.recorder.restart();
  }

  /** Gọi sau mỗi bước vật lý. */
  step(dt: number, car: Vehicle): void {
    if (!this.running) {
      this.wait -= dt;
      const left = Math.ceil(this.wait - 1e-6);
      if (left < this.shown) { this.shown = left; this.events.push(left > 0 ? { kind: "count", left } : { kind: "go" }); }
      if (left > 0) return;
      this.wait = 0;
      return;
    }
    const { tracker, recorder } = this, { x, z } = car.current.position, v = car.body.linvel();
    this.tuned ||= !this.stock();
    tracker.step(dt, x, z, v.x, v.z, car.heading);
    for (const event of tracker.events) {
      if (event.kind === "gate") this.events.push({ kind: "gate", time: event.time, delta: this.best ? event.time - this.best.splits[event.gate - 1]! : null });
      else if (event.kind === "lap") this.finishLap(event.result);
      else this.events.push(event);
    }
    tracker.events.length = 0;
    recorder.add(tracker.lapClock, car.current);
  }

  /** Người chơi nhấn R. */
  giveUp(): void {
    if (!this.running) return;
    this.tracker.giveUp();
    for (const event of this.tracker.events) if (event.kind === "return") this.events.push(event);
    this.tracker.events.length = 0;
  }

  private finishLap(result: LapResult): void {
    const { best, recorder } = this, why = this.piloted ? "pilot" : !result.clean ? "cut" : this.tuned ? "tuned" : "";
    const record = why === "" && (!best || result.time < best.time);
    this.events.push({ kind: "lap", result, record, delta: best ? result.time - best.time : null, why });
    this.last = result;
    if (record) {
      const now = new Date(), two = (n: number) => String(n).padStart(2, "0");
      this.best = { time: result.time, splits: result.splits, date: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, ghost: recorder.finish(result.time - result.penalty) };
      this.unsaved = !saveRecord(this.store, this.car, this.best, this.wet);
    }
    recorder.restart(); this.tuned = false;
  }
}
