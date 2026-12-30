import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { expect, it } from "vitest";
import { CARS } from "../src/vehicle/cars";
import type { Controls } from "../src/vehicle/vehicle";
import { groundHeight, type RoadGraph, RoadIndex } from "../src/world/mapData";
import { loadGround, manifest, mapWorld, readMap, record } from "./harness";

const RUNS = 60, SECONDS = 20;

/** Mỗi xe một file test để chạy song song. */
export const crashTest = (id: string) => it(`${id}: lái phá khắp map, đâm nhà, leo vỉa hè, lao xuống hồ mà không lọt map, không lật, không kẹt`, async () => {
  await RAPIER.init();
  const { car, place, step } = mapWorld(await loadGround(), CARS.find((c) => c.id === id)!.spec);
  const [west, south, east, north] = manifest.bounds;
  const graph = readMap<RoadGraph>("roads.json"), index = new RoadIndex(graph);
  /** Cao độ mặt đường dưới xe. Xe chạy lên cầu Chương Dương thì tính theo mặt cầu, không phải nền đất bên dưới. */
  const floor = (x: number, y: number, z: number) => {
    const low = groundHeight(manifest, x, z), deck = y - low > 1 ? index.nearest(x, z, 12, ({ bridge }) => bridge)?.position[1] : undefined;
    return deck !== undefined && y - deck > -1 ? Math.max(low, deck) : low;
  };
  const roads = graph.edges.filter(({ bridge, points }) => {
    const [x, , z] = points[0]!;
    return !bridge && x > west + 20 && x < east - 20 && -z > south + 20 && -z < north - 20;
  });
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const problems: string[] = [], up = new THREE.Vector3(), from = new THREE.Vector3();
  let wedged = 0;
  for (let run = 0; run < RUNS; run += 1) {
    const { points } = roads[Math.floor(random() * roads.length)]!, [x, y, z] = points[0]!, [bx, , bz] = points[1]!;
    place(x, y, z, Math.atan2(bx - x, bz - z));
    let input: Controls = { throttle: 1, brake: 0, steer: 0, handbrake: false }, still = 0, tries = 0, escape = 0;
    for (let i = 0; i < 60 * SECONDS; i += 1) {
      if (i % 45 === 0) input = { throttle: random() < 0.85 ? 1 : 0, brake: random() < 0.12 ? 1 : 0, steer: random() < 0.4 ? 0 : random() * 2 - 1, handbrake: random() < 0.1 };
      // Kẹt thì lùi rồi tiến, như người lái thật.
      step(escape > 0 ? { throttle: tries % 2 ? 0 : 1, brake: tries % 2, steer: Math.sin(tries * 2 + run), handbrake: false } : input);
      const p = car.current.position, height = p.y - floor(p.x, p.y, p.z), at = `lượt ${run} tại ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`;
      if (!Number.isFinite(height)) { problems.push(`${at}: số hỏng`); break; }
      if (height < -1 || height > 2.5) { problems.push(`${at}: cao ${height.toFixed(1)} m so với đất`); break; }
      if (up.set(0, 1, 0).applyQuaternion(car.current.rotation).y < 0.5) { problems.push(`${at}: lật`); break; }
      still = Math.abs(car.kmh) < 1 ? still + 1 : 0;
      if (tries === 0 && still > 45) { tries = 1; escape = 100; from.copy(p); }
      if (escape > 0 && --escape === 0) {
        if (from.distanceTo(p) > 1.5) { tries = 0; still = 0; } else if (++tries > 6) { wedged += 1; problems.push(`${at}: kẹt`); break; } else escape = 100;
      }
    }
  }
  console.info(`${id}, lái phá ${RUNS} lượt: ${problems.length} lỗi, ${wedged} lần kẹt phải bấm R`);
  record(`lai-pha-${id}`, { runs: RUNS, problems, wedged });
  expect(problems).toEqual([]);
}, 120_000);
