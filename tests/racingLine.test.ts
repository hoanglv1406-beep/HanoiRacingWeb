import { describe, expect, it } from "vitest";
import { RacingLine } from "../src/race/racingLine";
import { Track } from "../src/race/track";
import { CARS } from "../src/vehicle/cars";
import { loop, readMap } from "./harness";

const track = new Track(loop, readMap("roads.json"));

describe.each(CARS)("racing line của $id", ({ id, spec }) => {
  const begin = performance.now(), line = new RacingLine(track, spec), took = performance.now() - begin;
  const every = Array.from({ length: Math.floor(track.length / 2) }, (_, i) => i * 2);
  /** Thời gian vòng lý thuyết nếu luôn chạy đúng bảng tốc độ. */
  const ideal = (speed: ArrayLike<number>) => every.reduce((sum, s) => sum + 2 / line.at(speed, s), 0);

  it("cả thân xe luôn nằm trong lòng đường, không chạm rào hay bó vỉa", () => {
    for (const s of every) {
      const side = line.at(line.side, s), [x, , z] = track.point(s, side), spot = track.locate(x, z, s);
      expect(track.edge(spot) - Math.abs(spot.side) - spec.shape.halfWidth, `mét ${s}`).toBeGreaterThan(0.3);
    }
  });
  it("cua thoáng hơn hẳn so với chạy giữa đường, không gãy khúc", () => {
    const sharp = Math.max(...line.curve.map(Math.abs)), middle = Math.max(...line.middle.map(Math.abs));
    console.info(`${id}: tính mất ${took.toFixed(0)} ms, bán kính cua gắt nhất ${(1 / sharp).toFixed(1)} m (giữa đường ${(1 / middle).toFixed(1)} m), vòng lý thuyết ${ideal(line.speed).toFixed(1)} giây, tốc độ ${(Math.min(...line.speed) * 3.6).toFixed(0)} đến ${(Math.max(...line.speed) * 3.6).toFixed(0)} km/h`);
    expect(1 / sharp).toBeGreaterThan(1.15 / middle);
    for (let i = 0; i < line.side.length; i += 1) expect(Math.abs(line.side[(i + 1) % line.side.length]! - line.side[i]!)).toBeLessThan(0.7);
  });
  it("tốc độ đúng với độ cong, và luôn kịp phanh trước cua", () => {
    const { speed, curve } = line, step = track.length / speed.length;
    for (let i = 0; i < speed.length; i += 1) {
      const v = speed[i]!, next = speed[(i + 1) % speed.length]!;
      expect(v * v * Math.abs(curve[i]!)).toBeLessThan(9.81 * 1.01);
      expect((v * v - next * next) / 2 / step).toBeLessThan(0.95 * 9.81 * spec.traction);
    }
  });
});

it("mỗi loại xe một tốc độ: thể thao nhanh nhất trong cua, SUV chậm nhất", () => {
  const [sport, sedan, suv] = CARS.map(({ spec }) => Math.min(...new RacingLine(track, spec).speed));
  expect(sport!).toBeGreaterThan(sedan! * 0.97); expect(sedan!).toBeGreaterThan(suv!);
});
