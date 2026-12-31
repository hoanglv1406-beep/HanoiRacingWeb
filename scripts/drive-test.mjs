// Nghiệm thu GĐ2 trong Chrome thật, ép card NVIDIA. Cần `npm run build` trước.
//   node scripts/drive-test.mjs phim    thử phím, tay cầm giả lập, bảng F2, đo 0-100 và phanh trên đường thật (khoảng 45 giây)
//   node scripts/drive-test.mjs va      đâm nhà, leo vỉa hè, drift: kiểm tra rung, hạt, vệt lốp, tắt rung, FPS lúc nhiều khói nhất (khoảng 40 giây)
//   node scripts/drive-test.mjs hinh    chụp xe từ các phía, đèn phanh, đèn lùi, đo bề ngang xe trên màn hình (khoảng 20 giây)
//   node scripts/drive-test.mjs vong    tự chạy 3 vòng hồ, mỗi vòng một xe, đo FPS, RAM, độ rung, đổi cả 3 camera (khoảng 3,5 phút)
// Thêm mã xe ở cuối để thử xe khác: node scripts/drive-test.mjs hinh sedan   (sport, sedan, suv)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const OUT = "artifacts/gd2", part = process.argv[2] ?? "phim", car = process.argv[3] ?? "sport";
const TAG = car === "sport" ? "" : `-${car}`;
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
  await page.keyboard.down("KeyA"); await page.keyboard.down("Space"); await wait(450); await page.keyboard.up("Space");
  if (car !== "sport") {
    // Sedan, SUV: đuôi trượt nhẹ rồi tự ổn định dù vẫn giữ ga và lái. Lấy góc lớn nhất trong 1,6 giây rồi xem góc lúc cuối.
    let most = Math.abs((await state()).slip); for (const end = Date.now() + 1600; Date.now() < end;) { most = Math.max(most, Math.abs((await state()).slip)); await wait(16); }
    s = await state(); check("Space: đuôi trượt 10-20 độ rồi tự ổn định", most * 57.3 >= 10 && most * 57.3 <= 20 && Math.abs(s.slip) * 57.3 < 8, `lớn nhất ${(most * 57.3).toFixed(1)} độ, sau 1,6 giây còn ${(Math.abs(s.slip) * 57.3).toFixed(1)} độ`);
  } else await wait(250);
  s = await state();
  if (car === "sport") check("Space làm văng đuôi", Math.abs(s.slip) > 0.25, `góc trượt ${(s.slip * 57.3).toFixed(0)} độ, ${s.kmh.toFixed(0)} km/h`);
  await page.screenshot({ path: `${OUT}/drift${TAG}.png` });
  await page.keyboard.up("KeyA"); await page.keyboard.up("KeyW"); await wait(1200);

  await page.keyboard.press("KeyR"); await wait(900);
  s = await state(); check("R đặt xe lại đứng yên giữa đường", Math.abs(s.kmh) < 1 && !s.airborne, `${s.kmh.toFixed(1)} km/h`);

  const seen = [];
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press("KeyC"); await wait(150); seen.push((await state()).camera); }
  check("C đổi đủ 3 camera", seen.join() === "1,2,0", seen.join());

  const garage = [(await state()).car], from0 = (await state()).position;
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press("KeyV"); await wait(900); s = await state(); garage.push(s.car); }
  check("V đổi đủ 3 xe, đứng tại chỗ, không lọt", new Set(garage).size === 3 && garage[0] === garage[3] && Math.hypot(s.position[0] - from0[0], s.position[2] - from0[2]) < 0.5 && !s.airborne, garage.join(" → "));

  await page.keyboard.press("F3"); await page.keyboard.press("KeyF"); await wait(400);
  const parked = await state(), hud = () => page.$eval("#status", (el) => el.textContent.split("\n")[1]), seenBefore = await hud();
  await page.keyboard.down("KeyW"); await wait(900); await page.keyboard.up("KeyW"); await wait(400);
  s = await state();
  const moved = Math.hypot(s.position[0] - parked.position[0], s.position[2] - parked.position[2]);
  check("F sang camera bay, xe đứng yên", !s.driving && moved < 0.1 && (await hud()) !== seenBefore, `xe dịch ${moved.toFixed(2)} m`);
  await page.keyboard.press("KeyF"); await wait(200); check("F quay về lái xe", (await state()).driving);

  await page.keyboard.press("F2");
  const STORE_KEY = `hanoi-racing.${car}.${car === "sport" ? 2 : 1}`;
  const slide = (value) => page.evaluate((v, STORE_KEY) => { const input = [...document.querySelectorAll("#tune label")].find((l) => l.textContent.startsWith("Sức mạnh máy")).querySelector("input"); input.value = v; input.dispatchEvent(new Event("input", { bubbles: true })); const early = localStorage.getItem(STORE_KEY); [...document.querySelectorAll("#tune button")].find((el) => el.textContent === "Lưu").click(); return early === null ? localStorage.getItem(STORE_KEY) : "lưu khi chưa bấm"; }, value, STORE_KEY);
  await page.screenshot({ path: `${OUT}/bang-f2${TAG}.png` });
  const saved = await slide("0.3");
  await place(40); await page.keyboard.down("KeyW"); const weak = await record("s.kmh >= 60"); await page.keyboard.up("KeyW");
  check("F2 chỉnh xe có tác dụng ngay, bấm Lưu thì được nhớ", saved?.includes("0.3") && weak.at(-1)[0] > 3, `máy yếu: 0-60 mất ${weak.at(-1)[0].toFixed(1)} giây`);
  await page.evaluate(() => [...document.querySelectorAll("#tune button")].find((el) => el.textContent === "Về mặc định").click());
  check("Về mặc định xóa thông số đã lưu", await page.evaluate((k) => localStorage.getItem(k) === null, STORE_KEY));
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

