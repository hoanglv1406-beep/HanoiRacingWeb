/** 68.4123 -> "1:08,412". `digits` là số chữ số lẻ; luôn cắt bớt chứ không làm tròn lên. */
export function clockText(seconds: number, digits = 3): string {
  const unit = 10 ** digits, total = Math.floor(Math.max(seconds, 0) * unit + 1e-6), whole = Math.floor(total / unit);
  const rest = digits ? `,${String(total % unit).padStart(digits, "0")}` : "";
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}${rest}`;
}

/** Chênh lệch với vòng tốt nhất: "+0,35" là chậm hơn, "−0,35" là nhanh hơn. */
export function deltaText(seconds: number): string {
  return `${seconds < 0 ? "−" : "+"}${Math.abs(seconds).toFixed(2).replace(".", ",")}`;
}
