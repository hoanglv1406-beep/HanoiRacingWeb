import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import type { CarSpec } from "./carSpec";
import type { Pose } from "./vehicle";

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);
const ROLL_OVER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
/** Vô lăng quay nhiều hơn bánh xe. */
const STEER_RATIO = 7;
const MAX_LEAN = 0.09;

const hub = new THREE.Vector3(), turn = new THREE.Quaternion(), roll = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);

/** Ma trận của bánh thứ `i` (hoặc má phanh nếu không `spins`) so với gốc xe. */
export function placeWheel(out: THREE.Matrix4, i: number, pose: Pose, spec: CarSpec, rest: readonly number[], local: THREE.Matrix4, spins: boolean): THREE.Matrix4 {
  const left = i % 2 === 0, front = i < 2;
  hub.set(left ? spec.halfTrack : -spec.halfTrack, spec.wheelRadius + rest[i]! - pose.lengths[i]!, front ? spec.frontAxle : -spec.rearAxle);
  turn.setFromAxisAngle(Y, front ? pose.steer : 0);
  // Bên phải là bên trái xoay nửa vòng. Má phanh xoay quanh trục dọc xe để vẫn nằm phía sau bánh.
  if (!left) turn.multiply(spins ? HALF_TURN : ROLL_OVER);
  if (spins) turn.multiply(roll.setFromAxisAngle(X, left ? pose.spins[i]! : -pose.spins[i]!));
  return out.compose(hub, turn, ONE).multiply(local);
}

/** Độ nghiêng của thân so với bốn bánh, nhân lên cho dễ thấy. */
export function leanBody(out: THREE.Euler, pose: Pose, spec: CarSpec, rest: readonly number[]): THREE.Euler {
  const [fl, fr, rl, rr] = pose.lengths as [number, number, number, number], limit = (v: number) => THREE.MathUtils.clamp(v, -MAX_LEAN, MAX_LEAN), base = 2 * (spec.frontAxle + spec.rearAxle);
  const lean = (fl + rl - fr - rr) / (4 * spec.halfTrack), dive = (rl + rr - fl - fr) / base, level = (rest[2]! + rest[3]! - rest[0]! - rest[1]!) / base;
  return out.set(limit((dive - level) * (spec.pitchGain - 1)), 0, limit(lean * (spec.rollGain - 1)));
}

/** Một mảnh lưới của xe, để dựng cả đội xe bằng InstancedMesh. `local` so với thân xe, hoặc so với trục bánh nếu là bánh hay má phanh. */
export interface CarPart { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; local: THREE.Matrix4; on: "body" | "wheel" | "caliper" }

function canvasTexture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): { texture: THREE.CanvasTexture; g: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext("2d")!;
  draw(g);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, g };
}

/** Bầu trời và phố giản lược để sơn, kính có cái phản chiếu. GĐ4 sẽ thay bằng HDRI. */
function createEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const { texture } = canvasTexture(4, 256, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 256);
    for (const [stop, color] of [[0, "#4f7bab"], [0.35, "#86a7c4"], [0.5, "#c3cdd2"], [0.505, "#5c5b56"], [1, "#363634"]] as const) sky.addColorStop(stop, color);
    g.fillStyle = sky; g.fillRect(0, 0, 4, 256);
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 32), new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(30, 27, 22) }));
  sun.position.set(-0.55, 1, 0.45).normalize().multiplyScalar(44);
  scene.add(sun);
  // Hai dãy nhà hai bên đường.
  for (let i = 0; i < 14; i += 1) {
    const height = 5 + (i * 7) % 6, house = new THREE.Mesh(new THREE.BoxGeometry(5, height, 5), new THREE.MeshBasicMaterial({ color: ["#a89a80", "#8b7f6c", "#b5ab98", "#7d827f"][i % 4]! }));
    house.position.set(i % 2 ? 24 : -24, height / 2 - 2, (i - 6.5) * 5.5);
    scene.add(house);
  }
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture: environment } = generator.fromScene(scene, 0.01, 0.1, 100);
  generator.dispose();
  scene.traverse((node) => { if (node instanceof THREE.Mesh) { node.geometry.dispose(); (node.material as THREE.Material).dispose(); } });
  texture.dispose();
  return environment;
}

