import * as THREE from "three";
import type { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { SHOP } from "./shops";
import { patch, STONE } from "./surfaces";

export type HouseTextures = Record<"facade_c" | "facade_n" | "kit_c" | "shop_c", THREE.Texture>;
/** public/map/houses.json, xem tools/map/houses.py: [x, y, z, góc xoay] và dây [đầu, cuối, độ chùng]. */
export interface HouseFile { ac: number[][]; tanks: number[][]; wires: number[][] }

export async function loadHouseTextures(loader: KTX2Loader, base: string): Promise<HouseTextures> {
  const out = {} as HouseTextures;
  for (const name of ["facade_c", "facade_n", "kit_c", "shop_c"] as const) { out[name] = await loader.loadAsync(`${base}look/${name}.ktx2`); out[name].minFilter = THREE.LinearMipmapLinearFilter; out[name].anisotropy = 8; }
  return out;
}

/** Vết ố của tường: nước chảy từ mép mái, chân tường ẩm, vệt dọc, mảng loang. `weather` 0 là mới, 1 là rất cũ. */
const WALL = `${STONE}
  vec3 wallTone(vec2 at, float above, float under, float weather) {
    vec3 fine = texture2D(tMacro, at / 1.7).rgb, wide = texture2D(tMacro, at / 11.0).rgb;
    float run = texture2D(tMacro, vec2(at.x / 2.7, at.y / 41.0)).g, drip = smoothstep(0.42, 0.75, run + (fine.b - 0.5) * 0.25);
    float grime = drip * (0.22 + 0.75 * exp(-max(under, 0.0) / 1.6)) + 0.7 * exp(-max(above, 0.0) / 0.55) * (0.5 + fine.g) + smoothstep(0.5, 0.8, wide.g) * 0.55;
    return mix(vec3(1.0), vec3(0.40, 0.385, 0.35), clamp(grime * weather, 0.0, 0.85)) * (1.0 + (fine.b - 0.5) * 0.12 + (wide.r - 0.5) * 0.22);
  }
  /** Ngói: hàng 0,28 m, viên rộng 0,2 m, sẫm ở mép dưới. */
  vec3 tileTone(vec2 at, inout vec3 bump, vec3 along) {
    vec2 t = vec2(at.x / 0.2, at.y / 0.28); t.x += 0.5 * mod(floor(t.y), 2.0); vec2 f = fract(t); float seen = 1.0 - smoothstep(0.25, 0.8, max(fwidth(at.x) / 0.2, fwidth(at.y) / 0.28));
    float round_ = f.x * 2.0 - 1.0; bump = normalize(bump + along * round_ * 0.55 * seen);
    return vec3(mix(1.0, (0.80 + 0.3 * hash21(floor(t))) * mix(0.45, 1.0, smoothstep(0.0, 0.22, f.y)) * mix(1.0, 0.62, smoothstep(0.65, 1.0, abs(round_))), seen));
  }
  /** Tôn sóng: sóng 0,2 m, vệt gỉ dọc theo dốc. */
  vec3 sheetTone(vec2 at, inout vec3 bump, vec3 along) {
    float seen = 1.0 - smoothstep(0.25, 0.8, fwidth(at.x) / 0.2), w = at.x / 0.2 * 6.2832; bump = normalize(bump + along * cos(w) * 0.5 * seen);
    float rust = smoothstep(0.55, 0.8, texture2D(tMacro, vec2(at.x / 3.1, at.y / 23.0)).g); return mix(vec3(1.0 + 0.12 * sin(w) * seen), vec3(0.75, 0.48, 0.34), rust * 0.6);
  }
  /** Mái bằng láng xi măng: mỗi nhà lấy một góc xoay và một chỗ khác nhau của ảnh nhiễu, trộn hai cỡ không chia hết cho nhau, hạt mịn tan dần khi nhìn từ cao. */
  vec3 flatRoofTone(vec2 at, float own) {
    float a = own * 2.399, c = cos(a), s = sin(a); vec2 q = mat2(c, -s, s, c) * at + own * vec2(17.3, 9.1);
    vec3 big = textureLod(tMacro, q / 47.0, 1.0).rgb, mid = texture2D(tMacro, q.yx / 19.7 + 0.31).rgb; float close = 1.0 - smoothstep(0.02, 0.12, fwidth(at.x) + fwidth(at.y));
    float stain = smoothstep(0.42, 0.78, big.g * 0.6 + mid.r * 0.4); vec3 fine = texture2D(tMacro, q / 1.9).rgb;
    return vec3((0.86 + 0.22 * fract(own * 0.137)) * mix(1.0, 0.72, stain) * (1.0 + (fine.b - 0.5) * 0.34 * close));
  }
  vec3 alongOf(vec3 n) { vec3 t = cross(vec3(0.0, 1.0, 0.0), n); return dot(t, t) > 0.001 ? normalize(t) : vec3(1.0, 0.0, 0.0); }
`;

/**
 * Tường và mái của mọi nhà trong một lượt vẽ mỗi ô bản đồ. Mỗi đỉnh chở số gian, số tầng, ô trong bảng cửa (tools/look/facades.py);
 * shader tự đặt cửa vào giữa từng gian nên không cửa nào bị cắt ở góc nhà. Xa hơn 150 m bỏ pháp tuyến.
 */
export function createHouseMaterial(t: HouseTextures, macro: THREE.Texture): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), "nhà", macro, {
    uniforms: { tFacade: t.facade_c, tFacadeN: t.facade_n, tShop: t.shop_c },
    vertexHead: "attribute vec2 uv1; attribute vec4 _cell, _size; varying vec2 vWall; flat varying vec2 vSpan; flat varying vec4 vCell, vSize; varying float vWeather;",
    vertexBody: "vWall = uv; vSpan = uv1; vCell = _cell; vSize = _size; vWeather = color.a;",
    head: `uniform sampler2D tFacade, tFacadeN; varying vec2 vWall; flat varying vec2 vSpan; flat varying vec4 vCell, vSize; varying float vWeather;${WALL}${SHOP}`,
    body: `
      diffuseColor.a = 1.0;
      vec2 across = dFdx(vWall), down = dFdy(vWall); vec3 along = alongOf(facing);
      if (facing.y > 0.2 || facing.y < -0.5) {
        vec3 tone = vec3(1.0);
        if (vCell.x > 254.5) tone = flatRoofTone(vPlace.xz, vSize.w);
        else if (vCell.x > 253.5) { tone = tileTone(vWall, bump, along); tone *= 1.0 - 0.35 * vWeather * smoothstep(0.4, 0.7, texture2D(tMacro, vPlace.xz / 6.0).g); }
        else { tone = sheetTone(vWall, bump, along); rough = 0.55; }
        diffuseColor.rgb *= tone;
      } else {
        vec2 at = vec2(dot(vPlace.xz, along.xz), vPlace.y); vec2 w = vWall;
        float ground = vSize.x / 50.0, storey = vSize.y / 50.0, far = distance(vPlace, cameraPosition); bool upper = w.y > ground;
        float level = upper ? floor((w.y - ground) / storey) : -1.0, tall = upper ? storey : ground, y = upper ? (w.y - ground) / storey - level : w.y / ground;
        diffuseColor.rgb *= wallTone(at, w.y, vSpan.y - w.y, vWeather);
        // Vạch sàn giữa các tầng.
        if (upper && level <= vSize.z) diffuseColor.rgb *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.05 + fwidth(w.y), y * storey));
        float bays = upper ? vCell.z : vCell.w, cell = upper ? vCell.x : vCell.y;
        if (bays > 0.5 && w.y > 0.0 && level < vSize.z) {
          float bay = vSpan.x / bays, x = w.x / bay + bays * 0.5, i = floor(x);
          if (cell > 61.5 && i == floor(bays * 0.5) && bays > 2.5) cell = 58.0; // dãy cửa sổ tầng trệt có một cửa đi ở giữa
          if (cell > 59.5 && cell < 60.5 && bays > 2.5 && i != floor(bays * 0.5)) cell = 6.0; // sảnh cơ quan: một cửa ra vào, hai bên là vách kính
          bool wide = cell > 31.5 && cell < 57.5 && cell != 34.0 || cell == 60.0;
          float natural = upper ? 3.0 : 3.6, scale = wide ? bay : min(natural, bay), u = (fract(x) - 0.5) * bay / scale + 0.5;
          if (cell > 51.5 && cell < 52.5 && i >= 0.0 && i < bays && u > 0.06 && u < 0.94 && w.y < 2.75) {
            // Cửa hàng: phòng có chiều sâu. Nhà sát đường đua có biển thì cửa hàng khớp biển nằm ở node kit, đè lên chỗ này.
            float own = hash21(vec2(i * 7.0 + vSize.w, vSize.w * 0.37)), room = scale * 0.88; vec2 p = vec2((u - 0.06) * scale, w.y), size = vec2(room, 2.75), front = shopFrame(p, size, 0.0); vec3 look = vPlace - cameraPosition;
            vec3 inside = shopRoom(floor(own * 8.0), p, room, normalize(vec3(dot(look, along), look.y, -dot(look, facing))), across, down);
            diffuseColor.rgb = mix(vec3(0.03), vec3(0.10, 0.105, 0.11), front.x); glow = inside * uShop * (1.0 - front.x); shine = front.y * (1.0 - front.x) * 0.5; rough = mix(0.6, 0.08, front.y);
          } else if (i >= 0.0 && i < bays && u > 0.0 && u < 1.0) {
            float own = hash21(vec2(i * 7.0 + vSize.w, level * 13.0 + vSize.w * 0.37)), id = cell + step(0.5, own);
            vec2 size = vec2(scale, -tall) * 8.0, gx = across / size, gy = down / size;
            float lod = clamp(log2(max(min(length(gx), length(gy)), 1e-6) * 2048.0), 0.0, 7.0), pad = 0.5 * exp2(lod) / 256.0;
            vec2 spot = (vec2(mod(id, 8.0), floor(id / 8.0)) + clamp(vec2(u, 1.0 - y), pad, 1.0 - pad)) / 8.0;
            vec4 skin = textureGrad(tFacade, spot, gx, gy); float shift = fract(own * 17.3);
            // Mỗi cửa sẫm nhạt khác nhau, cánh cửa cũ thì bạc màu.
            vec3 paint = skin.rgb * (0.80 + 0.36 * shift); paint = mix(paint, vec3(dot(paint, vec3(0.3333))) * 1.15, vWeather * 0.32);
            vec4 shape = far < 150.0 ? textureGrad(tFacadeN, spot, gx, gy) : vec4(0.5, 0.5, 0.45, smoothstep(0.12, 0.03, dot(skin.rgb, vec3(0.3333))));
            diffuseColor.rgb = mix(diffuseColor.rgb, paint, skin.a);
            vec2 lean = (shape.rg * 2.0 - 1.0) * (1.0 - smoothstep(90.0, 150.0, far)) * min(1.0, skin.a * 4.0);
            bump = normalize(facing + along * lean.x * 0.9 + vec3(0.0, lean.y * 0.9, 0.0));
            rough = mix(rough, mix(shape.b, 0.12, shape.a), skin.a); shine = shape.a * skin.a;
            // Đêm: một phần cửa sổ sáng đèn, nhà vàng nhà trắng, có nhà kéo rèm.
            if (uNight > 0.0 && upper) { float lit = hash21(vec2(own * 91.0, shift * 53.0)); if (lit < 0.44 * uNight) glow = mix(vec3(1.0, 0.60, 0.27), vec3(0.90, 0.92, 0.86), step(0.72, shift)) * shine * (0.25 + 0.75 * fract(lit * 37.0)) * smoothstep(0.0, 0.5, uNight) * (0.65 + 0.35 * y) * 1.9; }
          }
        }
      }` });
}

