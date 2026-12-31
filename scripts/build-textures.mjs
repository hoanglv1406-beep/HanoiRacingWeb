// Nén ảnh chất liệu trong data/build/look thành public/look/*.ktx2, lần lượt từng file để không tốn RAM.
// Trước đó: .venv/Scripts/python tools/look/surfaces.py   Dùng: node scripts/build-textures.mjs [tên,tên...]
import { execFileSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { encodeToKTX2 } from "ktx2-encoder";

const IN = "data/build/look", OUT = "public/look";
/** Ảnh màu nén ETC1S cho nhẹ, pháp tuyến cần UASTC để không vỡ khối; "sharp" là ảnh màu mà cũng cần UASTC. */
const JOBS = { asphalt_c: "color", asphalt_n: "data", paving_c: "color", paving_n: "data", grass_c: "color", grass_n: "data", macro: "data", decal_c: "color", decal_n: "data", leaf_c: "sharp", bark_c: "color", bark_n: "data", small_c: "color", facade_c: "sharp", facade_n: "data", kit_c: "sharp", shop_c: "sharp" };
const only = process.argv[2]?.split(",");
// Giải mã PNG bằng Pillow trong .venv để khỏi thêm thư viện ảnh cho Node.
const pixels = (file) => {
  const raw = execFileSync(".venv/Scripts/python", ["-c", "import sys;from PIL import Image;i=Image.open(sys.argv[1]).convert('RGBA');sys.stdout.buffer.write(i.width.to_bytes(4,'little')+i.height.to_bytes(4,'little')+i.tobytes())", file], { maxBuffer: 1 << 27 });
  return { width: raw.readUInt32LE(0), height: raw.readUInt32LE(4), data: new Uint8Array(raw.subarray(8)) };
};
for (const [name, kind] of Object.entries(JOBS)) {
  if (only && !only.includes(name)) continue;
  const begin = Date.now(), color = kind !== "data", small = kind === "color";
  const bytes = await encodeToKTX2(new Uint8Array(readFileSync(`${IN}/${name}.png`)), {
    isUASTC: !small, generateMipmap: true, isPerceptual: color, isSetKTX2SRGBTransferFunc: color, needSupercompression: !small,
    ...(small ? { qualityLevel: 200, compressionLevel: 2 } : { uastcLDRQualityLevel: 0 }),
    imageDecoder: async () => pixels(`${IN}/${name}.png`),
  });
  writeFileSync(`${OUT}/${name}.ktx2`, bytes);
  console.log(`${name}: ${(statSync(`${OUT}/${name}.ktx2`).size / 1e6).toFixed(2)} MB, ${((Date.now() - begin) / 1000).toFixed(1)} s`);
}
