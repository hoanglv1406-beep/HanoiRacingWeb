import * as THREE from "three";
import { castInstanced, casterMaterial } from "./carLod";
import type { CarSpec } from "./carSpec";
import { type CarPart, type CarView, leanBody, placeWheel, tailGlow } from "./carView";
import { Pose, type Vehicle } from "./vehicle";

/** Xe xa camera hơn chừng này (m) thì không vẽ: nhỏ hơn vài điểm ảnh và luôn khuất sau nhà. */
const FAR = 420;
/** Xe đối thủ gần hơn chừng này (m) mới đáng vẽ lưới đầy đủ. */
const NEAR = 16;
/** Xe nằm sau lưng camera quá chừng này (m) thì không vẽ. */
const BEHIND = 7;

/** Xe có lớp sơn đen sẵn trong ảnh (SUV): nhân màu vào vẫn đen, nên thay hẳn màu ở vùng sơn tối, giữ nguyên lưới tản nhiệt và nẹp mạ sáng. */
function paintOver(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `
      float shade = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
      float coat = smoothstep(0.0012, 0.0024, shade) * (1.0 - smoothstep(0.03, 0.06, shade));
      diffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb * (0.55 + 18.0 * shade), coat);`);
  };
  material.customProgramCacheKey = () => "son-lai";
}

/** Một xe trong đội: thân vật lý và màu sơn. */
export interface FleetCar { car: Vehicle; color: THREE.Color; pose: Pose }

/**
 * Hình của mọi xe đối thủ cùng một loại. Mỗi vật liệu là một InstancedMesh nên năm xe tốn số lượt vẽ bằng một xe,
 * dùng chung lưới và ảnh với xe người chơi nên gần như không tốn thêm bộ nhớ.
 */
export class Fleet {
  readonly group = new THREE.Group();
  /** Lưới đầy đủ cho xe ở sát, lưới giảm cho xe còn lại. */
  private readonly sets: { shown: number; braking: number; parts: { mesh: THREE.InstancedMesh; part: CarPart; per: number; paint: boolean; /** Đèn phanh lúc sáng: chỉ vẽ cho xe đang phanh. */ lit: boolean }[] }[] = [];
  private readonly caster: THREE.InstancedMesh;
  private readonly order: { rival: FleetCar; distance: number }[] = [];
  /** Số xe được vẽ lưới đầy đủ, theo mức đồ họa. */
  full = 2;
  /** Vật liệu đèn hậu lúc không phanh: sáng hơn khi trời tối. */
  private readonly running: THREE.MeshStandardMaterial[] = [];
  private readonly shadow: THREE.InstancedMesh;
  private readonly root = new THREE.Matrix4();
  private readonly body = new THREE.Matrix4();
  private readonly out = new THREE.Matrix4();
  private readonly lean = new THREE.Euler();
  private readonly quaternion = new THREE.Quaternion();
  private readonly flat = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly spot = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(view: CarView, private readonly spec: CarSpec, size: number, black: boolean, reduced: readonly CarPart[]) {
    let parts: (typeof this.sets)[number]["parts"] = [];
    const add = (part: CarPart, material: THREE.Material, paint = false, lit = false) => {
      const per = part.on === "body" ? 1 : 4, mesh = new THREE.InstancedMesh(part.geometry, material, size * per);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.renderOrder = material.transparent ? 1 : 0; mesh.receiveShadow = true;
      if (paint) mesh.setColorAt(0, new THREE.Color("#ffffff"));
      this.group.add(mesh); parts.push({ mesh, part, per, paint, lit });
    };
    // Bản sao riêng cho đội xe (ảnh vẫn dùng chung): thân xe người chơi vẽ thường, đội xe vẽ instancing. Chung vật liệu thì three.js đổi shader qua lại
    // mỗi khung hình, sinh gần 20 MB rác mỗi giây, và cứ vài giây lại khựng vì dọn rác.
    const own = new Map<THREE.Material, THREE.Material>(), copy = (material: THREE.Material) => { let mine = own.get(material); if (!mine) own.set(material, mine = material.clone()); return mine; };
    const paints = new Map<THREE.Material, THREE.MeshStandardMaterial>(), glow = new Map<string, THREE.MeshStandardMaterial>();
    const shade = (part: CarPart, value: number) => { const key = `${part.material.uuid} ${value}`; let mine = glow.get(key); if (!mine) { mine = part.material.clone(); mine.emissiveIntensity = value; glow.set(key, mine); } return mine; };
    for (const list of [view.parts(), reduced]) { this.sets.push({ shown: 0, braking: 0, parts: parts = [] }); for (const part of list) {
      const { name } = part.material, paint = name === "Paint 1 Carmine" || name === "Paint";
      if (paint) { let coat = paints.get(part.material); if (!coat) { coat = part.material.clone(); coat.color.set("#ffffff"); if (black) paintOver(coat); paints.set(part.material, coat); } add(part, coat, true); }
      else if (name === "Brakelight" || name === "Reverselight") {
        // Xe người chơi đổi độ sáng ngay trên vật liệu của nó, nên đội xe phải có vật liệu riêng.
        const dim = shade(part, name === "Brakelight" ? tailGlow(false, 0) : 0.06); add(part, dim);
        if (name === "Brakelight") { this.running.push(dim); add(part, shade(part, tailGlow(true, 0)), false, true); }
      } else add(part, copy(part.material));
    } }
    this.caster = new THREE.InstancedMesh(view.caster, casterMaterial(), size);
    this.caster.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.caster.frustumCulled = false; castInstanced(this.caster); this.group.add(this.caster);
    this.shadow = new THREE.InstancedMesh(view.shadow.geometry, view.shadow.material.clone(), size);
    this.shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.shadow.frustumCulled = false; this.shadow.renderOrder = -1;
    this.group.add(this.shadow);
  }

