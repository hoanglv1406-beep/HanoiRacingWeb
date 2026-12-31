// Tải các bản ghi gốc CC0 của BigSoundBank vào data/raw/audio (không đưa vào git). Dựng tiếng game: tools/audio/build.py.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

/** Mã bản ghi và dùng để làm gì. Trang gốc: https://bigsoundbank.com/s<mã>.html */
const SOUNDS = { 3030: "phố xa", 1068: "chim sẻ", 3575: "chim trong phố", 3187: "côn trùng gần", 1470: "côn trùng xa", 1290: "mưa trên vũng nước", 1293: "mưa trên nóc xe", "0021": "vỗ tay 600 người", "0237": "hò reo", "0236": "hò reo", 2371: "lốp rít", "0500": "lốp rít nhiều lần", 1778: "thanh thép rơi", "0971": "đóng cửa xe" }, OUT = "data/raw/audio";
mkdirSync(OUT, { recursive: true });
for (const [id, use] of Object.entries(SOUNDS)) {
  const file = `${OUT}/${id.padStart(4, "0")}.mp3`; if (existsSync(file)) continue;
  const answer = await fetch(`https://bigsoundbank.com/UPLOAD/mp3/${id.padStart(4, "0")}.mp3`, { headers: { "user-agent": "Mozilla/5.0" } });
  if (!answer.ok) throw new Error(`${id}: HTTP ${answer.status}`);
  const data = Buffer.from(await answer.arrayBuffer()); writeFileSync(file, data); console.log(id, use, (data.length / 1e6).toFixed(1), "MB");
}
