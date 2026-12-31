// Đo riêng tình huống nặng nhất: 6 xe thể thao bám sát, từ lúc xuất phát. Khoảng 1 phút. Cần `npm run build` trước.
//   node scripts/fps-race.mjs [số lượt, mặc định 3] [low|medium|high] [trace | cpu]
// Có "trace" thì ghi thêm vết của Chrome mỗi lượt (đặt TRACE_DIR để chọn chỗ ghi) và in ra khung hình khựng là do hàm nào, dọn bộ nhớ hay GPU.
// "cpu" lấy mẫu hàm tốn thời gian và hàm sinh rác; nên dựng bản không rút gọn: npx vite build --minify false --outDir <thư mục>, rồi đặt DIST.
// Không chạy song song với bài đo khác: hai cửa sổ tranh GPU thì số nào cũng sai.
import { mkdirSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const args = process.argv.slice(2), trace = args.includes("trace"), cpu = args.includes("cpu"), quality = args.find((a) => ["low", "medium", "high"].includes(a)), rounds = Number(args.find((a) => /^\d+$/.test(a)) ?? 3), MS = 13000;
const OUT = "artifacts/gd4", PARTS = ["physics", "ground", "audio", "effects", "view", "hud", "stream", "render"];
const wait = (ms) => new Promise((done) => setTimeout(done, ms)), mean = (l) => l.reduce((a, b) => a + b, 0) / Math.max(l.length, 1);
const problems = [], empty = [], report = { quality: quality ?? "mặc định", rounds: [] };
mkdirSync(OUT, { recursive: true });

/** Gom việc nằm trong các khung hình chậm. Mỗi việc chỉ tính phần riêng của nó, không tính việc con. */
function blame(events, slow) {
  const names = new Map(events.filter((e) => e.name === "thread_name").map((e) => [`${e.pid}:${e.tid}`, e.args.name])), found = new Map();
  const spans = events.filter((e) => e.ph === "X" && e.dur > 100);
  for (const [from, to] of slow) {
    const inside = spans.filter((e) => e.ts + e.dur > from && e.ts < to);
    for (const e of inside) {
      const kids = inside.filter((k) => k !== e && k.pid === e.pid && k.tid === e.tid && k.ts >= e.ts && k.ts + k.dur <= e.ts + e.dur && !inside.some((m) => m !== k && m !== e && m.pid === e.pid && m.tid === e.tid && m.ts >= e.ts && m.ts + m.dur <= e.ts + e.dur && k.ts >= m.ts && k.ts + k.dur <= m.ts + m.dur && m.dur > k.dur));
      const own = (e.dur - kids.reduce((a, k) => a + k.dur, 0)) / 1000, key = `${names.get(`${e.pid}:${e.tid}`) ?? "?"} · ${e.name}${e.args?.data?.functionName ? ` ${e.args.data.functionName}` : ""}`;
      if (own > 0.1) found.set(key, (found.get(key) ?? 0) + own);
    }
  }
  return [...found].sort((a, b) => b[1] - a[1]).slice(0, 22).map(([key, ms]) => `${(ms / slow.length).toFixed(2)} ms mỗi khung · ${key}`);
}

/** Bảng thời gian riêng của từng hàm (ms mỗi khung hình) và số KB rác mỗi giây. */
function table(profile, heap, frames) {
  const label = ({ functionName, url, lineNumber }) => `${functionName || "(vô danh)"} ${url.split("/").pop().slice(0, 12)}:${lineNumber + 1}`, self = new Map(), made = new Map();
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((id, i) => { const key = label(nodes.get(id).callFrame); self.set(key, (self.get(key) ?? 0) + profile.timeDeltas[i] / 1000); });
  const walk = (node) => { const key = label(node.callFrame); if (node.selfSize) made.set(key, (made.get(key) ?? 0) + node.selfSize); node.children.forEach(walk); }; walk(heap.head);
  const top = (map, size, unit) => [...map].sort((a, b) => b[1] - a[1]).slice(0, 28).map(([k, v]) => `${(v / size).toFixed(3)} ${unit} · ${k}`).join("\n");
  return `--- thời gian\n${top(self, frames, "ms/khung")}\n--- cấp phát\n${top(made, 1000 * MS / 1000, "KB/giây")}`;
}

let server, browser;
try {
  server = await preview({ build: { outDir: process.env.DIST ?? "dist" }, preview: { port: 5195 }, logLevel: "warn" });
  const opened = await openChrome("fullscreen"), { page } = opened; browser = opened.browser;
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto(`http://localhost:5195/${quality ? `?hinh=${quality}` : ""}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#loading.done"), { timeout: 40000 });
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowUp"); // mở loa như người chơi thật
  report.gpu = (await page.evaluate(() => window.__smoke.gpu)).vendor;
  const go = async (text) => { await page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)).click(), text); await wait(250); };
  // Trang trống chỉ xóa màn hình: máy đang bận thì nó cũng khựng, và khung khựng đó không phải do game.
  const blank = await browser.newPage();
  await blank.setContent(`<body style="margin:0"><canvas width=1920 height=1080 style="display:block"></canvas><script>const g=document.querySelector("canvas").getContext("webgl2",{powerPreference:"high-performance"});let last=0;window.rows=[];(function f(t){if(last)rows.push(t-last);last=t;g.clearColor(t/1000%1,0,0,1);g.clear(16384);requestAnimationFrame(f)})(0)</script>`);
  const control = async () => { await blank.bringToFront(); await wait(500); await blank.evaluate(() => { window.rows.length = 0; }); await wait(2500); empty.push(...await blank.evaluate(() => window.rows)); await page.bringToFront(); await wait(300); };
  const client = await page.createCDPSession(), events = [];
  client.on("Tracing.dataCollected", ({ value }) => events.push(...value));
  for (let round = 0; round < rounds; round += 1) {
    if (round) { await page.keyboard.press("Escape"); await wait(250); await go("Về menu"); }
    await control(); await go("Đua với AI"); await page.evaluate(() => window.__race.choose("normal", false)); await go("Vào đua");
    await page.waitForFunction(() => window.__race.state().running, { timeout: 15000 });
    const tracing = trace; events.length = 0;
    if (tracing) await client.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "v8", "disabled-by-default-v8.gc", "gpu", "viz", "toplevel", "blink.user_timing", "__metadata"] } });
    const sampling = cpu && round === rounds - 1;
    if (sampling) { await client.send("Profiler.enable"); await client.send("Profiler.setSamplingInterval", { interval: 250 }); await client.send("Profiler.start"); await client.send("HeapProfiler.startSampling", { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }); }
    const run = await page.evaluate((ms) => new Promise((done) => {
      window.__race.pilot(); const { frames } = window.__drive; let calls = 0, triangles = 0, spread = 0, n = 0; const heap = [];
      const watch = setInterval(() => { const v = window.__view.stats(), cars = window.__race.state().race.cars.map((c) => c.progress); calls = Math.max(calls, v.calls); triangles = Math.max(triangles, v.triangles); spread += Math.max(...cars) - Math.min(...cars); n += 1; heap.push(performance.memory.usedJSHeapSize / 1e6); }, 500);
      performance.mark("bat-dau"); const began = performance.now();
      frames.start(); setTimeout(() => { clearInterval(watch); done({ rows: frames.stop(), calls, triangles, spread: spread / n, heap, began }); }, ms);
    }), MS);
    if (tracing) { const over = new Promise((done) => client.once("Tracing.tracingComplete", done)); await client.send("Tracing.end"); await over; }
    if (sampling) { const { profile } = await client.send("Profiler.stop"), { profile: heap } = await client.send("HeapProfiler.stopSampling"); console.log(table(profile, heap, run.rows.length)); }
    const rows = run.rows, order = [...rows].sort((a, b) => b[0] - a[0]), low = order.slice(0, Math.ceil(rows.length / 100)), parts = (list) => Object.fromEntries(PARTS.map((p, i) => [p, +mean(list.map((r) => r[i + 1])).toFixed(2)]));
    const result = { fps: +(1000 / mean(rows.map((r) => r[0]))).toFixed(1), low1: +(1000 / mean(low.map((r) => r[0]))).toFixed(1), worstMs: +order[0][0].toFixed(1), missed: rows.filter((r) => r[0] > 10).length, frames: rows.length, calls: run.calls, triangles: run.triangles, packMetres: Math.round(run.spread), mean: parts(rows), slow: parts(low),
      // Heap tăng rồi tụt là dọn rác: tổng phần tăng chia cho thời gian là tốc độ cấp phát.
      garbageMBs: +(run.heap.slice(1).reduce((a, h, i) => a + Math.max(h - run.heap[i], 0), 0) / (MS / 1000)).toFixed(2) };
    report.rounds.push(result); console.log(`lượt ${round + 1}`, JSON.stringify(result));
    console.log(order.slice(0, 7).map((r) => `   ${r[0].toFixed(1)} ms: ${PARTS.map((p, i) => [p, r[i + 1]]).filter(([, v]) => v > 0.3).map(([p, v]) => `${p} ${v.toFixed(1)}`).join(", ")}`).join("\n"));
    if (tracing) {
      const mark = events.find((e) => e.name === "bat-dau")?.ts ?? 0; let at = mark; const slow = [];
      for (const [gap] of rows) { const from = at; at += gap * 1000; if (gap > 10) slow.push([from, at]); }
      report.blame = slow.length ? blame(events, slow) : []; const gc = events.filter((e) => /GC/.test(e.name) && e.ph === "X" && e.dur > 1000);
      console.log(`${slow.length} khung trên 10 ms\n${report.blame.join("\n")}\ndọn bộ nhớ trên 1 ms: ${gc.length} lần, lâu nhất ${(Math.max(0, ...gc.map((e) => e.dur)) / 1000).toFixed(1)} ms`);
      writeFileSync(`${process.env.TRACE_DIR ?? OUT}/trace-${round + 1}.json`, JSON.stringify({ slow, events: events.filter((e) => e.dur > 100 || e.name === "thread_name") }));
    }
  }
} finally {
  empty.sort((a, b) => b - a); report.blank = { low1: +(1000 / mean(empty.slice(0, Math.ceil(empty.length / 100)))).toFixed(1), worstMs: +(empty[0] ?? 0).toFixed(1) }; console.log("trang trống", JSON.stringify(report.blank));
  report.problems = problems; report.low1 = report.rounds.map((r) => r.low1);
  writeFileSync(`${OUT}/fps-dua-${quality ?? "mac-dinh"}.json`, JSON.stringify(report, null, 1));
  console.log(report.gpu, "lỗi console:", problems.length, ...problems.slice(0, 5));
  await browser?.close(); await server?.close();
}
