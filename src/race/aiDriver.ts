import type { Controls, Vehicle } from "../vehicle/vehicle";
import { curvature, limits, trail, type RacingLine } from "./racingLine";
import type { Point3, Spot } from "./track";

/** Độ khó chỉ đổi cách lái: xe AI luôn đúng thông số gốc, không thêm lực máy hay độ bám. */
export type Level = "easy" | "normal" | "hard";
export const LEVELS: readonly { id: Level; name: string; about: string }[] = [
  { id: "easy", name: "Dễ", about: "Phanh sớm, hay mắc lỗi" }, { id: "normal", name: "Vừa", about: "Chạy chắc, thỉnh thoảng mắc lỗi" }, { id: "hard", name: "Khó", about: "Phanh muộn, ít khi mắc lỗi" },
];

export interface Skill {
  /** Phần sức bám dám dùng trong cua, và phần sức phanh (nhỏ là phanh sớm). */
  grip: number; brake: number;
  /** Trên đường thẳng dám chạy tới phần này của tốc độ tối đa xe thể thao đạt được quanh hồ. */
  nerve: number;
  /** Lệch khỏi đường lý tưởng (m), và số lỗi mỗi vòng. */
  stray: number; mistakes: number;
  /** Bỏ xa xe phía sau thì giữ sức: chậm lại nhiều nhất chừng này phần. Chỉ có chậm đi, không bao giờ nhanh hơn. */
  ease: number;
}
export const SKILLS: Record<Level, Skill> = {
  easy: { grip: 0.34, brake: 0.3, nerve: 0.39, stray: 0.7, mistakes: 1.6, ease: 0.1 },
  normal: { grip: 0.52, brake: 0.44, nerve: 0.58, stray: 0.35, mistakes: 0.8, ease: 0.09 },
  hard: { grip: 0.6, brake: 0.54, nerve: 0.68, stray: 0.2, mistakes: 0.4, ease: 0.07 },
};
const TOP = 62;

/** Tính cách: nhân với độ khó. `gap` là khoảng cách giữ với xe trước (giây), `bold` là chênh tốc độ (m/s) đủ để quyết định vượt. */
export interface Temper { name: string; trait: string; /** Màu xe, cũng là màu chấm trên bản đồ nhỏ và trong bảng thứ hạng. */ color: string; grip: number; brake: number; stray: number; mistakes: number; gap: number; bold: number; react: number }
export const TEMPERS: readonly Temper[] = [
  { name: "Long", trait: "Phanh muộn", color: "#ff8a1f", grip: 1, brake: 1.12, stray: 1, mistakes: 1.2, gap: 0.22, bold: 0.6, react: 0.18 },
  { name: "Hà", trait: "Chắc tay", color: "#2f8cff", grip: 1.01, brake: 0.97, stray: 0.4, mistakes: 0.3, gap: 0.35, bold: 1.2, react: 0.25 },
  { name: "Tùng", trait: "Hay mắc lỗi", color: "#b05cff", grip: 1.02, brake: 1.05, stray: 1.7, mistakes: 2.2, gap: 0.28, bold: 0.8, react: 0.4 },
  { name: "Mai", trait: "Vào cua nhanh", color: "#ffe14a", grip: 1.04, brake: 0.93, stray: 0.8, mistakes: 1, gap: 0.3, bold: 1, react: 0.22 },
  { name: "Khoa", trait: "Thận trọng", color: "#37c871", grip: 0.97, brake: 0.9, stray: 0.6, mistakes: 0.6, gap: 0.5, bold: 1.8, react: 0.32 },
];

/** Những gì một người lái nhìn thấy ở mỗi xe trên đường, tính một lần mỗi bước cho mọi người lái. */
export interface Sight extends Spot {
  /** Vận tốc dọc và ngang theo đường (m/s). */
  along: number; across: number;
  /** Nửa chiều dài và nửa bề ngang mà xe đang chiếm trên đường: quay ngang thì chiếm rộng hơn. */
  long: number; wide: number;
}

