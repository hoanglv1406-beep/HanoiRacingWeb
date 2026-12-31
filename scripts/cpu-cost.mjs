// CPU mất bao nhiêu ms phát lệnh vẽ, và mỗi thành phần chiếm bao nhiêu: ẩn từng thứ rồi đo xen kẽ với lúc hiện đủ. Khoảng 45 giây, cần `npx vite build`.
// Dùng: node scripts/cpu-cost.mjs [low|medium|high] [mét trên tuyến] [troi:dem]   DIST: thư mục bản build khác.
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const args = process.argv.slice(2), quality = args.find((a) => ["low", "medium", "high"].includes(a)) ?? "medium", spot = Number(args.find((a) => /^\d+$/.test(a)) ?? 1690), sky = args.find((a) => a.startsWith("troi:"))?.slice(5) ?? "trua", wait = (ms) => new Promise((r) => setTimeout(r, ms));
let server, browser;
try {
  server = await preview({ preview: { port: 5195 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" }); let page; ({ browser, page } = await openChrome());
  await page.evaluateOnNewDocument(() => { window.__THREE_DEVTOOLS__ = new EventTarget(); window.seen = []; window.__THREE_DEVTOOLS__.addEventListener("observe", (e) => window.seen.push(e.detail)); });
  await page.goto(`http://localhost:5195/?hinh=${quality}&troi=${sky}`); await page.waitForSelector("#loading.done", { timeout: 60000 });
  const go = async (text) => { await page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)).click(), text); await wait(250); };
  // Tính giờ: có cổng, rào, khán giả. Xe đứng yên để mọi lần đo cùng một khung hình.
  await go("Tính giờ"); await go("Vào đua"); await page.waitForFunction(() => window.__race.state().running, { timeout: 15000 });
  await page.evaluate((s) => window.__drive.placeOnLoop(s), spot); await wait(1500);
  const rows = await page.evaluate(async () => {
    const scene = window.seen.find((s) => s.isScene && s.fog), gl = window.seen.find((s) => s.isWebGLRenderer), { frames } = window.__drive, out = [];
    // Đo riêng renderer.render, vì phần còn lại của khung hình không đổi.
    let sum = 0, count = 0; const draw = gl.render.bind(gl); gl.render = (s, c) => { const t = performance.now(); draw(s, c); sum += performance.now() - t; }; void frames;
    const measure = (ms) => new Promise((done) => { sum = count = 0; const until = performance.now() + ms, tick = () => { count += 1; if (performance.now() < until) requestAnimationFrame(tick); else done(sum / count); }; requestAnimationFrame(tick); });
    const sets = new Map(), add = (key, node) => { if (!sets.has(key)) sets.set(key, []); sets.get(key).push(node); };
    const label = (n) => { const m = [n.material].flat()[0], key = m?.customProgramCacheKey?.() ?? ""; return n.name || (key.length < 30 ? key : "") || m?.name || m?.type || n.type; };
    scene.children.forEach((child, i) => { if (!child.visible || child.isLight) return; if (child.isGroup || child.children.length) child.traverseVisible((n) => { if (n.isMesh || n.isPoints) add(`${child.name || "nhóm " + i}/${label(n)}`, n); }); else add(label(child), child); });
    const shadows = gl.shadowMap; out.push(["tất cả", await measure(1500)]);
    shadows.autoUpdate = false; out.push(["ảnh bóng đổ", out[0][1] - await measure(700)]); shadows.autoUpdate = true;
    for (const [key, nodes] of sets) { const masks = nodes.map((n) => { const list = []; n.traverse((k) => list.push([k, k.layers.mask])); return list; }).flat(); const before = await measure(300); for (const [k] of masks) k.layers.mask = 0; const without = await measure(400); for (const [k, mask] of masks) k.layers.mask = mask; out.push([key, before - without]); }
    return out;
  });
  const [total, ...rest] = rows; console.log("vẽ một khung:", total[1].toFixed(2), "ms", await page.evaluate(() => JSON.stringify(window.__view.stats()))); for (const [name, ms] of rest.sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(ms.toFixed(2).padStart(6), "ms", name);
} finally { await browser?.close(); await server?.close(); }
