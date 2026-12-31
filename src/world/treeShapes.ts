import * as THREE from "three";

/** Cây mẫu cao chừng này (m); cây thật phóng theo chiều cao của nó. */
export const TREE_HEIGHT = 12;

interface Shape {
  /** Chỗ thân tách cành, bán kính tán, nửa bề dày tán, tâm tán (m, với cây cao 12 m). */
  fork: number; radius: number; thick: number; middle: number;
  /** Thân cong và tán lệch sang một bên chừng này (m); khóm lá to nhỏ so với bình thường. */ lean: number; clump: number;
  /** Hai ô khóm lá trong ảnh leaf_c. */ cells: [number, number]; /** Cỡ mảnh lá. */ card: number;
}
/** Sáu dáng. Dáng nào cũng cùng số cành, số khóm, số mảnh lá, nhờ vậy cả sáu vẽ chung một lượt (xem foliage.ts). */
export const SHAPES: readonly Shape[] = [
  // Tán rộng: sấu, xà cừ già ven hồ.
  { fork: 4.0, radius: 5.2, thick: 3.1, middle: 8.0, lean: 0.5, clump: 1, cells: [0, 1], card: 2.25 },
  { fork: 3.5, radius: 4.7, thick: 3.7, middle: 7.7, lean: 1.3, clump: 1.08, cells: [3, 0], card: 2.1 },
  // Tán dẹt xòe: phượng, muồng.
  { fork: 4.5, radius: 5.7, thick: 2.0, middle: 8.8, lean: 0.8, clump: 0.95, cells: [2, 2], card: 2.4 },
  { fork: 4.7, radius: 5.0, thick: 2.5, middle: 8.9, lean: 1.5, clump: 0.88, cells: [2, 0], card: 2.2 },
  // Cây phố: bầu dục gọn, và dáng cao thưa.
  { fork: 4.0, radius: 3.5, thick: 3.7, middle: 7.8, lean: 0.3, clump: 1.1, cells: [3, 1], card: 1.95 },
  { fork: 4.8, radius: 3.9, thick: 3.3, middle: 8.3, lean: 0.9, clump: 0.98, cells: [1, 3], card: 2.0 },
];
/** Loại cây trong dress.json (0 tán rộng, 1 tán dẹt, 2 cây phố) thành một trong hai dáng của loại đó. */
export const shapeOf = (kind: number, luck: number): number => kind * 2 + (luck < 0.5 ? 0 : 1);

export function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

class Builder {
  private readonly position: number[] = []; private readonly normal: number[] = []; private readonly uv: number[] = []; private readonly color: number[] = []; private readonly index: number[] = [];

  /** Ống theo đường gấp khúc, thon dần. */
  tube(points: THREE.Vector3[], radii: number[], sides: number, shade = 1): void {
    const base = this.position.length / 3, along = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
    let length = 0;
    points.forEach((p, i) => {
      along.subVectors(points[Math.min(i + 1, points.length - 1)]!, points[Math.max(i - 1, 0)]!).normalize();
      u.set(1, 0, 0).addScaledVector(along, -along.x); if (u.lengthSq() < 0.05) u.set(0, 0, 1).addScaledVector(along, -along.z); u.normalize(); v.crossVectors(along, u);
      if (i) length += p.distanceTo(points[i - 1]!);
      for (let k = 0; k <= sides; k += 1) {
        const a = k / sides * Math.PI * 2; n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
        this.position.push(p.x + n.x * radii[i]!, p.y + n.y * radii[i]!, p.z + n.z * radii[i]!); this.normal.push(n.x, n.y, n.z);
        this.uv.push(k / sides * Math.max(Math.round(radii[0]! * 5), 1), length / 1.3); const dark = shade * (0.65 + 0.35 * Math.min(p.y / 1.2, 1)); this.color.push(dark, dark, dark);
      }
    });
    for (let i = 0; i + 1 < points.length; i += 1) for (let k = 0; k < sides; k += 1) { const a = base + i * (sides + 1) + k, b = a + sides + 1; this.index.push(a, a + 1, b, a + 1, b + 1, b); }
  }

  card(center: THREE.Vector3, facing: THREE.Vector3, normal: THREE.Vector3, size: number, roll: number, cell: number, shade: number): void {
    const u = new THREE.Vector3(0, 1, 0).cross(facing); if (u.lengthSq() < 0.01) u.set(1, 0, 0); u.normalize();
    const v = new THREE.Vector3().crossVectors(facing, u), c = Math.cos(roll), s = Math.sin(roll), base = this.position.length / 3, h = size / 2;
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const a = (x * c - y * s) * h, b = (x * s + y * c) * h;
      this.position.push(center.x + u.x * a + v.x * b, center.y + u.y * a + v.y * b, center.z + u.z * a + v.z * b);
      // Pháp tuyến loe ra bốn góc: mảnh lá phẳng nhận sáng như một khóm tròn.
      const n = new THREE.Vector3().copy(normal).addScaledVector(u, a * 0.35 / h).addScaledVector(v, b * 0.35 / h).normalize(); this.normal.push(n.x, n.y, n.z);
      this.uv.push((cell % 2 + (x + 1) / 2) / 2, (Math.floor(cell / 2) + (1 - y) / 2) / 2); this.color.push(shade, shade, shade);
    }
    this.index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(this[name], size));
    return g.setIndex(this.index);
  }
}

