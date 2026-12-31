// Nghiệm thu GĐ3 trong Chrome thật, ép card NVIDIA. Cần `npm run build` trước.
//   node scripts/race-test.mjs menu          đi hết menu bằng phím, chuột, tay cầm giả lập; tạm dừng; cài đặt; chụp ảnh (khoảng 40 giây)
//   node scripts/race-test.mjs dua [mã xe]   tự chạy 3 vòng tính giờ, tải lại trang, kỷ lục còn nguyên, bóng mờ chạy (khoảng 40 giây, vật lý chạy nhanh gấp 8)
//   node scripts/race-test.mjs luat          đi tắt, đi ngược, lùi qua vạch, nhấn R, đâm rào bằng phím thật (khoảng 1 phút)
//   node scripts/race-test.mjs doixe         đo cú khựng khi đổi xe lần đầu và khi vào đua (khoảng 25 giây)
//   node scripts/race-test.mjs ai [mã xe] [tron]   đua với 5 xe AI từ menu tới bảng kết quả, HUD, minimap, đua lại, về menu; chụp ảnh (khoảng 1 phút)
//   node scripts/race-test.mjs vaxe [xe] [hạt] [số lần]   giữ ga húc đuôi xe trước, 10 lần cùng một cách xếp xe: có lực, tia lửa, không dính, không bay (khoảng 1,5 phút)
//   node scripts/race-test.mjs ramai         10 cuộc đua AI liên tiếp trong cùng một tab, đo RAM (khoảng 1,5 phút)
//   node scripts/race-test.mjs do            nút Đo hiệu năng trong Cài đặt, chạy trọn 60 giây; dừng giữa chừng bằng Esc (khoảng 1,6 phút)
//   node scripts/race-test.mjs ram           vào ra menu và chạy lại 20 lần, đo RAM (khoảng 1 phút)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";
import { bumpProbe, judgeBump, PLAN } from "./bump-check.mjs";

const OUT = "artifacts/gd3", part = process.argv[2] ?? "menu", car = process.argv[3] ?? "sport";
const PORT = { menu: 5201, dua: 5202, luat: 5203, ram: 5204, doixe: 5205, ai: 5206, ramai: 5207, vaxe: 5208, do: 5209 }[part], URL = `http://localhost:${PORT}/`;
const problems = [], report = { checks: {} };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const check = (name, ok, detail = "") => { report.checks[name] = `${ok ? "đạt" : "HỎNG"} ${detail}`.trim(); if (!ok) problems.push(`${name}: ${detail}`); };
let server, browser, page;

const race = () => page.evaluate(() => window.__race.state());
const drive = () => page.evaluate(() => window.__drive.state());
const focused = () => page.evaluate(() => document.activeElement?.textContent ?? "");
const press = async (...keys) => { for (const key of keys) { await page.keyboard.press(key); await wait(90); } };
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
const open = async () => { await page.goto(URL, { waitUntil: "load", timeout: 30000 }); await page.waitForFunction(() => document.querySelector("#loading.done") && window.__race?.state().screen === "main", { timeout: 30000 }); await wait(500); };
/** Từ menu chính vào Tính giờ bằng phím, chọn đúng xe. */
const enterTrial = async (id = "sport") => {
  await press("Enter");
  for (let i = 0; i < 3 && (await drive()).car !== id; i += 1) await press("ArrowRight");
  await press("Enter");
};
const running = () => page.waitForFunction(() => window.__race.state().running, { timeout: 15000 });

