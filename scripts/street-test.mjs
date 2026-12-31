// Thử đồ vỉa hè trong Chrome (khoảng 45 giây, cần `npx vite build`): húc các dãy xe máy, bàn ghế; đếm món văng, tốc độ mất đi, số món cùng văng;
// chạy lại thì mọi thứ về chỗ cũ; lao vào rào khán giả thì rào chặn lại. Dùng: node scripts/street-test.mjs
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const { items, fence } = JSON.parse(readFileSync("public/map/street.json", "utf8")), wait = (ms) => new Promise((r) => setTimeout(r, ms)), problems = [], fails = [];
const check = (ok, text) => { console.log(ok ? "ĐẠT " : "HỎNG", text); if (!ok) fails.push(text); };
let server, browser;
try {
  server = await preview({ preview: { port: 5196 }, logLevel: "warn" }); let page; ({ browser, page } = await openChrome());
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); }); page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("http://localhost:5196/?hinh=medium"); await page.waitForSelector("#loading.done", { timeout: 60000 });
  const go = async (text) => { await page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)).click(), text); await wait(250); };
  await go("Chạy tự do"); await go("Lên đường");
  // Các dãy đông nhất: mỗi món tính số món khác cách dưới 5 m dọc theo tường.
  const near = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]) < 500, rows = [...items].map((a) => [a, items.filter((b) => near(a, b)).length]).sort((x, y) => y[1] - x[1]), picked = [];
  for (const [a] of rows) if (picked.length < 6 && picked.every((b) => Math.hypot(a[0] - b[0], a[2] - b[2]) > 3000)) picked.push(a);
  let most = 0, moved = 0;
  for (const [i, [x, y, z, , , , out]] of picked.entries()) {
    const h = out * Math.PI / 180, ox = Math.sin(h), oz = -Math.cos(h), side = i % 2 ? 1 : -1, heading = Math.atan2(-oz * side, ox * side); // chạy dọc theo tường
    const at = [x / 100 + ox * 0.6 - Math.sin(heading) * 9, y / 100 + 0.2, z / 100 + oz * 0.6 - Math.cos(heading) * 9, heading];
    await page.evaluate((a) => window.__drive.placeAt(...a, 0), at); await page.waitForFunction(() => window.__drive.ready(), { timeout: 20000 });
    const result = await page.evaluate((a) => new Promise((done) => { const before = window.__drive.street().moved; window.__drive.placeAt(...a, 70); let top = 0, slow = 70; const until = performance.now() + 2200; const look = () => { const s = window.__drive.street(); top = Math.max(top, s.flying); slow = Math.min(slow, window.__drive.state().kmh); if (performance.now() < until) requestAnimationFrame(look); else done({ hit: window.__drive.street().moved - before, top, slow: Math.round(slow), falls: window.__drive.state().falls }); }; look(); }), at);
    console.log(`dãy ${i + 1}:`, JSON.stringify(result)); most = Math.max(most, result.top); moved += result.hit;
    if (i === 0) await page.screenshot({ path: "artifacts/gd4c/huc.jpg", type: "jpeg", quality: 85 });
  }
  check(moved >= 15, `húc văng ${moved} món qua sáu dãy`); check(most > 0 && most <= 20, `nhiều nhất ${most} món cùng văng (giới hạn 20)`);
  await wait(3000); const still = await page.evaluate(() => window.__drive.street()); check(still.flying === 0, `sau 3 giây mọi món nằm yên (còn văng ${still.flying})`);
  await page.keyboard.press("Escape"); await wait(250); await go("Chạy lại"); const after = await page.evaluate(() => window.__drive.street()); check(after.moved === 0, `chạy lại: còn ${after.moved} món lệch chỗ`);
  await page.keyboard.press("Escape"); await wait(250); await go("Về menu"); await go("Tính giờ"); await go("Vào đua"); await page.waitForFunction(() => window.__race.state().running, { timeout: 15000 });
  let worst = 9;
  for (const f of [fence[20], fence[45], fence[70], fence[90]]) {
    const [x, y, z] = f.map((v) => v / 100), h = f[3] * Math.PI / 180, ox = Math.sin(h), oz = -Math.cos(h);
    const deep = await page.evaluate((x, y, z, ox, oz) => new Promise((done) => { window.__drive.placeAt(x + ox * 6, y + 0.1, z + oz * 6, Math.atan2(-ox, -oz), 60); let low = 99; const until = performance.now() + 1500, look = () => { const p = window.__drive.state().position; low = Math.min(low, (p[0] - x) * ox + (p[2] - z) * oz); if (performance.now() < until) requestAnimationFrame(look); else done(low); }; look(); }), x, y, z, ox, oz); worst = Math.min(worst, deep);
  }
  check(worst > 0.5, `lao 60 km/h vào rào: tâm xe gần rào nhất ${worst.toFixed(2)} m, không lọt vào khán giả`);
  check(problems.length === 0, `lỗi console: ${problems.length} ${problems.slice(0, 3)}`);
} finally { await browser?.close(); await server?.close(); }
console.log(fails.length ? `HỎNG ${fails.length} mục` : "ĐẠT TẤT CẢ"); process.exit(fails.length ? 1 : 0);
