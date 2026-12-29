/** Bước vật lý cố định, không phụ thuộc tốc độ màn hình. */
export const STEP = 1 / 60;

/** Sau khi tab bị ẩn hoặc khựng lâu, chỉ chạy bù tối đa chừng này giây. */
const MAX_FRAME = 0.1;

/** Trả về hàm nhận thời gian một khung hình (giây) và gọi `step` đúng số lần cần thiết. */
export function createFixedStep(step: () => void): (dt: number) => void {
  let owed = 0;
  return (dt) => {
    owed += Math.min(Math.max(dt, 0), MAX_FRAME);
    while (owed >= STEP) {
      step();
      owed -= STEP;
    }
  };
}
