// Dựng sedan và SUV từ "Generic passenger car pack" (CC BY 4.0, xem ATTRIBUTION.md) thành public/cars/sedan.glb và suv.glb.
// Đưa về trục của game, tách bánh, kính, đèn phanh, đèn lùi, thay vô lăng để game điều khiển, thêm mặt đồng hồ.
// Dùng: node scripts/build-pack-cars.mjs   (tự tải bản gốc vào data/raw/car-pack nếu chưa có, cần .venv có Pillow để sơn lại sedan)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

// Bản GLB lấy từ một kho công khai vì Sketchfab bắt đăng nhập mới cho tải. Tác giả và giấy phép ghi sẵn trong tệp, đã đối chiếu với Sketchfab.
const URL_ = "https://raw.githubusercontent.com/zazochannel-art/Idle-Car-Empire/15ccc445d3ee744bfb8df03032ea7a90a19ef50f/public/models/car-pack.glb";
const RAW = "data/raw/car-pack", PACK = `${RAW}/car-pack.glb`;
const CARS = [
  { id: "sedan", body: "Sedan Body", wheelMaterial: "Wheel_4", repaint: true, oldWheel: [0.32, 0.86, 0.42], wheel: { at: [0.32, 0.9, 0.33], radius: 0.185, tilt: 0.42 }, dash: { at: [0.32, 0.955, 0.565], width: 0.27 } },
  { id: "suv", body: "SUV Body", wheelMaterial: "Wheel_3", oldWheel: [0.42, 1.14, 0.45], wheel: { at: [0.42, 1.17, 0.4], radius: 0.195, tilt: 0.45 }, dash: { at: [0.42, 1.215, 0.53], width: 0.28 } },
];

mkdirSync(RAW, { recursive: true });
if (!existsSync(PACK)) {
  const response = await fetch(URL_);
  if (!response.ok) throw new Error(`Không tải được bộ xe: HTTP ${response.status}`);
  writeFileSync(PACK, Buffer.from(await response.arrayBuffer()));
}
const SHA = "07c4a6801e968eb94d305e969ff6bb879bd4d8264c8ad09a596c46e721b392e8";
if (createHash("sha256").update(readFileSync(PACK)).digest("hex") !== SHA) throw new Error("Bản gốc của bộ xe đã đổi, kiểm tra lại trước khi dựng");
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const apply = (m, [x, y, z], w = 1) => [0, 1, 2].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i] * w);
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** Vùng màu trong bảng ảnh đèn (0..1, gốc ở góc trên trái). */
const inside = (u, v, boxes) => boxes.some(([a, b, c, d]) => u >= a && u <= c && v >= b && v <= d);
const RED = [[0.33, 0, 0.56, 0.23], [0.62, 0.65, 1, 0.85], [0.79, 0.85, 1, 1]], WHITE = [[0.78, 0, 1, 0.23], [0.62, 0.23, 1, 0.45], [0.39, 0.85, 0.595, 1]];

