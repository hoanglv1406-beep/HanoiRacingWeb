import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Đồ vỉa hè và khán giả, dựng hết bằng mã nên không tải gì thêm và không dính kiểu dáng hãng nào. Đơn vị mét, đáy ở y = 0, mặt trước hướng +z.
 * Mỗi đỉnh có màu và hai số `skin`: x là phần được nhuộm theo màu riêng của từng vật (sơn xe, áo), y là độ bóng.
 */
export const STREET_KINDS = ["bike", "scooter", "bicycle", "cart", "stool", "table", "bin", "pot"] as const;
/** Bán kính va chạm, chiều cao và khối lượng (kg) của từng món, thứ tự như STREET_KINDS (tools/map/street.py). */
export const STREET_BODY: readonly { radius: number; height: number; mass: number }[] = [
  { radius: 0.62, height: 1.0, mass: 100 }, { radius: 0.62, height: 1.05, mass: 115 }, { radius: 0.55, height: 1.0, mass: 14 }, { radius: 0.62, height: 1.2, mass: 60 },
  { radius: 0.18, height: 0.3, mass: 1.5 }, { radius: 0.32, height: 0.5, mass: 5 }, { radius: 0.3, height: 0.95, mass: 12 }, { radius: 0.24, height: 0.7, mass: 18 },
];

type V3 = [number, number, number];
const RUBBER = "#17181a", STEEL = "#9ea3a6", DARK = "#26282b", SEAT = "#1d1d1f", PAINT = "#ffffff";

class Builder {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, color: string, paint = 0, gloss = 0.3): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry, count = flat.getAttribute("position").count, c = new THREE.Color(color), colors = new Float32Array(count * 3), skin = new Float32Array(count * 2);
    for (let i = 0; i < count; i += 1) { c.toArray(colors, i * 3); skin[i * 2] = paint; skin[i * 2 + 1] = gloss; }
    const own = new THREE.BufferGeometry();
    own.setAttribute("position", flat.getAttribute("position")); own.setAttribute("normal", flat.getAttribute("normal"));
    own.setAttribute("color", new THREE.BufferAttribute(colors, 3)); own.setAttribute("skin", new THREE.BufferAttribute(skin, 2));
    this.parts.push(own); return this;
  }
  /** Ống tròn từ a tới b, bán kính hai đầu. */
  tube(a: V3, b: V3, ra: number, rb: number, color: string, paint = 0, gloss = 0.3, sides = 6): this {
    const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from), length = way.length();
    const matrix = new THREE.Matrix4().compose(from.addScaledVector(way, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()), new THREE.Vector3(1, 1, 1));
    return this.add(new THREE.CylinderGeometry(rb, ra, length, sides, 1, false).applyMatrix4(matrix), color, paint, gloss);
  }
  box(w: number, h: number, d: number, at: V3, color: string, paint = 0, gloss = 0.3, tilt = 0): this { return this.add(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(...at), color, paint, gloss); }
  /** Bầu dục: đầu, tay ga, chụp đèn. */
  blob(r: V3, at: V3, color: string, paint = 0, gloss = 0.3, detail: [number, number] = [8, 6], tilt = 0): this { return this.add(new THREE.SphereGeometry(1, ...detail).scale(...r).rotateX(tilt).translate(...at), color, paint, gloss); }
  /** Hình nhìn nghiêng (z, y) kéo dày sang hai bên, mép bo tròn: thân, yếm, chắn bùn xe máy. */
  side(points: [number, number][], half: number, color: string, paint = 1, gloss = 0.75, round = 0.03): this {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: Math.max(half * 2 - round * 2, 0.002), bevelEnabled: true, bevelSize: round * 0.7, bevelThickness: round, bevelSegments: 1, curveSegments: 4 });
    // Trục x của hình là +z của xe, trục đùn là -x.
    return this.add(geometry.translate(0, 0, -(half - round)).rotateY(-Math.PI / 2), color, paint, gloss);
  }
  wheel(radius: number, thick: number, z: number, spokes: number, rim = STEEL): this {
    this.add(new THREE.TorusGeometry(radius - thick, thick, 6, 18).rotateY(Math.PI / 2).translate(0, radius, z), RUBBER, 0, 0.1);
    this.add(new THREE.TorusGeometry(radius - thick * 2.1, 0.012, 4, 14).rotateY(Math.PI / 2).translate(0, radius, z), rim, 0, 0.8);
    for (let i = 0; i < spokes; i += 1) { const a = i / spokes * Math.PI, y = Math.cos(a) * (radius - thick * 2), x = Math.sin(a) * (radius - thick * 2); this.tube([0, radius - y, z - x], [0, radius + y, z + x], 0.007, 0.007, rim, 0, 0.8, 3); }
    return this.tube([-0.06, radius, z], [0.06, radius, z], 0.045, 0.045, STEEL, 0, 0.6, 8);
  }
  bars(y: number, z: number, wide: number): this {
    this.tube([-wide, y, z - 0.07], [wide, y, z - 0.07], 0.014, 0.014, DARK, 0, 0.5);
    for (const s of [-1, 1]) { this.tube([s * (wide - 0.1), y, z - 0.07], [s * wide, y, z - 0.075], 0.021, 0.021, RUBBER, 0, 0.1); this.tube([s * wide * 0.66, y, z - 0.06], [s * wide * 0.86, y + 0.17, z - 0.03], 0.006, 0.006, DARK, 0, 0.5, 3); this.blob([0.062, 0.038, 0.014], [s * wide * 0.88, y + 0.19, z - 0.03], DARK, 0, 0.8, [7, 4]); }
    return this;
  }
  /** `loose`: góc xoay cho bề mặt trông mượt; gộp đỉnh rồi tính lại pháp tuyến. */
  done(smooth = false): THREE.BufferGeometry {
    let out = mergeGeometries(this.parts)!;
    if (smooth) { out.deleteAttribute("normal"); out = mergeVertices(out, 1e-3); out.computeVertexNormals(); } else out = mergeVertices(out, 1e-4);
    return out;
  }
}

