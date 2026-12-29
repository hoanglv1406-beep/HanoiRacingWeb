import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { createFixedStep, STEP } from "./core/fixedStep";
import { FrameLog } from "./core/frameLog";
import { type GpuInfo, readGpu } from "./core/gpu";
import { Hud } from "./ui/hud";
import { TunePanel } from "./ui/tunePanel";
import { Autopilot, pilotFor, type RaceLoop } from "./vehicle/autopilot";
import { CARS, type CarModel } from "./vehicle/cars";
import { CarView } from "./vehicle/carView";
import { DriverInput } from "./vehicle/driverInput";
import { Pose, Vehicle } from "./vehicle/vehicle";
import { CarAudio } from "./view/carAudio";
import { CarEffects } from "./view/effects";
import { CAMERA_NAMES, DriveCamera } from "./view/driveCamera";
import { FlyCamera } from "./view/flyCamera";
import { type ColliderFile, ColliderStreamer } from "./world/colliders";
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
    /** Cho scripts/drive-test.mjs lái và đo. */
    __drive?: {
      ready(): boolean;
      autopilot(on: boolean): void;
      camera(mode: number): void;
      /** Đổi sang xe có mã này (sport, sedan, suv), đứng tại chỗ. */
      car(id: string): Promise<void>;
      /** Ẩn hoặc hiện khói, vệt lốp, để đo xem chúng tốn bao nhiêu FPS. */
      effects(on: boolean): void;
      /** Đặt xe lên tuyến đua, tại mét thứ s, xoay lệch `turn` radian (dương là trái), đang chạy sẵn `kmh`. */
      placeOnLoop(s: number, turn?: number, kmh?: number): void;
      state(): DriveState;
      /** Ghi thời gian từng phần của mỗi khung hình, xem core/frameLog.ts. */
      frames: FrameLog;
    };
  }
}

export interface DriveState {
  car: string;
  driving: boolean; kmh: number; rpm: number; gear: string; slip: number; camera: number;
  position: Point; shown: Point; heading: number; vertical: number; airborne: boolean;
  /** Số mét đã tự chạy, vị trí và độ lệch so với tim tuyến đua. */
  travelled: number; loopS: number; offset: number; loopHeight: number;
  colliderTiles: number; colliders: number; stepMs: number; falls: number;
  /** Số cú va đã ghi nhận, số hạt đang bay và số ô vệt lốp đang vẽ. */
  hits: number; particles: number; skids: number;
  /** Vị trí camera, phần bề ngang màn hình mà xe chiếm (0..1). */
  eye: Point; width: number;
}

const SKY = "#b9cad6";
const HELP_DRIVE = `W S ga, phanh/lùi · A D lái · Space phanh tay
C đổi camera · R đặt xe lại giữa đường · V đổi xe (thể thao, sedan, SUV)
F camera bay · F2 chỉnh xe · F11 toàn màn hình
Tay cầm: RT ga · LT phanh · cần trái lái · A phanh tay · Y camera · B đặt lại · RB đổi xe`;
const HELP_FLY = `F về lái xe · bấm vào màn hình để xoay bằng chuột, Esc để thả
W A S D bay · Q E xuống/lên · Shift nhanh · lăn chuột đổi tốc độ
1 Tháp Rùa · 2 Thê Húc · 3 Ngọc Sơn · 4 Tháp Bút · 5 Nhà hát Lớn · 6 Tràng Tiền Plaza · 0 toàn cảnh
O bật/tắt tim đường OSM (vàng: một chiều, xanh: hai chiều)`;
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

