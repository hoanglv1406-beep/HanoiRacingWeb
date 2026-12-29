import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import type { CarSpec } from "../src/vehicle/carSpec";
import { CARS } from "../src/vehicle/cars";
import { SOLID_GROUPS } from "../src/world/colliders";
import { flatPad, launch, record } from "./harness";
import { corner, drift, kerb, wall } from "./scenarios";

const DEG = Math.PI / 180;
beforeAll(() => RAPIER.init());

/** Thân xe nghiêng ngang bao nhiêu độ, tính theo hệ treo (chưa nhân phần phóng đại hình ảnh). */
function roll(kmh: number, spec: CarSpec) {
  const { car, run } = flatPad({}, spec);
  launch(car, kmh);
  let most = 0, slip = 0;
  run(3, { steer: 1, throttle: 0.4 }, () => {
    const { x, y, z, w } = car.current.rotation;
    most = Math.max(most, Math.abs(Math.asin(2 * (w * z + x * y))) / DEG); slip = Math.max(slip, Math.abs(car.slipAngle) / DEG);
  });
  return { most, slip };
}

function measure(spec: CarSpec) {
  const { car, run } = flatPad({}, spec);
  const sprint = run(30, { throttle: 1 }, () => car.kmh >= 100), from = car.current.position.z;
  run(12, { brake: 1 }, () => car.velocity.z < 0.1);
  const brake = car.current.position.z - from, fast = flatPad({}, spec);
  fast.run(75, { throttle: 1 });
  const slides = drift(1, spec);
  const loss = (r: ReturnType<typeof wall>) => Math.round(100 - r.soon / r.before * 100);
  return {
    sprint, brake, top: fast.car.kmh, roll: roll(60, spec), hardTurn: roll(90, spec),
    corners: [40, 55, 80].map((v) => { const { wide, slip, front, g } = corner(v, 25, spec); return { kmh: v, wide, slip, front, g }; }),
    drift: { ok: slides.filter((r) => r.ok).length, longest: Math.max(...slides.map((r) => r.best)), peak: Math.max(...slides.map((r) => r.peak)) },
    wall: [15, 45, 90].map((angle) => { const r = wall(50, angle, {}, spec); return { angle, loss: loss(r), rebound: r.rebound, lean: r.lean, lift: r.lift, depth: r.depth }; }),
    away: wall(50, 90, { brake: 1 }, spec).away,
    kerb: [20, 50, 80].map((v) => { const s = kerb(v, 90, spec), c = kerb(v, 35, spec); return { kmh: v, after: s.after, up: s.up, roll: c.roll }; }),
  };
}

