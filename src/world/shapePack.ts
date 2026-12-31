import { MeshoptSimplifier } from "meshoptimizer";
import * as THREE from "three";

/**
 * Nhiều hình khác nhau trong một lượt vẽ: đỉnh của mọi hình nằm trong một ảnh dữ liệu, mỗi bản sao chọn hình theo số thứ tự.
 * Khác BatchedMesh ở chỗ trình duyệt chỉ phát đúng một lệnh, nên CPU gần như không tốn gì. Hình ít tam giác thì phần thừa suy biến thành điểm.
 */
export interface Pack { texture: THREE.DataTexture; rows: number; corners: number }

/** Hình với tối đa `most` tam giác, bảng nối đỉnh đã trải phẳng. */
export function trimmed(geometry: THREE.BufferGeometry, most: number): Uint32Array {
  const index = Uint32Array.from(geometry.index!.array), at = geometry.getAttribute("position").array as Float32Array;
  if (index.length / 3 <= most) return index;
  const [fine] = MeshoptSimplifier.simplify(index, at, 3, most * 3, 0.12); if (fine.length / 3 <= most) return fine;
  return MeshoptSimplifier.simplifySloppy(index, at, 3, null, most * 3, 1)[0];
}

/** Đỉnh cần `color` và `skin` (phần nhuộm màu, độ bóng). Hình nào vượt `most` tam giác thì được giảm bớt. */
export function pack(shapes: readonly THREE.BufferGeometry[], most: number): Pack {
  const lists = shapes.map((shape) => trimmed(shape, most)), corners = Math.max(...lists.map((l) => l.length)), wide = 2048, rows = Math.ceil(corners * 2 / wide), data = new Float32Array(wide * rows * shapes.length * 4);
  const byte = (v: number) => Math.round(Math.sqrt(Math.min(Math.max(v, 0), 1)) * 255);
  shapes.forEach((shape, s) => {
    const p = shape.getAttribute("position"), n = shape.getAttribute("normal"), c = shape.getAttribute("color"), k = shape.getAttribute("skin");
    lists[s]!.forEach((v, i) => {
      const size = Math.abs(n.getX(v)) + Math.abs(n.getY(v)) + Math.abs(n.getZ(v)) || 1; let a = n.getX(v) / size, b = n.getZ(v) / size;
      if (n.getY(v) < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
      data.set([p.getX(v), p.getY(v), p.getZ(v), byte(c.getX(v)) * 65536 + byte(c.getY(v)) * 256 + byte(c.getZ(v)), a, b, k.getX(v), k.getY(v)], (s * rows * wide + i * 2) * 4);
    });
  });
  const texture = new THREE.DataTexture(data, wide, rows * shapes.length, THREE.RGBAFormat, THREE.FloatType); texture.needsUpdate = true;
  return { texture, rows, corners };
}

const unpack = (source: string, rows: number): string => source.replace("void main() {", `
  attribute float shape; uniform sampler2D shapes; vec3 shapePosition, shapeNormal, shapeColor; vec2 shapeSkin;
  void unpackShape() {
    int at = gl_VertexID * 2; ivec2 cell = ivec2(at % 2048, int(shape + 0.5) * ${rows} + at / 2048);
    vec4 a = texelFetch(shapes, cell, 0), b = texelFetch(shapes, cell + ivec2(1, 0), 0);
    shapePosition = a.xyz; shapeSkin = b.zw; shapeColor = vec3(floor(a.w / 65536.0), floor(mod(a.w, 65536.0) / 256.0), mod(a.w, 256.0)) / 255.0; shapeColor *= shapeColor;
    vec3 n = vec3(b.x, 1.0 - abs(b.x) - abs(b.y), b.y); if (n.y < 0.0) n.xz = (1.0 - abs(n.zx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.z < 0.0 ? -1.0 : 1.0); shapeNormal = normalize(n + vec3(0.0, 1e-6, 0.0));
  }
  #define position shapePosition
  #define normal shapeNormal
  void main() { unpackShape();`);

/** Vật liệu cho một gói: màu riêng của từng bản sao chỉ nhuộm phần `skin.x`. */
export function packMaterial({ texture, rows }: Pack): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.6 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.shapes = { value: texture };
    shader.vertexShader = unpack(shader.vertexShader, rows).replace("#include <common>", "#include <common>\nvarying float vGloss;").replace("#include <color_vertex>", "vColor = vec4(shapeColor * mix(vec3(1.0), instanceColor.rgb, shapeSkin.x), 1.0); vGloss = shapeSkin.y;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGloss;").replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.95, 0.22, vGloss);");
  };
  material.customProgramCacheKey = () => `gói hình ${rows}`; return material;
}
export function packDepth({ texture, rows }: Pack): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => { shader.uniforms.shapes = { value: texture }; shader.vertexShader = unpack(shader.vertexShader, rows); };
  material.customProgramCacheKey = () => `bóng gói hình ${rows}`; return material;
}

/** Các bản sao của một gói. Mỗi lần làm mới: `clear()`, `add()` từng vật, rồi `commit()`. */
export class PackMesh {
  readonly mesh: THREE.InstancedMesh;
  private readonly shape: THREE.InstancedBufferAttribute;
  private count = 0;
  constructor(pack: Pack, material: THREE.Material, private readonly size: number, tinted: boolean) {
    const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Uint8Array(pack.corners * 3), 3));
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(size), 1).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute("shape", this.shape);
    this.mesh = new THREE.InstancedMesh(geometry, material, size); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.count = 0;
    if (tinted) this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  }
  clear(): void { this.count = 0; }
  add(shape: number, matrix: Float32Array, from: number, color: Float32Array | null, tint: number): void {
    if (this.count >= this.size) return; const slot = this.count++, to = this.mesh.instanceMatrix.array as Float32Array;
    for (let e = 0; e < 16; e += 1) to[slot * 16 + e] = matrix[from + e]!;
    (this.shape.array as Float32Array)[slot] = shape;
    if (color && this.mesh.instanceColor) for (let e = 0; e < 3; e += 1) this.mesh.instanceColor.array[slot * 3 + e] = color[tint + e]!;
  }
  /** `keep`: vẫn vẽ một bản dù không có gì, để biên dịch shader lúc tải. */
  commit(keep = false): void {
    const { mesh, shape, count } = this; mesh.count = keep ? Math.max(count, 1) : count; mesh.visible = mesh.count > 0;
    for (const [attribute, width] of [[mesh.instanceMatrix, 16], [shape, 1], [mesh.instanceColor, 3]] as const) if (attribute) { attribute.clearUpdateRanges(); attribute.addUpdateRange(0, count * width); attribute.needsUpdate = true; }
  }
}
