import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GROUND_MESHES, type GroundMesh } from "./colliders";
import { MIRRORED, WET_MIRRORED } from "./lake";
import { type Manifest, tileDistance } from "./mapData";
import type { SurfaceName } from "./surfaces";

const LOAD_RADIUS = 700;
/** Xa hơn bán kính tải để đi qua lại ranh giới không tải đi tải lại. */
const KEEP_RADIUS = 850;
const PARALLEL = 4;
/** Vạch kẻ rộng 10 đến 15 cm: xa hơn chừng này mét thì nhỏ hơn một điểm ảnh, bỏ đi đỡ khoảng 10 lượt vẽ. */
const MARKING_RADIUS = 260;
/** Cách mép công trình chừng này mét thì đổi sang bản đơn giản. */
const MONUMENT_NEAR = 130;

/** Những lưới đổ bóng. Mặt đường, vỉa hè thấp nên bóng của chúng không ai thấy. */
const CASTERS: ReadonlySet<string> = new Set(["building", "bridge", "kit"]);

/** Giữ các ô gần camera trong bộ nhớ, giải phóng ô xa. */
export class TileStreamer {
  readonly group = new THREE.Group();
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private readonly loaded = new Map<string, THREE.Object3D>();
  private readonly pending = new Set<string>();
  private wanted = new Set<string>();
  /** Số lần tải hỏng liên tiếp, và lúc được thử lại. */
  trouble = 0; private retryAt = 0;

  constructor(private readonly manifest: Manifest, private readonly base: string, private readonly materials: Record<SurfaceName, THREE.Material>) {}

  /** Một tam giác suy biến cho mỗi vật liệu, để shader dịch xong trong lúc tải. Thiếu bước này, ô đầu tiên có cầu làm khựng 0,2 giây giữa cuộc đua. */
  warmUp(): THREE.Object3D {
    const geometry = new THREE.BufferGeometry(), rig = new THREE.Group();
    for (const [name, size] of [["position", 3], ["normal", 3], ["color", 4]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
    for (const material of Object.values(this.materials)) { const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; mesh.receiveShadow = true; rig.add(mesh); }
    return rig;
  }

  /** Công trình riêng luôn hiện, dù ở xa; mỗi cái có bản `_gan` và `_xa` (tools/map/monuments.py). Khối va chạm của chúng nằm trong colliders.json. */
  async loadMonuments(): Promise<void> {
    const { scene } = await this.loader.loadAsync(`${this.base}monuments.glb`), parts = new Map<string, THREE.Mesh>();
    scene.traverse((node) => { if (node instanceof THREE.Mesh) parts.set(node.name, node); });
    for (const [name, near] of parts) {
      if (!name.endsWith("_gan")) continue;
      const lod = new THREE.LOD(), far = parts.get(name.replace("_gan", "_xa"))!; near.geometry.computeBoundingSphere();
      const { center, radius } = near.geometry.boundingSphere!; lod.position.copy(center).applyMatrix4(near.matrixWorld);
      for (const [mesh, distance] of [[near, 0], [far, MONUMENT_NEAR + radius]] as const) { (mesh.material as THREE.Material).dispose(); mesh.material = this.materials.kit; mesh.castShadow = mesh.receiveShadow = true; mesh.position.sub(lod.position); mesh.layers.enable(MIRRORED); lod.addLevel(mesh, distance, 0.06); }
      lod.layers.enable(MIRRORED); this.group.add(lod);
    }
  }

  get idle(): boolean {
    return this.pending.size === 0 && [...this.wanted].every((file) => this.loaded.has(file));
  }

  get count(): number {
    return this.loaded.size;
  }

  /** Tam giác mặt đất của một ô để làm va chạm, null nếu ô chưa tải xong. */
  ground(file: string): GroundMesh | null {
    const tile = this.loaded.get(file);
    if (!tile) return null;
    const meshes: THREE.Mesh<THREE.BufferGeometry>[] = [];
    tile.traverse((node) => { if (node instanceof THREE.Mesh && GROUND_MESHES.has(node.name)) meshes.push(node); });
    const vertices = new Float32Array(meshes.reduce((sum, { geometry }) => sum + geometry.getAttribute("position").count * 3, 0));
    const indices = new Uint32Array(meshes.reduce((sum, { geometry }) => sum + geometry.index!.count, 0));
    const point = new THREE.Vector3();
    let v = 0, k = 0;
    for (const { geometry, matrixWorld } of meshes) {
      const position = geometry.getAttribute("position"), base = v / 3;
      for (let i = 0; i < position.count; i += 1, v += 3) point.fromBufferAttribute(position, i).applyMatrix4(matrixWorld).toArray(vertices, v);
      for (let i = 0; i < geometry.index!.count; i += 1, k += 1) indices[k] = base + geometry.index!.getX(i);
    }
    return { vertices, indices };
  }

  update(x: number, z: number, extra = 0): void {
    const { tiles, tileSize } = this.manifest;
    const near = tiles.map((tile) => ({ file: tile.file, distance: tileDistance(tile, tileSize, x, z) - extra }));
    this.wanted = new Set(near.filter((t) => t.distance < LOAD_RADIUS).map((t) => t.file));
    const keep = new Set(near.filter((t) => t.distance < KEEP_RADIUS).map((t) => t.file));
    for (const [file, object] of this.loaded) {
      if (keep.has(file)) continue;
      this.release(object);
      this.loaded.delete(file);
    }
    for (const { file, distance } of near) this.loaded.get(file)?.traverse((node) => { if (node.name === "marking") node.visible = distance < MARKING_RADIUS; });
    near.sort((a, b) => a.distance - b.distance);
    if (performance.now() < this.retryAt) return;
    for (const { file, distance } of near) {
      if (distance >= LOAD_RADIUS || this.pending.size >= PARALLEL) break;
      if (!this.loaded.has(file) && !this.pending.has(file)) void this.load(file);
    }
  }

  private async load(file: string): Promise<void> {
    this.pending.add(file);
    try {
      const object = await this.fetch(file);
      // Trong lúc tải, camera có thể đã đi mất.
      if (!this.wanted.has(file)) { this.release(object); return; }
      this.loaded.set(file, object); this.trouble = 0;
      this.group.add(object);
    } catch (error) {
      console.error(`Không tải được ô ${file}`, error); this.trouble += 1; this.retryAt = performance.now() + 1500;
    } finally {
      this.pending.delete(file);
    }
  }

  private async fetch(file: string): Promise<THREE.Object3D> {
    const { scene } = await this.loader.loadAsync(`${this.base}tiles/${file}`);
    scene.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      (node.material as THREE.Material).dispose();
      node.material = this.materials[node.name as SurfaceName] ?? this.materials.ground;
      node.castShadow = CASTERS.has(node.name); node.receiveShadow = true; if (node.name === "building") node.layers.enable(WET_MIRRORED);
    });
    scene.updateMatrixWorld(true);
    scene.traverse((node) => { node.matrixAutoUpdate = false; });
    return scene;
  }

  private release(object: THREE.Object3D): void {
    object.removeFromParent();
    object.traverse((node) => { if (node instanceof THREE.Mesh) node.geometry.dispose(); });
  }
}
