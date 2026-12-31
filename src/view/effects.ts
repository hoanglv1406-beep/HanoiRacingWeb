import * as THREE from "three";
import type { CarEvent, Vehicle } from "../vehicle/vehicle";

/** Giới hạn cứng để không tụt FPS: hết chỗ thì hạt và vệt cũ nhất bị thay. */
const PARTICLES = 320;
const SKID_QUADS = 700;
const SKID_STEP = 0.3;
const SKID_WIDTH = 0.24;
/** Lốp quét nhanh hơn chừng này (m/s) mới để lại vệt và khói. */
const SKID_FROM = 2.2;

type Look = { color: THREE.Color; size: number; grow: number; life: number; alpha: number; /** Trọng lực, âm là bay lên. */ fall: number; drag: number };
const LOOKS = {
  smoke: { color: new THREE.Color("#d9dadb"), size: 0.5, grow: 2.6, life: 1.3, alpha: 0.42, fall: -0.7, drag: 2.2 },
  dust: { color: new THREE.Color("#b7a78c"), size: 0.35, grow: 1.9, life: 0.9, alpha: 0.6, fall: 0.6, drag: 3 },
  spray: { color: new THREE.Color("#c3ccd2"), size: 0.28, grow: 1.9, life: 0.55, alpha: 0.26, fall: 3.2, drag: 2.4 },
  spark: { color: new THREE.Color("#ffc65a"), size: 0.07, grow: -0.05, life: 0.4, alpha: 1, fall: 9.8, drag: 0.6 },
} satisfies Record<string, Look>;

const VERTEX = `attribute float size; attribute vec4 tint; varying vec4 vTint; uniform float scale;
void main() { vTint = tint; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = min(size * scale / max(-p.z, 0.3), 420.0); }`;
const FRAGMENT = `varying vec4 vTint;
void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = vTint.a * smoothstep(1.0, 0.1, d); if (a < 0.004) discard; gl_FragColor = vec4(vTint.rgb, a);
#include <colorspace_fragment>
}`;

/** Khói lốp, bụi, tia lửa. Tất cả trong một lần vẽ. */
class Particles {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly position = new Float32Array(PARTICLES * 3);
  private readonly velocity = new Float32Array(PARTICLES * 3);
  private readonly size = new Float32Array(PARTICLES);
  private readonly tint = new Float32Array(PARTICLES * 4);
  private readonly age = new Float32Array(PARTICLES).fill(Infinity);
  private readonly looks: Look[] = Array.from({ length: PARTICLES }, () => LOOKS.smoke);
  private next = 0;
  /** Trời tối thì khói bụi cũng tối; tia lửa thì không. */
  light = 1;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    for (const [name, array, width] of [["position", this.position, 3], ["size", this.size, 1], ["tint", this.tint, 4]] as const) {
      geometry.setAttribute(name, new THREE.BufferAttribute(array, width).setUsage(THREE.DynamicDrawUsage));
    }
    this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { scale: { value: 800 } }, transparent: true, depthWrite: false }));
    this.points.frustumCulled = false; this.points.renderOrder = 5;
  }

  get alive(): number { return this.age.reduce((n, age, i) => n + (age < this.looks[i]!.life ? 1 : 0), 0); }

  add(kind: keyof typeof LOOKS, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const i = this.next; this.next = (i + 1) % PARTICLES;
    this.position.set([x, y, z], i * 3); this.velocity.set([vx, vy, vz], i * 3);
    this.age[i] = 0; this.looks[i] = LOOKS[kind];
  }

  update(dt: number, scale: number): void {
    let last = -1;
    for (let i = 0; i < PARTICLES; i += 1) {
      const look = this.looks[i]!, t = (this.age[i]! += dt) / look.life;
      if (t >= 1) { this.size[i] = 0; this.tint[i * 4 + 3] = 0; continue; }
      last = i;
      const slow = Math.exp(-look.drag * dt);
      for (let k = 0; k < 3; k += 1) {
        this.velocity[i * 3 + k]! *= slow;
        if (k === 1) this.velocity[i * 3 + 1]! -= look.fall * dt;
        this.position[i * 3 + k]! += this.velocity[i * 3 + k]! * dt;
      }
      this.size[i] = Math.max(look.size + look.grow * t, 0.01);
      const light = look === LOOKS.spark ? 1 : this.light; this.tint.set([look.color.r * light, look.color.g * light, look.color.b * light, look.alpha * (1 - t) * Math.min(t * 12, 1)], i * 4);
    }
    // Không còn hạt nào thì khỏi vẽ, khỏi tải dữ liệu lên GPU.
    this.points.visible = last >= 0;
    if (last < 0) return;
    this.points.material.uniforms.scale!.value = scale;
    this.points.geometry.setDrawRange(0, last + 1);
    for (const [name, width] of [["position", 3], ["size", 1], ["tint", 4]] as const) {
      const attribute = this.points.geometry.getAttribute(name) as THREE.BufferAttribute;
      attribute.clearUpdateRanges(); attribute.addUpdateRange(0, (last + 1) * width); attribute.needsUpdate = true;
    }
  }
}

