import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GANTRY_GAP } from "./barriers";
import type { Point3, Track } from "./track";

/** Mỗi cục rào dài chừng này (m). */
const BLOCK = 2;
/** Bảng mũi tên cách nhau (m), và xoay về phía xe đang tới (radian). */
const BOARD_EVERY = 5, BOARD_TURN = 0.6;
const RED = "#c4261b", WHITE = "#ece9e1", BLUE = "#12468f";
export const UI_FONT = '"Barlow Semi Condensed", system-ui, sans-serif';

function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
  return texture;
}

/** Rào nhựa kiểu chân đế loe, dài BLOCK m theo trục x, đáy ở y = 0. */
function blockGeometry(): THREE.BufferGeometry {
  const half: [number, number][] = [[0.27, 0], [0.27, 0.12], [0.13, 0.36], [0.09, 0.85]];
  const shape = new THREE.Shape([...half, ...half.map(([x, y]): [number, number] => [-x, y]).reverse()].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: BLOCK - 0.06, bevelEnabled: false }).translate(0, 0, -(BLOCK - 0.06) / 2).rotateY(Math.PI / 2);
}

/** Bảng mũi tên có hai chân, mặt trước nhìn về +z. */
function boardGeometry(): THREE.BufferGeometry {
  const plain = (box: THREE.BoxGeometry) => { const uv = box.getAttribute("uv"); for (let i = 0; i < uv.count; i += 1) uv.setXY(i, 0.01, 0.02); return box; };
  const board = plain(new THREE.BoxGeometry(1.5, 0.75, 0.05)), uv = board.getAttribute("uv");
  [[0, 1], [1, 1], [0, 0], [1, 0]].forEach(([u, v], i) => uv.setXY(16 + i, u!, v!)); // bốn đỉnh của mặt +z
  return mergeGeometries([board.translate(0, 1.42, 0), ...[-0.55, 0.55].map((x) => plain(new THREE.BoxGeometry(0.06, 1.1, 0.05)).translate(x, 0.55, -0.03))])!;
}

const chevrons = (right: boolean) => paint(256, 128, (g) => {
  g.fillStyle = "#8d9093"; g.fillRect(0, 0, 256, 128);
  g.fillStyle = WHITE; g.fillRect(5, 5, 246, 118);
  if (!right) { g.translate(256, 0); g.scale(-1, 1); }
  g.fillStyle = RED;
  for (const x of [22, 96, 170]) { g.beginPath(); g.moveTo(x, 16); g.lineTo(x + 28, 16); g.lineTo(x + 62, 64); g.lineTo(x + 28, 112); g.lineTo(x, 112); g.lineTo(x + 34, 64); g.fill(); }
});

