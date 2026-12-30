import type { RaceLoop } from "../vehicle/autopilot";
import type { RoadGraph } from "../world/mapData";

export type Point3 = [x: number, y: number, z: number];
export interface GridSlot { x: number; y: number; z: number; heading: number }
/** Hàng rào chặn một miệng ngã rẽ. `side` 1 là bên trái đường đua, -1 là bên phải. */
export interface Barrier { side: 1 | -1; from: number; to: number; points: Point3[] }
/** Vị trí trên tuyến: `s` là mét thứ mấy, `side` là lệch ngang so với tim đường (dương là bên trái). */
export interface Spot { s: number; side: number }

/** Khoảng trống lớn hơn bề rộng quen thuộc chừng này (m) là miệng ngã rẽ, bên trong nó mép đường nới ra ít nhất OPEN_DEPTH. */
const OPEN_FROM = 1.2, OPEN_DEPTH = 5;
/** So với mép đường trong khoảng này (m) về hai phía. */
const BASE_REACH = 35;
/** Hai miệng cách nhau ít hơn chừng này là một, ví dụ có đảo nhỏ ở giữa. */
const MERGE = 6;
/** Rào lấn lên vỉa hè hai đầu để không còn khe lọt. */
const OVERLAP = 1.5;
/** Khoảng cách giữa hai checkpoint (m), xấp xỉ. */
const GATE_SPACING = 125;
/** Rào ở phía ngoài cua lùi ra chừng này (m) ở giữa miệng, nếu miệng dài hơn BULGE_FROM. Vẫn là lòng đường thật. */
const BULGE = 2.5, BULGE_FROM = 20;
/** Hàng xuất phát: xe đầu cách vạch, khoảng cách giữa hai xe kề nhau theo chiều dọc, lệch tim đường. */
const GRID_FIRST = 7, GRID_STEP = 5.5, GRID_SIDE = 2.6;
export const GRID_SIZE = 6;

const wrap = (value: number, length: number) => ((value % length) + length) % length;

/** Hai đường gấp khúc có cắt nhau trên mặt bằng không. */
export function crosses(a: readonly Point3[], b: readonly Point3[]): boolean {
  const turn = (p: Point3, q: Point3, r: Point3) => Math.sign((q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0]));
  for (let i = 0; i + 1 < a.length; i += 1) for (let k = 0; k + 1 < b.length; k += 1) {
    const [p, q, r, s] = [a[i]!, a[i + 1]!, b[k]!, b[k + 1]!];
    if (turn(p, q, r) !== turn(p, q, s) && turn(r, s, p) !== turn(r, s, q)) return true;
  }
  return false;
}

/** Hình học của đường đua: mép đường, hàng rào, checkpoint, chỗ xuất phát. Chỉ tính từ race_loop.json và roads.json. */
export class Track {
  readonly length: number;
  /** Mép đường đua tính từ tim đường. Ở miệng ngã rẽ thì mép là hàng rào. */
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly barriers: Barrier[] = [];
  /** Vị trí các checkpoint, phần tử đầu là vạch xuất phát/đích. */
  readonly gates: number[];
  readonly grid: GridSlot[];
  private readonly points: RaceLoop["points"];
  /** Hướng đường tại từng mét, làm mượt trên 8 m. */
  private readonly dirX: Float64Array;
  private readonly dirZ: Float64Array;
  /** Mọi con đường không thuộc tuyến đua. */
  private readonly streets: RoadGraph["edges"];

  constructor(loop: RaceLoop, roads: RoadGraph) {
    this.points = loop.points; this.length = loop.length;
    this.dirX = new Float64Array(this.length); this.dirZ = new Float64Array(this.length);
    for (let i = 0; i < this.length; i += 1) { const [ax, , az] = this.at(i - 4), [bx, , bz] = this.at(i + 4), d = Math.hypot(bx - ax, bz - az) || 1; this.dirX[i] = (bx - ax) / d; this.dirZ[i] = (bz - az) / d; }
    const own = new Set(loop.sections.map(({ edge }) => edge));
    this.streets = roads.edges.filter((_, i) => !own.has(i));
    this.left = this.closeSide(1); this.right = this.closeSide(-1);
    const count = Math.round(this.length / GATE_SPACING);
    this.gates = Array.from({ length: count }, (_, i) => Math.round(i * this.length / count));
    this.grid = Array.from({ length: GRID_SIZE }, (_, i) => this.slot(-GRID_FIRST - i * GRID_STEP, i % 2 ? -GRID_SIDE : GRID_SIDE));
  }

  wrap(s: number): number { return wrap(s, this.length); }

  /** Hiệu a - b theo đường ngắn hơn quanh vòng. */
  gap(a: number, b: number): number { return wrap(a - b + this.length / 2, this.length) - this.length / 2; }

  /** Hướng đường (đơn vị) tại mét thứ i, lấy trên 4 m cho mượt. */
  direction(i: number): [x: number, z: number] {
    const [ax, , az] = this.at(i - 2), [bx, , bz] = this.at(i + 2), d = Math.hypot(bx - ax, bz - az) || 1;
    return [(bx - ax) / d, (bz - az) / d];
  }

  /** Điểm lệch `side` mét so với tim đường, dương là bên trái. */
  offset(s: number, side: number): Point3 {
    const i = Math.floor(s), t = s - i, [ax, ay, az] = this.at(i), [bx, by, bz] = this.at(i + 1), [dx, dz] = this.direction(Math.round(s));
    return [ax + (bx - ax) * t + dz * side, ay + (by - ay) * t, az + (bz - az) * t - dx * side];
  }

