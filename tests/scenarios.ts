import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { expect } from "vitest";
import { STEP } from "../src/core/fixedStep";
import { SPORT_CAR } from "../src/vehicle/sportCar";
import { type Controls, NO_INPUT, type Vehicle } from "../src/vehicle/vehicle";
import { GROUND_GROUPS, SOLID_GROUPS } from "../src/world/colliders";
import { flatPad, launch } from "./harness";
import { KeyboardDrifter } from "./keyboardDriver";

/** Các bài đo dùng chung cho mọi xe, trên bãi phẳng. */
const DEG = Math.PI / 180;

const ground = (car: Vehicle) => { const v = car.body.linvel(); return Math.hypot(v.x, v.z) * 3.6; };
function shove(car: Vehicle, kmh: number) {
  const h = car.heading, v = kmh / 3.6;
  car.body.setLinvel({ x: Math.sin(h) * v, y: 0, z: Math.cos(h) * v }, true);
}
/** Độ nghiêng (độ) theo trục dọc và trục ngang. */
const tilt = (car: Vehicle) => { const e = new THREE.Euler().setFromQuaternion(car.current.rotation, "YXZ"); return [Math.abs(e.x) / DEG, Math.abs(e.z) / DEG] as const; };

/** Mười lần drift: tốc độ vào, bên rẽ và thời gian giữ Space khác nhau, như người chơi thật. */
const TRIES = Array.from({ length: 10 }, (_, i) => ({ kmh: 55 + i * 4.5, side: (i % 2 ? -1 : 1) as 1 | -1, tap: [0.35, 0.5, 0.65][i % 3]! }));

export function drift(assist: number, spec = SPORT_CAR) {
  return TRIES.map(({ kmh, side, tap }) => {
    const { car, run } = flatPad({ assist }, spec);
    launch(car, kmh); run(0.3, { throttle: 0.5 });
    const driver = new KeyboardDrifter(side, tap);
    let input = driver.drive(car);
    run(10, () => input, () => { input = driver.drive(car); return !Number.isNaN(driver.recovered); });
    const ok = driver.best >= 2 && driver.peak < 75 && driver.recovered < 3;
    console.info(`drift ${assist ? "có" : "không"} trợ lái, vào ${kmh.toFixed(0)} km/h, Space ${tap} s: ${ok ? "ĐẠT" : "hỏng"}, giữ 20-40 độ ${driver.best.toFixed(1)} s, đỉnh ${driver.peak.toFixed(0)} độ, thoát ${driver.recovered.toFixed(1)} s, ra ${car.kmh.toFixed(0)} km/h`);
    return { ok, best: driver.best, peak: driver.peak };
  });
}

/** Chạy theo cung tròn 90 độ bán kính `radius`, giữ ga đều; trả về độ trượt ra ngoài. */
export function corner(kmh: number, radius: number, spec = SPORT_CAR) {
  const { car, run } = flatPad({}, spec);
  car.place({ x: 0, y: 0, z: 0 }, 0); launch(car, kmh);
  const speed = kmh / 3.6, center = { x: radius, z: 30 };
  let wide = 0, slip = 0, g = 0, front = 0;
  const steer = () => {
    const { x, z } = car.current.position, look = 4 + speed * 0.3;
    // Điểm ngắm trên đường: thẳng 30 m, cung 90 độ sang trái, rồi thẳng.
    let s = z < center.z ? z : x > center.x ? center.z + radius * Math.PI / 2 + x - center.x : center.z + radius * Math.atan2(z - center.z, center.x - x);
    s += look;
    const a = (s - center.z) / radius, [tx, tz] = a < 0 ? [0, s] : a < Math.PI / 2 ? [center.x - radius * Math.cos(a), center.z + radius * Math.sin(a)] : [center.x + s - center.z - radius * Math.PI / 2, center.z + radius];
    const e = Math.atan2(tx - x, tz - z) - car.heading;
    return Math.max(-1, Math.min(1, Math.atan(2 * (spec.frontAxle + spec.rearAxle) * Math.sin(e) / look) * 1.3 / car.steerRange));
  };
  run(12, () => ({ steer: steer(), throttle: car.velocity.length() < speed ? 0.7 : 0 }), () => {
    const { x, z } = car.current.position;
    if (z > center.z && x < center.x) {
      wide = Math.max(wide, Math.hypot(x - center.x, z - center.z) - radius);
      slip = Math.max(slip, Math.abs(car.slipAngle) / DEG); front = Math.max(front, car.wheels[0]!.slip * car.spec.peakSlip);
      g = Math.max(g, Math.abs(car.body.angvel().y) * car.velocity.length() / 9.81);
    } else if (z > center.z + 5) wide = Math.max(wide, z - center.z - radius);
    return x > center.x + 40 || z > center.z + radius + 40;
  });
  return { wide, slip, front, g, out: car.velocity.length() * 3.6 };
}

