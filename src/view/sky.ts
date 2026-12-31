import * as THREE from "three";
import { SunLight } from "three/examples/jsm/lights/SunLight.js";
import type { QualitySpec } from "./quality";

/** Hướng tới mặt trời, dùng chung cho mọi shader; đổi theo kiểu trời (weather.ts). Lúc trưa: tây nam, cao 48 độ, trùng mặt trời trong ảnh trời (tools/look/sky.py). */
export const SUN = new THREE.Vector3(-0.55, 0.789, 0.45).normalize();
/** Màu chân trời trên màn hình. Sương trộn vào đúng màu này nên nhà ở xa tan dần vào trời, không lộ mép map. */
export const HAZE = new THREE.Color("#d2dce2");
/** Cùng màu đó, đã đổi sang giá trị ghi thẳng ra màn hình, cho các shader tự trộn sương. */
export const HAZE_SCREEN = HAZE.clone().convertLinearToSRGB();
/** Sương lúc trưa: ở 100 m mờ 3%, 300 m 15%, 700 m 43%. */
let density = 1 / 1050;
export const setHazeDensity = (value: number): void => { density = value; };

// Sương của three.js mờ theo bình phương khoảng cách: gần quá trong, xa quá đục. Trưa mù thì đều hơn.
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace("exp( - fogDensity * fogDensity * vFogDepth * vFogDepth )", "exp( - pow( fogDensity * vFogDepth, 1.45 ) )");

/** Tone mapping AgX giữ màu nắng gắt không cháy, nhưng nhạt; thêm chút tương phản và độ đậm như kiểu "punchy" của chính AgX. */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\( vec3 color \) \{ return color; \}/, `
  vec3 CustomToneMapping( vec3 color ) {
    vec3 shown = pow( AgXToneMapping( color ), vec3( 1.34 ) );
    return clamp( mix( vec3( dot( shown, vec3( 0.2126, 0.7152, 0.0722 ) ) ), shown, 1.16 ), 0.0, 1.0 );
  }`);

/** Lên cao thì lớp mù dưới chân mỏng dần, nhìn được xa hơn. */
export const hazeAt = (fog: THREE.FogExp2, height: number): void => { fog.density = density / (1 + Math.max(height - 10, 0) / 260); };

export const createFog = (): THREE.FogExp2 => new THREE.FogExp2(HAZE.getHex(), density);

export async function loadSkyMap(base: string, file: string): Promise<THREE.Texture> {
  const map = await new THREE.TextureLoader().loadAsync(`${base}look/${file}`);
  map.wrapS = THREE.RepeatWrapping; map.colorSpace = THREE.NoColorSpace; map.generateMipmaps = false; map.minFilter = THREE.LinearFilter; return map;
}

