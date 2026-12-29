import * as THREE from "three";

const { smoothstep: smooth, clamp } = THREE.MathUtils;

/** Góc trượt gấp mấy lần góc đỉnh thì lốp trượt hẳn. */
const FULL_SLIDE = 3;

/** Phần bám ngang theo góc trượt (lấy góc đỉnh làm đơn vị): tăng tới 1 rồi giảm dần còn `slide`. */
export function tireCurve(slip: number, slide: number): number {
  return slip < 1 ? Math.sin(slip * Math.PI / 2) : 1 + (slide - 1) * smooth(slip, 1, FULL_SLIDE);
}

/** Bánh chở nặng hơn bình thường thì hệ số bám giảm, nhẹ hơn thì tăng. Nhờ vậy dồn tải làm đổi cân bằng xe. */
export function loadGrip(load: number, normal: number, sensitivity: number): number {
  return clamp(1 - sensitivity * (load / normal - 1), 0.75, 1.15);
}

/** Phần bám ngang còn lại khi lốp đang dùng `used` (0..1) lực dọc: vòng tròn ma sát. */
export function sideShare(used: number): number {
  return Math.sqrt(Math.max(0, 1 - Math.min(used, 1) ** 2));
}
