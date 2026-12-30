import * as THREE from "three";

/** Cây mẫu cao chừng này (m); cây thật phóng theo chiều cao của nó. */
export const TREE_HEIGHT = 12;

interface Shape {
  /** Chỗ thân tách cành, bán kính tán, nửa bề dày tán, tâm tán (m, với cây cao 12 m). */
  fork: number; radius: number; thick: number; middle: number;
  limbs: number; /** Hai ô khóm lá trong ảnh leaf_c. */ cells: [number, number]; /** Cỡ mảnh lá. */ card: number;
}
/** 0: sấu, xà cừ già ven hồ, tán rộng. 1: phượng, muồng, tán dẹt xòe. 2: cây phố, tán bầu dục gọn. */
export const SHAPES: readonly Shape[] = [
  { fork: 3.9, radius: 5.4, thick: 3.3, middle: 8.4, limbs: 6, cells: [0, 1], card: 1.75 },
  { fork: 4.1, radius: 5.8, thick: 2.2, middle: 8.9, limbs: 6, cells: [2, 3], card: 1.9 },
  { fork: 4.4, radius: 3.6, thick: 3.7, middle: 8.2, limbs: 5, cells: [0, 1], card: 1.6 },
];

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

/** Hai mức chi tiết của cùng một cây: cùng khung cành, cùng khóm lá, mức vừa ít mảnh lá hơn nhưng to hơn nên dáng không đổi. `shade` là lá chỉ để đổ bóng. */
export function buildTree(shape: Shape, seed: number): { near: TreeModel; mid: TreeModel; shade: THREE.BufferGeometry } {
  const random = seeded(seed), spread = (r: number) => (random() - 0.5) * 2 * r;
  const wood = [new Builder(), new Builder()] as const, leaf = [new Builder(), new Builder(), new Builder()] as const;
  const base = 0.026 * TREE_HEIGHT, fork = new THREE.Vector3(spread(0.35), shape.fork, spread(0.35)), bend = new THREE.Vector3(spread(0.3), shape.fork * 0.5, spread(0.3));
  const trunk = [new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0, 0.12, 0), new THREE.Vector3(bend.x * 0.3, 0.7, bend.z * 0.3), bend, fork];
  wood[0].tube(trunk, [base * 2.1, base * 1.55, base * 1.08, base * 0.95, base * 0.92], 10); wood[1].tube(trunk, [base * 1.7, base * 1.3, base, base * 0.95, base * 0.9], 5);

  const blobs: { at: THREE.Vector3; r: number }[] = [], middle = new THREE.Vector3(fork.x, shape.middle, fork.z), turn = random() * 6;
  const curve = (a: THREE.Vector3, b: THREE.Vector3, sag: number, n: number) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(spread(0.14), Math.sin(t * Math.PI) * sag + spread(0.1), spread(0.14)).multiplyScalar(i && i < n ? 1 : 0)); });
  for (let i = 0; i < shape.limbs; i += 1) {
    const a = turn + i / shape.limbs * Math.PI * 2 + spread(0.35), out = shape.radius * (0.52 + random() * 0.2);
    const end = new THREE.Vector3(fork.x + Math.cos(a) * out, shape.middle + spread(shape.thick * 0.35), fork.z + Math.sin(a) * out), limb = curve(fork, end, -0.55, 4), r = base * (0.36 + random() * 0.12);
    wood[0].tube(limb, limb.map((_, k) => r * (1 - k * 0.215)), 6); wood[1].tube([limb[0]!, limb[2]!, limb[4]!], [r, r * 0.6, r * 0.14], 3);
    // Đầu cành nằm trong khóm lá, không thò ra như cành cụt.
    blobs.push({ at: end.clone().add(new THREE.Vector3(0, -0.1, 0)), r: shape.radius * 0.25 });
    for (let j = 0; j < 3; j += 1) {
      const b = a + (j - 1) * 0.62 + spread(0.25), reach = shape.radius * (0.62 + random() * 0.24);
      const tip = new THREE.Vector3(fork.x + Math.cos(b) * reach, shape.middle + (j === 1 ? 0.28 : -0.3) * shape.thick + spread(shape.thick * 0.42), fork.z + Math.sin(b) * reach), twig = curve(limb[2 + (j % 2)]!, tip, 0.2, 2);
      wood[0].tube(twig, [r * 0.5, r * 0.3, r * 0.08], 4); wood[1].tube([twig[0]!, twig[2]!], [r * 0.45, r * 0.08], 3);
      blobs.push({ at: tip, r: shape.radius * (0.27 + random() * 0.1) });
    }
  }
  // Phần ngọn và lõi tán.
  for (let i = 0; i < 7; i += 1) { const a = i * 2.4, q = i / 7 * shape.radius * 0.55; blobs.push({ at: new THREE.Vector3(fork.x + Math.cos(a) * q, shape.middle + shape.thick * (0.62 - i * 0.05), fork.z + Math.sin(a) * q), r: shape.radius * 0.34 }); }
  wood[0].tube(curve(fork, blobs.at(-7)!.at, 0, 3), [base * 0.6, base * 0.42, base * 0.25, base * 0.08], 6);

  const low = Math.min(...blobs.map(({ at, r }) => at.y - r)), high = Math.max(...blobs.map(({ at, r }) => at.y + r));
  const place = (into: Builder, per: number, grow: number) => {
    for (const { at, r } of blobs) for (let k = 0; k < per; k += 1) {
      // Rải đều trên mặt khóm, hơi thiên về phía trên.
      const y = 1 - (k + random()) / per * 1.75, a = k * 2.39996 + random(), flat = Math.sqrt(Math.max(1 - y * y, 0));
      const way = new THREE.Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat), center = way.clone().multiply(new THREE.Vector3(1, 0.72, 1)).multiplyScalar(r * (0.4 + 0.68 * random())).add(at);
      const outward = center.clone().sub(middle).multiply(new THREE.Vector3(1 / shape.radius, 1.1 / shape.thick, 1 / shape.radius)), depth = Math.min(outward.length(), 1);
      const normal = outward.normalize().multiplyScalar(0.62).add(way.clone().multiplyScalar(0.5)); normal.y += 0.25; normal.normalize();
      const facing = way.clone().add(new THREE.Vector3(spread(0.7), spread(0.7), spread(0.7))).normalize(), rise = (center.y - low) / (high - low);
      into.card(center, facing, normal, shape.card * grow * (0.8 + 0.4 * random()), random() * 6.28, shape.cells[k % 2]!, (0.34 + 0.4 * depth ** 1.5 + 0.34 * rise) * (0.9 + 0.2 * random()));
    }
  };
  place(leaf[0], 30, 1); place(leaf[1], 9, 1.65); place(leaf[2], 3, 2.5);
  const done = (k: 0 | 1) => ({ wood: wood[k].build(), leaf: leaf[k].build() });
  return { near: done(0), mid: done(1), shade: leaf[2].build() };
}
