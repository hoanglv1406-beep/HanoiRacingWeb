import { type CarSpec, SPORT_CAR, TUNE_GROUPS } from "../vehicle/sportCar";

const STORE = "hanoi-racing.sport";

/** Thông số đã lưu lần trước, chỉ nhận số hợp lệ trong khoảng cho phép. */
export function loadSpec(saved: string | null): CarSpec {
  const spec = structuredClone(SPORT_CAR);
  try {
    const values = JSON.parse(saved ?? "{}") as Record<string, unknown>;
    for (const { key, min, max } of TUNE_GROUPS.flatMap((g) => g.rows)) {
      const value = values[key];
      if (typeof value === "number" && value >= min && value <= max) spec[key] = value;
    }
  } catch { /* dữ liệu lưu bị hỏng thì dùng mặc định */ }
  return spec;
}

/** Bảng F2: kéo là xe đổi ngay, tự nhớ cho lần sau. */
export class TunePanel {
  static storedSpec(): CarSpec { return loadSpec(localStorage.getItem(STORE)); }
  private readonly root = document.createElement("div");
  private readonly refreshers: (() => void)[] = [];

  constructor(parent: HTMLElement, private readonly spec: CarSpec, onChange: () => void, buttons: [label: string, run: () => void][]) {
    this.root.id = "tune"; this.root.hidden = true;
    const head = document.createElement("header");
    head.innerHTML = "<b>Chỉnh xe</b><span>F2 để đóng</span>";
    this.root.append(head);
    const bar = document.createElement("div"); bar.className = "buttons";
    const copy = () => {
      const changed = TUNE_GROUPS.flatMap((g) => g.rows).filter(({ key }) => spec[key] !== SPORT_CAR[key]).map(({ key }) => `${key}: ${spec[key]}`);
      const text = changed.length ? `${changed.join(", ")},` : "";
      return text ? navigator.clipboard.writeText(text).then(() => `Đã chép ${changed.length} thông số`) : Promise.resolve("Chưa đổi thông số nào");
    };
    const status = document.createElement("p"); status.setAttribute("role", "status");
    const all: [string, () => void][] = [
      ["Về mặc định", () => { Object.assign(spec, structuredClone(SPORT_CAR)); localStorage.removeItem(STORE); this.refresh(); onChange(); status.textContent = "Đã về mặc định"; }],
      ["Chép thông số đã đổi", () => { copy().then((text) => { status.textContent = text; }, () => { status.textContent = "Trình duyệt không cho chép"; }); }],
      ...buttons,
    ];
    for (const [label, run] of all) {
      const button = document.createElement("button"); button.type = "button"; button.textContent = label;
      button.addEventListener("click", () => { run(); button.blur(); });
      bar.append(button);
    }
    this.root.append(bar, status);
    for (const { title, rows } of TUNE_GROUPS) {
      const heading = document.createElement("h2"); heading.textContent = title;
      this.root.append(heading);
      for (const { key, label, min, max, step } of rows) {
        const line = document.createElement("label"), name = document.createElement("span"), value = document.createElement("output"), slider = document.createElement("input");
        name.textContent = label;
        Object.assign(slider, { type: "range", min: String(min), max: String(max), step: String(step) });
        const digits = (String(step).split(".")[1] ?? "").length;
        const show = () => { slider.value = String(spec[key]); value.textContent = spec[key].toFixed(digits); line.classList.toggle("changed", spec[key] !== SPORT_CAR[key]); };
        slider.addEventListener("input", () => { spec[key] = Number(slider.value); show(); this.save(); onChange(); });
        slider.addEventListener("change", () => slider.blur());
        line.append(name, value, slider);
        this.root.append(line);
        this.refreshers.push(show);
        show();
      }
    }
    parent.append(this.root);
  }

  toggle(): boolean { this.root.hidden = !this.root.hidden; if (!this.root.hidden) document.exitPointerLock(); return !this.root.hidden; }
  private refresh(): void { for (const show of this.refreshers) show(); }
  private save(): void {
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(TUNE_GROUPS.flatMap((g) => g.rows).filter(({ key }) => this.spec[key] !== SPORT_CAR[key]).map(({ key }) => [key, this.spec[key]]))));
  }
}
