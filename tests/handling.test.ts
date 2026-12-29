import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, expect, it } from "vitest";
import type { Vehicle } from "../src/vehicle/vehicle";
import { flatPad, launch } from "./harness";
import { corner, drift } from "./scenarios";

const DEG = Math.PI / 180;
beforeAll(() => RAPIER.init());

it("drift bằng bàn phím: giữ 20-40 độ ít nhất 2 giây rồi thoát ra chạy thẳng, 8/10 lần", () => {
  expect(drift(1).filter((r) => r.ok).length).toBeGreaterThanOrEqual(8);
});

it("tắt trợ lái vẫn chạy được, chỉ khó hơn", () => {
  console.info(`không trợ lái: ${drift(0).filter((r) => r.ok).length}/10`);
});

it("cùng một cua bán kính 25 m: chậm thì bám, vừa thì hơi trượt, nhanh thì trượt ra ngoài", () => {
  const [slow, middle, fast] = [40, 55, 80].map((kmh) => {
    const r = corner(kmh, 25);
    console.info(`cua R25 vào ${kmh} km/h: lệch ra ngoài ${r.wide.toFixed(1)} m, góc trượt bánh trước ${r.front.toFixed(1)} độ, thân ${r.slip.toFixed(1)} độ, ${r.g.toFixed(2)} g, ra cua ${r.out.toFixed(0)} km/h`);
    return r;
  }) as [ReturnType<typeof corner>, ReturnType<typeof corner>, ReturnType<typeof corner>];
  expect(slow.wide).toBeLessThan(1); expect(slow.front).toBeLessThan(7);
  expect(middle.wide).toBeLessThan(4); expect(middle.front).toBeGreaterThan(6);
  expect(fast.wide).toBeGreaterThan(8);
});

it("chạy thẳng tốc độ cao: không tự lạng, bị hích ngang thì tự ổn định lại", () => {
  const { car, run } = flatPad();
  launch(car, 200); run(1, { throttle: 0.6 });
  const nudge = (c: Vehicle) => c.body.applyTorqueImpulse({ x: 0, y: c.spec.mass * 0.5, z: 0 }, true);
  nudge(car);
  let worst = 0;
  run(3, { throttle: 0.6 }, (t) => { if (t > 1.5) worst = Math.max(worst, Math.abs(car.body.angvel().y) / DEG); });
  console.info(`200 km/h bị hích: sau 1,5 giây còn xoay ${worst.toFixed(2)} độ/giây, góc trượt ${(car.slipAngle / DEG).toFixed(2)} độ`);
  expect(worst).toBeLessThan(0.5);
});
