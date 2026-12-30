// Giải nén các GLB mà game tải thành mảng thô để tools/map/verify.py kiểm tra đúng thứ người chơi nhận được.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";

await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });

const groups = new Map();
// Khối va chạm của sáu công trình (node `landmark`) không gửi cho người chơi nữa, đọc từ bản thô.
for (const file of [...readdirSync("public/map/tiles").map((name) => `public/map/tiles/${name}`), "data/build/tiles/landmarks.glb", ...(existsSync("public/map/monuments.glb") ? ["public/map/monuments.glb"] : [])]) {
  const document = await io.read(file);
  for (const node of document.getRoot().listNodes()) {
    const [ox, oy, oz] = node.getTranslation();
    const list = groups.get(node.getName()) ?? [];
    groups.set(node.getName(), list);
    for (const primitive of node.getMesh().listPrimitives()) {
      const position = primitive.getAttribute("POSITION").getArray();
      const index = primitive.getIndices().getArray();
      const out = new Float64Array(index.length * 3);
      index.forEach((v, i) => {
        out[i * 3] = position[v * 3] + ox; out[i * 3 + 1] = position[v * 3 + 1] + oy; out[i * 3 + 2] = position[v * 3 + 2] + oz;
      });
      list.push(out);
    }
  }
}
mkdirSync("data/build/decoded", { recursive: true });
for (const [name, list] of groups) writeFileSync(`data/build/decoded/${name}.f64`, Buffer.concat(list.map((a) => Buffer.from(a.buffer))));