for (const spec of CARS) {
  const document = await io.read(PACK);
  await document.transform(dequantize());
  const root = document.getRoot(), scene = root.listScenes()[0], buffer = root.listBuffers()[0];
  const material = (name) => root.listMaterials().find((m) => m.getName() === name);
  const bodyNode = root.listNodes().find((n) => n.getName() === spec.body);

  /** Đọc lưới của một nút ra tọa độ thế giới. */
  const read = (node) => {
    const p = node.getMesh().listPrimitives()[0], m = node.getWorldMatrix(), at = p.getAttribute("POSITION"), nor = p.getAttribute("NORMAL"), uv = p.getAttribute("TEXCOORD_0"), e = [];
    const list = Array.from({ length: at.getCount() }, (_, i) => ({ p: apply(m, at.getElement(i, e)), n: unit(apply(m, nor.getElement(i, e), 0)), uv: uv ? uv.getElement(i, []).slice(0, 2) : null }));
    return { list, index: [...p.getIndices().getArray()], material: p.getMaterial() };
  };
  const center = (list) => [0, 1, 2].map((k) => (Math.min(...list.map((v) => v.p[k])) + Math.max(...list.map((v) => v.p[k]))) / 2);

  const parts = bodyNode.listChildren().map(read), middle = center(parts[0].list);
  const wheels = root.listNodes().filter((n) => n.getMesh() && /^Wheel_/.test(n.getName()) && n.getMesh().listPrimitives()[0].getMaterial().getName() === spec.wheelMaterial)
    .map((n) => ({ node: n, mesh: read(n) })).map((w) => ({ ...w, hub: center(w.mesh.list) })).filter((w) => Math.hypot(w.hub[0] - middle[0], w.hub[2] - middle[2]) < 2.3);
  if (wheels.length !== 4) throw new Error(`${spec.id}: tìm thấy ${wheels.length} bánh`);
  // Trục dọc xe: bánh cùng bên cách nhau đúng chiều dài cơ sở. Mũi xe ở phía có hai gương.
  const first = wheels[0], byGap = wheels.slice(1).sort((a, b) => Math.hypot(a.hub[0] - first.hub[0], a.hub[2] - first.hub[2]) - Math.hypot(b.hub[0] - first.hub[0], b.hub[2] - first.hub[2]));
  let f = unit([byGap[1].hub[0] - first.hub[0], 0, byGap[1].hub[2] - first.hub[2]]);
  const origin = [0, 2].map((k) => wheels.reduce((s, w) => s + w.hub[k], 0) / 4);
  const widest = parts[0].list.map((v) => ({ side: Math.abs(f[2] * (v.p[0] - origin[0]) - f[0] * (v.p[2] - origin[1])), along: f[0] * (v.p[0] - origin[0]) + f[2] * (v.p[2] - origin[1]) })).sort((a, b) => b.side - a.side)[0];
  if (widest.along < 0) f = f.map((x) => -x);
  const local = ([x, y, z], w = 1) => { const a = x - origin[0] * w, b = z - origin[1] * w; return [f[2] * a - f[0] * b, y, f[0] * a + f[2] * b]; };
  for (const part of [...parts, ...wheels.map((w) => w.mesh)]) for (const v of part.list) { v.p = local(v.p); v.n = local(v.n, 0); }
  for (const w of wheels) w.hub = center(w.mesh.list);

  const groups = { body: [], glass: [], steer: [], wheel: [] };
  const add = (group, { list, index }, mat, keep = () => true) => {
    const map = new Map(), out = [], tri = [];
    for (let i = 0; i < index.length; i += 3) {
      const abc = [index[i], index[i + 1], index[i + 2]];
      if (!keep(abc.map((k) => list[k]))) continue;
      for (const k of abc) { if (!map.has(k)) { map.set(k, out.length); out.push(list[k]); } tri.push(map.get(k)); }
    }
    if (!tri.length) throw new Error(`${spec.id}: cụm ${group} thiếu ${mat.getName()}`);
    const accessor = (type, values) => document.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer);
    const primitive = document.createPrimitive().setMaterial(mat).setIndices(document.createAccessor().setType("SCALAR").setArray(new Uint32Array(tri)).setBuffer(buffer))
      .setAttribute("POSITION", accessor("VEC3", out.flatMap((v) => v.p))).setAttribute("NORMAL", accessor("VEC3", out.flatMap((v) => v.n)));
    if (out[0].uv) primitive.setAttribute("TEXCOORD_0", accessor("VEC2", out.flatMap((v) => v.uv)));
    groups[group].push(primitive);
    return tri.length / 3;
  };

  // Vô lăng gốc chỉ có nửa trên và dính liền thân: bỏ các tam giác nằm gọn trong hộp quanh nó.
  const [sx, sy, sz] = spec.oldWheel;
  const isOldWheel = (tri) => tri.every(({ p: [x, y, z] }) => Math.abs(x - sx) < 0.24 && Math.abs(y - sy) < 0.2 && z > sz - 0.08 && z < sz + 0.09);
  let removed = 0;
  const [bodyPart, glassPart, optics] = [/Body/, /Glass/, /Optics/].map((test) => parts.find((p) => test.test(p.material.getName())));
  const paint = bodyPart.material.setName("Paint").setRoughnessFactor(0.55);
  if (spec.repaint) {
    const files = [`${RAW}/paint.webp`, `${RAW}/paint-new.webp`], texture = paint.getBaseColorTexture();
    writeFileSync(files[0], texture.getImage());
    execFileSync(".venv/Scripts/python.exe", ["-I", "tools/cars/repaint.py", ...files]);
    texture.setImage(readFileSync(files[1]));
  }
  add("body", bodyPart, paint, (tri) => { const old = isOldWheel(tri); removed += old; return !old; });

  const lamp = optics.material.setName("Lights"), copy = (name) => lamp.clone().setName(name).setEmissiveTexture(lamp.getBaseColorTexture()).setEmissiveFactor([1, 1, 1]);
  const kind = (tri) => {
    if (tri.some((v) => v.p[2] > 0)) return "Lights";
    const u = tri.reduce((s, v) => s + (v.uv[0] % 1 + 1) % 1, 0) / 3, w = tri.reduce((s, v) => s + (v.uv[1] % 1 + 1) % 1, 0) / 3;
    return inside(u, w, RED) ? "Brakelight" : inside(u, w, WHITE) ? "Reverselight" : "Lights";
  };
  const lights = { Lights: lamp, Brakelight: copy("Brakelight"), Reverselight: copy("Reverselight") };
  const counts = Object.entries(lights).map(([name, mat]) => `${name} ${add("body", optics, mat, (tri) => kind(tri) === name)}`);

  const glass = glassPart.material.setName("Glass").setBaseColorFactor([0.012, 0.018, 0.022, 0.42]).setRoughnessFactor(0.04).setMetallicFactor(0).setDoubleSided(false);
  add("glass", glassPart, glass);

  // Bánh trái: mặt ngoài quay ra +x. Bánh phải do game xoay nửa vòng.
  const left = wheels.filter((w) => w.hub[0] > 0).sort((a, b) => b.hub[2] - a.hub[2])[0], tire = left.mesh.material.setName("Wheel");
  const centered = { ...left.mesh, list: left.mesh.list.map((v) => ({ ...v, p: v.p.map((x, k) => x - left.hub[k]) })) };
  add("wheel", centered, tire);

  // Vô lăng mới: vành tròn, ba nan, một nắp giữa. Trục quay là +y của cụm.
  const plastic = document.createMaterial("Plastic").setBaseColorFactor([0.022, 0.022, 0.024, 1]).setRoughnessFactor(0.7).setMetallicFactor(0);
  const ring = { list: [], index: [] }, R = spec.wheel.radius, T = 0.015, A = 40, B = 10;
  for (let i = 0; i < A; i += 1) for (let j = 0; j < B; j += 1) {
    const a = i / A * Math.PI * 2, b = j / B * Math.PI * 2, n = [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)], k = (x, y) => (x % A) * B + (y % B);
    ring.list.push({ p: [Math.cos(a) * R + n[0] * T, n[1] * T, Math.sin(a) * R + n[2] * T], n, uv: null });
    ring.index.push(k(i, j), k(i, j + 1), k(i + 1, j), k(i + 1, j), k(i, j + 1), k(i + 1, j + 1));
  }
  const box = ([hx, hy, hz], angle, shift) => {
    const base = ring.list.length, c = Math.cos(angle), s = Math.sin(angle), turn = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z];
    for (const axis of [0, 1, 2]) for (const sign of [1, -1]) {
      const n = [0, 0, 0]; n[axis] = sign; const at = ring.list.length, [p, q] = [(axis + 1) % 3, (axis + 2) % 3], h = [hx, hy, hz];
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const v = [0, 0, 0]; v[axis] = sign * h[axis]; v[p] = i * h[p] * sign; v[q] = j * h[q]; ring.list.push({ p: turn([v[0] + shift, v[1], v[2]]), n: turn(n), uv: null }); }
      ring.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
    return base;
  };
  for (const angle of [0, Math.PI, Math.PI / 2]) box([R / 2, 0.007, 0.018], angle, R / 2);
  box([0.062, 0.018, 0.05], 0, 0);
  add("steer", ring, plastic);

  // Mặt đồng hồ: một tấm phẳng hướng về người lái, game vẽ số lên đó.
  const { at: [dx, dy, dz], width: dw } = spec.dash, dh = dw / 4, lean = 0.35, up = [0, Math.cos(lean), Math.sin(lean)], back = [0, Math.sin(lean), -Math.cos(lean)];
  const black = [0, 0, 0, 1], dash = document.createMaterial("Dashboard").setBaseColorFactor(black).setRoughnessFactor(0.4).setMetallicFactor(0).setEmissiveFactor([1, 1, 1]).setEmissiveTexture(lamp.getBaseColorTexture());
  // Người lái nhìn về +z nên bên trái ảnh nằm ở +x.
  add("body", { index: [0, 1, 2, 0, 2, 3], list: [[1, -1, 0, 1], [-1, -1, 1, 1], [-1, 1, 1, 0], [1, 1, 0, 0]].map(([i, j, u, v]) => ({ p: [dx + i * dw / 2, dy + up[1] * j * dh / 2, dz + up[2] * j * dh / 2], n: back, uv: [u, v] })) }, dash);

  for (const child of scene.listChildren()) scene.removeChild(child);
  const half = -(Math.PI / 2 - spec.wheel.tilt) / 2;
  for (const [name, list] of Object.entries(groups)) {
    const mesh = document.createMesh(name); for (const p of list) mesh.addPrimitive(p);
    const pivot = document.createNode(name);
    if (name === "steer") pivot.setTranslation(spec.wheel.at).setRotation([Math.sin(half), 0, 0, Math.cos(half)]);
    scene.addChild(pivot.addChild(document.createNode(`${name}Mesh`).setMesh(mesh)));
  }
  const alive = new Set(); scene.traverse((n) => alive.add(n));
  for (const n of root.listNodes()) if (!alive.has(n)) n.dispose();
  const used = new Set(Object.values(groups).flat().map((p) => p.getMaterial()));
  for (const m of root.listMaterials()) if (!used.has(m)) m.dispose();
  await document.transform(prune({ propertyTypes: Object.values(PropertyType) }), meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeTexcoord: 14 }));
  const out = `public/cars/${spec.id}.glb`;
  await io.write(out, document);
  const all = bodyPart.list.filter((v) => Math.abs(v.p[0]) < 0.95), range = (k) => [Math.min(...all.map((v) => v.p[k])), Math.max(...all.map((v) => v.p[k]))].map((x) => x.toFixed(2)).join(" đến ");
  console.log(`${spec.id}: bánh trước ${left.hub.map((x) => x.toFixed(3))}, thân x ${range(0)}, y ${range(1)}, z ${range(2)}; ${counts.join(", ")}; bỏ ${removed} tam giác vô lăng cũ; ${Object.values(groups).flat().reduce((s, p) => s + p.getIndices().getCount() / 3, 0)} tam giác, ${(statSync(out).size / 1e6).toFixed(2)} MB`);
}
