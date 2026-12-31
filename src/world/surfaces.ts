import * as THREE from "three";
import type { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { AMBIENT, AMBIENT_HEAD } from "./ambient";

/**
 * Chất liệu mặt đất. Lưới của map không có UV: mọi ảnh đặt theo tọa độ thật (mét), đúng cỡ ngoài đời, khít qua ranh giới các ô.
 * Ảnh chi tiết có màu trung bình 0,5 và được nhân với màu của map, xem tools/look/surfaces.py.
 */
export type SurfaceName = "road" | "sidewalk" | "ground" | "water" | "bridge" | "marking" | "building" | "kit";
export type SurfaceTextures = Record<"asphalt_c" | "asphalt_n" | "paving_c" | "paving_n" | "grass_c" | "grass_n" | "macro" | "decal_c" | "decal_n", THREE.Texture>;

const TEXTURES = ["asphalt_c", "asphalt_n", "paving_c", "paving_n", "grass_c", "grass_n", "macro", "decal_c", "decal_n"] as const;

/** Tải lần lượt từng ảnh để không dồn bộ nhớ lúc giải mã. */
export async function loadSurfaceTextures(loader: KTX2Loader, base: string): Promise<SurfaceTextures> {
  const out = {} as SurfaceTextures;
  for (const name of TEXTURES) {
    const texture = out[name] = await loader.loadAsync(`${base}look/${name}.ktx2`);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  return out;
}

const HEAD = `
  uniform sampler2D tMacro; varying vec3 vPlace; varying vec3 vUpward;
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  const float GREY = 0.226; // trung bình tuyến tính của ảnh chi tiết
  const mat2 TURN = mat2(0.7986, -0.6018, 0.6018, 0.7986);
  vec3 lift(vec2 n, float strength) { return normalize(vec3((n.x - 0.5) * 2.0 * strength, 1.0, -(n.y - 0.5) * 2.0 * strength)); }
`;
/** Mặt đường ướt: sẫm lại, bóng lên; chỗ trũng đọng vũng, có vòng sóng của giọt mưa. */
export const WET = `
  vec2 rings(vec2 at) {
    vec2 sum = vec2(0.0); for (int i = 0; i < 2; i++) { vec2 g = at / 0.42 + float(i) * 0.37, id = floor(g); float t = uTime * 1.3 + hash21(id + float(i) * 9.0) * 7.0, beat = fract(t); vec2 c = vec2(hash21(id + floor(t)), hash21(id + floor(t) + 4.7)) * 0.5 + 0.25, d = fract(g) - c; float r = length(d), w = sin((r - beat * 0.45) * 55.0) * smoothstep(0.07, 0.0, abs(r - beat * 0.45)) * (1.0 - beat); sum += d / max(r, 0.01) * w; }
    return sum;
  }
  /** Ảnh soi đã qua tone mapping; đổi ngược gần đúng về độ sáng của cảnh. */
  vec3 mirrorAt(vec2 at) { vec3 c = texture2D(tMirror, clamp(at, 0.002, 0.998)).rgb; return c * c * (0.55 + 1.1 * c); }
  void soak(inout vec3 albedo, inout vec3 up, inout float rough, inout vec3 glow, float bias) {
    if (uWet < 0.01) return; vec2 at = vPlace.xz; float low = texture2D(tMacro, at / 19.0).g * 0.55 + texture2D(tMacro, TURN * at / 7.3).r * 0.45, pool = smoothstep(0.545, 0.60, low + bias) * uWet; vec3 look = cameraPosition - vPlace; float far = length(look); look /= far;
    albedo *= mix(1.0, 0.52, uWet) * mix(1.0, 0.55, pool); rough = mix(rough, 0.30, uWet * 0.85); vec3 grain = up;
    vec2 ring = pool > 0.0 && far < 28.0 ? rings(at) * (1.0 - far / 28.0) * 0.11 : vec2(0.0); up = normalize(mix(mix(up, vec3(0.0, 1.0, 0.0), 0.35 * uWet), vec3(ring.x, 1.0, ring.y), pool));
    if (uMirrored > 0.5) {
      // Vũng nước soi rõ; nhựa ướt chỉ soi nhòe theo chiều dọc và mạnh dần ở góc sát.
      vec4 spot = uMirror * vec4(vPlace, 1.0); vec2 p = spot.xy / spot.w; float fresnel = 0.04 + 0.90 * pow(1.0 - clamp(look.y, 0.0, 1.0), 4.0), blur = mix(0.055, 0.004, pool); vec2 push = mix(grain.xz * 0.05, ring * 0.10, pool);
      vec3 sum = vec3(0.0); for (int i = 0; i < 5; i++) sum += mirrorAt(p + push + vec2((float(i) - 2.0) * 0.18, float(i) - 2.0) * 0.5 * blur);
      glow += sum / 5.0 * fresnel * mix(0.42, 1.0, pool) * uWet; albedo *= 1.0 - 0.5 * fresnel; rough = mix(rough, 0.85, 0.75 + 0.25 * pool); // đã soi bằng ảnh gương thì thôi soi trời
    } else rough = mix(rough, 0.045, pool);
  }
`;

/** Nhựa đường: trộn hai lần lấy ảnh lệch góc theo một mảng nhiễu, nên không thấy ô lặp; thêm loang lổ cỡ 30 m và 80 m. */
const ASPHALT = `
  uniform sampler2D tAsphalt, tAsphaltN;
  void asphalt(vec2 at, out vec3 tone, out vec3 up, out float rough) {
    vec2 a = at / 4.04, b = TURN * at / 4.04 + 0.37;
    vec4 wide = texture2D(tMacro, TURN * at / 83.0); vec4 mid = texture2D(tMacro, at / 31.0);
    float pick = smoothstep(0.4, 0.6, texture2D(tMacro, at / 57.0).g);
    vec3 grain = mix(texture2D(tAsphalt, a).rgb, texture2D(tAsphalt, b).rgb, pick);
    vec3 na = texture2D(tAsphaltN, a).rgb, nb = texture2D(tAsphaltN, b).rgb;
    vec3 la = lift(na.rg, 0.9), lb = lift(nb.rg, 0.9); lb.xz = lb.xz * TURN;
    up = normalize(mix(la, lb, pick));
    float blotch = (mid.r - 0.5) * 0.75 + (wide.r - 0.5) * 0.6 + (wide.g - 0.5) * 0.22;
    tone = grain / GREY * (1.0 + blotch);
    rough = clamp(mix(na.b, nb.b, pick) - 0.1 - 0.12 * wide.g, 0.55, 1.0);
  }
`;

/** Màu cỏ tại một điểm, dùng chung cho thảm và khóm cỏ: chỗ xanh non, chỗ hơi úa, đổi rất dần. */
export const TURF = `
  vec3 turfAt(vec2 at) {
    float wide = textureLod(tMacro, mat2(0.7986, -0.6018, 0.6018, 0.7986) * at / 61.0, 2.0).g, near = textureLod(tMacro, at / 23.0, 2.0).g;
    return mix(vec3(0.070, 0.112, 0.026), vec3(0.112, 0.138, 0.040), wide) * (0.88 + 0.24 * near);
  }
`;

interface Recipe { uniforms: Record<string, THREE.Texture>; vertexHead?: string; vertexBody?: string; head: string; /** Sửa `diffuseColor`, đặt `bump` (pháp tuyến theo trục thế giới), `rough`, `shine` (0..1, kính) và `glow` (ánh sáng tự phát). */ body: string }

export const patch = (material: THREE.MeshStandardMaterial, name: string, macro: THREE.Texture, { uniforms, vertexHead = "", vertexBody = "", head, body }: Recipe): THREE.MeshStandardMaterial => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tMacro = { value: macro }; Object.assign(shader.uniforms, AMBIENT);
    for (const [key, value] of Object.entries(uniforms)) shader.uniforms[key] = { value };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\nvarying vec3 vPlace; varying vec3 vUpward;${vertexHead}`)
      .replace("#include <project_vertex>", `#include <project_vertex>
#ifdef USE_INSTANCING
  mat4 put = modelMatrix * instanceMatrix;
#else
  mat4 put = modelMatrix;
#endif
vPlace = (put * vec4(transformed, 1.0)).xyz; vUpward = mat3(put) * normal;${vertexBody}`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${AMBIENT_HEAD}${HEAD}${head}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\nvec3 facing = normalize(vUpward), bump = facing; vec3 glow = vec3(0.0); float rough = roughness, shine = 0.0;\n${body}`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rough;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += glow;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metalness + shine * 0.35;")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(bump, 0.0)).xyz);");
  };
  material.customProgramCacheKey = () => name;
  return material;
};

