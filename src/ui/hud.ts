const SEGMENTS = 26;

/** Đồng hồ lái: km/h, số, vòng tua, và dòng nhắc ngắn. */
export class Hud {
  private readonly root = document.createElement("div");
  private readonly speed = document.createElement("b");
  private readonly gear = document.createElement("span");
  private readonly rpm = document.createElement("span");
  private readonly bar = document.createElement("div");
  private readonly note = document.createElement("div");
  private lit = -1;
  private noteTimer = 0;

  constructor(parent: HTMLElement) {
    this.root.id = "hud";
    for (let i = 0; i < SEGMENTS; i += 1) this.bar.append(document.createElement("i"));
    this.bar.className = "revs"; this.gear.className = "gear"; this.rpm.className = "rpm"; this.note.id = "note";
    this.note.setAttribute("role", "status");
    const unit = document.createElement("small"); unit.textContent = "km/h";
    const row = document.createElement("div"); row.className = "row";
    row.append(this.gear, this.speed, unit);
    this.root.append(this.bar, row, this.rpm);
    parent.append(this.root, this.note);
  }

  set visible(on: boolean) { this.root.hidden = !on; }

  update(kmh: number, gear: string, rpm: number, redline: number): void {
    const set = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text; };
    set(this.speed, String(Math.round(Math.abs(kmh))));
    set(this.gear, gear);
    set(this.rpm, `${(Math.round(rpm / 50) * 50).toLocaleString("vi-VN")} vòng/phút`);
    const lit = Math.round(Math.min(rpm / redline, 1) * SEGMENTS);
    if (lit === this.lit) return;
    this.lit = lit;
    [...this.bar.children].forEach((el, i) => { (el as HTMLElement).className = i < lit ? (i >= SEGMENTS - 4 ? "on red" : "on") : ""; });
  }

  /** Hiện một dòng ở giữa màn hình trong giây lát. */
  say(text: string): void {
    this.note.textContent = text;
    this.note.classList.add("show");
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.note.classList.remove("show"), 1400);
  }
}
