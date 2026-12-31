import type { CarEvent } from "../vehicle/vehicle";
import type { SkyId } from "../view/weatherKinds";
import { type EngineState, EngineVoice } from "./engineVoice";
import { type Sounds, source } from "./sounds";

export interface Volumes { /** 0..1 */ master: number; engine: number; effects: number; music: number; /** Nút bật tắt nhạc. */ musicOn: boolean }
export interface Place { x: number; y: number; z: number }
/** Mọi thứ cần biết về xe mình để làm tiếng. */
export interface OwnCar extends EngineState {
  id: string; gear: number; kmh: number; volume: number;
  /** Từng bánh: có chạm đất không, tốc độ trượt (m/s). */ wheels: readonly { contact: boolean; scrub: number }[];
}
export interface OtherCar extends EngineState { /** Đối tượng giữ nguyên suốt cuộc đua, để nhận ra cùng một xe. */ key: object; id: string; position: Place; velocity: Place }
export interface Scene {
  own: OwnCar; others: readonly OtherCar[]; ear: { position: Place; forward: Place; velocity: Place };
  sky: SkyId; inside: boolean; /** Đang ngồi menu, đang lái, đang bay ngắm phố, hay đang tạm dừng. */ mode: "menu" | "drive" | "fly" | "pause";
  /** Cách mép hồ bao nhiêu mét; vị trí khán giả, null khi không có khán giả. */ shore: number; crowd: Place | null;
}

/** Số xe đối thủ được phát tiếng máy cùng lúc. */
export const HEARD = 3;
const SOUND_SPEED = 340;
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const distance = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Chọn các xe gần tai nhất. Xe đang được phát chỉ nhường chỗ khi xe khác gần hơn hẳn 4 m, để tiếng không nhảy qua nhảy lại. */
export function nearest<T extends { key: object; position: Place }>(cars: readonly T[], ear: Place, playing: ReadonlySet<object>): T[] {
  return cars.map((car) => ({ car, far: distance(car.position, ear) - (playing.has(car.key) ? 4 : 0) })).sort((a, b) => a.far - b.far).slice(0, HEARD).map(({ car }) => car);
}

/** Cong mềm rồi chạm 0,98: tín hiệu có to tới đâu cũng không bị cắt vuông. Dưới 0,6 giữ nguyên. */
export function softClip(x: number): number { const size = Math.abs(x); return size < 0.6 ? x : Math.sign(x) * (0.6 + 0.38 * Math.tanh((size - 0.6) / 0.38)); }

interface Loop { gain: GainNode; node: AudioBufferSourceNode }

/** Bàn trộn: ba nhánh động cơ, hiệu ứng, nhạc; nhánh ngoài xe qua bộ lọc cabin; cuối cùng là bộ ghìm đỉnh. */
export class Mixer {
  private readonly master: GainNode; private readonly engine: GainNode; private readonly effects: GainNode; private readonly music: GainNode;
  /** Tiếng của cuộc chạy: tắt khi tạm dừng hoặc ở menu. Hai cổng riêng cho động cơ và hiệu ứng. */
  private readonly runEngine: GainNode; private readonly runEffects: GainNode;
  /** Vỏ cabin: ngồi trong xe thì tiếng ngoài đục và nhỏ đi. Tiếng máy lọt vào qua vách nên có bộ lọc riêng. */
  private readonly shells: { filter: BiquadFilterNode; gain: GainNode; dull: number; quiet: number }[] = [];
  private readonly loops: Record<"gio" | "lan" | "uot" | "que" | "rit" | "pho" | "chim" | "dem" | "mua" | "noc" | "khanGia" | "nhac", Loop>;
  private own: { id: string; voice: EngineVoice; gear: number; load: number } | null = null;
  private readonly rivals = new Map<object, { voice: EngineVoice; gain: GainNode; panner: PannerNode }>();
  private readonly crowdAt: PannerNode;
  private scraping = 0; private lastHit = -1; private cheering = 0; private random = 0.37;
  /** Giá trị đang nhắm tới của từng núm, để không đặt lại núm nào khi nó không đổi. */
  private readonly aims = new Map<AudioParam, number>();

