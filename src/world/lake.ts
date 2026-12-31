import * as THREE from "three";
import { AMBIENT } from "./ambient";
import { HAZE_SCREEN, SUN } from "../view/sky";
import { seeded } from "./treeShapes";

/** Lớp vật được soi xuống hồ: trời, cây ở dạng ảnh phẳng, Tháp Rùa, cầu Thê Húc, bờ kè. Nhà không soi vì cây ven hồ đã che. */
export const MIRRORED = 1;
/** Thêm khi đường ướt: nhà hai bên và đèn xe soi xuống vũng nước. */
export const WET_MIRRORED = 2;
/** Xe soi xuống vũng nước, chỉ ở mức đồ họa Cao. */
export const CAR_MIRRORED = 3;
/** Xa hồ hơn chừng này (m) thì khỏi vẽ phản chiếu. */
const RANGE = 450;
/** Mặt phẳng cắt lùi xuống chừng này để mép phản chiếu không hở khi gợn sóng. */
const SLACK = 0.03;

/** Ảnh pháp tuyến sóng nhỏ, lặp liền mạch: cộng nhiều sóng có số chu kỳ nguyên theo hướng gió. */
function ripples(size = 256): THREE.DataTexture {
  const random = seeded(77), slopeX = new Float32Array(size * size), slopeY = new Float32Array(size * size);
  for (let i = 0; i < 34; i += 1) {
    const length = 3 + random() ** 1.6 * 24, way = 0.5 + (random() - 0.5) * 2.6, kx = Math.round(Math.cos(way) * length), ky = Math.round(Math.sin(way) * length), phase = random() * 7, tall = 1 / Math.hypot(kx, ky, 1) ** 1.15;
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) { const slope = Math.cos((kx * x + ky * y) / size * Math.PI * 2 + phase) * tall; slopeX[y * size + x]! += slope * kx; slopeY[y * size + x]! += slope * ky; }
  }
  const peak = (list: Float32Array) => list.reduce((most, v) => Math.max(most, Math.abs(v)), 0), most = Math.max(peak(slopeX), peak(slopeY)), data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i += 1) data.set([128 + slopeX[i]! / most * 127, 128 + slopeY[i]! / most * 127, 0, 255], i * 4);
  const texture = new THREE.DataTexture(data, size, size);
  Object.assign(texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  return texture;
}

