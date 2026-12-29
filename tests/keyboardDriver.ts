import type { Controls, Vehicle } from "../src/vehicle/vehicle";

const DEG = Math.PI / 180;

/**
 * Người lái bằng bàn phím: mọi phím chỉ có bấm hoặc nhả, nhìn thấy xe trễ `delay` giây, đổi phím tối đa 10 lần mỗi giây.
 * Vào drift: giữ phím lái và Space, nhả Space, giữ ga; nhấp lái ngược khi đuôi văng quá. Sau `hold` giây thì thoát ra chạy thẳng.
 */
export class KeyboardDrifter {
  /** Thời gian liền mạch dài nhất góc trượt nằm trong 20-40 độ. */
  best = 0;
  peak = 0;
  /** Giây kể từ lúc bắt đầu thoát tới khi xe chạy thẳng lại, NaN nếu chưa. */
  recovered = NaN;
  private held = 0;
  private t = 0;
  private straight = 0;
  private leaving = NaN;
  private next = 0;
  private readonly seen: number[] = [];
  private readonly keys: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  constructor(private readonly side: 1 | -1, private readonly tap: number, private readonly hold = 2.1, private readonly delay = 0.15,
    /** Khi tắt trợ lái phải nhấp ga và đỡ lái sớm hơn: nhìn xa hơn chừng này lần. */ private readonly care = 1) {}

  /** Gọi mỗi bước 1/60 giây, sau khi xe đã cập nhật. */
  drive(car: Vehicle): Controls {
    const dt = 1 / 60, { keys, side } = this;
    // Góc văng tính dương khi đuôi văng đúng phía của cú cua này.
    const angle = -car.slipAngle * side / DEG;
    this.peak = Math.max(this.peak, Math.abs(angle));
    this.held = angle >= 20 && angle <= 40 ? this.held + dt : 0;
    this.best = Math.max(this.best, this.held);
    this.seen.push(angle);
    this.t += dt;
    const lag = this.seen.length - 1 - Math.round(this.delay / dt), was = this.seen[Math.max(lag, 0)]!, before = this.seen[Math.max(lag - 6, 0)]!;
    const soon = was + (was - before) * 2 * this.care; // đoán góc 0,2 giây tới, như người quen tay
    if (this.t < this.tap) return Object.assign(keys, { throttle: 0, steer: side, handbrake: true });
    keys.handbrake = false;
    if (Number.isNaN(this.leaving) && (this.best >= this.hold || this.t > 7)) this.leaving = this.t;
    if (this.t < this.next) return keys;
    this.next = this.t + 0.1;
    if (Number.isNaN(this.leaving)) {
      keys.throttle = soon > 48 / this.care ? 0 : 1;
      keys.steer = soon > 34 ? -side : soon < 29 ? side : 0;
      return keys;
    }
    keys.throttle = Math.abs(was) < 8 ? 1 : 0;
    keys.steer = soon > 10 ? -side : soon < -10 ? side : 0;
    this.straight = Math.abs(angle) < 4 && Math.abs(car.body.angvel().y) < 0.12 ? this.straight + 0.1 : 0;
    if (this.straight >= 0.4 && Number.isNaN(this.recovered)) this.recovered = this.t - this.leaving;
    return keys;
  }
}