/** Hai xe cách nhau ít nhất chừng này (m) theo chiều ngang khi vượt hoặc chạy song song. */
const ELBOW = 0.45;
/** Khi dừng sau xe đứng yên thì chừa chừng này (m), đủ để đánh lái vòng qua. Gần hơn CRAMPED mà không đi được thì lùi lấy đà. */
const STAND_OFF = 7.5, CRAMPED = 6;
/** Không nhích được 3 m trong chừng này giây thì xin đặt lại về đường. */
const STUCK_LIMIT = 5, STUCK_METRES = 3;
/** Giữ ga mà gần như đứng yên lâu chừng này (giây) thì lùi ra. */
const JAMMED_AFTER = 0.7;
/** Về đích rồi thì chạy chậm và nép phải (m/s). */
const COOL_SPEED = 13;

/** Bộ lái: nhìn trước chừng này giây, đo độ cong trên hai lần ARM mét, sửa lệch với nhịp RATE (radian/giây), giảm chấn DAMP, hãm xoay YAW (giây). */
const PREVIEW = 0.14, ARM = 5, RATE = 2.4, DAMP = 0.9, YAW = 0.13, G = 9.81;

const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);
const turnTo = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Bộ sinh số ngẫu nhiên có hạt giống, để một cuộc đua chạy lại được y hệt. */
export function seeded(seed: number): () => number {
  let state = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) || 1;
  return () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 4294967296; };
}

/** Người lái AI. Chỉ có ga, phanh, vô lăng như người chơi; mọi thứ khác do vật lý của xe quyết định. */
export class AiDriver {
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  /** Đã về đích: chạy chậm, nhường đường. */
  cooling = false;
  /** Kẹt quá lâu, cuộc đua phải đặt lại xe. Khi có xe khác chắn ngang thì `past` là xe đó. */
  stuck = false;
  /** Đang bỏ xa xe ngay phía sau bao nhiêu giây. Cuộc đua điền vào. */
  lead = 0;
  past: Sight | null = null;
  /** Đang làm gì, để bài thử theo dõi. */
  state: "chạy" | "bám" | "vượt" | "gỡ kẹt" = "chạy";
  mistakes = 0;
  private readonly speeds: Float32Array;
  private readonly left: { line: RacingLine; speeds: Float32Array };
  private readonly right: { line: RacingLine; speeds: Float32Array };
  private readonly grip: number;
  private readonly brake: number;
  private readonly react: number;
  /** Nửa bề ngang xe mình khi chạy thẳng (m). */
  private readonly half: number;
  /** Phanh muộn tệ nhất cũng chỉ vào cua nhanh tới mức vừa hết bám: trượt rộng ra và mất thời gian, không lao thẳng vào rào. */
  private readonly worst: number;
  /** Đang dồn sang làn trái (tới 1) hay làn phải (tới -1), nhịp đổi, và phần lách thêm (m) để né xe hỏng. */
  private weight = 0;
  private turn = 0;
  private aim = 0;
  private extra = 0;
  private pass: { who: Sight; side: 1 | -1; age: number; slow: boolean } | null = null;
  /** Bị xe trước cản đã bao lâu, và còn bao lâu mới thử vượt lại sau lần vượt hụt (giây). */
  private held = 0;
  private rest = 0;
  private clock = 0;
  private readonly waves: number[];
  /** Lỗi đang mắc: nhân tốc độ định chạy với `factor` trong `left` giây. */
  private slip = { left: 0, factor: 1 };
  private mark = 0;
  private still = 0;
  private jammed = 0;
  private backing = 0;
  private tries = 0;
  /** Phần sức bám ngang đang dùng, 0..1. */
  private load = 0;
  /** Phần bẻ lái thêm tích dần khi xe xoay chậm hơn mức cần (rad), như người lái ghì thêm vô lăng. */
  private trim = 0;
  /** Đang trượt rộng ra ngoài cua bao nhiêu mét. */
  private wide = 0;
  private readonly behind: Point3 = [0, 0, 0];
  private readonly here: Point3 = [0, 0, 0];
  private readonly front: Point3 = [0, 0, 0];

  constructor(private readonly line: RacingLine, private readonly skill: Skill, readonly temper: Temper, private readonly random: () => number) {
    const most = limits(line.spec, line.surface);
    this.half = line.spec.shape.halfWidth;
    this.grip = most.grip * Math.min(skill.grip * temper.grip, 0.93); this.brake = most.brake * Math.min(skill.brake * temper.brake, 0.92);
    this.worst = Math.sqrt(1.02 * most.grip / this.grip);
    const pace = { grip: this.grip, brake: this.brake, top: TOP * skill.nerve }, beside = (side: 1 | -1) => { const lane = line.lane(side); return { line: lane, speeds: lane.profile(pace) }; };
    this.speeds = line.profile(pace); this.left = beside(1); this.right = beside(-1);
    this.react = temper.react + random() * 0.25;
    this.waves = [random() * 7, random() * 7];
  }

