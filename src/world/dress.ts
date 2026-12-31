import * as THREE from "three";
import { MIRRORED } from "./lake";
import { createDecals, createStone, type SurfaceTextures } from "./surfaces";
import { tileDistance } from "./mapData";

/** Một ô của lớp trang trí, do tools/map/dress.py lập. Tọa độ game, tính bằng xăng ti mét. */
export interface DressTile {
  /** Đường gấp khúc x, y, z...; phía cao nằm bên phải chiều đi. */
  kerbs?: number[][]; banks?: number[][]; beds?: number[][];
  /** [ô trong bảng ảnh, 4 góc x y z: sau trái, sau phải, trước trái, trước phải]. */
  decals?: number[][];
  /** [x, y, z, chiều cao, hướng (độ), nghiêng (độ), loại]. */
  trees?: number[][];
  /** [x, y, z, hướng, loại: 0 cột đường phố, 1 đèn ven hồ]. */
  lamps?: number[][];
  /** [x, y, z, hướng]. */
  benches?: number[][];
  /** [x, y, z, cỡ (phần trăm), màu; từ 4 trở lên là cỏ nước]. */
  flowers?: number[][];
  /** Đá tự nhiên quanh đảo Tháp Rùa: [x, y, z, cỡ, hướng]. */
  rocks?: number[][];
}
export interface DressFile { /** Ảnh public/look/lawn.png: [x, z góc tây bắc, rộng, cao], một điểm ảnh một mét. */ lawn: [number, number, number, number]; tiles: Record<string, DressTile> }

/** Bó vỉa và chi tiết mặt đường xa hơn chừng này (m) thì không còn thấy. */
const STONE_RANGE = 260, DECAL_RANGE = 170;

/** Mặt cắt: các cặp điểm [lệch sang bên cao, lệch cao độ] nối thành mặt, và cỡ một viên đá theo chiều dọc, chiều ngang mặt đó. */
interface Profile { faces: { from: [number, number]; to: [number, number]; rows: number }[]; block: number; color: THREE.Color }
const KERB: Profile = { block: 1, color: new THREE.Color("#c3c0b8"), faces: [{ from: [-0.012, -0.16], to: [-0.012, 0.004], rows: 0.9 }, { from: [-0.012, 0.004], to: [0.02, 0.022], rows: 0.05 }, { from: [0.02, 0.022], to: [0.21, 0.022], rows: 0.9 }, { from: [0.21, 0.022], to: [0.21, -0.01], rows: 0.05 }] };
const BED: Profile = { block: 0.6, color: new THREE.Color("#b9aa97"), faces: [{ from: [0.12, 0.17], to: [0.12, -0.02], rows: 0.9 }, { from: [0, 0.17], to: [0.12, 0.17], rows: 0.9 }, { from: [0, -0.02], to: [0, 0.17], rows: 0.9 }] };
const bankProfile = (drop: number): Profile => ({ block: 0.9, color: new THREE.Color("#a7a299"), faces: [
  { from: [-0.02, -drop], to: [-0.02, -0.02], rows: Math.max(1, Math.round(drop / 0.42)) }, { from: [-0.09, -0.02], to: [-0.09, 0.09], rows: 0.9 }, { from: [-0.09, 0.09], to: [0.42, 0.09], rows: 0.9 }, { from: [0.42, 0.09], to: [0.42, -0.02], rows: 0.9 },
] });

export class StoneBuilder {
  readonly position: number[] = []; readonly normal: number[] = []; readonly uv: number[] = []; readonly color: number[] = []; readonly index: number[] = [];

  add(line: readonly number[], { faces, block, color }: Profile): void {
    const n = line.length / 3, x = (i: number) => line[i * 3]! / 100, y = (i: number) => line[i * 3 + 1]! / 100, z = (i: number) => line[i * 3 + 2]! / 100;
    if (n < 2) return;
    // Đường khép kín thì hai đầu nối vào nhau, góc không bị hở.
    const closed = n > 3 && line[0] === line[n * 3 - 3] && line[2] === line[n * 3 - 1], side: [number, number][] = [], along = [0];
    const right = (a: number, b: number): [number, number] => { const dx = x(b) - x(a), dz = z(b) - z(a), l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; };
    for (let i = 0; i < n; i += 1) {
      if (i) along.push(along[i - 1]! + Math.hypot(x(i) - x(i - 1), z(i) - z(i - 1)));
      const before = i > 0 ? right(i - 1, i) : closed ? right(n - 2, n - 1) : right(0, 1), after = i < n - 1 ? right(i, i + 1) : closed ? right(0, 1) : before;
      const sx = before[0] + after[0], sz = before[1] + after[1], scale = Math.min(2 / Math.max(sx * sx + sz * sz, 0.01), 1.1);
      side.push([sx * scale, sz * scale]);
    }
    for (const { from, to, rows } of faces) {
      const du = to[0] - from[0], dv = to[1] - from[1], l = Math.hypot(du, dv), nu = -dv / l, nv = du / l, base = this.position.length / 3;
      for (let i = 0; i < n; i += 1) for (const [k, [u, v]] of [from, to].entries()) {
        const [sx, sz] = side[i]!, unit = Math.hypot(sx, sz) || 1;
        this.position.push(x(i) + sx * u, y(i) + v, z(i) + sz * u); this.normal.push(sx / unit * nu, nv, sz / unit * nu);
        this.uv.push(along[i]! / block, k ? rows : 0.02); this.color.push(color.r, color.g, color.b);
      }
      for (let i = 0; i + 1 < n; i += 1) { const a = base + i * 2; this.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 3]] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(this[name], size));
    return geometry.setIndex(this.index);
  }
}

