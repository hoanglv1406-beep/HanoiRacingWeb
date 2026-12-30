import { describe, expect, it } from "vitest";
import { type Level, seeded } from "../src/race/aiDriver";
import { keyPlayer, type Player } from "./keyPlayer";
import { runRace } from "./raceRun";

/** Người chơi giả lập xuất phát cuối hàng, đua thật đủ 3 vòng. PLAY="kiểu,độ khó,hạt giống[,xe]" để thử riêng, cách nhau bằng dấu +. */
export async function play(kind: Player, level: Level, seed: number, mine = "sport") {
  const { cars } = await runRace({ level, mine, seed, player: keyPlayer(kind, seeded(seed + 9)) }), you = cars.at(-1)!;
  console.log(`${kind}, ${level}, ${seed}, ${mine}: hạng ${you.place}, ${you.finish?.toFixed(1)} giây, vòng ${you.laps.map((l) => l.toFixed(1)).join(" ")}, phạt ${you.fine}, va xe ${you.hits}, AI nhanh nhất ${Math.min(...cars.slice(0, -1).map((c) => c.finish ?? Infinity)).toFixed(1)}`);
  return you;
}
const only = (process.env.PLAY ?? "").split("+").filter(Boolean);
describe.runIf(only.length > 0)("thử riêng", () => { it.each(only)("%s", async (item) => { const [kind, level, seed, car] = item.split(","); await play(kind as Player, level as Level, Number(seed), car); }, 200000); });
describe.runIf(only.length === 0 && !process.env.RACES)("độ khó hợp với người chơi", () => {
  it("Dễ: người mới bấm phím vẫn thắng được", async () => expect((await play("novice", "easy", 2)).place).toBe(1), 110000);
  it("Khó: chạy tốt thì thắng được dù xuất phát cuối hàng", async () => expect((await play("pad", "hard", 7)).place).toBe(1), 110000);
  it("Khó: chạy tàm tạm thì không thắng", async () => expect((await play("regular", "hard", 1)).place).toBeGreaterThan(3), 110000);
});