/** Chi tiết nhô ra và công trình riêng: một chất liệu, kiểu bề mặt nằm trong alpha của màu đỉnh (tools/map/kit.py). */
export function createKitMaterial(t: HouseTextures, macro: THREE.Texture): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, alphaToCoverage: true }), "chi tiết nhà", macro, {
    uniforms: { tKit: t.kit_c, tFacade: t.facade_c, tShop: t.shop_c },
    vertexHead: "varying vec2 vPiece; flat varying float vKind;", vertexBody: "vPiece = uv; vKind = floor(color.a * 255.0 / 16.0);",
    head: `uniform sampler2D tKit, tFacade; varying vec2 vPiece; flat varying float vKind;${WALL}${SHOP}`,
    body: `
      diffuseColor.a = 1.0; vec3 along = alongOf(facing); vec2 at = abs(facing.y) > 0.6 ? vPlace.xz : vec2(dot(vPlace.xz, along.xz), vPlace.y);
      vec4 sheet = texture2D(tKit, vPiece);
      if (vKind == 1.0) { float a = sheet.a; a = clamp((a - 0.5) / max(fwidth(a), 0.0001) + 0.5, 0.0, 1.0); if (a < 0.05) discard; diffuseColor = vec4(diffuseColor.rgb * sheet.rgb, a); rough = 0.6; // Biển hiệu sáng đèn; lan can, bạt che nằm ở phần dưới của bảng.
        if (uNight > 0.0 && vPiece.y < 0.8125) glow = diffuseColor.rgb * smoothstep(0.1, 0.8, uNight) * 1.7; }
      else if (vKind == 0.0) diffuseColor.rgb *= wallTone(at, 9.0, 1.2, 0.55);
      else if (vKind == 2.0) diffuseColor.rgb *= tileTone(vPiece, bump, along) * stoneTone(at);
      else if (vKind == 3.0) { diffuseColor.rgb *= sheetTone(vPiece, bump, along); rough = 0.5; }
      else if (vKind == 4.0) { diffuseColor.rgb *= stoneTone(at) * mix(1.0, 0.68, smoothstep(0.40, 0.74, texture2D(tMacro, at / 5.3 + 0.37).g)) * mix(1.0, 0.86, smoothstep(0.45, 0.7, texture2D(tMacro, at.yx / 2.1).r)); }
      else if (vKind == 9.0) { vec4 door = texture2D(tFacade, vPiece); diffuseColor.rgb = mix(diffuseColor.rgb * wallTone(at, 9.0, 1.4, 0.35), door.rgb, door.a); shine = door.a * smoothstep(0.13, 0.04, dot(door.rgb, vec3(0.3333))); rough = mix(0.85, 0.15, shine); }
      else if (vKind == 10.0) {
        // Cửa hàng khớp biển hiệu: màu đỉnh chở kiểu, bề ngang, cửa mở hay kính (tools/map/houses.py); uv tính bằng mét.
        vec3 code = floor(vColor.rgb * 255.0 + 0.5); vec2 size = vec2(code.y / 40.0, 2.75), front = shopFrame(vPiece, size, code.z); vec3 look = vPlace - cameraPosition;
        vec3 inside = shopRoom(code.x, vPiece, size.x, normalize(vec3(dot(look, along), look.y, -dot(look, facing))), dFdx(vPiece), dFdy(vPiece));
        diffuseColor.rgb = mix(vec3(0.03), vec3(0.10, 0.105, 0.11), front.x); glow = inside * uShop * (1.0 - front.x); shine = front.y * (1.0 - front.x) * 0.5; rough = mix(0.6, 0.08, front.y);
      }
      else if (vKind == 6.0) { rough = 0.1; shine = 1.0; }
      else { diffuseColor.rgb *= 0.92 + 0.16 * texture2D(tMacro, at / 2.0).g; rough = 0.62; }` });
}