/** Tay cầm giả lập: bấm một nút trong chốc lát. */
const pad = {
  plug: () => page.evaluate(() => { window.__pad = { id: "giả lập", connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; navigator.getGamepads = () => [window.__pad]; }),
  tap: async (i) => { await page.evaluate((k) => { window.__pad.buttons[k] = { pressed: true, value: 1 }; }, i); await wait(90); await page.evaluate((k) => { window.__pad.buttons[k] = { pressed: false, value: 0 }; }, i); await wait(120); },
  unplug: () => page.evaluate(() => { navigator.getGamepads = () => []; }),
};

async function menus() {
  await page.bringToFront(); await press("ArrowDown", "ArrowUp"); await shot("menu-chinh");
  check("Mở game là vào menu, chọn sẵn Tính giờ", (await focused()).startsWith("Tính giờ"), await focused());
  await press("ArrowDown", "ArrowDown", "Enter"); await wait(150);
  let s = await race(); check("Đua với AI mở được từ menu", s.screen === "car" && (await focused()) === "Vào đua", await focused());
  await press("Escape", "ArrowUp", "ArrowUp"); check("Esc rồi lên lại Tính giờ", (await focused()).startsWith("Tính giờ"), await focused());
  await press("Enter"); await wait(900); await shot("chon-xe-the-thao");
  const seen = [(await drive()).car];
  for (const name of ["sedan", "suv"]) { await press("ArrowRight"); await wait(700); seen.push((await drive()).car); await shot(`chon-xe-${name}`); }
  check("Mũi tên phải đổi đủ 3 xe", seen.join() === "sport,sedan,suv", seen.join());
  const a = (await drive()).eye; await wait(700); const b = (await drive()).eye;
  check("Xe trưng bày xoay", Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.5);
  await press("Escape"); check("Esc quay lại menu chính", (await race()).screen === "main");

  await page.evaluate(() => [...document.querySelectorAll(".menu footer button")].find((el) => el.offsetParent && el.textContent === "Cài đặt").focus());
  await press("Enter", "ArrowLeft", "ArrowLeft"); await shot("cai-dat");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hanoi-racing.settings.1")));
  check("Mũi tên trái giảm âm lượng và nhớ lại", saved?.volume === 0.9 && saved.shake === 1, JSON.stringify(saved));
  await press("ArrowRight", "ArrowRight", "Escape"); check("Quay lại đúng mục vừa vào", (await focused()) === "Cài đặt", await focused());

  // Chuột.
  const click = async (text) => { const box = await page.evaluateHandle((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)), text); await box.click(); await wait(200); };
  await click("Bảng phím"); await shot("bang-phim"); check("Chuột mở Bảng phím", (await race()).screen === "keys"); await click("Quay lại");
  await click("Credits"); check("Credits mở từ menu, có nguồn map, xe, phông", await page.$eval("#credits", (el) => el.open && ["OpenStreetMap", "Eric Chadwick", "Comrade1280", "Barlow"].every((t) => el.textContent.includes(t)))); await shot("credits");
  await press("Escape"); await wait(150); check("Esc chỉ đóng Credits", !(await page.$eval("#credits", (el) => el.open)) && (await race()).screen === "main");
  await click("Chạy tự do"); await click("Lên đường"); await wait(900);
  s = await race(); check("Chuột vào Chạy tự do: không còn rào, không tính giờ", s.mode === "free" && !s.barriers && !s.running && s.screen === null);
  await page.keyboard.down("KeyW"); await wait(2500); await page.keyboard.up("KeyW"); await shot("hud-tu-do"); check("Lái được", (await drive()).kmh > 30);
  const hidden = await page.$eval("#status", (el) => el.hidden); await press("F3"); await wait(400);
  check("Bảng kỹ thuật ẩn sẵn, F3 mới hiện", hidden && await page.$eval("#status", (el) => !el.hidden && el.textContent.includes("FPS"))); await shot("f3"); await press("F3");
  check("Có tên phố", (await page.$eval("#street", (el) => el.textContent)) === "Phố Đinh Tiên Hoàng");
  await press("Escape"); await wait(200); await click("Về menu"); check("Chuột: tạm dừng rồi về menu", (await race()).screen === "main" && (await race()).barriers);

  // Tay cầm.
  await pad.plug(); await wait(100);
  await pad.tap(13); const second = await focused(); await pad.tap(12); await pad.tap(0); await wait(150); const garage = (await race()).screen; await pad.tap(14); const left = (await drive()).car; await pad.tap(15); await pad.tap(15);
  await pad.tap(0); await wait(300); s = await race();
  check("Tay cầm: lên xuống, chọn, đổi xe, vào đua", second.startsWith("Chạy tự do") && garage === "car" && s.mode === "trial" && left !== (await drive()).car, `${second.slice(0, 11)}, ${garage}, ${left}`);
  check("Có tiếng khi đếm ngược dù chỉ dùng phím", (await race()).sound === "running", (await race()).sound);
  // Đếm ngược chỉ 3 giây: giữ ga trước, chụp ảnh sau, vì chụp ảnh có khi mất gần 1 giây.
  const before = await drive(); await page.keyboard.down("KeyW"); await wait(500);
  check("Đang đếm ngược thì giữ ga xe vẫn đứng yên", !(await race()).running && Math.abs((await drive()).kmh) < 0.5 && Math.hypot((await drive()).position[0] - before.position[0]) < 0.05, JSON.stringify([(await race()).running, (await drive()).kmh])); await page.keyboard.up("KeyW"); await shot("dem-nguoc");
  await running(); await page.evaluate(() => { window.__pad.buttons[7] = { pressed: true, value: 1 }; }); await wait(1800); await shot("hud-tinh-gio");
  await pad.tap(9); s = await race(); const at = (await drive()).position; await shot("tam-dung"); await wait(700); const still = await race();
  check("Start tạm dừng: đồng hồ và xe đứng hẳn", s.paused && s.screen === "pause" && still.lapTime === s.lapTime && (await drive()).position.join() === at.join(), `${s.lapTime.toFixed(2)} giây`);
  await pad.tap(1); await wait(400); s = await race(); check("B tiếp tục, không thành lệnh đặt lại xe", !s.paused && s.lapTime > still.lapTime && !s.events.some((e) => e.kind === "return"));
  await page.evaluate(() => { window.__pad.buttons[7] = { pressed: false, value: 0 }; }); await pad.unplug();
  await press("Escape", "ArrowDown", "Enter"); await wait(300); s = await race(); check("Chạy lại từ đầu: đếm ngược lại, xe về chỗ cũ", !s.paused && !s.running && s.lap === 1 && s.lapTime === 0);
  await press("Escape", "Escape"); await wait(100); check("Esc hai lần: tạm dừng rồi tiếp tục", !(await race()).paused);
}

