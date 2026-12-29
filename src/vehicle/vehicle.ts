import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { CAR_GROUPS, WHEEL_RAY } from "../world/colliders";
import { Drivetrain } from "./drivetrain";
import type { CarSpec } from "./sportCar";

export interface Controls { throttle: number; brake: number; /** -1 phải .. 1 trái */ steer: number; handbrake: boolean }
export const NO_INPUT: Readonly<Controls> = { throttle: 0, brake: 0, steer: 0, handbrake: false };

const GRAVITY = 9.81, AIR = 1.2, DEG = Math.PI / 180;
const SPRING_LENGTH = 0.32;
/** Đo thật từ Rapier 0.21: xung ngang mỗi bánh = 0,2 x khối lượng xe x vận tốc ngang x "stiffness". */
const RAPIER_SIDE = 0.2;
/** Trên mức này bốn bánh cộng lại sẽ sửa quá đà và rung. */
const MAX_SIDE_STIFFNESS = 0.6;
/** Đủ lớn để Rapier không cắt lực lần nữa: giới hạn bám đã tính ở đây. */
const NO_CLIP = 6;
/** sin của góc nghiêng (khoảng 9 độ) mà từ đó xe được kéo về thăng bằng. */
const UPRIGHT_FROM = 0.15;

const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;

/** Phần bám ngang theo góc trượt (lấy góc đỉnh làm đơn vị): tăng tới 1 rồi giảm dần còn `slide`. */
export function tireCurve(slip: number, slide: number): number {
  return slip < 1 ? Math.sin(slip * Math.PI / 2) : 1 + (slide - 1) * smooth(slip, 1, 4);
}

/** Góc lái tối đa (radian) giảm dần khi chạy nhanh. */
export function steerLimit(spec: Pick<CarSpec, "steerLow" | "steerHigh" | "steerFade">, speed: number): number {
  const t = 1 / (1 + (Math.abs(speed) * 3.6 / spec.steerFade) ** 2);
  return (spec.steerHigh + (spec.steerLow - spec.steerHigh) * t) * DEG;
}

export interface WheelState { x: number; z: number; front: boolean; load: number; slip: number; length: number; spin: number; contact: boolean; locked: boolean }

/** Tư thế xe tại một bước vật lý, để nội suy giữa hai bước. */
export class Pose {
  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  readonly lengths = [0, 0, 0, 0];
  readonly spins = [0, 0, 0, 0];
  steer = 0;

  copy(other: Pose): void { this.blend(other, other, 0); }
  blend(a: Pose, b: Pose, t: number): this {
    this.position.lerpVectors(a.position, b.position, t);
    this.rotation.slerpQuaternions(a.rotation, b.rotation, t);
    for (let i = 0; i < 4; i += 1) {
      this.lengths[i] = a.lengths[i]! + (b.lengths[i]! - a.lengths[i]!) * t;
      this.spins[i] = a.spins[i]! + (b.spins[i]! - a.spins[i]!) * t;
    }
    this.steer = a.steer + (b.steer - a.steer) * t;
    return this;
  }
}

/** Xe raycast của Rapier. Gốc thân xe nằm trên mặt đất, giữa xe; +z là mũi. */
export class Vehicle {
  readonly body: RAPIER.RigidBody;
  readonly drivetrain: Drivetrain;
  readonly wheels: WheelState[];
  /** Vận tốc theo trục xe (m/s): x sang trái, z tới trước. */
  readonly velocity = new THREE.Vector3();
  readonly previous = new Pose();
  readonly current = new Pose();
  steer = 0;
  /** Góc giữa hướng mũi xe và hướng chạy (radian), dương là đang trôi sang trái. */
  slipAngle = 0;
  reversing = false;
  braking = false;
  /** Khi đứng yên bánh cách điểm gắn chừng này; chênh lệch với giá trị này là độ nén. */
  readonly restLength = [0, 0, 0, 0];
  private readonly controller: RAPIER.DynamicRayCastVehicleController;
  private readonly spin = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();
  private readonly rotation = new THREE.Quaternion();
  private readonly push = new THREE.Vector3();
  private readonly turn = new THREE.Vector3();
  private readonly arm = new THREE.Vector3();