  /** Vừa xuất phát hoặc vừa bị đặt sang chỗ khác. */
  restart(travel: number): void {
    this.mark = travel; this.still = 0; this.jammed = 0; this.backing = 0; this.tries = 0; this.stuck = false; this.past = null; this.pass = null; this.held = 0; this.rest = 0; this.weight = 0; this.turn = 0; this.aim = 0; this.trim = 0; this.extra = 0; this.slip.left = 0;
  }

  update(dt: number, car: Vehicle, me: Sight, travel: number, others: readonly Sight[]): Controls {
    this.clock += dt;
    const { controls } = this;
    controls.handbrake = false;
    if (this.clock < this.react) { controls.throttle = 0; controls.brake = 0; controls.steer = 0; return controls; }
    this.watchProgress(dt, travel);

    const v = Math.max(me.along, 0), want = this.wanted(dt, me, v), side = this.steerSide(dt, me, v, want, others);
    const angle = this.steer(dt, car, me, v, side), limit = Math.max(this.keepClear(me, v, side, others, want) - this.wide * 2.5, 0);
    if (this.backOut(dt, car, me, angle, limit, others)) return controls;
    const speed = car.velocity.z, loose = v > 6 ? Math.max(car.wheels[2]!.slip, car.wheels[3]!.slip) : 0; // đuôi xe sắp trượt chưa: 1 là vừa tới đỉnh bám
    // Phanh trước đúng phần mà bảng tốc độ đòi hỏi, rồi mới sửa sai số.
    const soon = this.pace(me.s + v * 0.35 + 2), ease = Math.max(0, (Math.min(limit, 99) ** 2 - soon ** 2) / (2 * (v * 0.35 + 2))) / (limits(car.spec, car.surface).brake * 1.1);
    controls.brake = speed > limit + 0.4 ? Math.min(clamp((speed - limit) * 0.3 + ease, 0, 1), clamp(1.1 * trail(this.load), 0.1, 1), clamp((1.15 - loose) * 2.5, 0, 1)) : 0;
    controls.throttle = controls.brake > 0 ? 0 : Math.min(clamp((limit - speed) * 0.6, 0, 1), clamp(1.3 * Math.sqrt(Math.max(1 - this.load ** 2, 0)), 0.15, 1), clamp((1.3 - loose) * 2.5, 0, 1));
    if (Math.abs(angle) > 1.2) controls.throttle = Math.min(controls.throttle, speed < 5 ? 0.6 : 0);
    return controls;
  }