/** Chụp xe từ nhiều phía và đo bề ngang xe trên màn hình ở camera sau. */
async function looks(page) {
  const state = () => page.evaluate(() => window.__drive.state()), widths = {};
  for (const kmh of [0, 60, 120]) {
    await page.evaluate((v) => window.__drive.placeOnLoop(30, 0, v), kmh); if (kmh) await page.keyboard.down("KeyW");
    await wait(kmh ? 1300 : 800); const s = await state(); widths[`${s.kmh.toFixed(0)} km/h`] = +(s.width * 100).toFixed(1);
    if (kmh === 0) await page.screenshot({ path: `${OUT}/sau-xe${TAG}.png` }); await page.keyboard.up("KeyW");
  }
  report.widths = widths; const list = Object.values(widths);
  check("Xe chiếm 20-25% bề ngang", list.every((w) => w >= 20 && w <= 25), Object.entries(widths).map((e) => e.join(": ")).join("%, ") + "%");
  // Phanh, lùi, đánh lái: chụp bằng camera bay đặt cạnh xe đang đứng.
  const around = async (name, right, up, back) => {
    const { position: [x, y, z], heading: h } = await state(), f = [Math.sin(h), Math.cos(h)];
    await page.evaluate((from, to) => window.__view.look(from, to), [x - f[1] * right - f[0] * back, y + up, z + f[0] * right - f[1] * back], [x, y + 0.45, z]);
    await wait(250); await page.screenshot({ path: `${OUT}/${name}${TAG}.png` }); await page.keyboard.press("KeyF"); await wait(150);
  };
  await page.evaluate(() => window.__drive.placeOnLoop(100)); await wait(700);
  await around("canh-xe", 5.2, 0.7, 0.3); await around("truoc-xe", -3.4, 1.1, -4.4); await around("sau-cheo", 3.4, 1.3, 4.6);
  for (const [mode, name] of [[1, "nap-capo"], [2, "trong-xe"]]) { await page.evaluate((m) => window.__drive.camera(m), mode); await wait(500); await page.screenshot({ path: `${OUT}/${name}${TAG}.png` }); }
  await page.evaluate(() => window.__drive.camera(0)); await wait(200);
  // Tòa Bưu điện, nơi tường từng nhấp nháy.
  await page.evaluate(() => window.__view.look([70, 3, 190], [128, 6, 250])); await wait(400); await page.screenshot({ path: `${OUT}/buu-dien${TAG}.png` }); await page.keyboard.press("KeyF"); await wait(150);
  await page.click("#credit"); check("Bảng Credits có nguồn xe", await page.$eval("#credits", (el) => el.open && el.textContent.includes("Eric Chadwick") && el.textContent.includes("Comrade1280"))); await page.screenshot({ path: `${OUT}/credits${TAG}.png` }); await page.click("#credits button");
  await page.evaluate(() => window.__drive.placeOnLoop(30, 0, 50)); await page.keyboard.down("KeyS"); await wait(500); await page.screenshot({ path: `${OUT}/den-phanh${TAG}.png` });
  await wait(2200); const s = await state(); check("Lùi thì vào số R", s.gear === "R"); await page.screenshot({ path: `${OUT}/den-lui${TAG}.png` }); await page.keyboard.up("KeyS");
}

