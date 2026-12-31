import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layerWeights } from "../src/audio/engineVoice";
import { HEARD, nearest, softClip } from "../src/audio/mixer";
import type { SoundIndex } from "../src/audio/sounds";
import { CARS } from "../src/vehicle/cars";
import { loadSettings } from "../src/ui/settings";

const index = JSON.parse(readFileSync("public/sound/index.json", "utf8")) as SoundIndex;

describe("âm thanh", () => {
  it("đủ file, đủ lớp cho ba xe, tổng dưới 10 MB", () => {
    let total = 0;
    for (const { file } of Object.values(index)) { expect(existsSync(`public/sound/${file}`), file).toBe(true); total += statSync(`public/sound/${file}`).size; }
    expect(total).toBeLessThan(10e6);
    for (const { id, spec } of CARS) {
      const { rpm, parts } = index[`may-${id}`]!;
      for (const each of rpm!) for (const pedal of ["ga", "nha"]) expect(parts[`${pedal}${each}`]?.loop, `${id} ${pedal}${each}`).toBe(true);
      expect(rpm![0]).toBeLessThanOrEqual(spec.idleRpm); expect(spec.redline / rpm!.at(-1)!).toBeLessThan(1.1); expect(index.va!.parts[`so-${id}`]).toBeDefined();
    }
  });
  it("trộn lớp vòng tua liền mạch, không có chỗ tụt tiếng", () => {
    const rpms = index["may-sport"]!.rpm!; let last = layerWeights(rpms, 500);
    for (let rpm = 500; rpm < 8200; rpm += 10) {
      const now = layerWeights(rpms, rpm); expect(now.filter((w) => w > 0).length).toBeLessThanOrEqual(2);
      const power = Math.sqrt(now.reduce((sum, w) => sum + w * w, 0)), sum = now.reduce((a, w) => a + w, 0); expect(power).toBeGreaterThan(0.85); expect(sum).toBeLessThan(1.25);
      now.forEach((w, i) => { expect(Math.abs(w - last[i]!)).toBeLessThan(0.12); }); last = now;
    }
  });
  it("chỉ chọn 3 xe gần nhất, xe đang kêu không bị giành chỗ vì hơn kém vài mét", () => {
    const cars = [10, 20, 30, 28, 90].map((x) => ({ key: {}, position: { x, y: 0, z: 0 } })), ear = { x: 0, y: 0, z: 0 };
    expect(nearest(cars, ear, new Set()).map(({ position }) => position.x)).toEqual([10, 20, 28]); expect(HEARD).toBe(3);
    expect(nearest(cars, ear, new Set([cars[2]!.key])).map(({ position }) => position.x)).toEqual([10, 20, 30]);
  });
  it("đỉnh bị ghìm mềm dưới 1", () => { for (let x = -4; x <= 4; x += 0.05) { expect(Math.abs(softClip(x))).toBeLessThan(0.985); expect(softClip(x + 0.05)).toBeGreaterThanOrEqual(softClip(x)); } expect(softClip(0.5)).toBe(0.5); });
  it("cài đặt cũ vẫn đọc được, số hỏng thì về mặc định", () => {
    const store = (text: string) => ({ getItem: () => text, setItem: () => undefined, removeItem: () => undefined });
    expect(loadSettings(store('{"volume":0.4,"shake":0.5}'))).toMatchObject({ volume: 0.4, engine: 1, effects: 1, music: 0.6, musicOn: true });
    expect(loadSettings(store('{"engine":7,"music":"to","musicOn":false}'))).toMatchObject({ engine: 1, music: 0.6, musicOn: false });
  });
});