  /**
   * Bám quỹ đạo: bẻ lái đúng độ cong của đường phía trước, cộng phần sửa lệch ngang và lệch hướng.
   * Trả về góc từ mũi xe tới hướng đường, để biết khi nào xe đang quay ngang hoặc quay ngược.
   */
  private steer(dt: number, car: Vehicle, me: Sight, v: number, side: (s: number) => number): number {
    const { line: { track }, behind, here, front, controls } = this, { spec } = car, s = me.s + v * PREVIEW;
    track.point(track.wrap(s - ARM), side(s - ARM), behind); track.point(track.wrap(s), side(s), here); track.point(track.wrap(s + ARM), side(s + ARM), front);
    const bend = curvature(behind[0], behind[2], here[0], here[2], front[0], front[2]), road = Math.atan2(front[0] - behind[0], front[2] - behind[2]);
    const angle = turnTo(road - car.heading), move = car.body.linvel(), fast = Math.max(v, 7);
    // Chạy đủ nhanh thì so hướng đang trôi thật của xe chứ không phải hướng mũi, vì ôm cua thì mũi xe luôn chếch vào trong.
    const course = turnTo(road - (v > 5 ? Math.atan2(move.x, move.z) : car.heading)), off = clamp(side(me.s) - me.side, -2.2, 2.2);
    const frontGrip = spec.frontGrip * car.surface, rearGrip = spec.rearGrip * car.surface, most = 1.02 * G * Math.min(frontGrip, rearGrip) / (fast * fast);
    const wish = clamp(bend + 2 * DAMP * RATE * clamp(course - bend * v * PREVIEW, -0.6, 0.6) / fast + RATE * RATE * off / (fast * fast), -most, most);
    // Lốp chỉ sinh lực ngang khi trượt một góc: bẻ thêm phần chênh giữa góc trượt trước và sau.
    const pull = wish * v * v / G, slip = (grip: number) => Math.asin(clamp(pull / grip, -0.98, 0.98)) * 2 / Math.PI * spec.peakSlip * Math.PI / 180;
    const lag = wish * v - car.body.angvel().y, bite = Math.max(car.wheels[0]!.slip, car.wheels[1]!.slip);
    // Lốp trước đã tới đỉnh bám thì bẻ thêm cũng vô ích.
    this.trim = v < 8 ? 0 : clamp(this.trim * (1 - 1.2 * dt) + (bite > 0.95 && lag * wish > 0 ? 0 : 1.6 * lag * dt), -0.05, 0.05);
    const wheel = this.trim + wish * (spec.frontAxle + spec.rearAxle) + slip(0.9 * frontGrip) - slip(0.9 * rearGrip) + YAW * lag;
    // Đang bị đẩy ra ngoài cua thì nhấc chân ga cho xe ôm lại.
    this.wide = Math.max(off * Math.sign(bend) - 0.35, 0) * Math.min(Math.abs(bend) * 80, 1);
    this.load = Math.min(Math.abs(pull) / Math.min(frontGrip, rearGrip), 1);
    // Đường nằm ở sau lưng (vừa quay vòng): bẻ hết lái mà quay lại.
    controls.steer = Math.abs(angle) > 1.6 ? Math.sign(angle) : clamp(wheel / car.steerRange, -1, 1);
    return angle;
  }

  /** Vị trí ngang tại mét `s` khi dồn `weight` phần sang làn trái (dương) hoặc làn phải (âm). */
  private path(weight: number, s: number): number {
    const { line } = this, centre = line.at(line.side, s);
    if (weight === 0) return centre;
    const lane = weight > 0 ? this.left : this.right;
    return centre + (lane.line.at(lane.line.side, s) - centre) * Math.abs(weight);
  }

  /** Tốc độ theo bảng của chỗ đang chạy, kể cả khi đang chuyển làn hoặc phải lách ra khỏi cả hai làn. */
  private pace(s: number, weight = this.weight): number {
    const { line, extra } = this, free = line.at(this.speeds, s), lane = weight > 0 ? this.left : this.right, w = Math.abs(weight);
    const table = w < 0.02 ? free : (free + (line.at(lane.speeds, s) - free) * w) * (1 - 0.12 * w * (1 - w));
    if (Math.abs(extra) < 0.4) return table;
    const middle = line.at(line.middle, s), along = middle / Math.max(1 - middle * (this.path(weight, s) + extra), 0.3);
    return Math.min(table, Math.sqrt(this.grip / Math.max(Math.abs(along), 1e-4)));
  }

  /** Đoán chỗ một xe khác sẽ ở tại mét `s`: giữ nguyên tỉ lệ bề ngang đường mà nó đang đi. */
  private guess(who: Sight, s: number): number {
    const { line } = this, low = line.at(line.low, who.s), high = line.at(line.high, who.s), share = (who.side + clamp(who.across, -2, 2) * 0.2 - low) / Math.max(high - low, 0.5);
    const from = line.at(line.low, s); return from + share * (line.at(line.high, s) - from);
  }

  /** Tốc độ định chạy ở đây nếu đường trống, kể cả khi đang mắc lỗi. */
  private wanted(dt: number, me: Sight, v: number): number {
    const { slip } = this, at = me.s + v * 0.1;
    // Sắp sang làn chậm hơn thì giảm tốc từ trước; đang dạt ngang cũng tốn sức bám.
    const here = Math.min(this.pace(at), this.pace(at, this.aim) + 2) * (1 - 0.12 * Math.min(Math.abs(this.turn), 1)) * (1 - this.skill.ease * clamp((this.lead - 1.5) / 2.5, 0, 1));
    if (this.cooling) return Math.min(here, COOL_SPEED);
    slip.left -= dt;
    // Lỗi chỉ xảy ra lúc bắt đầu phanh vào cua: phanh muộn nên trượt rộng, hoặc giật mình nhả ga quá sớm.
    const ahead = this.pace(me.s + 12 + v * 0.5), entering = slip.left <= -4 && v > ahead + 2 && v > here - 1;
    if (entering) {
      slip.left = 0; slip.factor = 1;
      // Mỗi vòng có khoảng bảy lần phanh vào cua.
      if (this.random() < this.skill.mistakes * this.temper.mistakes / 7) { this.mistakes += 1; const late = this.random() < 0.6; slip.factor = late ? Math.min(1.08 + this.random() * 0.12, this.worst) : 0.72 + this.random() * 0.1; slip.left = 1.6 + this.random() * 1.2; }
    }
    return slip.left > 0 ? here * slip.factor : here;
  }