  /** Như offset() nhưng hướng ngang cũng nội suy, nên chạy dọc đường thì điểm đi mượt, không giật từng mét. Dùng cho xe AI. */
  point(s: number, side: number, out: Point3 = [0, 0, 0]): Point3 {
    const i = Math.floor(s), t = s - i, a = wrap(i, this.length), b = wrap(i + 1, this.length), from = this.points[a]!, to = this.points[b]!;
    const ax = from[0], ay = from[1], az = from[2], bx = to[0], by = to[1], bz = to[2]; // không tách mảng: hàm này chạy hàng nghìn lần mỗi giây
    const dx = this.dirX[a]! * (1 - t) + this.dirX[b]! * t, dz = this.dirZ[a]! * (1 - t) + this.dirZ[b]! * t, d = Math.hypot(dx, dz) || 1;
    out[0] = ax + (bx - ax) * t + dz / d * side; out[1] = ay + (by - ay) * t; out[2] = az + (bz - az) * t - dx / d * side;
    return out;
  }

  /** Hướng đường (radian quanh trục đứng, 0 là +z) tại mét thứ s. */
  heading(s: number): number { const i = wrap(Math.round(s), this.length); return Math.atan2(this.dirX[i]!, this.dirZ[i]!); }

  slot(s: number, side: number): GridSlot {
    const [x, y, z] = this.offset(s, side), [dx, dz] = this.direction(Math.round(s));
    return { x, y, z, heading: Math.atan2(dx, dz) };
  }

  /** Chân hai cột cổng xuất phát: trái, phải. */
  gantry(gap: number): [Point3, Point3] { return [this.offset(0, this.left[0]! + gap), this.offset(0, -this.right[0]! - gap)]; }

  /** Mép đường ở phía xe đang lệch. */
  edge({ s, side }: Spot): number { return (side > 0 ? this.left : this.right)[Math.round(s) % this.length]!; }

  /** Chiếu một điểm lên tuyến. Có `near` thì chỉ tìm quanh đó, nên không nhảy sang phố bên kia hồ. */
  locate(x: number, z: number, near: number | null, out: Spot = { s: 0, side: 0 }): Spot {
    const from = near === null ? 0 : Math.floor(near) - 6, count = near === null ? this.length : 18;
    let best = Infinity;
    for (let k = from; k < from + count; k += 1) {
      const a = this.at(k), b = this.at(k + 1), ax = a[0], az = a[2], dx = b[0] - ax, dz = b[2] - az;
      const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0), 1);
      const ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.hypot(ex, ez);
      if (d < best) { best = d; out.s = wrap(k + t, this.length); out.side = ex * dz - ez * dx >= 0 ? d : -d; }
    }
    return out;
  }

  private at(i: number) { return this.points[wrap(i, this.length)]!; }

  /** Tìm các miệng ngã rẽ ở một bên, dựng rào ngang miệng và trả về mép đường đã khép kín. */
  private closeSide(side: 1 | -1): Float32Array {
    const n = this.length, raw = Float32Array.from(this.points, (p) => (side === 1 ? p[3] : p[4]));
    const usual = raw.map((_, i) => {
      const around = Array.from({ length: BASE_REACH * 2 + 1 }, (_, k) => raw[wrap(i + k - BASE_REACH, n)]!).sort((a, b) => a - b);
      return around[Math.floor(around.length * 0.25)]!;
    });
    const open = Array.from(raw, (value, i) => value > usual[i]! + OPEN_FROM);
    // Bắt đầu dò từ chỗ không có ngã rẽ để không cắt đôi một miệng nằm ngang mốc 0.
    const start = open.findIndex((v, i) => !v && Array.from({ length: MERGE }, (_, k) => open[wrap(i - k, n)]).every((o) => !o));
    const runs: { a: number; b: number }[] = [];
    for (let k = 0; k < n; k += 1) {
      if (!open[wrap(start + k, n)]) continue;
      const last = runs.at(-1);
      if (last && start + k - last.b <= MERGE) last.b = start + k; else runs.push({ a: start + k, b: start + k });
    }
    for (const { a, b } of runs) {
      let deepest = 0;
      for (let i = a; i <= b; i += 1) deepest = Math.max(deepest, raw[wrap(i, n)]! - usual[wrap(i, n)]!);
      if (deepest < OPEN_DEPTH) continue;
      // Nối mép đường trước và sau miệng ngã rẽ.
      const from = a - 1, to = b + 1, before = raw[wrap(from, n)]!, after = raw[wrap(to, n)]!;
      const bulge = side === -1 && to - from > BULGE_FROM ? BULGE : 0;
      const edge = (s: number) => { const t = Math.min(Math.max((s - from) / (to - from), 0), 1); return before + (after - before) * t + bulge * Math.sin(Math.PI * t); };
      const points: Point3[] = [], steps = Math.max(Math.round((to - from + 2 * OVERLAP) / 2), 1);
      for (let k = 0; k <= steps; k += 1) {
        const s = from - OVERLAP + (to - from + 2 * OVERLAP) * k / steps;
        points.push(this.offset(s, side * (edge(s) + 0.35)));
      }
      // Lòng đường chỉ phình ra ở góc cua mà không có phố nào thì để trống.
      if (!this.streets.some((street) => crosses(street.points, points))) continue;
      for (let i = a; i <= b; i += 1) raw[wrap(i, n)] = Math.min(edge(i), raw[wrap(i, n)]!);
      this.barriers.push({ side, from: wrap(from, n), to: wrap(to, n), points });
    }
    return raw;
  }
}
