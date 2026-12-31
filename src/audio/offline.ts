import { Mixer, type OtherCar, type Scene, type Volumes } from "./mixer";
import { SOUND_RATE, type Sounds } from "./sounds";

export const FULL: Volumes = { master: 1, engine: 1, effects: 1, music: 1, musicOn: true };
/** Cảnh đứng yên giữa đường, trưa nắng: các cảnh thử chỉ ghi phần khác đi. */
export function still(id: string): Scene {
  return { own: { id, rpm: 900, load: 0, gear: 1, kmh: 0, volume: 1, wheels: Array.from({ length: 4 }, () => ({ contact: true, scrub: 0 })) }, others: [], ear: { position: { x: 0, y: 2, z: 0 }, forward: { x: 0, y: 0, z: 1 }, velocity: { x: 0, y: 0, z: 0 } }, sky: "trua", inside: false, mode: "drive", shore: 20, crowd: null };
}
const TOP: Record<string, number> = { sport: 7800, sedan: 6400, suv: 6000 }, KEYS = Array.from({ length: 6 }, () => ({}));
/** Lượt chạy mẫu: tăng tốc qua các số rồi nhả ga. Trả về vòng tua, số, chân ga, tốc độ ở giây t. */
export function run(id: string, t: number, push = 7): { rpm: number; load: number; gear: number; kmh: number } {
  const top = TOP[id]!, gears = 4, each = push / gears;
  if (t < push) { const gear = Math.min(Math.floor(t / each), gears - 1), part = (t - gear * each) / each, low = gear === 0 ? 0.16 : 0.6; return { rpm: top * (low + (0.96 - low) * part ** 0.8), load: part < 0.06 && gear > 0 ? 0 : 1, gear: gear + 1, kmh: 150 * (t / push) ** 0.75 }; }
  const rest = Math.min((t - push) / 4, 1); return { rpm: top * (0.94 - 0.55 * rest), load: 0, gear: 4, kmh: 150 - 60 * rest };
}
/** Năm xe bám quanh xe mình, vượt lên tụt xuống. */
export const pack = (t: number, ids = ["sport", "sedan", "suv", "sport", "sport"]): OtherCar[] => ids.map((id, i) => {
  const { rpm, load } = run(id, (t + i * 1.3) % 11), z = Math.sin(t * 0.5 + i * 1.7) * 14 + 4, x = (i % 2 ? 3.2 : -3.2);
  return { key: KEYS[i]!, id, rpm, load, position: { x, y: 0.5, z }, velocity: { x: 0, y: 0, z: Math.cos(t * 0.5 + i * 1.7) * 7 } };
});

/** Chạy bàn trộn thật ngoài thời gian thực, trả về mẫu âm thanh hai kênh. `step` gọi 60 lần mỗi giây, y như trong game. */
export async function render(sounds: Sounds, seconds: number, step: (t: number, mixer: Mixer) => Scene, volumes = FULL): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, Math.ceil(seconds * SOUND_RATE), SOUND_RATE), mixer = new Mixer(context, sounds, volumes), dt = 1 / 60;
  for (let i = 0; i * dt < seconds; i += 1) void context.suspend(i * dt).then(() => { mixer.update(dt, step(i * dt, mixer)); return context.resume(); });
  return context.startRendering();
}

/** Số đo của một đoạn đã trộn. `clicks`: số cú gãy lẻ loi, dấu hiệu của tiếng "tách". */
export function measure(buffer: AudioBuffer): { peak: number; rms: number; loud: number[]; clicks: number; clipped: number } {
  const x = buffer.getChannelData(0), y = buffer.getChannelData(1); let peak = 0, sum = 0, clipped = 0, clicks = 0; const loud: number[] = [], bend = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += 1) { const top = Math.max(Math.abs(x[i]!), Math.abs(y[i]!)); peak = Math.max(peak, top); if (top > 0.979) clipped += 1; sum += x[i]! ** 2; if (i > 1) bend[i] = Math.abs(x[i]! - 2 * x[i - 1]! + x[i - 2]!); }
  for (let s = 0; s + SOUND_RATE / 2 <= x.length; s += SOUND_RATE / 2) { let part = 0; for (let i = s; i < s + SOUND_RATE / 2; i += 1) part += x[i]! ** 2; loud.push(Math.round(20 * Math.log10(Math.sqrt(part / (SOUND_RATE / 2)) + 1e-9) * 10) / 10); }
  // Tách là một cú gãy đứng một mình: gấp 3 lần mọi cú gãy khác trong 150 ms quanh nó. Nhịp nổ của máy hay hạt mưa thì lặp lại nên không tính.
  const block = 220, tops: number[] = []; for (let i = 0; i + block <= bend.length; i += block) { let top = 0; for (let k = i; k < i + block; k += 1) top = Math.max(top, bend[k]!); tops.push(top); }
  for (let i = 0; i < tops.length; i += 1) if (tops[i]! > 0.03 && tops.slice(Math.max(0, i - 30), i + 31).every((top, k) => Math.abs(k - Math.min(i, 30)) < 2 || top * 3 < tops[i]!)) clicks += 1;
  return { peak, rms: Math.sqrt(sum / x.length), loud, clicks, clipped };
}