describe.each(CARS)("$id", ({ id, spec, stats }) => {
  let m: ReturnType<typeof measure>;
  beforeAll(() => { m = measure(spec); record(`xe-${id}`, m); }, 30_000);
  const between = (v: number, low: number, high: number) => { expect(v).toBeGreaterThanOrEqual(low); expect(v).toBeLessThanOrEqual(high); };
  const range = { sport: { sprint: [3.5, 4.8], brake: [31, 36], top: [280, 330] }, sedan: { sprint: [7, 8], brake: [37, 42], top: [190, 225] }, suv: { sprint: [8, 9], brake: [42, 49], top: [180, 215] } }[id]!;

  it("0-100, phanh 100-0, tốc độ tối đa đúng loại xe", () => {
    between(m.sprint, range.sprint[0]!, range.sprint[1]!); between(m.brake, range.brake[0]!, range.brake[1]!); between(m.top, range.top[0]!, range.top[1]!);
  });

  it("số ghi trong menu chọn xe đúng với số đo", () => {
    expect(Math.abs(stats.top / m.top - 1)).toBeLessThan(0.02); expect(Math.abs(stats.brake / m.brake - 1)).toBeLessThan(0.03); expect(Math.abs(stats.grip / m.corners[1]!.g - 1)).toBeLessThan(0.03);
  });

  it("cua bán kính 25 m: 40 km/h bám đường, càng nhanh càng trượt ra ngoài", () => {
    const [slow, middle, fast] = m.corners;
    expect(slow!.wide).toBeLessThan(1); expect(middle!.wide).toBeGreaterThanOrEqual(slow!.wide); expect(fast!.wide).toBeGreaterThan(8);
  });

  it("đâm tường: quẹt thì trượt dọc, đâm thẳng thì khựng và bật nhẹ, không xuyên, không hất, lùi ra được", () => {
    const [graze, slant, square] = m.wall;
    expect(graze!.loss).toBeLessThan(22); expect(slant!.loss).toBeGreaterThan(25); expect(square!.loss).toBeGreaterThan(70); expect(square!.rebound).toBeGreaterThan(3);
    for (const r of m.wall) { expect(r.depth).toBeLessThan(0.2); expect(r.lift).toBeLessThan(0.4); expect(r.lean).toBeLessThan(25); }
    expect(m.away).toBeGreaterThan(id === "sport" ? 8 : 4);
  });

  it("leo vỉa hè: càng nhanh càng xóc, không lật", () => {
    for (const i of [1, 2]) expect(m.kerb[i]!.up).toBeGreaterThan(m.kerb[i - 1]!.up);
  });

  it("đánh hết lái ở 60 và 90 km/h: không lật; sedan và SUV không tự văng đuôi", () => {
    expect(m.roll.most).toBeLessThan(12); expect(m.hardTurn.most).toBeLessThan(12);
    if (id !== "sport") { expect(m.roll.slip).toBeLessThan(10); expect(m.hardTurn.slip).toBeLessThan(12); }
  });
});

/** Phố hẹp dọc trục x, rộng hơn chiều dài xe 1,3 m, xe nằm ngang phố lệch `off` độ. Người lái chỉ tiến rồi lùi, không bẻ lái.
 * Trả về số giây tới khi xe đã quay dọc theo phố và chạy được. */
function sideways(spec: CarSpec, off: number) {
  const { world, car, run } = flatPad({}, spec), { nose, tail } = spec.shape, wide = nose + tail + 1.3;
  for (const side of [1, -1]) world.createCollider(RAPIER.ColliderDesc.cuboid(200, 5, 1).setTranslation(0, 5, side * (wide / 2 + 1)).setCollisionGroups(SOLID_GROUPS).setFriction(0.15).setRestitution(0));
  car.place({ x: 0, y: 0, z: (tail - nose) / 2 }, off * DEG);
  world.step();
  return run(20, (t) => (Math.floor(t / 1.6) % 2 ? { brake: 1 } : { throttle: 1 }), () => Math.abs(Math.sin(car.heading)) > 0.8 && Math.abs(car.kmh) > 8);
}

it.each(CARS)("$id nằm ngang phố hẹp, hai đầu vướng tường: tiến lùi là tự gỡ ra được", ({ id, spec }) => {
  const times = [0, 3, -8, 20].map((off) => sideways(spec, off));
  record(`go-ket-${id}`, times);
  for (const time of times) expect(time, `thời gian thoát: ${times.map((t) => t.toFixed(1)).join(", ")} giây`).toBeLessThan(6);
});

it("ba xe khác nhau đúng tính cách", () => {
  const [sport, sedan, suv] = CARS.map(({ spec }) => ({ roll: roll(50, spec).most * spec.rollGain, kerb: 80 - kerb(80, 90, spec).after, brake: spec.traction, drift: drift(1, spec).filter((r) => r.ok).length }));
  expect(suv!.roll).toBeGreaterThan(sedan!.roll * 1.3); expect(sedan!.roll).toBeGreaterThan(sport!.roll);
  expect(suv!.kerb).toBeLessThan(sedan!.kerb * 0.75); expect(suv!.kerb).toBeLessThan(sport!.kerb * 0.75);
  expect(sport!.drift).toBeGreaterThanOrEqual(8); expect(sedan!.drift).toBeLessThanOrEqual(3);
});
