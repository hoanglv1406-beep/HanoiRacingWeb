import RAPIER from "@dimforge/rapier3d-compat";
import { describe, expect, it } from "vitest";
import { createFixedStep, STEP } from "../src/core/fixedStep";
import { classifyGpu } from "../src/core/gpu";
import { createPhysics } from "../src/core/physicsWorld";

describe("classifyGpu", () => {
  it.each([
    ["ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU (0x000028A1) Direct3D11 vs_5_0 ps_5_0, D3D11)", "nvidia"],
    ["ANGLE (Intel, Intel(R) UHD Graphics (0x000046A3) Direct3D11 vs_5_0 ps_5_0, D3D11)", "intel"],
    ["ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", "amd"],
    ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)", "software"],
    ["WebKit WebGL", "unknown"],
  ])("%s -> %s", (name, vendor) => expect(classifyGpu(name)).toBe(vendor));
});

describe("createFixedStep", () => {
  it.each([30, 60, 144])("chạy 60 bước mỗi giây ở màn hình %i Hz", (hz) => {
    let steps = 0;
    const advance = createFixedStep(() => (steps += 1));
    for (let i = 0; i < hz * 10; i += 1) advance(1 / hz);
    expect(Math.abs(steps - 600)).toBeLessThanOrEqual(1);
  });

  it("không chạy bù dồn dập sau khi tab bị ẩn", () => {
    let steps = 0;
    createFixedStep(() => (steps += 1))(30);
    expect(steps).toBeLessThanOrEqual(6);
  });
});

it("Rapier: hộp 1 m rơi xuống rồi nằm yên trên mặt đất", async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.5, 10).setTranslation(0, -0.5, 0));
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 3, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5), body);
  for (let i = 0; i < 300; i += 1) world.step();
  expect(body.translation().y).toBeCloseTo(0.5, 1);
  world.free();
});

it("bỏ phần dò khối mới của Rapier không làm kết quả mô phỏng khác đi", async () => {
  await RAPIER.init();
  const run = (world: RAPIER.World) => {
    world.timestep = STEP;
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 1, 50).setTranslation(0, -1, 0));
    const boxes = Array.from({ length: 12 }, (_, i) => { const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(i % 3 * 0.7, 1 + i * 1.1, 0).setLinvel(3 - i, 0, i % 2)); world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5), body); return body; });
    for (let i = 0; i < 300; i += 1) { if (i === 100) world.removeRigidBody(boxes.pop()!); world.step(); }
    return { spots: boxes.flatMap((b) => Object.values(b.translation())), colliders: world.colliders.len(), known: world.colliders.getAll().length };
  };
  const quick = run(createPhysics()), usual = run(new RAPIER.World({ x: 0, y: -9.81, z: 0 }));
  expect(quick).toEqual(usual);
  expect(quick.known).toBe(12);
});
