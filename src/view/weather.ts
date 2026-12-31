import * as THREE from "three";
import { AMBIENT } from "../world/ambient";
import type { Lake } from "../world/lake";
import type { Lamps } from "../world/lamps";
import { bakeEnvironment, type createSky, HAZE, HAZE_SCREEN, loadSkyMap, setHazeDensity, type Sun, SUN } from "./sky";
import { type SkyId, skyKind } from "./weatherKinds";

/** Số đo ánh sáng của một kiểu trời. Trưa nắng giữ nguyên các số của phần B. */
export interface Look {
  /** Ảnh trời trong public/look, dựng bằng tools/look/sky.py. */ file: string;
  /** Hướng tới mặt trời, màu, độ mạnh. Không có nắng rõ thì khỏi dựng ảnh bóng đổ. */ sun: [number, number, number]; tone: string; strength: number; shadows: boolean;
  /** Quầng nắng vẽ thêm quanh mặt trời. */ disc: [number, number, number];
  /** Màu chân trời trên màn hình, khoảng nhìn (m), độ tối phía dưới chân trời. */ haze: string; sight: number;
  /** Nhân độ sáng ảnh trời, xem GAIN_NIGHT trong sky.py. */ gain: number; exposure: number; /** Độ mạnh ánh trời tán xạ. */ skylight: number;
  /** Mặt đất và nhà soi lên sơn xe: nhân với mức trưa. `trees`: vòng cây tối quanh chân trời, để đường ướt không soi toàn trời trắng. */ around: number; trees: boolean;
  night: number; wet: number; /** Đèn phố, đèn xe. */ lamps: number; cars: number; /** Đèn trong cửa hàng. */ shop: number;
  /** Nước hồ: nhân màu nước, và màu nắng lấp lánh. */ water: [number, number, number]; glint: [number, number, number];
  /** Độ sáng của khói, bụi, hạt nước. */ dust: number;
}

export const LOOKS: Record<SkyId, Look> = {
  trua: { file: "sky.webp", sun: [-0.55, 0.789, 0.45], tone: "#ffe3b8", strength: 7.6, shadows: true, disc: [1, 0.9, 0.74], haze: "#d2dce2", sight: 1050, gain: 1, exposure: 0.90, skylight: 0.88, around: 1, trees: false, night: 0, wet: 0, lamps: 0, cars: 0, shop: 1, water: [1, 1, 1], glint: [1, 0.95, 0.84], dust: 1 },
  hoanghon: { file: "sky-hoanghon.webp", sun: [-0.95, 0.15, 0.26], tone: "#ff8433", strength: 11, shadows: true, disc: [1.3, 0.50, 0.12], haze: "#cf9468", sight: 820, gain: 0.72, exposure: 0.92, skylight: 1.0, around: 0.55, trees: false, night: 0.42, wet: 0, lamps: 0.30, cars: 0.4, shop: 0.95, water: [0.66, 0.48, 0.38], glint: [2.4, 1.2, 0.42], dust: 0.8 },
  dem: { file: "sky-dem.webp", sun: [-0.3, 0.9, 0.3], tone: "#8fa6d8", strength: 0.16, shadows: false, disc: [0, 0, 0], haze: "#25222b", sight: 760, gain: 0.1, exposure: 1.62, skylight: 2.1, around: 0.10, trees: false, night: 1, wet: 0, lamps: 1.55, cars: 1, shop: 1.25, water: [0.15, 0.18, 0.19], glint: [0, 0, 0], dust: 0.22 },
  mua: { file: "sky-mua.webp", sun: [-0.3, 0.9, 0.3], tone: "#e8eef4", strength: 0.55, shadows: false, disc: [0, 0, 0], haze: "#b4bcc1", sight: 430, gain: 1, exposure: 1.0, skylight: 1.0, around: 0.6, trees: true, night: 0.25, wet: 1, lamps: 0, cars: 0.55, shop: 0.8, water: [0.82, 0.86, 0.88], glint: [0, 0, 0], dust: 0.75 },
};

