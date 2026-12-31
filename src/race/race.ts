import type RAPIER from "@dimforge/rapier3d-compat";
import type { CarModel } from "../vehicle/cars";
import { type Controls, NO_INPUT, Vehicle } from "../vehicle/vehicle";
import { AiDriver, type Level, seeded, type Sight, SKILLS, TEMPERS, type Temper } from "./aiDriver";
import { LapTracker } from "./lapTracker";
import type { RacingLine } from "./racingLine";
import type { GridSlot, Spot, Track } from "./track";

/** Số vòng, số xe AI, giây đếm ngược. */
export const RACE_LAPS = 3, RIVALS = 5;
const COUNTDOWN = 3;
/** Ghi giờ mỗi xe đi qua từng đoạn dài chừng này (m), để tính khoảng cách bằng giây. */
const STAMP = 5;
const HELD: Readonly<Controls> = { ...NO_INPUT, handbrake: true };

export interface Racer {
  readonly name: string; readonly trait: string; readonly color: string; readonly model: CarModel; readonly you: boolean;
  readonly car: Vehicle; readonly tracker: LapTracker;
  /** null khi người chơi tự lái. */
  driver: AiDriver | null;
  readonly sight: Sight;
  /** Hạng hiện tại, bắt đầu từ 1. */
  place: number;
  /** Tổng số mét đã đi trong cả cuộc đua. Âm là còn đứng sau vạch xuất phát. */
  progress: number;
  /** Giây lúc cán đích (chưa kể phạt), null nếu chưa tới. */
  finish: number | null;
  fine: number; laps: number[];
  /** Số lần được đặt lại về đường. */
  resets: number;
  readonly stamps: Float32Array; stamped: number;
}

export type MeetingEvent =
  | { kind: "count"; left: number } | { kind: "go" }
  | { kind: "lap"; who: Racer; lap: number; time: number }
  | { kind: "cut"; who: Racer; seconds: number }
  /** Xe đã được đặt sang chỗ khác. `forced` là trọng tài kéo về, không phải người chơi nhấn R. */
  | { kind: "return"; who: Racer; forced: boolean }
  | { kind: "finish"; who: Racer };

export interface RaceSetup { level: Level; /** Xe đối thủ: cùng loại với người chơi, hoặc trộn cả ba loại. */ mixed: boolean; rivals?: number; seed?: number }

/** Thứ tự xe đối thủ khi trộn: đủ cả ba loại, không phụ thuộc người chơi đi xe gì. */
export function rivalCars(cars: readonly CarModel[], mine: CarModel, mixed: boolean, count: number): CarModel[] {
  return Array.from({ length: count }, (_, i) => (mixed ? cars[(cars.indexOf(mine) + 1 + i) % cars.length]! : mine));
}

/** Đuôi của người lái: xáo thứ tự tính cách mỗi cuộc đua, nên không phải lúc nào cũng người đó đứng đầu hàng. */
function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { const k = Math.floor(random() * (i + 1)); [out[i], out[k]] = [out[k]!, out[i]!]; }
  return out;
}

/** Một cuộc đua nhiều xe. Không biết gì về hình ảnh: main.ts vẽ, tests/races.test.ts chạy không cần trình duyệt. */
export class Race {
  readonly racers: Racer[] = [];
  /** Xếp theo hạng. */
  readonly order: Racer[];
  readonly events: MeetingEvent[] = [];
  clock = 0;
  private wait = COUNTDOWN;
  private shown = COUNTDOWN + 1;
  private readonly sights: Map<Racer, Sight[]>;

  constructor(readonly track: Track, world: RAPIER.World, player: Vehicle, readonly mine: CarModel, cars: readonly CarModel[], lines: (car: CarModel) => RacingLine, readonly setup: RaceSetup) {
    const seed = setup.seed ?? Math.floor(Math.random() * 1e9), random = seeded(seed), count = setup.rivals ?? RIVALS;
    const tempers = shuffled(TEMPERS, random), models = rivalCars(cars, mine, setup.mixed, count);
    models.forEach((model, i) => {
      const temper = tempers[i % tempers.length]!, line = lines(model), rival = new Vehicle(world, structuredClone(model.spec)); rival.surface = line.surface;
      this.add(temper.name, temper.trait, temper.color, model, rival, new AiDriver(line, SKILLS[setup.level], temper, seeded(seed + 101 * (i + 1))));
    });
    // Người chơi xuất phát cuối hàng.
    this.add("Bạn", "", "#ffffff", mine, player, null);
    this.order = [...this.racers];
    this.sights = new Map(this.racers.map((me) => [me, this.racers.filter((r) => r !== me).map((r) => r.sight)]));
    this.lines = lines;
    this.racers.forEach((racer, i) => { const { x, y, z, heading } = track.grid[i]!; racer.car.place({ x, y, z }, heading); racer.tracker.start(x, z); this.look(racer); racer.progress = racer.tracker.travel; racer.driver?.restart(racer.progress); });
    this.rank();
  }
  private readonly lines: (car: CarModel) => RacingLine;

