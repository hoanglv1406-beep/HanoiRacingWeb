import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, expect, it } from "vitest";
import type { CarSpec } from "../src/vehicle/carSpec";
import { CARS } from "../src/vehicle/cars";
import { flatPad, launch, record } from "./harness";

const DEG = Math.PI / 180;
beforeAll(() => RAPIER.init());

/** Vào cua ở `kmh`, bẻ hết lái, giữ Space `tap` giây rồi nhả; vẫn giữ lái thêm 0,5 giây như người chơi thật rồi thả tay. */
function slide(spec: CarSpec, kmh: number, tap: number, throttle: number) {
  const { car, run } = flatPad({}, spec);
  launch(car, kmh); run(0.2, { throttle });
  let peak = 0, wrong = 0, settled = NaN, calm = 0;
  run(5, (t) => ({ steer: t < tap + 0.7 ? 1 : 0, handbrake: t > 0.2 && t < 0.2 + tap, throttle: t < 0.2 + tap ? throttle : 0.5 }), (t) => {
    const angle = -car.slipAngle / DEG;
    peak = Math.max(peak, angle);
    if (car.kmh > 25) wrong = Math.max(wrong, -angle); // gần dừng thì góc này chỉ là do bẻ lái, không phải văng
    calm = Math.abs(angle) < 5 ? calm + 1 / 60 : 0;
    if (t > 0.2 + tap && calm > 0.3 && Number.isNaN(settled)) settled = t - tap - 0.2 - 0.3;
  });
  return { kmh, tap, throttle, peak, wrong, settled, kept: car.kmh };
}

it.each(CARS.filter(({ id }) => id !== "sport"))("$id: Space trong cua thì đuôi trượt 10-20 độ rồi tự ổn định, không quay vòng", ({ id, spec }) => {
  const runs = [40, 50, 60, 70, 85, 100].flatMap((kmh) => [0.3, 0.6, 1.2].map((tap) => slide(spec, kmh, tap, tap === 0.6 ? 1 : 0)));
  console.info(runs.map((r) => `${id} ${r.kmh} km/h, Space ${r.tap} s: văng ${r.peak.toFixed(1)} độ, ngược ${r.wrong.toFixed(1)}, ổn định sau ${r.settled.toFixed(2)} s, còn ${r.kept.toFixed(0)} km/h`).join("\n"));
  record(`phanh-tay-${id}`, runs);
  for (const r of runs) {
    const at = `${r.kmh} km/h, Space ${r.tap} giây`;
    expect(r.peak, at).toBeGreaterThanOrEqual(10); expect(r.peak, at).toBeLessThanOrEqual(20);
    expect(r.wrong, at).toBeLessThan(8); expect(r.settled, at).toBeLessThan(1.5);
  }
});
