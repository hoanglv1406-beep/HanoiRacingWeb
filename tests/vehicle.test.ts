import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { loadSpec } from "../src/ui/tunePanel";
import { stickCurve } from "../src/vehicle/driverInput";
import { Drivetrain, torqueAt } from "../src/vehicle/drivetrain";
import { TUNE_GROUPS } from "../src/vehicle/carSpec";
import { CARS } from "../src/vehicle/cars";
import { SPORT_CAR } from "../src/vehicle/sportCar";
import { tireCurve } from "../src/vehicle/tires";
import { Pose, steerLimit } from "../src/vehicle/vehicle";
import { flatPad } from "./harness";

const DEG = Math.PI / 180;
const angles = (rotation: THREE.Quaternion) => { const e = new THREE.Euler().setFromQuaternion(rotation, "YXZ"); return { pitch: e.x / DEG, roll: e.z / DEG }; };

beforeAll(() => RAPIER.init());

it.each(CARS)("$id: mọi thông số trong bảng F2 đều nằm trong khoảng kéo được", ({ spec }) => {
  for (const { key, min, max } of TUNE_GROUPS.flatMap((g) => g.rows)) {
    expect(spec[key], key).toBeGreaterThanOrEqual(min);
    expect(spec[key], key).toBeLessThanOrEqual(max);
  }
});

it("thông số đã lưu: nhận số hợp lệ, bỏ số vượt khoảng, dữ liệu hỏng thì về mặc định", () => {
  expect(loadSpec('{"mass":1000,"rearGrip":99,"la":1}', SPORT_CAR)).toEqual({ ...SPORT_CAR, mass: 1000 });
  expect(loadSpec("{hỏng", SPORT_CAR)).toEqual(SPORT_CAR);
  expect(loadSpec(null, SPORT_CAR)).toEqual(SPORT_CAR);
});

it("cần lái tay cầm: có vùng chết, hết cần là hết lái, đối xứng", () => {
  expect(stickCurve(0.1)).toBe(0);
  expect(stickCurve(1)).toBe(1);
  expect(stickCurve(-0.6)).toBe(-stickCurve(0.6));
});

describe("động cơ và hộp số", () => {
  it("mô-men nội suy theo bảng, hết bảng thì bằng 0", () => {
    expect(torqueAt([[0, 100], [1000, 300]], 500)).toBe(200);
    expect(torqueAt([[0, 100], [1000, 300]], 1500)).toBe(0);
  });
  it("lên đủ 6 số, về lại số 1, không nhảy số liên tục", () => {
    const box = new Drivetrain(SPORT_CAR), seen: number[] = [];
    const drive = (speed: number, throttle: number) => { box.step(1 / 60, speed, throttle, false, true); if (seen.at(-1) !== box.gear) seen.push(box.gear); };
    for (let i = 0; i < 3000; i += 1) drive(i / 3000 * 82, 1);
    for (let i = 3000; i > 0; i -= 1) drive(i / 3000 * 82, 0);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]);
  });
});

