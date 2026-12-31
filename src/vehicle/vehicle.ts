import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { BUMPER_GROUPS, CAR_GROUPS, WHEEL_RAY } from "../world/colliders";
import { Drivetrain } from "./drivetrain";
import type { CarSpec } from "./carSpec";
import { loadGrip, sideShare, tireCurve } from "./tires";

export interface Controls { throttle: number; brake: number; /** -1 phải .. 1 trái */ steer: number; handbrake: boolean }
export const NO_INPUT: Readonly<Controls> = { throttle: 0, brake: 0, steer: 0, handbrake: false };

const GRAVITY = 9.81, AIR = 1.2, DEG = Math.PI / 180;
const SPRING_LENGTH = 0.32;
/** Tải mỗi bánh dùng để tính bám không vượt chừng này trọng lượng xe, để cú xóc không tạo ra lực bám vô lý. */
const MAX_LOAD = 0.62;
/** Xung mỗi bánh không quá mức làm vận tốc tại đó về 0 (tính theo khối lượng xe), để bốn bánh cộng lại không sửa quá đà. */
const STOP_SHARE = 0.2;
/** sin của góc nghiêng (khoảng 9 độ) mà từ đó xe được kéo về thăng bằng. */
const UPRIGHT_FROM = 0.15;

/** Xe có giới hạn góc văng: bắt đầu giữ lại từ phần này của góc tối đa, và hãm xoay mạnh cỡ nào (1/giây). */
const SLIDE_EASE = 0.3, SLIDE_CATCH = 14;

/** Bị kẹt là giữ ga mà gần như đứng yên (m/s) trong lúc thân xe tì vào tường, lâu hơn chừng này giây. */
const STUCK_SPEED = 0.6, STUCK_AFTER = 0.35;
/** Khi đó xe tự xoay mũi dọc theo tường với tốc độ này (radian/giây). */
const UNSTICK_TURN = 1.3;

const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;

/** Góc lái tối đa (radian) giảm dần khi chạy nhanh. */
export function steerLimit(spec: Pick<CarSpec, "steerLow" | "steerHigh" | "steerFade">, speed: number): number {
  const t = 1 / (1 + (Math.abs(speed) * 3.6 / spec.steerFade) ** 2);
  return (spec.steerHigh + (spec.steerLow - spec.steerHigh) * t) * DEG;
}

export interface WheelState { x: number; z: number; front: boolean; load: number; slip: number; length: number; spin: number; contact: boolean; locked: boolean;
  /** Vận tốc lốp quét trên mặt đường (m/s): 0 là lăn êm. Dùng cho khói, vệt lốp, tiếng rít. */
  scrub: number;
  /** Mặt đất vừa nhô lên (dương) hoặc hụt xuống dưới bánh ở bước này (m), 0 là không có bó vỉa. */
  rise: number;
  /** Chỗ bánh chạm đất, tọa độ game. */
  readonly point: THREE.Vector3 }

/** Một cú va để làm rung, tia lửa, bụi, tiếng động. `force` là vận tốc bị đổi (m/s). */
export interface CarEvent { kind: "wall" | "car" | "scrape" | "kerb"; force: number; point: THREE.Vector3; /** Hướng từ vật cản về phía xe. */ normal: THREE.Vector3 }
/**
 * Khối để xe va với xe: lăng trụ đứng, mọi loại xe cùng một khoảng cao độ. Mặt bên thẳng đứng nên hai xe chỉ đẩy ngang,
 * xe thấp không chui xuống gầm xe cao và xe cao không trèo lên. Bốn góc vát để quẹt nhau thì trượt ra chứ không móc vào nhau.
 */
const BUMPER_LOW = 0.2, BUMPER_HIGH = 0.9, BUMPER_CHAMFER = 0.45;
/** Cú va giữa hai xe chỉ được đẩy lên tối đa chừng này (m/s), và lắc thân xe chừng này (radian/giây). */
const CAR_LIFT = 0.15, CAR_TILT = 0.5;
/** Hiệu ứng chỉ cần các cú va gần nhất. */
const MAX_EVENTS = 24;
/** Mặt đất dưới bánh nhô lên đột ngột hơn chừng này (m) là bó vỉa. */
const KERB_STEP = 0.05;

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

