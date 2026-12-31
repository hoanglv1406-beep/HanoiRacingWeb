import type { CarSpec } from "./carSpec";

/** XE THỂ THAO: nhanh, bám, văng đuôi được. Sửa ở đây, hoặc nhấn F2 trong game để chỉnh trực tiếp rồi bấm "Chép" và dán vào đây. */
export const SPORT_CAR: CarSpec = {
  name: "Xe thể thao",
  shape: {
    halfWidth: 1.05, nose: 2.38, tail: 1.9, hullHeight: 0.44, cabin: { halfWidth: 0.74, halfHeight: 0.32, halfLength: 1.32, y: 0.8, z: 0 },
    chase: { distance: 6.4, height: 1.05 }, hoodEye: [0, 1.03, 1.25], cabinEye: [0, 0.985, 0.42],
    windshield: { base: [0.885, 1.42], top: [1.065, 0.55], halfBase: 0.72, halfTop: 0.92, blade: 0.88, pivots: [0.66, 0.02], still: { material: "Trim", low: [-0.75, 0.84, 1.35], high: [0.75, 0.94, 1.49] } },
  },
  mass: 1420, massHeight: 0.46, massForward: 0.02,
  wheelRadius: 0.384, halfTrack: 0.98, frontAxle: 1.485, rearAxle: 1.314,
  rideHz: 1.9, damping: 0.42, travel: 0.13,
  rollGain: 2, pitchGain: 1.5,
  frontGrip: 0.98, rearGrip: 1.07, peakSlip: 7, slideGrip: 0.74,
  traction: 1.2, loadSensitivity: 0.12,
  handbrakeGrip: 0.25, handbrakeForce: 6500, gripRecovery: 0.4, slideLimit: 90,
  powerSlide: 1,
  steerLow: 33, steerHigh: 5, steerFade: 40, steerSpeed: 95, steerReturn: 220,
  assist: 1, counterSteer: 0.8, spinDamping: 4,
  brakeForce: 19500, brakeBias: 0.6,
  frontDrive: 0,
  torqueCurve: [[0, 250], [1000, 320], [2500, 450], [4500, 520], [6000, 510], [7200, 455], [8000, 380]],
  torqueScale: 1, idleRpm: 950, redline: 7800, engineBrake: 0.09,
  gears: [3.6, 2.35, 1.72, 1.34, 1.08, 0.9], reverseGear: 3.3, finalDrive: 3.9, shiftTime: 0.14, efficiency: 0.9,
  bounce: 1, kerbDrag: 1, shake: 1, cameraShake: 1, volume: 0.6,
  dragArea: 0.72, downforceArea: 0.9, rolling: 0.012,
};
