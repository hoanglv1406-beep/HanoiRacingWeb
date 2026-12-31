import * as THREE from "three";
import type { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { castInstanced } from "../vehicle/carLod";
import type { QualitySpec } from "../view/quality";
import { SUN } from "../view/sky";
import type { DressFile } from "./dress";
import { MIRRORED } from "./lake";
import type { Manifest } from "./mapData";
import { TURF } from "./surfaces";
import { lakeLamp, shoreRock, stoneBench, streetLamp } from "./streetProps";
import { buildTree, packShapes, SHAPES, shapeOf, TREE_HEIGHT, type TreeModel, unpackShapes } from "./treeShapes";

/** Chỉ dựng lại danh sách khi camera đã đi chừng này mét. */
const REFRESH = 2.5;
const LAMP_RANGE = 320, BENCH_RANGE = 130, FLOWER_RANGE_FACTOR = 1.5;
/** Khung ảnh phẳng của cây mẫu: rộng và cao (m). */
const FRAME = 13.6, FRAME_PIXELS = 512;
/** Khóm cỏ cách nhau (m). */
const GRASS_STEP = 0.29;
/** Nền chỉ tải trong bán kính này quanh xe: xa hơn thì cây cũng ẩn, không để lơ lửng. */
const REACH = 700, GRASS_HALF = 100;
/** Lá không bóng: bỏ phần phản chiếu, nếu không mép tán ngả xám theo màu trời. */
const MATTE = "#include <lights_physical_fragment>\nmaterial.specularColor = material.specularColorBlended = vec3(0.0); material.specularF90 = 0.0;";

/** Ảnh vỏ cây có độ sáng trung bình 0,5 nên màu nhân vào phải gấp đôi màu thật. */
const BARK = new THREE.Color(0.50, 0.43, 0.34);

type Texture = "leaf_c" | "bark_c" | "bark_n" | "small_c";
export type FoliageTextures = Record<Texture | "lawn", THREE.Texture>;
export async function loadFoliageTextures(loader: KTX2Loader, base: string): Promise<FoliageTextures> {
  const out = {} as FoliageTextures;
  for (const name of ["leaf_c", "bark_c", "bark_n", "small_c"] as const) out[name] = await loader.loadAsync(`${base}look/${name}.ktx2`);
  out.bark_c.wrapS = out.bark_c.wrapT = out.bark_n.wrapS = out.bark_n.wrapT = THREE.RepeatWrapping;
  out.lawn = await new THREE.TextureLoader().loadAsync(`${base}look/lawn.png`);
  Object.assign(out.lawn, { flipY: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  return out;
}

/** Tập các vật giống nhau, mỗi lần làm mới chọn ra những vật ở gần. */
interface Pool { matrices: Float32Array; tints: Float32Array | null; /** Dáng của từng cây. */ shapes: Float32Array | null; x: Float32Array; z: Float32Array; count: number; /** Mức nào vẽ ở khoảng cách nào. */ levels: { from: number; to: number; /** Đổ bóng: phải có cả khi cây ở sau lưng. */ around?: boolean; meshes: THREE.InstancedMesh[] }[] }

const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, size: number, tinted: boolean): THREE.InstancedMesh => {
  const mesh = new THREE.InstancedMesh(geometry, material, size);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.count = 0; mesh.visible = false;
  if (tinted) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  return mesh;
};

/** Cây, cột đèn, ghế đá, hoa, cỏ. Mọi thứ vẽ bằng instancing; cây xa là ảnh phẳng chụp từ chính cây mẫu. */
export class Foliage {
  readonly group = new THREE.Group();
  private readonly pools: Pool[] = [];
  private readonly trees: Pool;
  private readonly flowers: Pool;
  private readonly time = { value: 0 };
  private far = 90;
  private readonly cut = { value: 90 };
  private readonly grassAt = { value: new THREE.Vector4(0, 0, 40, 0) };
  private readonly grass: THREE.InstancedMesh;
  /** Bật trong lúc tải: vẽ thử mọi thứ một lần để shader và ảnh nằm sẵn trên GPU, không khựng giữa cuộc đua. */
  warming = true;
  private readonly view = new THREE.Vector2();
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private readonly look = new THREE.Vector3();

  constructor(file: DressFile, textures: FoliageTextures, manifest: Manifest, renderer: THREE.WebGLRenderer, macro: THREE.Texture) {
    const all = Object.values(file.tiles), trees = all.flatMap((tile) => tile.trees ?? []);
    const { leaf, wood } = this.treeMaterials(textures), up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3(), lean = new THREE.Quaternion(), yaw = new THREE.Quaternion(), matrix = new THREE.Matrix4(), at = new THREE.Vector3(), scale = new THREE.Vector3();
    const models = SHAPES.map((shape, i) => buildTree(shape, 40 + i * 7));
    const luck = (seed: number, k: number): number => { const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    // Sắc lá từng cây: đậm nhạt, và ngả vàng hoặc ngả lam.
    const tintOf = (seed: number): [number, number, number] => { const bright = 0.74 + 0.34 * luck(seed, 1), warm = luck(seed, 2) - 0.42; return [bright * (1.0 + 0.2 * warm), bright * 0.95, bright * (1.22 - 0.3 * warm)]; };
    const flat: { matrices: number[]; cells: number[]; tints: number[] } = { matrices: [], cells: [], tints: [] }, pool = this.trees = this.pool(trees.length, true);
    trees.forEach(([x, y, z, height, heading, tilt, kind], i) => {
      const h = heading! * Math.PI / 180, s = height! / 100 / TREE_HEIGHT * (0.90 + 0.2 * luck(i, 3)), wide = s * (0.88 + 0.28 * luck(i, 4)), shape = shapeOf(kind!, luck(i, 5)), tint = tintOf(i);
      lean.setFromAxisAngle(axis.set(-Math.cos(h), 0, -Math.sin(h)), tilt! * Math.PI / 180); yaw.setFromAxisAngle(up, luck(i, 6) * 6.2832);
      at.set(x! / 100, y! / 100, z! / 100); matrix.compose(at, lean.multiply(yaw), scale.set(wide, s, wide)); this.put(pool, i, matrix, tint); pool.shapes![i] = shape;
      flat.matrices.push(...matrix.compose(at, yaw.identity(), scale.set(wide, s, wide)).elements); flat.cells.push(shape); flat.tints.push(...tint);
    });
    // Mức gần có thể có vài chục cây, mức vừa vài trăm; bóng đổ luôn dùng lưới vừa. Cả sáu dáng chung một lượt vẽ.
    const woods = (["near", "mid"] as const).map((level) => packShapes(models.map((model) => model[level].wood))), leaves = (["near", "mid"] as const).map((level) => packShapes(models.map((model) => model[level].leaf))), shades = packShapes(models.map(({ shade }) => shade));
    const draw = ({ texture, geometry }: ReturnType<typeof packShapes>, material: THREE.Material, size: number, tinted: boolean) => { const mesh = instanced(geometry.clone(), this.shaped(material, texture), size, tinted); mesh.geometry.setAttribute("shape", new THREE.InstancedBufferAttribute(new Float32Array(size), 1).setUsage(THREE.DynamicDrawUsage)); return mesh; };
    for (const level of [0, 1] as const) pool.levels.push({ from: 0, to: 0, meshes: [draw(leaves[level]!, leaf, level ? 900 : 200, true), draw(woods[level]!, wood, level ? 900 : 200, false)] });
    const casters = [draw(shades, this.hidden, 900, false), draw(woods[1]!, this.hidden, 900, false)];
    casters.forEach((mesh, i) => { castInstanced(mesh, i ? {} : { map: textures.leaf_c, alphaTest: 0.42, side: THREE.DoubleSide }); mesh.customDepthMaterial = this.shaped(mesh.customDepthMaterial!, i ? woods[1]!.texture : shades.texture); });
    pool.levels.push({ from: 0, to: 0, around: true, meshes: casters });
    this.group.add(this.impostors(models.map(({ near }) => near), textures, flat, renderer));

    // ---- cột đèn, ghế đá
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }), stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
    const simple = (items: number[][], geometry: THREE.BufferGeometry, material: THREE.Material, range: number, size: number) => {
      const pool = this.pool(items.length, false);
      items.forEach(([x, y, z, heading], i) => { const h = heading! * Math.PI / 180; this.put(pool, i, matrix.makeRotationY(Math.atan2(Math.sin(h), -Math.cos(h))).setPosition(x! / 100, y! / 100, z! / 100)); });
      const mesh = instanced(geometry, material, Math.min(items.length, size), false); castInstanced(mesh); pool.levels.push({ from: 0, to: range, meshes: [mesh] }); this.pools.push(pool);
    };
    const lamps = all.flatMap((tile) => tile.lamps ?? []);
    simple(lamps.filter((l) => l[4] === 0), streetLamp(), metal, LAMP_RANGE, 200); simple(lamps.filter((l) => l[4] === 1), lakeLamp(), metal, LAMP_RANGE, 100);
    simple(all.flatMap((tile) => tile.benches ?? []), stoneBench(), stone, BENCH_RANGE, 90);

    // ---- đá quanh đảo Tháp Rùa
    const rocks = all.flatMap((tile) => tile.rocks ?? []), pile = new THREE.InstancedMesh(shoreRock(), stone, rocks.length), turned = new THREE.Object3D();
    rocks.forEach(([x, y, z, size, turn], i) => { const s = size! / 100; turned.position.set(x! / 100, y! / 100, z! / 100); turned.rotation.set(luck(i, 7) * 0.5, turn! * Math.PI / 180, luck(i, 8) * 0.5); turned.scale.set(s * (0.9 + 0.5 * luck(i, 9)), s * (0.6 + 0.35 * luck(i, 10)), s); turned.updateMatrix(); pile.setMatrixAt(i, turned.matrix); });
    pile.computeBoundingSphere(); pile.castShadow = pile.receiveShadow = true; pile.layers.enable(MIRRORED); this.group.add(pile);

    // ---- hoa và cỏ nước
    const small = this.smallMaterial(textures, false), bunches = all.flatMap((tile) => tile.flowers ?? []);
    this.flowers = this.pool(bunches.length, false);
    bunches.forEach(([x, y, z, size, kind], i) => {
      const s = size! / 100 * 0.62; matrix.makeRotationY(i * 1.7).scale(scale.set(s, s, s)).setPosition(x! / 100, y! / 100 + 0.02, z! / 100);
      this.put(this.flowers, i, matrix); this.flowers.matrices[i * 16 + 3] = kind!; // ô trống trong ma trận chở loại hoa
    });
    this.flowers.levels.push({ from: 0, to: 60, meshes: [instanced(crossed(), small, 6000, false)] }); this.pools.push(this.flowers);
    for (const pool of [this.trees, ...this.pools]) for (const { meshes } of pool.levels) this.group.add(...meshes);

    this.grass = this.lawn(file, textures, macro, manifest); this.group.add(this.grass);
  }

  private readonly hidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

  private pool(count: number, tinted: boolean): Pool { return { matrices: new Float32Array(count * 16), tints: tinted ? new Float32Array(count * 3) : null, shapes: tinted ? new Float32Array(count) : null, x: new Float32Array(count), z: new Float32Array(count), count, levels: [] }; }
  private put(pool: Pool, i: number, matrix: THREE.Matrix4, tint?: [number, number, number]): void { matrix.toArray(pool.matrices, i * 16); pool.x[i] = matrix.elements[12]!; pool.z[i] = matrix.elements[14]!; if (tint) pool.tints!.set(tint, i * 3); }

  /** Bản sao của vật liệu, lấy hình cây từ ảnh dữ liệu của packShapes. */
  private shaped<T extends THREE.Material>(material: T, texture: THREE.DataTexture): T {
    const own = material.clone() as T, rows = texture.image.height / SHAPES.length, before = material.onBeforeCompile;
    own.onBeforeCompile = (shader, renderer) => { before.call(own, shader, renderer); shader.uniforms.shapes = { value: texture }; shader.vertexShader = unpackShapes(shader.vertexShader, rows); };
    const key = material.customProgramCacheKey(); own.customProgramCacheKey = () => `${key} ${rows} dáng`;
    return own;
  }

  private treeMaterials(t: FoliageTextures): { leaf: THREE.Material; wood: THREE.Material } {
    const leaf = new THREE.MeshStandardMaterial({ map: t.leaf_c, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: true, roughness: 0.72, envMapIntensity: 1.15 });
    leaf.forceSinglePass = true;
    leaf.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { time: this.time, sunWay: { value: SUN } });
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float time;").replace("#include <begin_vertex>", `#include <begin_vertex>
        // Gió nhẹ: cả tán đung đưa chậm, từng khóm rung nhanh hơn.
        vec3 root = instanceMatrix[3].xyz; float sway = sin(time * 0.9 + root.x * 0.21 + root.z * 0.17), flutter = sin(time * 3.1 + position.x * 1.9 + position.y * 2.3 + root.x);
        transformed += vec3(0.05 * sway + 0.022 * flutter, 0.016 * flutter, 0.04 * sway - 0.018 * flutter) * smoothstep(3.0, 9.0, position.y);`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 sunWay;")
        // Ảnh lá thu nhỏ thì phần đặc mỏng đi, tán xa trông xơ xác: bù lại theo mức thu nhỏ.
        .replace("#include <map_fragment>", `#include <map_fragment>
          vec2 texels = vMapUv * vec2(textureSize(map, 0)); float shrink = max(0.0, 0.5 * log2(max(dot(dFdx(texels), dFdx(texels)), dot(dFdy(texels), dFdy(texels)))));
          diffuseColor.a = min(diffuseColor.a * (1.0 + shrink * 0.13), 1.0);
          // Mảnh lá nằm nghiêng gần song song tia nhìn thì ẩn, khỏi lộ ra là tấm phẳng.
          diffuseColor.a *= smoothstep(0.22, 0.50, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))));`)
        .replace("#include <lights_physical_fragment>", MATTE)
        // Mảnh lá hai mặt nhận sáng như nhau, và nắng xuyên qua lá nên phía khuất không tối đen.
        .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(normalize(vNormal) + 0.30 * normalize((viewMatrix * vec4(sunWay, 0.0)).xyz)); vec3 nonPerturbedNormal = normal;");
    };
    leaf.customProgramCacheKey = () => "lá cây";
    const wood = new THREE.MeshStandardMaterial({ map: t.bark_c, normalMap: t.bark_n, vertexColors: true, roughness: 0.95, color: BARK });
    // Ảnh pháp tuyến chở độ nhám ở kênh lam: tự dựng lại trục z.
    wood.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>", "vec2 dent = texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0; normal = normalize(tbn * vec3(dent * 1.1, 1.0));"); };
    wood.customProgramCacheKey = () => "vỏ cây";
    return { leaf, wood };
  }

  /** Chụp các cây mẫu vào một ảnh, rồi đặt mọi cây trên map thành tấm phẳng xoay theo camera. GPU tự giấu tấm ở gần, CPU không phải làm gì. */
  private impostors(models: TreeModel[], t: FoliageTextures, flat: { matrices: number[]; cells: number[]; tints: number[] }, renderer: THREE.WebGLRenderer): THREE.Mesh {
    const target = new THREE.WebGLRenderTarget(FRAME_PIXELS * models.length, FRAME_PIXELS, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-FRAME * models.length / 2, FRAME * models.length / 2, FRAME, 0, 1, 60);
    camera.position.set(0, 0, 30);
    const leaf = new THREE.MeshBasicMaterial({ map: t.leaf_c, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4, toneMapped: false }), wood = new THREE.MeshBasicMaterial({ map: t.bark_c, color: BARK, vertexColors: true, toneMapped: false });
    models.forEach((model, i) => { for (const [geometry, material] of [[model.leaf, leaf], [model.wood, wood]] as const) { const mesh = new THREE.Mesh(geometry, material); mesh.position.x = (i - (models.length - 1) / 2) * FRAME; scene.add(mesh); } });
    const before = { color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.autoUpdate };
    renderer.setRenderTarget(target); renderer.setClearColor(new THREE.Color(0.05, 0.075, 0.025), 0); renderer.clear(); renderer.render(scene, camera);
    renderer.setRenderTarget(null); renderer.setClearColor(before.color, before.alpha); leaf.dispose(); wood.dispose();
    for (const model of models) { model.leaf.dispose(); model.wood.dispose(); } // chỉ vẽ một lần để chụp, không giữ trên GPU

    const count = flat.cells.length, geometry = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(FRAME, FRAME).translate(0, FRAME / 2, 0);
    geometry.index = plane.index; for (const name of ["position", "normal", "uv"]) geometry.setAttribute(name, plane.getAttribute(name));
    geometry.setAttribute("cell", new THREE.InstancedBufferAttribute(new Float32Array(flat.cells), 1));
    const material = new THREE.MeshStandardMaterial({ map: target.texture, alphaTest: 0.4, alphaToCoverage: true, roughness: 0.8, envMapIntensity: 1.15 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { cut: this.cut, sunWay: { value: SUN } });
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float cell; uniform float cut; varying vec3 vRight, vToward; varying vec2 vSpot;")
        .replace("#include <begin_vertex>", `
          vec3 root = instanceMatrix[3].xyz, toward = cameraPosition - root; float away = length(toward.xz); toward = normalize(vec3(toward.x, 0.0, toward.z));
          vRight = vec3(toward.z, 0.0, -toward.x); vToward = toward; vSpot = uv;
          float shown = step(cut, away) * step(away, ${REACH}.0);
          vec3 transformed = (vRight * position.x + vec3(0.0, position.y, 0.0)) * shown;`)
        .replace("#include <uv_vertex>", `#include <uv_vertex>\nvMapUv = vec2((uv.x + cell) / ${models.length}.0, uv.y);`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vRight, vToward; varying vec2 vSpot; uniform vec3 sunWay;")
        .replace("#include <normal_fragment_begin>", "vec2 bulge = vec2(vSpot.x * 2.0 - 1.0, vSpot.y * 2.4 - 1.35); vec3 normal = normalize((viewMatrix * vec4(normalize(vRight * bulge.x + vec3(0.0, bulge.y + 0.2, 0.0) + vToward * 0.55) + 0.45 * sunWay, 0.0)).xyz); vec3 nonPerturbedNormal = normal;").replace("#include <lights_physical_fragment>", MATTE);
    };
    material.customProgramCacheKey = () => "cây ảnh phẳng";
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.set(flat.matrices); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(flat.tints), 3); mesh.frustumCulled = false; mesh.name = "cây xa"; mesh.layers.enable(MIRRORED);
    return mesh;
  }

  private smallMaterial(t: FoliageTextures, grass: boolean): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ map: t.small_c, side: THREE.DoubleSide, alphaTest: 0.35, alphaToCoverage: true, roughness: 0.85, envMapIntensity: 0.8 });
    material.forceSinglePass = true;
    if (!grass) {
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\nfloat kind = instanceMatrix[0].w; vMapUv = vec2((uv.x + mod(kind, 4.0)) / 4.0, (floor(kind / 4.0) + 1.0 - uv.y) / 2.0);")
          .replace("#include <project_vertex>", "vec4 mvPosition = modelViewMatrix * vec4((instanceMatrix * vec4(transformed, 1.0)).xyz, 1.0); gl_Position = projectionMatrix * mvPosition;")
          .replace("#include <worldpos_vertex>", "vec4 worldPosition = modelMatrix * vec4((instanceMatrix * vec4(transformed, 1.0)).xyz, 1.0);");
        shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal;").replace("#include <lights_physical_fragment>", MATTE);
      };
      material.customProgramCacheKey = () => "hoa";
    }
    return material;
  }

  /** Thảm cỏ quanh camera: một lưới khóm cỏ cố định, GPU tự dời theo camera, tra bản đồ cỏ và cao độ. */
  private lawn({ lawn: [left, top, width, height] }: DressFile, t: FoliageTextures, macro: THREE.Texture, { terrain }: Manifest): THREE.InstancedMesh {
    const side = GRASS_HALF * 2, count = side * side, geometry = new THREE.InstancedBufferGeometry(), blades = crossed(), spots = new Float32Array(count * 2);
    geometry.index = blades.index; for (const name of ["position", "normal", "uv"]) geometry.setAttribute(name, blades.getAttribute(name));
    // Từ trong ra ngoài, để mức thấp chỉ cần vẽ ít khóm hơn.
    const order = Array.from({ length: count }, (_, i): [number, number] => [i % side - side / 2, Math.floor(i / side) - side / 2]).sort((a, b) => Math.max(Math.abs(a[0]), Math.abs(a[1])) - Math.max(Math.abs(b[0]), Math.abs(b[1])));
    order.forEach(([x, z], i) => spots.set([x, z], i * 2)); geometry.setAttribute("spot", new THREE.InstancedBufferAttribute(spots, 2));
    const heights = new THREE.DataTexture(new Float32Array(terrain.heights), terrain.columns, terrain.rows, THREE.RedFormat, THREE.FloatType); heights.needsUpdate = true;
    const material = this.smallMaterial(t, true);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { time: this.time, grassAt: this.grassAt, lawn: { value: t.lawn }, tMacro: { value: macro }, heights: { value: heights }, lawnBox: { value: new THREE.Vector4(left, top, width, height) }, terrainBox: { value: new THREE.Vector3(terrain.x, terrain.z, terrain.step) } });
      const place = `
        vec2 cell = floor(grassAt.xy / ${GRASS_STEP}) + spot; vec3 luck = fract(sin(vec3(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)), dot(cell, vec2(419.2, 371.9)))) * 43758.5453);
        vec2 at = (cell + luck.xy) * ${GRASS_STEP}, map2 = (at - lawnBox.xy) / lawnBox.zw; float far = distance(at, cameraPosition.xz);
        vec2 edge = vec2(0.6 / lawnBox.z, 0.0), side = vec2(0.0, 0.6 / lawnBox.w); // cách bó vỉa 0,6 m
        float grows = map2.x > 0.0 && map2.y > 0.0 && map2.x < 1.0 && map2.y < 1.0 ? step(0.5, min(min(textureLod(lawn, map2 + edge, 0.0).r, textureLod(lawn, map2 - edge, 0.0).r), min(textureLod(lawn, map2 + side, 0.0).r, textureLod(lawn, map2 - side, 0.0).r))) : 0.0;
        // Ra xa thì thấp dần rồi hết, không thấy ranh giới.
        float tall = grows * (0.07 + 0.07 * luck.x) * (1.0 - smoothstep(grassAt.z * 0.55, grassAt.z, far));
        vec2 g = (at - terrainBox.xy) / terrainBox.z; ivec2 low = ivec2(floor(g)); vec2 part = fract(g);
        float floorY = mix(mix(texelFetch(heights, low, 0).r, texelFetch(heights, low + ivec2(1, 0), 0).r, part.x), mix(texelFetch(heights, low + ivec2(0, 1), 0).r, texelFetch(heights, low + ivec2(1, 1), 0).r, part.x), part.y) + 0.15;
        float turn = luck.x * 6.2832; vec3 blade = vec3(position.x * cos(turn) - position.z * sin(turn), position.y, position.x * sin(turn) + position.z * cos(turn)) * vec3(0.3 + 0.2 * luck.y, 1.0, 0.3 + 0.2 * luck.y) * vec3(step(0.001, tall), tall, step(0.001, tall));
        blade.x += position.y * 0.02 * sin(time * 2.0 + at.x * 0.7 + at.y * 0.4);
        vec3 transformed = vec3(at.x, floorY, at.y) + blade; vKind = luck.z < 0.5 ? 0.0 : luck.z < 0.92 ? 3.0 : 1.0; vRise = position.y; vTurf = turfAt(at) * (0.9 + 0.2 * luck.y);`;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\nattribute vec2 spot; uniform vec4 grassAt, lawnBox; uniform vec3 terrainBox; uniform sampler2D lawn, heights, tMacro; uniform float time; varying float vRise; varying vec3 vTurf; float vKind;${TURF}`)
        .replace("#include <begin_vertex>", place).replace("#include <uv_vertex>", "").replace("#include <project_vertex>", "vMapUv = vec2((uv.x + vKind) / 4.0, 0.5 + (1.0 - uv.y) / 2.0);\nvec4 mvPosition = viewMatrix * vec4(transformed, 1.0); gl_Position = projectionMatrix * mvPosition;")
        .replace("#include <worldpos_vertex>", "vec4 worldPosition = vec4(transformed, 1.0);");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vRise; varying vec3 vTurf;").replace("#include <color_fragment>", `
        // Lấy đúng màu thảm ngay dưới chân khóm; gốc sẫm và tan vào thảm, ngọn sáng hơn một chút: không lộ từng khóm.
        diffuseColor.rgb = vTurf * mix(0.92, 1.28, vRise); diffuseColor.a *= smoothstep(0.0, 0.3, vRise);`)
        .replace("#include <normal_fragment_begin>", "vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal;").replace("#include <lights_physical_fragment>", MATTE);
    };
    material.customProgramCacheKey = () => "cỏ";
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.name = "cỏ";
    return mesh;
  }

  apply({ treeNear, treeFar, small, shadowRange }: QualitySpec): void {
    const [near, mid, casters] = this.trees.levels; Object.assign(near!, { from: 0, to: treeNear }); Object.assign(mid!, { from: treeNear, to: treeFar }); Object.assign(casters!, { from: 0, to: Math.min(treeFar * 1.3, shadowRange) });
    this.cut.value = this.far = treeFar;
    this.flowers.levels[0]!.to = small * FLOWER_RANGE_FACTOR;
    // Lưới cỏ đặt lệch về phía trước camera nên bán kính lưới chỉ cần hai phần ba tầm nhìn cỏ.
    const half = Math.min(Math.ceil(small * 0.46 / GRASS_STEP), GRASS_HALF); this.grassAt.value.z = half * GRASS_STEP / 0.66; this.grass.count = (half * 2) ** 2;
    this.last.x = 1e9;
  }

  /** Bật trong lúc vẽ hình soi xuống hồ: cây gần cũng dùng ảnh phẳng. */
  flat(on: boolean): void { this.cut.value = on ? 0 : this.far; }

  /** Gọi mỗi khung hình. */
  update(dt: number, camera: THREE.Camera): void {
    this.time.value += dt;
    camera.getWorldDirection(this.look); const flat = Math.hypot(this.look.x, this.look.z) || 1, ahead = this.grassAt.value.z * 0.5;
    this.grassAt.value.x = camera.position.x + this.look.x / flat * ahead; this.grassAt.value.y = camera.position.z + this.look.z / flat * ahead;
    // Quay quá khoảng 8 độ cũng phải chọn lại vì cây sau lưng không vẽ. Nhìn chúc xuống thì vẽ cả vòng quanh.
    const x = flat > 0.5 ? this.look.x / flat : 0, y = flat > 0.5 ? this.look.z / flat : 0;
    if (!this.warming && camera.position.distanceToSquared(this.last) < REFRESH * REFRESH && (x - this.view.x) ** 2 + (y - this.view.y) ** 2 < 0.02) return;
    this.last.copy(camera.position); this.view.set(x, y);
    this.refresh(this.trees);
    for (const pool of this.pools) this.refresh(pool);
  }

  private refresh({ x, z, count, matrices, tints, shapes, levels }: Pool): void {
    const { x: cx, z: cz } = this.last, { x: vx, y: vz } = this.view, most = Math.max(...levels.map(({ to }) => to)), counts = levels.map(() => 0);
    for (let i = 0; i < count; i += 1) {
      const dx = x[i]! - cx, dz = z[i]! - cz, square = dx * dx + dz * dz;
      if (square > most * most) continue;
      const seen = dx * vx + dz * vz > (vx || vz ? 0.36 : 0) * Math.sqrt(square) - 14;
      for (let k = 0; k < levels.length; k += 1) {
        const { from, to, around, meshes } = levels[k]!;
        if (!(seen || around) || square < from * from || square >= to * to || counts[k]! >= meshes[0]!.instanceMatrix.count) continue;
        const slot = counts[k]!++;
        for (const mesh of meshes) {
          const out = mesh.instanceMatrix.array as Float32Array;
          for (let e = 0; e < 16; e += 1) out[slot * 16 + e] = matrices[i * 16 + e]!;
          if (tints && mesh.instanceColor) for (let e = 0; e < 3; e += 1) mesh.instanceColor.array[slot * 3 + e] = tints[i * 3 + e]!;
          if (shapes) (mesh.geometry.getAttribute("shape").array as Float32Array)[slot] = shapes[i]!;
        }
      }
    }
    levels.forEach(({ meshes }, k) => { for (const mesh of meshes) {
      mesh.count = this.warming ? Math.max(counts[k]!, 1) : counts[k]!; mesh.visible = mesh.count > 0; mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16); mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) { mesh.instanceColor.clearUpdateRanges(); mesh.instanceColor.addUpdateRange(0, mesh.count * 3); mesh.instanceColor.needsUpdate = true; }
      if (shapes) { const shape = mesh.geometry.getAttribute("shape") as THREE.InstancedBufferAttribute; shape.clearUpdateRanges(); shape.addUpdateRange(0, mesh.count); shape.needsUpdate = true; }
    } });
  }
}

/** Hai tấm chéo nhau, cao 1, rộng 1, gốc ở đáy. */
function crossed(): THREE.BufferGeometry {
  const position: number[] = [], uv: number[] = [], normal: number[] = [], index: number[] = [];
  for (const angle of [0.3, 0.3 + Math.PI / 2]) {
    const c = Math.cos(angle) / 2, s = Math.sin(angle) / 2, a = position.length / 3;
    position.push(-c, 0, -s, c, 0, s, -c, 1, -s, c, 1, s); uv.push(0, 0, 1, 0, 0, 1, 1, 1); for (let i = 0; i < 4; i += 1) normal.push(0, 1, 0);
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(position, 3)).setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3)).setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)).setIndex(index);
}