/** Rào chắn, bảng mũi tên, vạch xuất phát và cổng. Chỉ để nhìn; khối va chạm ở barriers.ts. Tổng cộng 9 lần vẽ. */
export function createRaceProps(track: Track, fence: readonly (readonly [number, number, number, number])[] = []): THREE.Group {
  const group = new THREE.Group(), dummy = new THREE.Object3D();
  group.name = "đồ đường đua";
  const blocks: THREE.Matrix4[] = [], boards: Record<"left" | "right", THREE.Matrix4[]> = { left: [], right: [] };
  for (const { points, side } of track.barriers) {
    // Chia đều dọc theo rào, cục đầu và cuối chạm hai đầu.
    const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i]![0], p[2] - points[i]![2])), total = lengths.reduce((a, b) => a + b, 0);
    const along = (d: number): { at: Point3; angle: number } => {
      let i = 0; while (i < lengths.length - 1 && d > lengths[i]!) { d -= lengths[i]!; i += 1; }
      const a = points[i]!, b = points[i + 1]!, t = Math.min(d / lengths[i]!, 1);
      return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], angle: Math.atan2(a[2] - b[2], b[0] - a[0]) };
    };
    const count = Math.max(Math.round(total / BLOCK), 1);
    for (let i = 0; i < count; i += 1) {
      const { at, angle } = along((i + 0.5) * total / count);
      dummy.position.set(...at); dummy.rotation.set(0, angle, 0); dummy.updateMatrix(); blocks.push(dummy.matrix.clone());
    }
    const signs = Math.max(Math.round(total / BOARD_EVERY), 1);
    for (let i = 0; i < signs; i += 1) {
      const { at, angle } = along((i + 0.5) * total / signs);
      // Rào chạy theo chiều xe. Mặt trước (+z) phải quay vào lòng đường rồi xoay thêm về phía xe đang tới.
      dummy.position.set(...at).addScaledVector(new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)), -side * 0.42);
      dummy.rotation.set(0, side === -1 ? angle + Math.PI + BOARD_TURN : angle - BOARD_TURN, 0); dummy.updateMatrix();
      boards[side === -1 ? "left" : "right"].push(dummy.matrix.clone());
    }
  }
  const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m)); mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  };
  const wall = instanced(blockGeometry(), new THREE.MeshStandardMaterial(), blocks), red = new THREE.Color(RED), white = new THREE.Color(WHITE);
  blocks.forEach((_, i) => wall.setColorAt(i, i % 2 ? white : red));
  for (const side of ["left", "right"] as const) instanced(boardGeometry(), new THREE.MeshStandardMaterial({ map: chevrons(side === "right") }), boards[side]);
  group.add(startMarks(track), ...gantry(track)); if (fence.length) group.add(flags(track, fence), ...streamer(track));
  group.traverse((node) => { node.updateMatrix(); node.matrixAutoUpdate = false; });
  return group;
}

/** Vạch ca rô và sáu ô xuất phát, sơn trên mặt đường. */
function startMarks(track: Track): THREE.Mesh {
  const position: number[] = [], color: number[] = [], index: number[] = [];
  const quad = (s0: number, s1: number, a: number, b: number, shade: number) => {
    const base = position.length / 3;
    for (const [s, side] of [[s0, a], [s0, b], [s1, a], [s1, b]] as const) { const [x, y, z] = track.offset(s, side); position.push(x, y + 0.025, z); color.push(shade, shade, shade); }
    index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  };
  const left = track.left[0]!, right = -track.right[0]!, cells = Math.round((left - right) / 0.6), wide = (left - right) / cells;
  for (let i = 0; i < cells; i += 1) for (const row of [0, 1]) quad(row * 0.6 - 0.6, row * 0.6, left - i * wide, left - (i + 1) * wide, (i + row) % 2 ? 0.86 : 0.02);
  for (const slot of track.grid) {
    const { s, side } = track.locate(slot.x, slot.z, null), front = track.gap(s, 0) + 2.7;
    quad(front, front + 0.14, side + 1.25, side - 1.25, 0.86);
    for (const edge of [1.25, -1.11]) quad(front - 1.6, front, side + edge, side + edge - 0.14, 0.86);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index); geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
}

