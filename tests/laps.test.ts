import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { expect, it } from "vitest";
import { STEP } from "../src/core/fixedStep";
import { Autopilot } from "../src/vehicle/autopilot";
import { loadGround, loop, mapWorld } from "./harness";

it("tự chạy 3 vòng quanh hồ: không lọt map, không nảy, không kẹt", async () => {
  await RAPIER.init();
  const { car, place, step, streamer } = mapWorld(await loadGround());
  const [x, y, z] = loop.points[0]!, [nx, , nz] = loop.points[3]!;
  place(x, y, z, Math.atan2(nx - x, nz - z));
  const pilot = new Autopilot(loop), up = new THREE.Vector3(), laps: number[] = [];
  pilot.start(x, z);
  let height = 0, bounce = 0, airborne = 0, offset = 0, still = 0, tilt = 1, tiles = 0, lapStart = 0, top = 0;
  for (let i = 0; i < 60 * 300 && laps.length < 3; i += 1) {
    step(pilot.update(car));
    if (i < 60) continue;
    height = Math.max(height, Math.abs(car.current.position.y - loop.points[pilot.s]![1]));
    bounce = Math.max(bounce, Math.abs(car.body.linvel().y));
    airborne += car.wheels.some((w) => w.contact) ? 0 : 1;
    offset = Math.max(offset, pilot.offset);
    still = car.kmh < 5 ? still + 1 : 0;
    tilt = Math.min(tilt, up.set(0, 1, 0).applyQuaternion(car.current.rotation).y);
    tiles = Math.max(tiles, streamer.count); top = Math.max(top, car.kmh);
    expect(still).toBeLessThan(60);
    if (pilot.travelled >= loop.length * (laps.length + 1)) { laps.push((i - lapStart) * STEP); lapStart = i; }
  }
  console.info(`3 vòng: ${laps.map((t) => t.toFixed(1)).join(", ")} s, nhanh nhất ${top.toFixed(0)} km/h, lệch cao độ ${(height * 100).toFixed(1)} cm, vận tốc đứng ${bounce.toFixed(2)} m/s, lệch tim ${offset.toFixed(2)} m, tối đa ${tiles} ô va chạm`);
  expect(laps).toHaveLength(3);
  expect(height).toBeLessThan(0.05);
  expect(bounce).toBeLessThan(0.4);
  expect(airborne).toBe(0);
  expect(offset).toBeLessThan(2);
  expect(tilt).toBeGreaterThan(Math.cos(4 * Math.PI / 180));
}, 60_000);