async function laps() {
  await enterTrial(car); await running();
  check("Đúng xe", (await drive()).car === car);
  await page.evaluate(() => { window.__drive.autopilot(true); });
  // Bài thử cần kỷ lục thật nên bỏ dấu "xe tự chạy", chỉ có trong hàm thử này.
  await page.evaluate(() => { window.__race.allowPilotRecord(); window.__race.speed = 8; });
  const lapsOf = (s) => s.events.filter((e) => e.kind === "lap");
  let looked = false;
  for (const end = Date.now() + 100000; Date.now() < end;) {
    const s = await race();
    if (!looked && s.lap === 2 && s.next === 4) { looked = true; await page.evaluate(() => { window.__race.speed = 1; }); await wait(250); await shot(`hud-chenh-lech-${car}`); report.ghostSeen = (await race()).ghost; await page.evaluate(() => { window.__race.speed = 8; }); }
    if (s.lap > 3) break;
    await wait(150);
  }
  await page.evaluate(() => { window.__race.speed = 1; });
  const s = await race(), done = lapsOf(s), times = done.map((e) => +e.result.time.toFixed(3));
  await wait(200); await shot(`ky-luc-${car}`);
  report.laps = times;
  check("Đủ 3 vòng, đánh số đúng", done.length === 3 && done.map((e) => e.result.lap).join() === "1,2,3", times.join(" / "));
  const sim = { sport: [68.89, 65.83], sedan: [78.7, 73.65], suv: [81.47, 76.66] }[car];
  check("Thời gian khớp mô phỏng độc lập (lệch dưới 0,5 giây)", Math.abs(times[0] - sim[0]) < 0.5 && Math.abs(times[1] - sim[1]) < 0.5, `mô phỏng ${sim.join(" / ")}`);
  check("Đủ checkpoint mỗi vòng, không phạt oan", done.every((e) => e.result.splits.length === s.gates && e.result.penalty === 0 && e.result.clean));
  const best = Math.min(...done.map((e) => e.result.time)); check("Kỷ lục là vòng nhanh nhất", Math.abs(s.best - best) < 1e-6, `${best.toFixed(3)}`);
  await open(); await enterTrial(car); await running(); await wait(700);
  const again = await race(); check("Tải lại trang: kỷ lục còn nguyên, có bóng mờ", Math.abs(again.best - best) < 1e-6 && (await page.evaluate((id) => JSON.parse(localStorage.getItem(`hanoi-racing.record.${id}.1`)).ghost.length, car)) > 10000, `${again.best.toFixed(3)}`);
  await page.keyboard.down("KeyW"); await wait(2200); await page.keyboard.up("KeyW"); check("Bóng mờ chạy từ đầu vòng", (await race()).ghost); await shot(`bong-mo-${car}`);
}

