// Đo bàn trộn âm thanh bằng số (30 giây), cần `npx vite build` trước. Không thay được tai người: nghe ở /nghe-thu.html.
import { mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { preview } from "vite";

const OUT = "artifacts/gd5/am-thanh"; mkdirSync(OUT, { recursive: true });
const server = await preview({ preview: { port: 4179, strictPort: true, host: "127.0.0.1" }, logLevel: "error" }), errors = [];
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio"] });
let bad = 0; const check = (name, ok, detail) => { if (!ok) bad += 1; console.log(ok ? "đạt " : "LỖI ", name, detail); };
try {
  const page = await browser.newPage(); await page.setViewport({ width: 1366, height: 768 });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); }); page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("http://127.0.0.1:4179/nghe-thu.html"); await page.waitForFunction(() => window.__mix, { timeout: 20000 });
  await page.screenshot({ path: `${OUT}/trang-nghe-thu.png` });
  const result = await page.evaluate(async () => {
    const { render, measure, run, pack, still, sounds } = window.__mix, out = {}, wav = {};
    /** Độ sáng của tiếng: tần số trọng tâm, tính bằng số lần đổi dấu. */
    const bright = (b) => { const x = b.getChannelData(0); let n = 0; for (let i = 1; i < x.length; i += 1) if (x[i] * x[i - 1] < 0) n += 1; return Math.round(n / 2 / b.duration); };
    const go = async (name, seconds, step, keep = false) => { const b = await render(sounds, seconds, step); out[name] = { ...measure(b), bright: bright(b) }; if (keep) wav[name] = Array.from(b.getChannelData(0), (v) => Math.round(v * 32767)); return b; };
    const own = (id, more, scene = {}) => { const s = still(id); Object.assign(s.own, more); return { ...s, ...scene }; };
    for (const id of ["sport", "sedan", "suv"]) await go(`chay ${id}`, 12, (t) => own(id, run(id, t)), true);
    await go("6 xe", 11, (t) => own("sport", run("sport", t), { others: pack(t) }), true);
    await go("6 xe mua", 8, (t) => own("sport", { ...run("sport", t), wheels: Array(4).fill({ contact: true, scrub: 14 }) }, { others: pack(t), sky: "mua", crowd: { x: 8, y: 1, z: 0 } }));
    await go("6 xe va lien tuc", 6, (t, m) => { if (Math.round(t * 60) % 12 === 0) m.hit({ kind: "wall", force: 9 }); return own("suv", run("suv", t), { others: pack(t) }); });
    await go("ngoai xe", 3, () => own("sedan", { rpm: 3500, load: 1, kmh: 80, gear: 3 })); await go("trong xe", 3, () => own("sedan", { rpm: 3500, load: 1, kmh: 80, gear: 3 }, { inside: true }));
    await go("dap ga", 3, () => own("sport", { rpm: 4000, load: 1 })); await go("nha ga", 3, () => own("sport", { rpm: 4000, load: 0 }));
    for (const sky of ["trua", "hoanghon", "dem", "mua"]) await go(`nen ${sky}`, 6, () => own("sedan", {}, { sky, mode: "fly" }));
    // Xe đối thủ ở bên phải (tai nhìn về +z thì phải là -x) phải to hơn ở kênh phải.
    const side = await render(sounds, 2, () => ({ ...still("sedan"), others: [{ key: window, id: "sport", rpm: 5000, load: 1, position: { x: -8, y: 1, z: 0 }, velocity: { x: 0, y: 0, z: 0 } }] })), power = (c) => { let s = 0; for (const v of side.getChannelData(c)) s += v * v; return s; };
    out.phai = power(1) / power(0);
    return { out, wav };
  });
  const { out, wav } = result;
  for (const [name, x] of Object.entries(wav)) { const data = Buffer.from(new Int16Array(x).buffer), head = Buffer.alloc(44); head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(44100, 24); head.writeUInt32LE(88200, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40); writeFileSync(`${OUT}/${name}.wav`, Buffer.concat([head, data])); }
  for (const [name, m] of Object.entries(out)) { if (name === "phai") continue; check(name.padEnd(18), m.clipped === 0 && m.clicks === 0, `đỉnh ${m.peak.toFixed(2)}, độ to ${(20 * Math.log10(m.rms)).toFixed(1)} dB, độ sáng ${m.bright} Hz, tách ${m.clicks}, chạm trần ${m.clipped}`); }
  check("trong xe đục hơn", out["trong xe"].bright < out["ngoai xe"].bright * 0.75, `${out["trong xe"].bright} so với ${out["ngoai xe"].bright} Hz`);
  check("nhả ga nhỏ hơn", out["nha ga"].rms < out["dap ga"].rms * 0.7, `${(20 * Math.log10(out["nha ga"].rms / out["dap ga"].rms)).toFixed(1)} dB`);
  check("ba xe khác tiếng", new Set(["sport", "sedan", "suv"].map((id) => out[`chay ${id}`].bright)).size === 3, ["sport", "sedan", "suv"].map((id) => `${id} ${out[`chay ${id}`].bright}`).join(", "));
  check("xe bên phải kêu bên phải", out.phai > 1.5, `phải gấp ${out.phai.toFixed(1)} lần trái`);
  console.log("độ to từng nửa giây, thể thao:", out["chay sport"].loud.join(" "));
  check("không lỗi console", errors.length === 0, errors.join(" | "));
} finally { await browser.close(); await server.close(); }
process.exit(bad ? 1 : 0);
