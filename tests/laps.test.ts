import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { expect, it } from "vitest";
import { STEP } from "../src/core/fixedStep";
import { Autopilot, pilotFor } from "../src/vehicle/autopilot";
import { CARS } from "../src/vehicle/cars";
import { splitGround } from "../src/world/colliders";
import { loadGround, loop, manifest, mapWorld, record } from "./harness";

/** SUV cao và treo mềm nên được phép nghiêng nhiều hơn (độ). */
const MOST_TILT: Record<string, number> = { sport: 4, sedan: 5, suv: 8 };

it.each(CARS)("$id tự chạy 3 vòng quanh hồ: không lọt map, không nảy, không kẹt", async ({ id, spec }) => {
  await RAPIER.init();
  const { car, place, step, streamer } = mapWorld(await loadGround(), spec);
  const [x, y, z] = loop.points[0]!, [nx, , nz] = loop.points[3]!;
  place(x, y, z, Math.atan2(nx - x, nz - z));
  const pilot = new Autopilot(loop, pilotFor(spec)), up = new THREE.Vector3(), laps: number[] = [];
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
  console.info(`${id}, 3 vòng: ${laps.map((t) => t.toFixed(1)).join(", ")} s, nhanh nhất ${top.toFixed(0)} km/h, lệch cao độ ${(height * 100).toFixed(1)} cm, vận tốc đứng ${bounce.toFixed(2)} m/s, lệch tim ${offset.toFixed(2)} m, nghiêng ${(Math.acos(tilt) * 180 / Math.PI).toFixed(1)} độ, tối đa ${tiles} ô va chạm`);
  record(`vong-${id}`, { laps, top, height, bounce, offset, airborne, tilt: Math.acos(tilt) * 180 / Math.PI });
  expect(laps).toHaveLength(3);
  expect(height).toBeLessThan(0.05);
  expect(bounce).toBeLessThan(0.4);
  expect(airborne).toBe(0);
  expect(offset).toBeLessThan(2);
  expect(tilt).toBeGreaterThan(Math.cos(MOST_TILT[id]! * Math.PI / 180));
}, 120_000);

it("chia mặt đất thành mảnh: không mất tam giác nào, đúng vị trí, mỗi mảnh đủ nhỏ để không khựng hình", async () => {
  const ground = await loadGround();
  for (const tile of manifest.tiles) {
    const whole = ground(tile.file), chunks = splitGround(whole, tile, manifest.tileSize);
    expect(chunks.reduce((sum, c) => sum + c.indices.length, 0)).toBe(whole.indices.length);
    const total = ({ vertices, indices }: typeof whole) => indices.reduce((sum, i) => sum + vertices[i * 3]! + vertices[i * 3 + 1]! * 3 + vertices[i * 3 + 2]! * 7, 0);
    expect(chunks.reduce((sum, c) => sum + total(c), 0)).toBeCloseTo(total(whole), 0);
    expect(Math.max(...chunks.map((c) => c.indices.length / 3))).toBeLessThan(1500);
  }
});

it("chạy 310 km/h qua các ô: va chạm luôn dựng xong trước khi xe tới", async () => {
  const { streamer, place } = mapWorld(await loadGround());
  const [west, south, east, north] = manifest.bounds, z = -(south + north) / 2;
  place(west + 30, 0, z, Math.PI / 2);
  for (let x = west + 30; x < east - 30; x += 310 / 3.6 * STEP) { streamer.update(x, z); expect(streamer.ready(x, z), `x = ${x.toFixed(0)}`).toBe(true); }
});
