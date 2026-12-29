// Nghiệm thu GĐ1 trong trình duyệt thật: ảnh từ trên xuống để chồng lớp, ảnh từng công trình,
// bay một vòng hồ đo FPS, rồi kiểm tra ô xa có được giải phóng không.
// Dùng: node scripts/shots.mjs   (Chrome, ép card NVIDIA)
import { mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { preview } from "vite";

const OUT = "artifacts/gd1";
const problems = [];
let server, browser;
mkdirSync(OUT, { recursive: true });
try {
  server = await preview({ preview: { port: 5198 }, logLevel: "warn" });
  browser = await puppeteer.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false,
    defaultViewport: { width: 1920, height: 1080 }, args: ["--window-size=1940,1180", "--no-first-run", "--force_high_performance_gpu"],
  });
  const page = await browser.newPage();
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`requestfailed: ${r.url()}`));
  const start = Date.now();
  await page.goto("http://localhost:5198/?vao=tu-do", { waitUntil: "load", timeout: 30000 });
  await page.waitForFunction(() => window.__view?.ready(), { timeout: 30000 });
  const report = { gpu: await page.evaluate(() => window.__smoke.gpu), loadMs: Date.now() - start, shots: {} };

  const settle = async () => {
    await page.waitForFunction(() => window.__view.ready(), { timeout: 20000 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  const shot = async (name) => {
    await settle();
    await new Promise((r) => setTimeout(r, 300)); // chờ bảng thông tin cập nhật theo góc nhìn mới
    report.shots[name] = await page.evaluate(() => window.__view.stats());
    await page.screenshot({ path: `${OUT}/${name}.png` });
  };
  await page.keyboard.press("Digit0"); // game mở ra ở chế độ lái xe
  await shot("toan-canh");
  for (const [key, name] of [["1", "thap-rua"], ["2", "the-huc"], ["3", "ngoc-son"], ["4", "thap-but"], ["5", "nha-hat-lon"], ["6", "trang-tien-plaza"]]) {
    await page.keyboard.press(`Digit${key}`);
    await new Promise((r) => setTimeout(r, 200));
    await shot(name);
  }
  for (const [name, from, to] of [
    ["duong-dinh-tien-hoang", [98, 2.2, 215], [113, 1.5, 60]], ["nga-tu-hang-khay", [79, 14, 400], [70, 0, 340]],
    ["pho-co", [-143, 2.6, -468], [-189, 4.2, -573]], ["cau-chuong-duong", [255, 40, -590], [215, 0, -735]], ["duoi-cau", [262, 2.5, -622], [205, 3, -735]],
  ]) { await page.evaluate((f, t) => window.__view.look(f, t), from, to); await shot(name); }
  await page.keyboard.press("KeyO"); await shot("tim-duong-osm"); await page.keyboard.press("KeyO");

  // Điều khiển thật: bấm để khóa chuột, giữ W phải bay đi, lăn chuột phải đổi tốc độ.
  const hud = () => page.$eval("#status", (el) => el.textContent.split("\n")[1]);
  await page.keyboard.press("F3"); await page.keyboard.press("Digit0");
  await new Promise((r) => setTimeout(r, 400));
  const before = await hud();
  await page.mouse.click(960, 540);
  await new Promise((r) => setTimeout(r, 300));
  const locked = await page.evaluate(() => document.pointerLockElement?.tagName === "CANVAS");
  await page.mouse.wheel({ deltaY: -100 });
  await page.keyboard.down("KeyW"); await new Promise((r) => setTimeout(r, 1000)); await page.keyboard.up("KeyW");
  await new Promise((r) => setTimeout(r, 400));
  report.controls = { locked, before, after: await hud() };
  await page.evaluate(() => document.exitPointerLock());

  await page.addStyleTag({ content: ".panel { display: none !important }" });
  for (const [name, x, z, half] of [["tren-xuong-ho", 0, 0, 420], ["tren-xuong-nga-tu", 79, 366, 90], ["tren-xuong-cau", 230, -720, 130], ["tren-xuong-toan-map", 0, -77, 850]]) {
    await page.evaluate((...a) => window.__view.top(...a), x, z, half);
    await shot(name);
  }

  // Bay vòng quanh hồ ở tầm xe rồi tầm cao, đo từng khung hình.
  report.flight = await page.evaluate(async () => {
    const loop = Array.from({ length: 720 }, (_, i) => { const a = i / 720 * Math.PI * 2; return [105 * Math.sin(a), 340 * Math.cos(a)]; });
    const results = {};
    for (const [name, height] of [["tam-thap-3m", 3], ["tam-cao-60m", 60]]) {
      const times = []; let calls = 0, triangles = 0, last = performance.now();
      for (let i = 0; i < loop.length; i += 1) {
        const [x, z] = loop[i], [tx, tz] = loop[(i + 40) % loop.length];
        window.__view.look([x, height + 2, z], [tx * 1.3, 3, tz * 1.1]);
        const now = await new Promise(requestAnimationFrame);
        times.push(now - last); last = now;
        const s = window.__view.stats(); calls = Math.max(calls, s.calls); triangles = Math.max(triangles, s.triangles);
      }
      const sorted = times.slice(5).sort((a, b) => b - a), worst = sorted.slice(0, Math.ceil(sorted.length / 100));
      const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
      results[name] = { fps: +(1000 / mean(sorted)).toFixed(1), low1: +(1000 / mean(worst)).toFixed(1), maxCalls: calls, maxTriangles: triangles };
    }
    return results;
  });

  // Đi xa rồi về, 6 lượt: số hình học trong bộ nhớ phải trở lại như cũ.
  report.streaming = [];
  for (let i = 0; i < 6; i += 1) {
    for (const [side, x, z] of [["bắc", -600, -850], ["nam", 600, 700]]) {
      await page.evaluate((a, b) => window.__view.look([a, 5, b], [a, 5, b - 50]), x, z);
      await new Promise((r) => setTimeout(r, 250));
      await settle();
      if (i === 0 || i === 5) report.streaming.push({ round: i + 1, side, ...(await page.evaluate(() => window.__view.stats())) });
    }
  }
  report.jsHeapMB = Math.round((await page.metrics()).JSHeapUsedSize / 1e6);
  report.problems = problems;
  writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
} finally {
  await browser?.close();
  await server?.close();
}
if (problems.length) process.exitCode = 1;
