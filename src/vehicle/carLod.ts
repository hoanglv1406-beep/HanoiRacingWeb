import { MeshoptSimplifier } from "meshoptimizer";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CarSpec } from "./carSpec";
import type { CarPart } from "./carView";

/** Lưới giảm: số tam giác cả xe, và sai lệch tối đa so với bản đầy đủ (phần của cỡ từng mảnh). */
const REDUCED = 22000, REDUCED_ERROR = 0.02;
/** Hình khối đổ bóng của thân xe. Không ai thấy nó, chỉ thấy cái bóng. */
const CASTER = 1400;

const positions = (geometry: THREE.BufferGeometry, matrix?: THREE.Matrix4): Float32Array => {
  const source = geometry.getAttribute("position"), out = new Float32Array(source.count * 3), p = new THREE.Vector3();
  for (let i = 0; i < source.count; i += 1) { p.fromBufferAttribute(source, i); if (matrix) p.applyMatrix4(matrix); p.toArray(out, i * 3); }
  return out;
};
const indices = (geometry: THREE.BufferGeometry): Uint32Array => Uint32Array.from(geometry.index!.array);

/** Các mảnh của xe với ít tam giác hơn. Chỉ có bảng nối đỉnh là mới, đỉnh vẫn dùng chung nên không tốn thêm bộ nhớ đáng kể. */
export async function reduceParts(parts: readonly CarPart[]): Promise<CarPart[]> {
  await MeshoptSimplifier.ready;
  const total = parts.reduce((sum, { geometry, on }) => sum + geometry.index!.count / 3 * (on === "body" ? 1 : 4), 0), ratio = Math.min(1, REDUCED / total);
  return parts.map((part) => {
    const from = indices(part.geometry), [index] = MeshoptSimplifier.simplify(from, positions(part.geometry), 3, Math.min(from.length, Math.max(Math.floor(from.length * ratio / 3), 4) * 3), REDUCED_ERROR, ["Prune"]);
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(part.geometry.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(new THREE.BufferAttribute(part.geometry.getAttribute("position").count < 65536 ? Uint16Array.from(index) : index, 1));
    return { ...part, geometry };
  });
}

/** Khối đơn giản để đổ bóng: thân xe giảm mạnh cộng bốn bánh trụ, theo hệ trục gốc xe. */
export async function casterGeometry(parts: readonly CarPart[], spec: CarSpec): Promise<THREE.BufferGeometry> {
  await MeshoptSimplifier.ready;
  const points: Float32Array[] = [], faces: number[] = [];
  let base = 0;
  for (const { geometry, local, on, material } of parts) {
    if (on !== "body" || material.name === "Interior") continue;
    const at = positions(geometry, local); points.push(at);
    for (const i of indices(geometry)) faces.push(base + i);
    base += at.length / 3;
  }
  const all = new Float32Array(base * 3);
  points.reduce((offset, at) => { all.set(at, offset); return offset + at.length; }, 0);
  const [index] = MeshoptSimplifier.simplifySloppy(Uint32Array.from(faces), all, 3, null, Math.min(faces.length, CASTER * 3), 1);
  const body = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(all, 3)).setIndex(new THREE.BufferAttribute(index, 1)).toNonIndexed();
  const wheels = [0, 1, 2, 3].map((i) => new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.24, 14).rotateZ(Math.PI / 2)
    .translate((i % 2 ? -1 : 1) * spec.halfTrack, spec.wheelRadius, i < 2 ? spec.frontAxle : -spec.rearAxle).toNonIndexed());
  for (const wheel of wheels) for (const name of ["normal", "uv"]) wheel.deleteAttribute(name);
  return mergeGeometries([body, ...wheels])!;
}

/** Vật liệu cho khối chỉ để đổ bóng: không hiện trên màn hình. */
export const casterMaterial = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });

/** InstancedMesh đổ bóng phải có vật liệu bóng riêng: dùng chung với lưới thường thì three.js đổi shader qua lại mỗi khung hình. */
export function castInstanced(mesh: THREE.InstancedMesh, options: THREE.MeshDepthMaterialParameters = {}): void {
  mesh.castShadow = true;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial(options);
}
