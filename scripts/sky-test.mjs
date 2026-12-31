// Nghiệm thu bốn kiểu trời (khoảng 1 phút), cần `npx vite build`: đổi trời trong menu 12 lần xem có rò bộ nhớ, chỉ tải ảnh trời khi chọn,
// vào đua ngay lúc trời đang tải, đường ướt bám kém, kỷ lục khô và ướt cất riêng. Dùng: node scripts/sky-test.mjs
import { preview } from "vite";
import { openChrome } from "./browser.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms)), problems = [], fetched = []; let server, browser, ok = true;
const check = (pass, text) => { ok &&= pass; console.log(pass ? "ĐẠT " : "HỎNG", text); };
try {
  server = await preview({ preview: { port: 5193 }, build: { outDir: process.env.DIST ?? "dist" }, logLevel: "warn" });
  let page; ({ browser, page } = await openChrome());
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) problems.push(m.text()); }); page.on("pageerror", (e) => problems.push(e.message));
  let total = 0; page.on("response", async (r) => { if (r.url().includes("/look/sky")) fetched.push(r.url().split("/").pop()); });
  const cdp = await page.createCDPSession(); await cdp.send("Network.enable"); cdp.on("Network.loadingFinished", (e) => { total += e.encodedDataLength; });
  await page.goto("http://localhost:5193/"); await page.waitForSelector("#loading.done", { timeout: 60000 });
  const first = total / 1e6; check(first < 80, `tải lần đầu ${first.toFixed(1)} MB (giới hạn 80)`); check(fetched.join() === "sky.webp", `mở game chỉ tải ảnh trời đang chọn: ${fetched.join(", ")}`);
  const heap = async () => { await cdp.send("HeapProfiler.collectGarbage"); await wait(250); const { usedSize } = await cdp.send("Runtime.getHeapUsage"), s = await page.evaluate(() => window.__race.state()); return { mb: usedSize / 1e6, textures: s.textures, geometries: s.geometries, programs: s.programs }; };
  const turn = async (id) => { await page.evaluate((id) => window.__race.sky(id), id); await wait(350); };
  // Một vòng đủ bốn kiểu cho mọi thứ dùng tới lần đầu, rồi mới lấy mốc.
  for (const id of ["hoanghon", "dem", "mua", "trua"]) await turn(id);
  await wait(20000); // camera menu quay hết một vòng, ô phố nào cũng đã lên GPU
  const before = await heap(); for (let i = 0; i < 12; i += 1) await turn(["hoanghon", "dem", "mua", "trua"][i % 4]); const after = await heap();
  console.log("trước", JSON.stringify(before), "sau", JSON.stringify(after));
  check(after.mb - before.mb < 3, `đổi trời 12 lần: bộ nhớ JS ${before.mb.toFixed(1)} -> ${after.mb.toFixed(1)} MB`);
  check(after.textures === before.textures && after.geometries === before.geometries && after.programs === before.programs, `ảnh, lưới, shader trên GPU không tăng (${after.textures}, ${after.geometries}, ${after.programs})`);
  // Chọn bằng chính nút trong menu rồi bấm vào đua ngay, không chờ tải.
  const press = (text) => page.evaluate((t) => [...document.querySelectorAll(".menu button")].find((el) => el.offsetParent && el.textContent.startsWith(t)).click(), text);
  const race = async (skyPresses) => {
    await press("Tính giờ"); await wait(200); for (let i = 0; i < skyPresses; i += 1) await press("Trời"); await press("Vào đua"); await page.waitForFunction(() => window.__race.state().mode === "trial" && window.__race.state().running, { timeout: 15000 });
    await page.evaluate(() => { window.__race.speed = 5; window.__drive.autopilot(true); window.__race.allowPilotRecord(); });
    await page.waitForFunction(() => window.__race.state().events.some((e) => e.kind === "lap"), { timeout: 60000 });
    const s = await page.evaluate(() => { window.__race.speed = 1; const s = window.__race.state(); return { best: s.best, lap: s.events.find((e) => e.kind === "lap"), sky: JSON.parse(localStorage.getItem("hanoi-racing.settings.1")).sky }; }); await page.keyboard.press("Escape"); await wait(250); await press("Về menu"); await wait(300); return s;
  };
  const wet = await race(3), dry = await race(1), keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("record")).sort());
  check(wet.sky === "mua" && dry.sky === "trua", `menu đổi đúng kiểu trời và nhớ lại (${wet.sky}, ${dry.sky})`);
  check(wet.best > dry.best * 1.03, `máy lái: vòng ướt ${wet.best?.toFixed(1)} giây, vòng khô ${dry.best?.toFixed(1)} giây`);
  check(keys.join() === "hanoi-racing.record.sport.1,hanoi-racing.record.sport.uot.1", `kỷ lục cất riêng: ${keys.join(", ")}`);
  // Mất mạng lúc đang tải ảnh trời: phải quay về trời cũ và vẫn vào đua được.
  await page.reload(); await page.waitForSelector("#loading.done", { timeout: 60000 }); const clean = problems.length;
  await page.setRequestInterception(true); page.on("request", (r) => (r.url().includes("sky-") ? r.abort() : r.continue()));
  await press("Tính giờ"); await wait(200); await press("Trời"); await press("Vào đua"); const went = await page.waitForFunction(() => window.__race.state().mode === "trial", { timeout: 8000 }).then(() => true, () => false);
  const kept = await page.evaluate(() => [JSON.parse(localStorage.getItem("hanoi-racing.settings.1")).sky, [...document.querySelectorAll(".choice")].find((el) => el.textContent.startsWith("Trời")).textContent]);
  check(went && kept[0] === "trua" && kept[1].includes("Trưa nắng"), `mất mạng khi đổi trời: vẫn vào đua, giữ trời cũ (${kept.join(" / ")})`); problems.length = clean;
  check(problems.length === 0, `lỗi console: ${problems.length} ${problems.slice(0, 3).join(" | ")}`); console.log(ok ? "ĐẠT TẤT CẢ" : "CÓ MỤC HỎNG");
} finally { await browser?.close(); await server?.close(); }
process.exit(ok ? 0 : 1);
