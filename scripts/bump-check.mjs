// Chấm cú húc đuôi xe trước. Dùng chung cho bài thử trong Chrome (race-test.mjs vaxe) và mô phỏng (tests/bump.test.ts).
// Hàm bumpProbe phải tự đủ, không gọi gì bên ngoài: Chrome nhận nó dưới dạng chữ.

/** Giữ ga tới 2,5 giây sau cú chạm xe đầu tiên, rồi nhả ga và phanh 1,5 giây, rồi thả hết; theo dõi 12 giây. */
export const PLAN = { push: 2.5, brake: 1.5, seconds: 12 };

/** Theo dõi một cuộc đua, gọi sau mỗi bước vật lý. `press(ga, phanh)` được gọi khi cần đổi phím. */
export function bumpProbe(plan, press) {
  const out = { first: null, force: 0, drop: 0, contact: 0, near: 0, high: -9, stillTouching: null, moved: 0, hash: 0, steps: 0, done: false };
  let phase = "đẩy", contact = 0, near = 0, floor = null, was = 0, hit = null, left = null;
  // Chiếc vừa húc nằm ở đâu so với mình, theo trục xe mình: dính nhau thì có quay vòng số này vẫn đứng yên.
  const between = (me) => { const a = me.car.current.position, b = hit.car.current.position, h = me.car.heading, x = b.x - a.x, z = b.z - a.z; return [x * Math.cos(h) - z * Math.sin(h), x * Math.sin(h) + z * Math.cos(h)]; };
  return { out, step(race) {
    if (!race.running || out.done) return;
    const me = race.you, others = race.racers.filter((r) => !r.you), at = me.car.current.position, t = race.clock, kinds = me.car.events.map((e) => e.kind);
    floor ??= at.y; out.steps += 1;
    const gaps = others.map((r) => Math.hypot(r.car.current.position.x - at.x, r.car.current.position.z - at.z)), closest = Math.min(...gaps);
    const v = me.car.body.linvel(), speed = Math.hypot(v.x, v.z) * 3.6, bumped = kinds.includes("car"), rubbing = closest < 5.2 && (bumped || kinds.includes("scrape"));
    if (bumped) { if (out.first === null) { out.first = t; hit = others[gaps.indexOf(closest)]; } out.drop = Math.max(out.drop, was - speed); for (const e of me.car.events) if (e.kind === "car") out.force = Math.max(out.force, e.force); }
    was = speed;
    contact = rubbing ? contact + 1 / 60 : 0; out.contact = Math.max(out.contact, contact);
    near = closest < 4.75 ? near + 1 / 60 : 0; out.near = Math.max(out.near, near); // tiêu chí cũ, chỉ ghi lại để so
    for (const r of race.racers) { out.high = Math.max(out.high, r.car.current.position.y - floor); for (const n of [r.car.current.position.x, r.car.current.position.z]) out.hash = (Math.imul(out.hash, 31) + Math.round(n * 1e4)) | 0; }
    if (phase === "đẩy" && out.first !== null && t > out.first + plan.push) { phase = "phanh"; left = between(me); press(false, true); }
    if (phase === "phanh") {
      const now = between(me); out.moved = Math.max(out.moved, Math.hypot(now[0] - left[0], now[1] - left[1]));
      if (t > out.first + plan.push + plan.brake) {
        // Mình đã phanh mà chiếc vừa húc còn chạm, hoặc vẫn giữ nguyên chỗ so với mình, thì mới là dính.
        phase = "thả"; press(false, false); out.stillTouching = contact > 0;
      }
    }
    if (t > plan.seconds) out.done = true;
  } };
}

/** Trả về danh sách điều hỏng, rỗng là đạt. `square` là cách xếp xe này phải húc trúng đuôi, không chỉ sượt qua. */
export function judgeBump(r, square = true) {
  const bad = [];
  if (r.first === null) bad.push("không húc trúng xe nào");
  if (square && !(r.force > 2 && r.drop > 3)) bad.push(`cú húc không có lực (đổi vận tốc ${r.force.toFixed(1)} m/s, mất ${r.drop.toFixed(1)} km/h)`);
  if (r.contact >= 4) bad.push(`chạm nhau liền ${r.contact.toFixed(1)} giây`);
  if (r.stillTouching !== false || !(r.moved > 0.5)) bad.push(`đã phanh 1,5 giây mà vẫn dính (chỉ tách thêm ${r.moved.toFixed(1)} m)`);
  if (r.high >= 0.6) bad.push(`xe bay cao ${r.high.toFixed(2)} m`);
  return bad;
}
