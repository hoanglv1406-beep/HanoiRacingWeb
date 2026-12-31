// Mở Chrome để nghiệm thu, dùng chung cho các script đo.
import { spawn } from "node:child_process";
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

/**
 * Đưa cửa sổ thử lên phía trước rồi theo dõi nó có ở đó không. Cửa sổ nằm sau thì Windows xếp Chrome sang nhân tiết kiệm điện, FPS đo được thấp hơn lúc chơi thật.
 * Chỉ dùng cho bài đo FPS, lúc không ai dùng máy: phím đang gõ sẽ rơi vào game.
 * @returns `share()` là phần trăm thời gian cửa sổ ở phía trước từ lần hỏi trước; `stop()` để dừng theo dõi
 */
export function keepFront(browser) {
  const seen = [], code = `Add-Type 'using System;using System.Runtime.InteropServices;public static class W{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern void keybd_event(byte k,byte s,uint f,UIntPtr e);}'
$h=[IntPtr]::Zero; for($i=0;$i -lt 40 -and $h -eq [IntPtr]::Zero;$i++){ $h=(Get-Process -Id ${browser.process().pid}).MainWindowHandle; Start-Sleep -Milliseconds 100 }
if([W]::GetForegroundWindow() -ne $h){ [W]::keybd_event(0x87,0,0,[UIntPtr]::Zero); [W]::keybd_event(0x87,0,2,[UIntPtr]::Zero); [void][W]::SetForegroundWindow($h) }
while($true){ [Console]::Out.WriteLine([int]([W]::GetForegroundWindow() -eq $h)); [Console]::Out.Flush(); Start-Sleep 1 }`;
  const watcher = spawn("powershell", ["-NoProfile", "-EncodedCommand", Buffer.from(code, "utf16le").toString("base64")], { windowsHide: true });
  watcher.stdout.on("data", (d) => { for (const m of String(d).matchAll(/[01]/g)) seen.push(+m[0]); });
  return { share: () => { const list = seen.splice(0); return list.length ? Math.round(100 * list.reduce((a, b) => a + b, 0) / list.length) : 0; }, stop: () => watcher.kill() };
}