  constructor(readonly context: BaseAudioContext, private readonly sounds: Sounds, private readonly volumes: Volumes, out: AudioNode = context.destination) {
    const gain = (value: number, to: AudioNode) => { const node = context.createGain(); node.gain.value = value; node.connect(to); return node; };
    const curve = new Float32Array(4097); for (let i = 0; i < curve.length; i += 1) curve[i] = softClip((i / 2048 - 1) * 2);
    // WaveShaper chỉ nhận -1..1 nên chia đôi trước khi vào; đường cong trên đã tính cho khoảng -2..2.
    const clip = context.createWaveShaper(); clip.curve = curve; clip.connect(out);
    const half = gain(0.5, clip), limit = context.createDynamicsCompressor(); limit.threshold.value = -9; limit.knee.value = 8; limit.ratio.value = 10; limit.attack.value = 0.004; limit.release.value = 0.18; limit.connect(half);
    this.master = gain(0.8, limit); this.engine = gain(1, this.master); this.effects = gain(1, this.master); this.music = gain(0, this.master);
    const shell = (to: AudioNode, dull: number, quiet: number) => { const out = gain(1, to), filter = context.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 20000; filter.Q.value = 0.4; filter.connect(out); this.shells.push({ filter, gain: out, dull, quiet }); return filter; };
    this.runEngine = gain(0, shell(this.engine, 1150, 0.8)); this.runEffects = gain(0, shell(this.effects, 900, 0.62));
    const outdoor = shell(this.effects, 700, 0.42);
    this.crowdAt = this.place(outdoor, 25);
    const loop = (sheet: string, key: string, to: AudioNode, from = 0): Loop => { const { node, play } = source(context, sounds, sheet, key), level = gain(0, to); node.connect(level); play(0, from); return { gain: level, node }; };
    this.loops = {
      gio: loop("duong", "gio", this.runEffects), lan: loop("duong", "lan", this.runEffects, 0.3), uot: loop("duong", "uot", this.runEffects, 0.6), que: loop("duong", "que", this.runEffects), rit: loop("lop-rit", "dai", this.runEffects),
      pho: loop("nen-pho", "lap", outdoor), chim: loop("nen-chim", "lap", outdoor), dem: loop("nen-dem", "lap", outdoor), mua: loop("nen-mua", "lap", outdoor), noc: loop("nen-noc", "lap", this.effects), khanGia: loop("nen-khan-gia", "lap", this.crowdAt), nhac: loop("nhac-menu", "lap", this.music),
    };
  }

  private place(to: AudioNode, reference: number): PannerNode {
    const panner = this.context.createPanner(); panner.panningModel = "equalpower"; panner.distanceModel = "inverse"; panner.refDistance = reference; panner.rolloffFactor = 1.25; panner.maxDistance = 400; panner.connect(to); return panner;
  }
  private move(node: PannerNode, { x, y, z }: Place): void { const now = this.context.currentTime; node.positionX.setTargetAtTime(x, now, 0.02); node.positionY.setTargetAtTime(y, now, 0.02); node.positionZ.setTargetAtTime(z, now, 0.02); }
  private dice(): number { this.random = (this.random * 997.13 + 0.417) % 1; return this.random; }

  /** Phát một tiếng ngắn trong file `va`. */
  shot(key: string, level: number, rate = 1, to: AudioNode = this.runEffects): void {
    const { node, play } = source(this.context, this.sounds, "va", key), gain = this.context.createGain();
    gain.gain.value = level; node.playbackRate.value = rate; node.connect(gain).connect(to); play(); node.onended = () => gain.disconnect();
  }

  /** Bíp đếm ngược, `high` là tiếng xuất phát. Không qua vỏ cabin vì là tiếng của giao diện. */
  beep(high: boolean): void { this.shot(high ? "chay" : "dem", 0.75, 1, this.effects); }
  /** Khán giả reo to lên trong vài giây. */
  cheer(): void { this.cheering = 1; }

