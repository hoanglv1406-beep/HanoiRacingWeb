import { clockText, deltaText } from "../race/format";
import { CUT_FINE } from "../race/lapTracker";
import { type MeetingEvent, type Race, type Racer, RACE_LAPS } from "../race/race";
import type { TimeTrial, TrialEvent } from "../race/timeTrial";

const el = (tag: string, id = "", text = "") => { const node = document.createElement(tag); if (id) node.id = id; node.textContent = text; return node; };
const set = (node: HTMLElement, text: string) => { if (node.textContent !== text) node.textContent = text; };
const WHY = { cut: "Có cắt vỉa hè nên không tính kỷ lục", tuned: "Xe đã chỉnh trong F2 nên không tính kỷ lục", pilot: "Xe tự chạy nên không tính kỷ lục", "": "" };

/** Một dòng trong bảng thứ hạng: xe ngay trước hoặc ngay sau mình. */
class Rival {
  readonly root = el("p"); private readonly chip = el("i"); readonly name = el("span"); readonly gap = el("b");
  constructor(private readonly label: string) { this.chip.className = "chip"; this.root.append(this.chip, this.name, this.gap); }
  update(racer: Racer | undefined, seconds: number | null): void {
    this.root.classList.toggle("none", !racer);
    set(this.name, racer ? `${this.label} ${racer.name}` : ""); if (racer && this.chip.dataset.color !== racer.color) { this.chip.dataset.color = racer.color; this.chip.style.background = racer.color; }
    set(this.gap, racer && seconds !== null ? `${seconds.toFixed(1).replace(".", ",")} giây` : "");
  }
}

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
  /** Bảng của Đua với AI: thứ hạng, vòng, giờ, xe trước và sau. */
  private readonly standing = el("div", "standing");
  private readonly place = el("b");
  private readonly among = el("small");
  private readonly round = el("span");
  private readonly clock = el("span");
  private readonly ahead = new Rival("Trước:");
  private readonly behind = new Rival("Sau:");
  private readonly timers = new Map<HTMLElement, number>();

  constructor(parent: HTMLElement) {
    const list = el("dl"); list.append(el("dt", "", "Tốt nhất"), this.best, el("dt", "", "Vòng trước"), this.last);
    this.board.append(this.lap, this.time, list);
    this.big.setAttribute("role", "status"); this.delta.setAttribute("role", "status"); this.alarm.setAttribute("role", "alert");
    const rank = el("div"), row = el("div"); rank.className = "rank"; row.className = "row"; rank.append(this.place, this.among); row.append(this.round, this.clock);
    this.standing.append(rank, row, this.ahead.root, this.behind.root);
    parent.append(this.standing, this.board, this.big, this.delta, this.alarm);
    this.show(null);
  }

  /** Đang tính giờ, đang đua với AI, hay không đua. */
  show(what: "trial" | "race" | null): void { this.board.hidden = what !== "trial"; this.standing.hidden = what !== "race"; if (!what) this.clear(); }

  /** Xóa mọi dòng nhắc còn trên màn hình, dùng khi chạy lại hoặc về menu. */
  clear(): void {
    for (const node of [this.big, this.delta]) { window.clearTimeout(this.timers.get(node)); node.hidden = true; }
    this.alarm.hidden = true;
  }

  /** Hiện mọi thứ một lần sau màn hình tải để trình duyệt vẽ sẵn chữ. Không làm thì lần đầu vào đua hình đứng khoảng 70 ms. */
  rehearse(): void {
    this.board.hidden = false; this.standing.hidden = false;
    for (const [node, text] of [[this.lap, "Vòng 1"], [this.time, "0:00,0"], [this.best, "1:23,456"], [this.last, "7:89,000"], [this.big, "321Chạy!"], [this.delta, "−0,00 +0,00"], [this.place, "1234567890"], [this.among, "/6"], [this.round, "Vòng 1/3"], [this.clock, "0:00,0"], ...[this.ahead, this.behind].flatMap(({ name, gap }): [HTMLElement, string][] => [[name, "Trước: Sau: Long"], [gap, "0,1 giây"]]), [this.alarm, "Ngược chiều! Quay đầu lại"]] as const) { node.textContent = text; node.hidden = false; }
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

  /** Sự kiện của Đua với AI. */
  meeting(event: MeetingEvent): void {
    if (event.kind === "count") this.flash(this.big, String(event.left), 950);
    else if (event.kind === "go") this.flash(this.big, "Chạy!", 900, "go");
    else if (!event.who.you) return;
    else if (event.kind === "cut") this.flash(this.delta, `Cắt vỉa hè: +${event.seconds} giây`, 3000, "bad");
    else if (event.kind === "return") this.flash(this.delta, event.forced ? "Ra khỏi đường đua: về checkpoint cuối" : "Đặt lại xe: về checkpoint cuối", 2600, "bad");
    else if (event.kind === "lap") { if (event.lap < RACE_LAPS) this.flash(this.delta, `${event.lap === RACE_LAPS - 1 ? "Vòng cuối! " : ""}Vòng ${event.lap}: ${clockText(event.time, 2)}`, 3500); }
    else this.flash(this.big, event.who.place === 1 ? "Về nhất!" : `Hạng ${event.who.place}`, 2400, event.who.place === 1 ? "go" : "end");
  }

  /** Gọi khoảng 20 lần mỗi giây. */
  updateRace(race: Race): void {
    const { you, order } = race, { tracker } = you, front = order[you.place - 2], rear = order[you.place];
    set(this.place, String(you.place)); set(this.among, `/${order.length}`);
    set(this.round, `Vòng ${Math.min(tracker.lap, RACE_LAPS)}/${RACE_LAPS}`); set(this.clock, clockText(you.finish ?? race.clock, 1));
    this.ahead.update(front, front && front.finish === null ? race.secondsBehind(you, front) : null); this.behind.update(rear, rear && you.finish === null ? race.secondsBehind(rear, you) : null);
    this.warn(you.finish === null && race.running ? tracker : null);
  }

  /** Gọi khoảng 20 lần mỗi giây. */
  update({ tracker, best, last, unsaved, running }: TimeTrial): void {
    set(this.lap, `Vòng ${tracker.lap}`);
    set(this.time, clockText(running ? tracker.lapTime : 0, 1));
    this.time.classList.toggle("fined", !tracker.clean);
    set(this.best, best ? `${clockText(best.time)}${unsaved ? " (chưa lưu được)" : ""}` : "chưa có");
    set(this.last, last ? clockText(last.time) : "chưa có");
    this.warn(tracker);
  }

  private warn(tracker: { wrongWay: boolean; offRoad: boolean } | null): void {
    const alarm = !tracker ? "" : tracker.wrongWay ? "Ngược chiều! Quay đầu lại" : tracker.offRoad ? `Ra khỏi đường! Đi tắt bị phạt ${CUT_FINE} giây` : "";
    this.alarm.hidden = alarm === ""; if (alarm) set(this.alarm, alarm);
  }
}
