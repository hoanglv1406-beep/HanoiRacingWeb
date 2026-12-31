// RAM trình duyệt tăng ở tiến trình nào, vì thao tác nào: lặp từng việc rồi dọn bộ nhớ và đo riêng từng tiến trình Chrome. Khoảng 1,5 phút mỗi việc, cần `npx vite build`.
//   node scripts/ram-tung-viec.mjs troi|xe|dua|lai|yen|va [số đợt, mặc định 4]
import { execFileSync } from "node:child_process";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const [part = "troi", times = "4"] = process.argv.slice(2), PORT = 5270 + ["troi", "xe", "dua", "lai", "yen", "va"].indexOf(part), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = await preview({ preview: { port: PORT }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" }), { browser, page } = await openChrome(), root = browser.process().pid;
const click = async (text) => { await page.evaluate((t) => { const b = [...document.querySelectorAll(".menu button")].find((el) => el.checkVisibility() && el.textContent.startsWith(t)); if (!b) throw new Error(`Không thấy nút "${t}"`); b.click(); }, text); await wait(300); };
try {
  await page.goto(`http://localhost:${PORT}/?hinh=medium`); await page.waitForFunction(() => document.querySelector("#loading.done"), { timeout: 60000 }); await page.keyboard.press("ArrowDown"); const cdp = await page.createCDPSession();
  const ram = async (name) => {
    for (let i = 0; i < 2; i += 1) { await cdp.send("HeapProfiler.collectGarbage"); await wait(1000); }
    const rows = JSON.parse(execFileSync("powershell", ["-NoProfile", "-Command", `ConvertTo-Json @(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.ParentProcessId -eq ${root} -or $_.ProcessId -eq ${root} } | ForEach-Object { @{ c = $_.CommandLine; m = [int]((Get-Process -Id $_.ProcessId).PrivateMemorySize64 / 1MB) } })`], { windowsHide: true }).toString());
    const kinds = {}; for (const { c, m } of rows) { const kind = /utility-sub-type=(\w+)/.exec(c)?.[1] ?? /--type=([\w-]+)/.exec(c)?.[1] ?? "browser"; kinds[kind] = (kinds[kind] ?? 0) + m; }
    console.log(name.padEnd(10), `tổng ${Object.values(kinds).reduce((a, b) => a + b, 0)} MB`, `JS ${((await cdp.send("Runtime.getHeapUsage")).usedSize / 1e6).toFixed(1)}`, JSON.stringify(kinds));
  };
  const skies = ["dem", "mua", "hoanghon", "trua"], work = {
    troi: async () => { for (let i = 0; i < 12; i += 1) { await page.evaluate((s) => window.__race.sky(s), skies[i % 4]); await wait(500); } },
    xe: async () => { for (const car of ["sedan", "suv", "sport", "sedan", "suv", "sport", "sedan", "suv", "sport"]) { await page.evaluate((c) => window.__drive.car(c), car); await wait(500); } },
    dua: async () => { for (let i = 0; i < 4; i += 1) { await page.evaluate(() => window.__race.choose("normal", true)); await click("Đua với AI"); await page.keyboard.press("Enter"); await page.waitForFunction(() => window.__race.state().running, { timeout: 25000 }); await wait(500); await page.keyboard.press("Escape"); await wait(300); await click("Về menu"); } },
    lai: async () => { await click("Chạy tự do"); await page.keyboard.press("Enter"); await wait(700); await page.evaluate(() => window.__drive.autopilot(true)); await wait(16000); await page.keyboard.press("Escape"); await wait(300); await click("Về menu"); },
    va: async () => {
      await page.evaluate(() => window.__race.choose("normal", true)); await click("Đua với AI"); await page.keyboard.press("Enter"); await page.waitForFunction(() => window.__race.state().running, { timeout: 25000 }); await page.evaluate(() => window.__race.pilot());
      await wait(6000); await page.keyboard.press("KeyC"); await wait(5000); await page.keyboard.press("KeyC"); await wait(5000); await page.keyboard.press("Escape"); await wait(400); await click("Về menu");
      await click("Chạy tự do"); await page.keyboard.press("Enter"); await wait(700); await page.keyboard.down("KeyW"); await wait(2500); await page.keyboard.down("KeyD"); await wait(3500); await page.keyboard.up("KeyD"); await wait(1500); await page.keyboard.up("KeyW"); await page.keyboard.press("KeyR"); await wait(1500); await page.keyboard.press("Escape"); await wait(400); await click("Về menu");
    },
    yen: async () => { await wait(16000); },
  }[part];
  await ram("lúc đầu"); await work(); await ram("khởi động"); for (let i = 0; i < Number(times); i += 1) { await work(); await ram(`đợt ${i + 1}`); }
} finally { await browser.close(); await server.close(); }
process.exit(0);
