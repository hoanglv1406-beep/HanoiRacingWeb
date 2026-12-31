import { type CarSpec, TUNE_GROUPS } from "../vehicle/carSpec";
import { decodeGhost, encodeGhost, type GhostLap } from "./ghost";

export interface LapRecord { time: number; splits: number[]; /** Ngày lập, dạng 2026-12-30. */ date: string; ghost: GhostLap | null }
/** Chỗ cất, giống localStorage, để test thay bằng bản giả. */
export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Đổi số cuối khi đường đua hoặc cách tính giờ thay đổi, để không so với kỷ lục cũ. */
const key = (car: string, wet: boolean) => `hanoi-racing.record.${car}${wet ? ".uot" : ""}.1`;

/** Kỷ lục của một xe trên đường khô hoặc ướt, null nếu chưa có hoặc dữ liệu hỏng. */
export function loadRecord(store: Store, car: string, gates: number, wet = false): LapRecord | null {
  try {
    const { time, splits, date, ghost } = JSON.parse(store.getItem(key(car, wet)) ?? "null") as Record<string, unknown>;
    if (typeof time !== "number" || !(time > 0) || !Array.isArray(splits) || splits.length !== gates || !splits.every((s) => typeof s === "number")) return null;
    return { time, splits: splits as number[], date: typeof date === "string" ? date : "", ghost: decodeGhost(ghost) };
  } catch { return null; }
}

/** Trả về false khi trình duyệt không cho lưu (hết chỗ, chế độ riêng tư). */
export function saveRecord(store: Store, car: string, { time, splits, date, ghost }: LapRecord, wet = false): boolean {
  try {
    store.setItem(key(car, wet), JSON.stringify({ time, splits: splits.map((s) => +s.toFixed(4)), date, ghost: ghost && encodeGhost(ghost) }));
    return true;
  } catch { return false; }
}

/** Các thông số F2 không làm xe chạy nhanh chậm khác đi. */
const HARMLESS = new Set<string>(["volume", "shake", "cameraShake", "rollGain", "pitchGain"]);
/** Xe còn đúng thông số gốc không. Xe đã chỉnh thì chạy thoải mái nhưng không lập kỷ lục, vì tăng sức máy là thắng ngay. */
export function isStock(spec: CarSpec, base: CarSpec): boolean {
  return TUNE_GROUPS.flatMap((g) => g.rows).every(({ key: k }) => HARMLESS.has(k) || spec[k] === base[k]);
}
