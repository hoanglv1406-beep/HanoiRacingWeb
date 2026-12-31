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

/**
 * Kính lái dính mưa: tấm phẳng nằm đúng chỗ kính lái của từng xe, ngay phía trong. Cột kính và táp lô ở gần hơn nên tự che.
 * Giọt mưa xếp theo góc nhìn từ mắt người lái nên giọt nào cũng tròn, dù kính nằm dốc. Mỗi giọt hỏi lần cuối cần gạt đi qua tâm nó, nên cần tới đâu thì sạch tới đó.
 */
function createScreen(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
    uniforms: { uTime: AMBIENT.uTime, size: { value: new THREE.Vector4(1, 1, 1, 1) }, eye: { value: new THREE.Vector3() }, slope: { value: new THREE.Vector4() }, arms: { value: new THREE.Vector3() } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: "uniform vec4 size; varying vec2 vAt; void main() { vAt = position.xy * size.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform float uTime; uniform vec4 size; /* bề ngang, chiều dài, nửa mép dưới, nửa mép trên */ uniform vec3 eye; /* mắt */ uniform vec4 slope; /* mép dưới (cao, dọc), hướng lên dọc kính */ uniform vec3 arms; /* hai trục, chiều dài cần */ varying vec2 vAt;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      const float LAP = 2.6, SWEEP = 1.78, REST = 0.05; // mỗi 2,6 giây gạt một lượt đi về, cần quét 102 độ
      /** Góc của cần lúc t giây trong chu kỳ: nằm nghỉ 40% thời gian. */
      float arm(float t) { float k = clamp(t / (LAP * 0.6), 0.0, 1.0); return SWEEP * (0.5 - 0.5 * cos(k * 6.2832)); }
      /** Đã bao lâu kể từ lần cần đi qua góc a. */
      float since(float a, float t) { float k = acos(clamp(1.0 - 2.0 * a / SWEEP, -1.0, 1.0)) / 6.2832, up = k * LAP * 0.6, back = (1.0 - k) * LAP * 0.6; return t >= back ? t - back : t >= up ? t - up : t + LAP - back; }
      /** Đã bao lâu kể từ lần gạt gần nhất qua điểm này của kính; 99 là ngoài tầm cần. */
      float wiped(vec2 at, float t) {
        float age = 99.0;
        for (int i = 0; i < 2; i++) { vec2 p = at - vec2(i == 0 ? arms.x : arms.y, 0.0); float r = length(p), a = atan(p.y, p.x) - REST; if (r > arms.z * 0.2 && r < arms.z && a > 0.0 && a < SWEEP) age = min(age, since(a, t)); }
        return age;
      }
      /** Từ góc nhìn của mắt ra chỗ trên kính. */
      vec2 onGlass(vec2 way) { vec2 off = slope.xy - eye.yz; float far = (off.x * slope.w - off.y * slope.z) / (way.y * slope.w - slope.z); return vec2(way.x * far - eye.x, dot(vec2(way.y * far, far) - off, slope.zw)); }
      vec4 drops(vec2 way, float cell, float keep, float t) {
        vec2 g = way / cell, id = floor(g), seed = id + cell * 911.0; float r = hash(seed); if (hash(seed + 3.3) > keep) return vec4(0.0);
        vec2 c = vec2(hash(seed + 1.7), hash(seed + 2.9)) * 0.5 + 0.25, d = fract(g) - c; float fresh = wiped(onGlass((id + c) * cell), t) - 0.6 - hash(seed + 7.1) * 3.4; if (fresh < 0.0) return vec4(0.0);
        d.x += (hash(seed + 5.0) - 0.5) * d.y * 0.5; float s = (0.10 + 0.17 * r) * min(fresh * 3.0 + 0.4, 1.0), l = length(d * vec2(1.0, 0.86)) / s;
        if (l > 1.0) return vec4(0.0);
        // Giọt nước là thấu kính lộn ngược: trên tối, dưới sáng, viền sẫm, có đốm sáng nhỏ.
        float shade = mix(0.92, 0.22, smoothstep(-0.9, 0.9, d.y / s)); shade *= 1.0 - 0.45 * smoothstep(0.65, 1.0, l); shade += smoothstep(0.35, 0.05, length(d / s - vec2(-0.3, 0.42))) * 0.7;
        return vec4(vec3(shade) * vec3(0.80, 0.85, 0.88), (1.0 - smoothstep(0.86, 1.0, l)) * 0.72);
      }
      void main() {
        if (abs(vAt.x) > mix(size.z, size.w, vAt.y / size.y)) discard;
        float t = mod(uTime, LAP), blade = 0.0, now = arm(t) + REST; vec2 spot = slope.xy + slope.zw * vAt.y, way = vec2(vAt.x + eye.x, spot.x - eye.y) / max(spot.y - eye.z, 0.05);
        // Hai cần gạt song song, trục ở chân kính bên phía người lái.
        for (int i = 0; i < 2; i++) {
          vec2 p = vAt - vec2(i == 0 ? arms.x : arms.y, 0.0); float r = length(p), a = atan(p.y, p.x) - now, off = abs(r * sin(a)), step1 = fwidth(off), wide = max(0.0055, step1 * 2.4) * (r < arms.z * 0.3 ? 0.6 : 1.0), soft = step1 + 0.0005; // ít nhất năm điểm ảnh, dù kính nằm rất dốc
          if (r < arms.z && cos(a) > 0.0) blade = max(blade, 1.0 - smoothstep(wide - soft * 0.5, wide + soft * 0.5, off));
        }
        vec4 a = drops(way, 0.044, 0.55, t), b = drops(way, 0.025, 0.5, t), film = vec4(0.72, 0.76, 0.79, 0.035 + 0.055 * smoothstep(0.35, 0.0, wiped(vAt, t)));
        vec4 color = a.a > 0.0 ? a : b.a > 0.0 ? b : film; gl_FragColor = mix(color, vec4(0.02, 0.02, 0.022, 0.97), blade);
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
    if (screen.parent === body) return;
    // Đặt tấm kính một lần cho mỗi xe. Trục ngang của tấm chỉ sang phải nhìn từ ghế lái.
    const { cabinEye, windshield: { base: [y0, z0], top: [y1, z1], halfBase, halfTop, blade, pivots } } = spec.shape, long = Math.hypot(y1 - y0, z1 - z0), uy = (y1 - y0) / long, uz = (z1 - z0) / long, wide = Math.max(halfBase, halfTop) * 2, { uniforms } = screen.material;
    screen.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, uy, uz), new THREE.Vector3(0, uz, -uy)));
    screen.position.set(0, y0 + uz * 0.012, z0 - uy * 0.012); screen.scale.set(wide, long, 1);
    uniforms.size!.value.set(wide, long, halfBase, halfTop); uniforms.eye!.value.fromArray(cabinEye); uniforms.slope!.value.set(y0, z0, uy, uz); uniforms.arms!.value.set(-pivots[0], -pivots[1], blade); body.add(screen);
  }
}