  constructor(world: RAPIER.World, readonly spec: CarSpec) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setCanSleep(false).setAngularDamping(0.15));
    // Khối dưới rộng nhất và nằm ngang trọng tâm: tì vào tường thì tường đẩy ngang, không hất lật xe.
    // Đáy khối cao hơn bó vỉa 15 cm nên leo vỉa hè không vướng gầm. Khối trên là khoang lái.
    for (const [shape, y, z] of [[RAPIER.ColliderDesc.roundCuboid(0.93, 0.05, 2.02, 0.12)!, 0.44, 0.24], [RAPIER.ColliderDesc.roundCuboid(0.62, 0.2, 1.2, 0.12)!, 0.8, 0]] as const) {
      world.createCollider(shape.setTranslation(0, y, z).setDensity(0).setCollisionGroups(CAR_GROUPS).setFriction(0.15).setRestitution(0.05), this.body);
    }
    this.drivetrain = new Drivetrain(spec);
    this.controller = world.createVehicleController(this.body);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;
    this.wheels = [[1, true], [-1, true], [1, false], [-1, false]].map(([side, front]) => ({
      x: (side as number) * spec.halfTrack, z: front ? spec.frontAxle : -spec.rearAxle, front: front as boolean,
      load: 0, slip: 0, length: SPRING_LENGTH, spin: 0, contact: false, locked: false,
    }));
    for (const { x, z } of this.wheels) {
      this.controller.addWheel({ x, y: 0.6, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SPRING_LENGTH, spec.wheelRadius);
    }
    this.applySpec();
    this.place({ x: 0, y: 0, z: 0 }, 0);
  }

  /** Gọi lại sau khi đổi thông số trong `spec`. */
  applySpec(): void {
    const { spec, controller } = this, { mass } = spec;
    this.body.setAdditionalMassProperties(mass, { x: 0, y: spec.massHeight, z: spec.massForward },
      { x: mass * 1.35, y: mass * 1.5, z: mass * 0.4 }, { x: 0, y: 0, z: 0, w: 1 }, true);
    const omega = 2 * Math.PI * spec.rideHz, stiffness = omega * omega / 4;
    const base = spec.frontAxle + spec.rearAxle;
    this.wheels.forEach((wheel, i) => {
      const share = (wheel.front ? spec.rearAxle + spec.massForward : spec.frontAxle - spec.massForward) / base;
      const sag = GRAVITY * share / (2 * stiffness);
      this.restLength[i] = SPRING_LENGTH - sag;
      controller.setWheelChassisConnectionPointCs(i, { x: wheel.x, y: spec.wheelRadius + SPRING_LENGTH - sag, z: wheel.z });
      controller.setWheelSuspensionStiffness(i, stiffness);
      controller.setWheelSuspensionCompression(i, spec.damping * omega / 2);
      controller.setWheelSuspensionRelaxation(i, spec.damping * omega / 2 * 1.15);
      controller.setWheelMaxSuspensionTravel(i, sag + spec.travel);
      controller.setWheelMaxSuspensionForce(i, mass * GRAVITY * 2.5);
      controller.setWheelFrictionSlip(i, NO_CLIP);
    });
  }

  /** Đặt xe đứng yên tại một điểm trên mặt đất, mũi quay theo `heading` (radian quanh trục đứng, 0 là +z). */
  place(at: THREE.Vector3Like, heading: number): void {
    this.body.setTranslation({ x: at.x, y: at.y + 0.02, z: at.z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0;
    this.drivetrain.reset();
    this.wheels.forEach((wheel, i) => { wheel.length = this.restLength[i]!; wheel.load = this.spec.mass * GRAVITY / 4; wheel.contact = false; });
    this.capture();
    this.previous.copy(this.current);
  }

  /** km/h, âm khi lùi. */
  get kmh(): number { return this.velocity.z * 3.6; }
  get heading(): number { const f = this.arm.set(0, 0, 1).applyQuaternion(this.current.rotation); return Math.atan2(f.x, f.z); }

  /** Góc lái tối đa ở tốc độ hiện tại (radian). */
  get steerRange(): number { return steerLimit(this.spec, this.velocity.z); }

  /** Gọi ngay trước world.step(). */
  step(dt: number, input: Controls): void {
    const { spec, controller, body, velocity, spin } = this;
    this.rotation.copy(body.rotation() as THREE.Quaternion);
    this.inverse.copy(this.rotation).invert();
    velocity.copy(body.linvel() as THREE.Vector3).applyQuaternion(this.inverse);
    spin.copy(body.angvel() as THREE.Vector3).applyQuaternion(this.inverse);
    const speed = Math.hypot(velocity.x, velocity.z);
    this.slipAngle = speed > 3 && velocity.z > 0 ? Math.atan2(velocity.x, velocity.z) : 0;

    // S là phanh khi đang tiến, là lùi khi đã dừng; W thì ngược lại.
    if (velocity.z > 1 || input.throttle > 0) this.reversing = velocity.z < -1 && this.reversing;
    else if (input.brake > 0 && velocity.z < 0.6) this.reversing = true;
    let throttle = this.reversing ? input.brake : input.throttle;
    const brake = this.reversing ? input.throttle : input.brake;
    if (brake > 0.05) throttle = 0;
    this.braking = brake > 0.05 || input.handbrake;

    this.updateSteer(dt, input.steer, speed);
    const rear = this.wheels[2]!, other = this.wheels[3]!;
    const drive = this.drivetrain.step(dt, velocity.z, input.handbrake ? 0 : throttle, this.reversing, rear.contact || other.contact);
    const holding = speed < 0.4 && throttle < 0.02;

    this.wheels.forEach((wheel, i) => {
      const angle = wheel.front ? this.steer : 0, cos = Math.cos(angle), sin = Math.sin(angle);
      // Vận tốc chỗ bánh chạm đất, theo trục xe rồi theo hướng lăn của bánh.
      const vx = velocity.x + spin.y * (wheel.z - spec.massForward) + spin.z * spec.massHeight;
      const vz = velocity.z - spin.y * wheel.x - spin.x * spec.massHeight;
      const roll = vx * sin + vz * cos, side = vx * cos - vz * sin;
      const slip = Math.atan2(Math.abs(side), Math.max(Math.abs(roll), 2.5)) / (spec.peakSlip * DEG);
      wheel.slip = wheel.contact ? slip : 0;
      const lateral = tireCurve(slip, spec.slideGrip);

      const grip = wheel.front ? spec.frontGrip : spec.rearGrip, most = grip * wheel.load;
      let pull = 0, hold = 0, cornering = 1;
      wheel.locked = false;
      if (!wheel.front && input.handbrake) {
        hold = Math.min(spec.handbrakeForce / 2, most);
        cornering = spec.handbrakeGrip;
        wheel.locked = speed > 0.5;
      } else if (brake > 0.05) {
        hold = Math.min(brake * spec.brakeForce * (wheel.front ? spec.brakeBias : 1 - spec.brakeBias) / 2, most * 0.97); // ABS
        cornering = Math.sqrt(1 - (0.72 * hold / Math.max(most, 1)) ** 2);
      } else if (!wheel.front) {
        // Chống trượt ga: phần bám đang dùng để ôm cua thì không dành cho kéo.
        const room = most * Math.sqrt(1 - (0.88 * lateral) ** 2) * 0.98;
        pull = clamp(drive / 2, -room, room);
        cornering = Math.sqrt(1 - (0.6 * pull / Math.max(most, 1)) ** 2) * (1 - spec.powerSlide * throttle * smooth(slip, 1, 2.2));
        if (pull === 0) hold = spec.engineBrake * spec.mass * GRAVITY / 2 * Math.min(1, this.drivetrain.rpm / spec.redline);
      }
      if (holding) hold = Math.max(hold, spec.mass);

      controller.setWheelSteering(i, angle);
      controller.setWheelEngineForce(i, pull);
      controller.setWheelBrake(i, pull === 0 ? hold * dt : 0);
      const wanted = most * lateral * cornering * dt;
      const stiffness = holding ? MAX_SIDE_STIFFNESS : Math.min(wanted / (RAPIER_SIDE * spec.mass * Math.max(Math.abs(side), 1e-3)), MAX_SIDE_STIFFNESS);
      controller.setWheelSideFrictionStiffness(i, stiffness);
      if (!wheel.locked) wheel.spin += roll / spec.wheelRadius * dt;
    });

    controller.updateVehicle(dt, undefined, WHEEL_RAY);

    // Rapier chỉ tính 10% mô-men nghiêng của lực ngang; trả lại phần còn thiếu để thân xe nghiêng đúng vật lý.
    let sideways = 0, contacts = 0;
    this.wheels.forEach((wheel, i) => {
      wheel.contact = controller.wheelIsInContact(i);
      wheel.load = Math.min(controller.wheelSuspensionForce(i) ?? 0, spec.mass * GRAVITY * 1.5);
      wheel.length = wheel.contact ? controller.wheelSuspensionLength(i)! : SPRING_LENGTH;
      contacts += wheel.contact ? 1 : 0;
      sideways += Math.cos(wheel.front ? this.steer : 0) * (controller.wheelSideImpulse(i) ?? 0);
    });
    // Trục bánh là -x: lực đẩy sang phải làm thân nghiêng sang trái.
    this.turn.set(0, 0, -sideways * 0.9 * spec.massHeight);
    // Hãm bớt khi văng đuôi quá đà, để drift cứu được bằng bàn phím.
    if (contacts > 0) this.turn.y = -spin.y * spec.spinDamping * smooth(Math.abs(this.slipAngle) / DEG, 8, 40) * spec.mass * 1.5 * dt;
    // Kéo thân xe về thăng bằng khi nghiêng quá mức mà hệ treo tự tạo ra được.
    const lean = this.arm.set(1, 0, 0).applyQuaternion(this.rotation).y;
    if (Math.abs(lean) > UPRIGHT_FROM) this.turn.z -= ((lean - Math.sign(lean) * UPRIGHT_FROM) * 45 + spin.z * 2) * spec.mass * dt;
    body.applyTorqueImpulse(this.turn.applyQuaternion(this.rotation), true);

    // Cản gió, cản lăn, lực ép.
    const v = velocity.length();
    if (v > 0.2) {
      const drag = 0.5 * AIR * spec.dragArea * v * v + (contacts ? spec.rolling * spec.mass * GRAVITY : 0);
      this.push.copy(velocity).multiplyScalar(-drag * dt / v);
      if (contacts) this.push.y -= 0.5 * AIR * spec.downforceArea * velocity.z * velocity.z * dt;
      body.applyImpulse(this.push.applyQuaternion(this.rotation), true);
    }
  }

  /** Gọi ngay sau world.step(). */
  afterStep(): void {
    this.previous.copy(this.current);
    this.capture();
  }

  private capture(): void {
    this.current.position.copy(this.body.translation() as THREE.Vector3);
    this.current.rotation.copy(this.body.rotation() as THREE.Quaternion);
    this.wheels.forEach((wheel, i) => { this.current.lengths[i] = wheel.length; this.current.spins[i] = wheel.spin; });
    this.current.steer = this.steer;
  }

  private updateSteer(dt: number, input: number, speed: number): void {
    const { spec } = this, most = steerLimit(spec, speed);
    const slide = smooth(Math.abs(this.slipAngle) / DEG, 4, 10);
    const target = clamp(input * most + this.slipAngle * spec.counterSteer * slide, -spec.steerLow * DEG, spec.steerLow * DEG);
    const returning = Math.abs(target) < Math.abs(this.steer) || target * this.steer < 0;
    const rate = (returning ? spec.steerReturn : spec.steerSpeed) * DEG * dt;
    this.steer += clamp(target - this.steer, -rate, rate);
  }
}
