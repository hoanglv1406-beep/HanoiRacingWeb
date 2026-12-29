import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { CarView } from "../vehicle/carView";
import type { Vehicle } from "../vehicle/vehicle";
import { CAMERA_RAY } from "../world/colliders";

export const CAMERA_NAMES = ["Sau xe", "Nắp capo", "Trong xe"] as const;

/** Góc cúi (radian) của mắt trên nắp capo và trong xe. Vị trí mắt nằm trong thông số từng xe. */
const HOOD_TILT = -0.04, CABIN_TILT = -0.05;
const FACE_FORWARD = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

/** Ba camera lái xe. Luôn bám theo vị trí xe đã nội suy nên không rung ở màn hình trên 60 Hz. */
export class DriveCamera {
  mode = 0;
  /** Độ rung chung trong Cài đặt, nhân với độ rung riêng của xe. */
  shakeLevel = 1;
  private yaw = 0;
  private speed = 0;
  private reach = 1;
  private fresh = true;
  /** Độ rung còn lại, 0..1, tắt dần. */
  private shaking = 0;
  private clock = 0;
  /** Cao độ xe đã làm mượt: thân xe nảy lên xuống trong khung hình thay vì camera nảy theo. */
  private height = 0;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private readonly target = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly tilt = new THREE.Quaternion();
  private readonly forward = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  next(): string { this.mode = (this.mode + 1) % CAMERA_NAMES.length; this.fresh = true; return CAMERA_NAMES[this.mode]!; }
  /** Bỏ độ trễ, dùng khi xe vừa bị đặt sang chỗ khác. */
  snap(): void { this.fresh = true; this.shaking = 0; }
  /** Va càng mạnh càng rung, `strength` 0..1. */
  shake(strength: number): void { this.shaking = Math.min(1, Math.max(this.shaking, strength)); }

  update(dt: number, view: CarView, car: Vehicle, world: RAPIER.World): void {
    const { camera } = this;
    const ease = (rate: number) => (this.fresh ? 1 : 1 - Math.exp(-dt * rate));
    this.speed += (Math.abs(car.velocity.z) - this.speed) * ease(4);
    const fast = THREE.MathUtils.smoothstep(this.speed, 10, 60);
    if (this.mode === 0) this.chase(ease, view, car, world, fast);
    else {
      const { hoodEye, cabinEye } = car.spec.shape, hood = this.mode === 1, tilt = hood ? HOOD_TILT : CABIN_TILT;
      view.root.updateMatrixWorld(true);
      camera.position.fromArray(hood ? hoodEye : cabinEye).applyMatrix4(view.body.matrixWorld);
      camera.quaternion.copy(view.root.quaternion).multiply(view.body.quaternion).multiply(FACE_FORWARD).multiply(this.tilt.setFromAxisAngle(this.forward.set(1, 0, 0), tilt));
    }
    this.applyShake(dt, car);
    // Trong xe phải nhìn được vật cách mắt 10 cm.
    const near = this.mode === 2 ? 0.08 : 0.3, fov = (this.mode === 2 ? 66 : 58) + fast * 14;
    if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== near) { camera.fov = fov; camera.near = near; camera.updateProjectionMatrix(); }
    this.fresh = false;
  }

  private applyShake(dt: number, car: Vehicle): void {
    this.clock += dt;
    const size = this.shaking ** 1.5 * car.spec.shake * car.spec.cameraShake * this.shakeLevel;
    this.shaking = Math.max(0, this.shaking - dt * 2.4);
    if (size < 0.002) return;
    const wave = (speed: number, phase: number) => Math.sin(this.clock * speed + phase) * 0.6 + Math.sin(this.clock * speed * 1.7 + phase * 3) * 0.4;
    const { camera } = this, reach = this.mode === 0 ? 0.16 : 0.035;
    camera.position.x += wave(47, 1) * size * reach; camera.position.y += wave(53, 2) * size * reach; camera.position.z += wave(43, 4) * size * reach;
    camera.quaternion.multiply(this.tilt.setFromEuler(new THREE.Euler(wave(51, 5) * size * 0.022, wave(39, 6) * size * 0.018, wave(45, 7) * size * 0.03)));
  }

  private chase(ease: (rate: number) => number, view: CarView, car: Vehicle, world: RAPIER.World, fast: number): void {
    const { camera, target, back } = this;
    this.forward.set(0, 0, 1).applyQuaternion(view.root.quaternion);
    // Khi drift, camera nhìn theo hướng xe đang trôi và theo trễ hơn, nên thấy rõ đuôi xe văng ra.
    const drift = THREE.MathUtils.smoothstep(Math.abs(car.slipAngle), 0.12, 0.5);
    const wanted = Math.atan2(this.forward.x, this.forward.z) + car.slipAngle * (0.55 + 0.2 * drift);
    this.yaw += Math.atan2(Math.sin(wanted - this.yaw), Math.cos(wanted - this.yaw)) * ease(7 - 3.5 * drift);
    target.copy(view.root.position);
    this.height += (target.y - this.height) * ease(5);
    target.y = this.height + car.spec.shape.chase.height;
    back.set(-Math.sin(this.yaw), 0.27, -Math.cos(this.yaw)).normalize();
    // Càng nhanh góc nhìn càng mở (update), nên nhích lại gần một chút để xe vẫn chiếm 20-25% bề ngang.
    const distance = car.spec.shape.chase.distance - fast * 0.9;
    // Nhà chắn thì kéo camera lại gần ngay, hết chắn thì lùi ra từ từ.
    Object.assign(this.ray.origin, { x: target.x, y: target.y, z: target.z });
    Object.assign(this.ray.dir, { x: back.x, y: back.y, z: back.z });
    const hit = world.castRay(this.ray, distance + 0.4, true, undefined, CAMERA_RAY);
    const free = hit ? Math.max((hit.timeOfImpact - 0.4) / distance, 0.25) : 1;
    this.reach = free < this.reach ? free : this.reach + (free - this.reach) * ease(3);
    camera.position.copy(target).addScaledVector(back, distance * this.reach);
    target.x += Math.sin(this.yaw) * 2.2; target.z += Math.cos(this.yaw) * 2.2;
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
  }
}
