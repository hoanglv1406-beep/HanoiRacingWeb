import { describe, expect, it } from "vitest";
import { type BenchFrame, summarize, verdictText } from "../src/core/bench";

const normal = (): BenchFrame => ({ gap: 7, cpu: 3, gpu: 3, late: 0.2 });
const run = (...bad: Partial<BenchFrame>[]) => { const frames = Array.from({ length: 1000 }, normal); bad.forEach((b, i) => Object.assign(frames[100 + i * 20]!, b)); return frames; };
const steady = Array.from({ length: 800 }, () => 7), peak = { calls: 260, triangles: 1.3e6 };

describe("Đo hiệu năng", () => {
  it("chạy đều thì không báo khựng", () => {
    const r = summarize(run(), steady, peak);
    expect(r.fps).toBeCloseTo(142.9, 1); expect(r.slow).toEqual({ game: 0, machine: 0, unsure: 0 }); expect(verdictText(r)).toContain("không có khung khựng");
  });
  it("CPU hoặc GPU của game làm lâu thì đổ cho game", () => {
    const r = summarize(run({ gap: 40, cpu: 36 }, { gap: 30, gpu: 28 }, { gap: 25, cpu: 20 }), steady, peak);
    expect(r.slow).toEqual({ game: 3, machine: 0, unsure: 0 }); expect(verdictText(r)).toContain("do game");
  });
  it("GPU chậm ở khung trước làm khung sau trễ vẫn là do game", () => {
    const frames = run({ gpu: 30 }); frames[101]!.gap = 34; expect(summarize(frames, steady, peak).slow.game).toBe(1);
  });
  it("game làm xong đúng nhịp mà khung vẫn trễ thì do máy", () => {
    const r = summarize(run({ gap: 40 }, { gap: 30 }, { gap: 25 }), steady, peak);
    expect(r.slow).toEqual({ game: 0, machine: 3, unsure: 0 }); expect(verdictText(r)).toContain("máy bận");
  });
  it("luồng chính kẹt ngoài phần game, hoặc không đo được GPU thì không kết luận", () => {
    expect(summarize(run({ gap: 40, late: 30 }, { gap: 40, gpu: null }), steady, peak).slow).toEqual({ game: 0, machine: 0, unsure: 2 });
  });
  it("vài khung lẻ trong một phút thì không khuyên hạ đồ họa", () => {
    const frames = Array.from({ length: 8500 }, normal); for (const i of [500, 3000, 6000]) Object.assign(frames[i]!, { gap: 62, cpu: 58 });
    const text = verdictText(summarize(frames, steady, peak)); expect(text).toContain("3 khung lẻ"); expect(text).toContain("do game"); expect(text).not.toContain("hạ một mức");
  });
  it("màn hình đứng yên mà vẫn khựng thì nhắc đóng chương trình khác", () => {
    const idle = steady.map((v, i) => (i % 80 === 0 ? 30 : v)), r = summarize(run({ gap: 40 }), idle, peak);
    expect(r.idleSlow).toBeGreaterThan(20); expect(verdictText(r)).toContain("đóng bớt");
  });
  it("1% thấp là trung bình của 1% khung chậm nhất", () => { expect(summarize(run(...Array.from({ length: 10 }, () => ({ gap: 20 }))), steady, peak).low1).toBeCloseTo(50, 5); });
});
