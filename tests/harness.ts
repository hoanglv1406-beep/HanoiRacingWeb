import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { STEP } from "../src/core/fixedStep";
import type { RaceLoop } from "../src/vehicle/autopilot";
import type { CarSpec } from "../src/vehicle/carSpec";
import { SPORT_CAR } from "../src/vehicle/sportCar";
import { type Controls, NO_INPUT, Vehicle } from "../src/vehicle/vehicle";
import { type ColliderFile, ColliderStreamer, GROUND_GROUPS, GROUND_MESHES, type GroundMesh } from "../src/world/colliders";
import type { Manifest } from "../src/world/mapData";

export const readMap = <T>(name: string) => JSON.parse(readFileSync(`public/map/${name}`, "utf8")) as T;
export const manifest = readMap<Manifest>("manifest.json");
export const loop = readMap<RaceLoop>("race_loop.json");

/** Ghi số đo ra artifacts/gd2 để làm bảng nghiệm thu. */
export function record(name: string, data: unknown): void {
  mkdirSync("artifacts/gd2", { recursive: true });
  writeFileSync(`artifacts/gd2/${name}.json`, JSON.stringify(data, (_, v) => (typeof v === "number" ? +v.toFixed(2) : v), 1));
}

const newWorld = () => { const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = STEP; return world; };

/** Xe trên bãi phẳng vô tận, để đo hiệu năng thuần. */
export function flatPad(change: Partial<CarSpec> = {}, base: CarSpec = SPORT_CAR) {
  const world = newWorld();
  world.createCollider(RAPIER.ColliderDesc.cuboid(9000, 1, 9000).setTranslation(0, -1, 0).setCollisionGroups(GROUND_GROUPS));
  const car = new Vehicle(world, { ...base, ...change });
  const run = (seconds: number, input: Partial<Controls> | ((t: number) => Partial<Controls>) = {}, each?: (t: number) => boolean | void) => {
    for (let i = 0; i < Math.round(seconds / STEP); i += 1) {
      const t = i * STEP;
      car.step(STEP, { ...NO_INPUT, ...(typeof input === "function" ? input(t) : input) });
      world.step(); car.afterStep();
      if (each?.(t + STEP)) return t + STEP;
    }
    return seconds;
  };
  run(1);
  return { world, car, run };
}

/** Cho xe chạy ngay ở tốc độ này theo hướng mũi xe, khỏi phải lấy đà. */
export function launch(car: Vehicle, kmh: number): void {
  const { heading } = car, v = kmh / 3.6;
  car.body.setLinvel({ x: Math.sin(heading) * v, y: 0, z: Math.cos(heading) * v }, true);
}

/** Mặt đất của mọi ô, giải nén từ đúng các GLB mà game tải. */
export async function loadGround(): Promise<(file: string) => GroundMesh> {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const meshes = new Map<string, GroundMesh>();
  await Promise.all(manifest.tiles.map(async ({ file }) => {
    const vertices: number[] = [], indices: number[] = [];
    for (const node of (await io.read(`public/map/tiles/${file}`)).getRoot().listNodes()) {
      if (!GROUND_MESHES.has(node.getName())) continue;
      const [ox, oy, oz] = node.getTranslation();
      for (const primitive of node.getMesh()!.listPrimitives()) {
        const base = vertices.length / 3, position = primitive.getAttribute("POSITION")!.getArray()!;
        for (let i = 0; i < position.length; i += 3) vertices.push(position[i]! + ox, position[i + 1]! + oy, position[i + 2]! + oz);
        for (const index of primitive.getIndices()!.getArray()!) indices.push(base + index);
      }
    }
    meshes.set(file, { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) });
  }));
  return (file) => meshes.get(file)!;
}

export function mapWorld(ground: (file: string) => GroundMesh, spec: CarSpec = SPORT_CAR) {
  const world = newWorld();
  const streamer = new ColliderStreamer(world, manifest.tiles, manifest.tileSize, readMap<ColliderFile>("colliders.json"), ground);
  const car = new Vehicle(world, { ...spec });
  const place = (x: number, y: number, z: number, heading: number) => {
    car.place({ x, y, z }, heading);
    for (let i = 0; i < 2000 && !streamer.ready(x, z); i += 1) streamer.update(x, z);
    world.step(); // để bộ dò tia thấy các khối vừa thêm
    car.place({ x, y, z }, heading);
  };
  const step = (input: Controls) => {
    const { x, z } = car.current.position;
    streamer.update(x, z);
    car.step(STEP, input); world.step(); car.afterStep();
  };
  return { world, streamer, car, place, step };
}

/** localStorage giả. */
export function memoryStore() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}
