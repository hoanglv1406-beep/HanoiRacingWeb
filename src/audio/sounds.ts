/** Một đoạn tiếng trong file ghép: chỗ bắt đầu và độ dài (giây). Hai đầu có đoạn đệm nên vòng lặp luôn trọn chu kỳ. */
export interface Part { at: number; long: number; loop?: boolean }
export interface Sheet { file: string; parts: Record<string, Part>; /** Vòng tua của từng lớp tiếng máy. */ rpm?: number[] }
export type SoundIndex = Record<string, Sheet>;
/** Tiếng đã giải nén, dùng được cho mọi AudioContext. */
export interface Sounds { index: SoundIndex; buffers: Map<string, AudioBuffer> }

export const SOUND_RATE = 44100;

/** Tải và giải nén mọi tiếng. Giải nén bằng OfflineAudioContext nên làm được trước khi người chơi bấm phím đầu tiên. */
export async function loadSounds(base: string): Promise<Sounds> {
  const get = async (name: string) => { const response = await fetch(`${base}sound/${name}`); if (!response.ok) throw new Error(`Không tải được tiếng ${name} (HTTP ${response.status})`); return response; };
  const index = await (await get("index.json")).json() as SoundIndex, decoder = new OfflineAudioContext(1, 1, SOUND_RATE), buffers = new Map<string, AudioBuffer>();
  await Promise.all(Object.entries(index).map(async ([name, { file }]) => { buffers.set(name, await decoder.decodeAudioData(await (await get(file)).arrayBuffer())); }));
  return { index, buffers };
}

/** Nguồn phát một đoạn, chưa bật. Gọi `play` để bật: vòng lặp thì chạy mãi, tiếng ngắn thì tự hết. */
export function source(context: BaseAudioContext, { index, buffers }: Sounds, sheet: string, key: string): { node: AudioBufferSourceNode; play(when?: number, from?: number): void } {
  const part = index[sheet]?.parts[key], buffer = buffers.get(sheet);
  if (!part || !buffer) throw new Error(`Không có tiếng ${sheet}/${key}`);
  const node = context.createBufferSource(); node.buffer = buffer;
  if (part.loop) { node.loop = true; node.loopStart = part.at; node.loopEnd = part.at + part.long; }
  return { node, play: (when = 0, from = 0) => { if (part.loop) node.start(when, part.at + from * part.long); else node.start(when, part.at, part.long); } };
}
