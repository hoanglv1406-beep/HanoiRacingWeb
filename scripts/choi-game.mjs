// choi-game.bat gọi file này: dựng bản chơi nếu chưa có hoặc đã cũ, mở máy chủ, mở trình duyệt. Đóng cửa sổ là tắt hết.
// Biến môi trường cho bài thử: GAME_PORT đổi cổng, GAME_BROWSER="" không mở trình duyệt.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { build, preview } from "vite";

const HOME = Number(process.env.GAME_PORT ?? 4180), HOST = "127.0.0.1", say = (text) => console.log(text);
/** Lúc sửa gần nhất của một file hay cả thư mục. */
const newest = (path) => { const info = statSync(path); return info.isDirectory() ? Math.max(0, ...readdirSync(path).map((name) => newest(`${path}/${name}`))) : info.mtimeMs; };
const stale = () => !existsSync("dist/index.html") || ["src", "public", "index.html", "nghe-thu.html", "vite.config.ts", "package-lock.json"].some((path) => newest(path) > statSync("dist/index.html").mtimeMs);
/** Cổng trống hay không. Thử cả hai địa chỉ vì chương trình khác có thể chỉ giữ một. */
const free = async (port) => { for (const host of [HOST, "0.0.0.0"]) if (!(await new Promise((done) => { const probe = createServer(); probe.once("error", () => done(false)); probe.listen(port, host, () => probe.close(() => done(true))); }))) return false; return true; };
/** Cổng đó có phải chính game này đang mở ở cửa sổ khác không. */
const isGame = async (port) => { try { return (await (await fetch(`http://${HOST}:${port}/`, { signal: AbortSignal.timeout(2000) })).text()).includes("<title>Hà Nội Racing</title>"); } catch { return false; } };
const open = (url) => { if (process.env.GAME_BROWSER === "") return; spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref(); };

say("\n  HÀ NỘI RACING\n");
if (!(await free(HOME)) && await isGame(HOME)) {
  say(`  Game đang mở sẵn ở cửa sổ khác. Mở lại trình duyệt: http://${HOST}:${HOME}\n  Cửa sổ này đóng được.`); open(`http://${HOST}:${HOME}`); await new Promise((done) => setTimeout(done, 4000)); process.exit(0);
}
if (stale()) { say("  Đang dựng bản chơi, khoảng 10 giây..."); await build({ logLevel: "error" }); }
let port = HOME; while (!(await free(port))) { port += 1; if (port > HOME + 20) { say(`  Mọi cổng từ ${HOME} tới ${port - 1} đều bận. Khởi động lại máy rồi thử lại.`); process.exit(1); } }
await preview({ preview: { port, strictPort: true, host: HOST }, logLevel: "error" });
const url = `http://${HOST}:${port}`;
if (port !== HOME) say(`  Cổng ${HOME} đang bị chương trình khác dùng nên game chạy tạm ở cổng ${port}.\n  Kỷ lục, cài đặt lưu riêng theo cổng: lần sau cổng ${HOME} trống thì kỷ lục cũ hiện lại.\n`);
say(`  Game đang chạy: ${url}\n  Trình duyệt sẽ tự mở. Nếu không, chép địa chỉ trên vào Chrome hoặc Edge.\n  Nghe thử từng âm thanh: ${url}/nghe-thu.html\n\n  ĐÓNG CỬA SỔ NÀY LÀ TẮT GAME.`); open(url);
