import type { CarSpec } from "../vehicle/carSpec";
import type { Track } from "./track";

/** Số điểm trên vòng, cách nhau xấp xỉ 1 m. Chia hết cho 64 để nắn đường từ thô tới mịn. */
const COUNT = 1728, COARSE = 64;
/** Thân xe cách bó vỉa hoặc rào ít nhất chừng này (m). */
const MARGIN = 0.75;
/** Mép đường lấy chỗ hẹp nhất trong khoảng này (m), để không lách vào hốc nhỏ. */
const PINCH = 4;
/** Phía trong cua gắt không đi sâu quá phần này của bán kính, kẻo các pháp tuyến cắt nhau. */
const DEEPEST = 0.7;
/** Đo độ cong trên cung dài hai lần chừng này (điểm). */
const SPAN = 5;

/** Tâm xe chạy làn trái và tâm xe chạy làn phải cách nhau ít nhất hai lần chừng này (m), chỗ đường đủ rộng. */
const APART = 1.25;

const G = 9.81;
/** Sức của xe khi chạy hết mức (m/s²): ôm cua và phanh. Khớp với số đo trong tests/cars.test.ts. */
export const limits = (spec: CarSpec, surface = 1) => ({ grip: G * surface * Math.min(spec.frontGrip, spec.rearGrip), brake: 0.94 * G * surface * spec.traction });
export interface Pace { /** Gia tốc ngang và gia tốc phanh dám dùng (m/s²), tốc độ trần (m/s). */ grip: number; brake: number; top: number }

/** Phần sức phanh còn dùng được khi đã dùng `used` (0..1) sức bám để ôm cua. Phanh làm nhẹ đuôi nên phải chừa nhiều hơn vòng tròn ma sát lý thuyết. */
export const trail = (used: number): number => 1 - Math.min(Math.max(used, 0), 0.97) ** 1.5;

