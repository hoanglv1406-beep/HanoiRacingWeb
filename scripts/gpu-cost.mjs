// Đo GPU mất bao nhiêu mili giây mỗi khung hình, và mỗi thành phần chiếm bao nhiêu (tắt từng thứ rồi đo lại). Khoảng 40 giây.
// Dùng: node scripts/gpu-cost.mjs [low|medium|high] [mét trên tuyến]   DIST: thư mục bản build khác.
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const [quality = "medium", spot = "1290"] = process.argv.slice(2), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let server, browser;
try {
  server = await preview({ preview: { port: 5196 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" });
  let page; ({ browser, page } = await openChrome());
  await page.evaluateOnNewDocument(() => {
    // three báo scene và renderer cho công cụ lập trình qua cửa này.
    window.__THREE_DEVTOOLS__ = new EventTarget(); window.seen = []; window.__THREE_DEVTOOLS__.addEventListener("observe", (e) => window.seen.push(e.detail));
    const raf = window.requestAnimationFrame.bind(window), pending = []; window.gpuMs = [];
    window.requestAnimationFrame = (job) => raf((t) => {
      const gl = window.seen.find((s) => s.isWebGLRenderer)?.getContext(), ext = gl && (window.timer ??= gl.getExtension("EXT_disjoint_timer_query_webgl2"));
      if (!ext) { job(t); return; }
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) { const q = pending.shift(); window.gpuMs.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
      const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); job(t); gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q);
    });
  });
  await page.goto(`http://localhost:5196/?vao=tu-do&hinh=${quality}`); await page.waitForFunction(() => window.__drive?.ready(), { timeout: 40000 });
  await page.evaluate((s) => window.__drive.placeOnLoop(s), Number(spot)); await wait(1500);
  const measure = async () => { await wait(250); return page.evaluate(() => new Promise((done) => { window.gpuMs.length = 0; setTimeout(() => { const a = window.gpuMs.sort((x, y) => x - y); done([a[a.length >> 1], a[Math.floor(a.length * 0.95)]]); }, 900); })); };
  const all = await measure(); console.log("tất cả", all.map((v) => v?.toFixed(2)).join(" ms, 95%: "), await page.evaluate(() => JSON.stringify(window.__view.stats())));
  const names = await page.evaluate(() => {
    const scene = window.seen.filter((s) => s.isScene).sort((a, b) => b.children.length - a.children.length)[0], sets = window.sets = {};
    const add = (key, node) => (sets[key] ??= []).push(node);
    scene.traverse((n) => { if (!n.isMesh && !n.isPoints) return; const m = [n.material].flat()[0], key = n.name || m.customProgramCacheKey?.() || ""; add(n.isInstancedMesh ? `cụm: ${key.length < 30 && key ? key : m.type + (n.castShadow ? " đổ bóng" : "")}` : `lưới: ${key.length < 30 ? key || m.type : m.type}`, n); });
    return Object.keys(sets);
  });
  const rows = [];
  for (const name of names) {
    await page.evaluate((k) => { for (const n of window.sets[k]) { n.layers.mask = 0; } }, name); const [ms] = await measure();
    await page.evaluate((k) => { for (const n of window.sets[k]) n.layers.mask = 1; }, name); rows.push([name, all[0] - ms]);
  }
  await page.evaluate(() => { window.seen.find((s) => s.isWebGLRenderer).shadowMap.autoUpdate = false; }); rows.push(["vẽ ảnh bóng đổ", all[0] - (await measure())[0]]);
  for (const [name, ms] of rows.sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log(ms.toFixed(2).padStart(6), "ms", name);
} finally { await browser?.close(); await server?.close(); }
