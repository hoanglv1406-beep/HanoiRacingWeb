// Nghiệm thu AI: 10 cuộc đua 3 vòng, 6 xe cho mỗi độ khó, không cần trình duyệt. Dùng: node scripts/races.mjs [số cuộc mỗi độ khó] [số tiến trình]
import { spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
const each = Number(process.argv[2] ?? 10), workers = Number(process.argv[3] ?? 5), levels = ["easy", "normal", "hard"], names = { easy: "Dễ", normal: "Vừa", hard: "Khó" };
const jobs = Array.from({ length: each }, (_, n) => levels.map((l) => `${l}:${n}`)).flat(), folder = "artifacts/gd3/dua", began = Date.now();
rmSync(folder, { recursive: true, force: true });
const codes = await Promise.all(Array.from({ length: workers }, (_, w) => new Promise((done) => {
  const mine = jobs.filter((_, i) => i % workers === w); if (mine.length === 0) return done(0);
  let out = ""; const child = spawn(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/races.test.ts"], { env: { ...process.env, RACES: mine.join() } });
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  child.on("exit", (code) => { if (code) console.log(out.split("\n").filter((l) => /AssertionError|FAIL|Error:/.test(l)).join("\n")); done(code ?? 1); });
})));
const reports = jobs.flatMap((j) => { try { return [JSON.parse(readFileSync(`${folder}/${j.replace(":", "-")}.json`, "utf8"))]; } catch { return []; } });
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1), f = (v, d = 1) => v.toFixed(d), summary = {};
for (const level of levels) {
  const mine = reports.filter((r) => r.level === level), cars = mine.flatMap((r) => r.cars), flying = cars.flatMap((c) => c.laps.slice(1));
  const byCar = Object.fromEntries(["sport", "sedan", "suv"].map((id) => [id, f(mean(cars.filter((c) => c.car === id).flatMap((c) => c.laps)), 1)]));
  summary[level] = { cuộc: mine.length, xe: cars.length, vềĐích: cars.filter((c) => c.finish !== null).length, vòngTB: f(mean(cars.flatMap((c) => c.laps))), vòngTBkhôngKểVòng1: f(mean(flying)), theoXe: byCar, tổngXeThắngTB: f(mean(mine.map((r) => Math.min(...r.cars.map((c) => c.finish ?? 999))))),
    đứngLâuNhất: f(Math.max(...cars.map((c) => c.still))), hạngSai: mine.reduce((a, r) => a + r.wrongRank, 0), lượtKiểm: mine.reduce((a, r) => a + r.checks, 0), thứTựĐíchĐúng: mine.every((r) => r.finishOrderOk), đặtLạiMỗiXe: f(mean(cars.map((c) => c.resets)), 2), chạmRàoMỗiXe: f(mean(cars.map((c) => c.walls)), 1), vaXeMỗiCuộc: f(mean(mine.map((r) => r.cars.reduce((a, c) => a + c.hits, 0) / 2)), 1), đổiHạngMỗiCuộc: f(mean(mine.map((r) => r.passes)), 1), dínhLâuNhất: f(Math.max(...mine.map((r) => r.longestContact)), 2), nhấcCaoNhất: f(Math.max(...mine.map((r) => r.lift)), 2) };
  console.log(`\n${names[level]}:`, summary[level]);
}
writeFileSync("artifacts/gd3/dua-tong-ket.json", JSON.stringify(summary, null, 1));
const ok = codes.every((c) => c === 0) && reports.length === jobs.length;
console.log(`\n${ok ? "ĐẠT" : "CHƯA ĐẠT"}: ${reports.length}/${jobs.length} cuộc, ${f((Date.now() - began) / 1000, 0)} giây`); process.exit(ok ? 0 : 1);
