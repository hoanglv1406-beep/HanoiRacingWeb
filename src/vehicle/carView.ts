import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import type { CarSpec } from "./sportCar";
import type { Pose } from "./vehicle";

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);
const ROLL_OVER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
/** Vô lăng quay nhiều hơn bánh xe. */
const STEER_RATIO = 7;
const MAX_LEAN = 0.09;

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
  private readonly instanced: { mesh: THREE.InstancedMesh; local: THREE.Matrix4; spins: boolean }[] = [];
  private readonly steering: THREE.Object3D;
  private readonly steerRest = new THREE.Quaternion();
  private readonly brakeLight: THREE.MeshStandardMaterial;
  private readonly dash: { texture: THREE.CanvasTexture; g: CanvasRenderingContext2D };
  private dashText = "";
  private readonly matrix = new THREE.Matrix4();
  private readonly hub = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly roll = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);

  static async load(url: string, basisPath: string, renderer: THREE.WebGLRenderer): Promise<CarView> {
    const textures = new KTX2Loader().setTranscoderPath(basisPath).detectSupport(renderer);
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(textures).loadAsync(url);
    textures.dispose(); // chỉ tắt các luồng giải mã
    // Chỉ xe dùng ảnh phản chiếu này, không để nó ám màu lên map.
    const envMap = createEnvironment(renderer);
    scene.traverse((node) => { if (node instanceof THREE.Mesh) (node.material as THREE.MeshStandardMaterial).envMap = envMap; });
    return new CarView(scene);
  }

  private constructor(scene: THREE.Group) {
    scene.updateMatrixWorld(true);
    const part = (name: string) => {
      const node = scene.getObjectByName(name);
      if (!node) throw new Error(`Mô hình xe thiếu phần "${name}"`);
      return node;
    };
    this.steering = part("steer");
    this.steerRest.copy(this.steering.quaternion);
    for (const name of ["wheel", "caliper"]) {
      part(name).traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        const mesh = new THREE.InstancedMesh(node.geometry as THREE.BufferGeometry, node.material as THREE.Material, 4);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        this.instanced.push({ mesh, local: node.matrixWorld.clone(), spins: name === "wheel" });
        this.root.add(mesh);
      });
    }
    this.body.add(part("body"), part("glass"), this.steering);

    const materials = new Map<string, THREE.MeshStandardMaterial>();
    this.body.traverse((node) => { if (node instanceof THREE.Mesh) { const m = node.material as THREE.MeshStandardMaterial; materials.set(m.name, m); } });
    const need = (name: string) => { const m = materials.get(name); if (!m) throw new Error(`Mô hình xe thiếu vật liệu "${name}"`); return m; };
    this.brakeLight = need("Brakelight");
    this.dash = canvasTexture(1024, 256, () => undefined);
    this.dash.texture.flipY = false;
    need("Dashboard").emissiveMap?.dispose();
    Object.assign(need("Dashboard"), { emissiveMap: this.dash.texture, emissive: new THREE.Color("#ffb066"), emissiveIntensity: 1.1 });
    need("Glass").depthWrite = false;

    const { texture } = canvasTexture(128, 256, (g) => {
      g.filter = "blur(11px)"; g.fillStyle = "rgb(0 0 0 / 0.78)";
      g.beginPath(); g.roundRect(24, 24, 80, 208, 20); g.fill();
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 5.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    shadow.position.set(0, 0.035, 0.22);
    shadow.renderOrder = -1;
    this.root.add(this.body, shadow);
  }

  update(pose: Pose, spec: CarSpec, rest: readonly number[], state: { braking: boolean; kmh: number; rpm: number; gear: string }): void {
    this.root.position.copy(pose.position);
    this.root.quaternion.copy(pose.rotation);

    // Độ nghiêng của thân so với bốn bánh, nhân lên cho dễ thấy.
    const [fl, fr, rl, rr] = pose.lengths as [number, number, number, number];
    const limit = (v: number) => THREE.MathUtils.clamp(v, -MAX_LEAN, MAX_LEAN);
    const lean = (fl + rl - fr - rr) / (4 * spec.halfTrack), dive = (rl + rr - fl - fr) / (2 * (spec.frontAxle + spec.rearAxle));
    const level = (rest[2]! + rest[3]! - rest[0]! - rest[1]!) / (2 * (spec.frontAxle + spec.rearAxle));
    this.body.rotation.set(limit((dive - level) * (spec.pitchGain - 1)), 0, limit(lean * (spec.rollGain - 1)));

    for (const { mesh, local, spins } of this.instanced) {
      for (let i = 0; i < 4; i += 1) {
        const left = i % 2 === 0, front = i < 2;
        this.hub.set(left ? spec.halfTrack : -spec.halfTrack, spec.wheelRadius + rest[i]! - pose.lengths[i]!, front ? spec.frontAxle : -spec.rearAxle);
        this.turn.setFromAxisAngle(Y, front ? pose.steer : 0);
        // Bên phải là bên trái xoay nửa vòng. Má phanh xoay quanh trục dọc xe để vẫn nằm phía sau bánh.
        if (!left) this.turn.multiply(spins ? HALF_TURN : ROLL_OVER);
        if (spins) this.turn.multiply(this.roll.setFromAxisAngle(X, left ? pose.spins[i]! : -pose.spins[i]!));
        mesh.setMatrixAt(i, this.matrix.compose(this.hub, this.turn, this.one).multiply(local));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.steering.quaternion.copy(this.steerRest).multiply(this.turn.setFromAxisAngle(Y, pose.steer * STEER_RATIO));
    this.brakeLight.emissiveIntensity = state.braking ? 6 : 0.7;
    this.drawDash(state.kmh, state.rpm / spec.redline, state.gear);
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
