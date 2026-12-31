import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { GameAudio } from "./audio/gameAudio";
import type { Place, Scene as SoundScene } from "./audio/mixer";
import { Grader } from "./core/autoQuality";
import { Bench } from "./core/bench";
import { createFixedStep, STEP } from "./core/fixedStep";
import { FrameLog } from "./core/frameLog";
import { type GpuInfo, readGpu } from "./core/gpu";
import { createPhysics } from "./core/physicsWorld";
import { BarrierColliders } from "./race/barriers";
import { ghostAt } from "./race/ghost";
import { createRaceProps, FLAG_TIME, UI_FONT } from "./race/props";
import { type MeetingEvent, Race, RIVALS } from "./race/race";
import { RacingLine } from "./race/racingLine";
import { isStock, loadRecord } from "./race/records";
import { TimeTrial, type TrialEvent } from "./race/timeTrial";
import { type GridSlot, Track } from "./race/track";
import { Hud } from "./ui/hud";
import { Lesson, LessonView } from "./ui/lesson";
import { type GameMode, Menu, type Screen } from "./ui/menu";
import { Minimap } from "./ui/minimap";
import { RaceHud } from "./ui/raceHud";
import { loadSettings, saveSettings, type Settings } from "./ui/settings";
import { explain, showTrouble } from "./ui/trouble";
import { TunePanel } from "./ui/tunePanel";
import { Autopilot, pilotFor, type RaceLoop } from "./vehicle/autopilot";
import { reduceParts } from "./vehicle/carLod";
import { CARS, type CarModel } from "./vehicle/cars";
import { CarView, leanBody } from "./vehicle/carView";
import { loadBindings, promptFor, saveBindings } from "./vehicle/bindings";
import { activePad, DriverInput } from "./vehicle/driverInput";
import { Fleet, type FleetCar } from "./vehicle/fleet";
import { type Controls, Pose, Vehicle } from "./vehicle/vehicle";
import { CarEffects } from "./view/effects";
import { CarLights, type LitCar } from "./view/carLights";
import { Rain } from "./view/rain";
import { LOOKS, type Stage, tune, Weather } from "./view/weather";
import { gripOf, isSky, skyKind } from "./view/weatherKinds";
import { isQuality, qualitySpec } from "./view/quality";
import { bakeEnvironment, createFog, hazeAt, createSky, loadSkyMap, Sun, SUN } from "./view/sky";
import { CAMERA_NAMES, DriveCamera } from "./view/driveCamera";
import { FlyCamera } from "./view/flyCamera";
import { createCenterlines } from "./world/centerlines";
import { type ColliderFile, ColliderStreamer } from "./world/colliders";
import { groundHeight, type Manifest, type RoadGraph, RoadIndex, toLatLon } from "./world/mapData";
import { AMBIENT, lightScene } from "./world/ambient";
import { type DressFile, Dressing } from "./world/dress";
import { Lamps } from "./world/lamps";
import { Foliage, loadFoliageTextures } from "./world/foliage";
import { CAR_MIRRORED, Lake, MIRRORED } from "./world/lake";
import { createHouseMaterial, createHouseProps, createKitMaterial, type HouseFile, loadHouseTextures } from "./world/houses";
import { createSurfaces, loadSurfaceTextures, setAnisotropy } from "./world/surfaces";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { type StreetFile, StreetLife } from "./world/streetLife";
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
      /** Đặt đồng hồ mưa tới giây này, để chụp cần gạt đúng lúc đang quét. */
      rainClock(seconds: number): void;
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
      /** Đặt xe tại chỗ bất kỳ, đang chạy sẵn, để thử húc đồ vỉa hè; và số món đang văng, đã lệch chỗ. */
      placeAt(x: number, y: number, z: number, heading: number, kmh: number): void; street(): StreetLife["stats"];
      /** Ghi thời gian từng phần của mỗi khung hình, xem core/frameLog.ts. */
      frames: FrameLog;
    };
    /** Cho scripts/race-test.mjs theo dõi menu và cuộc đua. */
    __race?: { state(): RaceState; /** Chạy vật lý nhanh gấp mấy lần để thử cho mau. Đồng hồ đua đếm theo bước vật lý nên kết quả không đổi. */ speed: number; /** Cho vòng tự chạy được lập kỷ lục, để thử việc lưu kỷ lục. */ allowPilotRecord(): void;
      /** Đua với AI: giao xe người chơi cho máy lái, và đặt nhanh lựa chọn trong menu. */ pilot(): void; choose(level: Settings["level"], mixed: boolean): void; /** Đổi kiểu trời như khi chọn trong menu, xong khi trời mới đã hiện. */ sky(id: string): Promise<void>;
      /** Cho bài thử lặp lại y hệt: hạt giống xếp xe, mỗi khung hình đúng một bước vật lý (nhân với `speed`), và việc làm sau mỗi bước. */ seed?: number; lockstep?: boolean; onStep?: (race: Race) => void };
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

export interface RaceState {
  mode: "menu" | GameMode; paused: boolean; screen: Screen | null; running: boolean;
  lap: number; next: number; gates: number; lapTime: number; wrongWay: boolean; offRoad: boolean; clean: boolean; best: number | null; ghost: boolean;
  /** Mọi sự kiện từ lúc vào đua hoặc chạy lại. */
  events: (TrialEvent | Omit<MeetingEvent, "who">)[]; barriers: boolean; sound: string; /** Số xe đang được phát tiếng máy; lỗi tải tiếng nếu có. */ voices: number; soundProblem: string; /** Lưới GPU đang giữ, và lưới còn dùng trong cảnh. GPU giữ nhiều hơn là rò. */ geometries: number; alive: number; textures: number; programs: number;
  /** Đua với AI: từng xe theo thứ hạng, null nếu không đua. */
  race: { clock: number; done: boolean; bodies: number; cars: { name: string; car: string; you: boolean; place: number; progress: number; finish: number | null; fine: number; laps: number[]; resets: number; x: number; y: number; z: number; kmh: number }[] } | null;
}

const HELP_FLY = `F về lái xe · bấm vào màn hình để xoay bằng chuột, Esc để thả
W A S D bay · Q E xuống/lên · Shift nhanh · lăn chuột đổi tốc độ
1 Tháp Rùa · 2 Thê Húc · 3 Ngọc Sơn · 4 Tháp Bút · 5 Nhà hát Lớn · 6 Tràng Tiền Plaza · 0 toàn cảnh
O bật/tắt tim đường OSM (vàng: một chiều, xanh: hai chiều)`;
/** Phanh tay kéo sẵn: trong menu và lúc đếm ngược. */
const PARKED: Readonly<Controls> = { throttle: 0, brake: 0, steer: 0, handbrake: true };
/** Menu trưng bày xe: camera xoay quanh xe chừng này radian mỗi giây. */
const SHOW_SPIN = 0.3;
/** Cuộc đua chạy thử lúc tải: số giây trên đồng hồ đua, và số bước vật lý mỗi khung hình. */
const REHEARSAL = 2.5, REHEARSAL_SPEED = 8;
/** Đánh dấu đã qua lần chơi đầu: đã tự chọn mức đồ họa và đã mời học lái. */
const FIRST_KEY = "hanoi-racing.first.1";
/** Phần xe không thấy được trong vũng nước: khỏi vẽ vào ảnh soi. */
const HIDDEN_BELOW = /^(Dashboard|Reverselight|Interior.*|Disc|Brake)$/;
const BASE = `${import.meta.env.BASE_URL}map/`;

