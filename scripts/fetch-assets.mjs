// Tải bản gốc CC0 của Poly Haven (bầu trời, mặt đường, cây, đồ đường phố) vào data/raw/gd4, thư mục này không vào git.
// Dùng: node scripts/fetch-assets.mjs   File đã có thì bỏ qua. Sau đó chạy build-textures.mjs và build-trees.mjs.
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const RAW = "data/raw/gd4";
const HEADERS = { "User-Agent": "asset-fetch/1.0" };
const HDRI = "kloofendal_48d_partly_cloudy_puresky", /** Trời hoàng hôn; trời âm u dùng cho mưa phùn và đêm. */ MORE_SKIES = { hoanghon: "qwantani_sunset_puresky", mua: "kloofendal_overcast_puresky" };
/** Tên ở Poly Haven và độ phân giải tải về. */
export const TEXTURES = { asphalt_04: "2k", aerial_asphalt_01: "2k", granite_tile_04: "1k", leafy_grass: "1k", japanese_camphor_bark: "1k" };
const MODELS = [];

const files = async (id) => (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: HEADERS })).json();
async function save(url, path) {
  if (existsSync(path)) return;
  mkdirSync(dirname(path), { recursive: true });
  const response = await fetch(url, { headers: HEADERS });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  writeFileSync(`${path}.part`, Buffer.from(await response.arrayBuffer())); renameSync(`${path}.part`, path);
  console.log(path);
}

const sky = (await files(HDRI)).hdri;
await save(sky["4k"].hdr.url, `${RAW}/sky-4k.hdr`); await save(sky["1k"].hdr.url, `${RAW}/sky-1k.hdr`);
for (const [name, id] of Object.entries(MORE_SKIES)) await save((await files(id)).hdri["4k"].hdr.url, `${RAW}/sky-${name}-4k.hdr`);
for (const [id, size] of Object.entries(TEXTURES)) {
  const all = await files(id);
  for (const [name, key] of [["diff", "Diffuse"], ["nor", "nor_gl"], ["rough", "Rough"]]) await save(all[key][size].jpg.url, `${RAW}/${id}/${name}.jpg`);
}
for (const id of MODELS) {
  const { gltf } = (await files(id)).gltf["1k"];
  await save(gltf.url, `${RAW}/${id}/${id}.gltf`);
  for (const [name, { url }] of Object.entries(gltf.include)) await save(url, `${RAW}/${id}/${name}`);
}
console.log("xong");
