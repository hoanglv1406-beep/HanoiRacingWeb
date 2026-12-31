// Nghiệm thu giao diện GĐ5, cần `npx vite build` trước. Mỗi phần dưới 1 phút.
//   node scripts/gd5-giao-dien.mjs lan-dau   màn hình tải, tự chọn mức đồ họa, học lái, đổi phím, mất tiêu điểm; chụp ảnh
//   node scripts/gd5-giao-dien.mjs loi       mất mạng, mất WebGL, lỗi giữa chừng: phải có lời báo tiếng Việt
//   node scripts/gd5-giao-dien.mjs co-chu [rộngxcao]   mọi màn hình ở 1366x768 và 1920x1080: không tràn, chữ nhỏ nhất
import { mkdirSync } from "node:fs";
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const part = process.argv[2] ?? "lan-dau", PORT = { "lan-dau": 5241, loi: 5242, "co-chu": 5243 }[part], URL = `http://localhost:${PORT}/`, OUT = "artifacts/gd4/truoc-sau", problems = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true }); let bad = 0; const check = (name, ok, detail = "") => { if (!ok) bad += 1; console.log(ok ? "đạt " : "HỎNG", name, detail); };
const server = await preview({ preview: { port: PORT, strictPort: true }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "error" }), { browser, page } = await openChrome("fullscreen", { first: true });
page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); if (m.text().includes("Đồ họa")) console.log(m.text()); }); page.on("pageerror", (e) => problems.push(e.message));
const shot = (name) => page.screenshot({ path: `${OUT}/5-${name}.jpg`, type: "jpeg", quality: 92 }), state = () => page.evaluate(() => window.__race.state()), drive = () => page.evaluate(() => window.__drive.state());
const text = (selector) => page.$eval(selector, (el) => (el.checkVisibility() ? el.textContent : "")).catch(() => ""), press = async (...keys) => { for (const key of keys) { await page.keyboard.press(key); await wait(110); } };
const loaded = () => page.waitForFunction(() => document.querySelector("#loading.done"), { timeout: 45000 }), click = (label, root = ".menu") => page.evaluate((t, r) => [...document.querySelectorAll(`${r} button`)].find((el) => el.checkVisibility() && el.textContent.startsWith(t)).click(), label, root);
try {
  if (part === "lan-dau") {
    await page.goto(URL, { waitUntil: "domcontentloaded" }); let caught = false; const values = [];
    for (let i = 0; i < 400 && !(await page.$("#loading.done")); i += 1) { const v = await page.$eval("#loading progress", (el) => el.value).catch(() => 0); if (v !== values.at(-1)) values.push(v); if (!caught && v > 0.4) { caught = true; await shot("man-hinh-tai"); } await wait(40); }
    await loaded(); await wait(500); check("Thanh tải nhích dần, không lùi", values.length > 6 && values.every((v, i) => !i || v >= values[i - 1]), `${values.length} nấc`);
    check("Lần đầu mở ra lời mời học lái", (await state()).screen === "welcome"); console.log("     ", await text(".menu [data-screen=welcome]")); await shot("moi-hoc-lai");
    const quality = await page.evaluate(() => JSON.parse(localStorage.getItem("hanoi-racing.settings.1")).quality); check("Đã tự chọn mức đồ họa", ["low", "medium", "high"].includes(quality), quality);
    await press("Enter"); await wait(1200); check("Vào bài học", (await text("#lesson b")).startsWith("1/4"), await text("#lesson")); await shot("huong-dan");
    await page.keyboard.down("KeyW"); await page.waitForFunction(() => document.querySelector("#lesson b").textContent.startsWith("2/4"), { timeout: 15000 });
    for (const key of ["KeyA", "KeyD", "KeyA", "KeyD"]) { await page.keyboard.down(key); await wait(key === "KeyA" ? 330 : 400); await page.keyboard.up(key); }
    check("Tăng tốc rồi lái thì qua bước", (await text("#lesson b")).startsWith("3/4"), await text("#lesson b"));
    await page.evaluate(() => window.__drive.placeOnLoop(120, 0, 45)); await wait(300); await page.keyboard.up("KeyW"); await page.keyboard.down("KeyS"); await page.waitForFunction(() => document.querySelector("#lesson b").textContent.startsWith("4/4"), { timeout: 9000 }); await page.keyboard.up("KeyS");
    await page.evaluate(() => window.__drive.placeOnLoop(120, 0, 62)); await page.keyboard.down("KeyW"); await wait(200); await page.keyboard.down("KeyD"); await wait(150); await page.keyboard.down("Space"); await wait(500); await shot("huong-dan-drift"); await wait(500); for (const k of ["Space", "KeyD", "KeyW"]) await page.keyboard.up(k); await wait(400);
    check("Drift bằng phanh tay thì xong bài", (await text("#lesson b")).startsWith("Xong"), await text("#lesson b")); await press("Enter"); await wait(200); check("Enter đóng bài học, vẫn đang chạy tự do", (await text("#lesson")) === "" && (await state()).mode === "free");
    // Mất tiêu điểm.
    await page.evaluate(() => window.dispatchEvent(new Event("blur"))); await wait(200); check("Mất tiêu điểm thì tạm dừng", (await state()).paused && (await state()).screen === "pause"); await press("Escape");
    // Đổi phím.
    await press("Escape"); await click("Bảng phím"); await wait(200); await shot("cai-dat-phim"); await press("Enter"); await press("KeyC");
    check("Báo trùng phím", (await text(".menu [data-screen=keys] .note")).includes("đang dùng cho \"Đổi camera\""), await text(".menu [data-screen=keys] .note")); await shot("cai-dat-phim-trung");
    await press("KeyC"); const cell = (command, i) => page.evaluate((c, n) => document.querySelectorAll(`[data-command=${c}]`)[n].textContent, command, i); check("Bấm lần nữa thì hai lệnh đổi phím", (await cell("throttle", 0)) === "C" && (await cell("camera", 0)) === "W");
    await press("Enter", "Enter"); check("Phím game giữ riêng thì từ chối", (await text(".menu [data-screen=keys] .note")).includes("dùng riêng")); await press("Escape"); check("Esc chỉ thôi gán, chưa rời bảng", (await state()).screen === "keys");
    await press("Escape", "Escape"); await wait(200); const before = (await drive()).camera; await press("KeyW"); check("Phím mới có tác dụng: W đổi camera", (await drive()).camera !== before);
    await page.evaluate(() => window.__drive.placeOnLoop(300)); await page.keyboard.down("KeyC"); await wait(1500); await page.keyboard.up("KeyC"); check("C thành ga", (await drive()).kmh > 15, `${(await drive()).kmh.toFixed(0)} km/h`);
    await page.reload(); await loaded(); await wait(300); check("Tải lại trang: vào thẳng menu, không mời lại", (await state()).screen === "main"); await click("Bảng phím"); check("Phím đã đổi còn nguyên", (await cell("throttle", 0)) === "C"); await click("Về mặc định"); check("Về mặc định", (await cell("throttle", 0)) === "W" && (await cell("camera", 0)) === "C");
    // Tay cầm giả lập.
    await click("Quay lại"); await page.evaluate(() => { window.__pad = { id: "giả lập", connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; navigator.getGamepads = () => [window.__pad]; });
    const tap = async (i) => { await page.evaluate((k) => { window.__pad.buttons[k] = { pressed: true, value: 1 }; }, i); await wait(120); await page.evaluate((k) => { window.__pad.buttons[k] = { pressed: false, value: 0 }; }, i); await wait(120); };
    await click("Bảng phím"); await page.evaluate(() => document.querySelectorAll("[data-command=camera]")[2].focus()); await tap(0); await tap(1); check("Tay cầm: báo trùng nút", (await text(".menu [data-screen=keys] .note")).includes("Trùng nút: B")); await tap(1); check("Tay cầm: đổi chỗ B và Y", (await cell("camera", 2)) === "B" && (await cell("reset", 2)) === "Y"); await click("Về mặc định"); await press("Escape"); await wait(200); await shot("menu");
    check("Không lỗi console", problems.length === 0, problems.join(" | "));
  } else if (part === "loi") {
    const trouble = async (name) => { await page.waitForSelector("#trouble", { timeout: 30000 }).catch(() => undefined); const said = await text("#trouble"); check(name, said.includes("Tải lại"), said); await shot(`loi-${name.replace(/\W+/g, "-").toLowerCase()}`); };
    await page.evaluateOnNewDocument(() => localStorage.setItem("hanoi-racing.first.1", "xong"));
    await page.setRequestInterception(true); let block = /roads\.json/; page.on("request", (r) => (block?.test(r.url()) ? r.abort() : r.continue()));
    await page.goto(URL); await trouble("mat file luc tai"); block = /tiles\//; await page.goto(URL); await trouble("mat o map"); block = /index-.*\.js/; await page.goto(URL); await wait(500); check("Mất mã game", (await text("#loading span")).includes("choi-game.bat"), await text("#loading span"));
    block = /sound\//; await page.goto(URL); await loaded(); check("Mất file tiếng thì vẫn chơi được", (await state()).screen === "main", (await state()).soundProblem); block = null;
    await page.goto(URL); await loaded(); await click("Chạy tự do"); await wait(200); await click("Lên đường"); await wait(800); await page.evaluate(() => document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()); await wait(600); await trouble("mat webgl"); check("Đang tạm dừng", (await state()).paused);
    await page.evaluateOnNewDocument(() => { HTMLCanvasElement.prototype.getContext = () => null; }); await page.goto(URL); await trouble("may khong co webgl");
  } else {
    await page.goto(URL); await loaded(); const session = await page.createCDPSession(), { windowId } = await session.send("Browser.getWindowForTarget");
    for (const [w, h] of (process.argv[3] ? [process.argv[3].split('x').map(Number)] : [[1366, 768], [1920, 1080]])) {
      await page.setViewport({ width: w, height: h }); await wait(400);
      const look = async (name) => { const r = await page.evaluate(() => { const menu = document.querySelector(".menu"), small = []; for (const el of document.querySelectorAll("body *")) { if (!el.checkVisibility({ opacityProperty: true }) || el.closest("#loading, #status, #tune") || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; const box = el.getBoundingClientRect(), size = parseFloat(getComputedStyle(el).fontSize); small.push([size, el.textContent.slice(0, 30), box.right > innerWidth + 1 || box.bottom > innerHeight + 1 || el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== "inline"]); } return { over: menu.checkVisibility() ? menu.scrollHeight - menu.clientHeight : 0, min: small.sort((a, b) => a[0] - b[0])[0], out: small.filter((s) => s[2]).map((s) => s[1]) }; }); check(`${w}x${h} ${name}`, r.over <= 2 && r.min[0] >= 14 && !r.out.length, `chữ nhỏ nhất ${r.min[0]} px (${r.min[1]}), tràn dọc ${r.over} px${r.out.length ? `, tràn: ${r.out.join("; ")}` : ""}`); await page.screenshot({ path: `artifacts/gd5/co-chu/${w}-${name}.jpg`, type: "jpeg", quality: 85 }); };
      mkdirSync("artifacts/gd5/co-chu", { recursive: true });
      if (await page.evaluate(() => window.__race.state().screen === "welcome")) { await look("moi"); await click("Bỏ qua"); await wait(200); }
      await look("menu"); await click("Cài đặt"); await wait(150); await look("cai-dat"); await click("Quay lại"); await click("Bảng phím"); await wait(150); await look("phim"); await click("Quay lại");
      await click("Đua với AI"); await wait(200); await look("chon-xe"); await click("Vào đua"); await wait(6500); await look("dua"); await press("Escape"); await wait(200); await look("tam-dung"); await click("Về menu"); await wait(300);
      await click("Tính giờ"); await wait(200); await click("Vào đua"); await wait(4500); await look("tinh-gio"); await press("Escape"); await click("Về menu"); await wait(300); await click("Học lái"); await wait(1200); await look("bai-hoc"); await press("Escape"); await click("Về menu"); await wait(300);
    }
    void windowId; check("Không lỗi console", problems.length === 0, problems.join(" | "));
  }
} catch (error) { bad += 1; console.log("HỎNG", error.message, problems.join(" | ")); await page.screenshot({ path: "artifacts/gd5/hong.png" }).catch(() => undefined); } finally { await browser.close(); await server.close(); }
process.exit(bad ? 1 : 0);