/** Xe số: yếm hẹp, yên dài, gầm lộ máy. */
function bike(): THREE.BufferGeometry {
  const b = new Builder().wheel(0.29, 0.038, 0.62, 5).wheel(0.29, 0.042, -0.60, 5);
  b.side([[0.30, 0.86], [0.42, 0.98], [0.50, 0.90], [0.46, 0.60], [0.36, 0.34], [0.22, 0.30], [0.26, 0.55], [0.10, 0.52], [-0.02, 0.58], [0.02, 0.66], [0.2, 0.7]], 0.075, PAINT); // yếm và cổ xe
  b.side([[0.44, 0.92], [0.53, 0.80], [0.48, 0.42], [0.40, 0.38], [0.36, 0.80]], 0.20, PAINT); // cánh yếm che chân
  b.side([[-0.02, 0.60], [-0.12, 0.72], [-0.62, 0.80], [-0.92, 0.84], [-0.90, 0.74], [-0.55, 0.60], [-0.25, 0.48]], 0.13, PAINT); // ốp thân sau
  b.side([[0.08, 0.72], [0.02, 0.77], [-0.30, 0.80], [-0.72, 0.87], [-0.76, 0.82], [-0.60, 0.77], [-0.2, 0.70]], 0.13, SEAT, 0, 0.35, 0.035); // yên
  b.side([[0.92, 0.52], [0.80, 0.62], [0.58, 0.63], [0.40, 0.55], [0.44, 0.52], [0.62, 0.595], [0.80, 0.575]], 0.055, PAINT, 1, 0.75, 0.012); // chắn bùn trước
  b.side([[-0.62, 0.62], [-0.92, 0.55], [-0.98, 0.40], [-0.94, 0.40], [-0.86, 0.56], [-0.62, 0.59]], 0.06, DARK, 0, 0.3, 0.01);
  b.blob([0.115, 0.10, 0.10], [0, 0.99, 0.43], PAINT, 1, 0.75).blob([0.075, 0.062, 0.05], [0, 0.985, 0.505], "#f3f1e6", 0, 0.95).blob([0.07, 0.035, 0.03], [0, 0.80, -0.92], "#a3160f", 0, 0.8);
  for (const s of [-1, 1]) { b.tube([s * 0.085, 0.29, 0.62], [s * 0.07, 0.86, 0.42], 0.022, 0.026, STEEL, 0, 0.7).tube([s * 0.10, 0.30, -0.60], [s * 0.12, 0.66, -0.50], 0.022, 0.022, STEEL, 0, 0.6); b.box(0.03, 0.04, 0.46, [s * 0.10, 0.30, -0.36], DARK); b.tube([s * 0.1, 0.26, 0.1], [s * 0.3, 0.26, 0.1], 0.014, 0.014, RUBBER); }
  b.box(0.20, 0.17, 0.34, [0, 0.36, 0.02], "#6f7376", 0, 0.4).tube([0.13, 0.27, 0.02], [0.15, 0.36, -0.86], 0.028, 0.045, "#8b8f92", 0, 0.7, 8).tube([-0.04, 0.05, -0.05], [-0.14, 0.28, -0.05], 0.012, 0.012, DARK);
  b.tube([-0.12, 0.88, -0.62], [-0.12, 0.90, -0.92], 0.01, 0.01, DARK).tube([0.12, 0.88, -0.62], [0.12, 0.90, -0.92], 0.01, 0.01, DARK).tube([-0.12, 0.90, -0.92], [0.12, 0.90, -0.92], 0.01, 0.01, DARK);
  return b.box(0.19, 0.13, 0.012, [0, 0.62, -0.96], "#e9e7de", 0, 0.4, -0.2).bars(1.04, 0.44, 0.33).done();
}

