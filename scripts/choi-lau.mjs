// Chơi tự động liên tục, đổi đủ 3 xe và 4 kiểu trời, theo dõi RAM (nghiệm thu GĐ5). Cần `npx vite build` trước, không chạy cùng việc khác.
//   node scripts/choi-lau.mjs [phút, mặc định 20] [low|medium|high]
// Mỗi lượt khoảng 50 giây: một tổ hợp xe và trời, lần lượt đua AI, tính giờ, chạy tự do; máy lái, thỉnh thoảng húc tường, đổi camera, tạm dừng.
// Sau mỗi vòng đủ 12 tổ hợp thì về menu, dọn bộ nhớ, ghi RAM. Kết quả: artifacts/gd5/choi-lau.txt (ghi dần, xem được giữa chừng).
import { execFile } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { preview } from "vite";
import { keepFront, openChrome } from "./browser.mjs";

const args = process.argv.slice(2), minutes = Number(args.find((a) => /^[\d.]+$/.test(a)) ?? 20), quality = args.find((a) => ["low", "medium", "high"].includes(a)) ?? "medium", OUT = "artifacts/gd5/choi-lau.txt", wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync("artifacts/gd5", { recursive: true }); writeFileSync(OUT, ""); const log = (text) => { console.log(text); appendFileSync(OUT, `${text}\n`); }, problems = [], CARS = ["sport", "sedan", "suv"], SKIES = ["trua", "dem", "mua", "hoanghon"], MODES = ["Đua với AI", "Tính giờ", "Chạy tự do"];
const server = await preview({ preview: { port: 5290 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" }), { browser, page } = await openChrome(), root = browser.process().pid, front = keepFront(browser);
/** RAM riêng (MB) của mọi tiến trình thuộc cửa sổ Chrome này. */
const ram = async () => { const { stdout } = await promisify(execFile)("powershell", ["-NoProfile", "-Command", `$all = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'"; $ids = @(${root}); $ids += ($all | Where-Object ParentProcessId -eq ${root}).ProcessId; [int]((Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB)`], { windowsHide: true }); return Number(stdout); };
page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); }); page.on("pageerror", (e) => problems.push(e.message)); page.on("error", (e) => problems.push(`TRANG SẬP: ${e.message}`));
const click = async (text) => { await page.evaluate((t) => { const b = [...document.querySelectorAll(".menu button")].find((el) => el.checkVisibility() && el.textContent.startsWith(t)); if (!b) throw new Error(`Không thấy nút "${t}"`); b.click(); }, text); await wait(300); }, state = () => page.evaluate(() => window.__race.state()), marks = []; let failed = 0;
try {
  await page.goto(`http://localhost:5290/?hinh=${quality}`); await page.waitForFunction(() => document.querySelector("#loading.done"), { timeout: 60000 }); await page.keyboard.press("ArrowDown"); const cdp = await page.createCDPSession(), begin = Date.now(), end = begin + minutes * 60000;
  log(`Bắt đầu, mức ${quality}, ${minutes} phút, RAM ${await ram()} MB`);
  for (let turn = 0; Date.now() < end; turn += 1) {
    const car = CARS[turn % 3], sky = SKIES[turn % 4], mode = MODES[Math.floor(turn / 3 + turn) % 3];
    await page.evaluate(async (car, sky) => { await window.__race.sky(sky); await window.__drive.car(car); window.__race.choose("normal", true); }, car, sky);
    await click(mode); await page.keyboard.press("Enter"); await page.waitForFunction((free) => window.__race.state().running || (free && window.__race.state().mode === "free"), { timeout: 25000 }, mode === "Chạy tự do"); await wait(500);
    if (mode === "Đua với AI") await page.evaluate(() => window.__race.pilot()); else await page.evaluate(() => window.__drive.autopilot(true));
    await page.evaluate(() => window.__drive.frames.start()); front.share(); await wait(13000); await page.keyboard.press("KeyC"); await wait(7000); await page.keyboard.press("KeyC"); await wait(6000);
    await page.keyboard.press("Escape"); await wait(700); const paused = (await state()).paused; await page.keyboard.press("Escape"); await wait(400); if (!paused) { failed += 1; log("HỎNG: Esc không tạm dừng"); }
    // Tự lái ẩu vài giây: giữ ga bẻ lái cho húc, rồi đặt lại xe.
    if (mode !== "Đua với AI") { await page.keyboard.down("KeyW"); await page.keyboard.down("KeyD"); await wait(3500); await page.keyboard.up("KeyD"); await wait(1500); await page.keyboard.up("KeyW"); await page.keyboard.press("KeyR"); await wait(1500); await page.evaluate(() => window.__drive.autopilot(true)); await wait(4000); } else await wait(9000);
    const ahead = front.share(), rows = await page.evaluate(() => window.__drive.frames.stop().map((r) => r[0])), s = await state(), d = await page.evaluate(() => window.__drive.state()), sorted = [...rows].sort((a, b) => b - a), low = sorted.slice(0, Math.ceil(rows.length / 100));
    const ok = s.sound === "running" && d.falls === 0 && d.position.every(Number.isFinite) && Math.abs(d.position[1]) < 30; if (!ok) failed += 1;
    log(`${((Date.now() - begin) / 60000).toFixed(1).padStart(5)} phút  ${mode.padEnd(11)} ${car.padEnd(5)} ${sky.padEnd(8)} FPS ${(1000 * rows.length / rows.reduce((a, b) => a + b, 0)).toFixed(0)}, 1% thấp ${(1000 * low.length / low.reduce((a, b) => a + b, 0)).toFixed(0)}, ${s.voices} tiếng máy, lưới ${s.geometries}, ảnh ${s.textures}, shader ${s.programs}, phía trước ${ahead}%${ok ? "" : `  HỎNG ${JSON.stringify([s.sound, d.falls, d.position])}`}`);
    await page.keyboard.press("Escape"); await wait(400); await click("Về menu"); await wait(500);
    if (turn % 4 === 3) { await cdp.send("HeapProfiler.collectGarbage"); await wait(1200); const heap = (await cdp.send("Runtime.getHeapUsage")).usedSize / 1e6, all = await ram(); marks.push({ at: (Date.now() - begin) / 60000, heap, all }); log(`        ở menu, đã dọn: JS ${heap.toFixed(1)} MB, cả trình duyệt ${all} MB, lỗi console ${problems.length}`); }
  }
  // Bỏ hai mốc đầu (đang nạp shader và ảnh của đủ bốn kiểu trời), rồi tính độ dốc.
  const later = marks.slice(2), slope = (key) => { const x = later.map((m) => m.at), y = later.map((m) => m[key]), mx = x.reduce((a, b) => a + b, 0) / x.length, my = y.reduce((a, b) => a + b, 0) / y.length; return x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / x.reduce((s, v) => s + (v - mx) ** 2, 0); };
  if (later.length > 2) log(`RAM sau lúc nạp đủ: JS ${slope("heap").toFixed(2)} MB mỗi phút, cả trình duyệt ${slope("all").toFixed(1)} MB mỗi phút (${later[0].all} rồi ${later.at(-1).all} MB, cao nhất ${Math.max(...marks.map((m) => m.all))} MB)`);
} catch (error) { failed += 1; log(`HỎNG: ${error.message}`); await page.screenshot({ path: "artifacts/gd5/choi-lau-hong.png" }).catch(() => undefined); }
finally { log(`Xong: ${failed} chỗ hỏng, ${problems.length} lỗi console ${problems.slice(0, 5).join(" | ")}`); front.stop(); await browser.close().catch(() => undefined); await server.close(); }
process.exit(failed || problems.length ? 1 : 0);