export interface Stage {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; sky: ReturnType<typeof createSky>; sun: Sun; lake: Lake; lamps: Lamps; base: string;
  /** Ảnh soi của xe vừa thay: thay trong mọi chất liệu đang dùng ảnh cũ. */ reflect(old: THREE.Texture, next: THREE.Texture): void;
  /** Phần riêng của cảnh đổi theo trời: đèn xe, mưa, màu khói. */ dress(look: Look, id: SkyId): void;
}

/** Giữ đúng một kiểu trời trong bộ nhớ: chọn kiểu khác thì tải ảnh của nó, nướng lại ánh sáng rồi bỏ ảnh cũ. */
export class Weather {
  private wanted: SkyId; private job: Promise<void> | null = null;
  constructor(private readonly stage: Stage, public current: SkyId, private daylight: THREE.WebGLRenderTarget, private shine: THREE.WebGLRenderTarget) { this.wanted = current; }

  /** Đang tải kiểu trời vừa chọn. */
  get busy(): boolean { return this.job !== null; }
  /** Xong khi kiểu trời chọn sau cùng đã hiện. Bấm liên tục thì chỉ tải cái cuối. */
  choose(id: SkyId): Promise<void> {
    this.wanted = id;
    // Đã đúng kiểu trời thì không tạo việc nào: hàm async bên dưới sẽ xong ngay trước khi gán, và `job` kẹt lại mãi.
    if (!this.job && this.current === id) return Promise.resolve();
    return this.job ??= (async () => { try { while (this.current !== this.wanted) await this.swap(this.wanted); } catch (error) { this.wanted = this.current; throw error; } finally { this.job = null; } })();
  }

  private async swap(id: SkyId): Promise<void> {
    const { renderer, scene, sky, lake, base } = this.stage, look = LOOKS[id], map = await loadSkyMap(base, look.file), old = sky.material.uniforms.map!.value as THREE.Texture;
    if (this.wanted !== id) { map.dispose(); return; }
    this.current = id; sky.material.uniforms.map!.value = map; lake.material.uniforms.sky!.value = map; old.dispose();
    const { daylight, shine } = this; tune(this.stage, id);
    this.daylight = bakeEnvironment(renderer, sky, false, look); this.shine = bakeEnvironment(renderer, sky, true, look);
    scene.environment = this.daylight.texture; this.stage.reflect(shine.texture, this.shine.texture); daylight.dispose(); shine.dispose();
  }
}

/** Đặt mọi con số của một kiểu trời; không động tới ảnh trời. */
export function tune({ renderer, scene, sky, sun, lake, lamps, dress }: Stage, id: SkyId): void {
  const look = LOOKS[id];
  SUN.fromArray(look.sun).normalize(); HAZE.set(look.haze); HAZE_SCREEN.copy(HAZE).convertLinearToSRGB(); (scene.fog as THREE.FogExp2 | null)?.color.copy(HAZE); setHazeDensity(1 / look.sight);
  sun.shine(look.tone, look.strength); sky.material.uniforms.disc!.value.fromArray(look.disc); sky.material.uniforms.gain!.value = look.gain;
  renderer.toneMappingExposure = look.exposure; scene.environmentIntensity = look.skylight;
  // Trời âm u và đêm không có bóng nắng: thôi dựng ảnh bóng, đỡ hẳn phần vẽ đó.
  sun.shadow.intensity = look.shadows ? 1 : 0; renderer.shadowMap.autoUpdate = look.shadows; renderer.shadowMap.needsUpdate = true;
  AMBIENT.uNight.value = look.night; AMBIENT.uWet.value = look.wet; AMBIENT.uShop.value = look.shop;
  lake.material.uniforms.tint!.value.fromArray(look.water); lake.material.uniforms.glint!.value.fromArray(look.glint); lake.material.uniforms.gain!.value = look.gain; lake.wet = look.wet > 0;
  lamps.apply(renderer, look.lamps); dress(look, id);
}
export const isWet = (id: SkyId): boolean => skyKind(id).wet;
