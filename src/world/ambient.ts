import * as THREE from "three";

const dark = new THREE.DataTexture(new Uint8Array(4), 1, 1); dark.needsUpdate = true;
/** Ảnh đèn đường khi không có đêm: một điểm đen. */
export const NO_LAMPS: THREE.Texture = dark;

/** Các số chung cho mọi shader về giờ và thời tiết, xem src/view/weather.ts. Đổi `value` là mọi vật đổi theo, không phải biên dịch lại. */
export const AMBIENT = {
  /** Đèn đóm: 0 là ban ngày, 1 là đêm. */ uNight: { value: 0 },
  /** Mặt đường ướt: 0 khô, 1 ướt. */ uWet: { value: 0 },
  /** Độ sáng của đèn trong cửa hàng, tính theo độ phơi sáng của từng kiểu trời. */ uShop: { value: 1 },
  /** Giây, cho giọt mưa và đèn nhấp nháy. */ uTime: { value: 0 },
  /** Ảnh soi gương qua mặt phẳng ngang mặt đường (lake.ts), phép chiếu của nó, và có đang dùng được không. */ tMirror: { value: NO_LAMPS }, uMirror: { value: new THREE.Matrix4() }, uMirrored: { value: 0 },
};
export const AMBIENT_HEAD = "uniform float uNight, uWet, uShop, uTime, uMirrored; uniform sampler2D tMirror; uniform mat4 uMirror;\n";

/** Đèn phố và đèn pha, dùng cho mọi chất liệu qua `litByLamps`. */
export const LAMPLIGHT = {
  /** Ảnh nhìn từ trên xuống: r độ rọi, gb hướng tới đèn nhân độ rọi, a đèn hắt công trình. Xem src/world/lamps.ts. */
  tLamps: { value: NO_LAMPS }, /** Từ tọa độ thế giới sang tọa độ ảnh: tỉ lệ rồi dịch. */ uLampBox: { value: new THREE.Vector4(0, 0, 0, 0) }, uLampPower: { value: 0 },
  /** Đèn pha của xe người chơi: chỗ đặt, hướng rọi, hướng lên, độ mạnh. */
  uBeamAt: { value: new THREE.Vector3() }, uBeamWay: { value: new THREE.Vector3(0, 0, 1) }, uBeamUp: { value: new THREE.Vector3(0, 1, 0) }, uBeam: { value: 0 },
};

const HEAD = "uniform sampler2D tLamps; uniform vec4 uLampBox; uniform float uLampPower, uBeam; uniform vec3 uBeamAt, uBeamWay, uBeamUp;\n"
  // Cùng màu vàng cam với bóng đèn (#ffb765 trong lamps.ts), giữ nguyên độ sáng chung.
  + "const vec3 LAMP_TINT = vec3(1.28, 0.62, 0.20);\n";
/**
 * Đèn đường: tra ảnh độ rọi, không phải đèn thật nên có bao nhiêu cột cũng tốn một lần tra ảnh, không đổ bóng.
 * Đèn pha: tính thật trên từng điểm ảnh, có vệt cắt ngang như đèn cốt; không đổi số đèn của cảnh nên khỏi biên dịch lại shader.
 */
const BODY = `
#ifdef RE_Direct
  if (uLampPower + uBeam > 0.0) {
    vec3 onto = normalize(normal * mat3(viewMatrix)), here = cameraPosition - vViewPosition * mat3(viewMatrix); IncidentLight bulb; bulb.visible = true;
    if (uLampPower > 0.0) {
      vec4 lamp = texture2D(tLamps, here.xz * uLampBox.xy + uLampBox.zw) * uLampPower; float below = 1.0 - smoothstep(6.5, 13.0, here.y);
      vec2 lean = lamp.gb / max(lamp.r, 1e-4); vec3 way = normalize(vec3(lean.x, max(0.35, 0.9 - length(lean) * 0.5), lean.y));
      bulb.color = LAMP_TINT * lamp.r * below; bulb.direction = normalize((viewMatrix * vec4(way, 0.0)).xyz);
      RE_Direct(bulb, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
      float up = 1.0 - smoothstep(9.0, 26.0, here.y);
      RE_IndirectDiffuse(LAMP_TINT * lamp.r * below * 0.22 + vec3(1.0, 0.63, 0.30) * lamp.a * up * (0.55 + 0.45 * (1.0 - abs(onto.y))), geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }
    if (uBeam > 0.0) {
      vec3 ray = here - uBeamAt; float ahead = dot(ray, uBeamWay);
      if (ahead > 0.4 && ahead < 120.0) {
        float side = dot(ray, cross(uBeamWay, uBeamUp)) / ahead, rise = dot(ray, uBeamUp) / ahead;
        float spread = exp(-side * side * 5.5) * 0.75 + exp(-side * side * 45.0) * 0.85, cut = mix(0.05, 1.0, 1.0 - smoothstep(-0.012, 0.030, rise)) * smoothstep(-0.55, -0.06, rise);
        bulb.color = vec3(1.0, 0.95, 0.86) * uBeam * spread * cut / (1.0 + ahead * ahead * 0.0016) * (1.0 - smoothstep(75.0, 120.0, ahead));
        // Đèn thật chỉ cao 65 cm nên rọi mặt đường gần như song song; nâng hướng rọi lên một chút để thấy rõ mặt đường ở xa.
        bulb.direction = normalize((viewMatrix * vec4(normalize(vec3(0.0, 0.16, 0.0) - ray / max(length(ray), 0.1)), 0.0)).xyz);
        bulb.color /= max(dot(geometryNormal, bulb.direction), 0.22) * 1.6;
        RE_Direct(bulb, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
      }
    }
  }
#endif
`;

const done = new WeakSet<THREE.Material>();
/** Cho chất liệu này ăn đèn đường và đèn pha. Gọi sau khi `onBeforeCompile` riêng của nó đã đặt xong. */
export function litByLamps(material: THREE.Material): void {
  if (done.has(material) || !(material instanceof THREE.MeshStandardMaterial)) return;
  done.add(material);
  const own = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    own.call(material, shader, renderer); Object.assign(shader.uniforms, LAMPLIGHT);
    shader.fragmentShader = HEAD + shader.fragmentShader.replace("#include <lights_fragment_begin>", `#include <lights_fragment_begin>\n${BODY}`);
  };
  material.customProgramCacheKey = () => `${key}|đèn`;
}
export const lightScene = (scene: THREE.Object3D): void => scene.traverse((node) => { const { material } = node as THREE.Mesh; if (material) for (const each of [material].flat()) litByLamps(each); });
