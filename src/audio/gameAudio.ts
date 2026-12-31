import type { CarEvent } from "../vehicle/vehicle";
import { Mixer, type Scene, type Volumes } from "./mixer";
import { loadSounds, type Sounds } from "./sounds";

/** Tiếng của game: tải trước, mở loa ở lần bấm đầu tiên, tắt khi rời tab. Hỏng tiếng thì game vẫn chạy, chỉ là im lặng. */
export class GameAudio {
  private context: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private sounds: Sounds | null = null;
  readonly volumes: Volumes = { master: 1, engine: 1, effects: 1, music: 0.6, musicOn: true };
  problem = "";

  constructor(base: string) {
    // Trình duyệt chỉ cho phát tiếng sau khi người chơi bấm phím hoặc chuột. Mở loa mất khoảng 45 ms nên phải bắt được
    // ngay phím đầu tiên trong menu (capture: trước khi menu giữ phím lại), không để tới lúc đang chạy.
    const wake = () => { this.start(); if (!document.hidden) void this.context?.resume(); };
    window.addEventListener("keydown", wake, { capture: true }); window.addEventListener("pointerdown", wake, { capture: true });
    document.addEventListener("visibilitychange", () => { if (document.hidden) void this.context?.suspend(); else void this.context?.resume(); });
    loadSounds(base).then((sounds) => { this.sounds = sounds; this.build(); }, (error: unknown) => { this.problem = String(error); console.warn("Game chạy không có tiếng:", error); });
  }

  private start(): void { if (this.context) return; this.context = new AudioContext({ latencyHint: "interactive" }); this.build(); }
  private build(): void { if (!this.context || !this.sounds || this.mixer) return; this.mixer = new Mixer(this.context, this.sounds, this.volumes); }

  /** "chưa mở", hoặc trạng thái của trình duyệt: running, suspended. */
  get state(): string { return this.context?.state ?? "chưa mở"; }
  get voices(): number { return this.mixer?.voices ?? 0; }
  /** Tắt hẳn tiếng, khi game đã dừng vì lỗi. */
  stop(): void { void this.context?.suspend(); }
  beep(high: boolean): void { this.mixer?.beep(high); }
  cheer(): void { this.mixer?.cheer(); }
  hit(event: CarEvent, near = 1): void { this.mixer?.hit(event, near); }
  update(dt: number, scene: Scene): void { if (this.context?.state === "running") this.mixer?.update(dt, scene); }
}
