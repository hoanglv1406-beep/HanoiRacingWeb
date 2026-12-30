import { AiDriver, type Skill, type Temper } from "../src/race/aiDriver";
import type { Race } from "../src/race/race";
import { type Controls, NO_INPUT } from "../src/vehicle/vehicle";
import { lineOf } from "./raceRun";

/** Người chơi giả lập: biết đường nên chạy, nhưng chỉ có phím bấm hoặc nhả, phản xạ trễ, đổi phím tối đa 12 lần mỗi giây. */
export const PLAYERS = {
  /** Lần đầu chơi: phanh rất sớm, chạy lệch, hay nhầm. */
  novice: { skill: { grip: 0.44, brake: 0.34, nerve: 0.5, stray: 0.9, mistakes: 2, ease: 0 }, delay: 0.12 },
  /** Đã quen xe. */
  regular: { skill: { grip: 0.68, brake: 0.55, nerve: 0.75, stray: 0.5, mistakes: 1, ease: 0 }, delay: 0.07 },
  /** Chạy tốt: gần hết sức bám, hiếm khi sai. */
  expert: { skill: { grip: 0.88, brake: 0.82, nerve: 1, stray: 0.2, mistakes: 0.2, ease: 0 }, delay: 0.03 },
  /** Chạy tốt như trên nhưng bằng tay cầm: ga, phanh, lái chỉnh được từng chút, không phải nhấp phím. */
  pad: { skill: { grip: 0.88, brake: 0.82, nerve: 1, stray: 0.2, mistakes: 0.2, ease: 0 }, delay: 0.03, analog: true },
} satisfies Record<string, { skill: Skill; delay: number; analog?: boolean }>;
export type Player = keyof typeof PLAYERS;
const EVEN: Temper = { name: "Bạn", trait: "", color: "#ffffff", grip: 1, brake: 1, stray: 1, mistakes: 1, gap: 0.25, bold: 0.6, react: 0.2 };

export function keyPlayer(kind: Player, random: () => number): (race: Race) => Controls {
  const { skill, delay, analog }: { skill: Skill; delay: number; analog?: boolean } = PLAYERS[kind], keys: Controls = { ...NO_INPUT }, seen: Controls[] = [];
  let mind: AiDriver | null = null, t = 0, next = 0, owed = 0, gas = 0, stop = 0, resets = 0;
  return (race) => {
    const { you } = race;
    if (!mind) { mind = new AiDriver(lineOf(you.model), skill, EVEN, random); mind.restart(you.progress); }
    if (!race.running) return NO_INPUT;
    if (you.resets !== resets) { resets = you.resets; mind.restart(you.progress); }
    seen.push({ ...mind.update(1 / 60, you.car, you.sight, you.progress, race.racers.filter((r) => r !== you).map((r) => r.sight)) });
    if (mind.stuck) { race.giveUp(); mind.restart(you.progress); }
    t += 1 / 60;
    if (seen.length > delay * 60 + 1) seen.shift();
    if (analog) return seen[0]!;
    if (t < next) return keys;
    next = t + 1 / 12;
    // Muốn bẻ nửa lái thì nhấp phím một nửa thời gian, như người chơi vẫn làm.
    const wish = seen[0]!; owed = Math.max(-1, Math.min(1, owed)) + wish.steer;
    keys.steer = Math.abs(owed) >= 0.5 ? Math.sign(owed) : 0; owed -= keys.steer;
    stop = Math.min(stop, 1) + wish.brake; keys.brake = stop >= 0.5 ? 1 : 0; stop -= keys.brake;
    gas = Math.min(gas, 1) + wish.throttle; keys.throttle = gas >= 0.5 && !keys.brake ? 1 : 0; gas -= keys.throttle;
    return keys;
  };
}