  /** Phải dồn sang bên `dir` bao nhiêu phần (0..1) thì chạy song song với xe kia mà không chạm. */
  private room(who: Sight, dir: 1 | -1, v: number): number {
    const need = who.wide + this.half + ELBOW;
    for (const w of [0, 0.25, 0.5, 0.75]) if ([0, 0.6, 1.2].every((t) => { const s = who.s + v * t; return dir * (this.path(dir * w, s) - this.guess(who, s)) >= need; })) return w;
    return 1;
  }

  /** Chọn chỗ chạy theo chiều ngang: racing line, hoặc chuyển dần sang làn trái, làn phải để vượt và để chừa chỗ cho xe bên cạnh. */
  private steerSide(dt: number, me: Sight, v: number, want: number, others: readonly Sight[]): (s: number) => number {
    const { line, skill, temper, waves } = this, { track } = line;
    const wander = (Math.sin(this.clock * 0.53 + waves[0]!) + Math.sin(this.clock * 0.31 + waves[1]!)) * 0.5 * skill.stray * temper.stray;
    this.choosePass(dt, me, v, want, others);
    let target = 0, extra = 0, beside = 0, sum = 0;
    if (this.pass) {
      const { who, side } = this.pass; target = side * this.room(who, side, v);
      // Xe hỏng hoặc quay ngang chiếm rộng hơn một làn: lách thêm ra sát mép đường.
      if (this.pass.slow) { target = side; const gap = who.side + side * (who.wide + this.half + ELBOW) - this.path(side, who.s); if (side * gap > 0) extra = gap; }
    } else if (this.cooling) target = -1;
    // Xe đang ở ngay bên cạnh: chừa nguyên phần đường của nó, dù racing line đi qua đó.
    for (const other of others) {
      if (Math.abs(track.gap(other.s, me.s)) > me.long + other.long + 1.5) continue;
      const dir = me.side > other.side ? 1 : -1; beside += 1; sum += dir * this.room(other, dir, v);
    }
    if (beside > 0 && !this.pass?.slow) target = sum / beside;
    this.aim = target;
    // Chuyển làn êm: tốc độ dạt ngang tăng dần rồi giảm dần.
    const width = Math.max(Math.abs(this.path(1, me.s) - this.path(-1, me.s)), 2.5), rate = (1.8 + 0.06 * v) * (1 - 0.6 * this.load) / width;
    this.turn += clamp(clamp((target - this.weight) * 2.2, -rate, rate) - this.turn, -2 * dt, 2 * dt);
    this.weight = clamp(this.weight + this.turn * dt, -1, 1);
    this.extra += clamp(extra - this.extra, -2 * dt, 2 * dt);
    return (s) => clamp(this.path(this.weight, s) + wander + this.extra, line.at(line.low, s), line.at(line.high, s));
  }

