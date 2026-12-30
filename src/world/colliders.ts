import RAPIER from "@dimforge/rapier3d-compat";
import { tileDistance, type TileInfo } from "./mapData";

/** Nhóm va chạm: 16 bit cao là "mình thuộc nhóm nào", 16 bit thấp là "va với nhóm nào". */
const GROUND = 1, SOLID = 2, CAR = 4, INVISIBLE = 8, BUMPER = 16;
const groups = (member: number, filter: number) => (member << 16) | filter;
export const GROUND_GROUPS = groups(GROUND, CAR);
export const SOLID_GROUPS = groups(SOLID, CAR);
export const INVISIBLE_GROUPS = groups(INVISIBLE, CAR);
export const CAR_GROUPS = groups(CAR, GROUND | SOLID | INVISIBLE);
/** Xe chỉ va với xe khác bằng khối này, xem `Vehicle`. */
export const BUMPER_GROUPS = groups(BUMPER, BUMPER);
/** Tia bánh xe chỉ dò mặt đất, tia camera chỉ dò nhà (tường vô hình thì nhìn xuyên qua). */
export const WHEEL_RAY = groups(CAR, GROUND);
export const CAMERA_RAY = groups(CAR, SOLID);

/** Khối nhà và tường vô hình do tools/map/colliders.py lập, theo ô "tx,tz". */
export type ColliderFile = Record<string, {
  /** [cao thấp nhất, cao nhất, x1, z1, x2, z2, ...] của một khối lồi. */
  hulls: number[][];
  /** [x1, z1, x2, z2, cao thấp nhất, cao nhất]. */
  walls: number[][];
  /** Thân cây lớn, cột đèn: [x, z, bán kính, đáy, đỉnh]. Camera nhìn xuyên qua, không giật lại vì một thân cây. */
  posts?: number[][];
}>;
/** Tam giác mặt đất của một ô, tọa độ game. */
export interface GroundMesh { vertices: Float32Array; indices: Uint32Array }

/** Lưới nào trong GLB là mặt đất đi được. Vạch sơn chỉ để nhìn, mặt nước đã có tường chắn. */
export const GROUND_MESHES = new Set(["road", "sidewalk", "ground", "bridge"]);

const LOAD_RADIUS = 150;
const KEEP_RADIUS = 200;
/** Xe cách ô gần hơn mức này mà ô chưa có va chạm thì phải đứng chờ. */
const NEED_RADIUS = 20;
const WALL_THICKNESS = 1;
/** Mặt đất một ô được chia thành CHUNKS x CHUNKS mảnh. Dựng cả ô một lần mất 20 đến 28 ms, thấy khựng rõ. */
const CHUNKS = 6;
/** Mỗi bước vật lý chỉ làm chừng này việc: một khối nhà hoặc tường là 1, một mảnh mặt đất là 12. Xe đang phải đứng chờ thì làm gấp mười. */
const WORK_PER_STEP = 24, CHUNK_WORK = 12, RUSH = 10;

/** Chia tam giác thành các mảnh vuông theo tâm tam giác, mỗi mảnh có bảng đỉnh riêng. */
export function splitGround({ vertices, indices }: GroundMesh, tile: Pick<TileInfo, "x" | "z">, size: number): GroundMesh[] {
  const cell = size / CHUNKS, lists: number[][] = Array.from({ length: CHUNKS * CHUNKS }, () => []);
  const slot = (value: number) => Math.min(Math.max(Math.floor(value / cell), 0), CHUNKS - 1);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3];
    const x = (vertices[a]! + vertices[b]! + vertices[c]!) / 3 - tile.x * size, z = (vertices[a + 2]! + vertices[b + 2]! + vertices[c + 2]!) / 3 - tile.z * size;
    lists[slot(z) * CHUNKS + slot(x)]!.push(indices[i]!, indices[i + 1]!, indices[i + 2]!);
  }
  return lists.filter((list) => list.length > 0).map((list) => {
    const seen = new Map<number, number>(), points: number[] = [];
    const chunk = new Uint32Array(list.map((index) => {
      let at = seen.get(index);
      if (at === undefined) { at = seen.size; seen.set(index, at); points.push(vertices[index * 3]!, vertices[index * 3 + 1]!, vertices[index * 3 + 2]!); }
      return at;
    }));
    return { vertices: new Float32Array(points), indices: chunk };
  });
}

/** Chỉ giữ va chạm của các ô quanh xe. */
export class ColliderStreamer {
  private readonly loaded = new Map<string, RAPIER.Collider[]>();
  /** Các ô luôn phải có, dù xe người chơi ở xa: xe AI chạy khắp vòng đua. */
  private pinned: readonly TileInfo[] = [];
  /** Ô đang dựng dở và các khối còn lại của nó. */
  private building: { file: string; list: RAPIER.Collider[]; rest: { work: number; make: () => void }[] } | null = null;

