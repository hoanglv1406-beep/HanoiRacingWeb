import { type Level, LEVELS } from "../race/aiDriver";
import { isQuality, type Quality } from "../view/quality";
import { isSky, type SkyId } from "../view/weatherKinds";
import type { Store } from "../race/records";

export interface Settings { /** 0..1, nhân với âm lượng và độ rung của từng xe. */ volume: number; shake: number;
  /** Lựa chọn lần trước cho Đua với AI: độ khó, và đối thủ đi cùng loại xe hay trộn ba loại. */ level: Level; mixed: boolean; /** Mức đồ họa. */ quality: Quality; /** Kiểu trời. */ sky: SkyId }
const KEY = "hanoi-racing.settings.1";

/** Cài đặt chung của người chơi; số hỏng hoặc vượt khoảng thì dùng mặc định. */
export function loadSettings(store: Store): Settings {
  const settings: Settings = { volume: 1, shake: 1, level: "easy", mixed: false, quality: "medium", sky: "trua" };
  try {
    const saved = JSON.parse(store.getItem(KEY) ?? "{}") as Record<string, unknown>;
    for (const key of ["volume", "shake"] as const) { const value = saved[key]; if (typeof value === "number" && value >= 0 && value <= 1) settings[key] = value; }
    if (LEVELS.some(({ id }) => id === saved.level)) settings.level = saved.level as Level;
    if (typeof saved.mixed === "boolean") settings.mixed = saved.mixed;
    if (isSky(saved.sky)) settings.sky = saved.sky;
    if (isQuality(saved.quality)) settings.quality = saved.quality;
  } catch { /* giữ mặc định */ }
  return settings;
}

export function saveSettings(store: Store, settings: Settings): void {
  try { store.setItem(KEY, JSON.stringify(settings)); } catch { /* trình duyệt không cho lưu thì chỉ dùng cho lần này */ }
}
