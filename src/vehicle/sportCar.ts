/**
 * THÔNG SỐ XE THỂ THAO. Sửa ở đây, hoặc nhấn F2 trong game để chỉnh trực tiếp rồi bấm "Chép" và dán vào đây.
 * Đơn vị: mét, kilôgam, giây, niutơn, độ. Trục xe: +z là mũi xe, +x là bên trái, +y là lên.
 */
export interface CarSpec {
  name: string;
  /** Khối lượng và trọng tâm. */
  mass: number; massHeight: number; massForward: number;
  /** Bánh xe. `frontAxle` và `rearAxle` là khoảng cách từ tâm xe, khớp với mô hình 3D. */
  wheelRadius: number; halfTrack: number; frontAxle: number; rearAxle: number;
  /** Hệ thống treo: tần số dao động (Hz), tỉ lệ giảm chấn, hành trình (m). */
  rideHz: number; damping: number; travel: number;
  /** Nhân với độ nghiêng khi cua và độ chúi khi ga, phanh. 1 là đúng vật lý. */
  rollGain: number; pitchGain: number;
  /** Bám ngang trước, sau (hệ số ma sát) và góc trượt đạt đỉnh (độ). `slideGrip` là phần bám còn lại khi đã trượt hẳn. */
  frontGrip: number; rearGrip: number; peakSlip: number; slideGrip: number;
  /** Bám dọc khi ga và phanh. Bánh chở nặng gấp đôi thì hệ số bám giảm `loadSensitivity`. */
  traction: number; loadSensitivity: number;
  /** Phanh tay: phần bám ngang còn lại của bánh sau, lực hãm (N), số giây để hồi bám sau khi nhả. */
  handbrakeGrip: number; handbrakeForce: number; gripRecovery: number;
  /** Khi đuôi đã văng, lực kéo lấy đi bao nhiêu phần bám ngang của bánh sau (0..1): lớn thì ga giữ drift dễ hơn. */
  powerSlide: number;
  /** Đánh lái (độ), tốc độ (km/h) mà góc lái giảm còn một nửa, tốc độ xoay vô lăng (độ/giây). */
  steerLow: number; steerHigh: number; steerFade: number; steerSpeed: number; steerReturn: number;
  /** Trợ lái drift: `assist` 1 là bật, 0 là tắt cả hai phần: tự trả lái ngược, hãm xoay vòng khi văng quá đà. */
  assist: number;
    counterSteer: number; spinDamping: number;
  /** Phanh: lực tối đa (N), phần dành cho bánh trước. */
  brakeForce: number; brakeBias: number;
  /** Động cơ: mô-men (Nm) theo vòng tua, vòng tua tối đa. */
  torqueCurve: [rpm: number, torque: number][];
  torqueScale: number; idleRpm: number; redline: number; engineBrake: number;
  /** Hộp số: tỉ số từng số tiến, số lùi, truyền lực cuối, thời gian sang số (giây), hiệu suất. */
  gears: number[]; reverseGear: number; finalDrive: number; shiftTime: number; efficiency: number;
  /** Độ nảy khi leo vỉa hè và đâm tường, 1 là vừa, 0 là chết lặng. */
  bounce: number;
  /** Rung camera khi va: `shake` 1 là bật, `cameraShake` là độ mạnh. Âm lượng 0..1. */
  shake: number; cameraShake: number; volume: number;
  /** Khí động: diện tích cản (m²), lực ép (m²), cản lăn. */
  dragArea: number; downforceArea: number; rolling: number;
}

export const SPORT_CAR: CarSpec = {
  name: "Xe thể thao",
  mass: 1420, massHeight: 0.46, massForward: 0.02,
  wheelRadius: 0.384, halfTrack: 0.98, frontAxle: 1.485, rearAxle: 1.314,
  rideHz: 1.9, damping: 0.42, travel: 0.13,
  rollGain: 2, pitchGain: 1.5,
  frontGrip: 0.98, rearGrip: 1.07, peakSlip: 7, slideGrip: 0.74,
  traction: 1.2, loadSensitivity: 0.12,
  handbrakeGrip: 0.25, handbrakeForce: 6500, gripRecovery: 0.4,
  powerSlide: 1,
  steerLow: 33, steerHigh: 5, steerFade: 40, steerSpeed: 95, steerReturn: 220,
  assist: 1, counterSteer: 0.8, spinDamping: 4,
  brakeForce: 19500, brakeBias: 0.6,
  torqueCurve: [[0, 250], [1000, 320], [2500, 450], [4500, 520], [6000, 510], [7200, 455], [8000, 380]],
  torqueScale: 1, idleRpm: 950, redline: 7800, engineBrake: 0.09,
  gears: [3.6, 2.35, 1.72, 1.34, 1.08, 0.9], reverseGear: 3.3, finalDrive: 3.9, shiftTime: 0.14, efficiency: 0.9,
  bounce: 1, shake: 1, cameraShake: 1, volume: 0.6,
  dragArea: 0.72, downforceArea: 0.9, rolling: 0.012,
};