/** Mặt nước. Hồ phản chiếu thật bằng một camera lật qua mặt nước; sông và mức đồ họa thấp chỉ soi trời. */
export class Lake {
  readonly material: THREE.ShaderMaterial;
  private readonly target = new THREE.WebGLRenderTarget(16, 16, { samples: 0, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  private readonly eye = new THREE.PerspectiveCamera();
  private readonly box = new THREE.Box3();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly clip = new THREE.Plane();
  private readonly corner = new THREE.Vector4();
  private readonly flip = new THREE.Matrix4();
  private size = 0;
  /** Đường ướt: mặt gương đặt ngang mặt đường thay vì mặt hồ, để vũng nước và mặt hồ dùng chung một ảnh soi. Hồ thấp hơn đường 1,4 m nên bóng cây trên hồ lệch đi chút ít, sóng gợn che mất. */
  wet = false;
  private cars = false;

  constructor(private readonly level: number, rings: [number, number][][], sky: THREE.Texture, fog: THREE.FogExp2) {
    // Hồ là mảng nước có diện tích lớn nhất nằm gần gốc tọa độ: chỉ cần hộp bao để biết có đang nhìn thấy hồ không.
    const lake = rings.filter((ring) => ring.some(([x, z]) => Math.hypot(x, z) < 120)).sort((a, b) => b.length - a.length)[0]!;
    for (const [x, z] of lake) this.box.expandByPoint(new THREE.Vector3(x, level, z));
    this.eye.matrixAutoUpdate = false; this.eye.matrixWorldAutoUpdate = false;
    // Ảnh phản chiếu chứa màu đã qua tone mapping và sương, y như trên màn hình: cùng shader với lượt vẽ chính, và chân trời khớp màu.
    this.target.texture.colorSpace = THREE.SRGBColorSpace; (this.target as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        waves: { value: ripples() }, mirror: { value: this.target.texture }, mirrored: { value: 0 }, screen: { value: new THREE.Matrix4() }, sky: { value: sky }, sun: { value: SUN }, time: { value: 0 },
        level: { value: level }, haze: { value: HAZE_SCREEN }, density: { value: 0 }, tint: { value: new THREE.Vector3(1, 1, 1) }, gain: { value: 1 }, glint: { value: new THREE.Vector3(1, 0.95, 0.84) },
      },
      vertexShader: `
        uniform mat4 screen; varying vec3 vAt; varying vec4 vScreen;
        void main() { vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; vScreen = screen * at; gl_Position = projectionMatrix * viewMatrix * at; }`,
      fragmentShader: `
        uniform sampler2D waves, mirror, sky; uniform float mirrored, time, level, density, gain; uniform vec3 sun, haze, tint, glint; varying vec3 vAt; varying vec4 vScreen;
        vec2 slope(vec2 at) { return texture2D(waves, at).xy * 2.0 - 1.0; }
        vec3 skyAt(vec3 way) {
          vec3 code = textureLod(sky, vec2(atan(way.z, way.x) / 6.2831853 + 0.5, asin(clamp(way.y, 0.0, 1.0)) / 1.5707963), 0.0).rgb;
          vec3 shown = linearToOutputTexel(vec4(toneMapping(4.0 * gain * code * code), 1.0)).rgb;
          return mix(shown, haze, exp(-max(way.y, 0.0) * 13.0));
        }
        void main() {
          vec3 toEye = cameraPosition - vAt; float far = length(toEye); toEye /= far;
          // Ba lớp sóng trôi khác hướng; mảng gió rộng làm chỗ gợn chỗ lặng.
          vec2 at = vAt.xz, wind = vec2(0.8, 0.45);
          float gust = 0.55 + 0.45 * slope(at / 97.0 + time * 0.004).x + 0.35 * slope(at.yx / 41.0 - time * 0.006).y;
          vec2 tilt = slope(at / 2.3 + wind * time * 0.055) * 0.5 + slope(at.yx / 5.9 - wind * time * 0.035) * 0.6 + slope(at / 17.0 + wind.yx * time * 0.018) * 0.45;
          tilt *= 0.085 * clamp(gust, 0.25, 1.3);
          vec3 normal = normalize(vec3(tilt.x, 1.0, tilt.y));
          bool lake = abs(vAt.y - level) < 0.4;
          // Mặt nước gợn không soi gương hoàn toàn ở góc sát: sóng khuất nhau, chừng 3/4 là cùng.
          float glance = 1.0 - max(dot(normal, toEye), 0.0), shine = 0.05 + 0.76 * pow(glance, 3.1);
          vec3 way = reflect(-toEye, normal); way.y = abs(way.y);
          vec3 back = skyAt(way);
          if (lake && mirrored > 0.5) {
            // Sóng kéo hình soi dài theo chiều dọc: lấy năm điểm quanh vị trí đã lệch.
            vec2 spot = vScreen.xy / vScreen.w; float reach = 1.0 / (1.0 + far * 0.012); vec2 push = vec2(tilt.x * 0.35, tilt.y * 1.1 + length(tilt) * 0.35) * reach; float smear = 0.012 + 0.010 * clamp(gust, 0.0, 1.0);
            vec3 sum = vec3(0.0);
            for (int i = 0; i < 5; i++) sum += texture2D(mirror, clamp(spot + push + vec2(0.0, (float(i) - 2.0) * 0.5 * smear), 0.002, 0.998)).rgb;
            back = sum / 5.0;
          }
          // Nước Hồ Gươm xanh lục vì tảo; sông Hồng đục phù sa. Chỗ gợn sáng hơn vì tảo tán xạ nắng.
          float murk = slope(at / 63.0 + 0.3).x * 0.5 + slope(at.yx / 23.0).y * 0.3;
          vec3 body = lake ? mix(vec3(0.255, 0.360, 0.290), vec3(0.345, 0.455, 0.365), 0.5 + murk * 0.6) : vec3(0.545, 0.455, 0.365);
          body *= tint * (1.0 + (tilt.x * 1.1 + tilt.y * 0.8) / (1.0 + far * 0.01));
          vec3 color = mix(body, back, shine);
          // Nắng lấp lánh trên sườn sóng quay về phía mặt trời.
          float spark = pow(max(dot(reflect(-toEye, normalize(vec3(tilt.x * 2.2, 1.0, tilt.y * 2.2))), sun), 0.0), 220.0); color += glint * spark * 0.55;
          gl_FragColor = vec4(mix(color, haze, 1.0 - exp(-pow(density * far, 1.45))), 1.0);
        }`,
    });
    this.fog = fog;
  }
  private readonly fog: THREE.FogExp2;