export interface TreeModel { wood: THREE.BufferGeometry; leaf: THREE.BufferGeometry }
const LIMBS = 5, TOPS = 8;

/** Hai mức chi tiết của cùng một cây: cùng khung cành, cùng khóm lá, mức vừa ít mảnh lá hơn nhưng to hơn nên dáng không đổi. `shade` là lá chỉ để đổ bóng. */
export function buildTree(shape: Shape, seed: number): { near: TreeModel; mid: TreeModel; shade: THREE.BufferGeometry } {
  const random = seeded(seed), spread = (r: number) => (random() - 0.5) * 2 * r;
  const wood = [new Builder(), new Builder()] as const, leaf = [new Builder(), new Builder(), new Builder()] as const;
  const base = 0.0205 * TREE_HEIGHT, way = random() * 6.28, tilt = (r: number) => new THREE.Vector3(Math.cos(way) * r, 0, Math.sin(way) * r);
  const fork = tilt(shape.lean * 0.55).setY(shape.fork), bend = tilt(-shape.lean * 0.18).setY(shape.fork * 0.5);
  const trunk = [new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0, 0.1, 0), bend.clone().multiplyScalar(0.3).setY(0.65), bend, fork];
  // Gốc loe, thân thon dần tới chỗ tách cành.
  wood[0].tube(trunk, [base * 2.0, base * 1.6, base * 1.12, base * 0.9, base * 0.74], 9); wood[1].tube([trunk[0]!, trunk[2]!, trunk[4]!], [base * 1.7, base * 1.1, base * 0.74], 5);

  const blobs: { at: THREE.Vector3; r: number }[] = [], middle = tilt(shape.lean).setY(shape.middle), turn = random() * 6;
  const curve = (a: THREE.Vector3, b: THREE.Vector3, sag: number, n: number) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(spread(0.16), Math.sin(t * Math.PI) * sag, spread(0.16)).multiplyScalar(i && i < n ? 1 : 0)); });
  for (let i = 0; i < LIMBS; i += 1) {
    const a = turn + i / LIMBS * Math.PI * 2 + spread(0.35), out = shape.radius * (0.40 + random() * 0.18);
    // Cành vươn dốc lên rồi chui vào tán, đoạn trơ dưới tán ngắn.
    const end = new THREE.Vector3(middle.x + Math.cos(a) * out, shape.middle + spread(shape.thick * 0.3), middle.z + Math.sin(a) * out), limb = curve(fork, end, -0.35, 3), r = base * (0.42 + random() * 0.12);
    wood[0].tube(limb, limb.map((_, k) => r * (1 - k * 0.28)), 5); wood[1].tube([limb[0]!, limb[2]!], [r, r * 0.4], 3);
    // Khóm lá ôm quanh thân cành từ chỗ vừa rời chạc trở ra.
    blobs.push({ at: limb[1]!.clone().lerp(limb[2]!, 0.35).add(new THREE.Vector3(0, 0.1, 0)), r: shape.radius * 0.29 * shape.clump });
    for (let j = 0; j < 2; j += 1) {
      const b = a + (j - 0.5) * 0.95 + spread(0.3), reach = shape.radius * (0.66 + random() * 0.24);
      const tip = new THREE.Vector3(middle.x + Math.cos(b) * reach, shape.middle + (j ? 0.22 : -0.42) * shape.thick + spread(shape.thick * 0.4), middle.z + Math.sin(b) * reach);
      wood[0].tube([limb[2]!, tip], [r * 0.42, r * 0.06], 3);
      blobs.push({ at: tip, r: shape.radius * (0.27 + random() * 0.13) * shape.clump });
    }
  }
  // Phần ngọn và lõi tán.
  for (let i = 0; i < TOPS; i += 1) { const a = i * 2.4 + turn, q = Math.sqrt(i / TOPS) * shape.radius * 0.62; blobs.push({ at: new THREE.Vector3(middle.x + Math.cos(a) * q, shape.middle + shape.thick * (0.66 - i * 0.075 + spread(0.12)), middle.z + Math.sin(a) * q), r: shape.radius * (0.28 + random() * 0.1) * shape.clump }); }
  wood[0].tube([fork, blobs.at(-TOPS)!.at], [base * 0.55, base * 0.1], 4);

  const low = Math.min(...blobs.map(({ at, r }) => at.y - r)), high = Math.max(...blobs.map(({ at, r }) => at.y + r));
  const place = (into: Builder, per: number, grow: number) => {
    for (const [b, { at, r }] of blobs.entries()) for (let k = 0; k < per; k += 1) {
      // Rải đều trên mặt khóm, hơi thiên về phía trên.
      const y = 1 - (k + random()) / per * 1.8, a = k * 2.39996 + random(), flat = Math.sqrt(Math.max(1 - y * y, 0));
      const way = new THREE.Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat), center = way.clone().multiply(new THREE.Vector3(1, 0.74, 1)).multiplyScalar(r * (0.45 + 0.55 * random())).add(at);
      const outward = center.clone().sub(middle).multiply(new THREE.Vector3(1 / shape.radius, 1.1 / shape.thick, 1 / shape.radius)), depth = Math.min(outward.length(), 1);
      // Mỗi khóm tự có mặt sáng mặt tối, nên tán nhìn ra từng cụm lá chứ không phẳng một mảng.
      const normal = outward.normalize().multiplyScalar(0.42).add(way.clone().multiplyScalar(0.75)); normal.y += 0.12; normal.normalize();
      const facing = way.clone().add(new THREE.Vector3(spread(0.6), spread(0.6), spread(0.6))).normalize(), rise = (center.y - low) / (high - low);
      into.card(center, facing, normal, shape.card * grow * (0.8 + 0.4 * random()), random() * 6.28, shape.cells[(k + b) % 2]!, (0.30 + 0.42 * depth ** 1.5 + 0.30 * rise) * (0.78 + 0.22 * (way.y * 0.5 + 0.5)) * 1.16);
    }
  };
  place(leaf[0], 15, 1); place(leaf[1], 6, 1.5); place(leaf[2], 2, 2.3);
  const done = (k: 0 | 1) => ({ wood: wood[k].build(), leaf: leaf[k].build() });
  return { near: done(0), mid: done(1), shade: leaf[2].build() };
}

