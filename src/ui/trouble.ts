/** Màn hình báo lỗi: luôn có lời giải thích tiếng Việt và nút tải lại, không bao giờ để màn hình đen. */
export function showTrouble(title: string, ...lines: string[]): void {
  document.querySelector("#trouble")?.remove(); document.exitPointerLock?.();
  const root = document.createElement("div"), box = document.createElement("section"), head = document.createElement("h2"), again = document.createElement("button");
  root.id = "trouble"; root.setAttribute("role", "alertdialog"); root.setAttribute("aria-label", title); head.textContent = title; again.type = "button"; again.textContent = "Tải lại game"; again.addEventListener("click", () => location.reload());
  box.append(head, ...lines.map((line) => { const p = document.createElement("p"); p.textContent = line; return p; }), again); root.append(box); document.body.append(root); again.focus();
}

/** Đổi lỗi của trình duyệt thành lời người chơi hiểu và làm theo được. */
export function explain(error: unknown, host = globalThis.location?.hostname ?? "localhost"): string[] {
  const text = error instanceof Error ? error.message : String(error);
  if (/WebGL/i.test(text)) return ["Trình duyệt không mở được WebGL 2, phần vẽ hình 3D của game.", "Hãy dùng Chrome hoặc Edge bản mới, bật \"Dùng tính năng tăng tốc đồ họa khi có thể\" trong phần Hệ thống của trình duyệt, rồi cập nhật driver card đồ họa."];
  if (/HTTP \d+|fetch|network|load/i.test(text)) return ["Có file của game không tải được.", /^(localhost|127\.0\.0\.1)$/.test(host) ? "Hãy xem cửa sổ choi-game.bat còn mở không. Nếu đã đóng thì chạy lại file đó rồi bấm Tải lại." : "Hãy kiểm tra mạng rồi bấm Tải lại.", `Chi tiết: ${text}`];
  if (/memory|allocation/i.test(text)) return ["Máy không còn đủ bộ nhớ.", "Hãy đóng bớt tab và chương trình khác rồi tải lại.", `Chi tiết: ${text}`];
  return ["Hãy bấm Tải lại. Kỷ lục và cài đặt vẫn còn.", `Chi tiết: ${text}`];
}
