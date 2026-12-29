import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { createFixedStep, STEP } from "./core/fixedStep";
import { type GpuInfo, readGpu } from "./core/gpu";
import { FlyCamera } from "./view/flyCamera";
import { groundHeight, type Manifest, type RoadGraph, RoadIndex, toLatLon } from "./world/mapData";
import { TileStreamer } from "./world/tileStreamer";

type Point = [number, number, number];

declare global {
  interface Window {
    /** Số liệu cho scripts/smoke.mjs đọc. */
    __smoke?: { gpu: GpuInfo; rapier: string; frames: number; steps: number };
    /** Cho scripts/shots.mjs đặt góc nhìn và đọc số liệu vẽ. */
    __view?: {
      look(from: Point, to: Point): void;
      /** Nhìn thẳng từ trên xuống, bắc ở trên; tâm (x, z), nửa chiều cao khung hình tính bằng mét. */
      top(x: number, z: number, half: number): void;
      ready(): boolean;
      stats(): { calls: number; triangles: number; tiles: number; geometries: number };
    };
  }
}

const SKY = "#b9cad6";
const BASE = `${import.meta.env.BASE_URL}map/`;

async function getJson<T>(name: string): Promise<T> {
  const response = await fetch(BASE + name);
  if (!response.ok) throw new Error(`Không tải được ${name} (HTTP ${response.status})`);
  return response.json() as Promise<T>;
}

/** Tim đường OSM vẽ đè lên map để soi độ khớp: vàng là một chiều, xanh là hai chiều. */
function createCenterlines(graph: RoadGraph): THREE.LineSegments {
  const position: number[] = [], color: number[] = [];
  for (const { points, oneway } of graph.edges) {
    for (let i = 0; i + 1 < points.length; i += 1) {
      for (const [x, y, z] of [points[i]!, points[i + 1]!]) {
        position.push(x, y + 0.1, z);
        color.push(...(oneway ? [1, 0.75, 0] : [0, 0.8, 1]));
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
  lines.renderOrder = 10;
  lines.visible = false;
  return lines;
}

async function start(status: HTMLElement, place: HTMLElement): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  document.body.prepend(renderer.domElement);
  const gpu = readGpu(renderer.getContext());

  const [manifest, graph] = await Promise.all([getJson<Manifest>("manifest.json"), getJson<RoadGraph>("roads.json"), RAPIER.init()]);
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
  const roads = new RoadIndex(graph);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 500, 1600);
  scene.add(new THREE.HemisphereLight("#dfeaf2", "#8b8273", 1.9));
  const sun = new THREE.DirectionalLight("#fff1da", 2.4);
  sun.position.set(-0.55, 1, 0.45);
  scene.add(sun);

  const tiles = new TileStreamer(manifest, BASE);
  const centerlines = createCenterlines(graph);
  scene.add(tiles.group, centerlines);
  await tiles.loadLandmarks();

  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 4000);
  const plan = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  plan.rotation.set(-Math.PI / 2, 0, 0);
  let planHalf = 0;
  const fly = new FlyCamera(camera, renderer.domElement);
  const ground = (x: number, z: number) => groundHeight(manifest, x, z);

  /** Góc ngắm từng công trình: phím 1 đến 6. [lệch đông, cao, lệch nam] so với công trình. */
  const offsets: Point[] = [[42, 16, 42], [6, 11, 42], [38, 22, 46], [26, 13, 20], [-105, 26, -28], [-72, 26, 105]];
  const views = manifest.landmarks.map(({ position: [x, y, z] }, i) => {
    const [dx, dy, dz] = offsets[i] ?? [50, 30, 50];
    return { from: { x: x + dx, y: y + dy, z: z + dz }, to: { x, y: y + 5, z } };
  });
  const overview = () => fly.lookFrom({ x: 60, y: 210, z: 620 }, { x: -10, y: 0, z: 40 });
  overview();

  window.addEventListener("keydown", (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey) return;
    const view = views[Number(event.code.replace("Digit", "")) - 1];
    if (view) fly.lookFrom(view.from, view.to);
    else if (event.code === "Digit0") overview();
    else if (event.code === "KeyO") centerlines.visible = !centerlines.visible;
  });

  function resize(): void {
    const aspect = window.innerWidth / window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    Object.assign(plan, { left: -planHalf * aspect, right: planHalf * aspect, top: planHalf, bottom: -planHalf });
    plan.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();

  const smoke = { gpu, rapier: RAPIER.version(), frames: 0, steps: 0 };
  window.__smoke = smoke;
  const fog = scene.fog;
  window.__view = {
    look: ([x, y, z], [tx, ty, tz]) => {
      planHalf = 0; scene.fog = fog;
      fly.lookFrom({ x, y, z }, { x: tx, y: ty, z: tz }); stream();
    },
    top: (x, z, half) => { planHalf = half; scene.fog = null; plan.position.set(x, 1000, z); resize(); stream(); },
    ready: () => tiles.idle,
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, tiles: tiles.count, geometries: renderer.info.memory.geometries }),
  };

  function stream(): void {
    const { x, y, z } = planHalf ? plan.position : camera.position;
    // Bay cao thì nhìn được xa hơn.
    tiles.update(x, z, Math.min(y, 1000));
  }

  const advance = createFixedStep(() => {
    world.step();
    smoke.steps += 1;
  });

  let last = performance.now(), sinceStream = 1, sinceHud = 0, hudFrames = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    advance(dt);
    if (!planHalf) fly.update(dt, (x, z) => ground(x, z) + 1.2);
    sinceStream += dt; sinceHud += dt; hudFrames += 1;
    if (sinceStream > 0.1) { sinceStream = 0; stream(); }
    renderer.render(scene, planHalf ? plan : camera);
    smoke.frames += 1;
    if (sinceHud > 0.25) {
      const { x, y, z } = camera.position, { lat, lon } = toLatLon(manifest, x, z);
      const { calls, triangles } = renderer.info.render;
      const road = roads.nearest(x, z, 25, (edge) => edge.name !== "")?.edge;
      place.textContent = road ? `${road.name}\n${road.lanes} làn · ${road.oneway ? "một chiều" : "hai chiều"} · rộng ${road.width.toFixed(1)} m` : "";
      status.textContent = `${Math.round(hudFrames / sinceHud)} FPS · ${calls} lượt vẽ · ${Math.round(triangles / 1000)} nghìn tam giác · ${tiles.count} ô\n`
        + `${lat.toFixed(6)}, ${lon.toFixed(6)} · cao ${(y - ground(x, z)).toFixed(0)} m · bay ${fly.speed.toFixed(0)} m/s\n`
        + (gpu.vendor === "nvidia" ? "Card NVIDIA" : `KHÔNG phải card NVIDIA: ${gpu.renderer}`);
      sinceHud = 0; hudFrames = 0;
    }
  });
  status.dataset.gpu = gpu.vendor;
  console.info(`[GPU] ${gpu.renderer} (${gpu.vendor})`);
}

const status = document.querySelector<HTMLElement>("#status")!;
start(status, document.querySelector<HTMLElement>("#place")!).catch((error: unknown) => {
  status.textContent = `Không khởi động được: ${error instanceof Error ? error.message : String(error)}`;
  console.error(error);
});
