// Vì sao khung hình lỡ nhịp: ghi vết Chrome lúc 6 xe đua, chia từng khung lỡ nhịp cho game (JS), dọn bộ nhớ, trình duyệt, card đồ họa hay máy.
//   node scripts/khung.mjs [số lượt, mặc định 3] [low|medium|high] [trua|hoanghon|dem|mua]   khoảng 20 giây mỗi lượt, cần `npx vite build`
// Xen giữa các lượt là trang trống 3 giây ghi vết y hệt: trang trống cũng lỡ nhịp thì đó là nhiễu của máy và trình duyệt.
import { mkdirSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const args = process.argv.slice(2), quality = args.find((a) => ["low", "medium", "high"].includes(a)) ?? "medium", sky = args.find((a) => ["trua", "hoanghon", "dem", "mua"].includes(a)) ?? "trua", rounds = Number(args.find((a) => /^\d+$/.test(a)) ?? 3), MS = 12000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? 0, mean = (l) => l.reduce((a, b) => a + b, 0) / Math.max(l.length, 1), report = [];
/** Tổng thời gian (ms) các đoạn phủ trong khoảng, không đếm trùng đoạn lồng nhau. */
const cover = (spans, from, to) => { let sum = 0, end = from; for (const e of spans) { if (e.ts >= to) break; const a = Math.max(e.ts, end), b = Math.min(e.ts + e.dur, to); if (b > a) { sum += b - a; end = b; } } return sum / 1000; };
const low1 = (gaps) => { const s = [...gaps].sort((a, b) => b - a); return 1000 / mean(s.slice(0, Math.ceil(s.length / 100))); };

function split(events, page) {
  const thread = new Map(events.filter((e) => e.name === "thread_name").map((e) => [`${e.pid}:${e.tid}`, e.args.name])), who = (e) => thread.get(`${e.pid}:${e.tid}`), done = events.filter((e) => e.ph === "X" && e.dur > 0).sort((a, b) => a.ts - b.ts);
  const frames = done.filter((e) => e.name === "FireAnimationFrame" && e.dur > 200), main = frames[0] && `${frames[0].pid}:${frames[0].tid}`, on = (e) => `${e.pid}:${e.tid}` === main;
  const js = done.filter((e) => on(e) && e.name === "FireAnimationFrame"), all = done.filter((e) => on(e) && (e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask")), gc = done.filter((e) => on(e) && /^(MinorGC|MajorGC|V8\.GC_|BlinkGC)/.test(e.name)), gpu = done.filter((e) => who(e) === "CrGpuMain" && /RunTask/.test(e.name)), viz = done.filter((e) => who(e) === "VizCompositorThread" && /RunTask/.test(e.name));
  const rows = []; for (let i = 0; i + 1 < js.length; i += 1) { const a = js[i].ts, b = js[i + 1].ts, clean = cover(gc, a, b); rows.push({ gap: (b - a) / 1000, js: js[i].dur / 1000 - cover(gc, a, a + js[i].dur), gc: clean, other: Math.max(0, cover(all, a, b) - js[i].dur / 1000), gpu: cover(gpu, a, b), viz: cover(viz, a, b) }); }
  void page; return rows;
}

const server = await preview({ preview: { port: 5196 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" }), { browser, page } = await openChrome();
try {
  await page.goto(`http://localhost:5196/?hinh=${quality}&troi=${sky}`); await page.waitForFunction(() => document.querySelector("#loading.done"), { timeout: 60000 }); await page.keyboard.press("ArrowDown");
  const blank = await browser.newPage(); await blank.setContent(`<body style="margin:0;background:#000"><canvas width=1920 height=1080 style="display:block"></canvas><script>const g=document.querySelector("canvas").getContext("webgl2",{powerPreference:"high-performance"});function f(){const t=performance.now();while(performance.now()-t<.3);g.clearColor(Math.random(),0,0,1);g.clear(16384);requestAnimationFrame(f)}requestAnimationFrame(f)</script>`);
  const trace = async (target, ms) => { const c = await target.createCDPSession(), events = []; c.on("Tracing.dataCollected", ({ value }) => events.push(...value)); await c.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-v8.gc", "v8", "toplevel", "__metadata"] } }); await wait(ms); const over = new Promise((r) => c.once("Tracing.tracingComplete", r)); await c.send("Tracing.end"); await over; await c.detach(); return split(events, target); };
  const click = async (text) => { await page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.checkVisibility() && el.textContent.startsWith(t)).click(), text); await wait(250); };
  for (let round = 0; round < rounds; round += 1) {
    await blank.bringToFront(); await wait(400); const empty = await trace(blank, 3000); await page.bringToFront(); await wait(300);
    await click("Đua với AI"); await page.evaluate(() => window.__race.choose("normal", false)); await click("Vào đua"); await page.waitForFunction(() => window.__race.state().running, { timeout: 20000 }); await page.evaluate(() => window.__race.pilot());
    const rows = (await trace(page, MS)).slice(5), beat = median(rows.map((r) => r.gap)), usual = Object.fromEntries(["js", "gc", "other", "gpu", "viz"].map((k) => [k, median(rows.map((r) => r[k]))])), late = rows.filter((r) => r.gap > beat * 1.5), blame = { game: 0, "dọn bộ nhớ": 0, "trình duyệt": 0, "tiến trình GPU": 0, "máy": 0 };
    for (const r of late) { const i = rows.indexOf(r), before = rows[i - 1] ?? r, extra = { game: Math.max(r.js, before.js) - usual.js, "dọn bộ nhớ": Math.max(r.gc, before.gc), "trình duyệt": Math.max(r.other, before.other) - usual.other + Math.max(r.viz, before.viz) - usual.viz, "tiến trình GPU": Math.max(r.gpu, before.gpu) - usual.gpu }, [name, size] = Object.entries(extra).sort((a, b) => b[1] - a[1])[0]; blame[size > 0.8 ? name : "máy"] += 1; }
    const line = { luot: round + 1, fps: +(1000 / mean(rows.map((r) => r.gap))).toFixed(1), low1: +low1(rows.map((r) => r.gap)).toFixed(1), khung: rows.length, loNhip: late.length, phanTram: +(100 * late.length / rows.length).toFixed(2), thuongGap: Object.fromEntries(Object.entries(usual).map(([k, v]) => [k, +v.toFixed(2)])), jsCaoNhat5pt: +[...rows.map((r) => r.js)].sort((a, b) => b - a)[Math.floor(rows.length / 20)].toFixed(2), doDau: blame, trangTrong: { low1: +low1(empty.map((r) => r.gap)).toFixed(1), loNhip: empty.filter((r) => r.gap > median(empty.map((e) => e.gap)) * 1.5).length, khung: empty.length } };
    report.push(line); console.log(JSON.stringify(line)); for (const r of late.sort((a, b) => b.gap - a.gap).slice(0, 5)) console.log("    ", Object.entries(r).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", "));
    await page.keyboard.press("Escape"); await wait(250); await click("Về menu"); await wait(200);
  }
  mkdirSync("artifacts/gd5", { recursive: true }); writeFileSync(`artifacts/gd5/khung-${quality}-${sky}.json`, JSON.stringify(report, null, 1));
} finally { await browser.close(); await server.close(); }
process.exit(0);
