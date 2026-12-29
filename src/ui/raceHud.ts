import { clockText, deltaText } from "../race/format";
import { CUT_FINE } from "../race/lapTracker";
import type { TimeTrial, TrialEvent } from "../race/timeTrial";

const el = (tag: string, id = "", text = "") => { const node = document.createElement(tag); if (id) node.id = id; node.textContent = text; return node; };
const set = (node: HTMLElement, text: string) => { if (node.textContent !== text) node.textContent = text; };
const WHY = { cut: "Có cắt vỉa hè nên không tính kỷ lục", tuned: "Xe đã chỉnh trong F2 nên không tính kỷ lục", pilot: "Xe tự chạy nên không tính kỷ lục", "": "" };

/** Phần HUD của cuộc đua: số vòng, đồng hồ, vòng tốt nhất, chênh lệch, đếm ngược, cảnh báo. */
export class RaceHud {
  private readonly board = el("div", "lap");
  private readonly lap = el("span");
  private readonly time = el("b");
  private readonly best = el("dd");
  private readonly last = el("dd");
  private readonly big = el("div", "count");
  private readonly delta = el("div", "delta");
  private readonly alarm = el("div", "alarm");
  private readonly timers = new Map<HTMLElement, number>();

  constructor(parent: HTMLElement) {
    const list = el("dl"); list.append(el("dt", "", "Tốt nhất"), this.best, el("dt", "", "Vòng trước"), this.last);
    this.board.append(this.lap, this.time, list);
    this.big.setAttribute("role", "status"); this.delta.setAttribute("role", "status"); this.alarm.setAttribute("role", "alert");
    parent.append(this.board, this.big, this.delta, this.alarm);
    this.visible = false;
  }

  set visible(on: boolean) { this.board.hidden = !on; if (!on) this.clear(); }

  /** Xóa mọi dòng nhắc còn trên màn hình, dùng khi chạy lại hoặc về menu. */
  clear(): void {
    for (const node of [this.big, this.delta]) { window.clearTimeout(this.timers.get(node)); node.hidden = true; }
    this.alarm.hidden = true;
  }

  /** Hiện mọi thứ một lần sau màn hình tải để trình duyệt vẽ sẵn chữ. Không làm thì lần đầu vào đua hình đứng khoảng 70 ms. */
  rehearse(): void {
    this.visible = true;
    for (const [node, text] of [[this.lap, "Vòng 1"], [this.time, "0:00,0"], [this.best, "1:23,456"], [this.last, "7:89,000"], [this.big, "321Chạy!"], [this.delta, "−0,00 +0,00"], [this.alarm, "Ngược chiều! Quay đầu lại"]] as const) { node.textContent = text; node.hidden = false; }
  }

  private flash(node: HTMLElement, text: string, ms: number, mood = ""): void {
    node.textContent = text; node.dataset.mood = mood; node.hidden = false;
    window.clearTimeout(this.timers.get(node));
    this.timers.set(node, window.setTimeout(() => { node.hidden = true; }, ms));
  }

  event(event: TrialEvent): void {
    const mood = (delta: number | null) => (delta === null ? "" : delta <= 0 ? "good" : "bad");
    if (event.kind === "count") this.flash(this.big, String(event.left), 950);
    else if (event.kind === "go") this.flash(this.big, "Chạy!", 900, "go");
    else if (event.kind === "gate") { if (event.delta !== null) this.flash(this.delta, deltaText(event.delta), 2600, mood(event.delta)); }
    else if (event.kind === "cut") this.flash(this.delta, `Cắt vỉa hè: +${event.seconds} giây, vòng này không tính kỷ lục`, 3500, "bad");
    else if (event.kind === "return") this.flash(this.delta, `${event.forced ? "Ra khỏi đường đua" : "Đặt lại xe"}: về checkpoint cuối, +${event.seconds} giây`, 3000, "bad");
    else {
      const { result, record, delta, why } = event, time = clockText(result.time);
      this.flash(this.delta, record ? `Kỷ lục mới ${time}${delta === null ? "" : ` (${deltaText(delta)})`}` : `Vòng ${result.lap}: ${time}${delta === null ? "" : ` (${deltaText(delta)})`}${why ? `\n${WHY[why]}` : ""}`, 4500, record ? "good" : mood(delta));
    }
  }

  /** Gọi khoảng 20 lần mỗi giây. */
  update({ tracker, best, last, unsaved, running }: TimeTrial): void {
    set(this.lap, `Vòng ${tracker.lap}`);
    set(this.time, clockText(running ? tracker.lapTime : 0, 1));
    this.time.classList.toggle("fined", !tracker.clean);
    set(this.best, best ? `${clockText(best.time)}${unsaved ? " (chưa lưu được)" : ""}` : "chưa có");
    set(this.last, last ? clockText(last.time) : "chưa có");
    const alarm = tracker.wrongWay ? "Ngược chiều! Quay đầu lại" : tracker.offRoad ? `Ra khỏi đường! Đi tắt bị phạt ${CUT_FINE} giây` : "";
    this.alarm.hidden = alarm === ""; if (alarm) set(this.alarm, alarm);
  }
}
