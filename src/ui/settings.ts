import type { Store } from "../race/records";

export interface Settings { /** 0..1, nhân với âm lượng và độ rung của từng xe. */ volume: number; shake: number }
const KEY = "hanoi-racing.settings.1";

/** Cài đặt chung của người chơi; số hỏng hoặc vượt khoảng thì dùng mặc định. */
export function loadSettings(store: Store): Settings {
  const settings: Settings = { volume: 1, shake: 1 };
  try {
    const saved = JSON.parse(store.getItem(KEY) ?? "{}") as Record<string, unknown>;
    for (const key of ["volume", "shake"] as const) { const value = saved[key]; if (typeof value === "number" && value >= 0 && value <= 1) settings[key] = value; }
  } catch { /* giữ mặc định */ }
  return settings;
}

export function saveSettings(store: Store, settings: Settings): void {
  try { store.setItem(KEY, JSON.stringify(settings)); } catch { /* trình duyệt không cho lưu thì chỉ dùng cho lần này */ }
}
