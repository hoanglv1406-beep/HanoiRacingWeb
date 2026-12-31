// Mở Chrome để nghiệm thu, dùng chung cho các script đo.
import puppeteer from "puppeteer-core";

/**
 * Cửa sổ phải vừa đúng màn hình. Giả lập khung hình to hơn màn hình thì Windows phải ghép ảnh thêm một lượt,
 * 1% thấp tụt còn khoảng 50 FPS ngay cả với một trang trống, số đo không còn nói gì về game.
 * @param mode "fullscreen" (toàn màn hình) hoặc "maximized" (cửa sổ phóng to, còn thanh địa chỉ)
 */
export async function openChrome(mode = "fullscreen", { first = false, ...options } = {}) {
  const browser = await puppeteer.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false, defaultViewport: null,
    // Bỏ dòng "Chrome đang bị điều khiển tự động" vì nó chiếm 56 điểm ảnh chiều cao.
    ignoreDefaultArgs: ["--enable-automation"], ...options,
    args: ["--no-first-run", "--no-default-browser-check", "--force_high_performance_gpu", "--start-maximized",
      // Cửa sổ bị ứng dụng khác che thì Chrome ngừng vẽ, bài đo sẽ treo.
      "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"],
  });
  const [page] = await browser.pages();
  const session = await page.createCDPSession(), { windowId } = await session.send("Browser.getWindowForTarget");
  await session.send("Browser.setWindowBounds", { windowId, bounds: { windowState: mode } });
  // Coi trang như luôn có tiêu điểm: game tự tạm dừng khi mất tiêu điểm, bấm sang cửa sổ khác lúc đang đo sẽ làm hỏng bài thử.
  await session.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  // Bỏ qua lần chơi đầu (đo máy, mời học lái); bài thử nào cần thì đặt `first: true`.
  if (!first) await page.evaluateOnNewDocument(() => { try { localStorage.setItem("hanoi-racing.first.1", "xong"); } catch { /* trang trống */ } });
  await new Promise((done) => setTimeout(done, 700));
  return { browser, page };
}
