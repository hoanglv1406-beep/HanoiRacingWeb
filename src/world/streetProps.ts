import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const tint = (geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry => {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry, { r, g, b } = new THREE.Color(color), count = plain.getAttribute("position").count, data = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) data.set([r, g, b], i * 3);
  plain.deleteAttribute("uv");
  return plain.setAttribute("color", new THREE.BufferAttribute(data, 3));
};
const lathe = (points: [number, number][], sides: number) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides);
/** Khối hộp vát cạnh nhẹ để cạnh bắt sáng. */
const slab = (w: number, h: number, d: number): THREE.BufferGeometry => {
  const c = 0.012, shape = new THREE.Shape([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => new THREE.Vector2(x! * (1 - 2 * c / w), y! * (1 - 2 * c / h))));
  return new THREE.ExtrudeGeometry(shape, { depth: d - 2 * c, bevelSize: c, bevelThickness: c, bevelSegments: 1, curveSegments: 1 }).translate(0, 0, -(d - 2 * c) / 2);
};

/** Cột đèn đường thép cao 9 m, cần vươn về +z. */
export const streetLamp = (): THREE.BufferGeometry => mergeGeometries([
  tint(lathe([[0.2, 0], [0.2, 0.05], [0.13, 0.08], [0.125, 0.9], [0.085, 1], [0.05, 8.6], [0.001, 8.62]], 10), "#8b9290"),
  tint(new THREE.CylinderGeometry(0.03, 0.042, 1.9, 7).rotateX(Math.PI / 2 - 0.17).translate(0, 8.68, 0.9), "#8b9290"),
  tint(slab(0.26, 0.1, 0.66).translate(0, 8.86, 2.0), "#5f6664"), tint(slab(0.19, 0.03, 0.5).translate(0, 8.8, 2.0), "#e9e6da"),
])!;

/** Đèn ven hồ: trụ gang đúc sơn xanh đen, bốn bóng cầu và một bóng trên đỉnh. */
export function lakeLamp(): THREE.BufferGeometry {
  const iron = "#26332f", parts = [tint(lathe([[0.23, 0], [0.23, 0.16], [0.17, 0.22], [0.15, 0.55], [0.18, 0.6], [0.1, 0.72], [0.06, 0.95], [0.052, 2.5], [0.085, 2.56], [0.05, 2.64], [0.04, 3.05], [0.075, 3.12], [0.06, 3.18]], 12), iron)];
  const globe = (x: number, y: number, z: number, r: number) => { parts.push(tint(new THREE.SphereGeometry(r, 12, 9).translate(x, y, z), "#f1eee4"), tint(lathe([[0.03, 0], [r * 0.62, 0.05], [r * 0.4, 0.09]], 8).translate(x, y - r - 0.03, z), iron)); };
  globe(0, 3.4, 0, 0.19);
  for (let i = 0; i < 4; i += 1) { const a = i * Math.PI / 2 + Math.PI / 4, x = Math.cos(a), z = Math.sin(a); globe(x * 0.46, 2.98, z * 0.46, 0.145); parts.push(tint(new THREE.CylinderGeometry(0.016, 0.022, 0.47, 6).rotateZ(-Math.PI / 2 + 0.35).rotateY(-a).translate(x * 0.24, 2.7, z * 0.24), iron)); }
  return mergeGeometries(parts)!;
}

/** Ghế đá có tựa, mặt ngồi nhìn về +z. */
export const stoneBench = (): THREE.BufferGeometry => mergeGeometries([
  tint(slab(1.5, 0.08, 0.42).translate(0, 0.44, 0.02), "#a9a6a0"), tint(slab(1.5, 0.4, 0.07).rotateX(-0.2).translate(0, 0.72, -0.21), "#b1aea8"),
  tint(slab(0.12, 0.42, 0.4).translate(-0.52, 0.2, 0), "#96938d"), tint(slab(0.12, 0.42, 0.4).translate(0.52, 0.2, 0), "#96938d"),
])!;

/** Hòn đá ven nước, bán kính khoảng 1: khối 20 mặt chia nhỏ một lần, đỉnh xô lệch, mặt phẳng gãy; phần dưới sẫm vì ẩm và rêu. */
export function shoreRock(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1), at = geometry.getAttribute("position"), color = new Float32Array(at.count * 3), dry = new THREE.Color("#7f7b70"), wet = new THREE.Color("#3f4432"), mix = new THREE.Color();
  for (let i = 0; i < at.count; i += 1) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), dent = 0.84 + 0.16 * Math.sin(x * 5.1 + z * 3.3 + 0.7) + 0.13 * Math.sin(y * 6.3 - x * 2.9);
    at.setXYZ(i, x * dent, y * dent, z * dent); mix.lerpColors(wet, dry, THREE.MathUtils.smoothstep(y, -0.1, 0.45)).multiplyScalar(0.85 + 0.3 * Math.abs(Math.sin(x * 9 + y * 7 + z * 5))).toArray(color, i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(color, 3)); geometry.deleteAttribute("uv"); geometry.computeVertexNormals(); return geometry;
}
