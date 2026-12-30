// Nén GLB thô (data/build/tiles) bằng meshopt sang public/map/tiles, rồi ghi dung lượng vào manifest.
// Khối nhà trơn (node `building`) được thay bằng nhà có mặt tiền của tools/map/houses.py; khối trơn chỉ còn dùng cho va chạm.
// Chỉ nén không mất dữ liệu: tọa độ giữ nguyên từng bit nên mép các ô vẫn khít.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { Logger, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { mergeDocuments, reorder, unpartition } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const RAW = "data/build/tiles";
const HOUSES = "data/build/houses";
const OUT = "public/map/tiles";

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const sizes = {};
for (const file of readdirSync(RAW).filter((name) => name.endsWith(".glb"))) {
  const document = await io.read(`${RAW}/${file}`);
  document.setLogger(new Logger(Logger.Verbosity.WARN));
  if (existsSync(`${HOUSES}/${file}`)) {
    const root = document.getRoot(), scene = root.listScenes()[0];
    for (const node of root.listNodes()) if (node.getName() === "building") { for (const p of node.getMesh().listPrimitives()) { p.listAttributes().forEach((a) => a.dispose()); p.getIndices()?.dispose(); p.dispose(); } node.getMesh().dispose(); node.dispose(); }
    mergeDocuments(document, await io.read(`${HOUSES}/${file}`));
    for (const extra of root.listScenes().slice(1)) { for (const node of extra.listChildren()) scene.addChild(node); extra.dispose(); }
    await document.transform(unpartition());
  }
  await document.transform(reorder({ encoder: MeshoptEncoder, target: "performance" }));
  document.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(`${OUT}/${file}`, document);
  sizes[file] = statSync(`${OUT}/${file}`).size;
}
const path = "public/map/manifest.json";
const manifest = JSON.parse(readFileSync(path, "utf8"));
for (const tile of manifest.tiles) tile.bytes = sizes[tile.file];
writeFileSync(path, JSON.stringify(manifest));
const total = Object.values(sizes).reduce((sum, size) => sum + size, 0);
console.log(`Đã nén ${Object.keys(sizes).length} file, tổng ${(total / 1e6).toFixed(2)} MB`);