/** Rapier dò tia bánh xe và tính giảm xóc; lực lốp tự tính ở đây. Gốc thân xe nằm trên mặt đất, giữa xe; +z là mũi. */
export class Vehicle {
  readonly body: RAPIER.RigidBody;
  readonly drivetrain: Drivetrain;
  readonly wheels: WheelState[];
  /** Các cú va từ lần đọc trước, nơi dùng tự xóa. */
  readonly events: CarEvent[] = [];
  /** Vận tốc theo trục xe (m/s): x sang trái, z tới trước. */
  readonly velocity = new THREE.Vector3();
  readonly previous = new Pose();
  readonly current = new Pose();
  steer = 0;
  /** Góc giữa hướng mũi xe và hướng chạy (radian), dương là đang trôi sang trái. */
  slipAngle = 0;
  reversing = false;
  /** 1 khi đang kéo phanh tay, giảm dần về 0 sau khi nhả: bánh sau hồi bám từ từ. */
  handbrakeHold = 0;
  braking = false;
  /** Chân ga mà máy đang nhận, 0..1; chỉ để làm tiếng máy. */
  pedal = 0;
  /** Khi đứng yên bánh cách điểm gắn chừng này; chênh lệch với giá trị này là độ nén. */
  readonly restLength = [0, 0, 0, 0];
  private readonly controller: RAPIER.DynamicRayCastVehicleController;
  /** Tải mỗi bánh khi đứng yên (N). */
  private readonly normalLoad = [0, 0, 0, 0];
  private readonly hulls: RAPIER.Collider[] = [];
  private readonly bumper: RAPIER.Collider;
  /** Vận tốc mà xe sẽ có sau bước này nếu không chạm vật gì. */
  private readonly wall = new THREE.Vector3();
  /** Vừa chạm tường trong bao nhiêu bước vật lý trở lại đây, và đã đứng kẹt bao lâu (giây). */
  private sinceWall = Infinity;
  private stuck = 0;
  /** Chiều đang tự xoay để gỡ kẹt, giữ nguyên tới khi thoát để tiến rồi lùi không xoay ngược lại. */
  private unstickSide = 0;
  private readonly free = new THREE.Vector3();
  private readonly spin = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();
  private readonly rotation = new THREE.Quaternion();
  private readonly push = new THREE.Vector3();
  private readonly turn = new THREE.Vector3();
  private readonly arm = new THREE.Vector3();

  /** Độ bám của mặt đường: 1 là khô, đường ướt thì ít hơn (WET_GRIP trong view/weather.ts). */
  surface = 1;

