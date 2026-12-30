import type { GridSlot, Spot, Track } from "./track";

/** Tâm xe vượt mép đường quá chừng này (m) là đã ra khỏi đường: hơn nửa xe nằm trên vỉa hè. */
const OFF_MARGIN = 0.6;
/** Chạy trên vỉa hè tiến được từng này mét (cộng dồn trong một vòng) là cắt vỉa hè. */
const CUT_METRES = 6;
/** Ra khỏi đường mà tiến quá xa, ở ngoài quá lâu, hoặc đi quá sâu thì bị đưa về checkpoint cuối. */
const PULL_METRES = 30, PULL_SECONDS = 4, PULL_SIDE = 8;
/** Giây phạt. */
export const CUT_FINE = 3, RESET_FINE = 2;
/** Chạy ngược nhanh hơn chừng này (m/s) và lâu hơn chừng này (giây) thì cảnh báo. */
const WRONG_SPEED = 2, WRONG_AFTER = 0.6;

export interface LapResult {
  lap: number;
  /** Thời gian vòng, đã cộng phạt. */
  time: number; penalty: number;
  /** false nếu đã cắt vỉa hè: vòng vẫn tính nhưng không được làm kỷ lục. */
  clean: boolean;
  /** Thời gian tại từng checkpoint, đã cộng phạt. Phần tử cuối là vạch đích. */
  splits: number[];
}
export type RaceEvent =
  | { kind: "gate"; gate: number; time: number }
  | { kind: "lap"; result: LapResult }
  | { kind: "cut"; seconds: number }
  /** Xe phải được đặt lại ở `spot`: người chơi nhấn R, hoặc trọng tài kéo về vì đi tắt. */
  | { kind: "return"; seconds: number; forced: boolean; spot: GridSlot };

/**
 * Trọng tài của một xe: đếm vòng, checkpoint, bắt đi tắt và đi ngược. Không biết gì về hình ảnh, dùng được cho cả xe AI.
 *
 * Mọi thứ dựa trên `travel`, số mét đã tiến theo tim đường kể từ vạch xuất phát của vòng này. Vị trí chỉ được dò quanh chỗ
 * vừa đứng nên không thể nhảy cóc; lùi thì `travel` giảm lại đúng bấy nhiêu, nên lùi qua vạch rồi tiến lại không được gì.
 */
export class LapTracker {
  /** Vòng đang chạy, bắt đầu từ 1. */
  lap = 1;
  travel = 0;
  /** Checkpoint kế tiếp; bằng số checkpoint nghĩa là vạch đích. */
  next = 1;
  /** Đang chạy ngược chiều, đang ở ngoài đường. */
  wrongWay = false;
  offRoad = false;
  clean = true;
  readonly spot: Spot = { s: 0, side: 0 };
  /** Nơi dùng đọc rồi tự xóa. */
  readonly events: RaceEvent[] = [];
  private clock = 0;
  private lapStart = 0;
  private penalty = 0;
  private splits: number[] = [];
  private cut = 0;
  /** Đã phạt cắt vỉa hè trong lần ra ngoài này chưa. */
  private fined = false;
  private offMetres = 0;
  private offSeconds = 0;
  private wrongSeconds = 0;
  private readonly probe: Spot = { s: 0, side: 0 };

  /**
   * @param pick chọn chỗ đặt lại xe quanh mét thứ `s`, không vượt lên trước nó. Mặc định là giữa đường; cuộc đua nhiều xe thì tránh xe khác.
   * @param fine giây phạt mỗi lần đặt lại. Đua với xe khác thì mất chỗ đã là phạt.
   */
  constructor(readonly track: Track, private readonly pick: (s: number) => Spot = (s) => ({ s, side: 0 }), private readonly fine = RESET_FINE) {}

  /** Đồng hồ chạy từ lúc xuất phát, chưa kể phạt. */
  get raceTime(): number { return this.clock; }
  /** Thời gian vòng này, có và không kể phạt. */
  get lapTime(): number { return this.clock - this.lapStart + this.penalty; }
  get lapClock(): number { return this.clock - this.lapStart; }
  /** Giây phạt đang mang trong vòng này. */
  get fines(): number { return this.penalty; }

  /** Vào cuộc đua mới, xe đang đứng ở (x, z) sau vạch xuất phát. */
  start(x: number, z: number): void {
    this.track.locate(x, z, null, this.spot);
    this.lap = 1; this.clock = 0; this.events.length = 0;
    this.newLap(0);
    this.travel = this.track.gap(this.spot.s, 0);
    this.clearOff(); this.wrongSeconds = 0; this.wrongWay = false;
  }

