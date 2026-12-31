import { describe, expect, it } from "vitest";
import { Grader } from "../src/core/autoQuality";
import { Lesson } from "../src/ui/lesson";
import { explain } from "../src/ui/trouble";
import { assignKey, assignPad, COMMANDS, defaults, keyName, loadBindings, promptFor, saveBindings } from "../src/vehicle/bindings";

const memory = (text?: string) => { const map = new Map(text === undefined ? [] : [["hanoi-racing.keys.1", text]]); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } }; };

describe("đổi phím", () => {
  it("mặc định không trùng phím nào", () => { const { keys, pad } = defaults(), codes = Object.values(keys).flat().filter(Boolean), buttons = Object.values(pad).filter((b) => b >= 0); expect(new Set(codes).size).toBe(codes.length); expect(new Set(buttons).size).toBe(buttons.length); });
  it("trùng thì báo và chưa đổi gì; bấm lần nữa thì đổi chỗ", () => {
    const b = defaults(); expect(assignKey(b, "throttle", 0, "KeyC").clash).toBe("camera"); expect(b).toEqual(defaults());
    expect(assignKey(b, "throttle", 0, "KeyC", true).text).toBe(""); expect(b.keys.throttle[0]).toBe("KeyC"); expect(b.keys.camera[0]).toBe("KeyW");
  });
  it("không cho lấy mất phím duy nhất của lệnh khác, không cho dùng phím game giữ riêng", () => {
    const b = defaults(); expect(assignKey(b, "camera", 1, "Space", true).text).toContain("phím duy nhất"); for (const code of ["Escape", "Enter", "F2", "Digit1", "Tab"]) expect(assignKey(b, "camera", 0, code).text).toContain("dùng riêng"); expect(b).toEqual(defaults());
  });
  it("đảo hai ô của cùng một lệnh thì không mất phím", () => { const b = defaults(); assignKey(b, "throttle", 0, "ArrowUp"); expect(b.keys.throttle).toEqual(["ArrowUp", "KeyW"]); });
  it("tay cầm cũng báo trùng rồi đổi chỗ", () => { const b = defaults(); expect(assignPad(b, "camera", 1).clash).toBe("reset"); assignPad(b, "camera", 1, true); expect([b.pad.camera, b.pad.reset]).toEqual([1, 3]); });
  it("lưu rồi đọc lại y nguyên; bản hỏng, thiếu hay trùng thì về mặc định", () => {
    const store = memory(), b = defaults(); assignKey(b, "reset", 1, "KeyT"); saveBindings(store, b); expect(loadBindings(store)).toEqual(b);
    const twice = defaults(); twice.keys.reset = ["KeyW", ""]; const none = defaults(); none.keys.brake = ["", ""];
    for (const bad of ["{", "null", "{}", JSON.stringify(twice), JSON.stringify(none)]) expect(loadBindings(memory(bad))).toEqual(defaults());
  });
  it("tên phím đọc được", () => { expect(COMMANDS.flatMap(({ id }) => defaults().keys[id]).map(keyName).join(" ")).toBe("W ↑ S ↓ A ← D → Space trống C trống R trống P trống V trống F trống"); expect(promptFor(defaults(), "brake", false)).toBe("phím S hoặc ↓"); expect(promptFor(defaults(), "brake", true)).toBe("nút LT"); });
});

describe("học lái", () => {
  const go = (lesson: Lesson, seconds: number, car: Partial<Parameters<Lesson["update"]>[1]>) => { for (let t = 0; t < seconds; t += 1 / 60) lesson.update(1 / 60, { kmh: 0, steer: 0, slip: 0, handbrake: false, ...car }); };
  it("đi đủ bốn bước rồi tự đóng", () => {
    const lesson = new Lesson(); go(lesson, 1, { kmh: 30 }); expect(lesson.step!.id).toBe("ga"); go(lesson, 0.1, { kmh: 41 }); expect(lesson.step!.id).toBe("lai");
    go(lesson, 1, { kmh: 30, steer: 1 }); expect(lesson.step!.id).toBe("lai"); go(lesson, 0.6, { kmh: 30, steer: -1 }); expect(lesson.step!.id).toBe("phanh");
    go(lesson, 1, { kmh: 5 }); expect(lesson.step!.id).toBe("phanh"); go(lesson, 0.1, { kmh: 45 }); go(lesson, 0.1, { kmh: 5 }); expect(lesson.step!.id).toBe("drift");
    go(lesson, 1, { kmh: 50, slip: 0.4 }); expect(lesson.step!.id).toBe("drift"); go(lesson, 0.1, { kmh: 50, handbrake: true }); go(lesson, 0.4, { kmh: 40, slip: -0.4 }); expect(lesson.step!.id).toBe("xong"); go(lesson, 10, {}); expect(lesson.step).toBeNull();
  });
  it("bỏ qua được mọi bước", () => { const lesson = new Lesson(); for (let i = 0; i < 5; i += 1) lesson.skip(); expect(lesson.step).toBeNull(); });
});

it("không đo được card đồ họa thì không tự chọn mức Cao", () => {
  const seen: string[] = [], grader = new Grader({ getExtension: () => null } as unknown as WebGL2RenderingContext, (quality) => seen.push(quality)); let now = 0;
  while (!grader.choice && now < 20000) { now += 16; grader.begin(now); grader.bench.end(1, 1); }
  expect(grader.choice).toBe("medium"); expect(seen).toEqual(["high", "medium"]);
});
it("lỗi nào cũng có lời giải thích tiếng Việt", () => { expect(explain(new Error("Error creating WebGL context."))[0]).toContain("WebGL"); expect(explain(new TypeError("Failed to fetch"))[1]).toContain("choi-game.bat"); expect(explain(new TypeError("Failed to fetch"), "example.github.io")[1]).toContain("kiểm tra mạng"); expect(explain("lạ").join(" ")).toContain("Tải lại"); });
