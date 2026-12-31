/**
 * Bộ thông số của một chiếc xe. Mỗi xe một file (sportCar.ts, sedan.ts, suv.ts), mọi hệ thống khác dùng chung.
 * Đơn vị: mét, kilôgam, giây, niutơn, độ. Trục xe: +z là mũi xe, +x là bên trái, +y là lên.
 */
export interface CarShape {
  /** Khối va chạm dưới: nửa bề ngang, từ tâm xe tới mũi và tới đuôi, cao độ tâm khối (nên ngang trọng tâm để tường không hất lật xe). */
  halfWidth: number; nose: number; tail: number; hullHeight: number;
  /** Khối khoang lái: nửa bề ngang, nửa chiều cao, nửa chiều dài, cao độ tâm, lùi tiến. */
  cabin: { halfWidth: number; halfHeight: number; halfLength: number; y: number; z: number };
  /** Camera: khoảng cách và độ cao khi nhìn từ sau, mắt trên nắp capo và trong xe [ngang, cao, dọc]. */
  chase: { distance: number; height: number }; hoodEye: [number, number, number]; cabinEye: [number, number, number];
  /** Kính lái, để vẽ giọt mưa và cần gạt: [cao, dọc] của mép dưới và mép trên ở giữa xe, nửa bề ngang hai mép, chiều dài cần, chỗ đặt trục (+ là bên trái). */
  windshield: { base: [number, number]; top: [number, number]; halfBase: number; halfTop: number; blade: number; pivots: [number, number];
    /** Cần gạt đúc sẵn trong mô hình: tên vật liệu và hộp bao [thấp nhất, cao nhất]. Ngồi trong xe lúc mưa thì ẩn đi, nhường cho cần đang chạy. */
    still: { material: string; low: [number, number, number]; high: [number, number, number] } };
}

export interface CarSpec {
  name: string;
  /** Hình khối, khớp với mô hình 3D, không chỉnh trong bảng F2. */
  shape: CarShape;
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
  /** Đuôi văng tới gần góc này (độ) thì bánh sau tự bám lại và xe thôi xoay, dù vẫn kéo phanh tay. Từ 90 trở lên là không giới hạn. */
  slideLimit: number;
  /** Khi đuôi đã văng, lực kéo lấy đi bao nhiêu phần bám ngang của bánh sau (0..1): lớn thì ga giữ drift dễ hơn. */
  powerSlide: number;
  /** Đánh lái (độ), tốc độ (km/h) mà góc lái giảm còn một nửa, tốc độ xoay vô lăng (độ/giây). */
  steerLow: number; steerHigh: number; steerFade: number; steerSpeed: number; steerReturn: number;
  /** Trợ lái drift: `assist` 1 là bật, 0 là tắt cả hai phần: tự trả lái ngược, hãm xoay vòng khi văng quá đà. */
  assist: number;
  counterSteer: number; spinDamping: number;
  /** Phanh: lực tối đa (N), phần dành cho bánh trước. */
  brakeForce: number; brakeBias: number;
  /** Phần lực kéo đưa ra cầu trước: 0 là dẫn động cầu sau, 1 là cầu trước. */
  frontDrive: number;
  /** Động cơ: mô-men (Nm) theo vòng tua, vòng tua tối đa. */
  torqueCurve: [rpm: number, torque: number][];
  torqueScale: number; idleRpm: number; redline: number; engineBrake: number;
  /** Hộp số: tỉ số từng số tiến, số lùi, truyền lực cuối, thời gian sang số (giây), hiệu suất. */
  gears: number[]; reverseGear: number; finalDrive: number; shiftTime: number; efficiency: number;
  /** Độ nảy khi leo vỉa hè và đâm tường, 1 là vừa, 0 là chết lặng. */
  bounce: number;
  /** Mất tốc độ khi leo vỉa hè, 1 là như xe thể thao. Bánh to, treo dài thì nhỏ hơn. */
  kerbDrag: number;
  /** Rung camera khi va: `shake` 1 là bật, `cameraShake` là độ mạnh. Âm lượng 0..1. */
  shake: number; cameraShake: number; volume: number;
  /** Khí động: diện tích cản (m²), lực ép (m²), cản lăn. */
  dragArea: number; downforceArea: number; rolling: number;
}

/** Các dòng trong bảng F2. `toggle` là ô bật/tắt (0 hoặc 1), `hint` giải thích ngắn cho người chơi. */
type NumberKey = { [K in keyof CarSpec]: CarSpec[K] extends number ? K : never }[keyof CarSpec];
export interface TuneRow { key: NumberKey; label: string; hint: string; min: number; max: number; step: number; toggle?: boolean }
export interface TuneGroup { title: string; /** Nhóm nâng cao thì gập lại sẵn. */ folded?: boolean; rows: TuneRow[] }
const row = (key: NumberKey, label: string, min: number, max: number, step: number, hint: string): TuneRow => ({ key, label, hint, min, max, step });
const toggle = (key: NumberKey, label: string, hint: string): TuneRow => ({ key, label, hint, min: 0, max: 1, step: 1, toggle: true });

