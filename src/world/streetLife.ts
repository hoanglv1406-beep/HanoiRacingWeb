import RAPIER from "@dimforge/rapier3d-compat";
import { MeshoptSimplifier } from "meshoptimizer";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CarEvent } from "../vehicle/vehicle";
import type { QualitySpec } from "../view/quality";
import { WHEEL_RAY } from "./colliders";
import { pack, packDepth, packMaterial, PackMesh } from "./shapePack";
import { fenceShape, PEOPLE, personShape, STREET_BODY, streetShapes } from "./streetShapes";

/** public/map/street.json, do tools/map/street.py bày. Số đo cm và độ, hướng tính từ -z theo chiều kim đồng hồ như dress.json. */
export interface StreetFile {
  /** [x, y, z, hướng, loại, màu, hướng từ tường ra đường, cách tường]. */ items: number[][];
  /** Rào khán giả [x, y, z, hướng]. */ fence: number[][];
  /** [x, y, z, hướng nhìn, kiểu người, màu]. */ crowd: number[][];
}
/** Phần của một chiếc xe mà đồ vỉa hè cần biết. */
export interface Bumper {
  readonly body: RAPIER.RigidBody; readonly current: { readonly position: THREE.Vector3 }; readonly heading: number; readonly events: CarEvent[];
  readonly spec: { readonly shape: { readonly halfWidth: number; readonly nose: number; readonly tail: number } };
}

/** Nhiều nhất chừng này món đang văng cùng lúc; thêm món nữa thì món văng lâu nhất nằm yên tại chỗ. */
export const FLYING = 20;
/** Lưới tìm món gần xe (m), và tầm với của mũi xe. */
const CELL = 5, REACH = 3.4;
/** Ở xa hơn chừng này (m) thì ẩn đồ vỉa hè, ẩn khán giả. */
const FAR = 115, SMALL_FAR = 62, CROWD_FAR = 240;
/** Chỉ vật gần hơn chừng này (m) mới đổ bóng: mỗi vật phải vẽ lại trong từng tầng bóng. */
const SHADE = 42, SMALL_SHADE = 22;
/** Khung ảnh phẳng của một người (m), và số góc chụp trải đều từ trái sang phải. */
const WIDE = 1.5, HIGH = 2.4, TURNS = 5;
const CLOTHES = ["#a23a31", "#3b5a86", "#cfcac0", "#b8923f", "#4a6f57", "#2b2e35", "#b07f92", "#7f9db3", "#74443a", "#d9d7cf", "#57506f", "#a56a3e"];
const PAINTS = ["#b51f1f", "#1d2430", "#e9e9e6", "#23406e", "#7c8488", "#101214", "#a9161a", "#d8d5cc", "#3d5f7d", "#5b1f23", "#c7ccd0", "#2b2d2f"], PLASTIC = ["#c4261b", "#1f5fae", "#c4261b", "#2b7d4a", "#d8a21c", "#1f5fae"], CANVAS = ["#b8322a", "#2d5f9a", "#33774c"];
const DEG = Math.PI / 180;

interface Item {
  kind: number; id: number; home: THREE.Matrix4; x: number; y: number; z: number; yaw: number; outX: number; outZ: number; off: number;
  /** Chỗ hiện tại, khác chỗ cũ khi đã bị húc. */ at: THREE.Vector3; speed: THREE.Vector3; roll: number; spin: number; turn: number; moved: boolean; flying: boolean;
}

/** Số tam giác tối đa mỗi vật: xe ở sát camera, vật ở gần vừa, đồ nhỏ và xe ở xa, hình đổ bóng. */
const FULL = 1900, MIDDLE = 520, LITTLE = 216, SHADOW = 200;
/** Xe máy, xe đạp, xe đẩy: bốn loại đầu của STREET_KINDS. */
const VEHICLES = 4, POT = 7;

