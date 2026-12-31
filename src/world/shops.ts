/** Số kiểu cửa hàng trong shop_c, thứ tự ở scripts/build-shops.mjs. */
export const SHOP_KINDS = 8;

/**
 * Trong cửa hàng: một căn phòng sâu 3,2 m sau mặt kính phẳng. Mỗi điểm ảnh lần theo tia nhìn tới tường trong, tường bên, sàn, trần hoặc đồ đặt giữa phòng,
 * nên chạy ngang qua thì thấy hàng trong nhà dịch chuyển thật mà không tốn tam giác nào.
 */
export const SHOP = `
  uniform sampler2D tShop;
  vec4 shopSkin(float kind, vec2 at, float top, float high, vec2 gx, vec2 gy) {
    at = clamp(at, 0.004, 0.996); vec2 cell = vec2(mod(kind, 4.0), floor(kind / 4.0));
    return textureGrad(tShop, vec2((cell.x + at.x) / 4.0, (cell.y * 1024.0 + top + (1.0 - at.y) * high) / 2048.0), gx, gy);
  }
  /** p: điểm trên mặt tiền, mét, gốc góc dưới trái. ray: x sang phải, y lên, z đi vào nhà. wide: bề ngang phòng. */
  vec3 shopRoom(float kind, vec2 p, float wide, vec3 ray, vec2 dx, vec2 dy) {
    const float DEEP = 3.2, ROOF = 2.8, MIDDLE = 1.5;
    ray.z = max(ray.z, 0.03); float tz = DEEP / ray.z, tx = ray.x > 0.0 ? (wide - p.x) / max(ray.x, 1e-4) : p.x / max(-ray.x, 1e-4), ty = ray.y > 0.0 ? (ROOF - p.y) / max(ray.y, 1e-4) : p.y / max(-ray.y, 1e-4);
    float t = min(tz, min(tx, ty)); vec3 hit = vec3(p, 0.0) + ray * t;
    vec2 gx = vec2(dx.x / wide / 4.0, dx.y / 11.2) * 1.4, gy = vec2(dy.x / wide / 4.0, dy.y / 11.2) * 1.4; vec3 tone;
    if (t == tz) tone = shopSkin(kind, vec2(hit.x / wide, hit.y / ROOF), 0.0, 400.0, gx, gy).rgb;
    else if (t == tx) tone = shopSkin(kind, vec2(hit.z / DEEP, hit.y / ROOF), 400.0, 340.0, gx * 1.5, gy * 1.5).rgb * 0.82;
    else if (ray.y > 0.0) { vec2 q = abs(vec2(fract(hit.x / 1.2) - 0.5, fract(hit.z / 1.6) - 0.5)); tone = vec3(0.62) + 1.6 * step(q.x, 0.42) * step(q.y, 0.06); }
    else { vec2 q = hit.xz / 0.4; tone = mix(vec3(0.42, 0.36, 0.30), vec3(0.52, 0.47, 0.41), mod(floor(q.x) + floor(q.y), 2.0) * (1.0 - smoothstep(0.3, 0.9, fwidth(q.x) + fwidth(q.y)))) * 0.6; }
    tone *= mix(1.0, 0.62, hit.z / DEEP) * mix(0.7, 1.0, smoothstep(0.0, 1.6, hit.y));
    float tm = MIDDLE / ray.z;
    if (tm < t) { vec2 m = p + ray.xy * tm; if (m.y < 2.0) { vec4 thing = shopSkin(kind, vec2(m.x / wide, m.y / 2.0), 740.0, 284.0, gx, gy * vec2(1.0, 1.4)); tone = mix(tone, thing.rgb / max(thing.a, 0.01) * 0.8, smoothstep(0.35, 0.65, thing.a)); } }
    return tone;
  }
  /** Khung nhôm và kính của cửa hàng: x là 1 ở khung. y là 1 ở kính, 0 ở chỗ cửa mở. */
  vec2 shopFrame(vec2 p, vec2 size, float open) {
    float e = max(fwidth(p.x) + fwidth(p.y), 0.002); vec2 edge = min(p, size - p); float bar = 1.0 - smoothstep(0.045, 0.045 + e, min(edge.x, size.y - p.y));
    float door = 0.52, mid = abs(p.x - size.x * 0.5);
    if (open < 0.5) { bar = max(bar, 1.0 - smoothstep(0.022, 0.022 + e, abs(mid - door))); bar = max(bar, 1.0 - smoothstep(0.022, 0.022 + e, abs(p.y - 2.3))); bar = max(bar, 1.0 - smoothstep(0.06, 0.06 + e, p.y)); }
    return vec2(bar, open < 0.5 && mid > door ? 1.0 : 0.0);
  }
`;
