import RAPIER from "@dimforge/rapier3d-compat";
import { describe, expect, it } from "vitest";
import { bumpProbe, judgeBump, PLAN } from "../scripts/bump-check.mjs";
import { NO_INPUT } from "../src/vehicle/vehicle";
import { runRace } from "./raceRun";

/** Giữ ga húc đuôi xe trước, chấm bằng đúng bộ chấm của `race-test.mjs vaxe`. `weld` hàn hai xe vào nhau ngay khi chạm, để thử chính bộ chấm. */
async function bump(seed: number, weld = false) {
  const keys = { ...NO_INPUT, throttle: 1 }, probe = bumpProbe(PLAN, (throttle, brake) => { keys.throttle = throttle ? 1 : 0; keys.brake = brake ? 1 : 0; });
  let welded = !weld;
  await runRace({ level: "easy", seed, seconds: PLAN.seconds + 3.2, player: () => keys, each: (race, _, world) => {
    probe.step(race);
    if (welded || probe.out.first === null) return;
    welded = true; const me = race.you.car.body, at = me.translation(), other = race.racers.filter((r) => !r.you).map((r) => r.car.body).sort((a, b) => Math.hypot(a.translation().x - at.x, a.translation().z - at.z) - Math.hypot(b.translation().x - at.x, b.translation().z - at.z))[0]!;
    const turn = me.rotation(), back = { x: -turn.x, y: -turn.y, z: -turn.z, w: turn.w }, d = { x: other.translation().x - at.x, y: 0, z: other.translation().z - at.z }, angle = 2 * Math.atan2(back.y, back.w);
    world.createImpulseJoint(RAPIER.JointData.fixed({ x: d.x * Math.cos(angle) + d.z * Math.sin(angle), y: 0, z: d.z * Math.cos(angle) - d.x * Math.sin(angle) }, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }), me, other, true);
  } });
  return probe.out;
}

describe("húc đuôi xe trước", () => {
  it("20 cách xếp xe khác nhau: tách ra được, không bay", async () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 20; seed += 1) { const out = await bump(seed), wrong = judgeBump(out, false); if (process.env.VERBOSE) console.log(seed, JSON.stringify(out)); if (wrong.length) bad.push(`hạt ${seed}: ${wrong.join(", ")}`); }
    expect(bad).toEqual([]);
  }, 200000);
  it("cách xếp xe của bài thử Chrome húc trúng đuôi, có lực", async () => expect(judgeBump(await bump(5))).toEqual([]), 60000);
  it("cùng hạt thì hai lần chạy giống hệt nhau", async () => expect((await bump(5)).hash).toBe((await bump(5)).hash), 60000);
  it("bộ chấm bắt được hai xe dính thật", async () => { const out = await bump(5, true); if (process.env.VERBOSE) console.log("hàn", JSON.stringify(out)); expect(judgeBump(out).join()).toContain("dính"); }, 60000);
});