async function rules() {
  await enterTrial("sport"); await running();
  const count = (s, kind) => s.events.filter((e) => e.kind === kind).length;
  const settleFrom = async (s, turn = 0, kmh = 0) => { await page.evaluate((a, b, c) => window.__drive.placeOnLoop(a, b, c), s, turn, kmh); };
  // Lùi qua vạch rồi tiến qua vạch, ba lượt.
  await page.keyboard.down("KeyW"); await wait(1500); await page.keyboard.up("KeyW");
  for (let i = 0; i < 3; i += 1) { await page.keyboard.down("KeyS"); await wait(3300); await page.keyboard.up("KeyS"); await page.keyboard.down("KeyW"); await wait(2300); await page.keyboard.up("KeyW"); }
  let s = await race(); check("Lùi qua vạch đích rồi tiến 3 lượt: vẫn vòng 1, không checkpoint", s.lap === 1 && count(s, "lap") === 0 && s.next === 1, `vòng ${s.lap}`);
  await press("KeyR"); await wait(400); s = await race(); check("R: về checkpoint cuối, phạt 2 giây, chỉ một lần", count(s, "return") === 1 && s.events.find((e) => e.kind === "return").seconds === 2 && Math.abs((await drive()).kmh) < 1);
  // Quay đầu chạy ngược.
  await press("Escape", "ArrowDown", "Enter"); await running(); await settleFrom(3, Math.PI); await wait(300); await page.keyboard.down("KeyW"); await wait(2200); s = await race(); await shot("nguoc-chieu"); await page.keyboard.up("KeyW");
  check("Chạy ngược: có cảnh báo, không được checkpoint", s.wrongWay && count(s, "gate") === 0);
  // Leo vỉa hè bên hồ, qua khe giữa hai gốc cây (từ GĐ4 cây có va chạm nên lao bừa là đâm cây).
  await press("Escape", "ArrowDown", "Enter"); await running(); // Từ mét 0 đến 40 có rào khán giả nên phải ra tới mét 73. Dịch từng 10 m, vì trọng tài coi nhảy xa hơn là đi tắt.
  for (const m of [3, 13, 23, 33, 43, 53, 63]) { await settleFrom(m); await wait(60); }
  await settleFrom(73, 0.8, 45); await page.keyboard.down("KeyW"); await wait(900); await shot("ra-khoi-duong"); const off = await race(); await wait(3600); await page.keyboard.up("KeyW");
  s = await race(); check("Lao lên vỉa hè bờ hồ: cảnh báo rồi bị đưa về checkpoint", count(s, "return") >= 1 && s.events.some((e) => e.forced), `ngoài đường ${off.offRoad}, ${count(s, "cut")} lần cắt, ${count(s, "return")} lần kéo về`);
  // Đâm thẳng vào rào ở Phố Lê Thạch (mét 53, bên phải).
  await press("Escape", "ArrowDown", "Enter"); await running();
  // Dịch từng 10 m, vì trọng tài coi nhảy xa hơn là đi tắt.
  for (const m of [3, 13, 23, 33, 43]) { await settleFrom(m); await wait(60); }
  await settleFrom(48, -1.1, 50); await page.keyboard.down("KeyW"); await wait(1600); const hit = await drive(); s = await race(); await shot("dam-rao"); await page.keyboard.up("KeyW");
  check("Rào chặn ngã rẽ: xe bị chặn lại, có va chạm", hit.hits > 0 && !s.offRoad && s.clean && count(s, "return") === 0 && hit.position[0] > 115 && hit.position[0] < 125, `x ${hit.position[0].toFixed(1)}, ${hit.hits} cú`);
  // Cùng chỗ đó ở chế độ tự do thì đi qua được.
  await press("Escape", "ArrowUp", "Enter"); await press("ArrowDown", "Enter", "Enter"); await wait(600); await settleFrom(53, -Math.PI / 2, 40); await page.keyboard.down("KeyW"); await wait(2500); await page.keyboard.up("KeyW");
  const out = await drive(); check("Chạy tự do: đi thẳng vào Lê Thạch, không còn rào", (await race()).mode === "free" && out.position[0] > 135, `x ${out.position[0].toFixed(1)}`);
}

