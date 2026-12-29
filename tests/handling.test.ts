import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, expect, it } from "vitest";
import type { Vehicle } from "../src/vehicle/vehicle";
import { flatPad, launch } from "./harness";
import { KeyboardDrifter } from "./keyboardDriver";

const DEG = Math.PI / 180;
beforeAll(() => RAPIER.init());

/** Mười lần drift: tốc độ vào, bên rẽ và thời gian giữ Space khác nhau, như người chơi thật. */
const TRIES = Array.from({ length: 10 }, (_, i) => ({ kmh: 55 + i * 4.5, side: (i % 2 ? -1 : 1) as 1 | -1, tap: [0.35, 0.5, 0.65][i % 3]! }));

function drift(assist: number) {
  return TRIES.map(({ kmh, side, tap }) => {
    const { car, run } = flatPad({ assist });
    launch(car, kmh); run(0.3, { throttle: 0.5 });
    const driver = new KeyboardDrifter(side, tap);
    let input = driver.drive(car);
    run(10, () => input, () => { input = driver.drive(car); return !Number.isNaN(driver.recovered); });
    const ok = driver.best >= 2 && driver.peak < 75 && driver.recovered < 3;
    console.info(`drift ${assist ? "có" : "không"} trợ lái, vào ${kmh.toFixed(0)} km/h, Space ${tap} s: ${ok ? "ĐẠT" : "hỏng"}, giữ 20-40 độ ${driver.best.toFixed(1)} s, đỉnh ${driver.peak.toFixed(0)} độ, thoát ${driver.recovered.toFixed(1)} s, ra ${car.kmh.toFixed(0)} km/h`);
    return ok;
  }).filter(Boolean).length;
}

it("drift bằng bàn phím: giữ 20-40 độ ít nhất 2 giây rồi thoát ra chạy thẳng, 8/10 lần", () => {
  expect(drift(1)).toBeGreaterThanOrEqual(8);
});

it("tắt trợ lái vẫn chạy được, chỉ khó hơn", () => {
  console.info(`không trợ lái: ${drift(0)}/10`);
});

/** Chạy theo cung tròn 90 độ bán kính `radius`, giữ ga đều; trả về độ trượt ra ngoài. */
function corner(kmh: number, radius: number) {
  const { car, run } = flatPad();
  car.place({ x: 0, y: 0, z: 0 }, 0); launch(car, kmh);
  const speed = kmh / 3.6, center = { x: radius, z: 30 };
  let wide = 0, slip = 0, g = 0, front = 0;
  const steer = () => {
    const { x, z } = car.current.position, look = 4 + speed * 0.3;
    // Điểm ngắm trên đường: thẳng 30 m, cung 90 độ sang trái, rồi thẳng.
    let s = z < center.z ? z : x > center.x ? center.z + radius * Math.PI / 2 + x - center.x : center.z + radius * Math.atan2(z - center.z, center.x - x);
    s += look;
    const a = (s - center.z) / radius, [tx, tz] = a < 0 ? [0, s] : a < Math.PI / 2 ? [center.x - radius * Math.cos(a), center.z + radius * Math.sin(a)] : [center.x + s - center.z - radius * Math.PI / 2, center.z + radius];
    const e = Math.atan2(tx - x, tz - z) - car.heading;
    return Math.max(-1, Math.min(1, Math.atan(5.6 * Math.sin(e) / look) * 1.3 / car.steerRange));
  };
  run(12, () => ({ steer: steer(), throttle: car.velocity.length() < speed ? 0.7 : 0 }), () => {
    const { x, z } = car.current.position;
    if (z > center.z && x < center.x) {
      wide = Math.max(wide, Math.hypot(x - center.x, z - center.z) - radius);
      slip = Math.max(slip, Math.abs(car.slipAngle) / DEG); front = Math.max(front, car.wheels[0]!.slip * car.spec.peakSlip);
      g = Math.max(g, Math.abs(car.body.angvel().y) * car.velocity.length() / 9.81);
    } else if (z > center.z + 5) wide = Math.max(wide, z - center.z - radius);
    return x > center.x + 40 || z > center.z + radius + 40;
  });
  return { wide, slip, front, g, out: car.velocity.length() * 3.6 };
}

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
