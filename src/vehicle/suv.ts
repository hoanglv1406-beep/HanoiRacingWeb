import type { CarSpec } from "./carSpec";

/** SUV: nặng, cao, treo mềm nên nghiêng nhiều khi cua và phanh dài; bánh to nên leo vỉa hè nhẹ nhàng. Dẫn động bốn bánh. */
export const SUV: CarSpec = {
  name: "SUV",
  shape: {
    halfWidth: 0.92, nose: 2.24, tail: 2.37, hullHeight: 0.62, cabin: { halfWidth: 0.7, halfHeight: 0.38, halfLength: 1.6, y: 1.26, z: -0.5 },
    chase: { distance: 6.3, height: 1.4 }, hoodEye: [0, 1.48, 0.95], cabinEye: [0.42, 1.42, 0.0],
    windshield: { base: [1.23, 1.01], top: [1.6, 0.4], halfBase: 0.69, halfTop: 0.78, blade: 0.69, pivots: [0.6, 0.02], still: { material: "Paint", low: [-0.7, 1.12, 0.88], high: [0.65, 1.3, 1.14] } },
  },
  mass: 2150, massHeight: 0.66, massForward: 0.05,
  wheelRadius: 0.374, halfTrack: 0.729, frontAxle: 1.365, rearAxle: 1.365,
  rideHz: 1.4, damping: 0.42, travel: 0.18,
  rollGain: 1.3, pitchGain: 1.5,
  frontGrip: 0.88, rearGrip: 1.02, peakSlip: 9, slideGrip: 0.82,
  traction: 0.92, loadSensitivity: 0.14,
  handbrakeGrip: 0.35, handbrakeForce: 7500, gripRecovery: 0.3, slideLimit: 22,
  powerSlide: 0.7,
  steerLow: 34, steerHigh: 4, steerFade: 38, steerSpeed: 70, steerReturn: 180,
  assist: 1, counterSteer: 0.8, spinDamping: 6,
  brakeForce: 24000, brakeBias: 0.62,
  frontDrive: 0.45,
  torqueCurve: [[0, 170], [1000, 240], [2000, 320], [4000, 345], [5200, 325], [6200, 260]],
  torqueScale: 1, idleRpm: 750, redline: 6000, engineBrake: 0.07,
  gears: [3.8, 2.3, 1.55, 1.15, 0.88, 0.7], reverseGear: 3.4, finalDrive: 3.7, shiftTime: 0.26, efficiency: 0.88,
  bounce: 0.8, kerbDrag: 0.35, shake: 1, cameraShake: 0.8, volume: 0.6,
  dragArea: 1.05, downforceArea: 0, rolling: 0.015,
};
