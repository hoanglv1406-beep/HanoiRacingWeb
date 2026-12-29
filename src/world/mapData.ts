/** Dữ liệu map do tools/map/build.py xuất ra. Trục game: x = đông, y = cao, z = -bắc, đơn vị mét. */
export interface TileInfo { x: number; z: number; file: string; triangles: number; bytes: number }
export interface Landmark { name: string; lat: number; lon: number; position: [number, number, number] }
export interface Manifest {
  tileSize: number;
  waterLevel: number;
  /** [tây, nam, đông, bắc] theo trục đông/bắc. */
  bounds: [number, number, number, number];
  terrain: { x: number; z: number; step: number; columns: number; rows: number; heights: number[] };
  corners: { x: [number, number]; z: [number, number]; lon: number[]; lat: number[] };
  tiles: TileInfo[];
  landmarks: Landmark[];
}
export interface RoadEdge {
  way: number; name: string; kind: string; lanes: number; lanesKnown: boolean; oneway: boolean;
  width: number; speed: number; bridge: boolean; from: number; to: number;
  points: [number, number, number][];
}
/** Điểm trên tim đường gần nhất và hướng của đường tại đó (x, z đã chuẩn hóa, theo thứ tự điểm của cạnh). */
export interface RoadHit { edge: RoadEdge; distance: number; position: [number, number, number]; direction: [number, number] }
export interface RoadGraph { nodes: [number, number][]; edges: RoadEdge[] }

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** Cao độ mặt đất gần đúng (nội suy lưới 25 m). */
export function groundHeight({ terrain: t }: Pick<Manifest, "terrain">, x: number, z: number): number {
  const u = clamp((x - t.x) / t.step, 0, t.columns - 1.001);
  const v = clamp((z - t.z) / t.step, 0, t.rows - 1.001);
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const at = (a: number, b: number) => t.heights[b * t.columns + a]!;
  return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
}

/** Tọa độ game -> vĩ độ, kinh độ, để đối chiếu với bản đồ thật. */
export function toLatLon({ corners: c }: Pick<Manifest, "corners">, x: number, z: number): { lat: number; lon: number } {
  const u = (x - c.x[0]) / (c.x[1] - c.x[0]);
  const v = (z - c.z[0]) / (c.z[1] - c.z[0]);
  const mix = (k: number[]) => (k[0]! * (1 - u) + k[1]! * u) * (1 - v) + (k[2]! * (1 - u) + k[3]! * u) * v;
  return { lat: mix(c.lat), lon: mix(c.lon) };
}

/** Khoảng cách trên mặt bằng từ một điểm tới ô (0 nếu ở trong ô). */
export function tileDistance(tile: Pick<TileInfo, "x" | "z">, size: number, x: number, z: number): number {
  const dx = Math.max(tile.x * size - x, 0, x - (tile.x + 1) * size);
  const dz = Math.max(tile.z * size - z, 0, z - (tile.z + 1) * size);
  return Math.hypot(dx, dz);
}

/** Tìm đường gần một điểm, có chỉ mục ô lưới để gọi mỗi khung hình vẫn rẻ. */
export class RoadIndex {
  private static readonly CELL = 50;
  private readonly cells = new Map<string, { edge: RoadEdge; i: number }[]>();

  constructor(graph: RoadGraph) {
    const C = RoadIndex.CELL;
    for (const edge of graph.edges) {
      for (let i = 0; i + 1 < edge.points.length; i += 1) {
        const [ax, , az] = edge.points[i]!, [bx, , bz] = edge.points[i + 1]!;
        for (let cx = Math.floor(Math.min(ax, bx) / C); cx <= Math.floor(Math.max(ax, bx) / C); cx += 1) {
          for (let cz = Math.floor(Math.min(az, bz) / C); cz <= Math.floor(Math.max(az, bz) / C); cz += 1) {
            const key = `${cx},${cz}`;
            const list = this.cells.get(key);
            if (list) list.push({ edge, i }); else this.cells.set(key, [{ edge, i }]);
          }
        }
      }
    }
  }

  /** Đường gần nhất trong bán kính (tối đa 50 m). `accept` để lọc, ví dụ chỉ lấy đường có tên. */
  nearest(x: number, z: number, radius: number, accept: (edge: RoadEdge) => boolean = () => true): RoadHit | null {
    const C = RoadIndex.CELL, cx = Math.floor(x / C), cz = Math.floor(z / C);
    let best: { edge: RoadEdge; distance: number; k: number; t: number } | null = null;
    for (let i = cx - 1; i <= cx + 1; i += 1) {
      for (let j = cz - 1; j <= cz + 1; j += 1) {
        for (const { edge, i: k } of this.cells.get(`${i},${j}`) ?? []) {
          if (!accept(edge)) continue;
          const [ax, , az] = edge.points[k]!, [bx, , bz] = edge.points[k + 1]!;
          const dx = bx - ax, dz = bz - az;
          const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          const distance = Math.hypot(ax + dx * t - x, az + dz * t - z);
          if (distance <= radius && (!best || distance < best.distance)) best = { edge, distance, k, t };
        }
      }
    }
    if (!best) return null;
    const { edge, distance, k, t } = best, a = edge.points[k]!, b = edge.points[k + 1]!;
    const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz) || 1;
    return { edge, distance, position: [a[0] + dx * t, a[1] + (b[1] - a[1]) * t, a[2] + dz * t], direction: [dx / length, dz / length] };
  }
}
