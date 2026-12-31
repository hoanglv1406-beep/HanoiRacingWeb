import * as THREE from "three";
import type { CarSpec } from "../vehicle/carSpec";
import { LAMPLIGHT } from "../world/ambient";
import { WET_MIRRORED } from "../world/lake";
import { fitPoints, glowMaterial } from "../world/lamps";

/** Một xe cần đèn: `mine` là xe người chơi, có đèn pha thật. */
export interface LitCar { spec: CarSpec; position: THREE.Vector3; rotation: THREE.Quaternion; ground: number; braking: boolean; mine: boolean; /** Các điểm trên dải đèn hậu, và độ nghiêng của thân, xem CarView. */ tail: readonly THREE.Vector3[]; lean: THREE.Euler }

const CARS = 6, DOTS = 8, FRONT = new THREE.Color("#fff0d8"), REAR = new THREE.Color("#ff1a0c");
/**
 * Đèn xe. Xe người chơi: đèn pha thật trong shader (LAMPLIGHT). Các xe khác: hai vệt sáng giả nằm trên mặt đường và các đốm nằm đúng trên cụm đèn.
 * Hai lượt vẽ cho cả sáu xe.
 */
export class CarLights {
  readonly group = new THREE.Group();
  private readonly dots: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pools: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly forward = new THREE.Vector3(); private readonly right = new THREE.Vector3(); private readonly up = new THREE.Vector3(); private readonly at = new THREE.Vector3(); private readonly dummy = new THREE.Object3D(); private readonly tone = new THREE.Color(); private readonly tilt = new THREE.Quaternion();
  /** 0 tắt; mưa ban ngày bật yếu hơn đêm. `wet`: vệt đỏ kéo dài trên đường ướt. */
  private power = 0; private wet = false;

  constructor() {
    const dots = new THREE.BufferGeometry(); for (const [name, width] of [["position", 3], ["look", 4]] as const) dots.setAttribute(name, new THREE.BufferAttribute(new Float32Array(CARS * DOTS * width), width).setUsage(THREE.DynamicDrawUsage));
    this.dots = new THREE.Points(dots, glowMaterial()); this.dots.material.uniforms.uNight = { value: 1 }; this.dots.frustumCulled = false; this.dots.renderOrder = 6; fitPoints(this.dots); this.dots.layers.enable(WET_MIRRORED);
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, side: THREE.DoubleSide,
      vertexShader: "varying vec2 vUv; varying vec3 vTone; void main() { vUv = uv; vTone = instanceColor; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }",
      // Loe dần ra xa: v = 0 ở sát xe.
      fragmentShader: "varying vec2 vUv; varying vec3 vTone; void main() { float a = 1.0 - vUv.y, wide = mix(0.42, 1.0, a), x = abs(vUv.x * 2.0 - 1.0) / wide; float s = max(exp(-x * x * 3.2) - 0.041, 0.0) * smoothstep(0.0, 0.10, a) * pow(1.0 - a, 1.5); gl_FragColor = vec4(vTone * s, 1.0); }",
    }), CARS * 2);
    this.pools.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CARS * 6), 3); this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.pools.frustumCulled = false; this.pools.renderOrder = 3;
    this.group.add(this.dots, this.pools); this.group.name = "đèn xe"; this.apply(0, false);
  }

  apply(power: number, wet: boolean): void { this.power = power; this.wet = wet; this.group.visible = power > 0; LAMPLIGHT.uBeam.value = power * 8; }

  update(cars: readonly LitCar[], camera: THREE.Camera): void {
    const { power, forward, right, up, at, dummy, dots, pools, tone, tilt } = this; if (!power) return;
    const where = dots.geometry.getAttribute("position") as THREE.BufferAttribute, look = dots.geometry.getAttribute("look") as THREE.BufferAttribute; let n = 0, m = 0;
    for (const { spec: { shape: { halfWidth, nose, tail } }, position, rotation, ground, braking, mine, tail: strip, lean } of cars.slice(0, CARS)) {
      forward.set(0, 0, 1).applyQuaternion(rotation); right.set(-1, 0, 0).applyQuaternion(rotation); up.set(0, 1, 0).applyQuaternion(rotation);
      if (mine) { LAMPLIGHT.uBeamAt.value.copy(position).addScaledVector(forward, nose - 0.25).addScaledVector(up, 0.68); LAMPLIGHT.uBeamWay.value.copy(forward).addScaledVector(up, -0.012).normalize(); LAMPLIGHT.uBeamUp.value.copy(up); }
      // Đốm chỉ thấy khi nhìn từ phía đèn chiếu ra.
      const facing = at.copy(camera.position).sub(position).normalize().dot(forward);
      const dot = (size: number, color: THREE.Color, seen: number) => { where.setXYZ(n, at.x, at.y, at.z); tone.copy(color); look.setXYZW(n, size, tone.r * seen, tone.g * seen, tone.b * seen); n += 1; };
      const front = mine ? 0 : THREE.MathUtils.smoothstep(facing, 0.05, 0.5) * power * 1.5, rear = THREE.MathUtils.smoothstep(-facing, 0.05, 0.4);
      if (front > 0.01) for (const side of [1, -1]) { at.copy(position).addScaledVector(forward, nose - 0.12).addScaledVector(right, side * (halfWidth - 0.28)).addScaledVector(up, 0.66); dot(0.55, FRONT, front); }
      // Đèn hậu: ba đốm chồng nhau dọc theo dải đèn. Dời nhẹ về phía camera để vỏ xe quanh đèn không cắt mất nửa quầng.
      tilt.setFromEuler(lean).premultiply(rotation);
      if (rear > 0.01) for (const spot of strip) { at.copy(spot).applyQuaternion(tilt).add(position); at.lerp(camera.position, Math.min(0.22 / Math.max(at.distanceTo(camera.position), 1), 0.2)); dot(braking ? 0.4 : 0.24, REAR, rear * (braking ? 0.35 + 0.75 * power : 0.34 * power)); }
      const heading = Math.atan2(forward.x, forward.z), pool = (length: number, width: number, from: number, color: THREE.Color, strength: number) => {
        dummy.position.set(position.x, ground + 0.035, position.z).addScaledVector(at.set(Math.sin(heading), 0, Math.cos(heading)), from + Math.sign(from) * length / 2); dummy.rotation.set(0, heading + (from > 0 ? 0 : Math.PI), 0); dummy.scale.set(width, 1, length); dummy.updateMatrix();
        pools.setMatrixAt(m, dummy.matrix); pools.setColorAt(m, tone.copy(color).multiplyScalar(strength)); m += 1;
      };
      if (!mine) pool(17, 6.5, nose - 0.4, FRONT, 0.30 * power);
      pool(this.wet ? 7 : 4, 2.6, -tail + 0.3, REAR, power * (braking ? 0.45 : 0.09) * (this.wet ? 0.45 : 1));
    }
    dots.geometry.setDrawRange(0, n); where.needsUpdate = look.needsUpdate = true; dots.visible = n > 0; pools.count = m; pools.visible = m > 0; pools.instanceMatrix.needsUpdate = true; pools.instanceColor!.needsUpdate = true;
  }
}
