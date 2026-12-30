import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { STEP } from "../src/core/fixedStep";
import { SKILLS } from "../src/race/aiDriver";
import { rivalCars, type Racer } from "../src/race/race";
import { CARS } from "../src/vehicle/cars";
import { NO_INPUT, Vehicle } from "../src/vehicle/vehicle";
import { GROUND_GROUPS } from "../src/world/colliders";
import { launch } from "./harness";
import { runRace, track } from "./raceRun";

beforeAll(async () => { await RAPIER.init(); });
const put = (racer: Racer, s: number, side: number, turn = 0, kmh = 0) => {
  const [x, y, z] = track.point(track.wrap(s), side), heading = track.heading(track.wrap(s)) + turn;
  racer.car.place({ x, y, z }, heading); racer.tracker.start(x, z); racer.driver?.restart(0); if (kmh) launch(racer.car, kmh);
};
/** Đặt các xe không tham gia tình huống ra chỗ xa, ngắt máy lái. */
const PARK = { ...NO_INPUT, handbrake: true };

describe("AI chơi công bằng", () => {
  it("xe AI đúng từng thông số của xe người chơi, và mọi lệnh lái nằm trong tầm của người", async () => {
    let peak = 0;
    await runRace({ level: "hard", seed: 3, seconds: 14, player: () => NO_INPUT, each: (race) => {
      for (const { car, driver, model } of race.racers) {
        expect(car.spec).toEqual(model.spec);
        if (!driver) continue;
        const { throttle, brake, steer } = driver.controls;
        for (const v of [throttle, brake]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
        expect(Math.abs(steer)).toBeLessThanOrEqual(1); peak = Math.max(peak, car.kmh);
      }
    } });
    expect(peak).toBeGreaterThan(80); expect(peak).toBeLessThan(CARS[0]!.stats.top);
  }, 60000);
  it("mức khó hơn thì phanh muộn hơn, chính xác hơn, ít mắc lỗi hơn", () => {
    const { easy, normal, hard } = SKILLS;
    for (const [a, b] of [[easy, normal], [normal, hard]] as const) { expect(b.brake).toBeGreaterThan(a.brake); expect(b.grip).toBeGreaterThan(a.grip); expect(b.stray).toBeLessThan(a.stray); expect(b.mistakes).toBeLessThan(a.mistakes); }
    expect(hard.grip).toBeLessThan(0.95);
  });
  it("mặc định cùng loại xe với người chơi; trộn thì đủ cả ba loại", () => {
    for (const mine of CARS) { expect(new Set(rivalCars(CARS, mine, false, 5))).toEqual(new Set([mine])); expect(new Set(rivalCars(CARS, mine, true, 5)).size).toBe(3); }
  });
});

describe("tình huống trên đường", () => {
  /** Người chơi nằm chắn đường ở mét 1000, các xe AI lao tới từ phía sau. */
  it.each([["đứng yên giữa làn", 0, 0], ["quay ngang giữa đường", 0, Math.PI / 2], ["nằm chéo sát racing line", 1.5, 0.8]] as const)("né xe hỏng %s, không húc mạnh, đi tiếp được", async (_, side, turn) => {
    let set = false, hardest = 0, passed = 0;
    const s = 1000;
    await runRace({ level: "hard", seed: 5, seconds: 26, player: () => PARK, each: (race) => {
      if (!race.running) return;
      if (!set) { set = true; put(race.you, s, side, turn); race.racers.slice(0, 5).forEach((r, i) => put(r, s - 130 - i * 14, i % 2 ? 1.5 : -1.5, 0, 90)); return; }
      for (const e of race.you.car.events) if (e.kind === "car") hardest = Math.max(hardest, e.force);
      passed = race.racers.filter((r) => r.driver && track.gap(r.sight.s, s) > 15).length;
    } });
    expect(passed, "số xe qua được").toBe(5); expect(hardest, "cú húc mạnh nhất (m/s)").toBeLessThan(3);
  }, 60000);

  it("xe AI bị vướng rào thì tự lùi ra trong 5 giây", async () => {
    let set = false, out = NaN;
    await runRace({ level: "normal", seed: 6, rivals: 1, seconds: 16, player: () => PARK, each: (race) => {
      if (!race.running) return; const racer = race.racers[0]!;
      if (!set) { set = true; put(race.you, 100, 0); const at = 600; put(racer, at, track.right[at]! * -1 + 2.2, -1.2); return; }
      if (Number.isNaN(out) && racer.sight.s > 625 && racer.sight.s < 900) out = race.clock;
      expect(racer.resets).toBe(0);
    } });
    expect(out).toBeLessThan(9);
  }, 60000);

  it("kẹt hẳn quá 5 giây thì được đặt lại, không trúng xe nào, và đi tiếp", async () => {
    let set = false, when = NaN, gap = Infinity, on = 0;
    await runRace({ level: "normal", seed: 7, rivals: 4, seconds: 22, player: () => PARK, each: (race) => {
      if (!race.running) return; const stuck = race.racers[0]!;
      // Giữ chặt một xe giữa đường, ba xe khác đứng quanh nó.
      if (!set) { set = true; put(race.you, 805, 0); put(stuck, 800, 0); put(race.racers[1]!, 792, 2.6); put(race.racers[2]!, 792, -2.6); put(race.racers[3]!, 784, 0); }
      if (stuck.resets === 0) { const [x, y, z] = track.point(800, 0); stuck.car.place({ x, y, z }, track.heading(800)); for (const r of race.racers.slice(1, 4)) r.car.body.setLinvel({ x: 0, y: 0, z: 0 }, true); return; }
      if (Number.isNaN(when)) { when = race.clock; for (const r of race.racers) if (r !== stuck) gap = Math.min(gap, Math.hypot(r.car.current.position.x - stuck.car.body.translation().x, r.car.current.position.z - stuck.car.body.translation().z)); }
      on = track.gap(stuck.sight.s, 800);
    } });
    expect(when).toBeGreaterThan(4.9); expect(when).toBeLessThan(7); expect(gap, "cách xe gần nhất (m)").toBeGreaterThan(3); expect(on).toBeGreaterThan(20);
  }, 60000);
});

describe("va chạm giữa hai xe trên bãi phẳng", () => {
  const pad = (a = CARS[0]!, b = CARS[0]!) => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = STEP;
    world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, -1, 0).setCollisionGroups(GROUND_GROUPS));
    const cars = [new Vehicle(world, structuredClone(a.spec)), new Vehicle(world, structuredClone(b.spec))] as const;
    const run = (seconds: number, each: () => void, input = [NO_INPUT, NO_INPUT]) => { for (let i = 0; i < seconds * 60; i += 1) { cars.forEach((c, k) => c.step(STEP, input[k]!)); world.step(); cars.forEach((c) => c.afterStep()); each(); cars.forEach((c) => { c.events.length = 0; }); } };
    return { cars, run };
  };
  it.each(CARS.flatMap((a) => CARS.map((b) => [a.id, b.id, a, b] as const)))("%s húc đuôi %s: truyền lực, tách ra, không bay", (_, __, a, b) => {
    const { cars: [one, two], run } = pad(a, b); let top = 0, force = 0, touching = 0, since = 0;
    one.place({ x: 0, y: 0, z: 0 }, 0); two.place({ x: 0.3, y: 0, z: 14 }, 0); launch(one, 100); launch(two, 40);
    run(3, () => { top = Math.max(top, one.current.position.y, two.current.position.y); const hit = one.events.some((e) => e.kind === "car" || e.kind === "scrape"); for (const e of one.events) if (e.kind === "car") force = Math.max(force, e.force); since = hit ? since + STEP : 0; touching = Math.max(touching, since); });
    expect(force).toBeGreaterThan(3); expect(top).toBeLessThan(0.4); expect(touching).toBeLessThan(1.5);
    expect(two.velocity.z * 3.6, "xe trước bị đẩy nhanh lên").toBeGreaterThan(20);
  });
  it.each([["đâm ngang sườn", 7, 0, -Math.PI / 2, 80], ["đấu đầu", 0.4, 22, Math.PI, 70]] as const)("%s: không dính, không bay, không lật", (_, x, z, heading, kmh) => {
    const { cars: [one, two], run } = pad(); let top = 0, force = 0, upright = 1, apart = 0;
    one.place({ x: 0, y: 0, z: 0 }, 0); two.place({ x, y: 0, z }, heading); launch(one, heading === Math.PI ? kmh : 0); launch(two, kmh);
    run(3, () => { for (const c of [one, two]) { top = Math.max(top, c.current.position.y); const q = c.current.rotation; upright = Math.min(upright, 1 - 2 * (q.x * q.x + q.z * q.z)); for (const e of c.events) if (e.kind === "car") force = Math.max(force, e.force); } apart = one.current.position.distanceTo(two.current.position); });
    expect(force).toBeGreaterThan(4); expect(top).toBeLessThan(0.5); expect(upright).toBeGreaterThan(0.9); expect(apart).toBeGreaterThan(1.8);
  });
  it("cọ sườn khi chạy song song rồi tách ra được, không quay vòng", () => {
    const { cars: [one, two], run } = pad(); one.place({ x: 0, y: 0, z: 0 }, 0.05); two.place({ x: 2.3, y: 0, z: 0 }, 0); launch(one, 110); launch(two, 110);
    run(1, () => undefined, [{ ...NO_INPUT, throttle: 0.5, steer: 0.1 }, { ...NO_INPUT, throttle: 0.5 }]); run(1.5, () => undefined, [{ ...NO_INPUT, throttle: 0.5, steer: -0.2 }, { ...NO_INPUT, throttle: 0.5 }]);
    expect(Math.abs(one.slipAngle)).toBeLessThan(0.3); expect(Math.abs(two.slipAngle)).toBeLessThan(0.3); expect(one.kmh).toBeGreaterThan(80);
    expect(one.current.position.distanceTo(two.current.position)).toBeGreaterThan(2);
  });
});