describe("trên bãi phẳng", () => {
  it("đứng yên thì nằm ngang, đúng cao độ, không trôi", () => {
    const { car, run } = flatPad();
    const { x, z } = car.current.position;
    run(5);
    expect(Math.abs(car.current.position.y)).toBeLessThan(0.02);
    expect(Math.hypot(car.current.position.x - x, car.current.position.z - z)).toBeLessThan(0.01);
    const { pitch, roll } = angles(car.current.rotation);
    expect(Math.abs(pitch) + Math.abs(roll)).toBeLessThan(0.1);
  });

  it("0-100, phanh 100-0, tốc độ tối đa đúng tầm xe thể thao", () => {
    const { car, run } = flatPad();
    const sprint = run(20, { throttle: 1 }, () => car.kmh >= 100);
    const from = car.current.position.z;
    run(10, { brake: 1 }, () => car.velocity.z < 0.1);
    const stopping = car.current.position.z - from;
    const fast = flatPad();
    fast.run(75, { throttle: 1 });
    console.info(`0-100: ${sprint.toFixed(2)} s, phanh 100-0: ${stopping.toFixed(1)} m, tối đa: ${fast.car.kmh.toFixed(0)} km/h`);
    expect(sprint).toBeGreaterThan(3.5); expect(sprint).toBeLessThan(4.8);
    expect(stopping).toBeGreaterThan(31); expect(stopping).toBeLessThan(39);
    expect(fast.car.kmh).toBeGreaterThan(280); expect(fast.car.kmh).toBeLessThan(330);
    expect(Math.abs(fast.car.current.position.x)).toBeLessThan(0.5); // chạy thẳng, không tự lệch
  });

  it("chúi đầu khi phanh, ngóc đầu khi ga, nghiêng ra ngoài khi cua", () => {
    const { car, run } = flatPad();
    run(1, { throttle: 1 });
    expect(angles(car.current.rotation).pitch).toBeLessThan(-0.3);
    run(20, { throttle: 1 }, () => car.kmh >= 90);
    run(0.8, { brake: 1 });
    expect(angles(car.current.rotation).pitch).toBeGreaterThan(0.5);
    run(20, { throttle: 1 }, () => car.kmh >= 80);
    run(2, { steer: 1, throttle: 0.3 });
    expect(car.body.angvel().y).toBeGreaterThan(0.2); // lái dương là rẽ trái
    expect(angles(car.current.rotation).roll).toBeGreaterThan(1); // bên trái nhấc lên
  });

  it("đánh lái giảm dần khi chạy nhanh", () => {
    const limits = [0, 50, 100, 200].map((kmh) => steerLimit(SPORT_CAR, kmh / 3.6) / DEG);
    expect(limits[0]).toBeCloseTo(SPORT_CAR.steerLow);
    for (let i = 1; i < limits.length; i += 1) expect(limits[i]!).toBeLessThan(limits[i - 1]!);
    expect(limits[3]).toBeLessThan(8);
  });

  it.each([60, 100])("phanh tay ở %i km/h: văng đuôi, giữ được bằng ga, trả lái thì thoát", (kmh) => {
    for (const after of ["giữ", "thoát"]) {
      const { car, run } = flatPad();
      run(20, { throttle: 1 }, () => car.kmh >= kmh);
      let peak = 0;
      run(1.5, (t) => (t < 0.6 ? { steer: 1, handbrake: true } : { steer: 1, throttle: 1 }), () => { peak = Math.max(peak, Math.abs(car.slipAngle) / DEG); });
      expect(peak).toBeGreaterThan(20); expect(peak).toBeLessThan(60);
      if (after === "giữ") { expect(Math.abs(car.slipAngle) / DEG).toBeGreaterThan(12); continue; }
      const time = run(4, { steer: -0.6, throttle: 0.5 }, () => Math.abs(car.slipAngle) / DEG < 6);
      expect(time).toBeLessThan(2.5);
    }
  });

  it("S phanh tới dừng rồi mới lùi, W kéo xe tiến lại", () => {
    const { car, run } = flatPad();
    run(3, { throttle: 1 });
    run(6, { brake: 1 });
    expect(car.kmh).toBeLessThan(-10); expect(car.drivetrain.label).toBe("R");
    run(4, { throttle: 1 });
    expect(car.kmh).toBeGreaterThan(10); expect(car.drivetrain.gear).toBeGreaterThan(0);
  });
});

it("góc trượt: bám tăng tới đỉnh rồi giảm về mức trượt", () => {
  expect(tireCurve(0, 0.8)).toBe(0);
  expect(tireCurve(1, 0.8)).toBeCloseTo(1);
  expect(tireCurve(10, 0.8)).toBeCloseTo(0.8);
});

it("nội suy hình ảnh: màn 144 Hz thấy xe chạy đều dù vật lý 60 Hz", () => {
  const { car, run } = flatPad();
  run(20, { throttle: 1 }, () => car.kmh >= 72);
  const shown = new Pose(), speeds: number[] = [];
  let owed = 0, last = NaN;
  for (let i = 0; i < 288; i += 1) {
    owed += 1 / 144;
    while (owed >= 1 / 60) { run(1 / 60, { throttle: 0.15 }); owed -= 1 / 60; }
    const { z } = shown.blend(car.previous, car.current, owed * 60).position;
    if (i > 5) speeds.push((z - last) * 144);
    last = z;
  }
  for (let i = 1; i < speeds.length; i += 1) expect(Math.abs(speeds[i]! - speeds[i - 1]!)).toBeLessThan(0.1);
});