/** Các dòng trong bảng F2. */
export interface TuneRow { key: { [K in keyof CarSpec]: CarSpec[K] extends number ? K : never }[keyof CarSpec]; label: string; min: number; max: number; step: number }
export const TUNE_GROUPS: { title: string; rows: TuneRow[] }[] = [
  { title: "Thân xe", rows: [
    { key: "mass", label: "Khối lượng (kg)", min: 700, max: 2500, step: 10 },
    { key: "massHeight", label: "Trọng tâm cao (m)", min: 0.25, max: 0.9, step: 0.01 },
    { key: "massForward", label: "Trọng tâm lùi/tiến (m)", min: -0.5, max: 0.5, step: 0.01 },
    { key: "rideHz", label: "Độ cứng treo (Hz)", min: 1, max: 4, step: 0.05 },
    { key: "damping", label: "Giảm chấn", min: 0.1, max: 1, step: 0.01 },
    { key: "rollGain", label: "Nghiêng khi cua", min: 0, max: 4, step: 0.05 },
    { key: "pitchGain", label: "Chúi khi phanh", min: 0, max: 4, step: 0.05 },
  ] },
  { title: "Độ bám và drift", rows: [
    { key: "frontGrip", label: "Bám trước", min: 0.4, max: 2, step: 0.01 },
    { key: "rearGrip", label: "Bám sau", min: 0.4, max: 2, step: 0.01 },
    { key: "peakSlip", label: "Góc trượt đỉnh (độ)", min: 2, max: 16, step: 0.5 },
    { key: "slideGrip", label: "Bám còn lại khi trượt", min: 0.4, max: 1, step: 0.01 },
    { key: "handbrakeGrip", label: "Bám khi kéo phanh tay", min: 0.1, max: 1, step: 0.01 },
    { key: "handbrakeForce", label: "Lực phanh tay (N)", min: 0, max: 15000, step: 100 },
    { key: "gripRecovery", label: "Hồi bám sau phanh tay (s)", min: 0, max: 1.5, step: 0.05 },
    { key: "powerSlide", label: "Trượt khi đạp ga", min: 0, max: 1, step: 0.01 },
    { key: "traction", label: "Bám khi ga và phanh", min: 0.4, max: 2, step: 0.01 },
    { key: "loadSensitivity", label: "Mất bám khi dồn tải", min: 0, max: 0.4, step: 0.01 },
    { key: "assist", label: "Trợ lái drift (0 tắt, 1 bật)", min: 0, max: 1, step: 1 },
    { key: "counterSteer", label: "Tự trả lái", min: 0, max: 1, step: 0.05 },
    { key: "spinDamping", label: "Chống xoay vòng", min: 0, max: 12, step: 0.1 },
  ] },
  { title: "Va chạm", rows: [
    { key: "bounce", label: "Độ nảy khi va", min: 0, max: 2, step: 0.05 },
    { key: "shake", label: "Rung camera (0 tắt, 1 bật)", min: 0, max: 1, step: 1 },
    { key: "cameraShake", label: "Độ rung camera", min: 0, max: 2, step: 0.05 },
    { key: "volume", label: "Âm lượng", min: 0, max: 1, step: 0.05 },
  ] },
  { title: "Vô lăng", rows: [
    { key: "steerLow", label: "Góc lái khi chậm (độ)", min: 15, max: 45, step: 1 },
    { key: "steerHigh", label: "Góc lái khi nhanh (độ)", min: 1, max: 15, step: 0.5 },
    { key: "steerFade", label: "Tốc độ giảm lái (km/h)", min: 20, max: 150, step: 1 },
    { key: "steerSpeed", label: "Tốc độ đánh lái (độ/s)", min: 30, max: 400, step: 5 },
    { key: "steerReturn", label: "Tốc độ trả lái (độ/s)", min: 30, max: 600, step: 5 },
  ] },
  { title: "Động cơ và phanh", rows: [
    { key: "torqueScale", label: "Sức mạnh máy", min: 0.3, max: 2.5, step: 0.05 },
    { key: "finalDrive", label: "Truyền lực cuối", min: 2, max: 6, step: 0.05 },
    { key: "shiftTime", label: "Thời gian sang số (s)", min: 0.03, max: 0.5, step: 0.01 },
    { key: "engineBrake", label: "Hãm bằng động cơ", min: 0, max: 0.4, step: 0.01 },
    { key: "brakeForce", label: "Lực phanh (N)", min: 5000, max: 40000, step: 250 },
    { key: "brakeBias", label: "Phanh trước", min: 0.4, max: 0.9, step: 0.01 },
    { key: "dragArea", label: "Cản gió (m²)", min: 0.3, max: 2, step: 0.01 },
    { key: "downforceArea", label: "Lực ép (m²)", min: 0, max: 5, step: 0.05 },
  ] },
];
