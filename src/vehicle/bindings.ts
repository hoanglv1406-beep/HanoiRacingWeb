import type { Store } from "../race/records";

/** Mọi lệnh đổi phím được, theo thứ tự hiện trong bảng phím. */
export const COMMANDS = [
  { id: "throttle", name: "Ga" }, { id: "brake", name: "Phanh, lùi" }, { id: "left", name: "Rẽ trái" }, { id: "right", name: "Rẽ phải" }, { id: "handbrake", name: "Phanh tay" },
  { id: "camera", name: "Đổi camera" }, { id: "reset", name: "Đặt lại xe" }, { id: "pause", name: "Tạm dừng" }, { id: "car", name: "Đổi xe (chạy tự do)" }, { id: "mode", name: "Camera bay (chạy tự do)" },
] as const;
export type Command = (typeof COMMANDS)[number]["id"];
export const SLOTS = 2;
/** `keys`: mã phím, "" là để trống. `pad`: số nút tay cầm chuẩn, -1 là không gán. Lái bằng tay cầm luôn là cần trái. */
export interface Bindings { keys: Record<Command, string[]>; pad: Record<Command, number> }
const KEY = "hanoi-racing.keys.1";

export const defaults = (): Bindings => ({
  keys: { throttle: ["KeyW", "ArrowUp"], brake: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"], handbrake: ["Space", ""], camera: ["KeyC", ""], reset: ["KeyR", ""], pause: ["KeyP", ""], car: ["KeyV", ""], mode: ["KeyF", ""] },
  pad: { throttle: 7, brake: 6, left: -1, right: -1, handbrake: 0, camera: 3, reset: 1, pause: 9, car: 5, mode: 8 },
});
export const isStick = (command: Command): boolean => command === "left" || command === "right";

const NAMES: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Space: "Space", ShiftLeft: "Shift trái", ShiftRight: "Shift phải", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backquote: "`", CapsLock: "Caps Lock", Insert: "Insert", Delete: "Delete", Home: "Home", End: "End", PageUp: "Page Up", PageDown: "Page Down", NumpadAdd: "Số +", NumpadSubtract: "Số -", NumpadMultiply: "Số *", NumpadDivide: "Số /", NumpadDecimal: "Số ." };
const PAD_NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Start", "Nhấn cần trái", "Nhấn cần phải", "Phím ↑", "Phím ↓", "Phím ←", "Phím →", "Home"];
export const keyName = (code: string): string => (code === "" ? "trống" : NAMES[code] ?? (/^Key[A-Z]$/.test(code) ? code.slice(3) : /^Numpad\d$/.test(code) ? `Số ${code.slice(6)}` : code));
export const padName = (button: number): string => (button < 0 ? "trống" : PAD_NAMES[button] ?? `Nút ${button}`);
/** Phím game giữ riêng: menu, bảng kỹ thuật, phím số và O của camera bay, phím hệ thống. */
export const isReserved = (code: string): boolean => /^(Escape|Enter|NumpadEnter|Backspace|Tab|F\d+|Digit\d|KeyO|Control.*|Alt.*|Meta.*|ContextMenu|PrintScreen|ScrollLock|Pause|NumLock|)$/.test(code);

const nameOf = (command: Command) => COMMANDS.find(({ id }) => id === command)!.name;
const holder = (bindings: Bindings, code: string): Command | undefined => COMMANDS.find(({ id }) => bindings.keys[id].includes(code))?.id;

/**
 * Gán phím. Trùng với lệnh khác thì chưa đổi gì, trả về câu báo; gọi lại với `swap` thì hai lệnh đổi phím cho nhau.
 * @returns "" là đã gán
 */
export function assignKey(bindings: Bindings, command: Command, slot: number, code: string, swap = false): { clash?: Command; text: string } {
  if (isReserved(code)) return { text: `Phím ${keyName(code).replace("Escape", "Esc")} game đã dùng riêng, hãy chọn phím khác.` };
  const mine = bindings.keys[command], old = mine[slot] ?? "", other = holder(bindings, code);
  if (other === command) { const at = mine.indexOf(code); mine[at] = old; mine[slot] = code; return { text: "" }; }
  if (other) {
    if (old === "" && bindings.keys[other].filter(Boolean).length === 1) return { text: `${keyName(code)} là phím duy nhất của "${nameOf(other)}". Hãy đổi phím của lệnh đó trước.` };
    if (!swap) return { clash: other, text: `Trùng phím: ${keyName(code)} đang dùng cho "${nameOf(other)}". Bấm ${keyName(code)} lần nữa để hai lệnh đổi phím cho nhau, hoặc bấm phím khác.` };
    bindings.keys[other][bindings.keys[other].indexOf(code)] = old;
  }
  mine[slot] = code; return { text: "" };
}
export function assignPad(bindings: Bindings, command: Command, button: number, swap = false): { clash?: Command; text: string } {
  const other = COMMANDS.find(({ id }) => id !== command && bindings.pad[id] === button)?.id;
  if (other && !swap) return { clash: other, text: `Trùng nút: ${padName(button)} đang dùng cho "${nameOf(other)}". Bấm lần nữa để đổi cho nhau, hoặc bấm nút khác.` };
  if (other) bindings.pad[other] = bindings.pad[command];
  bindings.pad[command] = button; return { text: "" };
}

/** Bảng phím đã lưu. Hỏng, thiếu hay trùng phím thì về mặc định cả bảng, để không bao giờ mất tay lái. */
export function loadBindings(store: Store): Bindings {
  const fresh = defaults();
  try {
    const saved = JSON.parse(store.getItem(KEY) ?? "null") as Bindings | null; if (!saved) return fresh;
    const seen = new Set<string>(), buttons = new Set<number>(), result = defaults();
    for (const { id } of COMMANDS) {
      const codes = saved.keys[id], button = saved.pad[id];
      if (!Array.isArray(codes) || codes.length !== SLOTS || !codes.some(Boolean)) return fresh;
      for (const code of codes) if (code !== "") { if (typeof code !== "string" || isReserved(code) || seen.has(code)) return fresh; seen.add(code); }
      if (!Number.isInteger(button) || button < -1 || button > 16 || buttons.has(button)) return fresh; if (button >= 0) buttons.add(button);
      result.keys[id] = [...codes]; result.pad[id] = button;
    }
    return result;
  } catch { return fresh; }
}
export function saveBindings(store: Store, bindings: Bindings): void { try { store.setItem(KEY, JSON.stringify(bindings)); } catch { /* chỉ dùng cho lần này */ } }
/** Tên phím để nhắc trên màn hình, theo thứ người chơi đang cầm. */
export const promptFor = (bindings: Bindings, command: Command, pad: boolean): string => (pad ? isStick(command) ? "cần trái" : `nút ${padName(bindings.pad[command])}` : `phím ${bindings.keys[command].filter(Boolean).map(keyName).join(" hoặc ")}`);