  /** Quyết định vượt, giữ quyết định đó tới khi qua hẳn hoặc hết chỗ. */
  private choosePass(dt: number, me: Sight, v: number, want: number, others: readonly Sight[]): void {
    const { line } = this, { track } = line;
    this.held = this.state === "bám" ? this.held + dt : Math.max(this.held - dt * 2, 0); this.rest -= dt;
    // Sắp tới cua thì xếp hàng một, trừ khi xe kia chậm hẳn (hỏng, quay ngang).
    const isSlow = (who: Sight) => who.along < Math.min(want * 0.6 - 2, 6), twisty = Math.max(...[0.3, 1, 1.8, 2.6].map((t) => Math.abs(line.at(line.curve, me.s + v * t)))) > 1 / 75;
    const fits = (who: Sight, side: 1 | -1, slow: boolean) => {
      // Làn bên kia phải chạy được gần bằng tốc độ hiện tại, không thì sang đó chỉ thêm chậm.
      if (!slow && !this.pass && [0.4, 1, 1.6].some((t) => line.at((side > 0 ? this.left : this.right).speeds, me.s + v * t) < Math.min(v, who.along + 1))) return false;
      const need = who.wide + this.half + ELBOW - (this.pass ? 0.35 : 0.05), ds = track.gap(who.s, me.s), from = Math.max(ds - 4, 0);
      // Chỗ trống phải đủ rộng từ bây giờ tới lúc vượt xong.
      const span = Math.max(ds, 0) + who.along * clamp(ds / Math.max(v - who.along, 2), 0.3, 2) + me.long, lane = slow ? who.side + side * need : this.path(side, who.s);
      for (let k = 0; k <= 4; k += 1) {
        const s = me.s + from + (span - from) * k / 4;
        if (slow ? (side > 0 ? lane > line.at(line.high, s) + 0.3 : lane < line.at(line.low, s) - 0.3) : side * (this.path(side, s) - this.guess(who, s)) < need) return false;
      }
      return others.every((o) => {
        const d = track.gap(o.s, me.s);
        // Xe khác cũng đang lách qua vật cản thì cứ nối đuôi nó.
        if (o === who || (slow && d > me.long + o.long && o.along > who.along + 2)) return true;
        const wide = o.wide + me.wide + 0.2, inLane = Math.abs(o.side - lane) < wide || (o.side - me.side) * (o.side - lane) < 0;
        // Có xe trong làn định vượt: ngay cạnh, sắp vọt tới từ phía sau, hoặc chạy song song với xe kia.
        return !inLane || d < -(me.long + o.long + 1 + Math.max(o.along - v, 0) * 1.2) || d > Math.max(ds, 0) + who.long + o.long + 6 + Math.max(v - o.along, 0) * 0.8;
      });
    };
    // Vật cản đứng yên quan trọng hơn xe đang chạy ngay trước mũi: bỏ ý định vượt xe kia, chọn bên lách từ xa.
    if (this.pass && !this.pass.slow && others.some((o) => { const d = track.gap(o.s, me.s); return d > 0 && d < 20 + v * 2.6 && isSlow(o); })) this.pass = null;
    if (this.pass) {
      const { who, side } = this.pass, ds = track.gap(who.s, me.s), slow = this.pass.slow = isSlow(who); this.pass.age += dt;
      // Vượt mãi không lên được, hoặc tới cua mà vẫn ở phía sau: thôi, nhường xe kia rồi thử lại sau.
      if (ds > 1 && !slow && ((twisty && this.pass.age > 0.8 && v - who.along < 2.5) || (this.pass.age > 3 && v - who.along < 0.5))) { this.pass = null; this.held = 0; this.rest = 1.5; return; }
      if (ds < -(me.long + who.long + 1.5) || ds > 45 || (who.along > v + 3 && ds > me.long + who.long) || !fits(who, side, slow)) this.pass = null;
      else return;
    }
    let nearest: Sight | null = null, best = Infinity;
    for (const other of others) {
      const ds = track.gap(other.s, me.s), clear = ds - me.long - other.long, need = other.wide + me.wide + 0.3;
      if (ds < 0 || clear > 6 + v * 1.1 + Math.max(v - other.along, 0) * 1.5 || ds - (isSlow(other) ? 200 : 0) > best) continue;
      if (Math.abs(other.side - this.path(this.weight, other.s)) > need && Math.abs(other.side - me.side) > need) continue;
      nearest = other; best = ds - (isSlow(other) ? 200 : 0);
    }
    if (!nearest) return;
    const who = nearest, slow = isSlow(who);
    // Muốn vượt thì phải đang lao nhanh hơn hẳn, hoặc bị cản đủ lâu; chỉ bám đuôi khi hai xe ngang sức.
    if (!slow && (this.rest > 0 || twisty || who.along > want - this.temper.bold || (v - who.along < 1 + this.temper.bold && this.held < this.temper.bold))) return;
    // Ưu tiên bên ít phải dạt ngang và chạy nhanh hơn ở đoạn tới.
    const cost = (side: 1 | -1) => { const lane = side > 0 ? this.left : this.right; return Math.abs(this.path(side, who.s) - me.side) - 0.3 * line.at(lane.speeds, me.s + v * 2); };
    const sides = ([1, -1] as const).filter((side) => fits(who, side, slow)).sort((a, b) => cost(a) - cost(b));
    if (sides.length > 0) this.pass = { who, side: sides[0]!, age: 0, slow };
  }