  constructor(private readonly world: RAPIER.World, readonly spec: CarSpec) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setCanSleep(false).setAngularDamping(0.15));
    // Khối dưới rộng nhất và nằm ngang trọng tâm: tì vào tường thì tường đẩy ngang, không hất lật xe.
    // Đáy khối cao hơn bó vỉa 15 cm nên leo vỉa hè không vướng gầm. Khối trên là khoang lái. Cả hai bo tròn 12 cm.
    const { halfWidth, nose, tail, hullHeight, cabin } = spec.shape, box = (x: number, y: number, z: number) => RAPIER.ColliderDesc.roundCuboid(x - 0.12, y - 0.12, z - 0.12, 0.12)!;
    for (const [shape, y, z] of [[box(halfWidth, 0.17, (nose + tail) / 2), hullHeight, (nose - tail) / 2], [box(cabin.halfWidth, cabin.halfHeight, cabin.halfLength), cabin.y, cabin.z]] as const) {
      this.hulls.push(world.createCollider(shape.setTranslation(0, y, z).setDensity(0).setCollisionGroups(CAR_GROUPS).setFriction(0.15), this.body));
    }
    const corner = BUMPER_CHAMFER, outline = [[halfWidth, nose - corner], [halfWidth - corner, nose], [corner - halfWidth, nose], [-halfWidth, nose - corner], [-halfWidth, corner - tail], [corner - halfWidth, -tail], [halfWidth - corner, -tail], [halfWidth, corner - tail]] as const;
    this.bumper = world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(outline.flatMap(([x, z]) => [x, BUMPER_LOW, z, x, BUMPER_HIGH, z])))!
      .setDensity(0).setCollisionGroups(BUMPER_GROUPS).setFriction(0.08).setRestitution(0.15), this.body);
    this.drivetrain = new Drivetrain(spec);
    this.controller = world.createVehicleController(this.body);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;
    this.wheels = [[1, true], [-1, true], [1, false], [-1, false]].map(([side, front]) => ({
      x: (side as number) * spec.halfTrack, z: front ? spec.frontAxle : -spec.rearAxle, front: front as boolean,
      load: 0, slip: 0, length: SPRING_LENGTH, spin: 0, contact: false, locked: false, scrub: 0, rise: 0, point: new THREE.Vector3(),
    }));
    for (const { x, z } of this.wheels) {
      this.controller.addWheel({ x, y: 0.6, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SPRING_LENGTH, spec.wheelRadius);
    }
    this.applySpec();
    this.place({ x: 0, y: 0, z: 0 }, 0);
  }

  /** Bỏ xe khỏi thế giới vật lý, dùng khi đổi xe. Sau đó không được gọi gì nữa. */
  dispose(): void { this.world.removeVehicleController(this.controller); this.world.removeRigidBody(this.body); }

  /** Gọi lại sau khi đổi thông số trong `spec`. */
  applySpec(): void {
    const { spec, controller } = this, { mass } = spec;
    this.body.setAdditionalMassProperties(mass, { x: 0, y: spec.massHeight, z: spec.massForward },
      { x: mass * 1.35, y: mass * 1.5, z: mass * 0.4 }, { x: 0, y: 0, z: 0, w: 1 }, true);
    // Không gọi thì tới hết bước vật lý kế tiếp Rapier vẫn coi xe nặng 0 kg, và hệ treo tính với số 0 đó sẽ hỏng luôn về sau.
    this.body.recomputeMassPropertiesFromColliders();
    // Tường có độ nảy 0 và Rapier lấy trung bình hai bên, nên độ nảy thật bằng một nửa số này.
    for (const hull of this.hulls) hull.setRestitution(Math.min(0.36 * spec.bounce, 1));
    const omega = 2 * Math.PI * spec.rideHz, stiffness = omega * omega / 4;
    const base = spec.frontAxle + spec.rearAxle;
    this.wheels.forEach((wheel, i) => {
      const share = (wheel.front ? spec.rearAxle + spec.massForward : spec.frontAxle - spec.massForward) / base;
      const sag = GRAVITY * share / (2 * stiffness);
      this.restLength[i] = SPRING_LENGTH - sag;
      this.normalLoad[i] = mass * GRAVITY * share / 2;
      controller.setWheelChassisConnectionPointCs(i, { x: wheel.x, y: spec.wheelRadius + SPRING_LENGTH - sag, z: wheel.z });
      controller.setWheelSuspensionStiffness(i, stiffness);
      controller.setWheelSuspensionCompression(i, spec.damping * omega / 2);
      controller.setWheelSuspensionRelaxation(i, spec.damping * omega / 2 * 1.15);
      controller.setWheelMaxSuspensionTravel(i, sag + spec.travel);
      controller.setWheelMaxSuspensionForce(i, mass * GRAVITY * 2.5);
      // Rapier không tính ma sát lốp: mọi lực dọc và ngang do step() đặt.
      controller.setWheelFrictionSlip(i, 0);
      controller.setWheelSideFrictionStiffness(i, 0);
    });
  }

  /** Đặt xe đứng yên tại một điểm trên mặt đất, mũi quay theo `heading` (radian quanh trục đứng, 0 là +z). */
  place(at: THREE.Vector3Like, heading: number): void {
    this.body.setTranslation({ x: at.x, y: at.y + 0.02, z: at.z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0; this.handbrakeHold = 0; this.stuck = 0; this.unstickSide = 0; this.sinceWall = Infinity;
    this.drivetrain.reset();
    for (const wheel of this.wheels) wheel.point.set(at.x, at.y, at.z);
    this.wheels.forEach((wheel, i) => { wheel.length = this.restLength[i]!; wheel.load = this.spec.mass * GRAVITY / 4; wheel.contact = false; wheel.scrub = 0; });
    this.free.set(0, 0, 0); this.events.length = 0;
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
    this.braking = brake > 0.05 || input.handbrake; this.pedal = throttle;

    this.updateSteer(dt, input.steer, speed);
    const rear = this.wheels[2]!, other = this.wheels[3]!;
    const drive = this.drivetrain.step(dt, velocity.z, input.handbrake ? 0 : throttle, this.reversing, spec.frontDrive === 1 ? this.wheels[0]!.contact || this.wheels[1]!.contact : rear.contact || other.contact);
    // 0 là văng thoải mái, 1 là đã tới góc văng tối đa của xe này.
    const slideStop = spec.slideLimit < 90 ? smooth(Math.abs(this.slipAngle) / DEG, spec.slideLimit * SLIDE_EASE, spec.slideLimit) : 0;
    const holding = speed < 0.4 && throttle < 0.02;
    this.handbrakeHold = input.handbrake ? 1 : Math.max(0, this.handbrakeHold - dt / Math.max(spec.gripRecovery, 0.02));

    controller.updateVehicle(dt, undefined, WHEEL_RAY);
    let contacts = 0;
    this.wheels.forEach((wheel, i) => {
      const grounded = wheel.contact;
      wheel.rise = 0;
      wheel.contact = controller.wheelIsInContact(i);
      wheel.load = Math.min(controller.wheelSuspensionForce(i) ?? 0, spec.mass * GRAVITY * MAX_LOAD);
      wheel.length = wheel.contact ? controller.wheelSuspensionLength(i)! : SPRING_LENGTH;
      wheel.locked = !wheel.front && input.handbrake && speed > 0.5;
      const angle = wheel.front ? this.steer : 0, cos = Math.cos(angle), sin = Math.sin(angle);
      controller.setWheelSteering(i, angle);
      // Vận tốc chỗ bánh chạm đất, theo trục xe rồi theo hướng lăn của bánh.
      const vx = velocity.x + spin.y * (wheel.z - spec.massForward) + spin.z * spec.massHeight;
      const vz = velocity.z - spin.y * wheel.x - spin.x * spec.massHeight;
      const roll = vx * sin + vz * cos, side = vx * cos - vz * sin;
      if (!wheel.contact) { wheel.slip = 0; wheel.scrub = 0; if (!wheel.locked) wheel.spin += roll / spec.wheelRadius * dt; return; }
      contacts += 1;
      const { x: px, y: py, z: pz } = wheel.point, normal = controller.wheelContactNormal(i)!;
      wheel.point.copy(controller.wheelContactPoint(i) as THREE.Vector3);
      const rise = wheel.point.y - py + (normal.x * (wheel.point.x - px) + normal.z * (wheel.point.z - pz)) / Math.max(normal.y, 0.5);
      wheel.rise = grounded && Math.abs(rise) > KERB_STEP ? Math.min(rise, 0.2) : 0;

      const slip = Math.atan2(Math.abs(side), Math.max(Math.abs(roll), 2.5)) / (spec.peakSlip * DEG);
      wheel.slip = slip;
      const curve = tireCurve(slip, spec.slideGrip), grip = wheel.load * loadGrip(wheel.load, this.normalLoad[i]!, spec.loadSensitivity);
      const along = spec.traction * this.surface * grip;
      let across = (wheel.front ? spec.frontGrip : spec.rearGrip) * this.surface * grip * curve;
      let pull = 0, hold = 0, wheelspin = 0;
      const driven = wheel.front ? spec.frontDrive : 1 - spec.frontDrive; // phần lực kéo của cầu này
      if (wheel.locked) hold = Math.min(spec.handbrakeForce / 2, along * 0.9);
      else if (brake > 0.05) {
        hold = Math.min(brake * spec.brakeForce * (wheel.front ? spec.brakeBias : 1 - spec.brakeBias) / 2, along * 0.97); // ABS
        across *= sideShare(0.72 * hold / Math.max(along, 1));
      } else if (driven > 0) {
        // Bám đường thì chống trượt ga chừa phần cho ôm cua; đuôi đã văng thì để máy kéo bánh trượt, nhờ vậy ga giữ được drift.
        const sliding = smooth(slip, 1, 2), room = along * (0.98 * sideShare(0.88 * curve) * (1 - sliding) + 0.78 * sliding);
        pull = clamp(drive * driven / 2, -room, room);
        across *= sideShare((0.6 + (spec.powerSlide - 0.6) * sliding) * Math.abs(pull) / Math.max(along, 1));
        wheelspin = sliding * smooth(Math.abs(drive) * driven / 2 / Math.max(along, 1), 0.5, 1.2) * 6;
        if (pull === 0) hold = driven * spec.engineBrake * spec.mass * GRAVITY / 2 * Math.min(1, this.drivetrain.rpm / spec.redline);
      }
      if (!wheel.front) across *= 1 + (spec.handbrakeGrip - 1) * this.handbrakeHold * (1 - slideStop);
      if (holding) { hold = Math.max(hold, spec.mass * 2); across = Math.max(across, grip); }
      wheel.scrub = Math.max(wheel.locked ? Math.hypot(roll, side) : 0, slip > 1 ? Math.abs(side) : 0, wheelspin);

      const stop = STOP_SHARE * spec.mass;
      const forward = pull * dt - Math.sign(roll) * Math.min(hold * dt, stop * Math.abs(roll));
      const sideways = -Math.sign(side) * Math.min(across * dt, stop * Math.abs(side));
      this.push.set(forward * sin + sideways * cos, 0, forward * cos - sideways * sin).applyQuaternion(this.rotation);
      body.applyImpulseAtPoint(this.push, wheel.point, true);
      if (!wheel.locked) wheel.spin += (roll + Math.sign(drive) * wheelspin) / spec.wheelRadius * dt;
    });

    // Leo chéo: từng bánh vấp riêng, bánh kia cùng trục còn ở dưới, nên cú đá lệch một bên và lắc hơn.
    this.wheels.forEach((wheel, i) => { if (wheel.rise !== 0) this.kerb(wheel, wheel.rise, speed, Math.abs(this.wheels[i ^ 1]!.rise) > 0 ? 1 : 1.9); });

    this.turn.set(0, 0, 0);
    // Hãm bớt khi văng đuôi quá đà, để drift cứu được bằng bàn phím.
    if (contacts > 0) this.turn.y = -spin.y * spec.assist * spec.spinDamping * smooth(Math.abs(this.slipAngle) / DEG, 8, 40) * spec.mass * 1.5 * dt;
    if (contacts > 0 && spin.y * this.slipAngle < 0) this.turn.y -= spin.y * Math.min(slideStop * SLIDE_CATCH * dt, 1) * spec.mass * 1.5;
    // Lúc thoát drift, mũi xe quật ngược về nhanh hơn mức lốp chịu được thì hãm lại, để đuôi không văng sang phía kia.
    if (contacts > 0 && spin.y * this.slipAngle > 0) {
      const extra = Math.max(0, Math.abs(spin.y) - GRAVITY * spec.rearGrip * this.surface / Math.max(speed, 5));
      this.turn.y -= Math.sign(spin.y) * extra * Math.min(1, spec.assist * spec.spinDamping * 2.5 * dt) * spec.mass * 1.5;
    }
    // Kéo thân xe về thăng bằng khi nghiêng quá mức mà hệ treo tự tạo ra được.
    const lean = this.arm.set(1, 0, 0).applyQuaternion(this.rotation).y;
    if (Math.abs(lean) > UPRIGHT_FROM) this.turn.z -= ((lean - Math.sign(lean) * UPRIGHT_FROM) * 45 + spin.z * 2) * spec.mass * dt;
    body.applyTorqueImpulse(this.turn.applyQuaternion(this.rotation), true);

    this.unstick(dt, speed, brake > 0.05 || input.handbrake ? 0 : throttle * (this.reversing ? -1 : 1), input.steer);

    // Cản gió, cản lăn, lực ép.
    const v = velocity.length();
    if (v > 0.2) {
      const drag = 0.5 * AIR * spec.dragArea * v * v + (contacts ? spec.rolling * spec.mass * GRAVITY : 0);
      this.push.copy(velocity).multiplyScalar(-drag * dt / v);
      if (contacts) this.push.y -= 0.5 * AIR * spec.downforceArea * velocity.z * velocity.z * dt;
      body.applyImpulse(this.push.applyQuaternion(this.rotation), true);
    }
    this.free.copy(body.linvel() as THREE.Vector3); this.free.y -= GRAVITY * dt;
  }

  /**
   * Gỡ kẹt: xe nằm ngang phố hẹp, mũi hoặc đuôi tì vào tường thì bẻ lái không đủ chỗ để quay đầu.
   * Giữ ga hoặc giữ lùi thì xe tự xoay dần cho song song với tường rồi chạy ra được.
   */
  private unstick(dt: number, speed: number, push: number, steer: number): void {
    this.sinceWall += dt;
    const pressed = this.sinceWall < 0.1 && Math.abs(push) > 0.3 && speed < STUCK_SPEED + UNSTICK_TURN * 2;
    this.stuck = pressed && (speed < STUCK_SPEED || this.stuck > STUCK_AFTER) ? this.stuck + dt : Math.max(0, this.stuck - dt * 0.25);
    if (this.stuck === 0) this.unstickSide = 0;
    if (!pressed || this.stuck < STUCK_AFTER) return;
    // Pháp tuyến tường theo trục xe: thành phần ngang cho biết quay phía nào thì gần song song hơn.
    const across = this.arm.copy(this.wall).applyQuaternion(this.inverse).x * Math.sign(push);
    // Tường đã nằm bên hông: xe song song với phố rồi, xoay nữa là quay tròn.
    if (Math.abs(across) > 0.8) { this.stuck = 0; return; }
    if (this.unstickSide === 0) this.unstickSide = Math.abs(across) > 0.12 ? Math.sign(across) : Math.sign(steer * push) || 1;
    if (this.body.angvel().y * this.unstickSide < UNSTICK_TURN) this.body.applyTorqueImpulse({ x: 0, y: this.unstickSide * this.spec.mass * 1.5 * 14 * dt, z: 0 }, true);
  }

  /** Bánh leo hoặc rơi khỏi bó vỉa. Tia dò "nhảy" thẳng lên mặt trên nên phải tự thêm cú đá của lốp vào cạnh đá: càng nhanh càng mạnh, và mất ít tốc độ. */
  private kerb(wheel: WheelState, rise: number, speed: number, single: number): void {
    const { spec, body } = this, size = rise / 0.15, quarter = spec.mass / 4;
    let kick = 0.35 * Math.abs(size);
    if (rise > 0) {
      kick = (0.35 + 0.085 * speed) * size * single * spec.bounce;
      const { x, z } = body.linvel(), slow = 0.045 * spec.kerbDrag * size * quarter;
      this.push.set(-x * slow, kick * quarter, -z * slow);
      body.applyImpulseAtPoint(this.push, wheel.point, true);
    }
    this.emit("kerb", kick, wheel.point, UP);
  }

  private emit(kind: CarEvent["kind"], force: number, point: THREE.Vector3Like, normal: THREE.Vector3): void {
    if (this.events.length >= MAX_EVENTS) this.events.shift();
    this.events.push({ kind, force, point: new THREE.Vector3().copy(point), normal: normal.clone() });
  }

  /** Dò xem thân xe có đang chạm tường không, và cú va mạnh cỡ nào. */
  private feelWalls(): void {
    const { body, world, free, push, arm } = this;
    let touching = false;
    for (const hull of this.hulls) world.contactPairsWith(hull, (other) => world.contactPair(hull, other, (manifold) => {
      if (touching || manifold.numSolverContacts() === 0) return;
      const { x, y, z } = manifold.normal();
      if (Math.abs(y) > 0.7) return; // chạm gầm, không phải tường
      arm.copy(manifold.solverContactPoint(0)! as THREE.Vector3); push.set(x, y, z); touching = true;
    }));
    if (!touching) return;
    const now = body.linvel(), dx = now.x - free.x, dy = now.y - free.y, dz = now.z - free.z, force = Math.hypot(dx, dz);
    if (push.dot(this.turn.set(dx, 0, dz)) < 0) push.negate();
    this.wall.copy(push); this.sinceWall = 0;
    // Tường chỉ được đẩy ngang: không để cú va hất xe lên trời.
    if (dy > 1) body.setLinvel({ x: now.x, y: free.y + 1, z: now.z }, true);
    if (force > 0.8) this.emit("wall", force, arm, push);
    else if (Math.hypot(now.x, now.z) > 1.5) this.emit("scrape", Math.hypot(now.x, now.z), arm, push);
  }

  /** Va với xe khác: ghi lại cú va, và không cho nó hất xe lên. */
  private feelCars(): void {
    const { body, world, free, push, arm } = this;
    let touching = false;
    world.contactPairsWith(this.bumper, (other) => world.contactPair(this.bumper, other, (manifold) => {
      if (touching || manifold.numSolverContacts() === 0) return;
      arm.copy(manifold.solverContactPoint(0)! as THREE.Vector3); push.copy(manifold.normal() as THREE.Vector3); touching = true;
    }));
    if (!touching) return;
    const now = body.linvel(), dx = now.x - free.x, dz = now.z - free.z, force = Math.hypot(dx, dz), turn = body.angvel();
    if (push.dot(this.turn.set(dx, 0, dz)) < 0) push.negate();
    if (now.y > free.y + CAR_LIFT) body.setLinvel({ x: now.x, y: free.y + CAR_LIFT, z: now.z }, true);
    body.setAngvel({ x: clamp(turn.x, -CAR_TILT, CAR_TILT), y: clamp(turn.y, -4, 4), z: clamp(turn.z, -CAR_TILT, CAR_TILT) }, true);
    if (force > 0.8) this.emit("car", force, arm, push);
    else if (Math.hypot(now.x, now.z) > 1.5) this.emit("scrape", Math.hypot(now.x, now.z) * 0.5, arm, push);
  }

  /** Gọi ngay sau world.step(). */
  afterStep(): void {
    this.feelWalls(); this.feelCars();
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
    // Không bấm gì thì trợ lái tự trả lái theo hướng xe đang trôi. Đánh lái ngược thì được bẻ quá hướng trôi một chút, đủ để đỡ đuôi xe.
    const help = this.slipAngle * spec.assist * spec.counterSteer * slide;
    const aim = input * this.slipAngle > 0 && slide > 0 ? help + input * Math.max(most * (1 - slide * 0.5), Math.abs(this.slipAngle) * 1.15 - Math.abs(help)) : help + input * most;
    const target = clamp(aim, -spec.steerLow * DEG, spec.steerLow * DEG);
    // Trả lái và đỡ đuôi xe thì vô lăng quay nhanh hơn lúc bẻ vào cua.
    const returning = slide > 0.5 || Math.abs(target) < Math.abs(this.steer) || target * this.steer < 0;
    const rate = (returning ? spec.steerReturn : spec.steerSpeed) * DEG * dt;
    this.steer += clamp(target - this.steer, -rate, rate);
  }
}
