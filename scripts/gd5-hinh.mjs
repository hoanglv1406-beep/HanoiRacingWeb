// Chụp các cảnh của GĐ5. Cần `npx vite build` trước. Mỗi lượt dưới 1 phút.
// Dùng: node scripts/gd5-hinh.mjs <thư mục trong artifacts/gd4> <cảnh> [cảnh ...]
// Cảnh: den[:xe] (đèn hậu lúc chạy và lúc phanh), ai (đèn hậu xe đối thủ), bac (đêm đầu bắc hồ), can[:xe] (cần gạt khi mưa), tên=x,y,z,tx,ty,tz[@trời]
import { mkdirSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const [folder = "thu", ...scenes] = process.argv.slice(2), OUT = `artifacts/gd4/${folder}`, PORT = 5195, wait = (ms) => new Promise((r) => setTimeout(r, ms)), problems = [];
const HIDE = "body > *:not(canvas):not(script) { display: none !important }", CARS = ["sport", "sedan", "suv"], quality = scenes.find((s) => ["low", "medium", "high"].includes(s)) ?? "medium";
let server, browser;
mkdirSync(OUT, { recursive: true });
try {
  server = await preview({ preview: { port: PORT }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" });
  let page; ({ browser, page } = await openChrome());
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); }); page.on("pageerror", (e) => problems.push(e.message));
  const first = scenes.some((s) => s.startsWith("can")) && !scenes.some((s) => /^(den|ai|bac)/.test(s)) ? "mua" : "dem";
  await page.goto(`http://localhost:${PORT}/?vao=tu-do&hinh=${quality}&troi=${first}`);
  await page.waitForFunction(() => window.__drive?.ready(), { timeout: 60000 });
  await page.addStyleTag({ content: HIDE });
  const shot = async (name, clip) => { await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 92, ...(clip ? { clip } : {}) }); console.log(name); };
  const sky = (id) => page.evaluate((id) => window.__race.sky(id), id);
  const size = await page.evaluate(() => [innerWidth, innerHeight]), middle = { x: size[0] * 0.3, y: size[1] * 0.46, width: size[0] * 0.4, height: size[1] * 0.4, scale: 1 };
  /** Chạy tới mét thứ s của tuyến đua rồi dừng ở đó, camera kiểu `camera`. */
  const go = async (s, camera, kmh = 0) => { await page.evaluate((s, camera, kmh) => { window.__drive.camera(camera); window.__drive.placeOnLoop(s, 0, kmh); }, s, camera, kmh); await page.waitForFunction(() => window.__drive.ready(), { timeout: 20000 }); await wait(500); };
  for (const scene of scenes) {
    const [what, which] = scene.split(":"), cars = which ? [which] : CARS;
    if (what === "den") { await sky("dem"); for (const car of cars) { await page.evaluate((id) => window.__drive.car(id), car); await go(1290, 0); await wait(300); await shot(`${process.env.TEN ?? "5-"}den-hau-${car}-thuong`, middle); await page.keyboard.down("Space"); await wait(300); await shot(`${process.env.TEN ?? "5-"}den-hau-${car}-phanh`, middle); await page.keyboard.up("Space"); } }
    else if (what === "ai") {
      // Đua thật, xe mình xuất phát cuối hàng nên thấy đuôi cả đoàn; đánh bật trộn xe để có đủ ba loại.
      await sky("dem"); const press = (text) => page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.textContent.startsWith(t)).click(), text);
      await page.keyboard.press("Escape"); await wait(200); await press("Về menu"); await wait(200); await press("Đua với AI"); await page.evaluate(() => window.__race.choose("easy", true)); await press("Vào đua"); await page.waitForFunction(() => window.__race.state().running, { timeout: 15000 });
      await page.evaluate(() => window.__race.pilot()); for (let i = 0; i < 6; i += 1) { await wait(1300); await shot(`${process.env.TEN ?? "5-"}den-hau-ai-${i + 1}`); }
      await page.keyboard.press("Escape"); await wait(200); await press("Về menu"); await wait(200); await press("Chạy tự do"); await press("Lên đường"); await wait(500);
    }
    else if (what === "bac") { await sky("dem"); await page.evaluate(() => window.__drive.car("sport")); for (const s of (which ?? "440,500,560,620").split(",").map(Number)) { await go(s, 0); await shot(`${process.env.TEN ?? "5-"}dem-${s}`); } }
    else if (what === "can") { await sky("mua"); for (const car of cars) { await page.evaluate((id) => window.__drive.car(id), car); await go(560, 2); await page.keyboard.press("Escape"); await wait(200); for (let i = 0; i < 4; i += 1) { await page.evaluate((t) => window.__view.rainClock(26 + t), [0.35, 0.75, 1.15, 2.4][i]); await wait(120); await shot(`${process.env.TEN ?? "5-"}can-gat-${car}-${i + 1}`); } await page.keyboard.press("Escape"); await wait(200); } }
    else if (scene.includes("=")) { const [name, rest] = scene.split("="), [at, day] = rest.split("@"), [x, y, z, tx, ty, tz] = at.split(",").map(Number); if (day) await sky(day); await page.evaluate((f, t) => window.__view.look(f, t), [x, y, z], [tx, ty, tz]); await wait(250); await page.waitForFunction(() => window.__view.ready(), { timeout: 30000 }); await wait(400); await shot(name); }
  }
  console.log("lỗi console:", problems.length, problems.slice(0, 5));
} finally { await browser?.close(); await server?.close(); }
