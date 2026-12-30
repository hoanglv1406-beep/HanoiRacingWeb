import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { STEP } from "../src/core/fixedStep";
import { BarrierColliders } from "../src/race/barriers";
import { clockText, deltaText } from "../src/race/format";
import { decodeGhost, encodeGhost, ghostAt, GhostRecorder } from "../src/race/ghost";
import { CUT_FINE, LapTracker, RESET_FINE, type RaceEvent } from "../src/race/lapTracker";
import { isStock, loadRecord, saveRecord } from "../src/race/records";
import { crosses, GRID_SIZE, type Point3, Track } from "../src/race/track";
import { Autopilot } from "../src/vehicle/autopilot";
import { CARS } from "../src/vehicle/cars";
import { NO_INPUT, Pose } from "../src/vehicle/vehicle";
import type { RoadGraph } from "../src/world/mapData";
import { loadGround, loop, mapWorld, memoryStore, readMap, record } from "./harness";

const graph = readMap<RoadGraph>("roads.json"), track = new Track(loop, graph);
beforeAll(() => RAPIER.init());

describe("đường đua", () => {
  it("mọi phố nối vào tuyến đều bị rào chặn, và rào nào cũng chặn một phố có thật", () => {
    const own = new Set(loop.sections.map((s) => s.edge)), nodes = new Set(loop.sections.flatMap((s) => [graph.edges[s.edge]!.from, graph.edges[s.edge]!.to]));
    const streets = graph.edges.filter((edge, i) => !own.has(i) && (nodes.has(edge.from) || nodes.has(edge.to)));
    expect(streets.length).toBeGreaterThan(20);
    for (const street of streets) expect(track.barriers.some((b) => crosses(street.points, b.points)), `${street.name || street.kind} chưa bị chặn`).toBe(true);
    for (const b of track.barriers) expect(streets.some((s) => crosses(s.points, b.points)), `rào ở mét ${b.from} không chặn phố nào`).toBe(true);
  });

  it("chạy đúng chiều một chiều ngoài đời ở mọi đoạn", () => {
    for (const { start, end, edge } of loop.sections) {
      const { points, oneway } = graph.edges[edge]!;
      if (!oneway) continue;
      const near = (s: number) => { const [x, , z] = loop.points[s % loop.length]!; return points.reduce((best, p, i) => (Math.hypot(p[0] - x, p[2] - z) < Math.hypot(points[best]![0] - x, points[best]![2] - z) ? i : best), 0); };
      // Điểm của cạnh một chiều xếp theo chiều xe chạy: càng đi thì chỉ số càng tăng.
      expect(near(end)).toBeGreaterThanOrEqual(near(start));
    }
  });

  it("rào không lấn vào làn xe: hai bên tim đường luôn còn ít nhất 3 m", () => {
    expect(Math.min(...track.left, ...track.right)).toBeGreaterThan(3);
    for (const { points } of track.barriers) for (const [x, , z] of points) expect(Math.abs(track.locate(x, z, null).side)).toBeGreaterThan(3);
  });

  it("sáu chỗ xuất phát nằm sau vạch, trong lòng đường, không chồng nhau, cùng quay về phía vạch", () => {
    expect(track.grid).toHaveLength(GRID_SIZE);
    track.grid.forEach((slot, i) => {
      const { s, side } = track.locate(slot.x, slot.z, null);
      expect(track.gap(s, 0)).toBeLessThan(-5); expect(track.gap(s, 0)).toBeGreaterThan(-45);
      expect(Math.abs(side) + 1.1).toBeLessThan(track.edge({ s, side }));
      for (const other of track.grid.slice(i + 1)) expect(Math.hypot(other.x - slot.x, other.z - slot.z)).toBeGreaterThan(5);
      expect(Math.cos(slot.heading - track.grid[0]!.heading)).toBeGreaterThan(0.99);
    });
  });
});

/** Đường đi dạng điểm cách nhau khoảng 1 m, để cho xe thật chạy theo bằng người lái tự động. */
type Path = Point3[];
const onLoop = (from: number, to: number, side: (s: number) => number = () => 0): Path => {
  const step = Math.sign(to - from) || 1;
  return Array.from({ length: Math.abs(Math.round(to - from)) + 1 }, (_, i) => { const s = from + i * step; return track.offset(track.wrap(s), side(s)); });
};

