// Nướng 4 khóm lá (2 lá rộng, 2 lá kép kiểu phượng) từ cây quét của Poly Haven vào data/build/look/leaf-*.png.
// Trước đó: node scripts/fetch-assets.mjs   Sau đó: tools/look/plants.py rồi scripts/build-textures.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "vite";
import { openChrome } from "./browser.mjs";

mkdirSync("data/build/look", { recursive: true });
// Không theo dõi file: quét cả .venv làm Vite treo.
const server = await createServer({ server: { port: 5194, watch: null }, optimizeDeps: { entries: ["tools/look/bake/*.html"] }, logLevel: "warn", configFile: false, publicDir: false });
await server.listen();
let browser;
try {
  for (const [name, radius, thin, first] of [["island_tree_02", 0.42, 0.34, 0], ["jacaranda_tree", 1.0, 0.16, 2]]) {
    let page; ({ browser, page } = await openChrome("normal")); // mở lại cho mỗi cây để trả hết bộ nhớ
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto("http://localhost:5194/tools/look/bake/leaf.html"); await page.waitForFunction(() => window.bake, { timeout: 20000 });
    const shots = await page.evaluate((...a) => window.bake(...a), `/data/raw/gd4/${name}/${name}.gltf`, radius, thin, 2, 1024);
    shots.forEach((url, i) => writeFileSync(`data/build/look/leaf-${first + i}.png`, Buffer.from(url.split(",")[1], "base64")));
    console.log(name, shots.length); await browser.close();
  }
} finally { await browser?.close(); await server.close(); }
