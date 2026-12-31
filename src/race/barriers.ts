import RAPIER from "@dimforge/rapier3d-compat";
import { INVISIBLE_GROUPS } from "../world/colliders";
import type { Track } from "./track";

/** Bề dày rào (m). Khối va chạm cao hơn rào nhìn thấy để xe đang nảy không bay qua. */
const THICK = 0.6, LOW = 1, HIGH = 3;
/** Cột cổng xuất phát đứng cách mép đường chừng này (m), trên vỉa hè. */
export const GANTRY_GAP = 1.2;

/** Khối va chạm của rào chắn và cổng xuất phát. Dựng một lần, chế độ Chạy tự do thì tắt đi. */
export class BarrierColliders {
  private readonly list: RAPIER.Collider[] = [];

  /** `fence`: rào khán giả quanh vạch xuất phát, [x, y, z, góc quanh trục đứng], mỗi đoạn dài 2 m. */
  constructor(world: RAPIER.World, track: Track, fence: readonly (readonly [number, number, number, number])[] = []) {
    const add = (length: number, x: number, y: number, z: number, angle: number) => this.list.push(world.createCollider(
      // Camera và tia bánh xe nhìn xuyên qua, chỉ thân xe va vào.
      RAPIER.ColliderDesc.cuboid(length / 2, (LOW + HIGH) / 2, THICK / 2).setTranslation(x, y + (HIGH - LOW) / 2, z)
        .setRotation({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) }).setCollisionGroups(INVISIBLE_GROUPS).setFriction(0.1).setRestitution(0)));
    for (const { points } of track.barriers) {
      for (let i = 0; i + 1 < points.length; i += 1) {
        const [ax, ay, az] = points[i]!, [bx, by, bz] = points[i + 1]!;
        add(Math.hypot(bx - ax, bz - az) + 0.15, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, Math.atan2(az - bz, bx - ax));
      }
    }
    for (const [x, y, z] of track.gantry(GANTRY_GAP)) add(0.4, x, y, z, 0);
    for (const [x, y, z, angle] of fence) add(2.1, x, y, z, angle);
  }

  set enabled(on: boolean) { for (const collider of this.list) collider.setEnabled(on); }
}
