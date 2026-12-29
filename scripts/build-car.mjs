// Dựng xe thể thao từ mô hình "Car Concept" (CC BY 4.0, xem ATTRIBUTION.md) thành public/cars/sport.glb.
// Gỡ mọi logo, bỏ chi tiết không nhìn thấy, giảm lưới, gộp theo vật liệu, tách bánh, phanh, vô lăng để game điều khiển.
// Dùng: node scripts/build-car.mjs   (tự tải bản gốc vào data/raw/car nếu chưa có)
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { Document, NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import { joinPrimitives, meshopt, prune, simplifyPrimitive, transformPrimitive, weldPrimitive } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const COMMIT = "7d4ba189827916452eeadc82d4b712dbc6280a6f";
const SOURCE = `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/${COMMIT}/Models/CarConcept/`;
const RAW = "data/raw/car", OUT = "public/cars/sport.glb";
// Dash_E chỉ giữ để bước dọn dẹp không xóa UV của mặt đồng hồ; game vẽ đồng hồ sống đè lên.
const TEXTURES = ["Dash_E", "Occlusion", "Powdercoat_N", "Hex_N", "Rib_N", "Dot_C", "Dot_N", "Tiretread_N"];

async function download(path) {
  const file = `${RAW}/${path.split("/").at(-1)}`;
  if (!existsSync(file)) {
    const response = await fetch(SOURCE + path);
    if (!response.ok) throw new Error(`Không tải được ${path}: HTTP ${response.status}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  return file;
}

// ---- ma trận 4x4 theo cột, đủ dùng ở đây
const multiply = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k], 0));
function compose([x, y, z, w], [tx, ty, tz] = [0, 0, 0]) {
  const l = Math.hypot(x, y, z, w); x /= l; y /= l; z /= l; w /= l;
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, tx, ty, tz, 1];
}
/** Nghịch đảo của phép quay kèm tịnh tiến. */
function invertRigid(m) {
  const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  const t = [0, 1, 2].map((i) => -(r[i] * m[12] + r[4 + i] * m[13] + r[8 + i] * m[14]));
  return [...r.slice(0, 12), ...t, 1];
}
const Z_UP = compose([-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);

mkdirSync(RAW, { recursive: true }); mkdirSync("public/cars", { recursive: true });
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const document = await io.read(await download("glTF-Binary/CarConcept.glb"));
// Tên texture bị mất trong file GLB; thứ tự lấy theo bản glTF.
const names = JSON.parse(readFileSync(await download("glTF/CarConcept.gltf"), "utf8")).images.map((image) => image.uri.replace(".png", ""));
const root = document.getRoot(), scene = root.listScenes()[0];
document.createExtension(KHRTextureBasisu).setRequired(true);
const textures = root.listTextures();
for (const [i, name] of names.entries()) {
  if (!TEXTURES.includes(name)) { textures[i].dispose(); continue; }
  textures[i].setName(name).setMimeType("image/ktx2").setImage(readFileSync(await download(`glTF-KTX-BasisU-Draco/${name}.ktx2`)));
}
for (const extension of root.listExtensionsUsed()) {
  if (["KHR_materials_variants", "KHR_materials_transmission", "KHR_materials_iridescence"].includes(extension.extensionName)) extension.dispose();
}

// ---- vật liệu
const materials = Object.fromEntries(root.listMaterials().map((m) => [m.getName(), m]));
materials[""].setName("Trim");
for (const name of ["", "Hardware", "Mirror", "Brake", "Rim1", "Rim2"]) materials[name].setEmissiveFactor([0, 0, 0]); // ở đây từng là logo
materials.Glass.setAlphaMode("BLEND").setBaseColorFactor([0.012, 0.018, 0.022, 0.24]).setRoughnessFactor(0.04);
materials.Tireside.setBaseColorFactor([0.032, 0.032, 0.033, 1]).setRoughnessFactor(0.75);
materials.Tiretread.setBaseColorFactor([0.036, 0.036, 0.037, 1]).setRoughnessFactor(0.85);
materials.Mechanical.setBaseColorFactor([0.02, 0.02, 0.02, 1]).setMetallicFactor(0.3).setRoughnessFactor(0.8);
materials.License.setBaseColorFactor([0.75, 0.75, 0.72, 1]);
materials.Mirror.setRoughnessFactor(0.05);
// Vân sơn hạt của bản gốc thành lấm tấm khi nhìn từ xa: dùng sơn bóng phẳng.
for (const name of ["Paint 1 Carmine", "Paint 2 Carmine"]) materials[name].setNormalTexture(null).setRoughnessFactor(0.32);
// Bản gốc không có đèn lùi. Hai cụm đèn vàng đều nằm sau xe nên dùng làm đèn lùi.
materials.Signallight.setName("Reverselight");

for (const m of root.listMaterials()) if (m.getOcclusionStrength() === 0) m.setOcclusionTexture(null);

// ---- gom hình học vào từng cụm, theo hệ trục riêng của cụm
const groups = { body: new Map(), glass: new Map(), steer: new Map(), wheel: new Map(), caliper: new Map() };
const before = { triangles: 0 }, after = { triangles: 0 };
const RATIO = [[/Wipers$/, 0.1], [/BrakePad|DoorHandle|Hardware/, 0.3], [/Interior|Pedal|Underside|Engine/, 0.5], [/Rim/, 0.45], [/^/, 0.7]];

function collect(node, group, matrix, skip = () => false) {
  const mesh = node.getMesh();
  if (skip(node)) return;
  for (const source of mesh?.listPrimitives() ?? []) {
    const material = source.getMaterial();
    const primitive = source.clone();
    for (const extension of primitive.listExtensions()) primitive.setExtension(extension.extensionName, null);
    for (const semantic of primitive.listSemantics()) {
      const attribute = primitive.getAttribute(semantic);
      const used = semantic === "POSITION" || semantic === "NORMAL" || (semantic === "TEXCOORD_0" && (material.getNormalTexture() || material.getBaseColorTexture() || material.getName() === "Dashboard"))
        || (semantic === "TEXCOORD_1" && material.getOcclusionTexture() && material.getOcclusionStrength() > 0);
      primitive.setAttribute(semantic, used ? attribute.clone() : null);
    }
    primitive.setIndices(source.getIndices().clone());
    before.triangles += primitive.getIndices().getCount() / 3;
    transformPrimitive(primitive, matrix);
    weldPrimitive(primitive);
    const ratio = RATIO.find(([test]) => test.test(node.getName()))[1];
    simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio, error: 0.002, lockBorder: false });
    after.triangles += primitive.getIndices().getCount() / 3;
    const target = group === "body" && material.getName() === "Glass" ? "glass" : group;
    groups[target].set(material, [...(groups[target].get(material) ?? []), primitive]);
  }
  for (const child of node.listChildren()) collect(child, group, multiply(matrix, compose(child.getRotation(), child.getTranslation())), skip);
}

const find = (name) => root.listNodes().find((node) => node.getName() === name);
const top = scene.listChildren()[0];
if (top.getName() !== "BodyUnderside") throw new Error("Bản gốc đã đổi cấu trúc");
const steerNode = find("InteriorSteeringCylinder");
collect(top, "body", Z_UP, (node) => /^Wheel(Front|Rear)[LR]$/.test(node.getName()) || node === steerNode || node.getName() === "InteriorSteeringEmblem");

// Vô lăng: tách phần nghiêng của trục khỏi góc đang đánh lái trong bản gốc. Trục quay là +y của cụm.
const [, sy, , sw] = steerNode.getRotation(), sl = Math.hypot(sy, sw), [qx, qy, qz, qw] = steerNode.getRotation();
const [ty, tw] = [-sy / sl, sw / sl];
const tilt = [qx * tw - qz * ty, qw * ty + qy * tw, qx * ty + qz * tw, qw * tw - qy * ty];
const steerFrame = multiply(Z_UP, compose(tilt, steerNode.getTranslation()));
for (const child of [steerNode]) collect(child, "steer", compose([0, 0, 0, 1]), (node) => node.getName() === "InteriorSteeringEmblem");

// Bánh trái: trục quay là x, mặt ngoài quay ra +x. Bánh phải là bánh này xoay nửa vòng.
const wheel = find("WheelFrontL");
collect(wheel, "wheel", Z_UP, (node) => node.getName().includes("BrakePad"));
const pad = find("WheelFrontLBrakePad");
const at = pad.getMesh().listPrimitives()[0].getAttribute("POSITION"), sum = [0, 0, 0], p = [0, 0, 0];
for (let i = 0; i < at.getCount(); i += 1) { at.getElement(i, p); sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2]; }
// Z_UP đưa (x, y, z) thành (x, z, -y); xoay quanh x để má phanh nằm phía sau bánh, hơi chếch lên.
const angle = Math.atan2(sum[2], -sum[1]), want = Math.PI - 0.35, turn = -(want - angle);
collect(pad, "caliper", multiply(compose([Math.sin(turn / 2), 0, 0, Math.cos(turn / 2)]), Z_UP));

const wheels = Object.fromEntries(["WheelFrontL", "WheelFrontR", "WheelRearL", "WheelRearR"].map((n) => { const [x, y, z] = find(n)?.getTranslation() ?? []; return [n, [x, z, -y]]; }));

// ---- xuất
for (const child of scene.listChildren()) scene.removeChild(child);
const matrices = { steer: steerFrame };
const report = {};
for (const [name, byMaterial] of Object.entries(groups)) {
  const mesh = document.createMesh(name);
  for (const [material, list] of byMaterial) mesh.addPrimitive((list.length > 1 ? joinPrimitives(list) : list[0]).setMaterial(material));
  // Bước nén dời gốc của node chứa lưới, nên tâm xoay phải nằm ở một node riêng bên ngoài.
  const pivot = document.createNode(name).setMatrix(matrices[name] ?? compose([0, 0, 0, 1]));
  scene.addChild(pivot.addChild(document.createNode(`${name}Mesh`).setMesh(mesh)));
  report[name] = [...byMaterial].map(([m, list]) => `${m.getName()} ${list.reduce((s, q) => s + q.getIndices().getCount() / 3, 0)}`).join(", ");
}
root.setDefaultScene(scene);
const keep = new Set(Object.values(groups).flatMap((g) => [...g.keys()]));
for (const material of root.listMaterials()) if (!keep.has(material)) material.dispose();
const alive = new Set(); scene.traverse((node) => alive.add(node));
for (const node of root.listNodes()) if (!alive.has(node)) node.dispose();
await document.transform(prune({ propertyTypes: Object.values(PropertyType) }), meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeTexcoord: 14 }));
await io.write(OUT, document);
console.log(report, wheels, `${before.triangles} -> ${Math.round(after.triangles)} tam giác, ${(statSync(OUT).size / 1e6).toFixed(2)} MB`);