  get you(): Racer { return this.racers.at(-1)!; }
  get running(): boolean { return this.wait <= 0; }
  get done(): boolean { return this.racers.every((r) => r.finish !== null); }

  /** Bỏ các xe AI khỏi thế giới vật lý. Xe người chơi thuộc về nơi tạo ra nó. */
  dispose(): void { for (const { car, you } of this.racers) if (!you) car.dispose(); }

  /** Giao xe người chơi cho máy lái, dùng khi về đích và trong bài thử. */
  takeOver(level: Level = this.setup.level, temper: Temper = TEMPERS[1]!, seed = 7): AiDriver {
    const { you } = this; you.driver = new AiDriver(this.lines(you.model), SKILLS[level], temper, seeded(seed)); you.driver.restart(you.progress);
    return you.driver;
  }

  /** Gọi trước world.step(): mọi xe nhận lệnh lái. */
  drive(dt: number, player: Controls): void {
    for (const racer of this.racers) {
      const { car, driver, sight, progress } = racer;
      car.step(dt, !this.running ? HELD : driver ? driver.update(dt, car, sight, progress, this.sights.get(racer)!) : player);
    }
  }

  /** Gọi sau world.step(): đếm vòng, xếp hạng, cán đích, gỡ kẹt. */
  step(dt: number): void {
    for (const { car } of this.racers) car.afterStep();
    if (!this.running) {
      this.wait -= dt;
      const left = Math.ceil(this.wait - 1e-6);
      if (left < this.shown) { this.shown = left; this.events.push(left > 0 ? { kind: "count", left } : { kind: "go" }); }
      if (left <= 0) this.wait = 0;
      return;
    }
    this.clock += dt;
    for (const racer of this.racers) this.judge(dt, racer);
    this.rank();
    for (const racer of this.racers) if (racer.driver?.stuck) this.free(racer, racer.driver);
  }

  /** Người chơi nhấn R. */
  giveUp(): void { if (this.running && this.you.finish === null) { this.you.tracker.giveUp(); this.referee(this.you); } }

  /** Khoảng cách tới một xe ở phía trước, tính bằng giây: xe đó đã đi qua đúng chỗ này bao lâu rồi. null khi chưa có số liệu. */
  secondsBehind(me: Racer, ahead: Racer): number | null {
    const at = Math.floor(me.progress / STAMP);
    if (at < 0 || at >= ahead.stamped || me.finish !== null) return null;
    return Math.max((me.stamped > at ? me.stamps[at]! : this.clock) - ahead.stamps[at]!, 0);
  }

  /** Bảng kết quả: xe đã về đích xếp theo tổng thời gian kể cả phạt, xe còn chạy xếp sau theo vị trí. */
  results(): Racer[] {
    const total = (r: Racer) => r.finish! + r.fine;
    return [...this.order].sort((a, b) => (a.finish !== null && b.finish !== null ? total(a) - total(b) : a.finish !== null ? -1 : b.finish !== null ? 1 : a.place - b.place));
  }

  private add(name: string, trait: string, color: string, model: CarModel, car: Vehicle, driver: AiDriver | null): void {
    const sight: Sight = { s: 0, side: 0, along: 0, across: 0, long: 2, wide: 1 }, stamps = new Float32Array(Math.ceil(this.track.length * RACE_LAPS / STAMP) + 1);
    const racer: Racer = { name, trait, color, model, you: driver === null, car, driver, sight, place: 0, progress: 0, finish: null, fine: 0, laps: [], resets: 0, stamps, stamped: 0,
      tracker: new LapTracker(this.track, (s) => this.freeSpot(s, racer), 0) };
    this.racers.push(racer);
  }

  /** Cập nhật những gì người khác thấy ở xe này. */
  private look({ car, tracker, sight }: Racer): void {
    const { track } = this, { s, side } = tracker.spot, heading = track.heading(s), dx = Math.sin(heading), dz = Math.cos(heading), v = car.body.linvel();
    sight.s = s; sight.side = side; sight.along = v.x * dx + v.z * dz; sight.across = v.x * dz - v.z * dx;
    const { halfWidth, nose, tail } = car.spec.shape, half = (nose + tail) / 2, turn = car.heading - heading, c = Math.abs(Math.cos(turn)), sn = Math.abs(Math.sin(turn));
    sight.long = half * c + halfWidth * sn; sight.wide = halfWidth * c + half * sn;
  }

