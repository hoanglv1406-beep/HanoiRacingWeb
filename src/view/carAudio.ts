import type { CarEvent, Vehicle } from "../vehicle/vehicle";

/** Tiếng va và lốp rít tạm thời, tổng hợp bằng WebAudio, không cần file. Tiếng máy và âm thanh thật làm ở GĐ5. */
export class CarAudio {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private squeal!: GainNode;
  private squealTone!: BiquadFilterNode;
  private scrape!: GainNode;
  private noise!: AudioBuffer;
  private lastHit = 0;
  /** Âm lượng chung trong Cài đặt, nhân với âm lượng riêng của xe. */
  level = 1;
  private scraping = 0;

  constructor() {
    // Trình duyệt chỉ cho phát tiếng sau khi người chơi bấm phím hoặc chuột. Mở loa mất khoảng 45 ms nên phải bắt được
    // ngay phím đầu tiên trong menu (capture: trước khi menu giữ phím lại), không để tới lúc đang chạy.
    const wake = () => { this.start(); void this.context?.resume(); };
    window.addEventListener("keydown", wake, { once: true, capture: true });
    window.addEventListener("pointerdown", wake, { once: true, capture: true });
  }

  private start(): void {
    if (this.context) return;
    const context = this.context = new AudioContext(), rate = context.sampleRate;
    this.noise = context.createBuffer(1, rate * 2, rate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    this.master = context.createGain();
    this.master.connect(context.createDynamicsCompressor()).connect(context.destination);
    const loop = (type: BiquadFilterType, frequency: number, q: number) => {
      const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
      source.buffer = this.noise; source.loop = true; gain.gain.value = 0;
      Object.assign(filter, { type }); filter.frequency.value = frequency; filter.Q.value = q;
      source.connect(filter).connect(gain).connect(this.master); source.start();
      return { filter, gain };
    };
    ({ gain: this.squeal, filter: this.squealTone } = loop("bandpass", 950, 9));
    ({ gain: this.scrape } = loop("highpass", 2600, 0.7));
  }

  /** "chưa mở", hoặc trạng thái của trình duyệt: running, suspended. */
  get state(): string { return this.context?.state ?? "chưa mở"; }

  /** Tiếng bíp đếm ngược, `high` là tiếng xuất phát. */
  beep(high: boolean): void {
    const { context } = this;
    if (!context) return;
    const now = context.currentTime, long = high ? 0.55 : 0.16, tone = context.createOscillator(), gain = context.createGain();
    tone.type = "triangle"; tone.frequency.value = high ? 880 : 440;
    gain.gain.setValueAtTime(0.5, now); gain.gain.setValueAtTime(0.5, now + long * 0.6); gain.gain.exponentialRampToValueAtTime(0.001, now + long);
    tone.connect(gain).connect(this.master); tone.start(now); tone.stop(now + long);
  }

  /** @param near 1 là ngay tại xe mình, nhỏ dần khi cú va ở xa. */
  hit({ kind, force }: CarEvent, near = 1): void {
    const { context } = this;
    if (!context) return;
    if (kind === "scrape") { if (near === 1) this.scraping = 0.12; return; }
    const hard = kind === "wall" || kind === "car";
    const now = context.currentTime, loud = (hard ? Math.min(force / (kind === "car" ? 7 : 9), 1) : Math.min(force / 5, 0.6)) * near;
    if (now - this.lastHit < 0.05 || loud < 0.05) return;
    this.lastHit = now;
    const long = hard ? 0.16 + loud * 0.3 : 0.14;
    const burst = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
    burst.buffer = this.noise; filter.type = "lowpass"; filter.frequency.value = hard ? (kind === "car" ? 800 : 500) + loud * 2600 : 380;
    gain.gain.setValueAtTime(loud, now); gain.gain.exponentialRampToValueAtTime(0.001, now + long);
    burst.connect(filter).connect(gain).connect(this.master); burst.start(now, Math.random()); burst.stop(now + long);
    const thump = context.createOscillator(), body = context.createGain();
    thump.frequency.setValueAtTime(hard ? 110 : 85, now); thump.frequency.exponentialRampToValueAtTime(38, now + long);
    body.gain.setValueAtTime(loud * 0.9, now); body.gain.exponentialRampToValueAtTime(0.001, now + long);
    thump.connect(body).connect(this.master); thump.start(now); thump.stop(now + long);
  }

  update(dt: number, car: Vehicle, on: boolean): void {
    const { context } = this;
    if (!context) return;
    const now = context.currentTime, scrub = car.wheels.reduce((sum, w) => sum + (w.contact ? Math.max(w.scrub - 1.5, 0) : 0), 0);
    this.scraping = Math.max(0, this.scraping - dt);
    this.master.gain.setTargetAtTime(on ? car.spec.volume * this.level : 0, now, 0.03);
    this.squeal.gain.setTargetAtTime(Math.min(scrub / 14, 1) * 0.9, now, 0.05);
    this.squealTone.frequency.setTargetAtTime(780 + Math.min(scrub, 30) * 14, now, 0.08);
    this.scrape.gain.setTargetAtTime(this.scraping > 0 ? Math.min(Math.abs(car.kmh) / 120, 0.5) : 0, now, 0.03);
  }
}
