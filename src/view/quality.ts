/** Mức đồ họa. Vừa là mặc định, nhắm 60 FPS ở 1080p trên RTX 4050 laptop. */
export type Quality = "low" | "medium" | "high";

export interface QualitySpec {
  id: Quality; name: string; about: string;
  /** Vẽ tối đa chừng này hàng điểm ảnh rồi phóng ra màn hình: màn hình 4K không làm mức Vừa nặng gấp bốn. */
  lines: number;
  /** Bóng đổ: xa tới bao nhiêu mét, và cạnh ảnh bóng của mỗi tầng. */
  shadowRange: number; shadowSize: number;
  /** Số xe đối thủ được vẽ lưới đầy đủ khi ở gần; các xe còn lại dùng lưới giảm. */
  fullCars: number;
  /** Cây: khoảng cách (m) đổi từ lưới gần sang lưới vừa, từ lưới vừa sang ảnh phẳng. Mức nào cũng hiện đủ cây, vì thân cây có va chạm. */
  treeNear: number; treeFar: number;
  /** Cỏ và hoa hiện tới bao nhiêu mét. */
  small: number;
  /** Mặt hồ phản chiếu bờ: cạnh ảnh phản chiếu, 0 là chỉ phản chiếu trời. */
  mirror: number; /** Đường ướt soi cả xe. */ mirrorCars: boolean;
  anisotropy: number;
}

export const QUALITIES: readonly QualitySpec[] = [
  { id: "low", name: "Thấp", about: "Cho máy yếu: hình nhẹ, bóng gần", lines: 810, shadowRange: 80, shadowSize: 1024, fullCars: 0, treeNear: 14, treeFar: 45, small: 35, mirror: 0, mirrorCars: false, anisotropy: 4 },
  { id: "medium", name: "Vừa", about: "Cân bằng, nên dùng", lines: 1200, shadowRange: 150, shadowSize: 2048, fullCars: 2, treeNear: 26, treeFar: 80, small: 70, mirror: 512, mirrorCars: false, anisotropy: 8 },
  { id: "high", name: "Cao", about: "Đẹp nhất, cần card rời khỏe", lines: 2160, shadowRange: 220, shadowSize: 3072, fullCars: 3, treeNear: 30, treeFar: 105, small: 120, mirror: 1024, mirrorCars: true, anisotropy: 16 },
];

export const isQuality = (value: unknown): value is Quality => QUALITIES.some(({ id }) => id === value);
export const qualitySpec = (id: Quality): QualitySpec => QUALITIES.find((q) => q.id === id)!;