const AC_FACE = 0.045;
/** Cục nóng: hộp trắng ngà, lồng quạt tròn sẫm. Alpha 5,5/16 là mã sơn trơn của kit. */
function acGeometry(): THREE.BufferGeometry {
  const p: number[] = [], c: number[] = [], add = (points: number[][], tone: number[]) => { for (const q of points) { p.push(...q); c.push(...tone, 0.345); } };
  const [w, h, d] = [0.4, 0.29, 0.15], v = (x: number, y: number, z: number) => [x * w, y * h, z * d], box: [number[], number[], number[], number[]][] = [
    [v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)], [v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), v(-1, 1, -1)], [v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1)], [v(1, -1, 1), v(1, -1, -1), v(1, 1, -1), v(1, 1, 1)], [v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1)]];
  for (const [a, b, e, f] of box) add([a, b, e, a, e, f], [0.62, 0.6, 0.54]);
  for (let i = 0; i < 10; i += 1) { const [a, b] = [i, i + 1].map((k) => (k / 10) * Math.PI * 2) as [number, number], r = 0.23, o = -0.1, z = d + 0.012; add([[o, 0, z], [o + Math.cos(a) * r, Math.sin(a) * r, z], [o + Math.cos(b) * r, Math.sin(b) * r, z]], [0.07, 0.075, 0.08]); add([[o, 0, z + 0.008], [o + Math.cos(a) * AC_FACE, Math.sin(a) * AC_FACE, z + 0.008], [o + Math.cos(b) * AC_FACE, Math.sin(b) * AC_FACE, z + 0.008]], [0.4, 0.4, 0.38]); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(c, 4)); g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); g.computeVertexNormals(); return g;
}