  /** Đèn hậu bật 0..1 theo kiểu trời. */
  set lamps(value: number) { for (const material of this.running) material.emissiveIntensity = tailGlow(false, value); }

  /** Số xe đang vẽ. */
  get drawn(): number { return this.group.visible ? this.shadow.count : 0; }

  /** Gọi mỗi khung hình, sau khi `pose` của từng xe đã nội suy. */
  update(cars: readonly FleetCar[], camera: THREE.Camera): void {
    const { spec, root, body, out, look, spot } = this;
    let all = 0, near = 0;
    for (const set of this.sets) { set.shown = 0; set.braking = 0; }
    this.order.length = 0;
    camera.getWorldDirection(look);
    for (const rival of cars) {
      spot.copy(rival.pose.position).sub(camera.position);
      if (spot.lengthSq() < FAR * FAR && spot.dot(look) > -BEHIND) this.order.push({ rival, distance: spot.length() });
    }
    this.order.sort((a, b) => a.distance - b.distance);
    for (const { rival: { car, color, pose }, distance } of this.order) {
      const set = this.sets[distance < NEAR && near < this.full ? 0 : 1]!, { shown, braking } = set;
      if (set === this.sets[0]) near += 1;
      root.compose(pose.position, pose.rotation, this.one);
      body.multiplyMatrices(root, out.makeRotationFromEuler(leanBody(this.lean, pose, spec, car.restLength)));
      for (const { mesh, part, per, paint, lit } of set.parts) {
        if (lit) { if (car.braking) mesh.setMatrixAt(braking, out.multiplyMatrices(body, part.local)); continue; }
        if (per === 1) mesh.setMatrixAt(shown, out.multiplyMatrices(body, part.local));
        else for (let i = 0; i < 4; i += 1) mesh.setMatrixAt(shown * 4 + i, placeWheel(out, i, pose, spec, car.restLength, part.local, part.on === "wheel").premultiply(root));
        if (paint) mesh.setColorAt(shown, color);
      }
      const [fl, fr, rl, rr] = car.wheels.map(({ point }) => point.y) as [number, number, number, number], forward = spot.set(0, 0, 1).applyQuaternion(pose.rotation);
      this.flat.set(Math.atan2(rl + rr - fl - fr, 2 * (spec.frontAxle + spec.rearAxle)), Math.atan2(forward.x, forward.z), Math.atan2(fl + rl - fr - rr, 4 * spec.halfTrack), "YXZ");
      this.caster.setMatrixAt(all, root);
      this.shadow.setMatrixAt(all, out.compose(spot.set(pose.position.x, (fl + fr + rl + rr) / 4 + 0.02, pose.position.z), this.quaternion.setFromEuler(this.flat), this.one));
      all += 1; set.shown += 1; if (car.braking) set.braking += 1;
    }
    this.group.visible = all > 0;
    this.shadow.count = this.caster.count = all; this.shadow.instanceMatrix.needsUpdate = this.caster.instanceMatrix.needsUpdate = true;
    for (const { shown, braking, parts } of this.sets) for (const { mesh, per, paint, lit } of parts) {
      mesh.count = (lit ? braking : shown) * per; mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = true;
      if (paint) mesh.instanceColor!.needsUpdate = true;
    }
  }
}
