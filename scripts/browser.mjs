// Mở Chrome để nghiệm thu, dùng chung cho các script đo.
import puppeteer from "puppeteer-core";

/**
 * Cửa sổ phải vừa đúng màn hình. Giả lập khung hình to hơn màn hình thì Windows phải ghép ảnh thêm một lượt,
 * 1% thấp tụt còn khoảng 50 FPS ngay cả với một trang trống, số đo không còn nói gì về game.
 * @param mode "fullscreen" (toàn màn hình) hoặc "maximized" (cửa sổ phóng to, còn thanh địa chỉ)
 */
export async function openChrome(mode = "fullscreen", options = {}) {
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
  await new Promise((done) => setTimeout(done, 700));
  return { browser, page };
}
