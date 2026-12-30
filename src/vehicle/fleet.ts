import * as THREE from "three";
import type { CarSpec } from "./carSpec";
import { type CarPart, type CarView, leanBody, placeWheel } from "./carView";
import { Pose, type Vehicle } from "./vehicle";

/** Xe xa camera hơn chừng này (m) thì không vẽ: nhỏ hơn vài điểm ảnh và luôn khuất sau nhà. */
const FAR = 420;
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
  private readonly parts: { mesh: THREE.InstancedMesh; part: CarPart; per: number; paint: boolean; /** Đèn phanh lúc sáng: chỉ vẽ cho xe đang phanh. */ lit: boolean }[] = [];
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

  constructor(view: CarView, private readonly spec: CarSpec, size: number, black: boolean) {
    const add = (part: CarPart, material: THREE.Material, paint = false, lit = false) => {
      const per = part.on === "body" ? 1 : 4, mesh = new THREE.InstancedMesh(part.geometry, material, size * per);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.renderOrder = material.transparent ? 1 : 0;
      if (paint) mesh.setColorAt(0, new THREE.Color("#ffffff"));
      this.group.add(mesh); this.parts.push({ mesh, part, per, paint, lit });
    };
    // Bản sao riêng cho đội xe (ảnh vẫn dùng chung): thân xe người chơi vẽ thường, đội xe vẽ instancing. Chung vật liệu thì three.js đổi shader qua lại
    // mỗi khung hình, sinh gần 20 MB rác mỗi giây, và cứ vài giây lại khựng vì dọn rác.
    const own = new Map<THREE.Material, THREE.Material>(), copy = (material: THREE.Material) => { let mine = own.get(material); if (!mine) own.set(material, mine = material.clone()); return mine; };
    for (const part of view.parts()) {
      const { name } = part.material, paint = name === "Paint 1 Carmine" || name === "Paint";
      if (paint) { const own = part.material.clone(); own.color.set("#ffffff"); if (black) paintOver(own); add(part, own, true); }
      else if (name === "Brakelight" || name === "Reverselight") {
        // Xe người chơi đổi độ sáng ngay trên vật liệu của nó, nên đội xe phải có vật liệu riêng.
        const off = part.material.clone(); off.emissiveIntensity = name === "Brakelight" ? 0.45 : 0.06; add(part, off);
        if (name === "Brakelight") { const on = part.material.clone(); on.emissiveIntensity = 9; add(part, on, false, true); }
      } else add(part, copy(part.material));
    }
    this.shadow = new THREE.InstancedMesh(view.shadow.geometry, view.shadow.material.clone(), size);
    this.shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.shadow.frustumCulled = false; this.shadow.renderOrder = -1;
    this.group.add(this.shadow);
  }

  /** Số xe đang vẽ. */
  get drawn(): number { return this.group.visible ? this.shadow.count : 0; }

  /** Gọi mỗi khung hình, sau khi `pose` của từng xe đã nội suy. */
  update(cars: readonly FleetCar[], camera: THREE.Camera): void {
    const { spec, root, body, out, look, spot } = this;
    let shown = 0, braking = 0;
    camera.getWorldDirection(look);
    for (const { car, color, pose } of cars) {
      spot.copy(pose.position).sub(camera.position);
      if (spot.lengthSq() > FAR * FAR || spot.dot(look) < -BEHIND) continue;
      root.compose(pose.position, pose.rotation, this.one);
      body.multiplyMatrices(root, out.makeRotationFromEuler(leanBody(this.lean, pose, spec, car.restLength)));
      for (const { mesh, part, per, paint, lit } of this.parts) {
        if (lit) { if (car.braking) mesh.setMatrixAt(braking, out.multiplyMatrices(body, part.local)); continue; }
        if (per === 1) mesh.setMatrixAt(shown, out.multiplyMatrices(body, part.local));
        else for (let i = 0; i < 4; i += 1) mesh.setMatrixAt(shown * 4 + i, placeWheel(out, i, pose, spec, car.restLength, part.local, part.on === "wheel").premultiply(root));
        if (paint) mesh.setColorAt(shown, color);
      }
      const [fl, fr, rl, rr] = car.wheels.map(({ point }) => point.y) as [number, number, number, number], forward = spot.set(0, 0, 1).applyQuaternion(pose.rotation);
      this.flat.set(Math.atan2(rl + rr - fl - fr, 2 * (spec.frontAxle + spec.rearAxle)), Math.atan2(forward.x, forward.z), Math.atan2(fl + rl - fr - rr, 4 * spec.halfTrack), "YXZ");
      this.shadow.setMatrixAt(shown, out.compose(spot.set(pose.position.x, (fl + fr + rl + rr) / 4 + 0.02, pose.position.z), this.quaternion.setFromEuler(this.flat), this.one));
      shown += 1; if (car.braking) braking += 1;
    }
    this.group.visible = shown > 0;
    this.shadow.count = shown; this.shadow.instanceMatrix.needsUpdate = true;
    for (const { mesh, per, paint, lit } of this.parts) {
      mesh.count = (lit ? braking : shown) * per; mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = true;
      if (paint) mesh.instanceColor!.needsUpdate = true;
    }
  }
}