async function getJson<T>(name: string): Promise<T> {
  const response = await fetch(BASE + name);
  if (!response.ok) throw new Error(`Không tải được ${name} (HTTP ${response.status})`);
  return response.json() as Promise<T>;
}

async function start(status: HTMLElement, help: HTMLElement, loading: HTMLElement): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  document.body.prepend(renderer.domElement);
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const gpu = readGpu(renderer.getContext());
  let loaded = 0;
  const progress = (value: number) => { loading.querySelector("progress")!.value = value; loading.querySelector("output")!.textContent = `${Math.round(value * 100)}%`; };
  /** Đếm từng phần đã tải xong để thanh tải nhích lên. Phần cuối thanh dành cho lúc chạy thử. */
  const part = <T>(job: Promise<T>): Promise<T> => job.then((result) => { progress(Math.min(++loaded / 20, 1) * 0.86); return result; });
  const say = (text: string) => { loading.querySelector("span")!.textContent = text; };

  const settings = loadSettings(localStorage), address = new URLSearchParams(location.search), asked = address.get("hinh"), askedSky = address.get("troi");
  // ?hinh=low|medium|high, ?troi=trua|hoanghon|dem|mua: ép mức đồ họa, kiểu trời, dùng cho các script đo.
  // Lần đầu mở game thì đo máy rồi tự chọn mức đồ họa. Người đã có cài đặt từ trước thì giữ mức cũ.
  const newcomer = localStorage.getItem(FIRST_KEY) === null, unset = newcomer && localStorage.getItem("hanoi-racing.settings.1") === null && !isQuality(asked) && !address.has("vao");
  if (isQuality(asked)) settings.quality = asked;
  if (isSky(askedSky)) settings.sky = askedSky;
  // Chỉ tải ảnh của kiểu trời đang chọn; ba kiểu kia chọn mới tải.
  const firstSky = settings.sky, firstLook = LOOKS[firstSky], sky = createSky(await part(loadSkyMap(import.meta.env.BASE_URL, firstLook.file)));
  SUN.fromArray(firstLook.sun).normalize(); sky.material.uniforms.disc!.value.fromArray(firstLook.disc); sky.material.uniforms.gain!.value = firstLook.gain;
  const daylight = bakeEnvironment(renderer, sky, false, firstLook), shine = bakeEnvironment(renderer, sky, true, firstLook);
  const ktx = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
  const loadView = (model: CarModel, spec = model.spec) => CarView.load(`${import.meta.env.BASE_URL}cars/${model.file}`, ktx, spec, shine.texture);
  let model = CARS[0]!;
  say("Đang tải bản đồ và ba xe");
  const [manifest, graph, loop, solids, water, dress, textures, plants, houseFile, houseTextures, garage, streetFile] = await Promise.all([
    part(getJson<Manifest>("manifest.json")), part(getJson<RoadGraph>("roads.json")), part(getJson<RaceLoop>("race_loop.json")), part(getJson<ColliderFile>("colliders.json")), part(getJson<[number, number][][]>("water.json")), part(getJson<DressFile>("dress.json")), part(loadSurfaceTextures(ktx, import.meta.env.BASE_URL)), part(loadFoliageTextures(ktx, import.meta.env.BASE_URL)), part(getJson<HouseFile>("houses.json")), part(loadHouseTextures(ktx, import.meta.env.BASE_URL)),
    Promise.all(CARS.map(async (car) => [car.id, await part(loadView(car))] as const)), part(getJson<StreetFile>("street.json")), part(RAPIER.init()), StreetLife.ready(),
    // Biển trên cổng xuất phát vẽ bằng canvas nên phải có phông trước.
    part(document.fonts.load(`700 40px ${UI_FONT}`, "XUẤT PHÁT")),
  ]);
  const views3d = new Map(garage);
  let view = views3d.get(model.id)!;
  const world = createPhysics();
  const roads = new RoadIndex(graph);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#9aa3a4"); // chỉ lộ ra ở chế độ nhìn thẳng xuống
  const fog = scene.fog = createFog(); scene.environment = daylight.texture;
  const sun = new Sun();
  scene.add(sun, sky);

  ktx.dispose(); // chỉ tắt các luồng giải mã
  const lake = new Lake(manifest.waterLevel, water, sky.material.uniforms.map!.value as THREE.Texture, fog); sky.layers.enable(MIRRORED); sun.layers.enable(MIRRORED);
  const kit = createKitMaterial(houseTextures, textures.macro);
  const tiles = new TileStreamer(manifest, BASE, createSurfaces(textures, 8, lake.material, createHouseMaterial(houseTextures, textures.macro), kit)), dressing = new Dressing(dress, textures, manifest.waterLevel, manifest.tileSize);
  const centerlines = createCenterlines(graph);
  const foliage = new Foliage(dress, plants, manifest, renderer, textures.macro);
  scene.add(tiles.group, createHouseProps(houseFile, kit), dressing.group, foliage.group, centerlines);
  for (const each of views3d.values()) scene.add(each.root, each.shadow);
  const fence = streetFile.fence.map(([x, y, z, heading]): [number, number, number, number] => { const h = heading! * Math.PI / 180; return [x! / 100, y! / 100, z! / 100, Math.atan2(Math.sin(h), -Math.cos(h))]; });
  const track = new Track(loop, graph), props = createRaceProps(track, fence), barriers = new BarrierColliders(world, track, fence);
  const street3d = new StreetLife(streetFile, renderer); scene.add(street3d.group);
  const ghosts = new Map(CARS.map(({ id, spec: base }) => [id, views3d.get(id)!.createGhost(base)]));
  /** Hình các xe đối thủ, mỗi loại xe một đội. */
  const fleets = new Map<string, Fleet>();
  for (const each of CARS) { const its = views3d.get(each.id)!; fleets.set(each.id, new Fleet(its, each.spec, RIVALS, each.id === "suv", await reduceParts(its.parts()))); }
  scene.add(props, ...ghosts.values(), ...[...fleets.values()].map((fleet) => fleet.group));
  for (const node of [...views3d.values()].map(({ root }) => root).concat([...fleets.values()].map(({ group }) => group))) node.traverse((each) => { if (!HIDDEN_BELOW.test(each.name)) each.layers.enable(CAR_MIRRORED); });
  await part(tiles.loadMonuments());
  const lamps = new Lamps(dress, manifest.landmarks, manifest.bounds), carLights = new CarLights(), rain = new Rain(), effects = new CarEffects();
  scene.add(lamps.glow, carLights.group, rain.group);
  const stage: Stage = {
    renderer, scene, sky, sun, lake, lamps, base: import.meta.env.BASE_URL,
    reflect: (old, next) => scene.traverse((node) => { for (const material of [(node as THREE.Mesh).material ?? []].flat()) if ((material as THREE.MeshStandardMaterial).envMap === old) (material as THREE.MeshStandardMaterial).envMap = next; }),
    dress: (look) => { carLights.apply(look.cars, look.wet > 0); rain.apply(look.wet > 0); effects.apply(look.dust, look.wet > 0); for (const each of views3d.values()) { each.lamps = look.cars; each.dark = look.night > 0.9; each.wet = look.wet > 0; } for (const fleet of fleets.values()) fleet.lamps = look.cars; },
  };
  const weather = new Weather(stage, firstSky, daylight, shine);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 4000);
  const plan = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  plan.rotation.set(-Math.PI / 2, 0, 0);
  say("Đang chuẩn bị hình ảnh");
  // Vẽ thử cả ba xe, bóng mờ và rào chắn một lần để biên dịch và tải ảnh lên GPU ngay từ đầu. Để tới lúc bấm V mới làm thì hình đứng gần 1 giây.
  camera.position.set(12, 6, 12); camera.lookAt(0, 0, 0);
  for (const each of views3d.values()) each.visible = true;
  const warm = tiles.warmUp(); scene.add(warm); lightScene(scene); tune(stage, firstSky);
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera);
  part(Promise.resolve());
  for (const each of views3d.values()) each.visible = each === view;
  for (const ghost of ghosts.values()) ghost.visible = false;
  for (const fleet of fleets.values()) fleet.group.visible = false;
  // Đường chạy của AI tính một lần cho mỗi loại xe, kể cả hai làn vượt.
  const lines = new Map<string, RacingLine>();
  /** Đường khô tính sẵn; đường ướt có bảng tốc độ vào cua riêng, tính khi chọn trời mưa. */
  const lineOf = (each: CarModel) => { const surface = gripOf(settings.sky), key = `${each.id} ${surface}`; let line = lines.get(key); if (!line) { line = new RacingLine(track, each.spec, 0, surface); line.lane(1); line.lane(-1); lines.set(key, line); } return line; };
  CARS.forEach(lineOf);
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
  const hud = new Hud(document.body), raceHud = new RaceHud(document.body), lessonView = new LessonView(document.body), bindings = loadBindings(localStorage);
  /** Bài học lái đang chạy, chỉ có trong Chạy tự do. */
  let lesson: Lesson | null = null, padSkip = true;
  const minimap = new Minimap(graph, water, track, manifest.bounds), corner2d = document.createElement("div"), street = document.createElement("div");
  corner2d.id = "place-map"; street.id = "street"; corner2d.append(minimap.canvas, street); document.body.append(corner2d);
  const audio = new GameAudio(import.meta.env.BASE_URL);
  scene.add(effects.group);
  const chase = new DriveCamera(camera), pose = new Pose();
  car.surface = gripOf(settings.sky);
  let pilot = new Autopilot(loop, pilotFor(spec, car.surface));
  /** Đang ở menu, chạy tự do hay tính giờ. `trial` chỉ có khi tính giờ. */
  let mode: "menu" | GameMode = "menu", paused = false, trial: TimeTrial | null = null, log: RaceState["events"] = [], spinning = 0.9;
  /** Cuộc đua với AI, hình của các đối thủ, và số giây còn chờ trước khi hiện bảng kết quả. */
  let race: Race | null = null, rivals: (FleetCar & { id: string; name: string })[] = [], verdict = Infinity;
  /** Trong cuộc đua này có lúc nào xe bị chỉnh thông số không. */
  let tuned = false;
  let waiting = true, driving = true, piloting = false, onGround = false, dressed = false, stepMs = 0, falls = 0, hits = 0;

  const corner = new THREE.Vector3();
  const screenWidth = () => {
    let left = 1, right = -1;
    const { halfWidth, nose, tail } = spec.shape;
    for (const x of [-halfWidth, halfWidth]) for (const y of [0.3, 0.9]) for (const z of [-tail, nose]) { corner.set(x, y, z).applyMatrix4(view.root.matrixWorld).project(camera); left = Math.min(left, corner.x); right = Math.max(right, corner.x); }
    return (right - left) / 2;
  };
  /** Xe vừa bị đặt sang chỗ khác: camera, bóng, vệt lốp phải theo ngay. */
  const settle = () => { chase.snap(); view.snap(); effects.lift(); onGround = false; };
  const placeAt = (slot: GridSlot) => { car.place(slot, slot.heading); pilot.start(slot.x, slot.z); settle(); };
  const placeOnLoop = (s: number, turn = 0, kmh = 0) => {
    const at = (i: number) => loop.points[((i % loop.length) + loop.length) % loop.length]!;
    const [x, y, z] = at(s), [nx, , nz] = at(s + 3);
    const heading = Math.atan2(nx - x, nz - z) + turn, v = kmh / 3.6;
    car.place({ x, y, z }, heading);
    if (v) car.body.setLinvel({ x: Math.sin(heading) * v, y: 0, z: Math.cos(heading) * v }, true);
    pilot.start(x, z); settle();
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
    settle();
  };
  /** Đổi xe tại chỗ, giữ nguyên vị trí, hướng và tốc độ. Cả ba mô hình đã tải sẵn từ lúc mở game. */
  const switchCar = (next: CarModel) => {
    if (next === model) return;
    const nextView = views3d.get(next.id)!, grounded = car.wheels.map((wheel) => wheel.contact);
    const { heading, current: { position: { x, y, z } } } = car, { x: vx, z: vz } = car.body.linvel(), { s: at, travelled } = pilot;
    view.visible = false; nextView.visible = true;
    car.dispose();
    model = next; view = nextView; spec = TunePanel.storedSpec(next);
    car = new Vehicle(world, spec); car.surface = gripOf(settings.sky); contactPoints = car.wheels.map((wheel) => wheel.point);
    car.place({ x, y: Math.max(y, ground(x, z) - 1), z }, heading);
    car.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    car.wheels.forEach((wheel, i) => { wheel.contact = grounded[i]!; });
    pilot = new Autopilot(loop, pilotFor(spec, car.surface)); pilot.s = at; pilot.travelled = travelled;
    panel.use(next, spec); menu.use(next); chase.snap(); view.snap(); effects.lift();
    if (mode === "free") hud.say(`Xe: ${next.spec.name}`);
  };
  const setPiloting = (on: boolean) => {
    piloting = on;
    if (!on) return;
    setDriving(true);
    const { x, z } = car.current.position;
    pilot.start(x, z);
    const [lx, , lz] = loop.points[pilot.s]!;
    if (race) { race.takeOver(); return; }
    if (trial) trial.piloted = true; else if (Math.hypot(lx - x, lz - z) > 6) placeOnLoop(pilot.s);
  };
  const setDriving = (on: boolean) => {
    planHalf = 0; scene.fog = fog; sky.visible = true;
    if (on === driving) return;
    driving = on; fly.enabled = !on; hud.visible = on; corner2d.hidden = !on; help.hidden = on;
    if (on) { document.exitPointerLock(); chase.snap(); } else {
      piloting = false;
      camera.fov = 60; camera.near = 0.3; camera.updateProjectionMatrix();
      fly.takeOver();
    }
  };

  // ---- chế độ chơi
  /** Rào chắn, vạch và cổng xuất phát chỉ có khi đua. */
  const dressTrack = (on: boolean) => { props.visible = on; barriers.enabled = on; street3d.dress(on); };
  const showHud = (on: boolean) => { hud.visible = on; corner2d.hidden = !on; raceHud.show(!on ? null : trial ? "trial" : race ? "race" : null); };
  const hideGhosts = () => { for (const ghost of ghosts.values()) ghost.visible = false; };
  const endRace = () => { race?.dispose(); race = null; rivals = []; verdict = Infinity; tuned = false; colliders.pin([]); for (const fleet of fleets.values()) fleet.group.visible = false; for (let i = 1; i <= RIVALS; i += 1) effects.lift(i); };
  /** Một cuộc đua mới: xe đối thủ mới, xáo lại thứ tự và tính cách. */
  const startRace = () => {
    endRace(); colliders.pin(loop.points.filter((_, i) => i % 20 === 0).map(([x, , z]) => ({ x, z })));
    race = new Race(track, world, car, model, CARS, lineOf, { level: settings.level, mixed: settings.mixed, ...(window.__race?.seed === undefined ? {} : { seed: window.__race.seed }) });
    rivals = race.racers.filter(({ you }) => !you).map((racer) => ({ id: racer.model.id, name: racer.name, car: racer.car, color: new THREE.Color(racer.color), pose: new Pose() }));
    settle();
  };
  let bench: Bench | null = null;
  const stopBench = () => { bench?.dispose(); bench = null; };
  const enterMenu = () => {
    stopBench(); endRace(); setDriving(true); lesson = null; lessonView.show(null, bindings, false); mode = "menu"; paused = false; trial = null; piloting = false; panel.close(); hideGhosts();
    dressTrack(true); street3d.reset(); placeAt(track.grid[0]!); showHud(false); reframe(); menu.show("main");
  };
  const restart = () => {
    paused = false; piloting = false; log = []; raceHud.clear(); setDriving(true); street3d.reset();
    if (trial) { placeAt(trial.start); trial.restart(); } else if (mode === "race") startRace(); else placeOnLoop(0);
    // Yêu cầu tải các ô quanh chỗ xuất phát ngay, để đếm ngược chờ đúng lúc map đã đủ.
    tiles.update(car.current.position.x, car.current.position.z);
  };
  const play = (next: GameMode) => {
    // Vừa đổi kiểu trời mà ảnh chưa tải xong thì chờ rồi mới vào.
    if (weather.busy) { const go = () => { if (mode === "menu") play(next); }; void weather.choose(settings.sky).then(go, () => { setTimeout(go); }); return; }
    const current = model;
    mode = next; trial = next === "trial" ? new TimeTrial(track, localStorage, current.id, () => isStock(spec, current.spec), skyKind(settings.sky).wet) : null;
    dressTrack(next !== "free"); menu.hide(); input.settle(); reframe(); restart(); showHud(true);
    if (next === "free" && !lesson) hud.say(`Chạy tự do. Esc để mở menu, ${promptFor(bindings, "mode", false)} để bay ngắm phố`);
  };
  /** Đo hiệu năng: 6 xe đua, xe mình tự lái, ở mức đồ họa đang chọn. Lựa chọn độ khó đã lưu giữ nguyên. */
  const measure = () => {
    const { level, mixed } = settings; settings.level = "normal"; settings.mixed = false; play("race"); settings.level = level; settings.mixed = mixed;
    race!.takeOver(); bench = new Bench(renderer.getContext() as WebGL2RenderingContext);
  };
  const pause = () => { if (grader || mode === "menu" || menu.open) return; if (bench) { enterMenu(); return; } paused = true; document.exitPointerLock(); menu.show("pause"); menu.settle(); };
  const resume = () => { paused = false; menu.hide(); input.settle(); };
  let quality = "";
  const applySettings = () => {
    Object.assign(audio.volumes, { master: settings.volume, engine: settings.engine, effects: settings.effects, music: settings.music, musicOn: settings.musicOn }); chase.shakeLevel = settings.shake;
    if (weather.current !== settings.sky || weather.busy) weather.choose(settings.sky).then(() => CARS.forEach(lineOf)).catch((error: unknown) => { console.warn("Không tải được bầu trời, giữ kiểu trời cũ", error); settings.sky = weather.current; saveSettings(localStorage, settings); applySettings(); menu.use(model); });
    if (car.surface !== gripOf(settings.sky)) { car.surface = gripOf(settings.sky); const { s, travelled } = pilot; pilot = new Autopilot(loop, pilotFor(spec, car.surface)); pilot.s = s; pilot.travelled = travelled; }
    if (quality === settings.quality) return;
    quality = settings.quality;
    const look = qualitySpec(settings.quality);
    sun.apply(look); renderer.shadowMap.needsUpdate = true; foliage.apply(look); street3d.apply(look); lake.apply(look.mirror, look.mirrorCars); setAnisotropy(textures, look.anisotropy); for (const fleet of fleets.values()) fleet.full = look.fullCars;
    resize();
  };
  const menu = new Menu(document.body, {
    play, resume, restart: () => { menu.hide(); input.settle(); restart(); }, quit: enterMenu, car: (next) => switchCar(next),
    record: (id) => loadRecord(localStorage, id, track.gates.length, skyKind(settings.sky).wet), settings: () => { applySettings(); saveSettings(localStorage, settings); }, measure,
    keys: () => { saveBindings(localStorage, bindings); help.textContent = helpText(); }, learn: () => { seen(); lesson = new Lesson(); play("free"); }, seen: () => { seen(); }, auto: () => { gradeMachine((text) => { progress(1); loading.classList.add("done"); enterMenu(); menu.enterSettings(text); }); },
  }, settings, bindings);
  const seen = () => { try { localStorage.setItem(FIRST_KEY, "xong"); } catch { /* lần sau hỏi lại */ } };
  const helpText = () => HELP_FLY.replace("F về", `${promptFor(bindings, "mode", false)}: về`);
  /** Đo máy để tự chọn mức đồ họa: chạy cảnh 6 xe sau màn hình tải, khoảng 3 giây. `done` nhận câu báo cho người chơi. */
  let grader: Grader | null = null, graded: (text: string) => void = () => undefined;
  const gradeMachine = (done: (text: string) => void) => {
    graded = done; mode = "race"; menu.hide(); showHud(false); reframe(); startRace(); race!.takeOver();
    loading.classList.remove("done"); say("Đang đo máy để chọn mức đồ họa"); progress(0.94);
    grader = new Grader(renderer.getContext() as WebGL2RenderingContext, (id) => { settings.quality = id; applySettings(); });
  };
  const endGrade = ({ choice, ms }: Grader) => {
    grader = null; settings.quality = choice!; applySettings(); saveSettings(localStorage, settings); console.info(`[Đồ họa] tự chọn ${choice}: ${JSON.stringify(ms)}`);
    graded(`Đã chọn mức ${qualitySpec(choice!).name} cho máy này. Đổi lại được trong Cài đặt.`);
  };
  applySettings();
  // Rời tab hoặc bấm sang cửa sổ khác thì tạm dừng, quay lại không bị mất vòng.
  const away = () => { if (!waiting) pause(); };
  document.addEventListener("visibilitychange", () => { if (document.hidden) away(); }); window.addEventListener("blur", away);
  renderer.domElement.addEventListener("webglcontextlost", () => { away(); showTrouble("Card đồ họa vừa ngắt kết nối", "Thường do driver khởi động lại, máy vừa ngủ dậy hoặc hết bộ nhớ card.", "Bấm Tải lại để chơi tiếp. Kỷ lục và cài đặt vẫn còn."); });
  document.querySelector<HTMLButtonElement>("#credit")!.addEventListener("click", ({ currentTarget }) => {
    (currentTarget as HTMLButtonElement).blur(); // để phím Space không bấm lại nút này
    document.exitPointerLock();
    if (trial || race) pause();
    document.querySelector<HTMLDialogElement>("#credits")!.showModal();
  });
  /** Việc của trọng tài: đặt lại xe ngay trong bước vật lý, còn lại đưa lên màn hình. */
  const referee = (trial: TimeTrial) => {
    for (const event of trial.events) {
      if (event.kind === "return") { placeAt(event.spot); }
      if (event.kind === "count" || event.kind === "go") audio.beep(event.kind === "go");
      if (event.kind === "lap") audio.cheer();
      raceHud.event(event); log.push(event);
    }
    trial.events.length = 0;
  };
  /** Như trên, cho Đua với AI. Xe đã được `Race` đặt lại, ở đây chỉ lo hình và tiếng. */
  const announce = (race: Race) => {
    for (const event of race.events) {
      if (event.kind === "return") { if (event.who.you) settle(); else effects.lift(race.racers.indexOf(event.who) + 1); }
      if (event.kind === "count" || event.kind === "go") audio.beep(event.kind === "go");
      if (event.kind === "finish") { if (event.who.you) verdict = 2.6; else if (verdict <= 0) menu.showResults(race, tuned); }
      if (event.kind === "finish" || (event.kind === "lap" && event.who.you)) audio.cheer();
      raceHud.meeting(event);
      if (!("who" in event)) log.push(event); else if (event.who.you) { const { who: _, ...rest } = event; log.push(rest); }
    }
    race.events.length = 0;
  };
  const giveUp = () => { if (trial) { trial.giveUp(); referee(trial); } else if (race) { race.giveUp(); announce(race); } };

  const input = new DriverInput(bindings, (action) => {
    if (action === "pause") { pause(); return; }
    if (bench || grader) return; // đang đo thì chỉ nhận Esc
    if (trial || race) {
      if (action === "reset") giveUp();
      else if (action === "camera") hud.say(`Camera: ${chase.next()}`);
      return;
    }
    if (action === "mode") { setDriving(!driving); hud.say(driving ? "Lái xe" : "Camera bay"); }
    else if (action === "reset") { resetCar(); hud.say("Đã đặt xe lại giữa đường"); }
    else if (action === "car") switchCar(CARS[(CARS.indexOf(model) + 1) % CARS.length]!);
    else if (driving) hud.say(`Camera: ${chase.next()}`);
  });
  const panel = new TunePanel(document.body, model, spec, () => car.applySpec(), [
    ["Tự chạy quanh hồ (bật/tắt)", () => { if (mode === "menu") return; if (race) { hud.say("Đua với AI thì phải tự lái"); return; } setPiloting(!piloting); hud.say(piloting ? "Xe tự chạy, nhấn phím ga để giành lái" : "Bạn đang lái"); }],
  ]);
  help.textContent = helpText();
  fly.enabled = false;

  const overview = () => fly.lookFrom({ x: 60, y: 210, z: 620 }, { x: -10, y: 0, z: 40 });

  window.addEventListener("keydown", (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey) return;
    const spot = views[Number(event.code.replace("Digit", "")) - 1];
    if (event.code === "F2") { event.preventDefault(); if (mode !== "menu") panel.toggle(); return; }
    if (event.code === "F3") { event.preventDefault(); status.hidden = !status.hidden; return; }
    if (mode !== "free" || paused) return;
    if (lesson && event.code === "Enter") { event.preventDefault(); lesson.skip(); return; }
    if (lesson && event.code === "Backspace") { event.preventDefault(); lesson = null; hud.say("Thôi học. Bạn đang chạy tự do"); return; }
    if (spot) { setDriving(false); fly.lookFrom(spot.from, spot.to); }
    else if (event.code === "Digit0") { setDriving(false); overview(); }
    else if (event.code === "KeyO") centerlines.visible = !centerlines.visible;
  });

  function resize(): void {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, qualitySpec(settings.quality).lines / window.innerHeight));
    renderer.setSize(window.innerWidth, window.innerHeight);
    reframe();
  }
  /** Khung nhìn theo màn hình và chế độ. Tách khỏi resize vì setSize cấp lại cả bộ đệm màn hình, làm hình khựng. */
  function reframe(): void {
    const aspect = window.innerWidth / window.innerHeight;
    camera.aspect = aspect;
    // Trong menu, tấm biển che bên trái nên dời hình sang phải cho xe nằm giữa phần còn trống.
    if (mode === "menu") camera.setViewOffset(window.innerWidth, window.innerHeight, -Math.min(232, window.innerWidth * 0.2), 0, window.innerWidth, window.innerHeight); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    Object.assign(plan, { left: -planHalf * aspect, right: planHalf * aspect, top: planHalf, bottom: -planHalf });
    plan.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();
  enterMenu();
  /** Địa chỉ có ?vao=tu-do thì bỏ qua menu, dùng cho các script đo. */
  const begin = () => { if (address.get("vao") === "tu-do") play("free"); };
  /**
   * Chạy thử một cuộc đua ngắn sau màn hình tải. Trình duyệt chỉ biên dịch mã chạy nhiều thành bản nhanh, nên không làm thì
   * giây đầu tiên của cuộc đua đầu tiên khựng 20 đến 48 ms mỗi khung.
   */
  let rehearsal: "chờ" | "đang chạy" | "đo máy" | "xong" = "chờ";
  const rehearse = () => {
    if (rehearsal === "chờ") { rehearsal = "đang chạy"; say("Đang khởi động máy"); progress(0.9); mode = "race"; startRace(); race!.takeOver(); return; }
    if (race && race.clock < REHEARSAL) return;
    rehearsal = "đo máy"; foliage.warming = street3d.warming = false; warm.removeFromParent();
    // Vẽ thử cả ba xe một lần nữa trong đúng ánh sáng của mức đồ họa đang chọn, để lần đầu bấm V không khựng.
    for (const each of views3d.values()) { each.visible = true; each.root.position.copy(view.root.position); }
    renderer.render(scene, camera);
    for (const each of views3d.values()) each.visible = each === view;
    const open = (note: string) => { log = []; hits = 0; falls = 0; rehearsal = "xong"; progress(1); enterMenu(); if (newcomer && !address.has("vao")) menu.showWelcome(note); begin(); };
    if (unset) gradeMachine(open); else open("");
  };
  hud.visible = true; corner2d.hidden = false; raceHud.rehearse(); // nằm sau màn hình tải, xem vòng lặp vẽ

  const smoke = { gpu, rapier: RAPIER.version(), frames: 0, steps: 0 };
  window.__smoke = smoke;
  window.__view = {
    look: ([x, y, z], [tx, ty, tz]) => {
      setDriving(false);
      fly.lookFrom({ x, y, z }, { x: tx, y: ty, z: tz }); stream();
    },
    top: (x, z, half) => { setDriving(false); planHalf = half; scene.fog = null; sky.visible = false; plan.position.set(x, 1000, z); reframe(); stream(); },
    ready: () => !waiting && tiles.idle && dressed,
    rainClock: (seconds) => { AMBIENT.uTime.value = seconds; },
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, tiles: tiles.count, geometries: renderer.info.memory.geometries }),
  };

  const frames = new FrameLog();
  window.__drive = {
    frames,
    ready: () => !waiting && onGround && tiles.idle,
    autopilot: setPiloting,
    camera: (mode) => { chase.mode = mode; chase.snap(); },
    car: async (id) => { const next = CARS.find((c) => c.id === id); if (!next) throw new Error(`Không có xe "${id}"`); switchCar(next); },
    effects: (on) => { effects.group.visible = on; },
    placeOnLoop, street: () => street3d.stats,
    placeAt: (x, y, z, heading, kmh) => { car.place({ x, y, z }, heading); car.body.setLinvel({ x: Math.sin(heading) * kmh / 3.6, y: 0, z: Math.cos(heading) * kmh / 3.6 }, true); pilot.start(x, z); settle(); },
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

  const aliveGeometries = () => { const seen = new Set<unknown>(); scene.traverse((node) => { const { geometry } = node as THREE.Mesh; if (geometry) seen.add(geometry); }); return seen.size; };
  window.__race = {
    speed: 1,
    allowPilotRecord: () => { if (trial) trial.piloted = false; },
    pilot: () => { race?.takeOver(); },
    choose: (level, mixed) => { settings.level = level; settings.mixed = mixed; },
    sky: async (id) => { if (!isSky(id)) throw new Error(`Không có kiểu trời "${id}"`); settings.sky = id; applySettings(); await weather.choose(id); },
    state: () => { const tracker = trial?.tracker ?? race?.you.tracker; return {
      mode, paused, screen: menu.open ? menu.screen ?? null : null, running: trial?.running ?? race?.running ?? false,
      lap: tracker?.lap ?? 0, next: tracker?.next ?? 0, gates: track.gates.length, lapTime: tracker?.lapTime ?? 0, wrongWay: tracker?.wrongWay ?? false, offRoad: tracker?.offRoad ?? false, clean: tracker?.clean ?? true,
      best: trial?.best?.time ?? null, ghost: ghosts.get(model.id)!.visible, events: log, barriers: props.visible, sound: audio.state, voices: audio.voices, soundProblem: audio.problem,
      geometries: renderer.info.memory.geometries, alive: aliveGeometries(), textures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0,
      race: race && { clock: race.clock, done: race.done, bodies: world.bodies.len(), cars: race.order.map((r) => ({ name: r.name, car: r.model.id, you: r.you, place: r.place, progress: r.progress, finish: r.finish, fine: r.fine, laps: r.laps, resets: r.resets, ...r.car.current.position, kmh: r.car.kmh })) },
    }; },
  };

  function stream(): void {
    const { x, y, z } = planHalf ? plan.position : camera.position;
    // Bay cao thì nhìn được xa hơn.
    tiles.update(x, z, Math.min(y, 1000));
    dressed = dressing.update(x, z);
  }

  const advance = createFixedStep(() => {
    const begin = performance.now(), { x, y, z } = car.current.position;
    frames.time("ground", () => colliders.update(x, z));
    // Đua với AI cần va chạm của cả vòng đua, vì xe đối thủ chạy khắp nơi.
    onGround = colliders.ready(x, z) && (!race || (colliders.pinnedReady && (race.running || tiles.idle)));
    // Mặt đường dưới xe chưa tải xong thì giữ xe đứng yên, không cho rơi.
    if (onGround) {
      const { controls } = input;
      if (mode !== "menu") frames.time("physics", () => street3d.step(STEP, world, race ? race.racers.map((racer) => racer.car) : [car]));
      if (piloting && (controls.throttle > 0 || controls.brake > 0)) { piloting = false; hud.say("Bạn đang lái"); }
      if (race) {
        const meeting = race;
        frames.time("physics", () => { meeting.drive(STEP, controls); world.step(); meeting.step(STEP); });
        window.__race!.onStep?.(meeting);
        rivals.forEach((rival, i) => effects.trace(rival.car, i + 1));
        announce(meeting);
        tuned ||= !isStock(spec, model.spec);
        if (verdict > 0 && (verdict -= STEP) <= 0) { menu.showResults(meeting, tuned); raceHud.clear(); menu.show("results"); menu.settle(); document.exitPointerLock(); }
      } else frames.time("physics", () => {
        const parked = mode === "menu" || (trial !== null && !trial.running);
        car.step(STEP, parked ? PARKED : piloting ? pilot.update(car) : controls);
        world.step();
        car.afterStep();
      });
      effects.trace(car);
      // Đồng hồ chỉ chạy khi map quanh xe đã đủ, nên tải chậm không ăn mất giây nào.
      if (trial && (trial.running || tiles.idle)) { trial.step(STEP, car); referee(trial); }
    }
    if (y < ground(x, z) - 4) { falls += 1; if (trial?.running || (race?.running && race.you.finish === null)) giveUp(); else resetCar(); }
    stepMs = Math.max(stepMs * 0.995, performance.now() - begin);
    smoke.steps += 1;
  });

  const ghostPose = new Pose(), showEye = new THREE.Vector3();
  /** Xe bóng mờ của vòng tốt nhất. Ở sát xe mình thì ẩn đi cho khỏi che mắt. */
  const updateGhost = () => {
    const shown = ghosts.get(model.id)!, lap = trial?.ghost;
    shown.visible = !!lap && ghostAt(lap, trial!.tracker.lapClock, ghostPose) && ghostPose.position.distanceToSquared(view.root.position) > 9;
    if (shown.visible) { shown.position.copy(ghostPose.position); shown.quaternion.copy(ghostPose.rotation); }
  };
  /** Menu: camera xoay chậm quanh xe. */
  const showCar = (dt: number) => {
    spinning += dt * SHOW_SPIN;
    const { x, y, z } = view.root.position, { height, distance } = spec.shape.chase;
    camera.position.copy(showEye.set(x + Math.sin(spinning) * distance, y + height + 0.25, z + Math.cos(spinning) * distance));
    camera.up.set(0, 1, 0); camera.lookAt(x, y + 0.6, z);
    if (camera.fov !== 45 || camera.near !== 0.3) { camera.fov = 45; camera.near = 0.3; camera.updateProjectionMatrix(); }
  };
  /** Chỗ đứng của khán giả gần vạch đích, và khoảng cách từ tai tới mép hồ (đo lại 4 lần mỗi giây). */
  const crowd: Place = { x: 0, y: 0, z: 0 }; for (const [x, y, z] of streetFile.crowd) { crowd.x += x! / 100 / streetFile.crowd.length; crowd.y += y! / 100 / streetFile.crowd.length; crowd.z += z! / 100 / streetFile.crowd.length; }
  let shore = 0, sinceShore = 1; const facing = new THREE.Vector3();
  const listen = (dt: number) => {
    const { x, z } = camera.position, moving = driving && !paused && mode !== "menu";
    if ((sinceShore += dt) > 0.25) { sinceShore = 0; shore = Infinity; for (const bank of water) for (const [px, pz] of bank) shore = Math.min(shore, Math.hypot(px - x, pz - z)); }
    const scene: SoundScene = {
      own: { id: model.id, rpm: car.drivetrain.rpm, load: mode === "menu" ? 0 : car.pedal, gear: car.drivetrain.gear, kmh: car.kmh, volume: spec.volume / model.spec.volume, wheels: car.wheels },
      others: rivals.map(({ car: other, id, pose: { position } }) => ({ key: other, id, position, velocity: other.body.linvel(), rpm: other.drivetrain.rpm, load: other.pedal })),
      ear: { position: camera.position, forward: camera.getWorldDirection(facing), velocity: car.body.linvel() },
      sky: weather.current, inside: chase.mode === 2, mode: mode === "menu" ? "menu" : paused ? "pause" : moving ? "drive" : "fly", shore, crowd: mode === "race" || mode === "trial" ? crowd : null,
    };
    frames.time("audio", () => audio.update(dt, scene));
  };
  const updateGauges = () => {
    hud.update(car.kmh, car.drivetrain.label, car.drivetrain.rpm, spec.redline);
    if (trial) raceHud.update(trial); else if (race) raceHud.updateRace(race);
    const { x, z } = view.root.position, shown = ghosts.get(model.id)!;
    minimap.draw(trial !== null || race !== null, { x, z, heading: car.heading }, shown.visible ? { x: shown.position.x, z: shown.position.z, heading: 0 } : null, race?.racers.filter(({ you }) => !you).map(({ car: { current: { position } }, color }) => ({ x: position.x, z: position.z, color })));
  };

  /** Bài học lái: tự sang bước kế khi người chơi làm được. */
  const teach = (dt: number) => {
    if (!lesson) { lessonView.show(null, bindings, false); return; }
    if (mode !== "free" || !driving) return;
    const pad = activePad(), skip = pad?.buttons[2]?.pressed ?? false; if (skip && !padSkip && !paused && !Object.values(bindings.pad).includes(2)) lesson.skip(); padSkip = skip;
    if (dt > 0) lesson.update(dt, { kmh: car.kmh, steer: input.controls.steer, slip: car.slipAngle, handbrake: input.controls.handbrake });
    if (!lesson.step) lesson = null;
    lessonView.show(lesson, bindings, !!pad);
  };
  let last = performance.now(), sinceStream = 1, sinceHud = 0, sinceGauge = 1, hudFrames = 0, benchLeft = 0;
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now; frames.frame(now);
    if (grader) { grader.begin(now); if (grader.choice) { endGrade(grader); return; } }
    if (bench) {
      const { stage } = bench; bench.begin(now, race?.running ?? false);
      if (bench.stage === "done") { const result = bench.result(); enterMenu(); menu.showBench(result, /NVIDIA [^,(]*|AMD [^,(]*|Intel[^,]*/.exec(gpu.renderer.replace("ANGLE (NVIDIA, ", ""))?.[0].trim() ?? gpu.renderer); return; }
      const left = bench.left(now), text = bench.stage === "racing" ? `Đang đo, còn ${left} giây. Esc để dừng` : bench.stage === "idle" ? "Kiểm tra máy lúc không vẽ gì, chờ 6 giây" : "Chuẩn bị đo";
      if (stage !== bench.stage || (bench.stage === "racing" && left !== benchLeft)) { benchLeft = left; hud.say(text); }
      if (bench.stage === "idle") { input.poll(false); return; } // giữ nguyên hình cuối
    }
    if (menu.open) menu.poll(now); else input.poll(driving);
    const moving = paused ? 0 : window.__race!.lockstep ? STEP : dt;
    for (let i = 1; i < (rehearsal === "đang chạy" ? REHEARSAL_SPEED : window.__race!.speed); i += 1) advance(moving);
    const share = advance(moving);
    pose.blend(car.previous, car.current, share);
    for (const rival of rivals) rival.pose.blend(rival.car.previous, rival.car.current, share);
    const bumped = car.events.some(({ kind }) => kind === "car");
    for (const event of car.events) {
      effects.hit(event, car); audio.hit(event);
      if (!driving || mode === "menu") continue;
      const strength = event.kind === "wall" || event.kind === "car" ? event.force / 11 : event.kind === "kerb" ? event.force / 6 : 0.12;
      chase.shake(strength); input.rumble(strength * settings.shake, event.kind === "wall" || event.kind === "car" ? 260 : 90);
    }
    for (const { car: other } of rivals) {
      const near = 1 / (1 + other.current.position.distanceToSquared(car.current.position) / 150);
      // Hai xe chạm nhau thì cả hai cùng báo: tiếng va với xe mình chỉ kêu một lần.
      for (const event of other.events) { effects.hit(event, other); if (near > 0.04 && !(bumped && event.kind === "car")) audio.hit(event, near * 0.95); }
      other.events.length = 0;
    }
    hits += car.events.length; car.events.length = 0;
    frames.time("effects", () => effects.update(moving, race ? race.racers.map((racer) => racer.car) : [car], window.innerHeight * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))));
    listen(dt);
    frames.time("view", () => view.update(dt, contactPoints, pose, spec, car.restLength, { braking: car.braking, inside: driving && mode !== "menu" && chase.mode === 2, kmh: car.kmh, rpm: car.drivetrain.rpm, gear: car.drivetrain.label }));
    updateGhost(); teach(moving);
    if (waiting) updateGauges();
    if (mode === "menu") showCar(dt);
    else if (driving) {
      if (!paused) chase.update(dt, view, car, world);
      // Đổi chữ làm trình duyệt ghép lại cả màn hình: 20 lần mỗi giây là đủ đọc.
      if ((sinceGauge += dt) > 0.05) { sinceGauge = 0; frames.time("hud", updateGauges); }
    }
    else if (!planHalf && !paused) fly.update(dt, (x, z) => ground(x, z) + 1.2);
    if (race) frames.time("view", () => { for (const [id, fleet] of fleets) fleet.update(rivals.filter((rival) => rival.id === id), camera); });
    const shownCars: LitCar[] = [{ spec, position: view.root.position, rotation: view.root.quaternion, ground: view.shadow.position.y - 0.02, braking: car.braking, mine: true, tail: view.tail, lean: view.body.rotation }];
    for (const { id, car: { spec: its, wheels, braking, restLength }, pose } of rivals) { const { position, rotation } = pose; shownCars.push({ tail: views3d.get(id)!.tail, lean: leanBody(new THREE.Euler(), pose, its, restLength), spec: its, position, rotation, ground: (wheels[0]!.point.y + wheels[1]!.point.y + wheels[2]!.point.y + wheels[3]!.point.y) / 4, braking, mine: false }); }
    frames.time("effects", () => { carLights.update(shownCars, camera); rain.update(moving, camera, driving && mode !== "menu" && chase.mode === 2 ? view.body : null, spec); });
    sinceStream += dt; sinceHud += dt; hudFrames += 1;
    if (sinceStream > 0.1) { sinceStream = 0; frames.time("stream", stream); }
    frames.time("effects", () => { foliage.update(moving, camera); street3d.update(moving, planHalf ? plan.position : camera.position); }); FLAG_TIME.value += moving;
    hazeAt(fog, camera.position.y);
    // Đếm gộp lượt vẽ phản chiếu lẫn lượt chính.
    renderer.info.reset();
    const paint = () => { lake.update(moving, renderer, scene, planHalf ? plan : camera, (on) => foliage.flat(on), view.shadow.position.y - 0.02); renderer.render(scene, planHalf ? plan : camera); };
    frames.time("render", () => { const meter = bench ?? grader?.bench; if (meter) meter.draw(paint); else paint(); });
    smoke.frames += 1;
    // Màn hình tải chỉ mất khi map quanh xe đã đủ và xe đã đứng trên đường.
    if (waiting && (rehearsal === "chờ" || rehearsal === "đang chạy") && smoke.frames > 10 && onGround && tiles.idle) rehearse();
    else if (waiting && rehearsal === "xong" && onGround && tiles.idle && dressed) { waiting = false; showHud(mode !== "menu"); loading.classList.add("done"); }
    if (sinceHud > 0.25) {
      const { x, y, z } = driving ? car.current.position : camera.position, { lat, lon } = toLatLon(manifest, x, z);
      const { calls, triangles } = renderer.info.render;
      const road = roads.nearest(x, z, 25, (edge) => edge.name !== "")?.edge;
      const name = road?.name ?? ""; if (street.textContent !== name) street.textContent = name;
      if (!status.hidden || waiting) status.textContent = `${Math.round(hudFrames / sinceHud)} FPS · ${calls} lượt vẽ · ${Math.round(triangles / 1000)} nghìn tam giác · ${tiles.count} ô\n`
        + `${lat.toFixed(6)}, ${lon.toFixed(6)} · ${driving ? `${CAMERA_NAMES[chase.mode]}${input.padName ? " · có tay cầm" : ""}` : `cao ${(y - ground(x, z)).toFixed(0)} m · bay ${fly.speed.toFixed(0)} m/s`}\n`
        + (road ? `${road.lanes} làn, ${road.oneway ? "một chiều" : "hai chiều"}, rộng ${road.width.toFixed(1)} m\n` : "\n")
        + (gpu.vendor === "nvidia" ? "Card NVIDIA" : `KHÔNG phải card NVIDIA: ${gpu.renderer}`);
      sinceHud = 0; hudFrames = 0;
    }
    (bench ?? grader?.bench)?.end(renderer.info.render.calls, renderer.info.render.triangles);
    // Không tải được các ô map: báo thay vì đứng mãi ở màn hình tải; đang chơi thì nhắc và cứ thử lại.
    if (tiles.trouble >= 3) { if (waiting) throw new Error("Failed to load map tiles"); if (now - warned > 6000) { warned = now; hud.say("Mất kết nối tới máy chủ của game, đang thử tải lại bản đồ"); } }
  };
  let warned = 0;
  // Một lỗi trong khung hình làm vòng lặp vẽ đứng lại và để hình chết: báo rõ rồi cho tải lại.
  renderer.setAnimationLoop((now) => { try { tick(now); } catch (error) { renderer.setAnimationLoop(null); console.error(error); audio.stop(); showTrouble(waiting ? "Không khởi động được game" : "Game vừa gặp lỗi", ...explain(error)); } });
  status.dataset.gpu = gpu.vendor;
  console.info(`[GPU] ${gpu.renderer} (${gpu.vendor})`);
}

const loading = document.querySelector<HTMLElement>("#loading")!;
start(document.querySelector<HTMLElement>("#status")!, document.querySelector<HTMLElement>("#help")!, loading).catch((error: unknown) => {
  loading.querySelector("span")!.textContent = `Không khởi động được: ${error instanceof Error ? error.message : String(error)}`;
  console.error(error); showTrouble("Không khởi động được game", ...explain(error));
});