  /** Gọi sau mỗi bước vật lý với vị trí, vận tốc và hướng mũi xe. */
  step(dt: number, x: number, z: number, vx: number, vz: number, heading: number): void {
    const { track, spot, probe } = this;
    this.clock += dt;
    track.locate(x, z, spot.s, probe);
    const before = this.travel, moved = track.gap(probe.s, spot.s), wasOff = this.offRoad;
    spot.s = probe.s; spot.side = probe.side; this.travel += moved;

    this.watchDirection(dt, vx, vz, heading);
    const beyond = Math.abs(spot.side) - track.edge(spot);
    this.offRoad = beyond > OFF_MARGIN;
    if (this.offRoad && this.watchOffRoad(dt, moved, beyond)) return;
    if (!this.offRoad) {
      if (wasOff) this.clearOff();
      this.passGates(dt, before);
    }
  }

  /** Người chơi nhấn R. */
  giveUp(): void { this.sendBack(false); }

  /** Xe bị đặt sang mét thứ `s` gần đó (gỡ kẹt), quãng đường đã đi tính theo. */
  relocate({ s, side }: Spot): GridSlot {
    this.travel += this.track.gap(s, this.spot.s); this.spot.s = s; this.spot.side = side;
    this.clearOff(); this.wrongSeconds = 0; this.wrongWay = false;
    return this.track.slot(s, side);
  }

  private watchDirection(dt: number, vx: number, vz: number, heading: number): void {
    const [dx, dz] = this.track.direction(Math.round(this.spot.s)), along = vx * dx + vz * dz, facing = Math.sin(heading) * dx + Math.cos(heading) * dz;
    // Lùi một đoạn ngắn để gỡ kẹt thì mũi xe vẫn đúng chiều: chỉ nhắc khi quay đầu, hoặc khi lùi mãi.
    if (along < -WRONG_SPEED) this.wrongSeconds += facing < 0 ? dt : dt * 0.3;
    else if (along > 0.5 || facing > 0) this.wrongSeconds = 0;
    this.wrongWay = this.wrongSeconds > WRONG_AFTER;
  }

  /** Trả về true nếu xe bị kéo về. */
  private watchOffRoad(dt: number, moved: number, beyond: number): boolean {
    this.offSeconds += dt; this.offMetres += moved;
    if (!this.fined) {
      this.cut += Math.max(moved, 0);
      if (this.cut >= CUT_METRES) {
        this.fined = true; this.cut = 0; this.clean = false; this.penalty += CUT_FINE;
        this.events.push({ kind: "cut", seconds: CUT_FINE });
      }
    }
    if (this.offMetres < PULL_METRES && this.offSeconds < PULL_SECONDS && beyond < PULL_SIDE) return false;
    this.sendBack(true);
    return true;
  }

  private passGates(dt: number, before: number): void {
    const { track } = this, { gates } = track;
    while (true) {
      const target = this.next < gates.length ? gates[this.next]! : track.length;
      if (this.travel < target) return;
      // Thời điểm chạm vạch nằm giữa hai bước vật lý.
      const part = before < target ? (target - before) / (this.travel - before) : 1, at = this.clock - dt * (1 - part), time = at - this.lapStart + this.penalty;
      this.splits.push(time);
      if (this.next < gates.length) { this.events.push({ kind: "gate", gate: this.next, time }); this.next += 1; continue; }
      this.events.push({ kind: "lap", result: { lap: this.lap, time, penalty: this.penalty, clean: this.clean, splits: this.splits } });
      this.lap += 1; this.travel -= track.length;
      this.newLap(at);
      return;
    }
  }

  private newLap(at: number): void { this.lapStart = at; this.penalty = 0; this.clean = true; this.next = 1; this.cut = 0; this.splits = []; }
  private clearOff(): void { this.fined = false; this.offMetres = 0; this.offSeconds = 0; this.offRoad = false; }

  /** Về giữa đường ở checkpoint đã qua gần nhất. Chỗ đó không bao giờ ở phía trước chỗ xa nhất đã tới, nên không lợi được gì. */
  private sendBack(forced: boolean): void {
    const gate = this.track.gates[this.next - 1]!, { s, side } = this.pick(gate);
    this.penalty += this.fine; this.travel = gate + Math.min(this.track.gap(s, gate), 0);
    this.spot.s = s; this.spot.side = side;
    this.clearOff(); this.wrongSeconds = 0; this.wrongWay = false;
    this.events.push({ kind: "return", seconds: this.fine, forced, spot: this.track.slot(s, side) });
  }
}
