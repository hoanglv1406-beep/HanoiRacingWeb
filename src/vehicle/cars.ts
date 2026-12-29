import type { CarSpec } from "./carSpec";
import { SEDAN } from "./sedan";
import { SPORT_CAR } from "./sportCar";
import { SUV } from "./suv";

/** `store`: khóa lưu thông số F2 trong trình duyệt. Đổi số cuối khi ý nghĩa thông số thay đổi, để bản lưu cũ không làm hỏng cảm giác lái mới. */
export interface CarModel { id: string; file: string; store: string; spec: CarSpec }

/** Các xe chọn được, theo thứ tự phím đổi xe. */
export const CARS: readonly CarModel[] = [
  { id: "sport", file: "sport.glb", store: "hanoi-racing.sport.2", spec: SPORT_CAR },
  { id: "sedan", file: "sedan.glb", store: "hanoi-racing.sedan.1", spec: SEDAN },
  { id: "suv", file: "suv.glb", store: "hanoi-racing.suv.1", spec: SUV },
];