/**
 * Đồ vỉa hè, rào và khán giả. Vật chia ba gói theo mức chi tiết, thêm một gói chỉ để đổ bóng: cả bản đồ tốn sáu lượt vẽ. Khán giả ở xa là ảnh phẳng, thêm một lượt.
 * Va chạm tự tính, không đưa vào Rapier: xe chạm vào thì món đồ văng đi và xe chậm lại theo khối lượng của nó.
 */
export class StreetLife {
  readonly group = new THREE.Group();
  private readonly full: PackMesh; private readonly middle: PackMesh; private readonly little: PackMesh; private readonly shadow: PackMesh;
  /** Vị trí và màu của từng vật: đồ vỉa hè trước, khán giả sau. */
  private readonly matrices: Float32Array; private readonly tints: Float32Array;
  private readonly far: THREE.Mesh;
  private readonly items: Item[] = [];
  private readonly grid = new Map<number, Item[]>();
  private readonly flying: Item[] = [];
  private readonly moved = new Set<Item>();
  private readonly people: { id: number; x: number; z: number; pose: number }[] = [];
  private readonly fence: THREE.Mesh;
  /** Bật trong lúc tải: vẽ thử mọi gói một lần để biên dịch shader. */
  warming = true;
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private readonly cut = { value: 26 };
  private readonly time = { value: 0 };
  private near = 16; private mid = 45;
  private racing = false;

  /** Gọi một lần trước khi tạo, vì bộ giảm lưới nạp chậm. */
  static ready(): Promise<void> { return MeshoptSimplifier.ready; }

  constructor(file: StreetFile, renderer: THREE.WebGLRenderer) {
    const things = streetShapes(), persons = Array.from({ length: PEOPLE }, (_, pose) => personShape(pose)), fence = fenceShape(), total = file.items.length + file.crowd.length;
    const near = pack(things.slice(0, VEHICLES), FULL), middle = pack([...things, ...persons], MIDDLE), little = pack(things, LITTLE), shade = pack([...things, ...persons], SHADOW);
    this.full = new PackMesh(near, packMaterial(near), 60, true); this.middle = new PackMesh(middle, packMaterial(middle), 260, true); this.little = new PackMesh(little, packMaterial(little), 420, true);
    this.shadow = new PackMesh(shade, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 260, false); this.shadow.mesh.castShadow = true; this.shadow.mesh.customDepthMaterial = packDepth(shade);
    for (const { mesh } of [this.full, this.middle, this.little]) mesh.receiveShadow = true;
    this.matrices = new Float32Array(total * 16); this.tints = new Float32Array(total * 3); let used = 0;
    const dummy = new THREE.Object3D(), tone = new THREE.Color(), way = (heading: number) => { const h = heading * DEG; return Math.atan2(Math.sin(h), -Math.cos(h)); };
    const put = ([x, y, z, heading]: number[], color: string): number => {
      dummy.position.set(x! / 100, y! / 100, z! / 100); dummy.rotation.set(0, way(heading!), 0); dummy.updateMatrix(); dummy.matrix.toArray(this.matrices, used * 16); tone.set(color).toArray(this.tints, used * 3); return used++;
    };
    for (const row of file.items) {
      const [x, y, z, heading, kind, tint, out, off] = row as [number, number, number, number, number, number, number, number], palette = kind < 3 ? PAINTS : kind === 3 ? CANVAS : PLASTIC;
      const id = put(row, palette[tint % palette.length]!), item: Item = { kind, id, home: dummy.matrix.clone(), x: x / 100, y: y / 100, z: z / 100, yaw: way(heading), outX: Math.sin(out * DEG), outZ: -Math.cos(out * DEG), off: off / 100, at: dummy.position.clone(), speed: new THREE.Vector3(), roll: 0, spin: 0, turn: 0, moved: false, flying: false };
      this.items.push(item); const key = this.key(item.x, item.z), list = this.grid.get(key); if (list) list.push(item); else this.grid.set(key, [item]);
    }
    // Rào không bao giờ xê dịch: gộp hẳn thành một lưới, tấm bạt đỏ xanh xen kẽ.
    this.fence = new THREE.Mesh(mergeGeometries(file.fence.map(([x, y, z, heading], i) => {
      const own = fence.clone(), color = own.getAttribute("color"), skin = own.getAttribute("skin"); tone.set(["#b8261c", "#12468f"][i % 2]!);
      for (let k = 0; k < color.count; k += 1) if (skin.getX(k) > 0.5) color.setXYZ(k, tone.r, tone.g, tone.b);
      dummy.position.set(x! / 100, y! / 100, z! / 100); dummy.rotation.set(0, way(heading!), 0); dummy.updateMatrix(); return own.applyMatrix4(dummy.matrix);
    }))!, this.fenceMaterial()); this.fence.receiveShadow = true; this.fence.name = "rào khán giả";
    for (const row of file.crowd) this.people.push({ id: put(row, CLOTHES[row[5]! % CLOTHES.length]!), x: row[0]! / 100, z: row[2]! / 100, pose: row[4]! });
    this.far = this.flatCrowd(file.crowd, persons, renderer);
    this.group.add(this.full.mesh, this.middle.mesh, this.little.mesh, this.shadow.mesh, this.far, this.fence); this.group.name = "sức sống đường phố"; this.dress(false);
  }