describe("chống ăn gian", async () => {
  const ground = await loadGround();
  /** Cho xe thể thao thật chạy theo `path` (có thể qua vỉa hè, công viên, chạy ngược), có trọng tài và rào chắn. */
  function cheat(path: Path, { seconds = 60, back = false, lapFirst = 0 } = {}) {
    const { world, car, place, step } = mapWorld(ground);
    new BarrierColliders(world, track);
    const tracker = new LapTracker(track), all: RaceEvent[] = [], start = track.grid[0]!;
    place(start.x, start.y, start.z, start.heading);
    tracker.start(start.x, start.z);
    const fake = (points: Path) => new Autopilot({ length: points.length, points: points.map(([x, y, z]) => [x, y, z, 9, 9]), sections: [] }, { top: 22 });
    let wrong = false, returned = 0, i = 0;
    const tick = (input: typeof NO_INPUT) => {
      step(input); car.events.length = 0;
      const { x, z } = car.current.position, v = car.body.linvel();
      tracker.step(STEP, x, z, v.x, v.z, car.heading); wrong ||= tracker.wrongWay;
      for (const e of tracker.events) { all.push(e); if (e.kind === "return") { returned += 1; place(e.spot.x, e.spot.y, e.spot.z, e.spot.heading); } }
      tracker.events.length = 0;
    };
    if (lapFirst > 0) { // chạy tử tế trước tới mét này
      const honest = new Autopilot(loop); honest.start(start.x, start.z);
      while (honest.travelled < lapFirst) tick(honest.update(car));
    }
    const pilot = fake(path);
    if (!back) pilot.start(car.current.position.x, car.current.position.z);
    for (; i < seconds / STEP; i += 1) {
      if (returned > 0) break;
      if (back) tick({ ...NO_INPUT, brake: i % 600 < 300 ? 1 : 0, throttle: i % 600 < 300 ? 0 : 1 });
      else { tick(pilot.update(car)); if (pilot.travelled >= path.length - 25) break; }
    }
    return { tracker, all, wrong, returned, laps: all.filter((e) => e.kind === "lap").length, gates: all.filter((e) => e.kind === "gate").length, cuts: all.filter((e) => e.kind === "cut").length };
  }
  const uTurn = (s: number): Path => [...onLoop(s, s + 14, () => -4), ...Array.from({ length: 12 }, (_, i) => { const a = Math.PI * i / 11; return track.offset(track.wrap(s + 14 + 5.5 * Math.sin(a)), -4 + 9 * (1 - Math.cos(a)) / 2); }), ...onLoop(s + 14, s - 200, () => 5)];
  const results: Record<string, unknown> = {};
  const note = (name: string, r: ReturnType<typeof cheat>) => { results[name] = { vòng: r.laps, checkpoint: r.gates, cắt: r.cuts, "kéo về": r.returned, "báo ngược": r.wrong }; record("chong-an-gian", results); console.info(name, JSON.stringify(results[name])); return r; };

  it("1. lùi qua vạch đích rồi tiến qua lại nhiều lần", () => {
    const r = note("lùi qua vạch đích", cheat([], { seconds: 60, back: true }));
    expect(r.laps).toBe(0); expect(r.gates).toBeLessThanOrEqual(1);
  });
  it("2. chạy xong một vòng thì lùi qua vạch rồi qua lại: vẫn chỉ một vòng", () => {
    const r = note("xong một vòng rồi lùi qua lại vạch", cheat([], { seconds: 40, back: true, lapFirst: loop.length + 12 }));
    // 13 checkpoint của vòng đầu; tiến lên thật tới checkpoint 1 của vòng hai thì được tính thêm một.
    expect(r.laps).toBe(1); expect(r.tracker.lap).toBe(2); expect(r.gates).toBeLessThanOrEqual(14);
  });
  it("3. quay đầu ngay sau vạch, chạy ngược qua vạch", () => {
    const r = note("quay đầu chạy ngược qua vạch", cheat(uTurn(20), { seconds: 45 }));
    expect(r.wrong).toBe(true); expect(r.laps).toBe(0); expect(r.gates).toBe(0);
  });
  it("4. quay đầu giữa đường, qua lại một checkpoint", () => {
    const r = note("quay đầu qua lại checkpoint", cheat([...onLoop(126, 151, (s) => -4 * Math.min((s - 126) / 15, 1)), ...uTurn(152)], { seconds: 45, lapFirst: 130 }));
    expect(r.wrong).toBe(true); expect(r.gates).toBe(1);
  });
  it("5. cắt góc Hàng Khay - Đinh Tiên Hoàng qua vỉa hè bên hồ", () => {
    const [a, b] = [track.offset(1535, 4), track.offset(1622, 5)], mid = track.offset(1578, 19);
    const cut: Path = [...onLoop(1500, 1534, () => 3), ...[[a, mid], [mid, b]].flatMap(([p, q]) => Array.from({ length: 30 }, (_, i): Point3 => [p![0] + (q![0] - p![0]) * i / 30, 0, p![2] + (q![2] - p![2]) * i / 30])), ...onLoop(1623, 1700, () => 4)];
    const r = note("cắt góc cua qua vỉa hè", cheat(cut, { seconds: 40, lapFirst: 1500 }));
    expect(r.cuts + r.returned).toBeGreaterThan(0); expect(r.laps).toBe(0);
    if (!r.returned) expect(r.tracker.clean).toBe(false);
  });
  it("6. chạy dọc vỉa hè bên hồ", () => {
    const r = note("chạy dọc vỉa hè", cheat(onLoop(60, 400, (s) => (s < 90 ? 0 : track.left[s]! + 1.8)), { seconds: 40, lapFirst: 60 }));
    expect(r.cuts).toBe(1); expect(r.returned).toBe(1);
  });
  it("7. nhấp nhô ra vào vỉa hè từng chút để né luật", () => {
    const r = note("nhấp nhô ra vào vỉa hè", cheat(onLoop(60, 380, (s) => track.left[s]! + (s < 90 ? -3 : 0.4 + 1.6 * Math.sin(s / 7))), { seconds: 40, lapFirst: 60 }));
    expect(r.cuts).toBeGreaterThan(0); expect(r.tracker.clean && !r.returned).toBe(false);
  });
  it("8. lao thẳng vào công viên bờ hồ", () => {
    const [x, y, z] = track.offset(700, 0), [ex, , ez] = track.offset(700, 40);
    const r = note("băng qua công viên", cheat([...onLoop(660, 699), ...Array.from({ length: 80 }, (_, i): Point3 => [x + (ex - x) * i / 40, y, z + (ez - z) * i / 40])], { seconds: 25, lapFirst: 660 }));
    expect(r.returned).toBe(1); expect(r.laps).toBe(0);
  });
  it("9. rẽ vào Tràng Tiền để đi vòng: vướng rào", () => {
    const [ax, , az] = track.offset(1560, 0), [bx, , bz] = track.offset(1500, 0), out = Array.from({ length: 90 }, (_, i): Point3 => [ax + (ax - bx) * i / 60, 0, az + (az - bz) * i / 60]);
    const r = note("lao thẳng qua rào Tràng Tiền", cheat([...onLoop(1500, 1559), ...out], { seconds: 12, lapFirst: 1500 }));
    expect(r.laps).toBe(0); expect(Math.abs(r.tracker.spot.side)).toBeLessThan(track.edge(r.tracker.spot));
  });
  it("10. chạy ngược cả vòng hồ", () => {
    const tracker = new LapTracker(track), at = (s: number) => track.offset(track.wrap(s), 0);
    tracker.start(at(-7)[0], at(-7)[2]);
    let wrong = false;
    for (let d = 0; d < loop.length * 2.2; d += 0.4) { const [x, , z] = at(-7 - d), [dx, dz] = track.direction(Math.round(track.wrap(-7 - d))); tracker.step(STEP, x, z, -dx * 24, -dz * 24, Math.atan2(-dx, -dz)); wrong ||= tracker.wrongWay; }
    const forward = (metres: number) => { const from = tracker.spot.s; for (let d = 0; d < metres; d += 0.4) { const [x, , z] = at(from + d), [dx, dz] = track.direction(Math.round(track.wrap(from + d))); tracker.step(STEP, x, z, dx * 24, dz * 24, Math.atan2(dx, dz)); } };
    forward(loop.length * 1.1);
    results["chạy ngược 2 vòng rồi xuôi 1 vòng"] = { vòng: tracker.lap - 1, checkpoint: tracker.next - 1, "báo ngược": wrong }; record("chong-an-gian", results);
    expect(wrong).toBe(true); expect(tracker.events).toEqual([]);
  });
  it("11. nhấn R liên tục: không tiến thêm mét nào, mỗi lần đều bị phạt", () => {
    const tracker = new LapTracker(track), at = (s: number) => track.offset(track.wrap(s), 0);
    tracker.start(at(-7)[0], at(-7)[2]);
    for (let s = -7; s < 260; s += 0.5) { const [x, , z] = at(s); tracker.step(STEP, x, z, 0, 0, 0); }
    expect(tracker.next).toBe(3); // đã qua checkpoint 1 và 2
    const before = tracker.lapTime;
    for (let i = 0; i < 10; i += 1) tracker.giveUp();
    expect(tracker.next).toBe(3); expect(tracker.travel).toBe(track.gates[2]);
    expect(tracker.lapTime).toBeCloseTo(before + 10 * RESET_FINE, 6);
  });
  it("12. nhảy cóc sang phố bên kia hồ: không được checkpoint nào", () => {
    const tracker = new LapTracker(track), at = (s: number) => track.offset(track.wrap(s), 0);
    tracker.start(at(-7)[0], at(-7)[2]);
    const [x, , z] = at(1200); for (let i = 0; i < 60; i += 1) tracker.step(STEP, x, z, 0, 0, 0);
    expect(tracker.events.some((e) => e.kind === "return" && e.forced)).toBe(true); expect(tracker.events.some((e) => e.kind === "gate")).toBe(false);
  });
  it("vòng đã cắt vỉa hè không được làm kỷ lục dù nhanh hơn, và bị cộng giây phạt", () => {
    const tracker = new LapTracker(track); tracker.start(track.offset(track.wrap(-7), 0)[0], track.offset(track.wrap(-7), 0)[2]);
    for (let s = -7; s < loop.length + 2; s += 0.5) { const [x, , z] = track.offset(track.wrap(s), s > 100 && s < 112 ? track.left[Math.round(s)]! + 1.5 : 0); tracker.step(STEP, x, z, 0, 0, 0); }
    const lap = tracker.events.find((e) => e.kind === "lap")!;
    expect(lap.kind === "lap" && lap.result).toMatchObject({ lap: 1, clean: false, penalty: CUT_FINE });
  });
});

