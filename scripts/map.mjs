// Dựng lại toàn bộ map: tải dữ liệu còn thiếu, dựng, nén, giải nén, kiểm tra.
// Cần .venv: python -m venv .venv && .venv/Scripts/pip install -r tools/map/requirements.txt
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const python = [".venv/Scripts/python.exe", ".venv/bin/python"].find((path) => existsSync(path));
if (!python) throw new Error("Chưa có .venv, xem dòng đầu scripts/map.mjs");
const steps = [
  [python, "-X", "utf8", "tools/map/fetch.py"],
  [python, "-X", "utf8", "tools/map/build.py"],
  [python, "-X", "utf8", "tools/map/houses.py"], // cần race_loop.json có sẵn trong repo để biết nhà nào sát tuyến
  [process.execPath, "scripts/compress-map.mjs"],
  [process.execPath, "scripts/decode-map.mjs"],
  [python, "-X", "utf8", "tools/map/monuments.py"], // cần mặt đất đã giải nén
  [process.execPath, "scripts/compress-map.mjs", "congtrinh"],
  [process.execPath, "scripts/decode-map.mjs"],
  [python, "-X", "utf8", "tools/map/verify.py"],
  [python, "-X", "utf8", "tools/map/race_loop.py"],
  [python, "-X", "utf8", "tools/map/colliders.py"],
  [python, "-X", "utf8", "tools/map/dress.py"],
  [python, "-X", "utf8", "tools/map/street.py"], // cần vị trí cửa hàng của houses.py và cây, đèn của dress.py
  [python, "-X", "utf8", "tools/map/lamps.py"], // đèn bù cho đoạn đua còn tối
  [python, "-X", "utf8", "tools/map/minimap.py"],
  [python, "-X", "utf8", "tools/map/flicker.py", "60"],
];
for (const [command, ...args] of steps) {
  const { status } = spawnSync(command, args, { stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
}
