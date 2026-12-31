// Đo FPS trung bình và 1% thấp ở năm tình huống (chạy thường, drift, va chạm, tính giờ có bóng mờ, đua 6 xe bám sát nhau), trong Chrome thật ép card NVIDIA. Cần `npm run build` trước. Khoảng 1 phút.
// Có kèm một trang trống làm đối chứng: trang trống cũng tụt thì chỗ khựng là do máy đang bận, không phải do game.
//   node scripts/fps-test.mjs [giây mỗi tình huống, mặc định 14] [sport|sedan|suv] [fullscreen|maximized]
// Khung hình chậm được ghi kèm thời gian từng phần việc (src/core/frameLog.ts) để biết nguyên nhân.
import { mkdirSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const seconds = Number(process.argv[2] ?? 14), only = process.argv[3], mode = process.argv[4] ?? "fullscreen";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const PARTS = ["physics", "ground", "audio", "effects", "view", "hud", "stream", "render"];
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
  mkdirSync("artifacts/gd3", { recursive: true });
  server = await preview({ build: { outDir: process.env.DIST ?? "dist" }, preview: { port: 5196 }, logLevel: "warn" });
  const opened = await openChrome(mode), { page } = opened; browser = opened.browser;
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("http://localhost:5196/?vao=tu-do", { waitUntil: "load" });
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
  // Trang trống chỉ xóa màn hình: cho biết máy lúc này đạt tối đa bao nhiêu. Game không thể mượt hơn mức đó.
  // Xen kẽ với game vì máy lúc bận lúc rảnh.
  const blank = await browser.newPage();
  await blank.setContent(`<body style="margin:0"><canvas width=1920 height=1080 style="display:block"></canvas><script>const g=document.querySelector("canvas").getContext("webgl2",{powerPreference:"high-performance"});let last=0;window.rows=[];(function f(t){if(last)rows.push([t-last,0,0,0,0,0,0,0]);last=t;g.clearColor(t/1000%1,0,0,1);g.clear(16384);requestAnimationFrame(f)})(0)</script>`);
  const empty = [], half = seconds / 2;
  for (const name of ["thường", "drift", "va"]) {
    await blank.bringToFront(); await wait(700); await blank.evaluate(() => { window.rows.length = 0; }); await wait(half * 1000); empty.push(...await blank.evaluate(() => window.rows));
    await page.bringToFront(); await wait(700); await run(name);
  }
  report["trang trống"] = summary(empty);
  // Tính giờ, đủ HUD, rào chắn và bóng mờ. Chạy nhanh một vòng trước để có bóng mờ, rồi đo ở tốc độ thật.
  const go = async (text) => { await page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)).click(), text); await wait(300); };
  const lap = () => page.waitForFunction(() => window.__race.state().events.some((e) => e.kind === "lap"), { timeout: 40000 });
  await page.keyboard.press("Escape"); await wait(300); await go("Về menu"); await go("Tính giờ"); await go("Vào đua");
  await page.evaluate(() => { window.__drive.autopilot(true); window.__race.allowPilotRecord(); window.__race.speed = 8; }); await lap();
  await page.evaluate(() => { window.__race.speed = 1; }); await wait(1000);
  const race = await page.evaluate((ms) => new Promise((done) => {
    const { frames } = window.__drive; let calls = 0, triangles = 0, ghost = 0, n = 0;
    const watch = setInterval(() => { const v = window.__view.stats(); calls = Math.max(calls, v.calls); triangles = Math.max(triangles, v.triangles); ghost += window.__race.state().ghost; n += 1; }, 500);
    frames.start(); setTimeout(() => { clearInterval(watch); done({ rows: frames.stop(), calls, triangles, ghost: ghost / n }); }, ms);
  }), seconds * 1000);
  report["đua"] = { ...summary(race.rows), calls: race.calls, triangles: race.triangles, ghostShown: race.ghost };
  // Đua với AI, đủ 6 xe. Đo ngay từ lúc xuất phát, khi cả đoàn còn bám đuôi nhau trước mặt người chơi, là lúc nặng nhất.
  await page.keyboard.press("Escape"); await wait(300); await go("Về menu"); await go("Đua với AI"); await page.evaluate(() => window.__race.choose("normal", false)); await go("Vào đua");
  await page.waitForFunction(() => window.__race.state().running, { timeout: 15000 });
  const pack = await page.evaluate((ms) => new Promise((done) => {
    window.__race.pilot(); const { frames } = window.__drive; let calls = 0, triangles = 0, spread = 0, n = 0;
    const watch = setInterval(() => { const v = window.__view.stats(), cars = window.__race.state().race.cars.map((c) => c.progress); calls = Math.max(calls, v.calls); triangles = Math.max(triangles, v.triangles); spread += Math.max(...cars) - Math.min(...cars); n += 1; }, 500);
    frames.start(); setTimeout(() => { clearInterval(watch); done({ rows: frames.stop(), calls, triangles, spread: spread / n }); }, ms);
  }), Math.max(seconds, 15) * 1000);
  report["đua AI"] = { ...summary(pack.rows), calls: pack.calls, triangles: pack.triangles, cars: 6, packMetres: Math.round(pack.spread) };
} finally {
  report.problems = problems;
  writeFileSync(`artifacts/gd3/fps-${only ?? "sport"}-${mode}.json`, JSON.stringify(report, null, 1));
  console.log(report.view, report.gpu, "lỗi console:", problems.length, ...problems);
  for (const name of ["trang trống", "thường", "drift", "va", "đua", "đua AI"]) if (report[name]) { const { meanParts, slowParts, slowest, ...r } = report[name]; console.log(name, JSON.stringify(r), ...(name === "trang trống" ? [] : ["\n  TB từng phần", JSON.stringify(meanParts), "\n  1% chậm nhất", JSON.stringify(slowParts)])); }
  await browser?.close(); await server?.close();
}