/** Đo RAM của tab và số thứ đang giữ, sau khi dọn rác. */
async function measure() {
    const session = await page.createCDPSession(); await session.send("HeapProfiler.enable"); await session.send("HeapProfiler.collectGarbage"); await wait(300); await session.send("HeapProfiler.collectGarbage"); await session.detach();
    const target = await browser.target().createCDPSession(), { processInfo } = await target.send("SystemInfo.getProcessInfo"); await target.detach();
    const ids = processInfo.filter((p) => p.type === "renderer").map((p) => p.id);
    const tab = Number(execFileSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Process -Id ${ids.join(",")} -ErrorAction SilentlyContinue | Sort-Object PrivateMemorySize64 | Select-Object -Last 1).PrivateMemorySize64`]).toString()) / 1e6;
    const m = await page.metrics(), s = await race();
    return { tabMB: Math.round(tab), heapMB: +(m.JSHeapUsedSize / 1e6).toFixed(1), nodes: m.Nodes, listeners: m.JSEventListeners, geometries: s.geometries, alive: s.alive, textures: s.textures, programs: s.programs };
}

async function memory() {
  const cars = ["sport", "sedan", "suv"], rounds = [];
  // Mỗi lượt: menu → chọn xe → đua → chạy một đoạn → chạy lại → tạm dừng → về menu; cứ ba lượt thì có một lượt chạy tự do.
  for (let i = 0; i < 20; i += 1) {
    await enterTrial(cars[i % 3]); await wait(500); await page.evaluate(() => { window.__race.speed = 6; }); await running();
    await page.keyboard.down("KeyW"); await wait(350); await page.keyboard.up("KeyW"); await page.evaluate(() => { window.__race.speed = 1; });
    await press("Escape", "ArrowDown", "Enter"); await wait(150); await press("Escape", "ArrowUp", "Enter");
    if ((await race()).screen !== "main") throw new Error(`lượt ${i}: không về được menu`);
    if (i % 3 === 2) { await press("ArrowDown", "Enter", "Enter"); await wait(300); await press("Escape", "ArrowUp", "Enter"); }
    if (i === 1 || i === 4 || i === 9 || i === 14 || i === 19) rounds.push({ lượt: i + 1, ...(await measure()) });
  }
  report.rounds = rounds; const first = rounds[1], last = rounds.at(-1);
  check("20 lượt không tăng RAM", last.heapMB - first.heapMB < 3 && last.tabMB - first.tabMB < 40, rounds.map((r) => `${r.lượt}: ${r.tabMB} MB, heap ${r.heapMB}`).join(" | "));
  check("Không rò phần tử, sự kiện, lưới, ảnh", last.nodes - first.nodes < 60 && last.listeners === first.listeners && rounds.every((r) => r.geometries <= r.alive) && last.alive <= first.alive + 2 && last.textures === first.textures && last.programs === first.programs, JSON.stringify([first, last]));
}

const button = (text) => page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)).click(), text);
/** Để máy lái chạy nhanh gấp 8 tới khi bảng kết quả hiện ra. */
const toResults = async (limit = 80000) => { await page.evaluate(() => { window.__race.pilot(); window.__race.speed = 8; }); await page.waitForFunction(() => window.__race.state().screen === "results", { timeout: limit }); await page.evaluate(() => { window.__race.speed = 1; }); };

async function rivals() {
  const mixed = process.argv[4] === "tron";
  await press("ArrowDown", "ArrowDown", "Enter");
  for (let i = 0; i < 3 && (await drive()).car !== car; i += 1) await press("ArrowRight");
  await wait(500); await press("ArrowUp"); const about = await focused(); await press(...(mixed ? ["ArrowRight"] : ["ArrowRight", "ArrowRight"]), "ArrowUp"); const level = await focused();
  await press("ArrowRight"); const harder = await focused(); await shot(`ai-chon-${car}`);
  check("Chọn đối thủ và độ khó bằng mũi tên", about.startsWith("Đối thủ") && level.startsWith("Độ khóDễ") && harder.startsWith("Độ khóVừa"), `${about} | ${level} | ${harder}`);
  await press("ArrowDown", "ArrowDown", "Enter"); await wait(600);
  let s = await race(); check("Vào đua: 6 xe, người chơi cuối hàng", s.mode === "race" && s.race.cars.length === 6 && s.race.cars.at(-1).you, s.race?.cars.map((c) => `${c.name}/${c.car}`).join(", "));
  check("Đúng loại xe đối thủ", mixed ? new Set(s.race.cars.map((c) => c.car)).size === 3 : s.race.cars.every((c) => c.car === car));
  await wait(900); await shot(`ai-xuat-phat-${car}`);
  await running(); await page.evaluate(() => window.__race.pilot()); await wait(4500); await shot(`ai-bam-duoi-${car}`);
  const hud = await page.evaluate(() => ({ text: document.querySelector("#standing").innerText.replace(/\n+/g, " | "), s: window.__race.state() }));
  const mine = hud.s.race.cars.find((c) => c.you); await wait(150); report.hud = hud.text;
  check("HUD có hạng, vòng, xe trước", new RegExp(`^${mine.place}\\D`).test(hud.text) && hud.text.includes("Vòng 1/3") && (mine.place === 1 || hud.text.includes(`Trước: ${hud.s.race.cars[mine.place - 2].name}`)), hud.text);
  await wait(6000); await shot(`ai-giua-cua-${car}`);
  await press("Escape"); s = await race(); await wait(500); const still = await race(); check("Tạm dừng: mọi xe đứng", s.screen === "pause" && s.race.clock === still.race.clock); await press("Escape");
  await press("KeyR"); await wait(300); s = await race(); check("R đưa xe về checkpoint, cuộc đua chạy tiếp", s.events.some((e) => e.kind === "return") && s.running);
  // Theo dõi từng xe tới khi hiện kết quả: hạng phải khớp quãng đường, không xe nào đứng lâu.
  await page.evaluate(() => { const w = window.__watch = { wrong: 0, seen: 0, still: {}, worst: 0 }; w.timer = setInterval(() => { const { race: r } = window.__race.state(); if (!r) return; w.seen += 1;
    const live = r.cars.filter((c) => c.finish === null); if (live.some((c, i) => i && c.progress > live[i - 1].progress + 0.01) || r.cars.some((c, i) => c.place !== i + 1)) w.wrong += 1;
    for (const c of live) { const was = w.still[c.name]; if (!was || Math.hypot(was.x - c.x, was.z - c.z) > 2) w.still[c.name] = { x: c.x, z: c.z, at: r.clock }; else w.worst = Math.max(w.worst, r.clock - was.at); } }, 50); });
  await toResults(); await wait(500); await shot(`ai-ket-qua-${car}`);
  const watch = await page.evaluate(() => ({ wrong: window.__watch.wrong, seen: window.__watch.seen, worst: +window.__watch.worst.toFixed(1) })); check("Hạng luôn khớp vị trí thật", watch.wrong === 0 && watch.seen > 100, `${watch.seen} lần xem`); check("Không xe nào kẹt quá 10 giây", watch.worst < 10, `lâu nhất ${watch.worst} giây`);
  await page.evaluate(() => { window.__race.speed = 8; }); await page.waitForFunction(() => window.__race.state().race.done, { timeout: 40000 }); await page.evaluate(() => { window.__race.speed = 1; clearInterval(window.__watch.timer); }); await wait(400);
  s = await race(); const table = await page.$$eval("#results tbody tr, .menu tbody tr", (rows) => rows.filter((r) => r.offsetParent).map((r) => r.innerText.replace(/\s+/g, " "))); report.table = table; await shot(`ai-ket-qua-du-${car}`);
  const sorted = [...s.race.cars].sort((a, b) => a.finish + a.fine - b.finish - b.fine);
  check("Mọi xe về đích, bảng kết quả đủ và đúng thứ tự", s.race.done && table.length === 6 && sorted.every((c, i) => table[i].startsWith(`${i + 1} ${c.name}`)) && !table.some((t) => t.includes("đang chạy")), table.join(" | "));
  const before = s.race.bodies; await button("Đua lại"); await wait(700); s = await race(); check("Đua lại: cuộc mới, vẫn 6 xe, không sót xe cũ", s.screen === null && !s.running && s.race.clock === 0 && s.race.bodies === before && s.race.cars.length === 6, `${s.race.bodies} khối`); report.bodies = s.race.bodies;
  await press("Escape", "ArrowUp", "Enter"); await wait(300); s = await race(); check("Về menu, hết cuộc đua", s.screen === "main" && s.race === null); await shot(`ai-ve-menu-${car}`);
}

/** Mười lần cùng một cách xếp xe, tải lại trang ở giữa. Vật lý chạy đúng số bước cố định mỗi khung nên không phụ thuộc tốc độ máy. */
async function bump() {
  const seed = Number(process.argv[4] ?? 5), rounds = Number(process.argv[5] ?? 10); report.runs = [];
  for (let i = 0; i < rounds; i += 1) {
    if (i === Math.ceil(rounds / 2)) await open(); // nửa sau chạy trên trang mới tải
    else if (i) { await press("Escape", "ArrowUp", "Enter"); await wait(300); }
    await page.evaluate((probe, plan, n) => {
      const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code })), { out, step } = new Function(`return (${probe})`)()(plan, (go, stop) => { key(go ? "keydown" : "keyup", "KeyW"); key(stop ? "keydown" : "keyup", "KeyS"); });
      const { __race: r } = window; r.seed = n; r.lockstep = true; r.speed = 3; window.__bump = out; out.sparks = 0; r.onStep = (race) => { step(race); out.sparks = Math.max(out.sparks, window.__drive.state().particles); };
      r.choose("easy", false);
    }, bumpProbe.toString(), PLAN, seed);
    await press("ArrowDown", "ArrowDown", "Enter", "Enter"); await page.keyboard.down("KeyW");
    if (i === 0) { await page.waitForFunction(() => window.__bump.first !== null, { timeout: 15000, polling: "raf" }); await shot("ai-va-xe"); }
    await page.waitForFunction(() => window.__bump.done, { timeout: 40000 }); await page.keyboard.up("KeyW");
    const out = await page.evaluate(() => window.__bump), wrong = judgeBump(out); if (out.sparks <= 3) wrong.push("không có tia lửa");
    report.runs.push(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, typeof v === "number" ? +v.toFixed(2) : v]))); check(`Lần ${i + 1}`, wrong.length === 0, wrong.join(", "));
  }
  check("Mọi lần ra cùng một kết quả", new Set(report.runs.map((r) => r.hash)).size === 1, `${new Set(report.runs.map((r) => r.hash)).size} kết quả khác nhau`);
}

async function rivalMemory() {
  await page.evaluate(() => window.__race.choose("easy", true));
  await press("ArrowDown", "ArrowDown", "Enter", "Enter"); const rounds = [];
  for (let i = 0; i < 10; i += 1) {
    await running(); await page.evaluate(() => { window.__race.pilot(); window.__race.speed = 12; }); await wait(5500); await page.evaluate(() => { window.__race.speed = 1; });
    if ([1, 3, 5, 7, 9].includes(i)) rounds.push({ lượt: i + 1, ...(await measure()), bodies: (await race()).race.bodies });
    await press("Escape", "ArrowDown", "Enter"); await wait(150);
  }
  report.rounds = rounds; const first = rounds[1], last = rounds.at(-1);
  check("10 cuộc đua liên tiếp không tăng RAM", last.heapMB - first.heapMB < 3 && last.tabMB - first.tabMB < 40, rounds.map((r) => `${r.lượt}: ${r.tabMB} MB, heap ${r.heapMB}`).join(" | "));
  // Tiếng đang phát giữ một sự kiện `onended` nên số này nhấp nhô 188 đến 191; rò 1 sự kiện mỗi cuộc thì 6 cuộc đã quá mức 3.
  check("Không rò khối vật lý, phần tử, lưới", rounds.every((r) => r.bodies === first.bodies && r.geometries <= r.alive) && last.nodes - first.nodes < 60 && last.listeners <= first.listeners + 3 && last.textures === first.textures && last.programs === first.programs, JSON.stringify([first, last]));
}

/** Khung hình chậm nhất ngay sau mỗi lần đổi xe, lần đầu trong phiên. Đối chứng: đứng yên không đổi gì. */
async function swaps() {
  const sample = (keys) => page.evaluate((codes) => new Promise((done) => {
    const { frames } = window.__drive; frames.start();
    setTimeout(() => codes.forEach((code) => code === "Enter" ? document.activeElement.click() : (document.activeElement ?? window).dispatchEvent(new KeyboardEvent("keydown", { code, key: code, bubbles: true, cancelable: true }))), 200);
    setTimeout(() => { const rows = frames.stop().sort((a, b) => b[0] - a[0]); done({ car: window.__drive.state().car, mode: window.__race.state().mode, ms: +rows[0][0].toFixed(1), parts: rows[0].slice(1).map((v) => +v.toFixed(1)) }); }, 900);
  }), keys);
  report.swaps = {};
  const note = async (name, keys, car, mode) => { const r = await sample(keys); if ((car && r.car !== car) || (mode && r.mode !== mode)) problems.push(`${name}: không đổi được, đang là ${r.car}, ${r.mode}`); report.swaps[name] = `${r.ms} ms, từng phần ${r.parts.join(" ")}`; return r.ms; };
  await note("đứng yên ở menu", []); await press("Enter"); await note("đứng yên ở màn chọn xe", []);
  const worst = [];
  const steps = [["sang sedan lần đầu", "sedan"], ["sang SUV lần đầu", "suv"], ["về thể thao", "sport"], ["sang sedan lần hai", "sedan"]];
  for (const [name, car] of steps) worst.push(await note(`chọn xe: ${name}`, ["ArrowRight"], car));
  worst.push(await note("vào đua", ["Enter"], "sedan", "trial")); await running();
  await page.goto(`${URL}?vao=tu-do`, { waitUntil: "load" }); await page.waitForFunction(() => document.querySelector("#loading.done"), { timeout: 30000 }); await wait(1000); await press("KeyO", "KeyO"); await wait(500); // mở loa, như phím đầu tiên trong menu
  await note("tự do: đứng yên", []);
  for (const [name, car] of steps) worst.push(await note(`tự do, phím V: ${name}`, ["KeyV"], car, "free"));
  check("Đổi xe và vào đua không khựng (dưới 34 ms)", Math.max(...worst) < 34, `${worst.join(", ")} ms`);
}

/** Nút Đo hiệu năng: Esc dừng được, đo trọn 60 giây ra bảng, cài đặt không đổi, khung cố tình làm khựng phải bị tính là do game. */
async function benchmark() {
  const click = (text) => page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)).click(), text);
  const saved = () => page.evaluate(() => localStorage.getItem("hanoi-racing.settings.1"));
  await click("Cài đặt"); await wait(200); await shot("cai-dat-do"); const before = await saved();
  await click("Đo hiệu năng"); await running(); await wait(1500); let s = await race();
  check("Bấm Đo thì vào đua 6 xe", s.mode === "race" && s.race?.cars.length === 6, `${s.mode}, ${s.race?.cars.length} xe`);
  await press("Escape"); s = await race(); check("Esc dừng đo, về menu", s.screen === "main" && s.mode === "menu" && !s.race, `${s.screen}, ${s.mode}`);
  await click("Cài đặt"); await wait(200); await click("Đo hiệu năng"); await running(); await wait(20000); await shot("dang-do");
  // Ba lần, mỗi lần bắt vòng lặp game làm thêm 60 ms việc: phải bị tính là do game.
  await page.evaluate(() => { const { state } = window.__drive, { frames } = window.__drive, time = frames.time.bind(frames); let left = 3, next = 0; void state;
    frames.time = (part, work) => { time(part, work); if (part === "render" && left && performance.now() > next) { const until = performance.now() + 60; while (performance.now() < until); left -= 1; next = performance.now() + 2000; } if (!left) delete frames.time; }; });
  await page.waitForFunction(() => window.__race.state().screen === "bench", { timeout: 70000 }); await wait(300); await shot("ket-qua-do");
  report.table = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("section[data-screen=bench] tr")].map((r) => [r.children[0].textContent, r.children[1].textContent])));
  report.note = await page.$eval("section[data-screen=bench] .note", (el) => el.textContent);
  const blamed = Number(/: (\d+) do game/.exec(report.table["Khung khựng"] ?? "")?.[1] ?? 0), seconds = Number(/(\d+) giây/.exec(report.table["Mức đồ họa"] ?? "")?.[1] ?? 0);
  check("Đo đủ 60 giây", Math.abs(seconds - 60) <= 1, `${seconds} giây`); check("Ba khung cố tình làm khựng bị tính là do game", blamed >= 3, report.table["Khung khựng"]);
  check("Đo được GPU", / ms$/.test(report.table["Mỗi khung"]), report.table["Mỗi khung"]); check("Cài đặt đã lưu không đổi", before === await saved(), String(before));
  await press("Escape"); check("Esc từ kết quả về Cài đặt", (await race()).screen === "settings"); await press("Escape"); check("Esc nữa về menu chính", (await race()).screen === "main");
}

mkdirSync(OUT, { recursive: true });
try {
  server = await preview({ preview: { port: PORT, strictPort: true }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" });
  ({ browser, page } = await openChrome("fullscreen", { protocolTimeout: 120000 }));
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`requestfailed: ${r.url()}`));
  await open();
  report.gpu = (await page.evaluate(() => window.__smoke.gpu)).vendor;
  await { menu: menus, dua: laps, luat: rules, ram: memory, doixe: swaps, ai: rivals, ramai: rivalMemory, vaxe: bump, do: benchmark }[part]();
} catch (error) { problems.push(`dừng giữa chừng: ${error.message}`); await page?.screenshot({ path: `${OUT}/loi.png` }).catch(() => undefined); } finally {
  report.problems = [...new Set(problems)];
  writeFileSync(`${OUT}/${part}${part === "dua" || part === "ai" ? `-${car}` : ""}.json`, JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
  await browser?.close(); await server?.close();
}
if (problems.length) process.exitCode = 1;
