import RAPIER from "@dimforge/rapier3d-compat";
import { STEP } from "./fixedStep";

/**
 * Thế giới vật lý với bước cố định.
 * Sau mỗi bước, Rapier duyệt lại mọi khối va chạm hai lần chỉ để dò xem có khối nào được tạo hay mất mà lớp vỏ JavaScript chưa biết.
 * Game tự tạo và tự xóa mọi khối nên không bao giờ có, trong khi vòng đua giữ hàng nghìn khối: việc đó sinh hơn 10 MB rác mỗi giây.
 * Chỉ bỏ phần sổ sách này; kết quả mô phỏng không đổi (tests/core.test.ts).
 */
export function createPhysics(): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
  (world as unknown as { mapNewSoftBodies(): void }).mapNewSoftBodies = () => undefined;
  return world;
}