/** Xe ga: sàn để chân, thân sau bầu. */
function scooter(): THREE.BufferGeometry {
  const b = new Builder().wheel(0.25, 0.05, 0.62, 3, "#5b5f63").wheel(0.25, 0.055, -0.58, 3, "#5b5f63");
  b.side([[0.34, 1.00], [0.46, 0.98], [0.55, 0.74], [0.50, 0.42], [0.42, 0.26], [0.32, 0.25], [0.38, 0.45], [0.41, 0.72]], 0.20, PAINT, 1, 0.8, 0.05); // mặt nạ
  b.side([[0.40, 0.30], [0.36, 0.22], [-0.30, 0.22], [-0.30, 0.31]], 0.17, DARK, 0, 0.25); // sàn
  b.side([[-0.10, 0.30], [-0.12, 0.70], [-0.30, 0.76], [-0.70, 0.80], [-0.94, 0.80], [-0.96, 0.70], [-0.80, 0.52], [-0.42, 0.40], [-0.28, 0.27]], 0.175, PAINT, 1, 0.8, 0.055); // thân sau
  b.side([[-0.04, 0.72], [-0.06, 0.79], [-0.30, 0.81], [-0.50, 0.85], [-0.84, 0.87], [-0.88, 0.80], [-0.50, 0.76]], 0.15, SEAT, 0, 0.35, 0.04);
  b.side([[0.90, 0.44], [0.80, 0.55], [0.58, 0.57], [0.42, 0.48], [0.46, 0.44], [0.62, 0.52], [0.80, 0.49]], 0.075, PAINT, 1, 0.8, 0.015).side([[-0.74, 0.54], [-0.94, 0.48], [-1.0, 0.36], [-0.96, 0.36], [-0.86, 0.48]], 0.07, DARK, 0, 0.3, 0.01);
  b.blob([0.15, 0.085, 0.10], [0, 1.03, 0.42], PAINT, 1, 0.8).blob([0.10, 0.06, 0.035], [0, 0.80, 0.555], "#f3f1e6", 0, 0.95, [8, 5], -0.25).blob([0.10, 0.04, 0.03], [0, 0.72, -0.955], "#a3160f", 0, 0.8).blob([0.07, 0.03, 0.03], [0, 1.03, 0.50], "#e8a33a", 0, 0.8);
  for (const s of [-1, 1]) b.tube([s * 0.085, 0.25, 0.62], [s * 0.05, 0.62, 0.50], 0.024, 0.024, DARK, 0, 0.6);
  b.box(0.12, 0.16, 0.42, [-0.13, 0.27, -0.44], "#4a4d50", 0, 0.4).tube([0.17, 0.25, -0.3], [0.18, 0.34, -0.80], 0.05, 0.06, "#3b3d40", 0, 0.5, 8).tube([0.03, 0.03, -0.18], [0.1, 0.24, -0.18], 0.013, 0.013, DARK);
  b.tube([-0.13, 0.86, -0.70], [-0.12, 0.92, -0.99], 0.012, 0.012, STEEL).tube([0.13, 0.86, -0.70], [0.12, 0.92, -0.99], 0.012, 0.012, STEEL).tube([-0.12, 0.92, -0.99], [0.12, 0.92, -0.99], 0.012, 0.012, STEEL);
  return b.box(0.19, 0.13, 0.012, [0, 0.58, -0.985], "#e9e7de", 0, 0.4, -0.2).bars(1.07, 0.42, 0.34).done();
}

