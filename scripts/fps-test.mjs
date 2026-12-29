// Đo FPS trung bình và 1% thấp ở ba tình huống, trong Chrome thật ép card NVIDIA. Cần `npm run build` trước. Khoảng 1 phút.
//   node scripts/fps-test.mjs [giây mỗi tình huống, mặc định 14] [sport|sedan|suv] [fullscreen|maximized]
// Khung hình chậm được ghi kèm thời gian từng phần việc (src/core/frameLog.ts) để biết nguyên nhân.
import { mkdirSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const seconds = Number(process.argv[2] ?? 14), only = process.argv[3], mode = process.argv[4] ?? "fullscreen";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const PARTS = ["physics", "ground", "effects", "view", "hud", "stream", "render"];
const report = {}, problems = [];
let server, browser;

const mean = (l) => l.reduce((a, b) => a + b, 0) / Math.max(l.length, 1);
function summary(rows) {
  const slow = [...rows].sort((a, b) => b[0] - a[0]), low = slow.slice(0, Math.ceil(rows.length / 100));
  return { fps: +(1000 / mean(rows.map((r) => r[0]))).toFixed(1), low1: +(1000 / mean(low.map((r) => r[0]))).toFixed(1), worstMs: +slow[0][0].toFixed(1), frames: rows.length,
    over17ms: rows.filter((r) => r[0] > 17).length,
    meanParts: Object.fromEntries(PARTS.map((p, i) => [p, +mean(rows.map((r) => r[i + 1])).toFixed(2)])),
    slowParts: Object.fromEntries(PARTS.map((p, i) => [p, +mean(low.map((r) => r[i + 1])).toFixed(2)])),
    slowest: slow.slice(0, 6).map((r) => `${r[0].toFixed(1)} ms, tự tốn ${r.slice(1).reduce((a, b) => a + b, 0).toFixed(1)}`) };
}

try {
  mkdirSync("artifacts/gd2", { recursive: true });
  server = await preview({ preview: { port: 5196 }, logLevel: "warn" });
  const opened = await openChrome(mode), { page } = opened; browser = opened.browser;
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("http://localhost:5196/", { waitUntil: "load" });
  await page.waitForFunction(() => window.__drive?.ready(), { timeout: 30000 });
  report.view = await page.evaluate((m) => `${m} ${innerWidth}x${innerHeight}`, mode);
  report.gpu = (await page.evaluate(() => window.__smoke.gpu)).vendor;
  if (only && only !== "sport") await page.evaluate((id) => window.__drive.car(id), only);
  await page.keyboard.press("KeyO"); await page.keyboard.press("KeyO"); // đánh thức âm thanh
  await wait(2500);

  // Kịch bản chạy hẳn trong trang để không có lệnh nào từ ngoài chen vào lúc đo.
  const run = async (name) => {
    const rows = await page.evaluate((kind, ms) => new Promise((done) => {
      const d = window.__drive, key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
      const all = ["KeyW", "KeyA", "Space"], up = () => all.forEach((c) => key("keyup", c));
      let timer = 0, n = 0;
      const drift = () => { up(); d.placeOnLoop([60, 0, 110][n++ % 3], 0, 60); key("keydown", "KeyA"); key("keydown", "Space"); setTimeout(() => { key("keyup", "Space"); key("keydown", "KeyW"); }, 420); };
      const crash = () => { up(); d.placeOnLoop([1300, 1304, 1296][n++ % 3], -Math.PI / 3, 60); key("keydown", "KeyW"); };
      if (kind === "thường") { d.placeOnLoop(0); d.autopilot(true); }
      else { d.autopilot(false); const go = kind === "drift" ? drift : crash; go(); timer = setInterval(go, kind === "drift" ? 2600 : 1300); }
      setTimeout(() => { d.frames.start(); setTimeout(() => { clearInterval(timer); up(); done(d.frames.stop()); }, ms); }, 1000);
    }), name, seconds * 1000);
    report[name] = summary(rows);
  };
  for (const name of ["thường", "drift", "va"]) await run(name);
} finally {
  report.problems = problems;
  writeFileSync(`artifacts/gd2/fps-${only ?? "sport"}-${mode}.json`, JSON.stringify(report, null, 1));
  console.log(report.view, report.gpu, "lỗi console:", problems.length, ...problems);
  for (const name of ["thường", "drift", "va"]) if (report[name]) { const { meanParts, slowParts, slowest, ...r } = report[name]; console.log(name, JSON.stringify(r), "\n  TB từng phần", JSON.stringify(meanParts), "\n  1% chậm nhất", JSON.stringify(slowParts)); }
  await browser?.close(); await server?.close();
}