  /** Tiếng va theo lực. @param near 1 là ngay tại xe mình, nhỏ dần khi cú va ở xa. */
  hit({ kind, force }: Pick<CarEvent, "kind" | "force">, near = 1): void {
    if (kind === "scrape") { if (near === 1) this.scraping = 0.12; return; }
    const now = this.context.currentTime, hard = kind === "wall" || kind === "car", part = clamp(force / (kind === "car" ? 7 : hard ? 9 : 5), 0, 1);
    if (now - this.lastHit < 0.06 || part * near < 0.05) return;
    this.lastHit = now; const pick = 1 + Math.floor(this.dice() * (hard ? 2 : 3)), rate = 0.92 + this.dice() * 0.16;
    if (hard) this.shot(`${part > 0.45 ? "manh" : "nhe"}${pick}`, near * (0.25 + 0.95 * part), rate * (1.08 - 0.16 * part)); else this.shot(`via${pick}`, near * (0.2 + 0.7 * part), rate);
  }

  update(dt: number, scene: Scene): void {
    const { own, others, ear, sky, inside, mode, shore, crowd } = scene, { context, volumes, loops } = this, now = context.currentTime, wet = sky === "mua", driving = mode === "drive";
    const set = (param: AudioParam, value: number, time = 0.05) => { if (Math.abs((this.aims.get(param) ?? NaN) - value) < 1e-4) return; this.aims.set(param, value); param.setTargetAtTime(value, now, time); };
    // Thanh trượt nghe theo bình phương cho giống tai: 50% nghe khoảng một nửa.
    set(this.master.gain, 0.8 * volumes.master ** 2); set(this.engine.gain, volumes.engine ** 2); set(this.effects.gain, volumes.effects ** 2);
    set(this.music.gain, volumes.musicOn && mode === "menu" ? volumes.music ** 2 * 1.1 : 0, mode === "menu" ? 0.6 : 0.25); set(loops.nhac.gain.gain, 1);
    set(this.runEngine.gain, driving ? 1 : 0, 0.04); set(this.runEffects.gain, driving ? 1 : 0, 0.04);
    for (const { filter, gain, dull, quiet } of this.shells) { set(filter.frequency, inside && driving ? dull : 20000, 0.06); set(gain.gain, inside && driving ? quiet : 1, 0.06); }

    // Tai đặt ở camera.
    const { listener } = context, { position: at, forward } = ear;
    if (listener.positionX) { set(listener.positionX, at.x, 0.02); set(listener.positionY, at.y, 0.02); set(listener.positionZ, at.z, 0.02); set(listener.forwardX, forward.x, 0.02); set(listener.forwardY, forward.y, 0.02); set(listener.forwardZ, forward.z, 0.02); }
    else { listener.setPosition(at.x, at.y, at.z); listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0); }

    // ---- máy xe mình
    if (this.own?.id !== own.id) { if (this.own) { this.aims.delete(this.own.voice.out.gain); this.own.voice.dispose(); } const voice = new EngineVoice(context, this.sounds, own.id, own); voice.out.connect(this.runEngine); this.own = { id: own.id, voice, gear: own.gear, load: own.load }; }
    const mine = this.own; mine.voice.update(dt, own); set(mine.voice.out.gain, 1.05 * own.volume);
    if (driving) {
      if (own.gear !== mine.gear && own.gear > 0 && mine.gear > 0) this.shot(`so-${own.id}`, own.id === "sport" ? 0.32 + 0.3 * own.load : 0.3, 0.95 + this.dice() * 0.1, this.runEngine);
      // Thể thao nhả ga ở vòng tua cao thì ống xả nổ lách tách.
      else if (own.id === "sport" && mine.load > 0.6 && own.load < 0.1 && own.rpm > 4800) this.shot(`no${1 + Math.floor(this.dice() * 3)}`, 0.34, 0.9 + this.dice() * 0.25, this.runEngine);
    }
    mine.gear = own.gear; mine.load = own.load;