  /** Cạnh cao của ảnh phản chiếu, 0 là tắt. */
  apply(mirror: number, cars: boolean): void { this.size = mirror; this.cars = cars; if (mirror) this.target.setSize(mirror * 2, mirror); }

  /** Gọi ngay trước khi vẽ khung hình chính. `flat` chạy với true rồi false để cây hiện hết ở dạng ảnh phẳng trong lúc vẽ phản chiếu. */
  update(dt: number, renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, flat: (on: boolean) => void, road: number): void {
    const u = this.material.uniforms, { eye, clip, corner } = this;
    u.time!.value += dt; u.density!.value = this.fog.density; u.mirrored!.value = 0; AMBIENT.uMirrored.value = 0; const { wet } = this, level = wet ? road : this.level;
    if (!this.size || !(camera instanceof THREE.PerspectiveCamera) || camera.position.y < level + 0.2 || (!wet && this.box.distanceToPoint(camera.position) > RANGE) || (wet && camera.position.y > level + 40)) return;
    camera.updateMatrixWorld();
    if (!wet && !this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsBox(this.box)) return;
    // Camera soi gương: lật qua mặt nước, rồi lật trục y của chính nó để tam giác không bị ngược chiều.
    this.flip.makeScale(1, -1, 1).setPosition(0, 2 * level, 0); eye.layers.set(MIRRORED); if (wet) { eye.layers.enable(WET_MIRRORED); if (this.cars) eye.layers.enable(CAR_MIRRORED); }
    eye.matrixWorld.multiplyMatrices(this.flip, camera.matrixWorld).multiply(this.matrix.makeScale(1, -1, 1)); eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
    eye.projectionMatrix.copy(camera.projectionMatrix); eye.near = camera.near; eye.far = camera.far;
    // Mặt cắt gần trùng mặt nước, để vật dưới nước không lọt vào (Lengyel, "Oblique View Frustum").
    clip.normal.set(0, 1, 0); clip.constant = -(level - SLACK); clip.applyMatrix4(eye.matrixWorldInverse);
    const p = eye.projectionMatrix.elements; corner.set((Math.sign(clip.normal.x) + p[8]!) / p[0]!, (Math.sign(clip.normal.y) + p[9]!) / p[5]!, -1, (1 + p[10]!) / p[14]!);
    const scale = 2 / (clip.normal.x * corner.x + clip.normal.y * corner.y + clip.normal.z * corner.z + clip.constant * corner.w);
    p[2] = clip.normal.x * scale; p[6] = clip.normal.y * scale; p[10] = clip.normal.z * scale + 1; p[14] = clip.constant * scale;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    u.screen!.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    const { autoUpdate } = renderer.shadowMap, { background } = scene;
    renderer.shadowMap.autoUpdate = false; scene.background = null; flat(true);
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(scene, eye); renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = autoUpdate; scene.background = background; flat(false);
    u.mirrored!.value = 1; if (wet) { AMBIENT.tMirror.value = this.target.texture; AMBIENT.uMirror.value.copy(u.screen!.value as THREE.Matrix4); AMBIENT.uMirrored.value = 1; }
  }
}