/**
 * Nhiều dáng cùng số đỉnh, cùng bảng nối đỉnh, xếp vào một ảnh dữ liệu: mỗi dáng một hàng, mỗi đỉnh hai điểm ảnh (vị trí + độ sáng, pháp tuyến + uv).
 * Shader tra theo số thứ tự đỉnh và thuộc tính `shape` của từng cây, nhờ vậy sáu dáng chỉ tốn một lượt vẽ.
 */
export function packShapes(list: readonly THREE.BufferGeometry[]): { texture: THREE.DataTexture; geometry: THREE.BufferGeometry } {
  const first = list[0]!, count = first.getAttribute("position").count, wide = 2048, rows = Math.ceil(count * 2 / wide), data = new Float32Array(wide * rows * list.length * 4);
  list.forEach((geometry, s) => {
    const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), t = geometry.getAttribute("uv"), c = geometry.getAttribute("color");
    if (p.count !== count) throw new Error("Các dáng cây phải cùng số đỉnh");
    for (let i = 0; i < count; i += 1) {
      const size = Math.abs(n.getX(i)) + Math.abs(n.getY(i)) + Math.abs(n.getZ(i)); let u = n.getX(i) / size, v = n.getZ(i) / size;
      if (n.getY(i) < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
      data.set([p.getX(i), p.getY(i), p.getZ(i), c.getX(i), u, v, t.getX(i), t.getY(i)], (s * rows * wide + i * 2) * 4);
    }
  });
  const texture = new THREE.DataTexture(data, wide, rows * list.length, THREE.RGBAFormat, THREE.FloatType); texture.needsUpdate = true;
  return { texture, geometry: first };
}
/** Đoạn shader thay position, normal, uv, color bằng dữ liệu tra trong ảnh của packShapes. */
export const unpackShapes = (vertexShader: string, rows: number): string => vertexShader.replace("void main() {", `
  attribute float shape; uniform sampler2D shapes; vec3 shapePosition, shapeNormal, shapeColor; vec2 shapeUv;
  void unpackShape() {
    int at = gl_VertexID * 2; ivec2 cell = ivec2(at % 2048, int(shape + 0.5) * ${rows} + at / 2048);
    vec4 a = texelFetch(shapes, cell, 0), b = texelFetch(shapes, cell + ivec2(1, 0), 0);
    shapePosition = a.xyz; shapeColor = vec3(a.w); shapeUv = b.zw;
    vec3 n = vec3(b.x, 1.0 - abs(b.x) - abs(b.y), b.y); if (n.y < 0.0) n.xz = (1.0 - abs(n.zx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.z < 0.0 ? -1.0 : 1.0); shapeNormal = normalize(n);
  }
  #define position shapePosition
  #define normal shapeNormal
  #define uv shapeUv
  #define color shapeColor
  void main() { unpackShape();`);