  get stats(): { items: number; flying: number; moved: number; crowd: number } { return { items: this.items.length, flying: this.flying.length, moved: this.moved.size, crowd: this.people.length }; }

  apply({ treeNear, small }: QualitySpec): void { this.near = treeNear * 0.62; this.mid = Math.max(small * 0.65, 26); this.cut.value = treeNear * 0.65; this.last.x = 1e9; }

  /** Khán giả và rào chỉ có khi đua. */
  dress(racing: boolean): void { this.racing = racing; this.far.visible = this.fence.visible = racing; this.last.x = 1e9; }

  /** Trả mọi thứ về chỗ cũ. */
  reset(): void {
    for (const item of this.moved) { item.moved = item.flying = false; item.at.set(item.x, item.y, item.z); item.roll = 0; item.home.toArray(this.matrices, item.id * 16); }
    this.moved.clear(); this.flying.length = 0; this.last.x = 1e9;
  }

  /** Chọn mức chi tiết theo khoảng cách. Chỉ làm lại khi camera đã đi 2,5 m hoặc có món đang văng. */
  update(dt: number, camera: THREE.Vector3): void {
    this.time.value += dt; if (!this.warming && this.flying.length === 0 && this.last.distanceToSquared(camera) < 6.25) return;
    this.last.copy(camera); const { full, middle, little, shadow, matrices, tints, near, mid } = this, cut = this.cut.value + 3; for (const pack of [full, middle, little, shadow]) pack.clear();
    for (const { id, kind, at } of this.items) {
      const away = Math.hypot(at.x - camera.x, at.z - camera.z, Math.max(camera.y - at.y - 6, 0)), small = kind >= VEHICLES; if (away >= (small ? SMALL_FAR : FAR)) continue;
      const pack = !small && away < near ? full : kind === POT ? (away < near ? middle : little) : !small && away < mid ? middle : little;
      pack.add(kind, matrices, id * 16, tints, id * 3); if (away < (small ? SMALL_SHADE : SHADE)) shadow.add(kind, matrices, id * 16, null, 0);
    }
    if (this.racing && camera.y < 60) for (const { id, x, z, pose } of this.people) if (Math.hypot(x - camera.x, z - camera.z) < cut) { middle.add(8 + pose, matrices, id * 16, tints, id * 3); shadow.add(8 + pose, matrices, id * 16, null, 0); }
    for (const pack of [full, middle, little, shadow]) pack.commit(this.warming);
  }

  private key(x: number, z: number): number { return (Math.floor(x / CELL) + 5000) * 10000 + Math.floor(z / CELL) + 5000; }