export const TUNE_GROUPS: TuneGroup[] = [
  { title: "Độ bám", rows: [
    row("frontGrip", "Bám trước", 0.4, 2, 0.01, "Tăng: đầu xe ăn lái hơn. Giảm: vào cua dễ trượt thẳng ra ngoài."),
    row("rearGrip", "Bám sau", 0.4, 2, 0.01, "Giảm: đuôi dễ văng. Tăng: xe đầm, khó drift."),
  ] },
  { title: "Drift", rows: [
    row("handbrakeForce", "Lực phanh tay", 0, 15000, 100, "Tăng: kéo phanh tay thì xe chậm lại nhiều hơn."),
    row("handbrakeGrip", "Bám còn lại khi kéo phanh tay", 0.05, 1, 0.01, "Giảm: đuôi văng mạnh và nhanh hơn."),
    row("gripRecovery", "Độ hồi bám (giây)", 0, 1.5, 0.05, "Thời gian đuôi xe bám lại sau khi nhả Space. Dài thì drift lâu hơn."),
    row("slideLimit", "Góc văng tối đa (độ)", 8, 90, 1, "Đuôi văng tới gần góc này thì tự bám lại. 90 là không giới hạn, để drift dài."),
    toggle("assist", "Bật trợ lái drift", "Tắt thì phải tự đỡ lái hoàn toàn, rất dễ quay vòng."),
    row("counterSteer", "Trợ lái drift", 0, 1, 0.05, "Xe tự đánh lái ngược giúp bao nhiêu khi đuôi văng."),
    row("spinDamping", "Chống quay vòng", 0, 12, 0.1, "Tăng: khó bị xoay tròn, nhưng góc drift nhỏ hơn."),
  ] },
  { title: "Va chạm và cảm giác", rows: [
    row("bounce", "Độ nảy khi va", 0, 2, 0.05, "Xe nảy khi leo vỉa hè và bật ra khi đâm tường."),
    toggle("shake", "Bật rung camera", "Tắt nếu thấy chóng mặt."),
    row("cameraShake", "Độ rung camera", 0, 2, 0.05, "Độ mạnh của rung khi va."),
    row("volume", "Âm lượng", 0, 1, 0.05, "Tiếng va và tiếng lốp rít."),
  ] },
  { title: "Lốp, nâng cao", folded: true, rows: [
    row("peakSlip", "Góc trượt đỉnh (độ)", 2, 16, 0.5, "Lốp bám nhất ở góc này, quá thì bắt đầu trượt."),
    row("slideGrip", "Bám còn lại khi trượt", 0.4, 1, 0.01, "Giảm: đã trượt là trôi xa."),
    row("powerSlide", "Trượt khi đạp ga", 0, 1, 0.01, "Tăng: giữ ga là giữ được drift."),
    row("traction", "Bám khi ga và phanh", 0.4, 2, 0.01, "Ảnh hưởng 0-100 và quãng đường phanh."),
    row("loadSensitivity", "Mất bám khi dồn tải", 0, 0.4, 0.01, "Tăng: phanh, ga, cua làm đổi cân bằng xe nhiều hơn."),
  ] },
  { title: "Vô lăng", folded: true, rows: [
    row("steerLow", "Góc lái khi chậm (độ)", 15, 45, 1, "Góc bẻ bánh lớn nhất khi đi chậm."),
    row("steerHigh", "Góc lái khi nhanh (độ)", 1, 15, 0.5, "Góc bẻ bánh khi chạy rất nhanh."),
    row("steerFade", "Tốc độ giảm lái (km/h)", 20, 150, 1, "Tới tốc độ này góc lái còn khoảng một nửa."),
    row("steerSpeed", "Tốc độ đánh lái (độ/s)", 30, 400, 5, "Giữ A hoặc D thì bánh bẻ nhanh cỡ nào."),
    row("steerReturn", "Tốc độ trả lái (độ/s)", 30, 600, 5, "Nhả phím thì bánh về thẳng nhanh cỡ nào."),
  ] },
  { title: "Thân xe", folded: true, rows: [
    row("mass", "Khối lượng (kg)", 700, 2500, 10, "Nặng thì ì, nhẹ thì nhanh nhẹn."),
    row("massHeight", "Trọng tâm cao (m)", 0.25, 0.9, 0.01, "Cao thì nghiêng và chúi nhiều."),
    row("massForward", "Trọng tâm lùi/tiến (m)", -0.5, 0.5, 0.01, "Dương là nặng đầu, âm là nặng đuôi."),
    row("rideHz", "Độ cứng treo (Hz)", 1, 4, 0.05, "Cứng thì ít nhún nhưng xóc hơn."),
    row("damping", "Giảm chấn", 0.1, 1, 0.01, "Thấp thì nhún nhiều lần mới thôi."),
    row("rollGain", "Nghiêng khi cua", 0, 4, 0.05, "Chỉ đổi hình ảnh, 1 là đúng vật lý."),
    row("pitchGain", "Chúi khi phanh", 0, 4, 0.05, "Chỉ đổi hình ảnh, 1 là đúng vật lý."),
  ] },
  { title: "Động cơ và phanh", folded: true, rows: [
    row("torqueScale", "Sức mạnh máy", 0.3, 2.5, 0.05, "1 là mặc định."),
    row("finalDrive", "Truyền lực cuối", 2, 6, 0.05, "Tăng: vọt hơn nhưng tốc độ tối đa thấp hơn."),
    row("shiftTime", "Thời gian sang số (s)", 0.03, 0.5, 0.01, "Lúc sang số xe không có lực kéo."),
    row("engineBrake", "Hãm bằng động cơ", 0, 0.4, 0.01, "Nhả ga thì xe tự chậm lại cỡ nào."),
    row("brakeForce", "Lực phanh (N)", 5000, 40000, 250, "Quá sức bám của lốp thì tăng thêm cũng vô ích."),
    row("brakeBias", "Phanh trước", 0.4, 0.9, 0.01, "Phần lực phanh dành cho bánh trước."),
    row("dragArea", "Cản gió (m²)", 0.3, 2, 0.01, "Tăng: tốc độ tối đa giảm."),
    row("downforceArea", "Lực ép (m²)", 0, 5, 0.05, "Tăng: càng nhanh càng bám."),
  ] },
];
