import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { type Manifest, tileDistance } from "./mapData";

const LOAD_RADIUS = 700;
/** Xa hơn bán kính tải để đi qua lại ranh giới không tải đi tải lại. */
const KEEP_RADIUS = 850;
const PARALLEL = 4;

export type SurfaceName = "road" | "sidewalk" | "ground" | "water" | "bridge" | "marking" | "building" | "landmark";

function createMaterials(): Record<SurfaceName, THREE.Material> {
  const plain = (options: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...options });
  return {
    road: plain(), sidewalk: plain(), ground: plain(), water: plain(), bridge: plain(), building: plain(), landmark: plain(),
    // Vạch sơn nổi 2 cm: kéo về phía camera để nhìn xa không bị nhấp nháy với mặt đường.
    marking: plain({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
}

/** Giữ các ô gần camera trong bộ nhớ, giải phóng ô xa. */
export class TileStreamer {
  readonly group = new THREE.Group();
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private readonly materials = createMaterials();
  private readonly loaded = new Map<string, THREE.Object3D>();
  private readonly pending = new Set<string>();
  private wanted = new Set<string>();

  constructor(private readonly manifest: Manifest, private readonly base: string) {}

  /** Công trình chính luôn hiện, dù ở xa. */
  async loadLandmarks(): Promise<void> {
    this.group.add(await this.fetch("landmarks.glb"));
  }

  get idle(): boolean {
    return this.pending.size === 0 && [...this.wanted].every((file) => this.loaded.has(file));
  }

  get count(): number {
    return this.loaded.size;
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
    near.sort((a, b) => a.distance - b.distance);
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
      this.loaded.set(file, object);
      this.group.add(object);
    } catch (error) {
      console.error(`Không tải được ô ${file}`, error);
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
