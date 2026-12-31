/** Các số chung cho mọi shader về giờ và thời tiết, xem src/view/weather.ts. Đổi `value` là mọi vật đổi theo, không phải biên dịch lại. */
export const AMBIENT = {
  /** Đèn đóm: 0 là ban ngày, 1 là đêm. */ uNight: { value: 0 },
  /** Mặt đường ướt: 0 khô, 1 ướt. */ uWet: { value: 0 },
  /** Độ sáng của đèn trong cửa hàng, tính theo độ phơi sáng của từng kiểu trời. */ uShop: { value: 1 },
  /** Giây, cho giọt mưa và đèn nhấp nháy. */ uTime: { value: 0 },
};
export const AMBIENT_HEAD = "uniform float uNight, uWet, uShop, uTime;\n";