  /** Một bước vật lý: xe nào chạm món nào thì món đó văng. */
  step(dt: number, world: RAPIER.World, cars: readonly Bumper[]): void {
    for (const car of cars) {
      const { x, y, z } = car.current.position, v = car.body.linvel(), fast = Math.hypot(v.x, v.z);
      if (fast < 0.6) continue;
      const low = [Math.floor((x - REACH) / CELL), Math.floor((z - REACH) / CELL)] as const, high = [Math.floor((x + REACH) / CELL), Math.floor((z + REACH) / CELL)] as const;
      for (let i = low[0]; i <= high[0]; i += 1) for (let k = low[1]; k <= high[1]; k += 1) for (const item of this.grid.get((i + 5000) * 10000 + k + 5000) ?? []) if (!item.moved) this.touch(world, car, item, x, y, z, v, fast);
      for (const item of this.moved) if (!item.flying) this.touch(world, car, item, x, y, z, v, fast);
    }
    for (let i = this.flying.length - 1; i >= 0; i -= 1) if (this.fly(dt, world, this.flying[i]!)) this.flying.splice(i, 1);
  }

  private touch(world: RAPIER.World, car: Bumper, item: Item, x: number, y: number, z: number, v: RAPIER.Vector, fast: number): void {
    const { at, kind } = item, dx = at.x - x, dz = at.z - z; if (dx * dx + dz * dz > 12 || Math.abs(at.y - y) > 1.6) return;
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading), { halfWidth, nose, tail } = car.spec.shape, side = dx * cos - dz * sin, ahead = dx * sin + dz * cos;
    const cs = Math.max(-halfWidth, Math.min(halfWidth, side)), ca = Math.max(-tail, Math.min(nose, ahead)), { radius, mass } = STREET_BODY[kind]!; let ns = side - cs, na = ahead - ca; const gap = Math.hypot(ns, na); if (gap > radius) return;
    if (gap < 1e-3) { ns = side < 0 ? -1 : 1; na = 0; } else { ns /= gap; na /= gap; }
    const nx = ns * cos + na * sin, nz = -ns * sin + na * cos, into = v.x * nx + v.z * nz; if (into < 0.3) return;
    if (this.flying.length >= FLYING) this.land(world, this.flying.shift()!);
    // Vật nhẹ bay nhanh gần bằng xe, xe máy nặng thì bị đẩy đi chậm hơn. Xe mất đúng phần động lượng đã truyền.
    const heavy = car.body.mass(), share = heavy / (heavy + mass), push = into * share * (mass < 20 ? 1.15 : 1.0), luck = Math.sin(item.id * 12.9898) * 43758.5453 % 1;
    item.speed.set(nx * push + v.x * 0.25 * share, Math.min(0.7 + fast * (mass < 20 ? 0.16 : 0.075), 4.5), nz * push + v.z * 0.25 * share);
    item.spin = (ns * Math.cos(item.yaw - car.heading) - na * Math.sin(item.yaw - car.heading) > 0 ? -1 : 1) * Math.min(1.5 + fast * 0.35, mass < 20 ? 14 : 6); item.turn = luck * Math.min(fast * 0.4, 5);
    if (!item.moved) { item.moved = true; this.moved.add(item); } item.flying = true; this.flying.push(item); this.last.x = 1e9;
    const drag = mass * share * into; car.body.applyImpulse({ x: -nx * drag, y: 0, z: -nz * drag }, true);
    car.events.push({ kind: "wall", force: Math.min(into * Math.sqrt(mass / 100) * 0.55, 9), point: new THREE.Vector3(at.x, at.y + 0.4, at.z), normal: new THREE.Vector3(-nx, 0, -nz) });
  }

  private floor(world: RAPIER.World, { at, y }: Item): number { const hit = world.castRay(new RAPIER.Ray({ x: at.x, y: at.y + 1.2, z: at.z }, { x: 0, y: -1, z: 0 }), 6, true, undefined, WHEEL_RAY); return hit ? at.y + 1.2 - hit.timeOfImpact : y; }

  /** Trả về true khi đã nằm yên. */
  private fly(dt: number, world: RAPIER.World, item: Item): boolean {
    const { at, speed, kind } = item, heavy = STREET_BODY[kind]!.mass >= 50 || kind === 2, floor = this.floor(world, item);
    speed.y -= 9.81 * dt; at.addScaledVector(speed, dt); item.roll += item.spin * dt; item.yaw += item.turn * dt;
    // Không xuyên vào nhà: giữ trước mặt tường của gian đã bày nó.
    const behind = (at.x - item.x) * item.outX + (at.z - item.z) * item.outZ + item.off - 0.35;
    if (behind < 0) { at.x -= behind * item.outX; at.z -= behind * item.outZ; const back = speed.x * item.outX + speed.z * item.outZ; if (back < 0) { speed.x -= back * item.outX * 1.3; speed.z -= back * item.outZ * 1.3; } }
    if (heavy && Math.abs(item.roll) > Math.PI / 2) { item.roll = Math.sign(item.roll) * Math.PI / 2; item.spin = 0; }
    if (at.y <= floor) {
      at.y = floor; speed.y = speed.y < -1.2 ? -speed.y * 0.32 : 0; const grip = Math.max(1 - (heavy ? 2.6 : 3.4) * dt, 0); speed.x *= grip; speed.z *= grip; item.turn *= grip; if (!heavy) item.spin *= Math.max(1 - 2.2 * dt, 0);
      if (Math.hypot(speed.x, speed.z) < 0.25 && speed.y === 0) { this.land(world, item); return true; }
    }
    this.place(item); return false;
  }

  /** Nằm yên: xe đổ nghiêng hẳn, đồ nhỏ úp về mặt gần nhất. */
  private land(world: RAPIER.World, item: Item): void {
    const heavy = STREET_BODY[item.kind]!.mass >= 50 || item.kind === 2, quarter = Math.PI / 2;
    item.roll = heavy ? (item.roll < 0 ? -quarter : quarter) : Math.round(item.roll / quarter) * quarter; item.at.y = this.floor(world, item); item.flying = false; item.speed.set(0, 0, 0); this.place(item);
  }

  private readonly pose = new THREE.Object3D();
  private place(item: Item): void {
    const { pose } = this, { radius, height } = STREET_BODY[item.kind]!, lift = Math.abs(Math.sin(item.roll)) * Math.min(radius, 0.3) + Math.max(-Math.cos(item.roll), 0) * height;
    pose.rotation.set(0, item.yaw, item.roll, "YXZ"); pose.position.copy(item.at); pose.position.y += lift; pose.updateMatrix(); pose.matrix.toArray(this.matrices, item.id * 16);
  }

  private fenceMaterial(): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 skin; varying float vGloss;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGloss = skin.y;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGloss;").replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.95, 0.22, vGloss);");
    };
    material.customProgramCacheKey = () => "rào khán giả"; return material;
  }

  /** Chụp sáu kiểu người từ năm góc vào một ảnh, rồi đứng thành tấm phẳng quay về camera. */
  private flatCrowd(rows: number[][], models: THREE.BufferGeometry[], renderer: THREE.WebGLRenderer): THREE.Mesh {
    const target = new THREE.WebGLRenderTarget(TURNS * 128, PEOPLE * 204, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.NoColorSpace });
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(0, TURNS * WIDE, PEOPLE * HIGH, 0, 1, 40); camera.position.z = 20;
    // Kênh alpha: 1 là giữ màu, 0,62 là phần áo sẽ nhuộm màu riêng. Màu lưu theo căn bậc hai để vùng tối không bị vỡ bậc.
    const paint = new THREE.ShaderMaterial({ vertexShader: "attribute vec3 color; attribute vec2 skin; varying vec3 c; varying float k; void main() { c = color * (0.62 + 0.38 * smoothstep(-0.6, 0.8, normalize(mat3(modelMatrix) * normal).y)); k = skin.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec3 c; varying float k; void main() { gl_FragColor = vec4(sqrt(c), mix(1.0, 0.62, k)); }" });
    models.forEach((model, pose) => { for (let turn = 0; turn < TURNS; turn += 1) { const mesh = new THREE.Mesh(model, paint); mesh.position.set((turn + 0.5) * WIDE, pose * HIGH, 0); mesh.rotation.y = (turn / (TURNS - 1) - 0.5) * Math.PI; scene.add(mesh); } });
    const before = { color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
    renderer.setRenderTarget(target); renderer.setClearColor(0x4a423a, 0); renderer.clear(); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.setClearColor(before.color, before.alpha); paint.dispose();
    for (const model of models) model.dispose();
    const plane = new THREE.PlaneGeometry(WIDE, HIGH).translate(0, HIGH / 2, 0), geometry = new THREE.InstancedBufferGeometry(); geometry.index = plane.index; for (const name of ["position", "normal", "uv"]) geometry.setAttribute(name, plane.getAttribute(name));
    const spot = new Float32Array(rows.length * 3), about = new Float32Array(rows.length * 2), tint = new Float32Array(rows.length * 3), tone = new THREE.Color();
    rows.forEach(([x, y, z, heading, pose, color], i) => { const h = heading! * DEG; spot.set([x! / 100, y! / 100, z! / 100], i * 3); about.set([Math.atan2(Math.sin(h), -Math.cos(h)), pose!], i * 2); tone.set(CLOTHES[color! % CLOTHES.length]!).toArray(tint, i * 3); });
    geometry.setAttribute("spot", new THREE.InstancedBufferAttribute(spot, 3)); geometry.setAttribute("about", new THREE.InstancedBufferAttribute(about, 2)); geometry.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3)); geometry.instanceCount = rows.length;
    const material = new THREE.MeshStandardMaterial({ map: target.texture, roughness: 0.9, alphaTest: 0.35 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { cut: this.cut, time: this.time });
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 spot, tint; attribute vec2 about; uniform float cut, time; varying vec3 vTint, vToward;")
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(toward + vec3(0.0, 0.35, 0.0)); vToward = objectNormal;")
        .replace("#include <begin_vertex>", `float away = distance(cameraPosition.xz, spot.xz), shown = step(cut, away) * step(away, ${CROWD_FAR}.0); vec3 right = vec3(toward.z, 0.0, -toward.x);
          vec3 transformed = spot + (right * position.x + vec3(0.0, position.y + 0.035 * abs(sin(time * 5.0 + spot.x * 3.7 + spot.z * 2.9)), 0.0)) * shown; vTint = tint;`)
        .replace("#include <uv_vertex>", `vec3 toward = normalize(vec3(cameraPosition.x - spot.x, 0.0, cameraPosition.z - spot.z)); float seen = atan(sin(about.x - atan(toward.x, toward.z)), cos(about.x - atan(toward.x, toward.z))); float turn = clamp(floor((seen / 3.14159265 + 0.5) * ${TURNS - 1}.0 + 0.5), 0.0, ${TURNS - 1}.0);
          vMapUv = vec2((uv.x + turn) / ${TURNS}.0, (uv.y + about.y) / ${PEOPLE}.0);`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vTint, vToward;")
        .replace("#include <map_fragment>", "vec4 shot = texture2D(map, vMapUv); vec3 plain = shot.rgb * shot.rgb; diffuseColor = vec4(plain * mix(vTint, vec3(1.0), smoothstep(0.66, 0.9, shot.a)), min(shot.a * 1.2, 1.0));");
    };
    material.customProgramCacheKey = () => "khán giả xa";
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0); { const box = new THREE.Box3(), at = new THREE.Vector3(); for (let i = 0; i < rows.length; i += 1) box.expandByPoint(at.fromArray(spot, i * 3)); box.getBoundingSphere(geometry.boundingSphere); geometry.boundingSphere.radius += 3; }
    const mesh = new THREE.Mesh(geometry, material); mesh.name = "khán giả xa"; mesh.receiveShadow = true; return mesh;
  }
}
