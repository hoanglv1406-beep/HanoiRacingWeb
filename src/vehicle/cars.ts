import type { CarSpec } from "./carSpec";
import { SEDAN } from "./sedan";
import { SPORT_CAR } from "./sportCar";
import { SUV } from "./suv";

/** `store`: khóa lưu thông số F2 trong trình duyệt. Đổi số cuối khi ý nghĩa thông số thay đổi, để bản lưu cũ không làm hỏng cảm giác lái mới. */
export interface CarModel { id: string; file: string; store: string; spec: CarSpec;
  /** Số đo thật để so sánh trong menu: tốc độ tối đa (km/h), bám đường khi cua (g), phanh 100-0 (m). tests/cars.test.ts kiểm tra khớp với xe. */
  stats: { top: number; grip: number; brake: number } }

/** Các xe chọn được, theo thứ tự phím đổi xe. */
export const CARS: readonly CarModel[] = [
  { id: "sport", file: "sport.glb", store: "hanoi-racing.sport.2", spec: SPORT_CAR, stats: { top: 313, grip: 1.04, brake: 34 } },
  { id: "sedan", file: "sedan.glb", store: "hanoi-racing.sedan.1", spec: SEDAN, stats: { top: 223, grip: 0.9, brake: 40 } },
  { id: "suv", file: "suv.glb", store: "hanoi-racing.suv.1", spec: SUV, stats: { top: 208, grip: 0.83, brake: 45 } },
];
