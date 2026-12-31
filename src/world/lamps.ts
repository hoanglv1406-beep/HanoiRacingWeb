import * as THREE from "three";
import type { DressFile } from "./dress";
import { AMBIENT, LAMPLIGHT, NO_LAMPS } from "./ambient";
import { MIRRORED } from "./lake";
import { seeded } from "./treeShapes";

const DEG = Math.PI / 180;
/** Cạnh ảnh độ rọi (điểm ảnh): khoảng 1,6 m một điểm, vệt đèn rộng 40 m nên vẫn mượt. */
const SIZE = 1024;
/** Đèn đường: đầu đèn cao, vươn ra khỏi cột, tầm rọi (m). Đèn ven hồ: thấp và gần. Khớp với streetProps.ts. */
const STREET = { up: 8.6, out: 2, reach: 32, power: 5.2 }, LAKE = { up: 3.1, out: 0, reach: 13, power: 1.9 };
/** Đèn hắt công trình: tâm, tầm (m), độ mạnh. Tâm lấy từ manifest theo tên. */
const FLOODS: Record<string, [reach: number, power: number]> = { "Tháp Rùa": [17, 4.2], "Cầu Thê Húc": [34, 2.3], "Đền Ngọc Sơn": [36, 1.5], "Tháp Bút": [13, 2.4], "Nhà hát Lớn": [58, 1.5], "Tràng Tiền Plaza": [62, 0.8] };

interface Spot { x: number; y: number; z: number; kind: "street" | "lake" }

/** Toàn bộ đèn đêm: ảnh độ rọi mặt đất, quầng sáng ở bóng đèn, dây đèn trang trí quanh hồ. Hai thứ sau chung một lượt vẽ. */
export class Lamps {
  readonly glow: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private map: THREE.WebGLRenderTarget | null = null;
  private readonly spots: Spot[] = [];
  private readonly box: { x: number; z: number; w: number; d: number };