async function impacts(page) {
  const state = () => page.evaluate(() => window.__drive.state());
  // Chạy rồi ghi từng khung hình: tốc độ, số cú va, độ giật của camera so với xe, số hạt.
  const crash = (s, turn, kmh, ms) => page.evaluate((s0, turn0, kmh0, ms0) => new Promise((done) => {
    window.__drive.placeOnLoop(s0, turn0, 0);
    setTimeout(() => {
      const start = window.__drive.state().hits; window.__drive.placeOnLoop(s0, turn0, kmh0);
      const begin = performance.now(), log = { hits: 0, particles: 0, shake: 0, rise: 0, lowest: Infinity }; let a = null, b = null, y0 = null;
      const tick = () => {
        const s = window.__drive.state(), rel = s.eye.map((v, i) => v - s.shown[i]); y0 ??= s.position[1];
        // Đạo hàm bậc hai của vị trí camera so với xe: chuyển động mượt gần 0, rung thì lớn.
        if (a && b) log.shake = Math.max(log.shake, Math.hypot(...rel.map((v, i) => v - 2 * b[i] + a[i])));
        a = b; b = rel; log.hits = s.hits - start; log.particles = Math.max(log.particles, s.particles); log.rise = Math.max(log.rise, s.position[1] - y0);
        log.lowest = Math.min(log.lowest, s.kmh); log.end = s.kmh;
        if (performance.now() - begin > ms0) done(log); else requestAnimationFrame(tick);
      };
      tick();
    }, 700);
  }), s, turn, kmh, ms);
  const text = (r) => `${r.hits} cú, ${r.particles} hạt, camera giật ${(r.shake * 100).toFixed(1)} cm, thấp nhất ${r.lowest.toFixed(0)} km/h`;

  await page.keyboard.press("KeyO"); await page.keyboard.press("KeyO"); // đánh thức âm thanh
  const wall = crash(1300, -Math.PI / 3, 60, 1300); await wait(700 + 480); await page.screenshot({ path: `${OUT}/dam-nha${TAG}.png` });
  const hard = await wall; check("Đâm nhà: ghi nhận va, có tia lửa, camera rung, mất tốc độ", hard.hits > 0 && hard.particles > 5 && hard.shake > 0.02 && hard.lowest < 25, text(hard));
  // Mét 148: vỉa hè trống 11 m, không gốc cây nào để đâm nhầm.
  const climb = crash(148, -Math.PI / 3, 50, 1500); await wait(700 + 620); await page.screenshot({ path: `${OUT}/via-he${TAG}.png` });
  const kerb = await climb; check("Leo vỉa hè: có bụi, xe nhấc lên, camera rung nhẹ hơn đâm nhà", kerb.hits > 0 && kerb.particles > 2 && kerb.rise > 0.1 && kerb.shake < hard.shake, text(kerb));
  await page.evaluate(() => { const row = [...document.querySelectorAll("#tune label")].find((l) => l.dataset.key === "shake").querySelector("input"); if (row.type === "checkbox") row.checked = false; else row.value = 0; row.dispatchEvent(new Event("input", { bubbles: true })); });
  const calm = await crash(1300, -Math.PI / 3, 60, 1300); check("Tắt rung camera có tác dụng", calm.hits > 0 && calm.shake < hard.shake * 0.7, text(calm));
  await page.evaluate(() => [...document.querySelectorAll("#tune button")].find((el) => el.textContent === "Về mặc định").click());

  // Drift liên tục để có nhiều khói và vệt lốp nhất, đo khung hình.
  // Lượt đầu để chụp ảnh; các lượt sau xen kẽ hiện và ẩn hiệu ứng để so công bằng. Bỏ 0,4 giây đầu vì vừa đặt xe sang chỗ khác.
  const slow = { on: [], off: [] }, drifts = []; let peak = 0, marks = 0, calls = 0, turn = 0;
  for (const s of [0, 60, 60, 60, 60, 60, 60]) {
    const on = turn++ % 2 === 0 || s === 0; await page.evaluate((v) => window.__drive.effects(v), on);
    await page.evaluate((v) => window.__drive.placeOnLoop(v, 0, 60), s); await page.keyboard.down("KeyA"); await page.keyboard.down("Space");
    const run = page.evaluate(() => new Promise((done) => { const times = [], begin = performance.now(); let last = begin, before = begin, peak = 0, marks = 0, calls = 0, held = 0, best = 0; const tick = (now) => { const v = window.__drive.state(); if (now - begin > 400) times.push(now - last); last = now; peak = Math.max(peak, v.particles); marks = v.skids; const angle = Math.abs(v.slip) * 57.3; held = angle >= 20 && angle <= 40 ? held + now - before : 0; before = now; best = Math.max(best, held); calls = Math.max(calls, window.__view.stats().calls); if (now - begin > 2600) done({ times: times.slice(2), peak, marks, calls, best }); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }));
    await wait(420); await page.keyboard.up("Space"); await page.keyboard.down("KeyW"); await wait(900);
    if (s === 0) await page.screenshot({ path: `${OUT}/khoi${TAG}.png` });
    const r = await run; if (s) slow[on ? "on" : "off"].push(...r.times); peak = Math.max(peak, r.peak); marks = r.marks; drifts.push(+(r.best / 1000).toFixed(1)); calls = Math.max(calls, r.calls);
    await page.keyboard.up("KeyW"); await page.keyboard.up("KeyA");
  }
  await page.evaluate(() => window.__drive.effects(true));
  const mean = (l) => l.reduce((p, q) => p + q, 0) / l.length, rate = (l) => { l.sort((x, y) => y - x); return { fps: +(1000 / mean(l)).toFixed(1), low1: +(1000 / mean(l.slice(0, Math.ceil(l.length / 100)))).toFixed(1), frames: l.length }; };
  report.smoke = { ...rate(slow.on), without: rate(slow.off), peak, marks, calls, "giữ 20-40 độ mỗi lượt (giây)": drifts };
  check("Khói và vệt lốp khi drift, có giới hạn", peak > 15 && peak <= 220 && marks > 20 && marks <= 700, `${peak} hạt, ${marks} ô vệt`);
  check("Khói và vệt lốp không kéo tụt FPS", report.smoke.fps >= 60 && report.smoke.fps >= report.smoke.without.fps * 0.9 && report.smoke.low1 >= report.smoke.without.low1 * 0.8, `${report.smoke.fps}, 1% low ${report.smoke.low1}; ẩn hiệu ứng: ${report.smoke.without.fps}, ${report.smoke.without.low1}`);
  await state();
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
  const heart = setInterval(() => { page.evaluate(() => { const s = window.__drive.state(); return `${document.visibilityState}, ${s.driving ? "lái" : "bay"}, mét ${s.travelled}, ${s.kmh.toFixed(0)} km/h, lệch ${s.offset.toFixed(1)} m, ${window.__log.times.length} khung hình`; }).then((text) => console.error(new Date().toLocaleTimeString(), text), (e) => console.error("không trả lời:", e.message)); }, 15000);
  for (let lap = 1; lap <= 3; lap += 1) {
    await page.waitForFunction((n) => window.__log.lapAt.length >= n || window.__log.done, { timeout: 290000, polling: 500 }, lap);
    report.memoryLaps.push(await memory(page));
    await page.screenshot({ path: `${OUT}/vong-${lap}${TAG}.png` });
    // Mỗi vòng một camera và một xe, đổi ngay khi đang chạy.
    await page.evaluate((mode, id) => { window.__drive.camera(mode); return window.__drive.car(id); }, lap % 3, ["sport", "sedan", "suv"][lap % 3]);
  }
  clearInterval(heart);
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
  server = await preview({ preview: { port: 5195 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" });
  const opened = await openChrome("fullscreen", { protocolTimeout: 300000 }), { page } = opened; browser = opened.browser;
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`requestfailed: ${r.url()}`));
  await page.goto("http://localhost:5195/?vao=tu-do", { waitUntil: "load", timeout: 30000 });
  await page.waitForFunction(() => window.__drive?.ready(), { timeout: 30000 });
  report.gpu = await page.evaluate(() => window.__smoke.gpu);
  if (car !== "sport") { await page.evaluate((id) => window.__drive.car(id), car); await wait(800); }
  if (part === "vong") await laps(page); else if (part === "va") await impacts(page); else if (part === "hinh") await looks(page); else await keys(page);
} finally {
  // Cùng một cảnh báo lặp mỗi khung hình thì chỉ in một lần kèm số lần.
  report.problems = [...new Set(problems)].map((text) => { const n = problems.filter((p) => p === text).length; return n > 1 ? `${text} (x${n})` : text; });
  writeFileSync(`${OUT}/${part}${TAG}.json`, JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
  await browser?.close();
  await server?.close();
}
if (problems.length) process.exitCode = 1;