/** Đá granit và xi măng: hạt mịn lấy từ ảnh nhiễu, dùng cho bó vỉa, kè, mặt đứng. */
export const STONE = `
  vec3 stoneTone(vec2 at) {
    vec3 fine = texture2D(tMacro, at / 1.3).rgb, wide = texture2D(tMacro, at / 9.0).rgb;
    return vec3(1.0 + (fine.b - 0.5) * 0.42 + (wide.g - 0.5) * 0.3);
  }
`;

export function createSurfaces(t: SurfaceTextures, anisotropy: number, water: THREE.Material, building: THREE.Material, kit: THREE.Material): Record<SurfaceName, THREE.Material> {
  setAnisotropy(t, anisotropy);
  const plain = (options: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, ...options });
  const asphalt = { tAsphalt: t.asphalt_c, tAsphaltN: t.asphalt_n };
  return {
    road: patch(plain(), "đường", t.macro, { uniforms: asphalt, head: ASPHALT + WET, body: `
      vec3 tone; asphalt(vPlace.xz, tone, bump, rough); diffuseColor.rgb *= tone; soak(diffuseColor.rgb, bump, rough, glow, 0.0);` }),
    // Vạch sơn mòn: chỗ đá nhô lên và chỗ bánh xe hay qua thì tróc sơn, lộ nhựa bên dưới.
    marking: patch(plain({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), "vạch", t.macro, { uniforms: asphalt, head: ASPHALT + WET, body: `
      vec3 tone; asphalt(vPlace.xz, tone, bump, rough);
      float worn = texture2D(tMacro, vPlace.xz / 2.3).b * 0.55 + texture2D(tMacro, vPlace.xz / 17.0).g * 0.5 + (tone.g - 1.0) * 0.16;
      float bare = smoothstep(0.56, 0.72, worn);
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.86 + 0.14 * min(tone.g, 1.4)), vec3(0.088, 0.09, 0.096) * tone, 0.14 + 0.72 * bare);
      rough = mix(0.62, rough, bare); soak(diffuseColor.rgb, bump, rough, glow, 0.0);` }),
    sidewalk: patch(plain(), "vỉa hè", t.macro, { uniforms: { tPaving: t.paving_c, tPavingN: t.paving_n }, head: `uniform sampler2D tPaving, tPavingN;${STONE}${WET}`, body: `
      if (facing.y > 0.5) {
        // Gạch 40 x 40 cm, mỗi viên đậm nhạt khác nhau, có viên bị thay.
        vec2 at = vPlace.xz / 2.0; vec4 skin = texture2D(tPavingN, at);
        vec2 slab = floor(vPlace.xz / 0.4 + 0.04); float own = hash21(slab);
        float wide = texture2D(tMacro, vPlace.xz / 43.0).g, dirt = texture2D(tMacro, TURN * vPlace.xz / 13.0).g;
        vec3 grey = vec3(dot(diffuseColor.rgb, vec3(0.3333))); 
        diffuseColor.rgb = mix(grey, diffuseColor.rgb, 0.55) * texture2D(tPaving, at).rgb / GREY * (0.90 + 0.17 * own + step(0.965, own) * 0.18) * (0.80 + 0.26 * wide + 0.16 * dirt);
        bump = lift(skin.rg, 0.8); rough = clamp(skin.b, 0.5, 0.95); soak(diffuseColor.rgb, bump, rough, glow, -0.03);
      } else {
        vec2 at = vec2(abs(facing.x) > abs(facing.z) ? vPlace.z : vPlace.x, vPlace.y);
        diffuseColor.rgb *= stoneTone(at);
      }` }),
    ground: patch(plain(), "đất", t.macro, { uniforms: { tGrass: t.grass_c, tGrassN: t.grass_n, ...asphalt }, head: `uniform sampler2D tGrass, tGrassN;${ASPHALT}${TURF}${WET}`, body: `
      if (diffuseColor.g > diffuseColor.r) {
        vec2 at = vPlace.xz / 2.0, other = TURN * vPlace.xz / 2.6 + 0.2;
        float pick = smoothstep(0.35, 0.65, texture2D(tMacro, vPlace.xz / 23.0).g);
        vec3 blades = mix(texture2D(tGrass, at).rgb, texture2D(tGrass, other).rgb, pick);
        diffuseColor.rgb = turfAt(vPlace.xz) * mix(vec3(1.0), blades / GREY, 0.8);
        bump = lift(texture2D(tGrassN, at).rg, 0.9); rough = mix(0.95, 0.7, uWet);
      } else { vec3 tone; asphalt(vPlace.xz * 1.3, tone, bump, rough); diffuseColor.rgb *= mix(vec3(1.0), tone, 0.8); soak(diffuseColor.rgb, bump, rough, glow, 0.0); }` }),
    bridge: patch(plain(), "cầu", t.macro, { uniforms: {}, head: STONE, body: `
      diffuseColor.rgb *= stoneTone(abs(facing.y) > 0.5 ? vPlace.xz : vec2(vPlace.x + vPlace.z, vPlace.y));` }),
    water, building, kit,
  };
}