  constructor(
    private readonly world: RAPIER.World, private readonly tiles: TileInfo[], private readonly size: number,
    private readonly solids: ColliderFile, private readonly ground: (file: string) => GroundMesh | null,
  ) {}

  get count(): number { return this.loaded.size; }
  get colliders(): number { return [...this.loaded.values()].reduce((sum, list) => sum + list.length, 0); }

  /** Giữ các ô sát những điểm này. Danh sách rỗng là thôi giữ. */
  pin(points: readonly { x: number; z: number }[]): void { this.pinned = this.tiles.filter((tile) => points.some(({ x, z }) => tileDistance(tile, this.size, x, z) <= NEED_RADIUS)); }
  get pinnedReady(): boolean { return this.pinned.every(({ file }) => this.loaded.has(file)); }

  /** Mọi ô chứa hoặc sát vị trí này đã có va chạm chưa. Chưa có thì phải giữ xe đứng yên. */
  ready(x: number, z: number): boolean {
    return this.tiles.every((tile) => tileDistance(tile, this.size, x, z) > NEED_RADIUS || this.loaded.has(tile.file));
  }

  /** Gọi mỗi bước vật lý. Dựng dần từng ô, ô gần nhất trước. */
  update(x: number, z: number): void {
    if (this.building) {
      const { rest } = this.building;
      for (let left = this.ready(x, z) && this.pinnedReady ? WORK_PER_STEP : WORK_PER_STEP * RUSH; left > 0 && rest.length > 0;) { const job = rest.pop()!; job.make(); left -= job.work; }
      if (rest.length > 0) return;
      this.loaded.set(this.building.file, this.building.list);
      this.building = null;
    }
    let next: TileInfo | null = null, nearest = LOAD_RADIUS;
    for (const tile of this.tiles) {
      const far = tileDistance(tile, this.size, x, z), distance = far >= LOAD_RADIUS && this.pinned.includes(tile) ? LOAD_RADIUS - 1 : far, list = this.loaded.get(tile.file);
      if (list) {
        if (distance <= KEEP_RADIUS) continue;
        for (const collider of list) this.world.removeCollider(collider, false);
        this.loaded.delete(tile.file);
      } else if (distance < nearest) { nearest = distance; next = tile; }
    }
    if (next) this.load(next);
  }

  private load(tile: TileInfo): void {
    const mesh = this.ground(tile.file);
    if (!mesh) return; // ô chưa tải xong, thử lại ở bước sau
    const { ColliderDesc, TriMeshFlags } = RAPIER, list: RAPIER.Collider[] = [], rest: { work: number; make: () => void }[] = [];
    const add = (desc: RAPIER.ColliderDesc | null, group: number, friction: number) => {
      if (desc) list.push(this.world.createCollider(desc.setCollisionGroups(group).setFriction(friction).setRestitution(0).setRestitutionCombineRule(group === GROUND_GROUPS ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average)));
    };
    const later = (make: () => void, work = 1) => { rest.push({ work, make }); };
    const solid = this.solids[`${tile.x},${tile.z}`];
    for (const [low, high, ...ring] of solid?.hulls ?? []) later(() => {
      const points = new Float32Array(ring.length * 3);
      for (let i = 0; i < ring.length; i += 2) {
        points.set([ring[i]!, low!, ring[i + 1]!, ring[i]!, high!, ring[i + 1]!], i * 3);
      }
      add(ColliderDesc.convexHull(points), SOLID_GROUPS, 0.15);
    });
    for (const [ax, az, bx, bz, low, high] of solid?.walls ?? []) later(() => {
      const dx = bx! - ax!, dz = bz! - az!, half = Math.atan2(-dz, dx) / 2;
      add(ColliderDesc.cuboid(Math.hypot(dx, dz) / 2 + 0.1, (high! - low!) / 2, WALL_THICKNESS / 2)
        .setTranslation((ax! + bx!) / 2, (low! + high!) / 2, (az! + bz!) / 2)
        .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }), INVISIBLE_GROUPS, 0.1);
    });
    for (const [px, pz, radius, low, high] of solid?.posts ?? []) later(() => {
      add(ColliderDesc.cylinder((high! - low!) / 2, radius!).setTranslation(px!, (low! + high!) / 2, pz!), INVISIBLE_GROUPS, 0);
    });
    // Việc lấy từ cuối danh sách: chia mảnh trước, rồi mặt đất, rồi nhà.
    later(() => {
      for (const { vertices, indices } of splitGround(mesh, tile, this.size)) later(() => add(ColliderDesc.trimesh(vertices, indices, TriMeshFlags.FIX_INTERNAL_EDGES), GROUND_GROUPS, 0.4), CHUNK_WORK);
    }, WORK_PER_STEP);
    this.building = { file: tile.file, list, rest };
  }
}
