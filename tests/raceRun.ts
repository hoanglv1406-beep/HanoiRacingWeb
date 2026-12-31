import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { STEP } from "../src/core/fixedStep";
import type { Level } from "../src/race/aiDriver";
import { BarrierColliders } from "../src/race/barriers";
import { Race, RACE_LAPS, type Racer } from "../src/race/race";
import { RacingLine } from "../src/race/racingLine";
import { Track } from "../src/race/track";
import { type CarModel, CARS } from "../src/vehicle/cars";
import { type Controls, NO_INPUT } from "../src/vehicle/vehicle";
import type { GroundMesh } from "../src/world/colliders";
import { loadGround, loop, mapWorld, readMap } from "./harness";

export const track = new Track(loop, readMap("roads.json"));
const lines = new Map<string, RacingLine>();
export const lineOf = (car: CarModel, surface = 1) => { const key = `${car.id} ${surface}`; let line = lines.get(key); if (!line) lines.set(key, line = new RacingLine(track, car.spec, 0, surface)); return line; };
let ground: ((file: string) => GroundMesh) | null = null;

export interface RaceOptions { level: Level; mixed?: boolean; mine?: string; seed: number; rivals?: number; seconds?: number; /** Độ bám mặt đường, 1 là khô. */ surface?: number;
  /** Người lái xe người chơi. Bỏ trống thì máy lái cùng độ khó. */
  player?: (race: Race, t: number) => Controls;
  each?: (race: Race, t: number, world: RAPIER.World) => void }

/** Đo độc lập với trọng tài: chiếu vị trí xe lên các điểm tim đường quanh chỗ cũ, cộng dồn quãng đường. */
class Odometer {
  private i: number; total: number;
  constructor(x: number, z: number) {
    let best = Infinity; this.i = 0;
    loop.points.forEach(([px, , pz], i) => { const d = Math.hypot(px - x, pz - z); if (d < best) { best = d; this.i = i; } });
    this.total = this.i > loop.length / 2 ? this.i - loop.length : this.i;
  }
  move(x: number, z: number): number {
    let best = Infinity, to = 0;
    for (let k = -140; k <= 40; k += 1) { const [px, , pz] = loop.points[((this.i + k) % loop.length + loop.length) % loop.length]!, d = Math.hypot(px - x, pz - z); if (d < best) { best = d; to = k; } }
    this.i = ((this.i + to) % loop.length + loop.length) % loop.length; this.total += to;
    return this.total;
  }
}

export interface CarReport { name: string; trait: string; car: string; place: number; finish: number | null; laps: number[]; resets: number; mistakes: number; fine: number; walls: number; hits: number; hardest: number; /** Lâu nhất không nhích nổi 5 m (giây). */ still: number }

/** Chạy một cuộc đua đủ 3 vòng. */
export async function runRace({ level, mixed = false, mine = "sport", seed, rivals, seconds = 420, surface = 1, player, each }: RaceOptions) {
  await RAPIER.init();
  ground ??= await loadGround();
  const model = CARS.find((c) => c.id === mine)!, { world, car, streamer } = mapWorld(ground, model.spec);
  car.surface = surface; new BarrierColliders(world, track);
  streamer.pin(track.grid.length ? Array.from({ length: Math.ceil(track.length / 20) }, (_, i) => { const [x, , z] = track.point(i * 20, 0); return { x, z }; }) : []);
  const [gx, , gz] = track.point(0, 0);
  for (let i = 0; i < 5000 && !(streamer.ready(gx, gz) && streamer.pinnedReady); i += 1) streamer.update(gx, gz);
  world.step();
  const race = new Race(track, world, car, model, CARS, (each) => lineOf(each, surface), { level, mixed, seed, ...(rivals === undefined ? {} : { rivals }) });
  if (!player) race.takeOver(level, undefined, seed + 55);
  const watch = new Map(race.racers.map((r) => [r, { odometer: new Odometer(r.sight.s === 0 ? 0 : r.car.current.position.x, r.car.current.position.z), total: 0, mark: 0, since: 0, still: 0, walls: 0, hits: 0, hardest: 0 }]));
  const crossed: Racer[] = [], up = new THREE.Vector3();
  let t = 0, wrongRank = 0, checks = 0, lift = 0, tilt = 1, passes = 0, before = "", physics = 0, together = 0, contact = 0, longestContact = 0;
  for (; t < seconds && !race.done; t += STEP) {
    const began = performance.now();
    race.drive(STEP, player ? player(race, t) : NO_INPUT); world.step(); race.step(STEP);
    physics += performance.now() - began;
    each?.(race, t, world); race.events.length = 0;
    let touching = false;
    for (const r of race.racers) {
      const w = watch.get(r)!, { x, y, z } = r.car.current.position, was = w.total;
      w.total = w.odometer.move(x, z);
      if (was < loop.length * RACE_LAPS && w.total >= loop.length * RACE_LAPS && !crossed.includes(r)) crossed.push(r);
      if (race.running && r.finish === null) { if (Math.abs(w.total - w.mark) >= 5) { w.mark = w.total; w.since = t; } else w.still = Math.max(w.still, t - w.since); } else { w.mark = w.total; w.since = t; }
      for (const e of r.car.events) { if (e.kind === "wall") w.walls += 1; if (e.kind === "car") { w.hits += 1; w.hardest = Math.max(w.hardest, e.force); touching = true; } if (e.kind === "scrape") touching = true; }
      r.car.events.length = 0;
      lift = Math.max(lift, y - loop.points[Math.floor(r.sight.s)]![1]); tilt = Math.min(tilt, up.set(0, 1, 0).applyQuaternion(r.car.current.rotation).y);
    }
    contact = touching ? contact + STEP : 0; longestContact = Math.max(longestContact, contact);
    if (!race.running) continue;
    // Hạng phải khớp với quãng đường đo độc lập. Hai xe cách nhau dưới 3 m thì phép chiếu không phân biệt được.
    const racing = race.order.filter((r) => r.finish === null);
    for (let i = 1; i < racing.length; i += 1) { checks += 1; if (watch.get(racing[i]!)!.total > watch.get(racing[i - 1]!)!.total + 3) wrongRank += 1; }
    const now = racing.map((r) => r.name).join(); if (before && now !== before && now.length === before.length) passes += 1; before = now;
    if (racing.length > 1 && racing[0]!.progress - racing.at(-1)!.progress < 80) together += STEP;
  }
  const cars: CarReport[] = race.racers.map((r) => { const w = watch.get(r)!; return { name: r.name, trait: r.trait, car: r.model.id, place: r.place, finish: r.finish, laps: r.laps, resets: r.resets, mistakes: r.driver?.mistakes ?? 0, fine: r.fine, walls: w.walls, hits: w.hits, hardest: w.hardest, still: w.still }; });
  const report = { level, mixed, mine, seed, seconds: t, cars, wrongRank, checks, passes, together, lift, tilt: Math.acos(Math.min(tilt, 1)) * 180 / Math.PI, longestContact, stepMs: physics / (t / STEP), finishOrderOk: crossed.map((r) => r.name).join() === race.order.filter((r) => r.finish !== null).map((r) => r.name).join() };
  race.dispose(); world.free();
  return report;
}
export type RaceReport = Awaited<ReturnType<typeof runRace>>;