export function setAnisotropy(textures: SurfaceTextures, anisotropy: number): void {
  for (const texture of Object.values(textures)) if (texture.anisotropy !== anisotropy) { texture.anisotropy = anisotropy; texture.needsUpdate = true; }
}

/** Đá xây có mạch: uv tính bằng viên. Mặt trên của bó vỉa sáng hơn vì mòn. */
export function createStone(t: SurfaceTextures, waterLevel: number): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  material.defines = { ...material.defines, USE_UV: "" };
  return patch(material, "đá", t.macro, { uniforms: {}, head: STONE, body: `
    vec2 block = fract(vUv), width = max(fwidth(vUv), vec2(0.0001)), edge = min(block, 1.0 - block);
    float own = hash21(floor(vUv) + 7.0);
    // Mạch rộng 8 mm; nhìn xa thì nhạt dần thay vì nhấp nháy.
    vec2 seam = (1.0 - smoothstep(vec2(0.006), vec2(0.012) + width, edge)) * clamp(0.02 / width, 0.0, 1.0);
    vec2 at = facing.y > 0.5 ? vPlace.xz : vec2(vPlace.x + vPlace.z, vPlace.y);
    diffuseColor.rgb *= stoneTone(at) * (0.88 + 0.2 * own) * (1.0 - 0.55 * max(seam.x, seam.y));
    // Chân kè ngâm nước: rêu xanh đen bám cao chừng 35 cm.
    float moss = 1.0 - smoothstep(${(waterLevel + 0.1).toFixed(2)}, ${(waterLevel + 0.5).toFixed(2)}, vPlace.y + (texture2D(tMacro, at / 3.0).g - 0.5) * 0.35);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.06, 0.03), moss * 0.85); if (facing.y > 0.5) { diffuseColor.rgb *= mix(1.0, 0.62, uWet); rough = mix(rough, 0.3, uWet); }` });
}

/** Nắp cống, vết vá, dầu, vệt bánh: nằm trong một bảng ảnh 4 x 4. */
export function createDecals(t: SurfaceTextures): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map: t.decal_c, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tDecalN = { value: t.decal_n }; shader.uniforms.uWet = AMBIENT.uWet;
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D tDecalN; uniform float uWet;")
      .replace("#include <roughnessmap_fragment>", "vec3 skin = texture2D(tDecalN, vMapUv).rgb; float roughnessFactor = mix(skin.b, 0.3, uWet * 0.8); diffuseColor.rgb *= mix(1.0, 0.6, uWet);")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(skin.r - 0.5, 0.5, 0.5 - skin.g, 0.0)).xyz);");
  };
  material.customProgramCacheKey = () => "chi tiết đường";
  return material;
}
