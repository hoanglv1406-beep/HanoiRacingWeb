// Chụp 8 góc cố định của GĐ4: 5 góc trong lúc lái (xe tự chạy tới đúng mét đã định rồi tạm dừng), 3 góc trên cao.
// Dùng: node scripts/goc-chup.mjs <tên lượt> [low|medium|high] [góc,góc...]   Ảnh vào artifacts/gd4/<tên lượt>/. DIST: thư mục bản build khác.
import { mkdirSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const [label = "thu", quality = "", only = ""] = process.argv.slice(2), OUT = `artifacts/gd4/${label}`;
/** [tên, mét trên tuyến đua, camera: 0 sau gần, 1 sau xa, 2 trong xe] */
const DRIVE = [["lai-1-dinh-tien-hoang", 180, 0], ["lai-2-dau-bac-ho", 560, 0], ["lai-3-le-thai-to", 900, 1], ["lai-4-le-thai-to-nam", 1290, 0], ["lai-5-trong-xe-hang-khay", 1560, 2]];
const HIGH = [["cao-1-toan-canh", [60, 210, 620], [-10, 0, 40]], ["cao-2-thap-rua", [95, 34, 250], [-20, 2, 60]], ["cao-3-ven-ho", [70, 26, 285], [118, 0, 130]]];
/** Góc cận cảnh để soi lỗi, chỉ chụp khi gọi đích danh. */
const NEAR = [["can-1-bo-ho", [66, 1.9, 120], [0, 1, 40]], ["can-2-ke-da", [84, 0.6, 60], [92, -0.6, -20]], ["can-3-via-he", [118, 1.7, 60], [121, 0.4, 30]], ["can-4-tan-cay", [112, 1.7, 0], [104, 6, -30]]];
const wanted = (name) => !only || only.split(",").some((part) => name.includes(part)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [], stats = {};
let server, browser;
mkdirSync(OUT, { recursive: true });
try {
  server = await preview({ preview: { port: 5196 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" });
  let page; ({ browser, page } = await openChrome());
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto(`http://localhost:5196/?vao=tu-do${quality ? `&hinh=${quality}` : ""}`);
  // Khởi động hỏng thì màn hình tải ghi "Không khởi động được": dừng ngay, khỏi chờ.
  await page.waitForFunction(() => window.__drive?.ready() || document.querySelector("#loading span").textContent.startsWith("Không khởi động"), { timeout: 40000 }).catch(() => undefined);
  if (!await page.evaluate(() => window.__drive?.ready())) throw new Error([await page.$eval("#loading span", (el) => el.textContent), ...problems].join("\n"));
  await page.addStyleTag({ content: "#menu, .menu, [aria-label=Menu] { display: none !important }" });
  const shoot = async (name) => { await wait(350); stats[name] = await page.evaluate(() => window.__view.stats()); await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 90 }); };
  for (const [name, s, camera] of DRIVE) {
    if (!wanted(name)) continue;
    await page.evaluate((s, camera) => { const d = window.__drive; d.camera(camera); d.placeOnLoop(s - 35); }, s, camera);
    await page.waitForFunction(() => window.__drive.ready(), { timeout: 20000 });
    await page.evaluate((s) => { window.__drive.placeOnLoop(s - 35, 0, 45); window.__drive.autopilot(true); }, s);
    await page.waitForFunction((s) => { const at = window.__drive.state().loopS; return at >= s && at < s + 60; }, { polling: "raf", timeout: 15000 }, s);
    await page.keyboard.press("Escape"); await shoot(name); await page.keyboard.press("Escape"); await wait(150);
  }
  await page.addStyleTag({ content: "body > *:not(canvas):not(script) { display: none !important }" });
  for (const [name, from, to] of [...HIGH, ...NEAR.filter(([name]) => only && wanted(name))]) {
    if (!wanted(name)) continue;
    await page.evaluate((f, t) => window.__view.look(f, t), from, to); await wait(200);
    await page.waitForFunction(() => window.__view.ready(), { timeout: 30000 }); await shoot(name);
  }
  writeFileSync(`${OUT}/so-lieu.json`, JSON.stringify({ quality: quality || "mặc định", stats, problems }, null, 1));
  console.table(stats); console.log("lỗi console:", problems.length, problems.slice(0, 5));
} finally { await browser?.close(); await server?.close(); }