/** 1/bán kính của đường tròn qua ba điểm, dương khi rẽ trái. */
export function curvature(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number {
  // Trục z hướng nam nên dấu ngược với hình học quen thuộc: rẽ trái là quay ngược kim đồng hồ khi nhìn từ trên xuống.
  const cross = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
  return 2 * cross / (Math.hypot(bx - ax, bz - az) * Math.hypot(cx - bx, cz - bz) * Math.hypot(cx - ax, cz - az) || 1);
}

/**
 * Đường chạy nhanh nhất của một loại xe quanh hồ: vào cua từ phía ngoài, áp sát phía trong, thoát ra ngoài.
 * Tính một lần từ hình học đường đua và bề ngang xe. `side` là độ lệch so với tim đường (m), dương là bên trái.
 */
export class RacingLine {
  readonly side = new Float64Array(COUNT);
  /** Độ cong của đường chạy (1/m), dương là rẽ trái. */
  readonly curve = new Float64Array(COUNT);
  /** Tốc độ cao nhất xe chịu được tại từng điểm (m/s), đã tính quãng phanh trước cua. */
  readonly speed: Float32Array;
  /** Khoảng tâm xe được phép đi, tính từ tim đường. */
  readonly low = new Float64Array(COUNT);
  readonly high = new Float64Array(COUNT);
  /** Độ cong của tim đường. */
  readonly middle = new Float64Array(COUNT);
  private readonly step: number;
  private readonly x = new Float64Array(COUNT);
  private readonly z = new Float64Array(COUNT);

  private readonly beside = new Map<number, RacingLine>();

  /** `half`: 0 là được dùng cả đường; 1 chỉ dùng nửa trái, -1 chỉ dùng nửa phải (để hai xe chạy song song qua cua mà không giẫm chân nhau). */
  constructor(readonly track: Track, readonly spec: CarSpec, half: 0 | 1 | -1 = 0, /** Độ bám của mặt đường, xem Vehicle.surface. */ readonly surface = 1) {
    this.step = track.length / COUNT;
    this.measure();
    if (half !== 0) for (let i = 0; i < COUNT; i += 1) {
      const middle = (this.low[i]! + this.high[i]!) / 2;
      if (half > 0) this.low[i] = Math.min(middle + APART, this.high[i]!); else this.high[i] = Math.max(middle - APART, this.low[i]!);
    }
    this.straighten();
    for (let i = 0; i < COUNT; i += 1) this.curve[i] = this.bend(i, SPAN, this.x, this.z);
    this.speed = this.profile({ ...limits(spec, surface), top: 90 });
  }

  /** Đường chạy tốt nhất khi chỉ còn nửa trái (1) hoặc nửa phải (-1) của đường. Tính một lần rồi giữ lại. */
  lane(half: 1 | -1): RacingLine {
    let lane = this.beside.get(half);
    if (!lane) this.beside.set(half, lane = new RacingLine(this.track, this.spec, half, this.surface));
    return lane;
  }

  /** Giá trị của một bảng tại mét thứ s. */
  at(table: ArrayLike<number>, s: number): number {
    const t = this.track.wrap(s) / this.step, i = Math.floor(t), f = t - i;
    return table[i % COUNT]! * (1 - f) + table[(i + 1) % COUNT]! * f;
  }

  /** Bảng tốc độ cho một người lái: dám bám bao nhiêu trong cua, dám phanh muộn tới đâu. */
  profile({ grip, brake, top }: Pace): Float32Array {
    const speed = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i += 1) speed[i] = Math.min(top, Math.sqrt(grip / Math.max(Math.abs(this.curve[i]!), 1e-5)));
    for (let i = 2 * COUNT; i > 0; i -= 1) {
      const next = speed[i % COUNT]!, k = (i - 1) % COUNT;
      // Vừa phanh vừa ôm cua thì phần bám dành cho phanh ít đi.
      const used = Math.min(next * next * Math.abs(this.curve[k]!) / grip, 0.97);
      speed[k] = Math.min(speed[k]!, Math.sqrt(next * next + 2 * brake * trail(used) * this.step));
    }
    return speed;
  }

  private measure(): void {
    const { track, step, spec } = this, half = spec.shape.halfWidth + MARGIN, cx = new Float64Array(COUNT), cz = new Float64Array(COUNT);
    for (let i = 0; i < COUNT; i += 1) [cx[i], , cz[i]] = track.point(i * step, 0) as [number, number, number];
    for (let i = 0; i < COUNT; i += 1) {
      const bend = this.middle[i] = this.bend(i, 8, cx, cz), around = Math.round(i * step);
      let left = Infinity, right = Infinity;
      for (let k = -PINCH; k <= PINCH; k += 1) { left = Math.min(left, track.left[track.wrap(around + k)]!); right = Math.min(right, track.right[track.wrap(around + k)]!); }
      if (bend > 0.01) left = Math.min(left, DEEPEST / bend); if (bend < -0.01) right = Math.min(right, -DEEPEST / bend);
      this.high[i] = Math.max(left - half, 0); this.low[i] = -Math.max(right - half, 0);
    }
  }

  private bend(i: number, span: number, x: Float64Array, z: Float64Array): number {
    const a = (i - span + COUNT) % COUNT, c = (i + span) % COUNT;
    return curvature(x[a]!, z[a]!, x[i]!, z[i]!, x[c]!, z[c]!);
  }

  private put(i: number, side: number): void {
    this.side[i] = Math.min(Math.max(side, this.low[i]!), this.high[i]!);
    const [x, , z] = this.track.point(i * this.step, this.side[i]!);
    this.x[i] = x; this.z[i] = z;
  }

  /** Dịch điểm i để độ cong tại đó bằng `target`: bài toán gần như tuyến tính nên một bước Newton là đủ. */
  private bendTo(prev: number, i: number, next: number, target: number): void {
    const { x, z } = this, now = curvature(x[prev]!, z[prev]!, x[i]!, z[i]!, x[next]!, z[next]!), side = this.side[i]!;
    const [px, , pz] = this.track.point(i * this.step, side + 0.05);
    const slope = (curvature(x[prev]!, z[prev]!, px, pz, x[next]!, z[next]!) - now) / 0.05;
    if (Math.abs(slope) > 1e-9) this.put(i, side + Math.max(-3, Math.min(3, (target - now) / slope)));
  }

  /** Làm cho độ cong thay đổi đều nhất có thể: trước ở các điểm cách xa, rồi thêm dần điểm ở giữa (thuật toán K1999). */
  private straighten(): void {
    for (let i = 0; i < COUNT; i += 1) this.put(i, 0);
    const { x, z } = this, bend = (a: number, b: number, c: number) => curvature(x[a]!, z[a]!, x[b]!, z[b]!, x[c]!, z[c]!);
    for (let gap = COARSE; gap >= 1; gap = gap >> 1) {
      const at = (i: number) => (i + COUNT) % COUNT;
      for (let round = Math.round(60 * Math.sqrt(gap)); round > 0; round -= 1) {
        for (let i = 0; i < COUNT; i += gap) {
          const a = at(i - 2 * gap), b = at(i - gap), c = at(i + gap), d = at(i + 2 * gap);
          const before = Math.hypot(x[i]! - x[b]!, z[i]! - z[b]!), after = Math.hypot(x[i]! - x[c]!, z[i]! - z[c]!);
          this.bendTo(b, i, c, (after * bend(a, b, i) + before * bend(i, c, d)) / (before + after));
        }
      }
      if (gap === 1) return;
      const half = gap / 2;
      for (let i = 0; i < COUNT; i += gap) {
        const a = at(i - gap), c = at(i + gap), d = at(i + 2 * gap), target = (bend(a, i, c) + bend(i, c, d)) / 2;
        for (let k = 1; k < gap; k += 1) this.put(at(i + k), this.side[i]! + (this.side[c]! - this.side[i]!) * k / gap);
        this.bendTo(i, at(i + half), c, target);
      }
    }
  }
}
