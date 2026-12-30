import type { Pose } from "../vehicle/vehicle";

/** Số mẫu mỗi giây và số số thực mỗi mẫu: vị trí, góc xoay, góc lái. */
const RATE = 15, WIDTH = 8;
/** Vòng dài hơn chừng này giây thì không ghi nữa, tránh phình bộ nhớ khi người chơi bỏ máy đi. */
const MAX_SECONDS = 300;

/** Đường chạy của một vòng, để xe bóng mờ chạy lại. */
export interface GhostLap { samples: Float32Array; count: number }

const toBase64 = (data: Uint8Array) => {
  let text = "";
  for (let i = 0; i < data.length; i += 0x2000) text += String.fromCharCode(...data.subarray(i, i + 0x2000));
  return btoa(text);
};

export function encodeGhost({ samples, count }: GhostLap): string {
  return toBase64(new Uint8Array(samples.buffer, samples.byteOffset, count * WIDTH * 4));
}

/** null nếu dữ liệu hỏng. */
export function decodeGhost(text: unknown): GhostLap | null {
  if (typeof text !== "string" || text === "") return null;
  try {
    const data = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    if (data.length % (WIDTH * 4) !== 0) return null;
    const samples = new Float32Array(data.buffer), count = samples.length / WIDTH;
    return count >= 2 && samples.every(Number.isFinite) ? { samples, count } : null;
  } catch { return null; }
}

/** Ghi vòng đang chạy vào bộ nhớ cấp sẵn, không tạo rác lúc đua. */
export class GhostRecorder {
  private readonly samples = new Float32Array(MAX_SECONDS * RATE * WIDTH);
  private count = 0;

  restart(): void { this.count = 0; }

  /** `time` là giây kể từ đầu vòng, không tính phạt. */
  add(time: number, { position: p, rotation: q, steer }: Pose): void {
    if (time * RATE < this.count || (this.count + 1) * WIDTH > this.samples.length) return;
    this.samples.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w, steer], this.count * WIDTH);
    this.count += 1;
  }

  /** Bản sao vòng vừa ghi. null nếu vòng quá dài nên ghi không đủ. */
  finish(time: number): GhostLap | null {
    if (this.count < 2 || time * RATE > this.count + 2) return null;
    return { samples: this.samples.slice(0, this.count * WIDTH), count: this.count };
  }
}

/** Đặt `out` vào tư thế của bóng mờ tại giây thứ `time`. Trả về false khi vòng đã hết. */
export function ghostAt({ samples, count }: GhostLap, time: number, out: Pose): boolean {
  const at = Math.max(time, 0) * RATE, i = Math.floor(at), t = at - i;
  if (i + 1 >= count) return false;
  const a = i * WIDTH, b = a + WIDTH, { position, rotation } = out;
  // Bóng từng bị đặt lại về checkpoint: nhảy hẳn sang chỗ mới, không lướt ngang phố.
  const near = Math.hypot(samples[b]! - samples[a]!, samples[b + 2]! - samples[a + 2]!) < 12 ? t : 0;
  const mix = (k: number) => samples[a + k]! + (samples[b + k]! - samples[a + k]!) * near;
  position.set(mix(0), mix(1), mix(2));
  const sign = samples[a + 3]! * samples[b + 3]! + samples[a + 4]! * samples[b + 4]! + samples[a + 5]! * samples[b + 5]! + samples[a + 6]! * samples[b + 6]! < 0 ? -1 : 1;
  const turn = (k: number) => samples[a + k]! + (samples[b + k]! * sign - samples[a + k]!) * near;
  rotation.set(turn(3), turn(4), turn(5), turn(6)).normalize();
  out.steer = mix(7);
  return true;
}
