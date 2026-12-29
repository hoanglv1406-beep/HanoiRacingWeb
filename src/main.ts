import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { createFixedStep, STEP } from "./core/fixedStep";
import { type GpuInfo, readGpu } from "./core/gpu";

declare global {
  interface Window {
    /** Số liệu cho scripts/smoke.mjs đọc. */
    __smoke?: { gpu: GpuInfo; rapier: string; frames: number; steps: number };
  }
}

const SKY = "#a9bccb";

async function start(status: HTMLElement): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  document.body.prepend(renderer.domElement);
  const gpu = readGpu(renderer.getContext());

  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  // Lưới 100 x 100 m, mỗi ô 1 m: 1 unit = 1 m.
  scene.add(new THREE.GridHelper(100, 100, "#33414d", "#7c8f9d"));

  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 2000);
  camera.position.set(0, 6, 16);
  camera.lookAt(0, 0, 0);

  function resize(): void {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();

  const smoke = { gpu, rapier: RAPIER.version(), frames: 0, steps: 0 };
  window.__smoke = smoke;

  const advance = createFixedStep(() => {
    world.step();
    smoke.steps += 1;
  });

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    advance((now - last) / 1000);
    last = now;
    renderer.render(scene, camera);
    smoke.frames += 1;
  });

  const verdict = gpu.vendor === "nvidia" ? "Đúng card NVIDIA." : "KHÔNG phải card NVIDIA, xem PROGRESS.md để đổi.";
  status.dataset.gpu = gpu.vendor;
  status.textContent = `GPU: ${gpu.renderer}\n${verdict}\nthree.js r${THREE.REVISION} · Rapier ${smoke.rapier}`;
  console.info(`[GPU] ${gpu.renderer} (${gpu.vendor})`);
}

const status = document.querySelector<HTMLElement>("#status")!;
start(status).catch((error: unknown) => {
  status.textContent = `Không khởi động được: ${error instanceof Error ? error.message : String(error)}`;
  console.error(error);
});
