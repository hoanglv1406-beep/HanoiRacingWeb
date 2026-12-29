import type { CarSpec } from "./carSpec";

const RADS_TO_RPM = 60 / (2 * Math.PI);

/** Mô-men tại một vòng tua, nội suy theo bảng. */
export function torqueAt(curve: CarSpec["torqueCurve"], rpm: number): number {
  let [lowRpm, lowTorque] = curve[0]!;
  for (const [highRpm, highTorque] of curve) {
    if (rpm <= highRpm) return highRpm === lowRpm ? highTorque : lowTorque + (highTorque - lowTorque) * (rpm - lowRpm) / (highRpm - lowRpm);
    [lowRpm, lowTorque] = [highRpm, highTorque];
  }
  return 0;
}

/** Động cơ và hộp số tự động. `gear`: -1 là lùi, 1 trở lên là số tiến. */
export class Drivetrain {
  gear = 1;
  rpm: number;
  /** Còn đang sang số (giây): lúc này ngắt lực kéo. */
  private shifting = 0;
  private sinceShift = 1;

  constructor(private readonly spec: CarSpec) { this.rpm = spec.idleRpm; }

  reset(): void { this.gear = 1; this.rpm = this.spec.idleRpm; this.shifting = 0; this.sinceShift = 1; }

  get label(): string { return this.gear < 0 ? "R" : String(this.gear); }

  private ratio(gear = this.gear): number {
    return (gear < 0 ? this.spec.reverseGear : this.spec.gears[gear - 1]!) * this.spec.finalDrive;
  }

  private rpmIn(gear: number, speed: number): number {
    return Math.abs(speed) / this.spec.wheelRadius * this.ratio(gear) * RADS_TO_RPM;
  }

  /**
   * @param speed vận tốc dọc xe (m/s), âm là đang lùi
   * @param throttle 0..1
   * @param reverse người lái muốn lùi
   * @returns tổng lực kéo ở các bánh dẫn động (N), dương là đẩy tới
   */
  step(dt: number, speed: number, throttle: number, reverse: boolean, canShift: boolean): number {
    const { spec } = this;
    this.sinceShift += dt;
    this.shifting = Math.max(0, this.shifting - dt);
    if (reverse) this.gear = -1;
    else if (this.gear < 0) this.gear = 1;
    else if (canShift && this.shifting === 0) {
      const up = spec.redline * (0.62 + 0.35 * throttle);
      if (this.gear < spec.gears.length && this.rpmIn(this.gear, speed) > up && this.sinceShift > 0.4) this.shift(this.gear + 1);
      // Về số khi số thấp hơn vẫn còn xa ngưỡng lên số, để không nhảy qua nhảy lại.
      else if (this.gear > 1 && this.rpmIn(this.gear - 1, speed) < up * 0.8 && this.sinceShift > 0.3) this.shift(this.gear - 1);
    }
    const wheelRpm = this.rpmIn(this.gear, speed);
    // Số 1 và số lùi: côn trượt lúc đề pa nên máy quay nhanh hơn bánh.
    const slip = Math.abs(this.gear) === 1 ? spec.idleRpm + throttle * 3000 : spec.idleRpm;
    const target = Math.min(Math.max(wheelRpm, slip), spec.redline);
    this.rpm += (target - this.rpm) * (1 - Math.exp(-dt * 14));
    if (this.shifting > 0 || throttle <= 0 || wheelRpm >= spec.redline) return 0;
    const torque = torqueAt(spec.torqueCurve, target) * spec.torqueScale * throttle;
    return Math.sign(this.gear) * torque * this.ratio() * spec.efficiency / spec.wheelRadius;
  }

  private shift(gear: number): void {
    this.gear = gear;
    this.shifting = this.spec.shiftTime;
    this.sinceShift = 0;
  }
}
