// 1% thấp dao động có phải do CPU của máy lúc nhanh lúc chậm: mỗi lượt đua 10 giây (không ghi vết), rồi làm một phép tính cố định theo nhịp khung hình
// và đọc xung nhịp Windows báo. Game và phép tính cố định cùng chậm thì do máy. Khoảng 17 giây mỗi lượt, cần `npx vite build`.
//   node scripts/khung-cpu.mjs [số lượt, mặc định 4] [low|medium|high] [kiểu trời | ca4] [nong] [cham:2]     `nong`: bắt máy bận việc khác, `cham:2`: Chrome giả lập CPU chậm 2 lần
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { preview } from "vite";
import { keepFront, openChrome } from "./browser.mjs";

const args = process.argv.slice(2), quality = args.find((a) => ["low", "medium", "high"].includes(a)) ?? "medium", skies = args.includes("ca4") ? ["trua", "hoanghon", "dem", "mua"] : [args.find((a) => ["trua", "hoanghon", "dem", "mua"].includes(a)) ?? "trua"], rounds = Number(args.find((a) => /^\d+$/.test(a)) ?? 4), MS = Number(args.find((a) => a.startsWith("ms:"))?.slice(3) ?? 10000), hot = args.includes("nong"), slow = Number(args.find((a) => a.startsWith("cham:"))?.slice(5) ?? 1), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mean = (l) => l.reduce((a, b) => a + b, 0) / Math.max(l.length, 1), median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
// Xung nhịp thật: % Processor Performance so với xung gốc, lấy mẫu mỗi giây.
const clock = [], counter = spawn("powershell", ["-NoProfile", "-Command", "$p = New-Object Diagnostics.PerformanceCounter('Processor Information','% Processor Performance','_Total'); $b = New-Object Diagnostics.PerformanceCounter('Processor Information','% Processor Time','_Total'); while ($true) { [Console]::Out.WriteLine([string][int]$p.NextValue() + ' ' + [int]$b.NextValue()); [Console]::Out.Flush(); Start-Sleep -Milliseconds 700 }"], { windowsHide: true });
counter.stdout.on("data", (d) => { for (const m of String(d).matchAll(/(\d+) (\d+)/g)) clock.push([Date.now(), +m[1], +m[2]]); });
const server = await preview({ preview: { port: 5197 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" }), { browser, page } = await openChrome(); mkdirSync("artifacts/gd5", { recursive: true }); const front = keepFront(browser);
try {
  for (const sky of skies) {
  await page.goto(`http://localhost:5197/?hinh=${quality}&troi=${sky}`); await page.waitForFunction(() => document.querySelector("#loading.done"), { timeout: 60000 }); await page.keyboard.press("ArrowDown");
  if (hot) await page.evaluate(() => { window.__hot = Array.from({ length: Math.max(2, navigator.hardwareConcurrency - 4) }, () => new Worker(URL.createObjectURL(new Blob(["let s=0;for(;;)s+=Math.sqrt(s+1)"])))); });
  if (slow > 1) await (await page.createCDPSession()).send("Emulation.setCPUThrottlingRate", { rate: slow });
  const click = async (text) => { await page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.checkVisibility() && el.textContent.startsWith(t)).click(), text); await wait(250); };
  for (let round = 0; round < rounds; round += 1) {
    await click("Đua với AI"); await page.evaluate(() => window.__race.choose("normal", false)); await click("Vào đua"); await page.waitForFunction(() => window.__race.state().running, { timeout: 20000 });
    front.share(); const began = Date.now(), { rows, calls, triangles } = await page.evaluate((ms) => new Promise((done) => { window.__race.pilot(); const { frames } = window.__drive; let calls = 0, triangles = 0; const watch = setInterval(() => { const v = window.__view.stats(); calls = Math.max(calls, v.calls); triangles = Math.max(triangles, v.triangles); }, 60); frames.start(); setTimeout(() => { clearInterval(watch); done({ rows: frames.stop(), calls, triangles }); }, ms); }), MS), ended = Date.now(), ahead = front.share();
    await page.keyboard.press("Escape"); await wait(250); await click("Về menu");
    // Việc cố định: cùng số phép tính, chạy đầu mỗi khung hình trong lúc menu vẫn vẽ.
    const fixed = await page.evaluate(() => new Promise((done) => { const out = [], data = new Float64Array(4096).map((_, i) => i * 0.37); const work = () => { const t = performance.now(); let s = 0; for (let k = 0; k < 60; k += 1) for (let i = 0; i < 4096; i += 1) s += Math.sqrt(data[i] * k + s % 7); window.__sink = s; out.push(performance.now() - t); if (out.length < 160) requestAnimationFrame(work); else done(out.slice(40)); }; requestAnimationFrame(work); }));
    const gaps = rows.map((r) => r[0]).sort((a, b) => b - a), js = rows.map((r) => r.slice(1).reduce((a, b) => a + b, 0)), samples = clock.filter(([t]) => t > began && t < ended);
    const line = `${new Date().toTimeString().slice(0, 8)} ${quality} ${sky}${hot ? " máy bận" : ""}${slow > 1 ? ` CPU chậm ${slow} lần` : ""} lượt ${round + 1}: 1% thấp ${(1000 / mean(gaps.slice(0, Math.ceil(gaps.length / 100)))).toFixed(1)}, lỡ nhịp ${(100 * gaps.filter((g) => g > 10).length / gaps.length).toFixed(2)}%, game ${median(js).toFixed(2)} ms mỗi khung, phép tính cố định ${median(fixed).toFixed(2)} ms, xung ${mean(samples.map((s) => s[1])).toFixed(0)}% xung gốc, CPU bận ${mean(samples.map((s) => s[2])).toFixed(0)}%, ${calls} lượt vẽ, ${(triangles / 1e6).toFixed(2)} triệu tam giác, ở phía trước ${ahead}% thời gian`;
    console.log(line); appendFileSync("artifacts/gd5/khung-cpu.txt", `${line}\n`);
  }
  }
} finally { front.stop(); counter.kill(); await browser.close(); await server.close(); }
process.exit(0);
