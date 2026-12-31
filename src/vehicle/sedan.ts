import type { CarSpec } from "./carSpec";

/** SEDAN: êm, dễ lái, dẫn động cầu trước nên vào cua quá nhanh thì trượt đầu ra ngoài chứ khó văng đuôi. */
export const SEDAN: CarSpec = {
  name: "Sedan",
  shape: {
    halfWidth: 0.86, nose: 2.17, tail: 2.19, hullHeight: 0.5, cabin: { halfWidth: 0.64, halfHeight: 0.3, halfLength: 1.2, y: 0.98, z: -0.25 },
    chase: { distance: 5.9, height: 1.15 }, hoodEye: [0, 1.15, 0.95], cabinEye: [0.32, 1.1, -0.02],
    windshield: { base: [0.905, 0.99], top: [1.285, 0.2], halfBase: 0.7, halfTop: 0.69, blade: 0.82, pivots: [0.6, 0.02], still: { material: "Paint", low: [-0.7, 0.82, 0.86], high: [0.67, 0.99, 1.11] } },
  },
  mass: 1420, massHeight: 0.52, massForward: 0.12,
  wheelRadius: 0.308, halfTrack: 0.698, frontAxle: 1.301, rearAxle: 1.301,
  rideHz: 1.7, damping: 0.45, travel: 0.14,
  rollGain: 1.25, pitchGain: 1.5,
  frontGrip: 0.92, rearGrip: 1.12, peakSlip: 8, slideGrip: 0.82,
  traction: 1.02, loadSensitivity: 0.12,
  handbrakeGrip: 0.2, handbrakeForce: 5000, gripRecovery: 0.25, slideLimit: 23,
  powerSlide: 0.6,
  steerLow: 35, steerHigh: 4.5, steerFade: 42, steerSpeed: 85, steerReturn: 200,
  assist: 1, counterSteer: 0.8, spinDamping: 6,
  brakeForce: 17000, brakeBias: 0.64,
  frontDrive: 1,
  torqueCurve: [[0, 140], [1000, 180], [2000, 238], [4000, 260], [5500, 238], [6500, 190]],
  torqueScale: 1, idleRpm: 800, redline: 6400, engineBrake: 0.07,
  gears: [3.7, 2.15, 1.45, 1.08, 0.85, 0.69], reverseGear: 3.4, finalDrive: 3.9, shiftTime: 0.22, efficiency: 0.9,
  bounce: 0.7, kerbDrag: 1, shake: 1, cameraShake: 0.8, volume: 0.6,
  dragArea: 0.72, downforceArea: 0.1, rolling: 0.013,
};
