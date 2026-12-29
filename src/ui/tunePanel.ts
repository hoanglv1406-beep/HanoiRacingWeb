import { type CarSpec, TUNE_GROUPS } from "../vehicle/carSpec";
import type { CarModel } from "../vehicle/cars";

/** Thông số đã lưu lần trước, chỉ nhận số hợp lệ trong khoảng cho phép. */
export function loadSpec(saved: string | null, base: CarSpec): CarSpec {
  const spec = structuredClone(base);
  try {
    const values = JSON.parse(saved ?? "{}") as Record<string, unknown>;
    for (const { key, min, max } of TUNE_GROUPS.flatMap((g) => g.rows)) {
      const value = values[key];
      if (typeof value === "number" && value >= min && value <= max) spec[key] = value;
    }
  } catch { /* dữ liệu lưu bị hỏng thì dùng mặc định */ }
  return spec;
}

/** Bảng F2: kéo là xe đổi ngay; bấm Lưu thì lần sau mở game vẫn còn. */
export class TunePanel {
  static storedSpec(model: CarModel): CarSpec { return loadSpec(localStorage.getItem(model.store), model.spec); }
  private readonly root = document.createElement("div");
  private readonly refreshers: (() => void)[] = [];

  private readonly title = document.createElement("b");
  private readonly status = document.createElement("p");

  constructor(parent: HTMLElement, private model: CarModel, private spec: CarSpec, onChange: () => void, buttons: [label: string, run: () => void][]) {
    this.root.id = "tune"; this.root.hidden = true;
    const head = document.createElement("header");
    head.innerHTML = "<span>F2 để đóng</span>"; head.prepend(this.title);
    this.root.append(head);
    const bar = document.createElement("div"); bar.className = "buttons";
    const copy = () => {
      const changed = TUNE_GROUPS.flatMap((g) => g.rows).filter(({ key }) => this.spec[key] !== this.model.spec[key]).map(({ key }) => `${key}: ${this.spec[key]}`);
      const text = changed.length ? `${changed.join(", ")},` : "";
      return text ? navigator.clipboard.writeText(text).then(() => `Đã chép ${changed.length} thông số`) : Promise.resolve("Chưa đổi thông số nào");
    };
    const { status } = this; status.setAttribute("role", "status");
    const all: [string, () => void][] = [
      ["Lưu", () => { this.save(); status.textContent = "Đã lưu, lần sau mở game vẫn dùng"; }],
      ["Về mặc định", () => { Object.assign(this.spec, structuredClone(this.model.spec)); localStorage.removeItem(this.model.store); this.refresh(); onChange(); status.textContent = "Đã về mặc định"; }],
      ["Chép thông số đã đổi", () => { copy().then((text) => { status.textContent = text; }, () => { status.textContent = "Trình duyệt không cho chép"; }); }],
      ...buttons,
    ];
    for (const [label, run] of all) {
      const button = document.createElement("button"); button.type = "button"; button.textContent = label;
      button.addEventListener("click", () => { run(); button.blur(); });
      bar.append(button);
    }
    this.root.append(bar, status);
    for (const { title, folded, rows } of TUNE_GROUPS) {
      const group = document.createElement("details"), heading = document.createElement("summary");
      group.open = !folded; heading.textContent = title;
      heading.addEventListener("click", () => heading.blur());
      group.append(heading); this.root.append(group);
      for (const { key, label, hint, min, max, step, toggle } of rows) {
        const line = document.createElement("label"), name = document.createElement("span"), value = document.createElement("output"), slider = document.createElement("input"), help = document.createElement("small");
        name.textContent = label; help.textContent = hint; line.dataset.key = key;
        if (toggle) { slider.type = "checkbox"; line.classList.add("toggle"); } else Object.assign(slider, { type: "range", min: String(min), max: String(max), step: String(step) });
        const digits = (String(step).split(".")[1] ?? "").length;
        const show = () => { const { spec, model: { spec: base } } = this; if (toggle) slider.checked = spec[key] === 1; else slider.value = String(spec[key]); value.textContent = toggle ? (spec[key] ? "Bật" : "Tắt") : spec[key].toFixed(digits).replace(".", ","); line.classList.toggle("changed", spec[key] !== base[key]); };
        slider.addEventListener("input", () => { this.spec[key] = toggle ? Number(slider.checked) : Number(slider.value); show(); onChange(); status.textContent = "Đang thử, bấm Lưu để giữ lại"; });
        slider.addEventListener("change", () => slider.blur());
        line.append(name, value, slider, help);
        group.append(line);
        this.refreshers.push(show);
      }
    }
    parent.append(this.root);
    this.use(model, spec);
  }

  /** Chuyển bảng sang xe khác: mỗi xe có thông số và bản lưu riêng. */
  use(model: CarModel, spec: CarSpec): void {
    this.model = model; this.spec = spec;
    this.title.textContent = `Chỉnh ${model.spec.name}`; this.status.textContent = "";
    this.refresh();
  }

  close(): void { this.root.hidden = true; }
  toggle(): boolean { this.root.hidden = !this.root.hidden; if (!this.root.hidden) document.exitPointerLock(); return !this.root.hidden; }
  private refresh(): void { for (const show of this.refreshers) show(); }
  private save(): void {
    localStorage.setItem(this.model.store, JSON.stringify(Object.fromEntries(TUNE_GROUPS.flatMap((g) => g.rows).filter(({ key }) => this.spec[key] !== this.model.spec[key]).map(({ key }) => [key, this.spec[key]]))));
  }
}
