// Tìm chỗ nhiều lượt vẽ và tam giác nhất trên trọn một vòng, 6 xe trộn ba loại, đồng hồ game chạy nhanh gấp 5 (không dùng để đo FPS). Khoảng 25 giây mỗi kiểu trời, cần `npx vite build`.
//   node scripts/luot-ve.mjs medium|high [trua hoanghon dem mua]
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const args = process.argv.slice(2), quality = args.find((a) => ["low", "medium", "high"].includes(a)) ?? "medium", picked = args.filter((a) => ["trua", "hoanghon", "dem", "mua"].includes(a)), skies = picked.length ? picked : ["trua", "hoanghon", "dem", "mua"], MAX = { low: [300, 1.5], medium: [300, 1.5], high: [350, 1.8] }[quality];
const PORT = 5250 + Math.floor(process.pid % 40), server = await preview({ preview: { port: PORT }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" }), { browser, page } = await openChrome(); let bad = 0;
try {
  for (const sky of skies) {
    await page.goto(`http://localhost:${PORT}/?hinh=${quality}&troi=${sky}`); await page.waitForFunction(() => document.querySelector("#loading.done"), { timeout: 60000 });
    const click = async (text) => { await page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.checkVisibility() && el.textContent.startsWith(t)).click(), text); await new Promise((r) => setTimeout(r, 250)); };
    await click("Đua với AI"); await page.evaluate(() => { window.__race.seed = 7; window.__race.choose("normal", true); }); await click("Vào đua");
    const { calls, triangles, frames } = await page.evaluate(() => new Promise((done) => {
      let calls = [0, 0], triangles = [0, 0], frames = 0; const tick = () => { const s = window.__race.state(), v = window.__view.stats(), at = window.__drive.state().position, spot = at.map((n) => Math.round(n)).join(","); frames += 1; if (v.calls > calls[0]) calls = [v.calls, spot]; if (v.triangles > triangles[0]) triangles = [v.triangles, spot];
        if (s.running && window.__race.speed === 1) { window.__race.pilot(); window.__race.speed = 5; } if (s.lap >= 2) { window.__race.speed = 1; done({ calls, triangles, frames }); } else requestAnimationFrame(tick); }; tick(); }));
    const ok = calls[0] < MAX[0] && triangles[0] < MAX[1] * 1e6; if (!ok) bad += 1; console.log(ok ? "đạt " : "QUÁ ", quality, sky, `nhiều nhất ${calls[0]} lượt vẽ tại (${calls[1]}), ${(triangles[0] / 1e6).toFixed(2)} triệu tam giác tại (${triangles[1]}), ${frames} khung`);
  }
} finally { await browser.close(); await server.close(); }
process.exit(bad ? 1 : 0);
