import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, expect, it } from "vitest";
import { STEP } from "../src/core/fixedStep";
import { type Controls, NO_INPUT, type Vehicle } from "../src/vehicle/vehicle";
import { GROUND_GROUPS, SOLID_GROUPS } from "../src/world/colliders";
import { flatPad } from "./harness";

const DEG = Math.PI / 180;
beforeAll(() => RAPIER.init());

const ground = (car: Vehicle) => { const v = car.body.linvel(); return Math.hypot(v.x, v.z) * 3.6; };
function shove(car: Vehicle, kmh: number) {
  const h = car.heading, v = kmh / 3.6;
  car.body.setLinvel({ x: Math.sin(h) * v, y: 0, z: Math.cos(h) * v }, true);
}
/** Độ nghiêng (độ) theo trục dọc và trục ngang. */
const tilt = (car: Vehicle) => { const e = new THREE.Euler().setFromQuaternion(car.current.rotation, "YXZ"); return [Math.abs(e.x) / DEG, Math.abs(e.z) / DEG] as const; };

/** Lao vào tường mặt ở z = 20 với góc `angle` so với mặt tường, thả ga; sau đó giữ `after` để thử thoát ra. */
function wall(kmh: number, angle: number, after: Partial<Controls> = {}) {
  const { world, car } = flatPad();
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
    for (const [cx, cz] of [[1, 2.3], [-1, 2.3], [1, -1.8], [-1, -1.8]] as const) depth = Math.max(depth, new THREE.Vector3(cx, 0.44, cz).applyQuaternion(car.current.rotation).add(car.current.position).z - 20);
  }
  return { before, soon, rebound, depth, lift, lean, away: 20 - car.current.position.z, speed: ground(car) };
}

it("đâm tường 15, 45, 90 độ: quẹt thì trượt dọc, đâm thẳng thì khựng và bật nhẹ, không xuyên, không bay", () => {
  for (const kmh of [50, 100]) {
    const [graze, slant, square] = [15, 45, 90].map((angle) => {
      const r = wall(kmh, angle);
      console.info(`tường ${angle} độ, ${kmh} km/h: trước ${r.before.toFixed(0)}, sau 0,5 giây ${r.soon.toFixed(0)} km/h (mất ${(100 - r.soon / r.before * 100).toFixed(0)}%), bật ra ${r.rebound.toFixed(0)} km/h, lún ${(Math.max(r.depth, 0) * 100).toFixed(0)} cm, nhấc ${(r.lift * 100).toFixed(0)} cm, nghiêng ${r.lean.toFixed(0)} độ`);
      expect(r.depth).toBeLessThan(0.2); expect(r.lift).toBeLessThan(0.4); expect(r.lean).toBeLessThan(25);
      return r;
    }) as [ReturnType<typeof wall>, ReturnType<typeof wall>, ReturnType<typeof wall>];
    expect(graze.soon).toBeGreaterThan(graze.before * 0.78);
    expect(slant.soon).toBeLessThan(slant.before * 0.75);
    expect(square.soon).toBeLessThan(square.before * 0.3); expect(square.rebound).toBeGreaterThan(3);
  }
});

it("đâm tường xong không dính: lùi ra được, đạp ga lái ra thì chạy tiếp", () => {
  expect(wall(50, 90, { brake: 1 }).away).toBeGreaterThan(8);
  // Tường ở bên trái mũi xe nên bẻ phải để thoát.
  for (const angle of [15, 45]) {
    const r = wall(50, angle, { throttle: 1, steer: 1 });
    console.info(`sau cú ${angle} độ, giữ ga và bẻ lái ra: cách tường ${r.away.toFixed(1)} m, ${r.speed.toFixed(0)} km/h`);
    expect(r.speed).toBeGreaterThan(25); expect(r.away).toBeGreaterThan(4);
  }
});

/** Leo lên vỉa hè cao 15 cm ở z = 10, góc 90 là vuông góc. */
function kerb(kmh: number, angle: number) {
  const { world, car } = flatPad();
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
  return { up, roll, pitch };
}

it("leo vỉa hè 20, 50, 80 km/h: càng nhanh càng xóc, leo chéo thì lắc, mất ít tốc độ, không lật", () => {
  const straight = [20, 50, 80].map((kmh) => kerb(kmh, 90)), slanted = [20, 50, 80].map((kmh) => kerb(kmh, 35));
  for (const i of [0, 1]) {
    expect(straight[i + 1]!.up).toBeGreaterThan(straight[i]!.up * 1.2);
    expect(slanted[i + 1]!.roll).toBeGreaterThan(slanted[i]!.roll);
  }
  straight.forEach((r, i) => expect(slanted[i]!.roll).toBeGreaterThan(r.roll + 1));
});
