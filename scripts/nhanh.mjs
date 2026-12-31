// Kiểm nhanh sau mỗi mục (khoảng 45 giây): đo 20 giây đua 6 xe bám sát rồi chụp 3 góc đang lái. Cần `npm run build` trước.
// Dùng: node scripts/nhanh.mjs <tên lượt> [low|medium|high] [khongdo] [khonglai] [trongxe] [vaodua: chụp khi đang tính giờ, có rào, cờ, khán giả] [troi:trua|hoanghon|dem|mua] [tên=x,y,z,tx,ty,tz ...]   Ảnh vào artifacts/gd4c/<tên lượt>/.
// Tham số cuối chụp thêm góc tùy ý: mắt ở (x, y, z) nhìn tới (tx, ty, tz). "khongdo" bỏ phần đo.
import { mkdirSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const args = process.argv.slice(2), label = args[0] ?? "thu", quality = args.find((a) => ["low", "medium", "high"].includes(a)) ?? "medium", sky = args.find((a) => a.startsWith("troi:"))?.slice(5) ?? "trua", OUT = `artifacts/gd4c/${label}`;
const free = args.filter((a) => a.includes("=")).map((a) => { const [name, at] = a.split("="); return [name, at.split(",").map(Number)]; });
const DRIVE = args.includes("khonglai") ? [] : [["lai-1", 180, 0], ["lai-2", 560, 0], ["lai-4", 1290, 0], ...(args.includes("trongxe") ? [["trong-xe", 560, 2]] : [])], MS = 20000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), problems = [], report = { quality, sky, stats: {} };
let server, browser;
mkdirSync(OUT, { recursive: true });
try {
  server = await preview({ preview: { port: 5197 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" });
  let page; ({ browser, page } = await openChrome());
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); }); page.on("pageerror", (e) => problems.push(e.message));
  const open = async (query) => {
    await page.goto(`http://localhost:5197/?hinh=${quality}&troi=${sky}${query}`);
    await page.waitForFunction(() => document.querySelector("#loading.done") || document.querySelector("#loading span").textContent.startsWith("Không khởi động"), { timeout: 60000 });
    if (!await page.$("#loading.done")) throw new Error([await page.$eval("#loading span", (el) => el.textContent), ...problems].join("\n"));
  };
  await open("");
  const go = async (text) => { await page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)).click(), text); await wait(250); };
  if (!args.includes("khongdo")) {
    await go("Đua với AI"); await page.evaluate(() => window.__race.choose("normal", false)); await go("Vào đua");
    await page.waitForFunction(() => window.__race.state().running, { timeout: 15000 });
    const run = await page.evaluate((ms) => new Promise((done) => {
      window.__race.pilot(); const { frames } = window.__drive; let calls = 0, triangles = 0;
      const watch = setInterval(() => { const v = window.__view.stats(); calls = Math.max(calls, v.calls); triangles = Math.max(triangles, v.triangles); }, 100);
      frames.start(); setTimeout(() => { clearInterval(watch); done({ rows: frames.stop(), calls, triangles }); }, ms);
    }), MS);
    const gaps = run.rows.map((r) => r[0]).sort((a, b) => b - a), low = gaps.slice(0, Math.ceil(gaps.length / 100)), mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
    Object.assign(report, { gpu: (await page.evaluate(() => window.__smoke.gpu)).vendor, fps: +(1000 / mean(gaps)).toFixed(1), low1: +(1000 / mean(low)).toFixed(1), worstMs: +gaps[0].toFixed(1), calls: run.calls, triangles: run.triangles, renderMs: +mean(run.rows.map((r) => r[7])).toFixed(2) });
    console.log(JSON.stringify({ ...report, stats: undefined }));
    await page.keyboard.press("Escape"); await wait(250); await go("Về menu");
  }
  if (args.includes("vaodua")) { await go("Tính giờ"); await go("Vào đua"); await page.waitForFunction(() => window.__race.state().running, { timeout: 15000 }); } else { await go("Chạy tự do"); await go("Lên đường"); } await wait(300);
  const shoot = async (name) => { await wait(350); report.stats[name] = await page.evaluate(() => window.__view.stats()); await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 90 }); };
  const style = await page.addStyleTag({ content: "#menu, .menu, [aria-label=Menu] { display: none !important }" });
  for (const [name, s, camera] of DRIVE) {
    await page.evaluate((s, camera) => { window.__drive.camera(camera); window.__drive.placeOnLoop(s - 35); }, s, camera);
    await page.waitForFunction(() => window.__drive.ready(), { timeout: 20000 });
    await page.evaluate((s) => { window.__drive.placeOnLoop(s - 35, 0, 45); window.__drive.autopilot(true); }, s);
    await page.waitForFunction((s) => { const at = window.__drive.state().loopS; return at >= s && at < s + 60; }, { polling: "raf", timeout: 15000 }, s);
    await page.keyboard.press("Escape"); await shoot(name); await page.keyboard.press("Escape"); await wait(150);
  }
  if (free.length) {
    await page.addStyleTag({ content: "body > *:not(canvas):not(script) { display: none !important }" });
    for (const [name, [x, y, z, tx, ty, tz]] of free) {
      await page.evaluate((f, t) => window.__view.look(f, t), [x, y, z], [tx, ty, tz]); await wait(250);
      await page.waitForFunction(() => window.__view.ready(), { timeout: 30000 }); await shoot(name);
    }
  }
  console.table(report.stats); void style;
  report.problems = problems; writeFileSync(`${OUT}/so-lieu.json`, JSON.stringify(report, null, 1)); console.log("lỗi console:", problems.length, problems.slice(0, 5));
} finally { await browser?.close(); await server?.close(); }
