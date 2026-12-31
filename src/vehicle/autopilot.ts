import type { CarSpec } from "./carSpec";
import type { Vehicle, Controls } from "./vehicle";

/** Mỗi điểm: x, y, z, khoảng trống bên trái, bên phải. Cách đều 1 m, khép kín. */
export interface RaceLoop {
  length: number; points: [number, number, number, number, number][];
  /** Tuyến đi qua những cạnh nào của roads.json, từ mét `start` tới mét `end`. */
  sections: { start: number; end: number; edge: number; name: string }[];
}

export interface PilotOptions { /** Gia tốc ngang và phanh chấp nhận (m/s²), tốc độ trần (m/s). */ grip: number; brake: number; top: number }

/** Mức chạy vừa sức từng xe: ôm cua khoảng ba phần tư độ bám của bánh trước, phanh khoảng sáu phần mười độ bám dọc. */
export const pilotFor = (spec: CarSpec, surface = 1): Partial<PilotOptions> => ({ grip: 7.65 * spec.frontGrip * surface, brake: 5.8 * spec.traction * surface });

/** Tự lái theo tuyến đua: ngắm một điểm phía trước, giữ tốc độ vừa với độ cong. */
export class Autopilot {
  s = 0;
  /** Quãng đường đã đi theo tuyến, tính cả số vòng. */
  travelled = 0;
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private readonly speeds: Float32Array;

  constructor(private readonly loop: RaceLoop, options: Partial<PilotOptions> = {}) {
    const { grip, brake, top } = { grip: 7.5, brake: 7, top: 38, ...options };
    const n = loop.length, at = (i: number) => loop.points[(i + n) % n]!;
    this.speeds = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      // Bán kính đường tròn qua ba điểm cách nhau 6 m.
      const [ax, , az] = at(i - 6), [bx, , bz] = at(i), [cx, , cz] = at(i + 6);
      const cross = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
      const curvature = 2 * cross / (Math.hypot(bx - ax, bz - az) * Math.hypot(cx - bx, cz - bz) * Math.hypot(cx - ax, cz - az));
      this.speeds[i] = Math.min(top, Math.sqrt(grip / Math.max(curvature, 1e-6)));
    }
    // Đi ngược hai vòng để kịp phanh trước mỗi khúc cua.
    for (let i = 2 * n; i > 0; i -= 1) {
      this.speeds[(i - 1) % n] = Math.min(this.speeds[(i - 1) % n]!, Math.sqrt(this.speeds[i % n]! ** 2 + 2 * brake));
    }
  }

  /** Tìm lại điểm gần nhất trên toàn tuyến. */
  start(x: number, z: number): void {
    const d = ([px, , pz]: number[]) => (px! - x) ** 2 + (pz! - z) ** 2;
    this.s = this.loop.points.reduce((best, p, i) => (d(p) < d(this.loop.points[best]!) ? i : best), 0);
    this.travelled = 0;
  }

  /** Lệch ngang so với tim tuyến (m) ở lần cập nhật gần nhất. */
  offset = 0;

  update(car: Vehicle): Controls {
    const { points, length } = this.loop, { x, z } = car.current.position;
    let best = Infinity, ahead = 0;
    for (let k = -4; k <= 12; k += 1) {
      const [px, , pz] = points[(this.s + k + length) % length]!, d = Math.hypot(px - x, pz - z);
      if (d < best) { best = d; ahead = k; }
    }
    this.s = (this.s + ahead + length) % length;
    this.travelled += ahead;
    this.offset = best;

    const speed = Math.max(car.velocity.z, 0);
    const [tx, , tz] = points[(this.s + Math.round(5 + speed * 0.42)) % length]!;
    const heading = car.heading, dx = tx - x, dz = tz - z;
    let angle = Math.atan2(dx, dz) - heading;
    angle = Math.atan2(Math.sin(angle), Math.cos(angle));
    const wheel = Math.atan2(2 * (car.spec.frontAxle + car.spec.rearAxle) * Math.sin(angle), Math.hypot(dx, dz));
    // Đổi góc bánh cần có thành mức đánh lái -1..1, bù thêm góc trượt của lốp.
    this.controls.steer = Math.min(Math.max(wheel * 1.25 / car.steerRange, -1), 1);

    const wanted = this.speeds[(this.s + Math.round(speed * 0.12)) % length]!;
    this.controls.throttle = Math.min(Math.max((wanted - speed) * 0.5, 0), 1);
    this.controls.brake = Math.min(Math.max((speed - wanted - 0.5) * 0.35, 0), 1);
    return this.controls;
  }
}
