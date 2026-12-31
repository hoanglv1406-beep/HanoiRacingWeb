import { type Sounds, source } from "./sounds";

/** Tiếng một động cơ lúc này. */
export interface EngineState { rpm: number; /** 0..1, chân ga máy thật sự nhận được. */ load: number }

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
/**
 * Trọng số từng lớp vòng tua: chỉ hai lớp kề nhau cùng kêu, tổng năng lượng gần như không đổi.
 * Trộn theo thang logarit vì tai nghe cao độ theo tỉ lệ.
 */
export function layerWeights(rpms: readonly number[], rpm: number): number[] {
  const weights = rpms.map(() => 0), last = rpms.length - 1;
  if (rpm <= rpms[0]!) { weights[0] = 1; return weights; }
  if (rpm >= rpms[last]!) { weights[last] = 1; return weights; }
  const i = rpms.findIndex((_, k) => rpm < rpms[k + 1]!), t = Math.log(rpm / rpms[i]!) / Math.log(rpms[i + 1]! / rpms[i]!);
  // Hai lớp cùng pha ở nhịp nổ nhưng lệch pha ở phần ồn: số mũ 0,7 nằm giữa cộng biên độ và cộng năng lượng.
  weights[i] = (1 - t) ** 0.7; weights[i + 1] = t ** 0.7;
  return weights;
}

/**
 * Tiếng máy của một xe: nhiều vòng lặp thu ở các vòng tua khác nhau, mỗi vòng tua có bản đạp ga và bản nhả ga.
 * Một nguồn hằng số mang giá trị vòng tua điều khiển tốc độ phát của mọi lớp, nên các lớp luôn cùng nhịp nổ, trộn không bị phách.
 */
export class EngineVoice {
  readonly out: GainNode;
  private readonly rpm: ConstantSourceNode;
  private readonly layers: { rpm: number; on: boolean; gain: GainNode; node: AudioBufferSourceNode }[] = [];
  private readonly rpms: number[];
  private load = 0;

  /** @param light xe đối thủ: chỉ dùng một nửa số lớp cho nhẹ máy. */
  constructor(private readonly context: BaseAudioContext, sounds: Sounds, car: string, start: EngineState, light = false) {
    const sheet = `may-${car}`, all = sounds.index[sheet]!.rpm!, begin = context.currentTime + 0.01;
    this.rpms = light ? all.filter((_, i) => i % 2 === 1 || i === 0) : all;
    this.out = context.createGain(); this.rpm = context.createConstantSource(); this.rpm.offset.value = start.rpm; this.load = start.load;
    for (const rpm of this.rpms) for (const on of [true, false]) {
      const { node, play } = source(context, sounds, sheet, `${on ? "ga" : "nha"}${rpm}`), rate = context.createGain(), gain = context.createGain();
      rate.gain.value = 1 / rpm; node.playbackRate.value = 0; this.rpm.connect(rate).connect(node.playbackRate);
      gain.gain.value = 0; node.connect(gain).connect(this.out); play(begin); this.layers.push({ rpm, on, gain, node });
    }
    this.rpm.start(begin);
  }

  /** @param pitch hiệu ứng Doppler của xe chạy ngang qua, 1 là đứng yên. */
  update(dt: number, { rpm, load }: EngineState, pitch = 1): void {
    const now = this.context.currentTime, weights = layerWeights(this.rpms, rpm);
    // Máy thật không đổi tiếng tức thì: vào ga nhanh hơn nhả ga.
    this.load += (load - this.load) * (1 - Math.exp(-dt * (load > this.load ? 22 : 13)));
    const on = Math.sin(clamp(this.load, 0, 1) * Math.PI / 2), off = Math.cos(clamp(this.load, 0, 1) * Math.PI / 2), top = this.rpms.at(-1)!, part = clamp(rpm / top, 0, 1.1);
    this.rpm.offset.setTargetAtTime(rpm * pitch, now, 0.018);
    for (const layer of this.layers) {
      const weight = weights[this.rpms.indexOf(layer.rpm)]!;
      // Càng cao vòng càng to; nhả ga thì nhỏ hẳn đi.
      layer.gain.gain.setTargetAtTime(weight * (layer.on ? on * (0.5 + 0.5 * part) : off * (0.3 + 0.22 * part)), now, 0.02);
    }
  }

  /** Tắt dần rồi gỡ mọi nút. */
  dispose(): void {
    const { context } = this, end = context.currentTime + 0.35;
    this.out.gain.setTargetAtTime(0, context.currentTime, 0.06);
    for (const { node } of this.layers) node.stop(end);
    this.rpm.stop(end); this.rpm.onended = () => { this.out.disconnect(); this.rpm.disconnect(); };
  }
}