    // ---- máy ba xe đối thủ gần nhất
    const chosen = driving ? nearest(others, at, new Set(this.rivals.keys())) : [];
    for (const [key, { voice, gain }] of this.rivals) if (!chosen.some((car) => car.key === key)) { voice.dispose(); this.rivals.delete(key); this.aims.delete(gain.gain); gain.gain.setTargetAtTime(0, now, 0.06); setTimeout(() => gain.disconnect(), 600); }
    for (const car of chosen) {
      let rival = this.rivals.get(car.key);
      if (!rival) {
        const panner = this.place(this.runEngine, 5), gain = context.createGain(), voice = new EngineVoice(context, this.sounds, car.id, car, true); gain.gain.value = 0; voice.out.connect(gain).connect(panner);
        panner.positionX.value = car.position.x; panner.positionY.value = car.position.y; panner.positionZ.value = car.position.z; this.rivals.set(car.key, rival = { voice, gain, panner });
      }
      const far = Math.max(distance(car.position, at), 1), toward = ((car.position.x - at.x) * (car.velocity.x - ear.velocity.x) + (car.position.z - at.z) * (car.velocity.z - ear.velocity.z)) / far;
      rival.voice.update(dt, car, clamp(SOUND_SPEED / (SOUND_SPEED + toward), 0.8, 1.25)); this.move(rival.panner, car.position); set(rival.gain.gain, 0.95, 0.08);
    }

    // ---- lốp, gió, quệt
    const touching = own.wheels.filter(({ contact }) => contact).length / own.wheels.length, speed = Math.abs(own.kmh), scrub = own.wheels.reduce((sum, wheel) => sum + (wheel.contact ? Math.max(wheel.scrub - 1.5, 0) : 0), 0), slide = clamp(scrub / 16, 0, 1);
    this.scraping = Math.max(0, this.scraping - dt);
    set(loops.rit.gain.gain, slide ** 0.8 * (wet ? 0.16 : 0.62), 0.04); set(loops.rit.node.playbackRate, 0.88 + 0.22 * clamp(scrub / 30, 0, 1) + 0.0008 * speed, 0.06);
    set(loops.lan.gain.gain, touching * clamp(speed / 150, 0, 1) ** 0.9 * 0.5); set(loops.lan.node.playbackRate, 0.7 + speed / 260);
    set(loops.uot.gain.gain, wet ? touching * clamp(speed / 130, 0, 1) * 0.55 + slide * 0.35 : 0); set(loops.uot.node.playbackRate, 0.8 + speed / 500);
    set(loops.gio.gain.gain, clamp(speed / 210, 0, 1.2) ** 1.8 * 0.95, 0.1); set(loops.gio.node.playbackRate, 0.75 + speed / 330, 0.1);
    set(loops.que.gain.gain, this.scraping > 0 ? 0.15 + clamp(speed / 120, 0, 0.5) : 0, 0.025);

    // ---- không khí: chim và côn trùng ở hàng cây ven hồ, xa hồ thì nghe phố rõ hơn
    const tree = 1 / (1 + (Math.max(shore, 0) / 45) ** 2), calm = mode === "pause" ? 0.35 : mode === "menu" ? 0.6 : 1;
    this.cheering = Math.max(0, this.cheering - dt / 3.5);
    set(loops.pho.gain.gain, calm * (0.34 + 0.22 * (1 - tree)) * (sky === "dem" ? 0.75 : wet ? 0.6 : 1), 0.4);
    set(loops.chim.gain.gain, calm * (sky === "trua" ? 0.5 : sky === "hoanghon" ? 0.38 : 0) * (0.15 + 0.85 * tree), 0.4);
    set(loops.dem.gain.gain, calm * (sky === "dem" ? 0.36 : 0) * (0.2 + 0.8 * tree), 0.4);
    set(loops.mua.gain.gain, calm * (wet ? 0.7 : 0), 0.4); set(loops.noc.gain.gain, wet && inside && driving ? 0.42 : 0, 0.1);
    set(loops.khanGia.gain.gain, crowd ? calm * (0.7 + 0.8 * this.cheering) : 0, 0.3); if (crowd) this.move(this.crowdAt, crowd);
  }

  /** Số nguồn tiếng máy đang phát, cho bài thử. */
  get voices(): number { return (this.own ? 1 : 0) + this.rivals.size; }
}
