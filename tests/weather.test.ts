import { describe, expect, it } from "vitest";
import { limits, RacingLine } from "../src/race/racingLine";
import { loadRecord, saveRecord, type Store } from "../src/race/records";
import { loadSettings, saveSettings } from "../src/ui/settings";
import { CARS } from "../src/vehicle/cars";
import { gripOf, SKIES, WET_GRIP } from "../src/view/weatherKinds";
import { track } from "./raceRun";

const memory = (): Store => { const map = new Map<string, string>(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); } }; };
const record = (time: number) => ({ time, splits: [1, 2, time], date: "2026-12-31", ghost: null });

describe("kiểu trời", () => {
  it("chỉ mưa phùn làm đường ướt, bám kém 20%", () => { expect(SKIES.map(({ id }) => gripOf(id))).toEqual([1, 1, 1, WET_GRIP]); expect(WET_GRIP).toBeCloseTo(0.8); });
  it("kỷ lục khô và ướt không đè lên nhau, kỷ lục cũ vẫn là kỷ lục khô", () => {
    const store = memory(); saveRecord(store, "sport", record(60)); expect(loadRecord(store, "sport", 3, true)).toBeNull();
    saveRecord(store, "sport", record(70), true); expect(loadRecord(store, "sport", 3)!.time).toBe(60); expect(loadRecord(store, "sport", 3, true)!.time).toBe(70); expect(store.getItem("hanoi-racing.record.sport.1")).not.toBeNull();
  });
  it("nhớ kiểu trời đã chọn, giá trị lạ thì về trưa nắng", () => {
    const store = memory(), settings = loadSettings(store); expect(settings.sky).toBe("trua"); settings.sky = "dem"; saveSettings(store, settings); expect(loadSettings(store).sky).toBe("dem");
    store.setItem("hanoi-racing.settings.1", '{"sky":"bao"}'); expect(loadSettings(store).sky).toBe("trua");
  });
  it("AI tính lại tốc độ vào cua: chỗ nào cũng không nhanh hơn đường khô, cua chậm đi khoảng 10%", () => {
    const { spec } = CARS[0]!, dry = new RacingLine(track, spec), wet = new RacingLine(track, spec, 0, WET_GRIP); expect(limits(spec, WET_GRIP).grip).toBeCloseTo(limits(spec).grip * WET_GRIP);
    expect(wet.lane(1).surface).toBe(WET_GRIP); expect(Math.min(...wet.speed) / Math.min(...dry.speed)).toBeCloseTo(Math.sqrt(WET_GRIP), 1); wet.speed.forEach((v, i) => expect(v).toBeLessThanOrEqual(dry.speed[i]! + 1e-3));
  });
});