/** Lao vào tường mặt ở z = 20 với góc `angle` so với mặt tường, thả ga; sau đó giữ `after` để thử thoát ra. */
export function wall(kmh: number, angle: number, after: Partial<Controls> = {}, spec = SPORT_CAR) {
  const { world, car } = flatPad({}, spec), { nose, tail, halfWidth, hullHeight } = spec.shape;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 5, 1).setTranslation(0, 5, 21).setCollisionGroups(SOLID_GROUPS).setFriction(0.15).setRestitution(0));
  car.place({ x: 0, y: 0, z: 20 - 2.6 - 6 * Math.sin(angle * DEG) }, (90 - angle) * DEG); shove(car, kmh); world.step();
  let hit = -1, before = 0, soon = 0, rebound = 0, depth = 0, lift = 0, lean = 0;
  for (let i = 0; i < 240; i += 1) {
    const { x, z } = car.body.linvel(), speed = Math.hypot(x, z) * 3.6;
    car.step(STEP, hit >= 0 && i > hit + 30 ? { ...NO_INPUT, ...after } : NO_INPUT); world.step(); car.afterStep();
    const v = car.body.linvel();
    if (hit < 0 && Math.hypot(v.x - x, v.z - z) > 0.6) { hit = i; before = speed; }
    if (hit >= 0 && i <= hit + 30) { rebound = Math.max(rebound, -v.z * 3.6); if (i === hit + 30) soon = ground(car); }
    lift = Math.max(lift, car.current.position.y); lean = Math.max(lean, ...tilt(car));
    for (const [cx, cz] of [[1, nose - 0.08], [-1, nose - 0.08], [1, 0.1 - tail], [-1, 0.1 - tail]] as const) depth = Math.max(depth, new THREE.Vector3(cx * (halfWidth - 0.05), hullHeight, cz).applyQuaternion(car.current.rotation).add(car.current.position).z - 20);
  }
  return { before, soon, rebound, depth, lift, lean, away: 20 - car.current.position.z, speed: ground(car) };
}

/** Leo lên vỉa hè cao 15 cm ở z = 10, góc 90 là vuông góc. */
export function kerb(kmh: number, angle: number, spec = SPORT_CAR) {
  const { world, car } = flatPad({}, spec);
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.15, 100).setTranslation(0, 0, 110).setCollisionGroups(GROUND_GROUPS));
  car.place({ x: 0, y: 0, z: 10 - 2.5 }, (90 - angle) * DEG); shove(car, kmh); world.step();
  let after = 0, up = 0, squeeze = 0, pitch = 0, roll = 0, high = 0;
  for (let i = 0; i < 240; i += 1) {
    car.step(STEP, NO_INPUT); world.step(); car.afterStep();
    const [p, r] = tilt(car);
    pitch = Math.max(pitch, p); roll = Math.max(roll, r); up = Math.max(up, car.body.linvel().y); high = Math.max(high, car.current.position.y - 0.15);
    car.wheels.forEach((w, k) => { squeeze = Math.max(squeeze, car.restLength[k]! - w.length); });
    if (after === 0 && car.current.position.z > 13) after = ground(car);
  }
  console.info(`vỉa hè ${angle === 90 ? "thẳng" : "chéo"}, ${kmh} km/h: sau ${after.toFixed(0)}, nảy ${up.toFixed(2)} m/s, giảm xóc nén ${(squeeze * 100).toFixed(0)} cm, chúi/ngóc ${pitch.toFixed(1)} độ, lắc ${roll.toFixed(1)} độ, bay ${(high * 100).toFixed(0)} cm`);
  expect(after).toBeGreaterThan(kmh * 0.75); expect(high).toBeLessThan(0.45); expect(pitch).toBeLessThan(20); expect(roll).toBeLessThan(20);
  return { up, roll, pitch, after };
}