/** Vòm trời vẽ sau mọi vật đặc, luôn ở xa vô cùng. */
export function createSky(map: THREE.Texture): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, sun: { value: SUN }, haze: { value: HAZE_SCREEN }, disc: { value: new THREE.Vector3(1, 0.9, 0.74) }, /** Nhân độ sáng ảnh trời. */ gain: { value: 1 }, /** Khi nướng ảnh phản chiếu thì không trộn màu màn hình. */ baking: { value: 0 } },
    side: THREE.BackSide, depthWrite: false,
    vertexShader: "varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position.z = gl_Position.w * 0.999999; }",
    fragmentShader: `
      uniform sampler2D map; uniform vec3 sun, haze, disc; uniform float baking, gain; varying vec3 way;
      void main() {
        vec3 dir = normalize(way);
        vec2 at = vec2(atan(dir.z, dir.x) / 6.2831853 + 0.5, asin(clamp(dir.y, 0.0, 1.0)) / 1.5707963);
        // Chỗ nối hai đầu ảnh: đạo hàm nhảy vọt làm lộ một sọc, nên lấy thẳng mức 0.
        vec3 code = textureLod(map, at, 0.0).rgb, color = 4.0 * gain * code * code;
        float near = max(dot(dir, sun), 0.0);
        color += disc * (pow(near, 900.0) * 14.0 + pow(near, 60.0) * 0.5 + pow(near, 9.0) * 0.16);
        gl_FragColor = vec4(color, 1.0);
        // Ánh sáng tán xạ trong phố đã dội qua tường nhà màu ấm, không xanh như trời.
        if (baking > 0.5) { gl_FragColor.rgb = mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.03, 1.0, 0.95), baking - 1.0); return; }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, exp(-max(dir.y, 0.0) * 13.0));
        // Dưới chân trời, ngoài mép map: thành phố xa chìm trong mù, sẫm và ấm hơn trời một chút.
        gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.93, 0.91, 0.885), smoothstep(0.0, -0.3, dir.y));
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), material);
  sky.frustumCulled = false; sky.renderOrder = 0.5; sky.name = "trời";
  return sky;
}

/** Ảnh phản chiếu và ánh sáng tán xạ nướng từ chính bầu trời này. `street`: thêm hai dãy nhà để sơn và kính xe có cái soi. */
export function bakeEnvironment(renderer: THREE.WebGLRenderer, sky: ReturnType<typeof createSky>, street: boolean, { around, trees }: { around: number; trees: boolean }): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene(), parts: THREE.Mesh[] = [], add = (geometry: THREE.BufferGeometry, color: THREE.Color) => { const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color })); parts.push(mesh); scene.add(mesh); return mesh; };
  const dome = new THREE.Mesh(sky.geometry, sky.material); dome.renderOrder = -1; dome.frustumCulled = false; scene.add(dome);
  // Mặt đất hắt lên: nhựa đường và vỉa hè đang có nắng.
  add(new THREE.CircleGeometry(90, 40).rotateX(-Math.PI / 2), new THREE.Color(0.34, 0.32, 0.29).multiplyScalar(around)).position.y = -1.2;
  if (street) for (let i = 0; i < 14; i += 1) {
    const height = 5 + (i * 7) % 6, lit = i % 2 ? 1.15 : 0.45;
    add(new THREE.BoxGeometry(5, height, 5), new THREE.Color(["#a89a80", "#8b7f6c", "#b5ab98", "#7d827f"][i % 4]!).multiplyScalar(lit * around)).position.set(i % 2 ? 24 : -24, height / 2 - 2, (i - 6.5) * 5.5);
  }
  // Hàng cây và nhà quanh hồ che tới khoảng 10 độ trên chân trời.
  if (trees) { const ring = add(new THREE.CylinderGeometry(60, 60, 20, 48, 1, true), new THREE.Color(0.20, 0.22, 0.20)); (ring.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide; ring.position.y = 0; }
  sky.material.uniforms.baking!.value = street ? 1 : 1.35;
  const generator = new THREE.PMREMGenerator(renderer), target = generator.fromScene(scene, 0, 0.1, 100);
  generator.dispose(); sky.material.uniforms.baking!.value = 0;
  for (const { geometry, material } of parts) { geometry.dispose(); (material as THREE.Material).dispose(); }
  return target;
}

/**
 * Nắng có bóng đổ hai tầng. Góc nhìn của game rộng ra theo tốc độ; nếu tầng bóng co giãn theo thì mép bóng rung liên tục,
 * nên tầng bóng luôn tính theo một góc nhìn cố định, đủ rộng cho mọi camera.
 */
export class Sun extends SunLight {
  private readonly proxy = new THREE.PerspectiveCamera(80, 16 / 9, 0.3, 4000);

  constructor() {
    super("#ffe3b8", 7.6);
    this.position.copy(SUN).multiplyScalar(100); this.castShadow = true;
    const { shadow, proxy } = this;
    shadow.bias = -0.00025; shadow.normalBias = 0.05; shadow.radius = 1.6; shadow.camera.near = 0.5;
    const fit = shadow.updateMatrices.bind(shadow) as (light: THREE.Light, camera?: THREE.Camera) => void;
    (shadow as unknown as { updateMatrices: typeof fit }).updateMatrices = (light, camera) => {
      if (!(camera instanceof THREE.PerspectiveCamera)) { fit(light, camera); return; }
      if (proxy.aspect !== camera.aspect) { proxy.aspect = camera.aspect; proxy.updateProjectionMatrix(); }
      proxy.matrixWorld.copy(camera.matrixWorld); fit(light, proxy);
    };
  }

  /** Màu, độ mạnh và hướng mới, sau khi SUN đã đổi. */
  shine(tone: string, strength: number): void { this.color.set(tone); this.intensity = strength; this.position.copy(SUN).multiplyScalar(100); }

  apply({ shadowRange, shadowSize }: QualitySpec): void {
    const { shadow } = this;
    shadow.camera.far = shadowRange;
    if (shadow.mapSize.x === shadowSize) return;
    shadow.mapSize.set(shadowSize, shadowSize); shadow.map?.dispose(); shadow.map = null;
  }
}