/** Vệt lốp: vòng tròn các ô tứ giác, một lần vẽ. */
class SkidMarks {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly position = new THREE.BufferAttribute(new Float32Array(SKID_QUADS * 12), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly color = new THREE.BufferAttribute(new Float32Array(SKID_QUADS * 16), 4).setUsage(THREE.DynamicDrawUsage);
  private next = 0;
  used = 0;
  /** Mép vệt gần nhất của từng bánh, null khi bánh đang lăn êm. */
  private readonly last: ({ x: number; y: number; z: number; ax: number; az: number; bx: number; bz: number; alpha: number } | null)[] = [];

  constructor() {
    const geometry = new THREE.BufferGeometry(), index: number[] = [];
    for (let i = 0; i < SKID_QUADS; i += 1) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
    geometry.setIndex(index); geometry.setAttribute("position", this.position); geometry.setAttribute("color", this.color); geometry.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: "#17171a", vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -2;
  }

  /** Bỏ dở vệt đang vẽ của xe thứ `car`, dùng khi xe bị đặt sang chỗ khác. */
  lift(car: number): void { for (let i = 0; i < 4; i += 1) this.last[car * 4 + i] = null; }

  trace(wheel: number, x: number, y: number, z: number, alpha: number): void {
    const last = this.last[wheel];
    if (alpha <= 0) { this.last[wheel] = null; return; }
    if (!last) { this.last[wheel] = { x, y, z, ax: NaN, az: NaN, bx: NaN, bz: NaN, alpha: 0 }; return; }
    const dx = x - last.x, dz = z - last.z, d = Math.hypot(dx, dz);
    if (d < SKID_STEP) return;
    // Leo vỉa hè hay nhảy xa thì ngắt vệt, không vẽ dải xiên lơ lửng.
    if (d > 3 || Math.abs(y - last.y) > 0.08) { this.last[wheel] = null; return; }
    const sx = -dz / d * SKID_WIDTH / 2, sz = dx / d * SKID_WIDTH / 2, i = this.next, up = 0.012;
    if (Number.isNaN(last.ax)) Object.assign(last, { ax: last.x + sx, az: last.z + sz, bx: last.x - sx, bz: last.z - sz });
    (this.position.array as Float32Array).set([last.ax, last.y + up, last.az, last.bx, last.y + up, last.bz, x + sx, y + up, z + sz, x - sx, y + up, z - sz], i * 12);
    (this.color.array as Float32Array).set([1, 1, 1, last.alpha, 1, 1, 1, last.alpha, 1, 1, 1, alpha, 1, 1, 1, alpha], i * 16);
    this.position.addUpdateRange(i * 12, 12); this.color.addUpdateRange(i * 16, 16);
    this.position.needsUpdate = true; this.color.needsUpdate = true;
    Object.assign(last, { x, y, z, ax: x + sx, az: z + sz, bx: x - sx, bz: z - sz, alpha });
    this.next = (i + 1) % SKID_QUADS;
    this.used = Math.max(this.used, i + 1);
    this.mesh.geometry.setDrawRange(0, this.used * 6);
  }
}

/** Mọi hiệu ứng nhìn thấy quanh xe. */
export class CarEffects {
  readonly group = new THREE.Group();
  private readonly particles = new Particles();
  private readonly skids = new SkidMarks();
  /** Vệt của các xe đối thủ để riêng: không đẩy mất vệt của mình, và không tốn gì khi chạy một mình. */
  private readonly others = new SkidMarks();
  private puff = 0;
  private wet = false;

