import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { groundHeight, type Manifest, type RoadGraph, RoadIndex, tileDistance, toLatLon } from "../src/world/mapData";

const read = <T>(name: string) => JSON.parse(readFileSync(`public/map/${name}`, "utf8")) as T;
const manifest = read<Manifest>("manifest.json");
const graph = read<RoadGraph>("roads.json");

describe("hệ tọa độ", () => {
  it.each(manifest.landmarks)("$name: đổi ngược ra đúng kinh vĩ độ", ({ position: [x, , z], lat, lon }) => {
    const got = toLatLon(manifest, x, z);
    // 1e-6 độ khoảng 0,1 m.
    expect(Math.abs(got.lat - lat)).toBeLessThan(1e-6);
    expect(Math.abs(got.lon - lon)).toBeLessThan(1e-6);
  });

  it("không lật gương: Nhà hát Lớn ở đông nam, đền Ngọc Sơn ở phía bắc hồ", () => {
    const at = (name: string) => manifest.landmarks.find((l) => l.name === name)!.position;
    expect(at("Nhà hát Lớn")[0]).toBeGreaterThan(400);
    expect(at("Nhà hát Lớn")[2]).toBeGreaterThan(400);
    expect(at("Đền Ngọc Sơn")[2]).toBeLessThan(-150);
  });
});

it("cao độ mặt đất khớp với tim đường", () => {
  const [west, south, east, north] = manifest.bounds;
  for (const edge of graph.edges) {
    if (edge.bridge) continue;
    for (const [x, y, z] of edge.points) {
      // Vài con đường chạy tiếp ra ngoài phạm vi map, nơi lưới cao độ không phủ.
      if (x < west || x > east || -z < south || -z > north) continue;
      expect(Math.abs(groundHeight(manifest, x, z) - y)).toBeLessThan(0.05);
    }
  }
});

it("khoảng cách tới ô", () => {
  expect(tileDistance({ x: 0, z: 0 }, 250, 100, 100)).toBe(0);
  expect(tileDistance({ x: 0, z: 0 }, 250, -30, -40)).toBe(50);
  expect(tileDistance({ x: -1, z: 1 }, 250, 10, 300)).toBe(10);
});

describe("mạng đường", () => {
  it("mọi cạnh nối đúng hai nút của nó", () => {
    for (const { points, from, to } of graph.edges) {
      for (const [point, node] of [[points[0]!, graph.nodes[from]!], [points.at(-1)!, graph.nodes[to]!]] as const) {
        expect(Math.hypot(point[0] - node[0], point[2] - node[1])).toBeLessThan(0.01);
      }
    }
  });

  it("đi được một vòng hồ đúng chiều xe chạy", () => {
    const next = new Map<number, { to: number; name: string }[]>();
    const link = (from: number, to: number, name: string) => next.set(from, [...(next.get(from) ?? []), { to, name }]);
    for (const e of graph.edges) {
      if (!["Phố Đinh Tiên Hoàng", "Phố Hàng Khay", "Phố Lê Thái Tổ"].includes(e.name)) continue;
      link(e.from, e.to, e.name);
      if (!e.oneway) link(e.to, e.from, e.name);
    }
    const reach = (start: number) => {
      const seen = new Set<number>(), queue = [start];
      while (queue.length) for (const { to } of next.get(queue.pop()!) ?? []) if (!seen.has(to)) { seen.add(to); queue.push(to); }
      return seen;
    };
    // Từ Hàng Khay lên Đinh Tiên Hoàng, qua Lê Thái Tổ rồi về lại Hàng Khay.
    const nodeOf = (name: string) => graph.edges.find((e) => e.name === name)!.from;
    const [khay, hoang, to] = ["Phố Hàng Khay", "Phố Đinh Tiên Hoàng", "Phố Lê Thái Tổ"].map(nodeOf) as [number, number, number];
    expect(reach(khay).has(hoang)).toBe(true);
    expect(reach(hoang).has(to)).toBe(true);
    expect(reach(to).has(khay)).toBe(true);
  });

  it("tra tên phố theo vị trí", () => {
    const roads = new RoadIndex(graph);
    const edge = graph.edges.find((e) => e.name === "Phố Tràng Tiền")!;
    const [x, , z] = edge.points[1]!;
    const hit = roads.nearest(x, z, 5, (e) => e.name !== "")!;
    expect(Math.hypot(hit.position[0] - x, hit.position[2] - z)).toBeCloseTo(hit.distance, 6);
    expect(Math.hypot(...hit.direction)).toBeCloseTo(1, 6);
    expect(roads.nearest(-9, -14, 25)).toBeNull(); // giữa hồ
  });
});

describe("tuyến đua quanh Hồ Gươm", () => {
  type Loop = { closed: boolean; length: number; reach: number; points: [number, number, number, number, number][]; sections: { start: number; end: number; edge: number; name: string }[] };
  const loop = read<Loop>("race_loop.json");
  const next = (i: number) => loop.points[(i + 1) % loop.length]!;

  it("khép kín, cách đều 1 m, không gãy góc", () => {
    expect(loop.points).toHaveLength(loop.length);
    loop.points.forEach(([x, , z], i) => {
      const step = Math.hypot(next(i)[0] - x, next(i)[2] - z);
      expect(step).toBeGreaterThan(0.95);
      expect(step).toBeLessThan(1.05);
    });
  });

  it("ngược kim đồng hồ khi nhìn từ trên xuống, bao trọn mặt hồ", () => {
    // x = Đông, z = Nam: diện tích theo (x, -z) dương là ngược kim đồng hồ.
    const area = loop.points.reduce((sum, [x, , z], i) => sum + (x * -next(i)[2] - next(i)[0] * -z) / 2, 0);
    expect(area).toBeGreaterThan(115_000);
  });

  it("đủ ba phố, trỏ đúng cạnh trong đồ thị, đủ rộng cho hai xe", () => {
    expect(new Set(loop.sections.map((s) => s.name))).toEqual(new Set(["Phố Đinh Tiên Hoàng", "Phố Hàng Khay", "Phố Lê Thái Tổ"]));
    expect(loop.sections[0]!.start).toBe(0);
    expect(loop.sections.at(-1)!.end).toBe(loop.length);
    for (const s of loop.sections) expect(graph.edges[s.edge]!.name).toBe(s.name);
    for (const [, , , left, right] of loop.points) expect(left + right).toBeGreaterThan(6);
  });
});
