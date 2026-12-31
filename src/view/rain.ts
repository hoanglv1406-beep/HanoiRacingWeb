import * as THREE from "three";
import type { CarSpec } from "../vehicle/carSpec";
import { AMBIENT } from "../world/ambient";
import { seeded } from "../world/treeShapes";

const DROPS = 1500, BOX = new THREE.Vector3(26, 13, 26);

/** Mưa phùn quanh camera: các vạch ngắn rơi xiên theo gió, tính hết trong shader. Một lượt vẽ. */
function createFall(): THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const random = seeded(5), at = new Float32Array(DROPS * 6), end = new Float32Array(DROPS * 2);
  for (let i = 0; i < DROPS; i += 1) { const x = random() * BOX.x, y = random() * BOX.y, z = random() * BOX.z; at.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1; }
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3)).setAttribute("end", new THREE.BufferAttribute(end, 1));
  const fall = new THREE.LineSegments(geometry, new THREE.ShaderMaterial({
    uniforms: { uTime: AMBIENT.uTime, box: { value: BOX }, drift: { value: new THREE.Vector3() } }, transparent: true, depthWrite: false,
    // Hạt rơi 5 m/s. Vạch kéo dài theo tốc độ tương đối giữa hạt và camera, như ảnh chụp phơi sáng 1/60 giây.
    vertexShader: `attribute float end; uniform float uTime; uniform vec3 box, drift; varying float vSeen;
      void main() {
        vec3 fall = vec3(1.1, -5.2, 0.6), at = mod(position + fall * uTime - cameraPosition, box) - box * 0.5; vec4 eye = viewMatrix * vec4(at + cameraPosition - (fall - drift) * end * 0.022, 1.0);
        gl_Position = projectionMatrix * eye; float far = -eye.z; vSeen = smoothstep(1.4, 3.5, far) * (1.0 - smoothstep(8.0, 13.0, far)) * (1.0 - end * 0.6);
      }`,
    fragmentShader: "varying float vSeen; void main() { gl_FragColor = vec4(vec3(0.82, 0.86, 0.90), vSeen * 0.34); }",
  }));
  fall.frustumCulled = false; fall.renderOrder = 7; fall.name = "mưa"; return fall;
}

/** Kính lái dính mưa: tấm phẳng nằm giữa mắt và nắp capo, cột kính và táp lô ở gần hơn nên tự che. Hạt mưa và cần gạt tính trong shader. */
function createScreen(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms: { uTime: AMBIENT.uTime, size: { value: new THREE.Vector2(1, 1) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform float uTime; uniform vec2 size; varying vec2 vUv;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      const float LAP = 2.6, SWEEP = 1.75; // mỗi 2,6 giây gạt một lượt đi về, cần quét 100 độ
      /** Góc của cần lúc t giây trong chu kỳ: nằm nghỉ 40% thời gian. */
      float arm(float t) { float k = clamp(t / (LAP * 0.6), 0.0, 1.0); return SWEEP * (0.5 - 0.5 * cos(k * 6.2832)); }
      /** Đã bao lâu kể từ lần cần đi qua góc a. */
      float since(float a, float t) { float k = acos(clamp(1.0 - 2.0 * a / SWEEP, -1.0, 1.0)) / 6.2832, up = k * LAP * 0.6, back = (1.0 - k) * LAP * 0.6; return t >= back ? t - back : t >= up ? t - up : t + LAP - back; }
      vec4 drops(vec2 at, float cell, float age, float keep) {
        vec2 g = at / cell, id = floor(g); float r = hash(id), born = hash(id + 7.1) * 2.6; if (hash(id + 3.3) > keep || age < born) return vec4(0.0);
        vec2 c = vec2(hash(id + 1.7), hash(id + 2.9)) * 0.5 + 0.25, d = fract(g) - c; d.x += (hash(id + 5.0) - 0.5) * d.y * 0.5; float s = (0.10 + 0.17 * r) * min((age - born) * 3.0 + 0.4, 1.0), l = length(d * vec2(1.0, 0.86)) / s;
        if (l > 1.0) return vec4(0.0);
        // Giọt nước là thấu kính lộn ngược: trên tối, dưới sáng, viền sẫm, có đốm sáng nhỏ.
        float shade = mix(0.92, 0.22, smoothstep(-0.9, 0.9, d.y / s)); shade *= 1.0 - 0.45 * smoothstep(0.65, 1.0, l); shade += smoothstep(0.35, 0.05, length(d / s - vec2(-0.3, 0.42))) * 0.7;
        return vec4(vec3(shade) * vec3(0.80, 0.85, 0.88), (1.0 - smoothstep(0.86, 1.0, l)) * 0.72);
      }
      void main() {
        vec2 at = (vUv - vec2(0.5, 0.0)) * size; float t = mod(uTime, LAP), age = 99.0, blade = 0.0, now = arm(t);
        // Hai cần gạt song song, trục ở mép dưới kính.
        for (int i = 0; i < 2; i++) {
          vec2 p = at - vec2(i == 0 ? -0.62 : 0.05, -0.02) * vec2(size.x / 1.7, 1.0); float r = length(p), a = 3.02 - atan(p.y, p.x), reach = size.y * 0.93;
          if (r > 0.10 && r < reach && a > 0.0 && a < SWEEP) age = min(age, since(a, t));
          float off = abs(r * sin(a - now)), wide = r < reach * 0.32 ? 0.006 : 0.0095; if (r < reach && cos(a - now) > 0.0) blade = max(blade, 1.0 - smoothstep(wide, wide + 0.003, off));
        }
        vec4 a = drops(at, 0.030, age, 0.55), b = drops(at + 3.7, 0.017, age, 0.5), film = vec4(0.72, 0.76, 0.79, 0.035 + 0.055 * smoothstep(0.35, 0.0, age));
        vec4 color = a.a > 0.0 ? a : b.a > 0.0 ? b : film; color = mix(color, vec4(0.02, 0.02, 0.022, 0.97), blade); gl_FragColor = color;
      }`,
  }));
  screen.renderOrder = 8; screen.frustumCulled = false; screen.name = "kính ướt"; return screen;
}

/** Mưa rơi và kính ướt của camera trong xe. Chỉ hiện khi trời mưa. */
export class Rain {
  readonly group = new THREE.Group();
  private readonly fall = createFall(); private readonly screen = createScreen(); private readonly last = new THREE.Vector3(); private on = false;
  constructor() { this.group.add(this.fall); this.group.visible = false; }

  apply(on: boolean): void { this.on = on; this.group.visible = on; if (!on) this.screen.removeFromParent(); }

  /** `body`: thân xe để gắn tấm kính, null khi camera không ở trong xe. */
  update(dt: number, camera: THREE.Camera, body: THREE.Object3D | null, spec: CarSpec): void {
    if (!this.on) return;
    AMBIENT.uTime.value = (AMBIENT.uTime.value + dt) % 2600; const drift = this.fall.material.uniforms.drift!.value as THREE.Vector3;
    if (dt > 0) { drift.copy(camera.position).sub(this.last).divideScalar(dt); if (drift.length() > 90) drift.set(0, 0, 0); } this.last.copy(camera.position);
    const { screen } = this; screen.visible = body !== null; if (!body) return;
    if (screen.parent !== body) body.add(screen);
    const [x, y, z] = spec.shape.cabinEye, wide = spec.shape.halfWidth * 1.75; screen.position.set(0, y + 0.19, z + 0.62); void x; screen.rotation.set(-0.62, Math.PI, 0); screen.scale.set(wide, 0.7, 1); screen.material.uniforms.size!.value.set(wide, 0.7);
  }
}
