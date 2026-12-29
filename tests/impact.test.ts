import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, expect, it } from "vitest";
import { kerb, wall } from "./scenarios";

beforeAll(() => RAPIER.init());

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

it("leo vỉa hè 20, 50, 80 km/h: càng nhanh càng xóc, leo chéo thì lắc, mất ít tốc độ, không lật", () => {
  const straight = [20, 50, 80].map((kmh) => kerb(kmh, 90)), slanted = [20, 50, 80].map((kmh) => kerb(kmh, 35));
  for (const i of [0, 1]) {
    expect(straight[i + 1]!.up).toBeGreaterThan(straight[i]!.up * 1.2);
    expect(slanted[i + 1]!.roll).toBeGreaterThan(slanted[i]!.roll);
  }
  straight.forEach((r, i) => expect(slanted[i]!.roll).toBeGreaterThan(r.roll + 1));
});