  private judge(dt: number, racer: Racer): void {
    const { car, tracker, stamps } = racer, { x, z } = car.current.position, v = car.body.linvel();
    tracker.step(dt, x, z, v.x, v.z, car.heading);
    this.referee(racer);
    this.look(racer);
    racer.progress = (tracker.lap - 1) * this.track.length + tracker.travel;
    while (racer.stamped < stamps.length && racer.progress >= racer.stamped * STAMP) stamps[racer.stamped++] = this.clock;
  }

  private referee(racer: Racer): void {
    const { tracker, car, driver } = racer;
    for (const event of tracker.events) {
      if (racer.finish !== null && event.kind !== "return") continue;
      if (event.kind === "cut") { racer.fine += event.seconds; this.events.push({ kind: "cut", who: racer, seconds: event.seconds }); }
      else if (event.kind === "return") {
        car.place(event.spot, event.spot.heading); racer.resets += 1; driver?.restart((tracker.lap - 1) * this.track.length + tracker.travel);
        this.events.push({ kind: "return", who: racer, forced: event.forced });
      } else if (event.kind === "lap") {
        const { lap, time, penalty } = event.result; racer.laps.push(time - penalty);
        this.events.push({ kind: "lap", who: racer, lap, time: time - penalty });
        if (lap < RACE_LAPS) continue;
        racer.finish = racer.laps.reduce((a, b) => a + b, 0);
        if (racer.driver) racer.driver.cooling = true; else this.takeOver("easy").cooling = true;
        this.events.push({ kind: "finish", who: racer });
      }
    }
    tracker.events.length = 0;
  }

  /** Hạng: ai cán đích trước đứng trước, còn lại ai đi được xa hơn đứng trước. */
  private rank(): void {
    this.order.sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || b.progress - a.progress);
    this.order.forEach((racer, i) => {
      racer.place = i + 1;
      const next = this.order[i + 1];
      if (racer.driver) racer.driver.lead = next && next.finish === null ? this.secondsBehind(next, racer) ?? 0 : 0;
    });
  }

  /** Xe AI kẹt quá lâu: đặt lại ngay tại đó; nếu bị xe khác nằm chắn ngang thì đặt qua khỏi xe đó. */
  private free(racer: Racer, driver: AiDriver): void {
    const { tracker, car } = racer, blocked = driver.past, from = blocked ? blocked.s + blocked.long + racer.sight.long + 3 : tracker.spot.s;
    const slot: GridSlot = tracker.relocate(this.freeSpot(from, racer, blocked ? 1 : -1));
    car.place(slot, slot.heading); racer.resets += 1; this.look(racer);
    racer.progress = (tracker.lap - 1) * this.track.length + tracker.travel; driver.restart(racer.progress);
    this.events.push({ kind: "return", who: racer, forced: true });
  }

  /** Chỗ trống gần mét thứ `s`, tìm dần về một phía. Không bao giờ trúng xe khác; tránh cả chỗ có xe đang lao tới từ phía sau. */
  private freeSpot(s: number, me: Racer, step: 1 | -1 = -1): Spot {
    const { track } = this, half = me.car.spec.shape.halfWidth, others = this.racers.filter((r) => r !== me);
    let fallback: Spot | null = null;
    for (let back = 0; back < 60; back += 3) {
      const at = track.wrap(s + step * back), room = Math.min(track.left[Math.floor(at)]!, track.right[Math.floor(at)]!) - half - 0.6;
      for (const share of [0, -1, 1, -0.5, 0.5]) {
        const side = share * Math.max(room, 0), spot = { s: at, side };
        const near = (r: Racer, before: number, after: number, wide: number) => { const d = track.gap(r.sight.s, at); return d > -before && d < after && Math.abs(r.sight.side - side) < r.sight.wide + half + wide; };
        if (others.some((r) => near(r, r.sight.long + 4, r.sight.long + 4, 0.5))) continue;
        fallback ??= spot;
        if (!others.some((r) => near(r, r.sight.long + 4 + Math.max(r.sight.along, 0) * 2, r.sight.long + 4, 0.6))) return spot;
      }
    }
    return fallback ?? { s: track.wrap(s + step * 60), side: 0 };
  }
}
