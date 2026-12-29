// Mở game trong trình duyệt thật, đọc tên GPU, đo FPS, gom lỗi console, chụp ảnh, rồi tắt hết.
// Dùng: npm run smoke            (Chrome)
//       npm run smoke -- edge    (Edge)
// Thêm "nvidia" ở cuối để ép riêng cửa sổ test dùng card rời, không đổi cài đặt Windows.
import { existsSync, mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { createServer } from "vite";

const BROWSERS = {
  chrome: ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"],
  edge: ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"],
};
const MEASURE_MS = 4000;

const options = process.argv.slice(2);
const forceNvidia = options.includes("nvidia");
const name = options.find((option) => option !== "nvidia") ?? "chrome";
const executablePath = BROWSERS[name]?.find((path) => existsSync(path));
if (!executablePath) throw new Error(`Không tìm thấy trình duyệt "${name}"`);

const args = ["--window-size=1600,900", "--no-first-run"];
if (forceNvidia) args.push("--force_high_performance_gpu");

const problems = [];
let server, browser;
try {
  server = await createServer({ server: { port: 5199 }, logLevel: "warn" });
  await server.listen();
  // Cửa sổ thật, hồ sơ tạm riêng: không đụng vào hồ sơ trình duyệt của người dùng.
  browser = await puppeteer.launch({ executablePath, headless: false, defaultViewport: null, args });
  const page = await browser.newPage();
  page.on("console", (message) => { if (["error", "warn"].includes(message.type())) problems.push(`${message.type()}: ${message.text()}`); });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("requestfailed", (request) => problems.push(`requestfailed: ${request.url()}`));

  await page.goto(server.resolvedUrls.local[0], { waitUntil: "load", timeout: 30000 });
  await page.waitForFunction(() => window.__smoke?.frames > 30, { timeout: 30000 });
  const read = () => page.evaluate(() => ({ ...window.__smoke, now: performance.now() }));
  const before = await read();
  await new Promise((resolve) => setTimeout(resolve, MEASURE_MS));
  const after = await read();

  mkdirSync("artifacts", { recursive: true });
  await page.screenshot({ path: `artifacts/smoke-${name}.png` });
  const seconds = (after.now - before.now) / 1000;
  console.log(JSON.stringify({
    browser: await browser.version(),
    gpu: after.gpu,
    rapier: after.rapier,
    fps: +((after.frames - before.frames) / seconds).toFixed(1),
    physicsHz: +((after.steps - before.steps) / seconds).toFixed(1),
    problems,
  }, null, 2));
} finally {
  await browser?.close();
  await server?.close();
}
if (problems.length) process.exitCode = 1;