/** Hình của xe: thân, bốn bánh quay và nhún, vô lăng, đồng hồ, đèn phanh, bóng dưới gầm. */
export class CarView {
  /** Đi theo thân xe vật lý. */
  readonly root = new THREE.Group();
  /** Thân xe, nghiêng thêm để dễ cảm nhận. Camera trong xe gắn vào đây. */
  readonly body = new THREE.Group();
  /** Mỗi cụm (bánh, má phanh) có nhiều vật liệu nhưng chung một bộ ma trận, chỉ tải lên GPU một lần mỗi khung hình. */
  private readonly instanced: { matrices: THREE.InstancedBufferAttribute; local: THREE.Matrix4; spins: boolean }[] = [];
  private readonly steering: THREE.Object3D;
  private readonly steerRest = new THREE.Quaternion();
  /** Bóng mờ dưới gầm. Nằm trên mặt đường chứ không gắn vào thân, nên xe nhún hay nảy thì bóng vẫn ở dưới đất. */
  readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly brakeLight: THREE.MeshStandardMaterial;
  private readonly reverseLight: THREE.MeshStandardMaterial;
  private readonly ground = { y: 0, pitch: 0, roll: 0, fresh: true };
  private readonly dash: { texture: THREE.CanvasTexture; g: CanvasRenderingContext2D };
  private dashText = "";
  private dashAge = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly hub = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);

  private static environment: THREE.Texture | null = null;

  static async load(url: string, basisPath: string, renderer: THREE.WebGLRenderer, spec: CarSpec): Promise<CarView> {
    const textures = new KTX2Loader().setTranscoderPath(basisPath).detectSupport(renderer);
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(textures).loadAsync(url);
    textures.dispose(); // chỉ tắt các luồng giải mã
    // Chỉ xe dùng ảnh phản chiếu này, không để nó ám màu lên map.
    const envMap = CarView.environment ??= createEnvironment(renderer);
    scene.traverse((node) => { if (node instanceof THREE.Mesh) (node.material as THREE.MeshStandardMaterial).envMap = envMap; });
    return new CarView(scene, spec);
  }

  private constructor(scene: THREE.Group, spec: CarSpec) {
    scene.updateMatrixWorld(true);
    const part = (name: string) => {
      const node = scene.getObjectByName(name);
      if (!node) throw new Error(`Mô hình xe thiếu phần "${name}"`);
      return node;
    };
    this.steering = part("steer");
    this.steerRest.copy(this.steering.quaternion);
    // Một vật liệu mà lúc vẽ thường lúc vẽ instancing thì three.js phải tính lại chương trình shader mỗi lần đổi, tức là nhiều lần mỗi khung hình.
    const twins = new Map<THREE.Material, THREE.Material>(), twin = (material: THREE.Material) => { let own = twins.get(material); if (!own) twins.set(material, own = material.clone()); return own; };
    for (const name of ["wheel", "caliper"]) {
      // Chỉ xe thể thao có má phanh rời.
      scene.getObjectByName(name)?.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        const mesh = new THREE.InstancedMesh(node.geometry as THREE.BufferGeometry, twin(node.material as THREE.Material), 4), spins = name === "wheel";
        let shared = this.instanced.find((it) => it.spins === spins && it.local.equals(node.matrixWorld));
        if (!shared) {
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          this.instanced.push(shared = { matrices: mesh.instanceMatrix, local: node.matrixWorld.clone(), spins });
        }
        mesh.instanceMatrix = shared.matrices;
        mesh.frustumCulled = false;
        this.root.add(mesh);
      });
    }
    this.body.add(part("body"), part("glass"), this.steering);

    const materials = new Map<string, THREE.MeshStandardMaterial>();
    this.body.traverse((node) => { if (node instanceof THREE.Mesh) { const m = node.material as THREE.MeshStandardMaterial; materials.set(m.name, m); } });
    const need = (name: string) => { const m = materials.get(name); if (!m) throw new Error(`Mô hình xe thiếu vật liệu "${name}"`); return m; };
    this.brakeLight = need("Brakelight");
    this.brakeLight.emissive.set("#ff1408");
    this.reverseLight = need("Reverselight");
    this.reverseLight.emissive.set("#f4f6ff");
    this.dash = canvasTexture(1024, 256, () => undefined);
    this.dash.texture.flipY = false;
    need("Dashboard").emissiveMap?.dispose();
    Object.assign(need("Dashboard"), { emissiveMap: this.dash.texture, emissive: new THREE.Color("#ffb066"), emissiveIntensity: 1.1 });
    // Kính trong suốt hai mặt: không bật forceSinglePass thì three.js vẽ hai lượt và dựng lại shader ở mỗi lượt.
    Object.assign(need("Glass"), { depthWrite: false, forceSinglePass: true });

    // Tấm bóng rộng hơn xe 40 cm mỗi bên, 100 điểm ảnh một mét: khối tối dưới gầm và bốn vết đậm sát chân bánh.
    const { shape: { halfWidth, nose, tail }, halfTrack, frontAxle, rearAxle } = spec, middle = (nose - tail) / 2;
    const wide = Math.round(halfWidth * 200 + 80), long = Math.round((nose + tail) * 100 + 130);
    const { texture } = canvasTexture(wide, long, (g) => {
      const at = (x: number, z: number): [number, number] => [wide / 2 - x * 100, long / 2 - (z - middle) * 100];
      g.filter = "blur(16px)"; g.fillStyle = "rgb(0 0 0 / 0.72)";
      g.beginPath(); g.roundRect(...at(halfWidth - 0.07, nose - 0.08), halfWidth * 200 - 14, (nose + tail) * 100 - 16, 40); g.fill();
      g.filter = "blur(7px)"; g.fillStyle = "rgb(0 0 0 / 0.8)";
      for (const [x, z] of [[halfTrack, frontAxle], [-halfTrack, frontAxle], [halfTrack, -rearAxle], [-halfTrack, -rearAxle]] as const) { const [px, py] = at(x, z); g.beginPath(); g.ellipse(px, py, 17, 30, 0, 0, Math.PI * 2); g.fill(); }
    });
    // Không dùng bản thu nhỏ: ở xa nó làm bóng nhòe ra tận mép thành một hình chữ nhật.
    texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter;
    // Mặt phẳng nhìn lên, mép trên của ảnh là phía mũi xe (+z) và bên trái ảnh là bên trái xe (+x).
    const plane = new THREE.PlaneGeometry(wide / 100, long / 100).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, middle);
    this.shadow = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
    this.shadow.renderOrder = -1;
    this.root.add(this.body);
  }

  /**
   * Bản bóng mờ của xe này, dùng chung lưới nên gần như không tốn thêm bộ nhớ. Bánh đứng yên.
   * Vật liệu hở một nửa số điểm mẫu khử răng cưa thay vì trộn màu, nên không lộ ruột xe và không cần sắp thứ tự vẽ.
   */
  createGhost(spec: CarSpec): THREE.Group {
    const ghost = new THREE.Group(), material = new THREE.MeshLambertMaterial({ color: "#8fd0ff", emissive: "#2f6fa8", alphaToCoverage: true, opacity: 0.45 });
    this.body.updateMatrixWorld(true);
    const inverse = this.body.matrixWorld.clone().invert();
    this.body.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || (node.material as THREE.Material).transparent) return;
      const mesh = new THREE.Mesh(node.geometry as THREE.BufferGeometry, material);
      mesh.applyMatrix4(this.matrix.multiplyMatrices(inverse, node.matrixWorld)); ghost.add(mesh);
    });
    const wheels = this.instanced.filter(({ spins }) => spins), rolling = material.clone();
    for (const child of this.root.children) {
      if (!(child instanceof THREE.InstancedMesh)) continue;
      const part = wheels.find(({ matrices }) => matrices === child.instanceMatrix);
      if (!part) continue;
      const mesh = new THREE.InstancedMesh(child.geometry as THREE.BufferGeometry, rolling, 4);
      for (let i = 0; i < 4; i += 1) {
        const left = i % 2 === 0;
        this.hub.set(left ? spec.halfTrack : -spec.halfTrack, spec.wheelRadius, i < 2 ? spec.frontAxle : -spec.rearAxle);
        mesh.setMatrixAt(i, this.matrix.compose(this.hub, left ? this.turn.identity() : this.turn.copy(HALF_TURN), this.one).multiply(part.local));
      }
      mesh.frustumCulled = false; ghost.add(mesh);
    }
    return ghost;
  }

  /** Mọi mảnh lưới của xe, dùng chung bộ nhớ với xe này. */
  parts(): CarPart[] {
    const list: CarPart[] = [];
    this.body.updateMatrixWorld(true);
    const inverse = this.body.matrixWorld.clone().invert();
    this.body.traverse((node) => { if (node instanceof THREE.Mesh) list.push({ geometry: node.geometry as THREE.BufferGeometry, material: node.material as THREE.MeshStandardMaterial, local: inverse.clone().multiply(node.matrixWorld), on: "body" }); });
    for (const child of this.root.children) {
      const part = child instanceof THREE.InstancedMesh ? this.instanced.find(({ matrices }) => matrices === child.instanceMatrix) : undefined;
      if (part) list.push({ geometry: (child as THREE.InstancedMesh).geometry, material: (child as THREE.InstancedMesh).material as THREE.MeshStandardMaterial, local: part.local, on: part.spins ? "wheel" : "caliper" });
    }
    return list;
  }

  /** Hiện hoặc ẩn cả xe lẫn bóng, dùng khi đổi xe. */
  set visible(on: boolean) { this.root.visible = on; this.shadow.visible = on; }

  /** Xe vừa bị đặt sang chỗ khác: bóng theo ngay, không trượt dần tới. */
  snap(): void { this.ground.fresh = true; }

  /** Đặt bóng lên mặt đường, dựa vào chỗ bốn bánh chạm đất lần gần nhất. */
  private placeShadow(dt: number, pose: Pose, spec: CarSpec, points: readonly THREE.Vector3[]): void {
    const { ground, shadow } = this, [fl, fr, rl, rr] = points.map((p) => p.y) as [number, number, number, number], ease = ground.fresh ? 1 : 1 - Math.exp(-dt * 25);
    ground.fresh = false;
    ground.y += ((fl + fr + rl + rr) / 4 - ground.y) * ease;
    ground.pitch += (Math.atan2(rl + rr - fl - fr, 2 * (spec.frontAxle + spec.rearAxle)) - ground.pitch) * ease;
    ground.roll += (Math.atan2(fl + rl - fr - rr, 4 * spec.halfTrack) - ground.roll) * ease;
    const forward = this.hub.set(0, 0, 1).applyQuaternion(pose.rotation), heading = Math.atan2(forward.x, forward.z);
    // Xe rời đất càng cao thì bóng càng nhạt.
    shadow.material.opacity = THREE.MathUtils.clamp(1 - (pose.position.y - ground.y) * 1.6, 0.25, 1);
    shadow.position.set(pose.position.x, ground.y + 0.02, pose.position.z);
    shadow.rotation.set(ground.pitch, heading, ground.roll, "YXZ");
  }

  update(dt: number, points: readonly THREE.Vector3[], pose: Pose, spec: CarSpec, rest: readonly number[], state: { braking: boolean; /** Camera đang ở trong xe nên thấy đồng hồ. */ inside: boolean; kmh: number; rpm: number; gear: string }): void {
    this.root.position.copy(pose.position);
    this.root.quaternion.copy(pose.rotation);
    this.placeShadow(dt, pose, spec, points);

    leanBody(this.body.rotation, pose, spec, rest);

    for (const { matrices, local, spins } of this.instanced) {
      for (let i = 0; i < 4; i += 1) placeWheel(this.matrix, i, pose, spec, rest, local, spins).toArray(matrices.array, i * 16);
      matrices.needsUpdate = true;
    }
    this.steering.quaternion.copy(this.steerRest).multiply(this.turn.setFromAxisAngle(Y, pose.steer * STEER_RATIO));
    this.brakeLight.emissiveIntensity = state.braking ? 9 : 0.45;
    this.reverseLight.emissiveIntensity = state.gear === "R" ? 5 : 0.06;
    // Mỗi lần vẽ đồng hồ là một lần tải ảnh lên GPU: chỉ vẽ khi nhìn thấy, tối đa 20 lần mỗi giây.
    this.dashAge += dt;
    if (state.inside && this.dashAge > 0.05) { this.dashAge = 0; this.drawDash(state.kmh, state.rpm / spec.redline, state.gear); }
  }

  private drawDash(kmh: number, revs: number, gear: string): void {
    const bars = Math.round(Math.min(revs, 1) * 24), text = `${Math.round(Math.abs(kmh))}|${gear}|${bars}`;
    if (text === this.dashText) return;
    this.dashText = text;
    const { g, texture } = this.dash, { width: w, height: h } = g.canvas;
    g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 24; i += 1) {
      g.fillStyle = i < bars ? (i > 20 ? "#ff5030" : "#fff") : "#2a2a2a";
      g.fillRect(212 + i * 25, 26, 19, 34);
    }
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.font = "600 150px system-ui, sans-serif"; g.fillText(text.split("|")[0]!, 512, 212);
    g.font = "500 30px system-ui, sans-serif"; g.fillText("km/h", 512, 246);
    g.font = "600 104px system-ui, sans-serif"; g.fillText(gear, 760, 200);
    texture.needsUpdate = true;
  }
}