/** Cổng bắc ngang vạch xuất phát, biển xanh chữ trắng như biển tên phố Hà Nội. */
function gantry(track: Track): THREE.Mesh[] {
  const [a, b] = track.gantry(GANTRY_GAP), { heading } = track.slot(0, 0), width = Math.hypot(b[0] - a[0], b[2] - a[2]), height = 1.3, top = 6;
  const boxes = [-1, 1].flatMap((side) => [new THREE.BoxGeometry(0.3, top, 0.3).translate(side * width / 2, top / 2, 0), new THREE.BoxGeometry(0.9, 0.25, 0.9).translate(side * width / 2, 0.12, 0)]);
  boxes.push(new THREE.BoxGeometry(width, 0.16, 0.16).translate(0, top - 0.08, 0), new THREE.BoxGeometry(width, 0.16, 0.16).translate(0, top - height - 0.24, 0));
  const frame = new THREE.Mesh(mergeGeometries(boxes)!, new THREE.MeshStandardMaterial({ color: "#4a4f55" }));
  const texture = paint(2048, Math.round(2048 * height / width), (g) => {
    const { width: w, height: h } = g.canvas;
    g.fillStyle = BLUE; g.fillRect(0, 0, w, h);
    g.strokeStyle = WHITE; g.lineWidth = 5; g.strokeRect(9, 9, w - 18, h - 18);
    g.fillStyle = WHITE; g.textBaseline = "middle"; g.font = `700 ${Math.round(h * 0.6)}px ${UI_FONT}`;
    g.textAlign = "center"; g.fillText("XUẤT PHÁT", w / 2, h * 0.54);
    // Ca rô hai đầu biển.
    const cell = (h - 36) / 4;
    for (const from of [18, w - 18 - cell * 12]) for (let i = 0; i < 12; i += 1) for (let k = 0; k < 4; k += 1) { g.fillStyle = (i + k) % 2 ? WHITE : "#15181c"; g.fillRect(from + i * cell, 18 + k * cell, cell, cell); }
  });
  const face = new THREE.PlaneGeometry(width - 0.3, height), banner = new THREE.Mesh(mergeGeometries([face.clone().translate(0, 0, 0.1), face.clone().rotateY(Math.PI).translate(0, 0, -0.1)])!, new THREE.MeshStandardMaterial({ map: texture }));
  const [x, y, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  frame.position.set(x, y, z); banner.position.set(x, y + top - height / 2 - 0.16, z);
  for (const mesh of [frame, banner]) mesh.rotation.y = heading;
  return [frame, banner];
}

/** Giây, cho cờ bay. main.ts tăng mỗi khung hình. */
export const FLAG_TIME = { value: 0 };
/** Vải bay: phần xa cột lay nhiều hơn. `uv.x` là khoảng cách tới cột. */
function cloth(map: THREE.Texture, swing: string): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.85 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = FLAG_TIME;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float time;").replace("#include <begin_vertex>", `#include <begin_vertex>\nfloat own = 0.0;\n#ifdef USE_INSTANCING\nown = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z;\n#endif\n${swing}`);
  };
  material.customProgramCacheKey = () => swing; return material;
}

