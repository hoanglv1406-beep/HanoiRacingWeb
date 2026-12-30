import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { STEP } from "../src/core/fixedStep";
import { BarrierColliders } from "../src/race/barriers";
import { clockText } from "../src/race/format";
import { ghostAt } from "../src/race/ghost";
import { loadRecord } from "../src/race/records";
import { TimeTrial, type TrialEvent } from "../src/race/timeTrial";
import { Track } from "../src/race/track";
import { Autopilot, pilotFor } from "../src/vehicle/autopilot";
import { CARS } from "../src/vehicle/cars";
import { NO_INPUT, Pose } from "../src/vehicle/vehicle";
import { loadGround, loop, mapWorld, memoryStore, readMap, record } from "./harness";

const track = new Track(loop, readMap("roads.json"));
beforeAll(() => RAPIER.init());

describe.each(CARS)("$id tự chạy 3 vòng có rào chắn", ({ id, spec }) => {
  it("đúng 3 vòng, đúng thời gian đo độc lập, đủ checkpoint, không bị phạt oan, kỷ lục và bóng mờ khớp", async () => {
    const { world, car, place, step } = mapWorld(await loadGround(), spec), store = memoryStore();
    new BarrierColliders(world, track);
    const trial = new TimeTrial(track, store, id, () => true), { x, y, z, heading } = trial.start;
    place(x, y, z, heading); trial.restart();
    const pilot = new Autopilot(loop, pilotFor(spec)); pilot.start(x, z);
    const events: TrialEvent[] = [], crossings: number[] = [];
    let t = 0, ahead = false, walls = 0;
    const line = loop.points[0]!, dir = track.direction(0), side = () => (car.current.position.x - line[0]) * dir[0] + (car.current.position.z - line[2]) * dir[1];
    for (let i = 0; i < 60 * 300 && trial.tracker.lap < 4; i += 1) {
      const held = !trial.running, d0 = side();
      step(held ? { ...NO_INPUT, handbrake: true } : pilot.update(car));
      walls += car.events.filter((e) => e.kind !== "kerb").length; car.events.length = 0;
      if (!held) t += STEP;
      trial.step(STEP, car); events.push(...trial.events); trial.events.length = 0;
      // Đo độc lập: tâm xe đi qua mặt phẳng vạch đích.
      const d1 = side(), close = Math.hypot(car.current.position.x - line[0], car.current.position.z - line[2]) < 10;
      if (close && d0 < 0 && d1 >= 0) { if (ahead) crossings.push(t - STEP * d1 / (d1 - d0)); ahead = true; }
    }
    const laps = events.flatMap((e) => (e.kind === "lap" ? [e] : []));
    console.info(`${id}: ${laps.map((l) => clockText(l.result.time)).join(" | ")}`);
    record(`dua-${id}`, laps.map((l) => l.result));
    expect(events.filter((e) => e.kind === "count").map((e) => e.left)).toEqual([3, 2, 1]);
    expect(events.filter((e) => e.kind === "go")).toHaveLength(1);
    expect(laps.map((l) => l.result.lap)).toEqual([1, 2, 3]);
    laps.forEach(({ result }, i) => {
      expect(result.time).toBeCloseTo(crossings[i]! - (crossings[i - 1] ?? 0), 2);
      expect(result.splits).toHaveLength(track.gates.length); expect(result.penalty).toBe(0); expect(result.clean).toBe(true);
      for (let k = 1; k < result.splits.length; k += 1) expect(result.splits[k]!).toBeGreaterThan(result.splits[k - 1]!);
    });
    expect(events.filter((e) => e.kind === "cut" || e.kind === "return")).toEqual([]);
    expect(walls).toBe(0);
    // Tải lại trang: đọc lại từ kho lưu.
    const saved = loadRecord(store, id, track.gates.length)!, best = Math.min(...laps.map((l) => l.result.time));
    expect(saved.time).toBeCloseTo(best, 6);
    expect(saved.ghost!.count / 15).toBeCloseTo(best, 0);
    const pose = new Pose();
    expect(ghostAt(saved.ghost!, 10, pose)).toBe(true); expect(ghostAt(saved.ghost!, best + 5, pose)).toBe(false);
    expect(store.getItem(`hanoi-racing.record.${id}.1`)!.length).toBeLessThan(120_000);
  }, 60_000);
});