  /** Tốc độ được phép: theo bảng, theo đường đang chọn, và không đâm vào xe phía trước. */
  private keepClear(me: Sight, v: number, side: (s: number) => number, others: readonly Sight[], want: number): number {
    const { track } = this.line;
    let limit = want;
    this.state = this.pass ? "vượt" : "chạy"; this.past = null;
    if (Math.abs(this.extra) > 0.4) {
      for (let d = v * 0.1; d < 15 + v * v / (2 * this.brake); d += 4) limit = Math.min(limit, Math.sqrt(this.pace(me.s + d) ** 2 + 2 * this.brake * 0.85 * Math.max(d - v * 0.1, 0)));
    }
    for (const other of others) {
      const ds = track.gap(other.s, me.s);
      if (ds < 0 || ds > 20 + v * v / 10) continue;
      const need = me.wide + other.wide + 0.15, clear = ds - me.long - other.long, sideThere = side(other.s);
      const now = Math.abs(other.side - me.side) < need, then = Math.abs(other.side + other.across * 0.3 - sideThere) < this.half + other.wide + 0.15;
      if (!now && !then && clear >= -1) continue;
      if (clear < -1) { // đang song song: xe nào nhô mũi lên trước thì được đi trước
        if (ds > 0.8 && !this.pass && Math.abs(other.side - this.path(0, other.s)) < need) limit = Math.min(limit, Math.max(other.along - 1.5, 1));
        continue;
      }
      // Đã dạt ra đủ để kịp né thì chưa cần phanh.
      if (!then && clear > Math.abs(Math.abs(other.side - me.side) - need) / Math.min(1.6 + 0.09 * v, 0.45 * v + 0.05) * Math.max(v - other.along, 0.05) + 1) continue;
      const lead = Math.max(other.along, 0), keep = Math.max(lead < 1.5 ? STAND_OFF : 0, 1 + this.temper.gap * v), spare = clear - keep;
      const safe = spare > 0 ? Math.sqrt(lead * lead + 2 * this.brake * 0.7 * spare) : Math.max(lead + spare * 0.8, 0);
      if (safe < limit) { limit = safe; if (this.state === "chạy") this.state = "bám"; if (lead < 1.5) this.past = other; }
    }
    return limit;
  }

  private watchProgress(dt: number, travel: number): void {
    if (Math.abs(travel - this.mark) > STUCK_METRES) { this.mark = travel; this.still = 0; if (this.backing <= 0) this.tries = 0; } else this.still += dt;
    this.stuck = this.still > STUCK_LIMIT;
  }

  /** Vướng tường hoặc nằm ngang đường: lùi một đoạn, bẻ lái ngược lại, rồi tiến. Trả về true khi đang lùi. */
  private backOut(dt: number, car: Vehicle, me: Sight, angle: number, limit: number, others: readonly Sight[]): boolean {
    const { controls, past } = this, { track } = this.line, speed = Math.abs(car.velocity.z);
    const boxed = past !== null && track.gap(past.s, me.s) - past.long - me.long < CRAMPED, tail = others.some((o) => { const d = track.gap(me.s, o.s) - o.long - me.long; return d > -1 && d < 2.5 && Math.abs(o.side - me.side) < o.wide + me.wide; });
    if (this.backing > 0 && tail) this.backing = 0;
    if (this.backing > 0) {
      this.backing -= dt; this.state = "gỡ kẹt";
      controls.throttle = 0; controls.brake = 0.8; controls.steer = clamp(-angle * 2, -1, 1);
      return true;
    }
    this.jammed = speed < 0.8 && !tail && (limit > 2 || boxed) ? this.jammed + dt : Math.max(0, this.jammed - dt * 2);
    if (this.jammed < JAMMED_AFTER) return false;
    this.jammed = 0; this.tries += 1; this.backing = (boxed || this.pass?.slow ? 1.5 : 0.8) + 0.3 * this.tries;
    return true;
  }
}
