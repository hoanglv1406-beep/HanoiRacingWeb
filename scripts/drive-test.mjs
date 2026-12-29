// Nghiệm thu GĐ2 trong Chrome thật, ép card NVIDIA. Cần `npm run build` trước.
//   node scripts/drive-test.mjs phim    thử phím, tay cầm giả lập, bảng F2, đo 0-100 và phanh trên đường thật (khoảng 45 giây)
//   node scripts/drive-test.mjs vong    tự chạy 3 vòng hồ, đo FPS, RAM, độ rung, đổi cả 3 camera (khoảng 3,5 phút)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { preview } from "vite";

const OUT = "artifacts/gd2", part = process.argv[2] ?? "phim";
const problems = [], report = {};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let server, browser;
const check = (name, ok, detail = "") => { (report.checks ??= {})[name] = ok ? `đạt ${detail}`.trim() : `HỎNG ${detail}`.trim(); if (!ok) problems.push(`${name}: ${detail}`); };

/** MB thật của tab game và tiến trình GPU, theo Windows. */
async function memory(page) {
  const session = await browser.target().createCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  await session.detach();
  const read = (type) => {
    const ids = processInfo.filter((p) => p.type === type).map((p) => p.id);
    if (!ids.length) return 0;
    const text = execFileSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Process -Id ${ids.join(",")} -ErrorAction SilentlyContinue | Sort-Object PrivateMemorySize64 | Select-Object -Last 1).PrivateMemorySize64`]).toString();
    return Math.round(Number(text) / 1e6);
  };
  return { tab: read("renderer"), gpu: read("GPU"), jsHeap: Math.round((await page.metrics()).JSHeapUsedSize / 1e6) };
}

async function keys(page) {
  const state = () => page.evaluate(() => window.__drive.state());
  const place = async (s) => { await page.evaluate((v) => window.__drive.placeOnLoop(v), s); await wait(600); };
  // Ghi tốc độ theo từng khung hình ngay trong trang.
  const record = (until) => page.evaluate((fn) => new Promise((done) => {
    const stop = new Function("s", `return ${fn}`), begin = performance.now(), log = [];
    const tick = () => {
      const s = window.__drive.state(); log.push([(performance.now() - begin) / 1000, s.kmh, ...s.position]);
      if (stop(s) || performance.now() - begin > 12000) done(log); else requestAnimationFrame(tick);
    };
    tick();
  }), until);

  await place(40);
  await page.keyboard.down("KeyW");
  const sprint = await record("s.kmh >= 100");
  await page.keyboard.up("KeyW"); await page.keyboard.down("KeyS");
  const stop = await record("s.kmh < 0.5");
  await page.keyboard.up("KeyS");
  const first = sprint.findIndex((r) => r[1] > 0.3);
  const from = stop.findIndex((r) => r[1] < 100), a = stop[Math.max(from, 0)], b = stop.at(-1);
  report.sprint = { "0-100 (giây)": +(sprint.at(-1)[0] - sprint[Math.max(first - 1, 0)][0]).toFixed(2), "phanh 100-0 (m)": +Math.hypot(b[2] - a[2], b[4] - a[4]).toFixed(1), "phanh 100-0 (giây)": +(b[0] - a[0]).toFixed(2) };
  check("W tăng tốc, S phanh", sprint.at(-1)[1] >= 100 && b[1] < 1);

  await wait(300); await page.keyboard.down("KeyS"); await wait(1500);
  let s = await state(); check("S lùi khi đã dừng", s.kmh < -5 && s.gear === "R", `${s.kmh.toFixed(0)} km/h số ${s.gear}`);
  await page.keyboard.up("KeyS");

  for (const [key, sign, name] of [["KeyA", 1, "A rẽ trái"], ["KeyD", -1, "D rẽ phải"]]) {
    await place(60); await page.keyboard.down("KeyW"); await wait(1200);
    const before = (await state()).heading; await page.keyboard.down(key); await wait(500);
    const raw = (await state()).heading - before, turn = Math.atan2(Math.sin(raw), Math.cos(raw)); await page.keyboard.up(key); await page.keyboard.up("KeyW");
    check(name, turn * sign > 0.1, `${(turn * 57.3).toFixed(0)} độ`);
  }

  await place(40); await page.keyboard.down("KeyW"); await wait(3000);
  await page.keyboard.down("KeyA"); await page.keyboard.down("Space"); await wait(450); await page.keyboard.up("Space"); await wait(250);
  s = await state(); check("Space làm văng đuôi", Math.abs(s.slip) > 0.25, `góc trượt ${(s.slip * 57.3).toFixed(0)} độ, ${s.kmh.toFixed(0)} km/h`);
  await page.screenshot({ path: `${OUT}/drift.png` });
  await page.keyboard.up("KeyA"); await page.keyboard.up("KeyW"); await wait(1200);

  await page.keyboard.press("KeyR"); await wait(900);
  s = await state(); check("R đặt xe lại đứng yên giữa đường", Math.abs(s.kmh) < 1 && !s.airborne, `${s.kmh.toFixed(1)} km/h`);

  const seen = [];
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press("KeyC"); await wait(150); seen.push((await state()).camera); }
  check("C đổi đủ 3 camera", seen.join() === "1,2,0", seen.join());

  await page.keyboard.press("KeyF"); await wait(200);
  const parked = await state(), hud = () => page.$eval("#status", (el) => el.textContent.split("\n")[1]), seenBefore = await hud();
  await page.keyboard.down("KeyW"); await wait(900); await page.keyboard.up("KeyW"); await wait(400);
  s = await state();
  const moved = Math.hypot(s.position[0] - parked.position[0], s.position[2] - parked.position[2]);
  check("F sang camera bay, xe đứng yên", !s.driving && moved < 0.1 && (await hud()) !== seenBefore, `xe dịch ${moved.toFixed(2)} m`);
  await page.keyboard.press("KeyF"); await wait(200); check("F quay về lái xe", (await state()).driving);

  await page.keyboard.press("F2");
  const slide = (value) => page.evaluate((v) => { const input = [...document.querySelectorAll("#tune label")].find((l) => l.textContent.startsWith("Sức mạnh máy")).querySelector("input"); input.value = v; input.dispatchEvent(new Event("input", { bubbles: true })); return localStorage.getItem("hanoi-racing.sport"); }, value);
  const saved = await slide("0.3");
  await place(40); await page.keyboard.down("KeyW"); const weak = await record("s.kmh >= 60"); await page.keyboard.up("KeyW");
  check("F2 chỉnh xe có tác dụng ngay và được nhớ", saved?.includes("0.3") && weak.at(-1)[0] > 3, `máy yếu: 0-60 mất ${weak.at(-1)[0].toFixed(1)} giây`);
  await page.evaluate(() => [...document.querySelectorAll("#tune button")].find((el) => el.textContent === "Về mặc định").click());
  check("Về mặc định xóa thông số đã lưu", await page.evaluate(() => localStorage.getItem("hanoi-racing.sport") === null));
  await page.keyboard.press("F2");

  await place(40);
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })); buttons[7] = { pressed: true, value: 1 };
    window.__pad = { id: "giả lập", connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons };
    navigator.getGamepads = () => [window.__pad];
  });
  await wait(1500); const straight = await state();
  await page.evaluate(() => { window.__pad.axes[0] = 0.9; }); await wait(500); const right = await state();
  await page.evaluate(() => { window.__pad.buttons[3] = { pressed: true, value: 1 }; }); await wait(200); const camera = (await state()).camera;
  await page.evaluate(() => { navigator.getGamepads = () => []; });
  check("Tay cầm (giả lập): ga, lái, camera", straight.kmh > 20 && right.heading < straight.heading - 0.05 && camera === 1, `${straight.kmh.toFixed(0)} km/h`);
}

async function laps(page) {
  await page.evaluate(() => { window.__drive.placeOnLoop(0); });
  await wait(600);
  report.memoryStart = await memory(page);
  await page.evaluate(() => {
    const log = window.__log = { times: [], error: [], calls: 0, triangles: 0, height: 0, vertical: 0, airborne: 0, offset: 0, still: 0, stillMax: 0, top: 0, step: 0, colliders: 0, tiles: 0, lapAt: [] };
    window.__drive.autopilot(true);
    let last = performance.now(), previous = null; const begin = last;
    requestAnimationFrame(function tick(now) {
      const s = window.__drive.state(), v = window.__view.stats(), dt = (now - last) / 1000, warm = now - begin > 1500;
      if (warm && dt > 0) {
        log.times.push(now - last);
        const speed = Math.abs(s.kmh) / 3.6;
        // Quãng đường nhìn thấy trong khung hình này so với vận tốc thật: lệch nhiều nghĩa là hình bị rung.
        if (previous && speed > 8 && dt < 0.05) log.error.push(Math.abs(Math.hypot(s.shown[0] - previous[0], s.shown[2] - previous[2]) / dt - speed) / speed);
        log.height = Math.max(log.height, Math.abs(s.position[1] - s.loopHeight)); log.vertical = Math.max(log.vertical, Math.abs(s.vertical));
        log.airborne += s.airborne ? 1 : 0; log.offset = Math.max(log.offset, s.offset); log.top = Math.max(log.top, s.kmh);
        log.still = s.kmh < 5 ? log.still + dt : 0; log.stillMax = Math.max(log.stillMax, log.still);
        log.calls = Math.max(log.calls, v.calls); log.triangles = Math.max(log.triangles, v.triangles); log.tiles = Math.max(log.tiles, s.colliderTiles);
        log.colliders = Math.max(log.colliders, s.colliders); log.step = Math.max(log.step, s.stepMs);
      }
      if (s.travelled >= 1731 * (log.lapAt.length + 1)) log.lapAt.push((now - begin) / 1000);
      last = now; previous = s.shown;
      log.falls = s.falls;
      if (log.lapAt.length < 3 && now - begin < 280000) requestAnimationFrame(tick); else log.done = true;
    });
  });
  report.memoryLaps = [];
  for (let lap = 1; lap <= 3; lap += 1) {
    await page.waitForFunction((n) => window.__log.lapAt.length >= n || window.__log.done, { timeout: 290000, polling: 500 }, lap);
    report.memoryLaps.push(await memory(page));
    await page.screenshot({ path: `${OUT}/vong-${lap}.png` });
    await page.evaluate((mode) => window.__drive.camera(mode), lap % 3); // mỗi vòng một camera
  }
  report.laps = await page.evaluate(() => {
    const { times, error, lapAt, still, ...rest } = window.__log;
    const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length, slow = [...times].sort((a, b) => b - a), off = [...error].sort((a, b) => a - b);
    return { ...rest, lapTimes: lapAt.map((t, i) => +(t - (lapAt[i - 1] ?? 0)).toFixed(1)), frames: times.length, fps: +(1000 / mean(times)).toFixed(1),
      low1: +(1000 / mean(slow.slice(0, Math.ceil(slow.length / 100)))).toFixed(1), worstFrameMs: +slow[0].toFixed(1), jitterP99: +(off[Math.floor(off.length * 0.99)] * 100).toFixed(2) };
  });
  const r = report.laps, end = report.memoryLaps.at(-1);
  check("đủ 3 vòng", r.lapTimes.length === 3, r.lapTimes.join(", "));
  check("không lọt map", r.falls === 0 && r.height < 0.05, `lệch cao độ ${(r.height * 100).toFixed(1)} cm`);
  check("không nảy", r.airborne === 0 && r.vertical < 0.4, `vận tốc đứng ${r.vertical.toFixed(2)} m/s`);
  check("không kẹt", r.stillMax < 1, `lệch tim đường tối đa ${r.offset.toFixed(2)} m`);
  check("FPS", r.fps >= 60 && r.low1 >= 60, `${r.fps}, 1% low ${r.low1}`);
  check("draw call, tam giác", r.calls < 300 && r.triangles < 1.5e6, `${r.calls}, ${r.triangles}`);
  check("RAM tab dưới 1,5 GB", end.tab > 0 && end.tab < 1500, `${end.tab} MB`);
  check("RAM không tăng dần", end.jsHeap - report.memoryLaps[0].jsHeap < 40 && end.tab - report.memoryLaps[0].tab < 80, `${report.memoryLaps.map((m) => m.tab).join(" -> ")} MB`);
}

mkdirSync(OUT, { recursive: true });
try {
  server = await preview({ preview: { port: 5195 }, logLevel: "warn" });
  browser = await puppeteer.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false, protocolTimeout: 300000,
    defaultViewport: { width: 1920, height: 1080 }, args: ["--window-size=1940,1180", "--no-first-run", "--force_high_performance_gpu"],
  });
  const page = await browser.newPage();
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`requestfailed: ${r.url()}`));
  await page.goto("http://localhost:5195/", { waitUntil: "load", timeout: 30000 });
  await page.waitForFunction(() => window.__drive?.ready(), { timeout: 30000 });
  report.gpu = await page.evaluate(() => window.__smoke.gpu);
  if (part === "vong") await laps(page); else await keys(page);
} finally {
  report.problems = problems;
  writeFileSync(`${OUT}/${part}.json`, JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
  await browser?.close();
  await server?.close();
}
if (problems.length) process.exitCode = 1;
