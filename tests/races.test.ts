import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Level } from "../src/race/aiDriver";
import { RACE_LAPS } from "../src/race/race";
import { WET_GRIP } from "../src/view/weatherKinds";
import { type RaceReport, runRace } from "./raceRun";

/** Bộ nghiệm thu 30 cuộc đua: `npm run races` chia cho nhiều tiến trình, mỗi tiến trình nhận một danh sách "độ khó:số" (thêm ":uot" cho đường ướt) qua biến RACES. */
const list = (process.env.RACES ?? "").split(",").filter(Boolean);
const CAR_OF = ["sport", "sedan", "suv"];

export function check(report: RaceReport): void {
  for (const car of report.cars) {
    expect(car.finish, `${car.name} phải về đích`).not.toBeNull();
    expect(car.laps, `${car.name} đủ vòng`).toHaveLength(RACE_LAPS);
    expect(car.still, `${car.name} đứng yên`).toBeLessThan(10);
  }
  expect(report.wrongRank, "hạng sai so với quãng đường đo độc lập").toBe(0);
  expect(report.finishOrderOk, "thứ tự cán đích").toBe(true);
  expect(report.longestContact, "hai xe dính nhau").toBeLessThan(4);
  expect(report.lift, "xe bay lên").toBeLessThan(2);
}

describe.runIf(list.length > 0)("30 cuộc đua", () => {
  it.each(list)("%s", async (item) => {
    const [level, number, wet] = item.split(":") as [Level, string, string?], n = Number(number);
    const report = await runRace({ level, seed: 1000 + n, mine: CAR_OF[n % 3]!, mixed: n % 5 === 4, surface: wet ? WET_GRIP : 1 });
    mkdirSync("artifacts/gd3/dua", { recursive: true });
    writeFileSync(`artifacts/gd3/dua/${level}-${n}${wet ? "-uot" : ""}.json`, JSON.stringify(report));
    check(report);
  }, 200000);
});
describe.runIf(list.length === 0)("một cuộc đua thật 6 xe", () => {
  it("mức Vừa: mọi xe về đích, hạng khớp vị trí thật, không kẹt, không dính, không bay", async () => check(await runRace({ level: "normal", seed: 11 })), 110000);
});
