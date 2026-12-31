/** Bốn kiểu trời để chọn trong menu. Không đụng tới three.js để phần luật đua và bài thử dùng được. */
export type SkyId = "trua" | "hoanghon" | "dem" | "mua";
export interface SkyKind { id: SkyId; name: string; about: string; wet: boolean }

export const SKIES: readonly SkyKind[] = [
  { id: "trua", name: "Trưa nắng", about: "Nắng gắt, đường khô", wet: false },
  { id: "hoanghon", name: "Hoàng hôn", about: "Nắng xiên, bóng dài, đường khô", wet: false },
  { id: "dem", name: "Đêm", about: "Phố lên đèn, bật đèn pha, đường khô", wet: false },
  { id: "mua", name: "Mưa phùn", about: "Đường ướt, bám kém 20%, kỷ lục riêng", wet: true },
];
/** Đường ướt bám còn chừng này so với đường khô. */
export const WET_GRIP = 0.8;

export const isSky = (value: unknown): value is SkyId => SKIES.some(({ id }) => id === value);
export const skyKind = (id: SkyId): SkyKind => SKIES.find((kind) => kind.id === id)!;
export const gripOf = (id: SkyId): number => (skyKind(id).wet ? WET_GRIP : 1);