/** Cờ đuôi nheo cao 4,6 m dựng sau rào khán giả, bốn mẫu: cờ đỏ sao vàng, ca rô, tên giải, vòng hồ. */
function flags(track: Track, fence: readonly (readonly [number, number, number, number])[]): THREE.InstancedMesh {
  const texture = paint(512, 512, (g) => {
    const sheet = (i: number, back: string, draw: () => void) => { g.save(); g.beginPath(); g.rect(i * 120, 0, 120, 512); g.clip(); g.fillStyle = back; g.fillRect(i * 120, 0, 120, 512); g.translate(i * 120 + 60, 256); draw(); g.restore(); };
    const words = (text: string, color: string, size: number) => { g.rotate(-Math.PI / 2); g.fillStyle = color; g.font = `700 ${size}px ${UI_FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 0, 4); };
    sheet(0, "#c8201a", () => { g.fillStyle = "#f7d02c"; g.translate(0, -110); g.beginPath(); for (let k = 0; k < 10; k += 1) { const a = k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? 17 : 44; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); });
    sheet(1, WHITE, () => { g.fillStyle = "#15181c"; for (let x = 0; x < 4; x += 1) for (let y = 0; y < 18; y += 1) if ((x + y) % 2) g.fillRect(x * 30 - 60, y * 30 - 256, 30, 30); });
    sheet(2, BLUE, () => words("HÀ NỘI RACING", WHITE, 66)); sheet(3, "#e3a51f", () => words("VÒNG HỒ GƯƠM", "#4a130d", 66));
    g.fillStyle = "#c3c8cb"; g.fillRect(480, 0, 32, 512); // màu cột
  });
  const banner = new THREE.PlaneGeometry(0.85, 3.4, 5, 10), at = banner.getAttribute("position"), uv = banner.getAttribute("uv");
  for (let i = 0; i < at.count; i += 1) { const u = at.getX(i) / 0.85 + 0.5, v = at.getY(i) / 3.4 + 0.5; at.setXYZ(i, 0.03 + u * 0.85 * (v > 0.92 ? 0.8 : 1), 1.15 + v * 3.4 - (v < 0.08 ? u * 0.18 : 0), 0); uv.setXY(i, u * 120 / 512, v); }
  const pole = new THREE.CylinderGeometry(0.018, 0.028, 4.7, 5).translate(0, 2.35, 0), puv = pole.getAttribute("uv"); for (let i = 0; i < puv.count; i += 1) puv.setXY(i, 0.97, 0.5);
  const spots = fence.filter((_, i) => i % 4 === 1), material = cloth(texture, "float loose = max(position.x - 0.03, 0.0); transformed.z += loose * (0.22 * sin(time * 3.4 + position.x * 3.0 - position.y * 1.3 + own) + 0.10 * sin(time * 5.7 + position.y * 2.1 + own));");
  const inner = material.onBeforeCompile.bind(material); material.onBeforeCompile = (shader, renderer) => { inner(shader, renderer); shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float design;").replace("#include <uv_vertex>", "#include <uv_vertex>\nif (uv.x < 0.9) vMapUv.x += design * 120.0 / 512.0;"); };
  const mesh = new THREE.InstancedMesh(mergeGeometries([banner, pole])!, material, spots.length), dummy = new THREE.Object3D(), design = new Float32Array(spots.length);
  spots.forEach(([x, y, z, angle], i) => { dummy.position.set(x - Math.sin(angle) * 0.3, y, z - Math.cos(angle) * 0.3); dummy.rotation.y = angle; dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); design[i] = i % 4; });
  mesh.geometry.setAttribute("design", new THREE.InstancedBufferAttribute(design, 1)); mesh.computeBoundingSphere(); mesh.name = "cờ"; void track; return mesh;
}

/** Băng rôn vải căng ngang đường 46 m trước vạch, buộc vào hai cột sau rào. */
function streamer(track: Track): THREE.Mesh[] {
  const s = track.length - 46, left = track.left[s]! + 2.6, right = -track.right[s]! - 2.6, a = track.offset(s, left), b = track.offset(s, right), width = Math.hypot(b[0] - a[0], b[2] - a[2]), high = 1.15, low = 5.1, { heading } = track.slot(s, 0);
  const texture = paint(2048, 128, (g) => {
    g.fillStyle = "#c8201a"; g.fillRect(0, 0, 2048, 128); g.fillStyle = "#f7d02c"; g.fillRect(0, 0, 2048, 7); g.fillRect(0, 121, 2048, 7);
    g.font = `700 88px ${UI_FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("GIẢI ĐUA VÒNG HỒ GƯƠM · HÀ NỘI RACING", 1024, 68, 1860);
  });
  const sheet = (turn: boolean) => { const plane = new THREE.PlaneGeometry(width - 0.5, high, 28, 2), at = plane.getAttribute("position"); for (let i = 0; i < at.count; i += 1) { const u = at.getX(i) / width * 2; at.setY(i, at.getY(i) + low + high / 2 - 0.35 * (1 - u * u)); } return turn ? plane.rotateY(Math.PI).translate(0, 0, -0.02) : plane; };
  const face = new THREE.Mesh(mergeGeometries([sheet(false), sheet(true)])!, cloth(texture, `float hang = 1.0 - pow(abs(position.x) / ${(width / 2).toFixed(2)}, 2.0); transformed.z += hang * (0.16 * sin(time * 1.7 + position.x * 0.8) + 0.07 * sin(time * 3.9 + position.x * 2.3 + position.y * 2.0));`)); (face.material as THREE.MeshStandardMaterial).side = THREE.FrontSide;
  const posts = new THREE.Mesh(mergeGeometries([-1, 1].map((side) => new THREE.CylinderGeometry(0.05, 0.07, low + high + 0.4, 8).translate(side * width / 2, (low + high + 0.4) / 2, 0)))!, new THREE.MeshStandardMaterial({ color: "#8b9196", roughness: 0.5 }));
  for (const mesh of [face, posts]) { mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); mesh.rotation.y = heading; } return [face, posts];
}