  /** Đường ướt: bánh hắt nước, không khét lốp, vệt lốp mờ hẳn. */
  apply(light: number, wet: boolean): void { this.particles.light = light; this.wet = wet; this.skids.mesh.material.opacity = this.others.mesh.material.opacity = wet ? 0.25 : 1; }

  constructor() { this.group.add(this.skids.mesh, this.others.mesh, this.particles.points); }

  get stats(): { particles: number; skids: number } { return { particles: this.particles.alive, skids: this.skids.used + this.others.used }; }

  lift(car = 0): void { (car ? this.others : this.skids).lift(car); }

  /** Gọi sau mỗi bước vật lý, để vệt lốp liền mạch dù FPS thấp. `slot` là số thứ tự xe, 0 là xe người chơi. */
  trace(car: Vehicle, slot = 0): void {
    car.wheels.forEach(({ contact, scrub, load, point }, i) => {
      const alpha = contact ? Math.min((scrub - SKID_FROM) / 7, 1) * Math.min(load / (car.spec.mass * 2.4), 1) * 0.75 : 0;
      (slot ? this.others : this.skids).trace(slot * 4 + i, point.x, point.y, point.z, alpha);
    });
  }

  /** Gọi cho từng cú va. */
  hit({ kind, force, point: { x, y, z }, normal }: CarEvent, car: Vehicle): void {
    const spread = (size: number) => (Math.random() - 0.5) * size, { x: vx, z: vz } = car.body.linvel();
    if (kind === "kerb") {
      const count = Math.min(Math.round(force * 5), 14);
      for (let i = 0; i < count; i += 1) this.particles.add("dust", x + spread(0.4), y + 0.08, z + spread(0.4), vx * 0.25 + spread(2), 0.6 + Math.random() * force * 0.7, vz * 0.25 + spread(2));
      return;
    }
    // Đâm mạnh thì nhiều tia; quẹt dọc thì vài tia mỗi bước.
    const count = kind !== "scrape" ? Math.min(Math.round(force * 3), 45) : Math.random() < force / 25 ? 2 : 0;
    for (let i = 0; i < count; i += 1) {
      const kick = 1.5 + Math.random() * 3;
      this.particles.add("spark", x + spread(0.15), y + spread(0.3), z + spread(0.15), vx * 0.55 + normal.x * kick + spread(3), 0.8 + Math.random() * 3, vz * 0.55 + normal.z * kick + spread(3));
    }
    if (kind === "wall" && force > 4) for (let i = 0; i < Math.min(force, 12); i += 1) this.particles.add("dust", x + spread(0.8), y + spread(0.5), z + spread(0.8), normal.x * 1.5 + spread(2), 0.5 + Math.random(), normal.z * 1.5 + spread(2));
  }

  /** @param scale điểm ảnh cho một mét ở cách mắt 1 m */
  update(dt: number, cars: readonly Vehicle[], scale: number): void {
    this.puff += dt;
    if (this.puff > 0.03) {
      this.puff = 0;
      for (const car of cars) {
        const { x: vx, z: vz } = car.body.linvel(), fast = Math.hypot(vx, vz);
        car.wheels.forEach(({ contact, scrub, front, point }) => {
          if (this.wet) {
            // Nước bắn lên sau bánh: càng nhanh càng nhiều, bánh sau nhiều hơn.
            if (contact && Math.random() < (fast - 5) / (front ? 60 : 26)) this.particles.add("spray", point.x + (Math.random() - 0.5) * 0.25, point.y + 0.1, point.z + (Math.random() - 0.5) * 0.25, vx * 0.45 + (Math.random() - 0.5) * 2, 0.7 + Math.random() * Math.min(fast * 0.09, 2.6), vz * 0.45 + (Math.random() - 0.5) * 2);
            return;
          }
          // Bánh trước chỉ bốc khói khi trượt nhiều, để khói tập trung ở đuôi xe.
          if (!contact || Math.random() > (scrub - (front ? 6 : 3.5)) / 8) return;
          this.particles.add("smoke", point.x, point.y + 0.18, point.z, vx * 0.22 + (Math.random() - 0.5), 0.5 + Math.random() * 0.5, vz * 0.22 + (Math.random() - 0.5));
        });
      }
    }
    this.particles.update(dt, scale);
  }
}