async function start(status: HTMLElement, place: HTMLElement, help: HTMLElement): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  document.body.prepend(renderer.domElement);
  const gpu = readGpu(renderer.getContext());

  const loadView = (model: CarModel, spec = model.spec) => CarView.load(`${import.meta.env.BASE_URL}cars/${model.file}`, `${import.meta.env.BASE_URL}basis/`, renderer, spec);
  let model = CARS[0]!;
  const [manifest, graph, loop, solids, garage] = await Promise.all([
    getJson<Manifest>("manifest.json"), getJson<RoadGraph>("roads.json"), getJson<RaceLoop>("race_loop.json"), getJson<ColliderFile>("colliders.json"),
    Promise.all(CARS.map(async (car) => [car.id, await loadView(car)] as const)), RAPIER.init(),
  ]);
  const views3d = new Map(garage);
  let view = views3d.get(model.id)!;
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
  for (const each of views3d.values()) scene.add(each.root, each.shadow);
  await tiles.loadLandmarks();

  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 4000);
  const plan = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  plan.rotation.set(-Math.PI / 2, 0, 0);
  // Vẽ thử cả ba xe một lần để biên dịch và tải ảnh lên GPU ngay từ đầu. Để tới lúc bấm V mới làm thì hình đứng gần 1 giây.
  camera.position.set(12, 6, 12); camera.lookAt(0, 0, 0);
  for (const each of views3d.values()) each.visible = true;
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera);
  for (const each of views3d.values()) each.visible = each === view;
  let planHalf = 0;
  const fly = new FlyCamera(camera, renderer.domElement);
  const ground = (x: number, z: number) => groundHeight(manifest, x, z);

  /** Góc ngắm từng công trình: phím 1 đến 6. [lệch đông, cao, lệch nam] so với công trình. */
  const offsets: Point[] = [[42, 16, 42], [6, 11, 42], [38, 22, 46], [26, 13, 20], [-105, 26, -28], [-72, 26, 105]];
  const views = manifest.landmarks.map(({ position: [x, y, z] }, i) => {
    const [dx, dy, dz] = offsets[i] ?? [50, 30, 50];
    return { from: { x: x + dx, y: y + dy, z: z + dz }, to: { x, y: y + 5, z } };
  });
  // ---- xe
  let spec = TunePanel.storedSpec(model);
  let car = new Vehicle(world, spec), contactPoints = car.wheels.map((wheel) => wheel.point);
  const colliders = new ColliderStreamer(world, manifest.tiles, manifest.tileSize, solids, (file) => tiles.ground(file));
  const hud = new Hud(document.body);
  const effects = new CarEffects(), audio = new CarAudio();
  scene.add(effects.group);
  const chase = new DriveCamera(camera), pose = new Pose();
  let pilot = new Autopilot(loop, pilotFor(spec));
  let driving = true, piloting = false, onGround = false, stepMs = 0, falls = 0, hits = 0;

  const corner = new THREE.Vector3();
  const screenWidth = () => {
    let left = 1, right = -1;
    const { halfWidth, nose, tail } = spec.shape;
    for (const x of [-halfWidth, halfWidth]) for (const y of [0.3, 0.9]) for (const z of [-tail, nose]) { corner.set(x, y, z).applyMatrix4(view.root.matrixWorld).project(camera); left = Math.min(left, corner.x); right = Math.max(right, corner.x); }
    return (right - left) / 2;
  };
  const placeOnLoop = (s: number, turn = 0, kmh = 0) => {
    const at = (i: number) => loop.points[((i % loop.length) + loop.length) % loop.length]!;
    const [x, y, z] = at(s), [nx, , nz] = at(s + 3);
    const heading = Math.atan2(nx - x, nz - z) + turn, v = kmh / 3.6;
    car.place({ x, y, z }, heading);
    if (v) car.body.setLinvel({ x: Math.sin(heading) * v, y: 0, z: Math.cos(heading) * v }, true);
    pilot.start(x, z); chase.snap(); view.snap(); effects.lift(); onGround = false;
  };
  /** Đặt xe về giữa con đường gần nhất, theo chiều được phép chạy. */
  const resetCar = () => {
    const { x, z } = car.current.position, heading = car.heading;
    const hit = roads.nearest(x, z, 50, (edge) => edge.kind !== "service") ?? roads.nearest(x, z, 50);
    if (!hit) { pilot.start(x, z); placeOnLoop(pilot.s); return; }
    let [dx, dz] = hit.direction;
    if (!hit.edge.oneway && dx * Math.sin(heading) + dz * Math.cos(heading) < 0) { dx = -dx; dz = -dz; }
    const [px, py, pz] = hit.position;
    car.place({ x: px, y: py, z: pz }, Math.atan2(dx, dz));
    chase.snap(); view.snap(); effects.lift(); onGround = false;
  };
  /** Đổi xe tại chỗ, giữ nguyên vị trí, hướng và tốc độ. Cả ba mô hình đã tải sẵn từ lúc mở game. */
  const switchCar = (next: CarModel) => {
    if (next === model) return;
    const nextView = views3d.get(next.id)!, grounded = car.wheels.map((wheel) => wheel.contact);
    const { heading, current: { position: { x, y, z } } } = car, { x: vx, z: vz } = car.body.linvel(), { s: at, travelled } = pilot;
    view.visible = false; nextView.visible = true;
    car.dispose();
    model = next; view = nextView; spec = TunePanel.storedSpec(next);
    car = new Vehicle(world, spec); contactPoints = car.wheels.map((wheel) => wheel.point);
    car.place({ x, y: Math.max(y, ground(x, z) - 1), z }, heading);
    car.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    car.wheels.forEach((wheel, i) => { wheel.contact = grounded[i]!; });
    pilot = new Autopilot(loop, pilotFor(spec)); pilot.s = at; pilot.travelled = travelled;
    panel.use(next, spec); chase.snap(); view.snap(); effects.lift();
    hud.say(`Xe: ${next.spec.name}`);
  };
  const setPiloting = (on: boolean) => {
    piloting = on;
    if (!on) return;
    setDriving(true);
    const { x, z } = car.current.position;
    pilot.start(x, z);
    const [lx, , lz] = loop.points[pilot.s]!;
    if (Math.hypot(lx - x, lz - z) > 6) placeOnLoop(pilot.s);
  };
  const setDriving = (on: boolean) => {
    planHalf = 0; scene.fog = fog;
    if (on === driving) return;
    driving = on; fly.enabled = !on; hud.visible = on;
    help.textContent = on ? HELP_DRIVE : HELP_FLY;
    if (on) { document.exitPointerLock(); chase.snap(); } else {
      piloting = false;
      camera.fov = 60; camera.near = 0.3; camera.updateProjectionMatrix();
      fly.takeOver();
    }
  };
  const input = new DriverInput((action) => {
    if (action === "mode") { setDriving(!driving); hud.say(driving ? "Lái xe" : "Camera bay"); }
    else if (action === "reset") { resetCar(); hud.say("Đã đặt xe lại giữa đường"); }
    else if (action === "car") switchCar(CARS[(CARS.indexOf(model) + 1) % CARS.length]!);
    else if (driving) hud.say(`Camera: ${chase.next()}`);
  });
  const panel = new TunePanel(document.body, model, spec, () => car.applySpec(), [
    ["Tự chạy quanh hồ (bật/tắt)", () => { setPiloting(!piloting); hud.say(piloting ? "Xe tự chạy, nhấn phím ga để giành lái" : "Bạn đang lái"); }],
  ]);
  help.textContent = HELP_DRIVE;
  fly.enabled = false;

  const overview = () => fly.lookFrom({ x: 60, y: 210, z: 620 }, { x: -10, y: 0, z: 40 });

  window.addEventListener("keydown", (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey) return;
    const spot = views[Number(event.code.replace("Digit", "")) - 1];
    if (spot) { setDriving(false); fly.lookFrom(spot.from, spot.to); }
    else if (event.code === "Digit0") { setDriving(false); overview(); }
    else if (event.code === "F2") { event.preventDefault(); panel.toggle(); }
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
  const fog = scene.fog;
  resize();
  placeOnLoop(0);

  const smoke = { gpu, rapier: RAPIER.version(), frames: 0, steps: 0 };
  window.__smoke = smoke;
  window.__view = {
    look: ([x, y, z], [tx, ty, tz]) => {
      setDriving(false);
      fly.lookFrom({ x, y, z }, { x: tx, y: ty, z: tz }); stream();
    },
    top: (x, z, half) => { setDriving(false); planHalf = half; scene.fog = null; plan.position.set(x, 1000, z); resize(); stream(); },
    ready: () => tiles.idle,
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, tiles: tiles.count, geometries: renderer.info.memory.geometries }),
  };

  const frames = new FrameLog();
  window.__drive = {
    frames,
    ready: () => onGround && tiles.idle,
    autopilot: setPiloting,
    camera: (mode) => { chase.mode = mode; chase.snap(); },
    car: async (id) => { const next = CARS.find((c) => c.id === id); if (!next) throw new Error(`Không có xe "${id}"`); switchCar(next); },
    effects: (on) => { effects.group.visible = on; },
    placeOnLoop,
    state: () => {
      const { x, y, z } = car.current.position;
      return {
        car: model.id, driving, kmh: car.kmh, rpm: car.drivetrain.rpm, gear: car.drivetrain.label, slip: car.slipAngle, camera: chase.mode,
        position: [x, y, z], shown: view.root.position.toArray(), heading: car.heading, vertical: car.body.linvel().y, airborne: car.wheels.every((wheel) => !wheel.contact),
        travelled: pilot.travelled, loopS: pilot.s, offset: pilot.offset, loopHeight: loop.points[pilot.s]![1],
        colliderTiles: colliders.count, colliders: colliders.colliders, stepMs, falls, hits, ...effects.stats, eye: camera.position.toArray(), width: screenWidth(),
      };
    },
  };

  function stream(): void {
    const { x, y, z } = planHalf ? plan.position : camera.position;
    // Bay cao thì nhìn được xa hơn.
    tiles.update(x, z, Math.min(y, 1000));
  }

  const advance = createFixedStep(() => {
    const begin = performance.now(), { x, y, z } = car.current.position;
    frames.time("ground", () => colliders.update(x, z));
    onGround = colliders.ready(x, z);
    // Mặt đường dưới xe chưa tải xong thì giữ xe đứng yên, không cho rơi.
    if (onGround) {
      const { controls } = input;
      if (piloting && (controls.throttle > 0 || controls.brake > 0)) { piloting = false; hud.say("Bạn đang lái"); }
      frames.time("physics", () => {
        car.step(STEP, piloting ? pilot.update(car) : controls);
        world.step();
        car.afterStep();
      });
      effects.trace(car);
    }
    if (y < ground(x, z) - 4) { falls += 1; resetCar(); }
    stepMs = Math.max(stepMs * 0.995, performance.now() - begin);
    smoke.steps += 1;
  });

  let last = performance.now(), sinceStream = 1, sinceHud = 0, sinceGauge = 1, hudFrames = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now; frames.frame(now);
    input.poll(driving);
    pose.blend(car.previous, car.current, advance(dt));
    for (const event of car.events) {
      effects.hit(event, car); audio.hit(event);
      if (!driving) continue;
      const strength = event.kind === "wall" ? event.force / 11 : event.kind === "kerb" ? event.force / 6 : 0.12;
      chase.shake(strength); input.rumble(strength, event.kind === "wall" ? 260 : 90);
    }
    hits += car.events.length; car.events.length = 0;
    frames.time("effects", () => effects.update(dt, car, window.innerHeight * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))));
    audio.update(dt, car, driving);
    frames.time("view", () => view.update(dt, contactPoints, pose, spec, car.restLength, { braking: car.braking, inside: driving && chase.mode === 2, kmh: car.kmh, rpm: car.drivetrain.rpm, gear: car.drivetrain.label }));
    if (driving) {
      chase.update(dt, view, car, world);
      // Đổi chữ làm trình duyệt ghép lại cả màn hình: 20 lần mỗi giây là đủ đọc.
      if ((sinceGauge += dt) > 0.05) { sinceGauge = 0; frames.time("hud", () => hud.update(car.kmh, car.drivetrain.label, car.drivetrain.rpm, spec.redline)); }
    }
    else if (!planHalf) fly.update(dt, (x, z) => ground(x, z) + 1.2);
    sinceStream += dt; sinceHud += dt; hudFrames += 1;
    if (sinceStream > 0.1) { sinceStream = 0; frames.time("stream", stream); }
    frames.time("render", () => renderer.render(scene, planHalf ? plan : camera));
    smoke.frames += 1;
    if (sinceHud > 0.25) {
      const { x, y, z } = driving ? car.current.position : camera.position, { lat, lon } = toLatLon(manifest, x, z);
      const { calls, triangles } = renderer.info.render;
      const road = roads.nearest(x, z, 25, (edge) => edge.name !== "")?.edge;
      place.textContent = road ? `${road.name}\n${road.lanes} làn · ${road.oneway ? "một chiều" : "hai chiều"} · rộng ${road.width.toFixed(1)} m` : "";
      status.textContent = `${Math.round(hudFrames / sinceHud)} FPS · ${calls} lượt vẽ · ${Math.round(triangles / 1000)} nghìn tam giác · ${tiles.count} ô\n`
        + `${lat.toFixed(6)}, ${lon.toFixed(6)} · ${driving ? `${CAMERA_NAMES[chase.mode]}${input.padName ? " · có tay cầm" : ""}` : `cao ${(y - ground(x, z)).toFixed(0)} m · bay ${fly.speed.toFixed(0)} m/s`}\n`
        + (gpu.vendor === "nvidia" ? "Card NVIDIA" : `KHÔNG phải card NVIDIA: ${gpu.renderer}`);
      sinceHud = 0; hudFrames = 0;
    }
  });
  status.dataset.gpu = gpu.vendor;
  console.info(`[GPU] ${gpu.renderer} (${gpu.vendor})`);
}

document.querySelector<HTMLButtonElement>("#credit")!.addEventListener("click", ({ currentTarget }) => {
  (currentTarget as HTMLButtonElement).blur(); // để phím Space không bấm lại nút này
  document.exitPointerLock();
  document.querySelector<HTMLDialogElement>("#credits")!.showModal();
});

const status = document.querySelector<HTMLElement>("#status")!;
start(status, document.querySelector<HTMLElement>("#place")!, document.querySelector<HTMLElement>("#help")!).catch((error: unknown) => {
  status.textContent = `Không khởi động được: ${error instanceof Error ? error.message : String(error)}`;
  console.error(error);
});