function decalGeometry(decals: readonly number[][]): THREE.BufferGeometry {
  const position = new Float32Array(decals.length * 12), uv = new Float32Array(decals.length * 8), normal = new Float32Array(decals.length * 12), index: number[] = [];
  decals.forEach(([cell, ...corners], i) => {
    const u = cell! % 4 / 4, v = Math.floor(cell! / 4) / 4;
    for (let k = 0; k < 4; k += 1) {
      position.set([corners[k * 3]! / 100, corners[k * 3 + 1]! / 100 + 0.006, corners[k * 3 + 2]! / 100], (i * 4 + k) * 3);
      normal[(i * 4 + k) * 3 + 1] = 1; uv.set([u + (k % 2) / 4, v + (k < 2 ? 0.25 : 0)], (i * 4 + k) * 2);
    }
    const a = i * 4; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  });
  return new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(position, 3)).setAttribute("normal", new THREE.BufferAttribute(normal, 3)).setAttribute("uv", new THREE.BufferAttribute(uv, 2)).setIndex(index);
}

/** Bó vỉa, kè hồ và chi tiết mặt đường. Dựng dần từng ô khi lại gần, bỏ khi đi xa. */
export class Dressing {
  readonly group = new THREE.Group();
  private readonly tiles: { x: number; z: number; data: DressTile; built: { stone?: THREE.Mesh; decals?: THREE.Mesh } | null }[];
  private readonly stone: THREE.MeshStandardMaterial;
  private readonly paint: THREE.MeshStandardMaterial;

  constructor(file: DressFile, textures: SurfaceTextures, private readonly waterLevel: number, private readonly size: number) {
    this.stone = createStone(textures, waterLevel); this.paint = createDecals(textures);
    this.tiles = Object.entries(file.tiles).map(([key, data]) => { const [x, z] = key.split(",").map(Number) as [number, number]; return { x, z, data, built: null }; });
  }

  /** Mỗi lần gọi dựng tối đa một ô, để không khựng. Trả về true khi quanh đây đã đủ. */
  update(x: number, z: number): boolean {
    let next: (typeof this.tiles)[number] | null = null, nearest = STONE_RANGE;
    for (const tile of this.tiles) {
      const distance = tileDistance(tile, this.size, x, z);
      if (tile.built) {
        if (distance > STONE_RANGE + 80) { for (const mesh of Object.values(tile.built)) { mesh.removeFromParent(); mesh.geometry.dispose(); } tile.built = null; continue; }
        if (tile.built.stone) tile.built.stone.visible = distance < STONE_RANGE;
        if (tile.built.decals) tile.built.decals.visible = distance < DECAL_RANGE;
      } else if (distance < nearest) { nearest = distance; next = tile; }
    }
    if (!next) return true;
    this.build(next);
    return false;
  }

  private build(tile: (typeof this.tiles)[number]): void {
    const { data } = tile, stones = new StoneBuilder();
    tile.built = {};
    for (const line of data.kerbs ?? []) stones.add(line, KERB);
    for (const line of data.beds ?? []) stones.add(line, BED);
    for (const line of data.banks ?? []) stones.add(line, bankProfile(line[1]! / 100 - this.waterLevel + 0.4));
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => { const mesh = new THREE.Mesh(geometry, material); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; this.group.add(mesh); return mesh; };
    if (stones.index.length) { tile.built.stone = add(stones.build(), this.stone); if (data.banks) tile.built.stone.layers.enable(MIRRORED); }
    if (data.decals?.length) { tile.built.decals = add(decalGeometry(data.decals), this.paint); tile.built.decals.renderOrder = -2; }
  }
}