  constructor(dress: DressFile, private readonly landmarks: readonly { name: string; position: readonly number[] }[], bounds: readonly number[]) {
    const [x0, z0, x1, z1] = bounds as [number, number, number, number]; void z0; void z1;
    const at: number[] = [], look: number[] = [], add = (x: number, y: number, z: number, size: number, color: THREE.Color, power: number) => { at.push(x, y, z); look.push(size, color.r * power, color.g * power, color.b * power); };
    const warm = new THREE.Color("#ffb765"), white = new THREE.Color("#ffe2b0"), posts: [number, number, number][] = [];
    for (const tile of Object.values(dress.tiles)) for (const [x, y, z, heading, kind] of tile.lamps ?? []) {
      const px = x! / 100, py = y! / 100, pz = z! / 100, h = heading! * DEG;
      if (kind === 1) { this.spots.push({ x: px, y: py, z: pz, kind: "lake" }); add(px, py + 3.1, pz, 2.0, white, 1.2); posts.push([px, py, pz]); }
      else { const hx = px + Math.sin(h) * STREET.out, hz = pz - Math.cos(h) * STREET.out; this.spots.push({ x: hx, y: py, z: hz, kind: "street" }); add(hx, py + STREET.up, hz, 2.1, warm, 1); }
    }
    // Dây đèn trang trí mắc giữa các cột đèn ven hồ cạnh nhau, võng xuống như dây thật, bóng cách nhau 0,9 m.
    const random = seeded(31), tints = ["#ffd27a", "#ffd27a", "#ff9a4a", "#ffe9c4"].map((c) => new THREE.Color(c));
    posts.sort((a, b) => Math.atan2(a[2], a[0]) - Math.atan2(b[2], b[0]));
    posts.forEach(([ax, ay, az], i) => {
      const [bx, by, bz] = posts[(i + 1) % posts.length]!, far = Math.hypot(bx - ax, bz - az); if (far < 6 || far > 46) return;
      const count = Math.floor(far / 0.9); for (let k = 1; k < count; k += 1) { const t = k / count; add(ax + (bx - ax) * t, ay + (by - ay) * t + 3.3 - 4 * t * (1 - t) * Math.min(far * 0.035, 1.0), az + (bz - az) * t, 0.42, tints[Math.floor(random() * tints.length)]!, 1.7); }
    });
    const xs = this.spots.map((s) => s.x), zs = this.spots.map((s) => s.z), left = Math.min(x0, ...xs) - 40, top = Math.min(...zs) - 40;
    this.box = { x: left, z: top, w: Math.max(x1, ...xs) + 40 - left, d: Math.max(...zs) + 40 - top };
    const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(at, 3)).setAttribute("look", new THREE.Float32BufferAttribute(look, 4));
    this.glow = new THREE.Points(geometry, glowMaterial()); this.glow.name = "quầng đèn"; this.glow.layers.enable(MIRRORED); this.glow.frustumCulled = false; this.glow.renderOrder = 4; this.glow.visible = false;
    fitPoints(this.glow);
  }

  /** `power` 0 là tắt hẳn: trả lại bộ nhớ của ảnh độ rọi. */
  apply(renderer: THREE.WebGLRenderer, power: number): void {
    LAMPLIGHT.uLampPower.value = power; this.glow.visible = power > 0;
    if (!power) { this.map?.dispose(); this.map = null; LAMPLIGHT.tLamps.value = NO_LAMPS; return; }
    if (!this.map) { this.map = this.bake(renderer); LAMPLIGHT.tLamps.value = this.map.texture; const { x, z, w, d } = this.box; LAMPLIGHT.uLampBox.value.set(1 / w, 1 / d, -x / w, -z / d); }
  }

  /** Cộng dồn vệt sáng của mọi cột đèn vào một ảnh nhìn từ trên xuống. Chạy một lần, vài mili giây. */
  private bake(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    const { box } = this, target = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    const at: number[] = [], look: number[] = [], add = (x: number, z: number, reach: number, up: number, power: number, flood: number) => { at.push((x - box.x) / box.w * 2 - 1, (z - box.z) / box.d * 2 - 1, 0); look.push(reach, up, power, flood); };
    for (const { x, z, kind } of this.spots) { const { reach, up, power } = kind === "street" ? STREET : LAKE; add(x, z, reach, up, power, 0); }
    for (const { name, position } of this.landmarks) { const flood = FLOODS[name]; if (flood) add(position[0]!, position[2]!, flood[0], 1, 0, flood[1]); }
    const geometry = new THREE.PlaneGeometry(2, 2) as THREE.BufferGeometry, quads = new THREE.InstancedBufferGeometry(); quads.index = geometry.index; quads.setAttribute("position", geometry.getAttribute("position"));
    quads.setAttribute("spot", new THREE.InstancedBufferAttribute(new Float32Array(at), 3)); quads.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(look), 4)); quads.instanceCount = at.length / 3;
    const material = new THREE.ShaderMaterial({
      uniforms: { box: { value: new THREE.Vector2(2 / box.w, 2 / box.d) } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide,
      vertexShader: "attribute vec3 spot; attribute vec4 look; uniform vec2 box; varying vec2 off; varying vec4 vLook; void main() { off = position.xy * look.x; vLook = look; gl_Position = vec4(spot.xy + off * box, 0.0, 1.0); }",
      fragmentShader: `varying vec2 off; varying vec4 vLook;
        void main() {
          float far = length(off), edge = max(1.0 - far * far / (vLook.x * vLook.x), 0.0); edge *= edge;
          float high = vLook.y, e = vLook.z * high * high * high / pow(high * high + far * far, 1.5) * edge;
          gl_FragColor = vec4(e, -off / sqrt(far * far + high * high) * e, vLook.w * edge);
        }`,
    });
    const scene = new THREE.Scene(), mesh = new THREE.Mesh(quads, material); mesh.frustumCulled = false; scene.add(mesh);
    const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), { autoUpdate } = renderer.shadowMap;
    renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0, 0); renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(null); renderer.setClearColor(color, alpha); renderer.shadowMap.autoUpdate = autoUpdate;
    geometry.dispose(); quads.dispose(); material.dispose(); return target;
  }
}

/** Đốm sáng cộng màu, cỡ tính bằng mét; `look` là cỡ và màu. Dùng cho bóng đèn phố và đèn xe. */
export function glowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { tall: { value: 1080 }, uNight: AMBIENT.uNight }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 look; uniform float tall; varying vec3 vColor;
      void main() {
        vec4 at = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * at; float far = max(-at.z, 0.5);
        float size = look.x * 2.6 * projectionMatrix[1][1] * tall * 0.5 / far, least = 2.5 * tall / 1080.0; gl_PointSize = clamp(size, least, 220.0);
        // Nhỏ hơn cỡ tối thiểu thì giảm sáng bù lại, và mờ dần theo sương.
        vColor = look.yzw * sqrt(min(size / least, 1.0)) * exp(-far / 520.0) * smoothstep(0.6, 2.5, far);
      }`,
    fragmentShader: `varying vec3 vColor; uniform float uNight;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float soft = 1.0 - d;
        vec3 light = vColor * (soft * soft * soft * 0.42 + smoothstep(0.34, 0.10, d) * 1.1) + vec3(smoothstep(0.24, 0.05, d)) * dot(vColor, vec3(0.3333)) * 0.7;
        gl_FragColor = vec4(light * smoothstep(0.0, 0.5, uNight), 1.0);
      }`,
  });
}
/** Cỡ điểm phải theo chiều cao của ảnh đang vẽ: màn hình hay ảnh phản chiếu của hồ. */
export function fitPoints(points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>): void {
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer) => { const target = renderer.getRenderTarget(); points.material.uniforms.tall!.value = target ? target.height : renderer.getDrawingBufferSize(size).y; points.material.uniformsNeedUpdate = true; };
}