function bicycle(): THREE.BufferGeometry {
  const b = new Builder().wheel(0.33, 0.018, 0.53, 9).wheel(0.33, 0.018, -0.50, 9), tube = (a: V3, c: V3, r = 0.016) => b.tube(a, c, r, r, PAINT, 1, 0.7);
  tube([0, 0.30, -0.06], [0, 0.78, -0.18]); tube([0, 0.30, -0.06], [0, 0.72, 0.36], 0.018); tube([0, 0.46, -0.10], [0, 0.82, 0.34]); tube([0, 0.70, 0.37], [0, 0.98, 0.29], 0.018);
  for (const s of [-1, 1]) { tube([s * 0.05, 0.33, 0.53], [0, 0.72, 0.36], 0.012); tube([s * 0.05, 0.33, -0.50], [s * 0.02, 0.72, -0.16], 0.009); tube([s * 0.05, 0.33, -0.50], [s * 0.03, 0.30, -0.06], 0.010); b.tube([s * 0.06, 0.95, 0.30], [s * 0.27, 1.0, 0.18], 0.011, 0.011, STEEL, 0, 0.8).tube([s * 0.27, 1.0, 0.18], [s * 0.28, 0.99, 0.08], 0.017, 0.017, RUBBER); b.box(0.09, 0.02, 0.07, [s * 0.13, 0.30 + s * 0.14, -0.06], RUBBER); }
  b.tube([-0.06, 0.95, 0.30], [0.06, 0.95, 0.30], 0.012, 0.012, STEEL, 0, 0.8).add(new THREE.CylinderGeometry(0.09, 0.09, 0.01, 12).rotateZ(Math.PI / 2).translate(0.04, 0.30, -0.06), STEEL, 0, 0.7);
  b.blob([0.075, 0.035, 0.13], [0, 0.88, -0.21], SEAT, 0, 0.3).tube([0, 0.78, -0.18], [0, 0.86, -0.20], 0.013, 0.013, STEEL, 0, 0.8).box(0.13, 0.012, 0.36, [0, 0.72, -0.44], STEEL, 0, 0.6);
  // Giỏ trước bằng nan.
  for (let i = 0; i < 5; i += 1) { b.box(0.30, 0.008, 0.22, [0, 0.72 + i * 0.05, 0.50], i ? "#7d8285" : "#5e6265", 0, 0.5); }
  return b.tube([0.02, 0.28, -0.14], [0.14, 0.01, -0.16], 0.008, 0.008, STEEL).done();
}