describe("kỷ lục", () => {
  it("dữ liệu hỏng, thiếu hoặc của đường đua cũ thì coi như chưa có, không làm hỏng game", () => {
    const store = memoryStore(), key = "hanoi-racing.record.sport.1";
    for (const text of ["{hỏng", "null", "{}", '{"time":-1,"splits":[]}', '{"time":60,"splits":[1,2]}', '{"time":"60","splits":[1]}']) { store.setItem(key, text); expect(loadRecord(store, "sport", 14)).toBeNull(); }
    store.setItem(key, JSON.stringify({ time: 60, splits: Array.from({ length: 14 }, (_, i) => i + 1), ghost: "@@@" }));
    expect(loadRecord(store, "sport", 14)).toMatchObject({ time: 60, ghost: null });
  });
  it("trình duyệt không cho lưu thì báo lại chứ không văng lỗi", () => {
    const full = { getItem: () => null, removeItem: () => undefined, setItem: () => { throw new Error("hết chỗ"); } };
    expect(saveRecord(full, "sport", { time: 60, splits: [60], date: "", ghost: null })).toBe(false);
  });
  it("xe bị chỉnh sức mạnh thì không lập kỷ lục, chỉ đổi âm lượng thì vẫn được", () => {
    const base = CARS[0]!.spec;
    expect(isStock({ ...base, volume: 0.1, shake: 0 }, base)).toBe(true); expect(isStock({ ...base, torqueScale: 2 }, base)).toBe(false);
  });
  it("bóng mờ: ghi, nén, giải nén rồi phát lại đúng chỗ, sai dưới 5 cm", () => {
    const recorder = new GhostRecorder(), pose = new Pose(), at = (t: number) => pose.position.set(t * 30, 0, Math.sin(t) * 20);
    for (let i = 0; i <= 600; i += 1) { at(i * STEP); recorder.add(i * STEP, pose); }
    const ghost = decodeGhost(encodeGhost(recorder.finish(10)!))!, out = new Pose();
    for (const t of [0.01, 3.33, 9.5]) { expect(ghostAt(ghost, t, out)).toBe(true); at(t); expect(out.position.distanceTo(pose.position)).toBeLessThan(0.05); }
    for (let i = 0; i < 400 * 60; i += 1) recorder.add(i * STEP, pose);
    expect(recorder.finish(400)).toBeNull(); // vòng quá dài
  });
});

it("cách viết thời gian", () => {
  expect(clockText(68.4129)).toBe("1:08,412"); expect(clockText(59.9996, 1)).toBe("0:59,9"); expect(clockText(0)).toBe("0:00,000");
  expect(deltaText(-0.421)).toBe("−0,42"); expect(deltaText(1.2)).toBe("+1,20");
});
