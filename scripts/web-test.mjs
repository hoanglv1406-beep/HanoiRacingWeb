// Thử bản trên mạng (hoặc bản dựng có thư mục con) trong Chrome: menu, bốn kiểu trời, trang nghe thử; bắt file thiếu và lỗi console.
// Dùng: node scripts/web-test.mjs [địa chỉ]   (khoảng 1 phút, mặc định là trang GitHub Pages)
import { mkdirSync } from "node:fs";
import { openChrome } from "./browser.mjs";

const URL = process.argv[2] ?? "https://hoanglv1406-beep.github.io/HanoiRacingWeb/", OUT = "artifacts/web", problems = [];
mkdirSync(OUT, { recursive: true });
const { browser, page } = await openChrome("maximized");
let bytes = 0;
try {
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`requestfailed: ${r.url()}`));
  page.on("response", (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  const cdp = await page.createCDPSession(); await cdp.send("Network.enable"); cdp.on("Network.loadingFinished", (e) => { bytes += e.encodedDataLength; });
  for (const [name, query] of [["menu", ""], ["trua", "?vao=tu-do&troi=trua"], ["hoanghon", "?vao=tu-do&troi=hoanghon"], ["dem", "?vao=tu-do&troi=dem"], ["mua", "?vao=tu-do&troi=mua"]]) {
    const start = Date.now(); bytes = 0;
    const answer = await page.goto(URL + query, { waitUntil: "load", timeout: 30000 }); if (!answer.ok()) throw new Error(`Trang trả về HTTP ${answer.status()}`);
    await page.waitForFunction(() => window.__smoke?.frames > 60 && (!document.querySelector("#loading") || document.querySelector("#loading").hidden || getComputedStyle(document.querySelector("#loading")).opacity === "0"), { timeout: 30000 });
    const ready = ((Date.now() - start) / 1000).toFixed(1); await new Promise((r) => setTimeout(r, 3000));
    const seen = await page.evaluate(() => ({ gpu: window.__smoke.gpu, trouble: document.querySelector("#trouble")?.textContent ?? "" }));
    if (seen.trouble) problems.push(`${name}: ${seen.trouble}`);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log(`${name}: vào được sau ${ready} giây, tải ${(bytes / 1e6).toFixed(1)} MB, GPU ${JSON.stringify(seen.gpu)}`);
  }
  await page.goto(`${URL}nghe-thu.html`, { waitUntil: "networkidle0", timeout: 60000 });
  const rows = await page.evaluate(() => document.querySelectorAll("#list button").length); console.log(`nghe-thu: ${rows} nút`); if (!rows) problems.push("nghe-thu: trang trống");
} catch (error) { problems.push(String(error)); } finally { await browser.close(); }
console.log(problems.length ? `HỎNG\n${problems.join("\n")}` : "ĐẠT: không lỗi console, không thiếu file"); if (problems.length) process.exitCode = 1;