/** Bồn nước inox nằm ngang trên giá sắt. */
function tankGeometry(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.5, 0.5, 1.5, 12).toNonIndexed(); body.rotateZ(Math.PI / 2); body.translate(0, 1.0, 0);
  const legs = new THREE.BoxGeometry(1.1, 0.55, 0.8).toNonIndexed(); legs.translate(0, 0.28, 0);
  const g = new THREE.BufferGeometry(), join = (name: "position" | "normal" | "uv", size: number) => { const a = body.getAttribute(name).array, b = legs.getAttribute(name).array, out = new Float32Array(a.length + b.length); out.set(a); out.set(b, a.length); g.setAttribute(name, new THREE.BufferAttribute(out, size)); };
  join("position", 3); join("normal", 3); join("uv", 2);
  const n = body.getAttribute("position").count, m = legs.getAttribute("position").count, color = new Float32Array((n + m) * 4); for (let i = 0; i < n + m; i += 1) color.set(i < n ? [0.56, 0.58, 0.6, 0.345] : [0.08, 0.085, 0.09, 0.345], i * 4);
  g.setAttribute("color", new THREE.BufferAttribute(color, 4)); return g;
}

const SEGMENTS = 6;
/** Cục nóng và bồn nước vẽ bằng instancing, dây điện là một lưới đường. Ba lượt vẽ cho cả tuyến. */
export function createHouseProps(file: HouseFile, material: THREE.Material): THREE.Group {
  const group = new THREE.Group(), place = new THREE.Object3D();
  for (const [geometry, spots] of [[acGeometry(), file.ac], [tankGeometry(), file.tanks]] as const) {
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    spots.forEach(([x, y, z, yaw], i) => { place.position.set(x!, y!, z!); place.rotation.y = yaw!; place.updateMatrix(); mesh.setMatrixAt(i, place.matrix); });
    mesh.computeBoundingSphere(); mesh.receiveShadow = true; group.add(mesh);
  }
  const points = new Float32Array(file.wires.length * SEGMENTS * 6); let k = 0;
  for (const [ax, ay, az, bx, by, bz, sag] of file.wires as [number, number, number, number, number, number, number][]) {
    const at = (t: number): [number, number, number] => [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
    for (let i = 0; i < SEGMENTS; i += 1) { points.set(at(i / SEGMENTS), k); points.set(at((i + 1) / SEGMENTS), k + 3); k += 6; }
  }
  const wires = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: "#17181a", transparent: true, opacity: 0.75 }));
  wires.geometry.setAttribute("position", new THREE.BufferAttribute(points, 3)); group.add(wires); return group;
}