/** Xe đẩy hàng rong: khung sắt, tủ kính, mái bạt, hoa quả bày trên mặt. */
function cart(): THREE.BufferGeometry {
  const b = new Builder().wheel(0.27, 0.025, 0.42, 6).box(1.05, 0.05, 0.72, [0, 0.74, 0], "#b4b9bb", 0, 0.6).box(0.98, 0.34, 0.64, [0, 0.55, 0], PAINT, 1, 0.45);
  for (const x of [-0.48, 0.48]) for (const z of [-0.31, 0.31]) b.tube([x, 0, z], [x, 1.95, z], 0.015, 0.015, STEEL, 0, 0.6, 4);
  b.box(1.3, 0.03, 1.0, [0, 1.98, 0], PAINT, 1, 0.2).box(1.3, 0.16, 0.012, [0, 1.90, 0.5], "#efe9da").box(1.3, 0.16, 0.012, [0, 1.90, -0.5], "#efe9da").box(0.012, 0.16, 1.0, [0.65, 1.90, 0], PAINT, 1, 0.2).box(0.012, 0.16, 1.0, [-0.65, 1.90, 0], PAINT, 1, 0.2);
  b.box(0.46, 0.36, 0.30, [-0.26, 0.95, -0.12], "#bfd2d6", 0, 0.95).box(0.49, 0.03, 0.33, [-0.26, 1.14, -0.12], STEEL, 0, 0.6);
  const fruit = ["#d9a321", "#c4401f", "#7f9d2c", "#d9762b"]; for (let i = 0; i < 16; i += 1) b.blob([0.05, 0.047, 0.05], [0.10 + (i % 4) * 0.105, 0.80 + (i % 5 === 0 ? 0.05 : 0), -0.18 + Math.floor(i / 4) * 0.11], fruit[Math.floor(i / 4)]!, 0, 0.5, [6, 4]);
  return b.tube([-0.5, 0.80, -0.3], [-0.78, 0.86, -0.3], 0.013, 0.013, STEEL).tube([-0.5, 0.80, 0.3], [-0.78, 0.86, 0.3], 0.013, 0.013, STEEL).tube([-0.78, 0.86, -0.3], [-0.78, 0.86, 0.3], 0.015, 0.015, RUBBER).done();
}

/** Ghế nhựa thấp kiểu quán cóc. */
function stool(): THREE.BufferGeometry {
  const b = new Builder().box(0.25, 0.025, 0.25, [0, 0.275, 0], PAINT, 1, 0.55).box(0.27, 0.045, 0.27, [0, 0.245, 0], PAINT, 1, 0.55);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.tube([x * 0.145, 0, z * 0.145], [x * 0.115, 0.25, z * 0.115], 0.02, 0.026, PAINT, 1, 0.55, 4);
  for (const s of [-1, 1]) b.box(0.24, 0.025, 0.012, [0, 0.12, s * 0.13], PAINT, 1, 0.55).box(0.012, 0.025, 0.24, [s * 0.13, 0.12, 0], PAINT, 1, 0.55);
  return b.done();
}
function table(): THREE.BufferGeometry {
  const b = new Builder().box(0.60, 0.03, 0.46, [0, 0.485, 0], PAINT, 1, 0.55).box(0.55, 0.05, 0.41, [0, 0.45, 0], PAINT, 1, 0.5);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.tube([x * 0.27, 0, z * 0.20], [x * 0.24, 0.46, z * 0.17], 0.02, 0.026, PAINT, 1, 0.5, 4);
  // Cốc trà, ống đũa, chai tương ớt.
  b.tube([-0.14, 0.50, 0.05], [-0.14, 0.60, 0.05], 0.03, 0.036, "#c98a3a", 0, 0.9, 8).tube([0.10, 0.50, -0.09], [0.10, 0.60, -0.09], 0.03, 0.036, "#c98a3a", 0, 0.9, 8).tube([0.02, 0.50, 0.12], [0.02, 0.63, 0.12], 0.038, 0.04, "#8b5a2f", 0, 0.3, 8).tube([0.20, 0.50, 0.10], [0.20, 0.66, 0.10], 0.028, 0.022, "#b3231a", 0, 0.6, 8);
  return b.done();
}
/** Thùng rác nhựa có nắp và bánh. */
function bin(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.36, 0.29, 0.78, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1.12).translate(0, 0.47, 0);
  const b = new Builder().add(body, "#2f6b43", 0, 0.4).box(0.55, 0.05, 0.62, [0, 0.88, 0], "#26583a", 0, 0.4).box(0.50, 0.05, 0.50, [0, 0.925, 0.02], "#2f6b43", 0, 0.4).tube([-0.2, 0.93, -0.33], [0.2, 0.93, -0.33], 0.016, 0.016, "#26583a").box(0.24, 0.2, 0.01, [0, 0.55, 0.335], "#e9e7de", 0, 0.3, -0.09);
  for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10).rotateZ(Math.PI / 2).translate(s * 0.22, 0.09, -0.24), RUBBER, 0, 0.1);
  return b.done();
}
/** Chậu gốm trồng cây lá to. */
function pot(): THREE.BufferGeometry {
  const b = new Builder().add(new THREE.LatheGeometry([[0.0, 0.0], [0.14, 0.0], [0.19, 0.16], [0.22, 0.32], [0.245, 0.33], [0.245, 0.37], [0.20, 0.37], [0.19, 0.33], [0.0, 0.33]].map(([x, y]) => new THREE.Vector2(x, y)), 12), "#a4583a", 0, 0.3);
  for (let i = 0; i < 26; i += 1) {
    const turn = i * 2.4, out = 0.35 + 0.65 * ((i * 7) % 11) / 11, high = 0.42 + 0.40 * ((i * 5) % 13) / 13, leaf = new THREE.PlaneGeometry(0.09, 0.30, 2, 3), at = leaf.getAttribute("position");
    for (let k = 0; k < at.count; k += 1) { const x = at.getX(k), y = at.getY(k) + 0.15, t = y / 0.3; at.setXYZ(k, x * Math.sin(Math.PI * Math.min(0.08 + t * 0.92, 1)) * 1.15, 0.30 + y * 0.2 + high * t * 0.75 - t * t * 0.10, 0.05 + out * 0.34 * t + Math.abs(x) * 0.25); }
    leaf.computeVertexNormals(); const back = leaf.clone(); back.index!.array.reverse(); back.computeVertexNormals();
    const tone = ["#3f6b2a", "#4f7d33", "#35602c", "#5d8638"][i % 4]!; b.add(leaf.rotateY(turn), tone, 0, 0.35).add(back.rotateY(turn), tone, 0, 0.35);
  }
  return b.done();
}

