// Chụp dọc tuyến đua ở tầm mắt người lái (1,2 m), nhìn tới điểm cách 40 m phía trước.
// Dùng: node scripts/loop-shots.mjs [s1 s2 ...]   (cần npm run build trước)
import { mkdirSync, readFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { preview } from "vite";

const EYE = 1.2, OUT = "artifacts/gd1/nguoi-lai";
const { points, length, sections } = JSON.parse(readFileSync("public/map/race_loop.json", "utf8"));
const spots = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [330, 470, 620, 960, 1310, 1490];
const problems = [];
let server, browser;
mkdirSync(OUT, { recursive: true });
try {
  server = await preview({ preview: { port: 5197 }, logLevel: "warn" });
  browser = await puppeteer.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false,
    defaultViewport: { width: 1920, height: 1080 }, args: ["--window-size=1940,1180", "--no-first-run", "--force_high_performance_gpu"],
  });
  const page = await browser.newPage();
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("http://localhost:5197/?vao=tu-do", { waitUntil: "load", timeout: 30000 });
  await page.waitForFunction(() => window.__view?.ready(), { timeout: 30000 });
  for (const s of spots) {
    const [x, y, z, left, right] = points[s], [tx, ty, tz] = points[(s + 40) % length];
    await page.evaluate((f, t) => window.__view.look(f, t), [x, y + EYE, z], [tx, ty + EYE - 0.4, tz]);
    await page.waitForFunction(() => window.__view.ready(), { timeout: 20000 });
    await new Promise((r) => setTimeout(r, 350));
    const file = `${OUT}/s${String(s).padStart(4, "0")}.png`;
    await page.screenshot({ path: file });
    console.log(file, sections.find((k) => s >= k.start && s < k.end).name, `rộng ${(left + right).toFixed(1)} m`);
  }
} finally {
  await browser?.close();
  await server?.close();
}
console.log("lỗi console:", problems.length, ...problems);
if (problems.length) process.exitCode = 1;