/** Rào sắt chắn khán giả, dài 2 m theo trục x. */
export function fenceShape(): THREE.BufferGeometry {
  const b = new Builder(), tone = "#b9bec1";
  b.tube([-0.98, 1.06, 0], [0.98, 1.06, 0], 0.022, 0.022, tone, 0, 0.7).tube([-0.98, 0.20, 0], [0.98, 0.20, 0], 0.018, 0.018, tone, 0, 0.7, 5).box(1.80, 0.42, 0.012, [0, 0.72, 0.02], PAINT, 1, 0.3);
  for (let i = 0; i <= 12; i += 1) { const x = -0.98 + i * 1.96 / 12, end = i % 12 === 0; b.tube([x, end ? 0 : 0.2, 0], [x, 1.06, 0], end ? 0.022 : 0.009, end ? 0.022 : 0.009, tone, 0, 0.7, end ? 6 : 3); }
  for (const x of [-0.8, 0.8]) b.tube([x, 0.02, -0.28], [x, 0.02, 0.28], 0.016, 0.016, tone, 0, 0.7, 4);
  return b.done();
}

/** Sáu kiểu người đứng xem: khoanh tay, giơ hai tay, quay điện thoại, vỗ tay, phất cờ nhỏ, đội nón lá. */
export const PEOPLE = 6;
export function personShape(pose: number): THREE.BufferGeometry {
  const b = new Builder(), skin = "#c08a63", woman = pose % 2 === 1, tall = woman ? 0.94 : 1, y = (v: number) => v * tall, trouser = ["#23283a", "#3a3128", "#2b2c30", "#4a4f58", "#1f2f4a", "#54483a"][pose]!, wide = woman ? 0.92 : 1;
  for (const s of [-1, 1]) { const x = s * 0.09; b.tube([x * 1.15, y(0.07), 0], [x * 1.1, y(0.48), 0.012], 0.05, 0.062, trouser, 0, 0.1, 7).tube([x * 1.1, y(0.48), 0.012], [x, y(0.90), 0], 0.064, 0.088, trouser, 0, 0.1, 7).blob([0.045, 0.04, 0.12], [x * 1.15, 0.04, 0.045], ["#e8e6e0", "#5a3a2a", "#1c1c1e"][pose % 3]!, 0, 0.3, [6, 4]); }
  // Thân: các vòng bầu dục nối nhau từ hông lên vai.
  const rings: [number, number, number][] = [[0.86, 0.155, 0.105], [0.98, 0.158, 0.11], [1.12, 0.150 * wide, 0.108], [1.28, 0.180 * wide, 0.118], [1.40, 0.186 * wide, 0.100], [1.46, 0.105, 0.07], [1.485, 0.05, 0.048]];
  const torso = new THREE.CylinderGeometry(1, 1, 1, 10, rings.length - 1, true), at = torso.getAttribute("position");
  for (let i = 0; i < at.count; i += 1) { const row = rings[rings.length - 1 - Math.floor(i / 11)]!; at.setXYZ(i, at.getX(i) * row[1], y(row[0]), at.getZ(i) * row[2]); }
  torso.computeVertexNormals(); b.add(torso, PAINT, 1, 0.12);
  b.tube([0, y(1.45), 0], [0, y(1.56), 0.012], 0.05, 0.047, skin, 0, 0.3, 7).blob([0.076, 0.105, 0.092], [0, y(1.645), 0.015], skin, 0, 0.3, [9, 7]);
  if (pose === 5) b.add(new THREE.ConeGeometry(0.24, 0.17, 14, 1, true).translate(0, y(1.80), 0), "#d8c48c", 0, 0.3).add(new THREE.CircleGeometry(0.235, 14).rotateX(Math.PI / 2).translate(0, y(1.72), 0), "#8f7f55");
  b.blob([0.084, 0.090, 0.098], [0, y(1.685), -0.012], "#1b1614", 0, 0.45, [9, 6]); if (woman) b.blob([0.075, 0.17, 0.045], [0, y(1.55), -0.075], "#1b1614", 0, 0.45, [8, 6]);
  const arm = (s: number, elbow: V3, hand: V3) => { const shoulder: V3 = [s * 0.185 * wide, y(1.40), 0]; b.blob([0.058, 0.055, 0.056], shoulder, PAINT, 1, 0.12, [7, 5]).tube(shoulder, elbow, 0.052, 0.042, PAINT, 1, 0.12, 7).tube(elbow, hand, 0.036, 0.027, skin, 0, 0.3, 6).blob([0.036, 0.045, 0.036], hand, skin, 0, 0.3, [6, 4]); };
  const hang = (s: number) => arm(s, [s * 0.24, y(1.12), -0.03], [s * 0.24, y(0.87), 0.05]);
  if (pose === 0) { arm(1, [0.25, y(1.14), 0.03], [-0.08, y(1.18), 0.17]); arm(-1, [-0.25, y(1.14), 0.03], [0.08, y(1.21), 0.16]); }
  else if (pose === 1) { arm(1, [0.32, y(1.60), 0.05], [0.27, y(1.88), 0.08]); arm(-1, [-0.32, y(1.60), 0.05], [-0.25, y(1.86), 0.08]); }
  else if (pose === 2) { arm(1, [0.24, y(1.24), 0.16], [0.07, y(1.52), 0.32]); arm(-1, [-0.24, y(1.24), 0.16], [-0.07, y(1.52), 0.32]); b.box(0.16, 0.08, 0.012, [0, y(1.56), 0.34], "#15171a", 0, 0.8); }
  else if (pose === 3) { arm(1, [0.26, y(1.22), 0.12], [0.03, y(1.34), 0.28]); arm(-1, [-0.26, y(1.22), 0.12], [-0.03, y(1.34), 0.28]); }
  else if (pose === 4) { arm(1, [0.33, y(1.55), 0.08], [0.36, y(1.83), 0.12]); hang(-1); b.tube([0.36, y(1.75), 0.12], [0.40, y(2.25), 0.10], 0.008, 0.008, "#caa56a", 0, 0.3, 4).box(0.33, 0.22, 0.006, [0.57, y(2.13), 0.10], "#d2261c").box(0.075, 0.075, 0.010, [0.57, y(2.13), 0.10], "#f5cf2e"); }
  else { hang(1); arm(-1, [-0.25, y(1.15), 0.08], [-0.13, y(1.02), 0.2]); }
  return b.done();
}

export const streetShapes = (): THREE.BufferGeometry[] => [bike(), scooter(), bicycle(), cart(), stool(), table(), bin(), pot()];
