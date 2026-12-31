import { type BenchResult, verdictText } from "../core/bench";
import { LEVELS } from "../race/aiDriver";
import { clockText } from "../race/format";
import { RACE_LAPS, type Race, RIVALS } from "../race/race";
import type { LapRecord } from "../race/records";
import { assignKey, assignPad, type Bindings, type Command, COMMANDS, defaults, isStick, keyName, padName } from "../vehicle/bindings";
import { CARS, type CarModel } from "../vehicle/cars";
import { activePad } from "../vehicle/driverInput";
import { QUALITIES } from "../view/quality";
import { SKIES, skyKind } from "../view/weatherKinds";
import type { Settings } from "./settings";

export type GameMode = "trial" | "free" | "race";
export type Screen = "main" | "car" | "settings" | "keys" | "pause" | "results" | "bench" | "welcome";

export interface MenuHooks {
  play(mode: GameMode): void;
  resume(): void; restart(): void; quit(): void;
  /** Đổi xe đang trưng bày. */
  car(model: CarModel): void;
  /** Kỷ lục đang lưu của một xe. */
  record(car: string): LapRecord | null;
  settings(next: Settings): void;
  /** Chạy bài đo hiệu năng 60 giây. */
  measure(): void;
  /** Bảng phím vừa đổi. */
  keys(): void;
  /** Vào bài học lái; đánh dấu đã hỏi lần đầu; đo nhanh rồi tự chọn mức đồ họa. */
  learn(): void; seen(): void; auto(): void;
}
const HELP_KEYS = "Chọn một ô rồi bấm phím mới. Cố định: Esc tạm dừng, F2 chỉnh xe, F3 bảng kỹ thuật, F11 toàn màn hình.";

const MODES: { id: GameMode; name: string; about: string; go: string }[] = [
  { id: "trial", name: "Tính giờ", about: "Phá kỷ lục của chính mình quanh Hồ Gươm", go: "Vào đua" },
  { id: "free", name: "Chạy tự do", about: "Cả khu phố quanh hồ, không rào chắn", go: "Lên đường" },
  { id: "race", name: "Đua với AI", about: `${RIVALS} đối thủ, ${RACE_LAPS} vòng, ba độ khó`, go: "Vào đua" },
];
/** Đầu và cuối thang của ba thanh so sánh. */
const BARS: { label: string; text(car: CarModel): string; part(car: CarModel): number }[] = [
  { label: "Tốc độ tối đa", text: ({ stats }) => `${stats.top} km/h`, part: ({ stats }) => stats.top / 330 },
  { label: "Bám đường", text: ({ stats }) => `${stats.grip.toFixed(2).replace(".", ",")} g`, part: ({ stats }) => stats.grip / 1.1 },
  { label: "Phanh 100-0", text: ({ stats }) => `${stats.brake} m`, part: ({ stats }) => 32 / stats.brake },
];

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}
function button(className: string, run: () => void, ...children: (Node | string)[]): HTMLButtonElement {
  const node = make("button", className, ...children); node.type = "button";
  node.addEventListener("click", run);
  return node;
}

/** Menu chính, chọn xe, cài đặt, bảng phím, tạm dừng. Dùng được bằng bàn phím, chuột và tay cầm. */
export class Menu {
  private readonly root = make("nav", "menu");
  private readonly screens: Record<Screen, HTMLElement>;
  private readonly trail: Screen[] = [];
  private readonly credits = document.querySelector<HTMLDialogElement>("#credits")!;
  private mode: GameMode = "trial";
  private model: CarModel = CARS[0]!;
  private readonly title = make("h2"); private readonly name = make("h3"); private readonly bars = make("div", "bars");
  private readonly rivals = make("div", "choices");
  private readonly keyNote = make("p", "note", HELP_KEYS); private readonly greeting = make("p", "note"); private readonly cells: { cell: HTMLButtonElement; text(): string; name: string }[] = [];
  /** Vẽ lại dòng chọn trời, khi kiểu trời bị đổi từ bên ngoài (tải ảnh hỏng nên quay về trời cũ). */
  private showSky = (): void => undefined;
  private readonly result = { title: make("h2"), note: make("p", "note"), table: make("tbody") };
  private readonly measured = { note: make("p", "note"), table: make("tbody") };
  private readonly measure = button("small", () => this.hooks.measure(), "Đo hiệu năng (khoảng 70 giây)");
  private readonly auto = button("small", () => undefined, "Tự chọn đồ họa theo máy"); private readonly autoNote = make("p", "auto");
  private readonly record = make("p", "record"); private readonly go = button("primary", () => this.hooks.play(this.mode));
  /** Nút tay cầm đang giữ và lúc được lặp lại lệnh di chuyển. */
  private readonly held = new Set<string>();
  private repeatAt = 0;
  /** Mọi nút tay cầm đã nhả ra từ lúc bắt đầu chờ gán. */
  private padFree = false;

  constructor(parent: HTMLElement, private readonly hooks: MenuHooks, private readonly settings: Settings, private readonly bindings: Bindings) {
    this.root.setAttribute("aria-label", "Menu");
    this.screens = { main: this.main(), car: this.garage(), settings: this.options(), keys: this.keyScreen(), welcome: this.welcome(), pause: this.pause(), results: this.results(), bench: this.bench() };
    for (const [name, node] of Object.entries(this.screens)) { node.dataset.screen = name; node.hidden = true; this.root.append(node); }
    this.root.hidden = true;
    // Rê chuột tới đâu thì chọn tới đó, để chuột và bàn phím không chỉ hai chỗ khác nhau.
    // Chuột nằm im thì không tính: đổi màn hình làm mục khác trôi vào dưới con trỏ, không được giành quyền chọn của phím.
    this.root.addEventListener("pointermove", ({ target, movementX, movementY }) => {
      const item = movementX || movementY ? (target as HTMLElement).closest<HTMLElement>("button, input") : null;
      if (item && item !== document.activeElement && item.tabIndex >= 0) item.focus();
    });
    // Bắt trước DriverInput để phím trong menu không thành lệnh lái xe.
    window.addEventListener("keydown", (event) => this.key(event), { capture: true });
    parent.append(this.root);
  }

  get open(): boolean { return !this.root.hidden; }
  get screen(): Screen | undefined { return this.trail.at(-1); }

  /** Mở menu ở một màn hình gốc (main hoặc pause). */
  show(screen: Screen): void { this.cancelCapture(); this.trail.length = 0; this.trail.push(screen); this.render(); }
  hide(): void { this.cancelCapture(); this.root.hidden = true; if (this.credits.open) this.credits.close(); (document.activeElement as HTMLElement | null)?.blur(); }

  /** Xe đang trưng bày vừa đổi từ bên ngoài. */
  use(model: CarModel): void { this.model = model; this.showSky(); this.renderCar(); }

  /** Mở lại Cài đặt từ menu chính, sau khi đo máy. */
  enterSettings(note: string): void { this.trail.splice(0, Infinity, "main", "settings"); this.showGraphics(); this.render(); this.autoNote.textContent = note; this.auto.focus(); }

  private enter(screen: Screen): void { this.trail.push(screen); this.render(); }
  private back(): void {
    this.cancelCapture();
    if (this.trail.length > 1) { const from = this.trail.pop()!; this.render(from); } else if (this.screen === "pause") this.hooks.resume();
  }

  private render(from?: Screen): void {
    this.root.hidden = false;
    for (const [name, node] of Object.entries(this.screens)) node.hidden = name !== this.screen;
    this.root.dataset.screen = this.screen;
    if (this.screen === "car") this.renderCar();
    // Đang dở cuộc đua thì không đo, vì đo xong sẽ mất cuộc đua đó.
    this.measure.hidden = this.auto.hidden = this.trail[0] !== "main"; this.autoNote.textContent = "";
    // Quay lại thì chọn đúng mục vừa vào.
    const items = this.items();
    (items.find((item) => from !== undefined && (item.dataset.to === from || (from === "car" && item.dataset.mode === this.mode))) ?? items.find((item) => item.classList.contains("primary")) ?? items[0])?.focus();
  }

  private main(): HTMLElement {
    const list = make("div", "modes");
    for (const { id, name, about } of MODES) {
      const item = button("mode", () => { this.mode = id; this.enter("car"); }, make("strong", "", name), make("span", "", about));
      item.dataset.mode = id; list.append(item);
    }
    return make("section", "", make("header", "plate", make("h1", "", "Hà Nội Racing"), make("p", "", "Vòng Hồ Gươm dài 1.731 m")), list, make("footer", "", this.link("Cài đặt", "settings"), this.link("Bảng phím", "keys"), button("small", () => this.hooks.learn(), "Học lái"), this.musicButton(), button("small", () => this.credits.showModal(), "Credits")));
  }

  /** Nút bật tắt nhạc ngay ở menu chính. */
  private musicButton(): HTMLButtonElement {
    const node = button("small", () => { this.settings.musicOn = !this.settings.musicOn; this.hooks.settings(this.settings); this.showMusic(); });
    this.showMusic = () => { node.textContent = this.settings.musicOn ? "Tắt nhạc" : "Bật nhạc"; }; this.showMusic(); return node;
  }
  private showMusic = (): void => undefined;
  private showGraphics = (): void => undefined;

  private link(label: string, to: Screen, className = "small"): HTMLButtonElement { const node = button(className, () => this.enter(to), label); node.dataset.to = to; return node; }
  private backButton(label = "Quay lại"): HTMLButtonElement { return button("small", () => this.back(), label); }

  private garage(): HTMLElement {
    const arrow = (delta: number, label: string, sign: string) => { const node = button("arrow", () => this.turn(delta), sign); node.setAttribute("aria-label", label); node.tabIndex = -1; return node; };
    this.name.setAttribute("aria-live", "polite");
    const { settings } = this;
    this.rivals.append(
      this.choice("Độ khó", LEVELS.map(({ name, about }) => ({ text: name, about })), () => LEVELS.findIndex(({ id }) => id === settings.level), (i) => { settings.level = LEVELS[i]!.id; }),
      this.choice("Đối thủ", [{ text: "Cùng loại xe", about: "Công bằng, hơn nhau ở tay lái" }, { text: "Trộn xe", about: "Đủ thể thao, sedan, SUV" }], () => Number(settings.mixed), (i) => { settings.mixed = i === 1; }));
    const sky = this.choice("Trời", SKIES.map(({ name, about }) => ({ text: name, about })), () => SKIES.findIndex(({ id }) => id === settings.sky), (i) => { settings.sky = SKIES[i]!.id; this.renderCar(); });
    this.showSky = () => { sky.dispatchEvent(new Event("show")); };
    return make("section", "", this.title, make("div", "picker", arrow(-1, "Xe trước", "‹"), this.name, arrow(1, "Xe sau", "›")), this.bars, this.record,
      make("div", "choices", sky), this.rivals, this.go, make("footer", "", this.backButton()));
  }

  /** Một lựa chọn trong vài giá trị: bấm để sang giá trị kế, hoặc mũi tên trái phải khi đang chọn dòng này. */
  private choice(label: string, values: readonly { text: string; about: string }[], at: () => number, set: (index: number) => void): HTMLButtonElement {
    const value = make("b"), about = make("small"), show = () => { value.textContent = values[at()]!.text; about.textContent = values[at()]!.about; };
    const step = (delta: number) => { set((at() + delta + values.length) % values.length); show(); this.hooks.settings(this.settings); };
    const node = button("choice", () => step(1), make("span", "", label), value, about);
    node.addEventListener("step", (event) => step((event as CustomEvent<number>).detail)); node.addEventListener("show", show); show();
    return node;
  }

  private turn(delta: number): void { this.hooks.car(CARS[(CARS.indexOf(this.model) + delta + CARS.length) % CARS.length]!); }

  private renderCar(): void {
    const { model } = this, best = this.hooks.record(model.id);
    this.title.textContent = MODES.find(({ id }) => id === this.mode)!.name; this.name.textContent = model.spec.name;
    this.bars.replaceChildren(...BARS.map(({ label, text, part }) => {
      const fill = make("i"); fill.style.width = `${Math.round(Math.min(part(model), 1) * 100)}%`;
      return make("div", "bar", make("span", "", label), make("b", "", text(model)), make("div", "track", fill));
    }));
    this.record.hidden = this.mode !== "trial";
    this.record.textContent = `${best ? `Kỷ lục của xe này: ${clockText(best.time)}` : "Xe này chưa có kỷ lục"}${skyKind(this.settings.sky).wet ? " (đường ướt)" : ""}`;
    this.rivals.hidden = this.mode !== "race";
    this.go.textContent = MODES.find(({ id }) => id === this.mode)!.go;
  }

  private results(): HTMLElement {
    const { title, note, table } = this.result;
    title.setAttribute("aria-live", "polite");
    return make("section", "", title, note, make("table", "", make("thead", "", make("tr", "", ...["", "Tay đua", "Tổng", "Vòng nhanh nhất"].map((text) => make("th", "", text)))), table),
      make("div", "list", button("primary", () => this.hooks.restart(), "Đua lại"), button("", () => this.hooks.quit(), "Về menu chính")));
  }

  /** Điền bảng kết quả. Gọi lại mỗi khi có thêm xe về đích. */
  showResults(race: Race, tuned: boolean): void {
    const { title, note, table } = this.result, order = race.results(), you = order.findIndex((r) => r.you), first = order[0]!, time = (seconds: number) => clockText(seconds, 2);
    title.textContent = you === 0 ? "Về nhất!" : `Về thứ ${["", "hai", "ba", "tư", "năm", "sáu"][you]}`;
    note.textContent = `Mức ${LEVELS.find(({ id }) => id === race.setup.level)!.name}${race.setup.mixed ? ", trộn xe" : ""}${race.you.fine ? `, bạn bị cộng ${race.you.fine} giây vì cắt vỉa hè` : ""}${tuned ? ", xe đã chỉnh thông số" : ""}`;
    table.replaceChildren(...order.map((racer, i) => {
      const chip = make("i", "chip"), total = racer.finish === null ? "đang chạy" : i === 0 ? time(racer.finish + racer.fine) : `+${(racer.finish + racer.fine - first.finish! - first.fine).toFixed(2).replace(".", ",")}`;
      chip.style.background = racer.color;
      return make("tr", racer.you ? "you" : "", make("th", "", String(i + 1)), make("td", "", chip, racer.name, make("small", "", ` ${racer.model.spec.name}`)), make("td", "", total), make("td", "", racer.laps.length ? time(Math.min(...racer.laps)) : ""));
    }));
  }

  private options(): HTMLElement {
    const slider = (key: "volume" | "engine" | "effects" | "music" | "shake", label: string) => {
      const input = make("input"), value = make("output");
      Object.assign(input, { type: "range", min: "0", max: "100", step: "5", value: String(Math.round(this.settings[key] * 100)) });
      const show = () => { value.textContent = `${input.value}%`; };
      input.addEventListener("input", () => { this.settings[key] = Number(input.value) / 100; show(); this.hooks.settings(this.settings); });
      show(); input.dataset.key = key;
      return make("label", "slider", make("span", "", label), value, input);
    };
    const section = make("section", "", make("h2", "", "Cài đặt"), slider("volume", "Âm lượng tổng"), slider("engine", "Động cơ"), slider("effects", "Hiệu ứng, không khí"), slider("music", "Nhạc menu"),
      this.choice("Nhạc", [{ text: "Bật", about: "Chỉ phát ở menu" }, { text: "Tắt", about: "Menu im lặng" }], () => Number(!this.settings.musicOn), (i) => { this.settings.musicOn = i === 0; this.showMusic(); }), slider("shake", "Rung khi va chạm"));
    const graphics = this.choice("Đồ họa", QUALITIES.map(({ name, about }) => ({ text: name, about })), () => QUALITIES.findIndex(({ id }) => id === this.settings.quality), (i) => { this.settings.quality = QUALITIES[i]!.id; });
    this.auto.addEventListener("click", () => this.hooks.auto()); this.showGraphics = () => { graphics.dispatchEvent(new Event("show")); };
    section.append(graphics, this.auto, this.autoNote, this.measure, make("footer", "", this.backButton())); return section;
  }

  private bench(): HTMLElement {
    return make("section", "", make("h2", "", "Kết quả đo hiệu năng"), this.measured.note, make("table", "", this.measured.table),
      make("div", "list", button("primary", () => this.hooks.measure(), "Đo lại"), button("", () => this.back(), "Quay lại")));
  }

  /** Mở bảng kết quả đo, bấm Quay lại thì về Cài đặt. */
  showBench(result: BenchResult, gpu: string): void {
    const number = (value: number, digits = 0) => value.toFixed(digits).replace(".", ","), { slow, idleSlow } = result, total = slow.game + slow.machine + slow.unsure;
    this.measured.note.textContent = verdictText(result);
    const rows: [string, string][] = [
      ["Mức đồ họa", `${QUALITIES.find(({ id }) => id === this.settings.quality)!.name}, 6 xe, ${number(result.seconds)} giây`],
      ["FPS trung bình", number(result.fps, 1)], ["1% thấp", `${number(result.low1, 1)} FPS`], ["Khung lâu nhất", `${number(result.worst, 1)} ms`],
      ["Lượt vẽ nhiều nhất", number(result.calls)], ["Tam giác nhiều nhất", `${number(result.triangles / 1e6, 2)} triệu`],
      ["Mỗi khung", `CPU ${number(result.cpu, 1)} ms, card đồ họa ${result.gpu === null ? "không đo được" : `${number(result.gpu, 1)} ms`}`],
      ["Khung khựng", total ? `${total}: ${slow.game} do game, ${slow.machine} do máy bận, ${slow.unsure} chưa rõ` : "0"],
      ["Màn hình đứng yên", `${number(idleSlow)} khung khựng mỗi phút`], ["Card đồ họa", gpu],
    ];
    this.measured.table.replaceChildren(...rows.map(([label, value]) => make("tr", "", make("th", "", label), make("td", "", value))));
    this.trail.splice(0, Infinity, "main", "settings", "bench"); this.render();
  }

  // ---- bảng phím

  /** Đang chờ người chơi bấm phím hoặc nút mới cho ô này. `clash` là phím vừa báo trùng, bấm lại lần nữa thì đổi chỗ. */
  private capture: { command: Command; slot: number; pad: boolean; clash: string | number | null; cell: HTMLButtonElement } | null = null;

  private keyScreen(): HTMLElement {
    const table = make("table", "", make("thead", "", make("tr", "", ...["", "Bàn phím", "Phím phụ", "Tay cầm"].map((text) => make("th", "", text))))), body = make("tbody");
    COMMANDS.forEach(({ id, name }, row) => {
      const cells = [0, 1].map((slot) => this.keyCell(id, slot, false, row)); const line = make("tr", "", make("th", "", name), ...cells.map((cell) => make("td", "", cell)));
      line.append(isStick(id) ? make("td", "fixed", "Cần trái") : make("td", "", this.keyCell(id, 2, true, row))); body.append(line);
    });
    table.append(body); this.keyNote.setAttribute("role", "status"); this.showKeys();
    return make("section", "", make("h2", "", "Bảng phím"), table, this.keyNote, make("footer", "", this.backButton(), button("small", () => { this.cancelCapture(); Object.assign(this.bindings, defaults()); this.changedKeys("Đã về bảng phím mặc định."); }, "Về mặc định")));
  }
  private keyCell(command: Command, slot: number, pad: boolean, row: number): HTMLButtonElement {
    const cell = button("key", () => this.beginCapture({ command, slot, pad, clash: null, cell })); cell.dataset.cell = `${row},${slot}`; cell.dataset.command = command;
    this.cells.push({ cell, text: () => (pad ? padName(this.bindings.pad[command]) : keyName(this.bindings.keys[command][slot] ?? "")), name: `${COMMANDS[row]!.name}, ${pad ? "tay cầm" : slot ? "phím phụ" : "bàn phím"}` }); return cell;
  }
  private showKeys(): void { for (const { cell, text, name } of this.cells) { cell.textContent = text(); cell.classList.toggle("empty", text() === "trống"); cell.classList.remove("wait"); cell.setAttribute("aria-label", `${name}: ${text()}`); } }
  private changedKeys(text: string): void { this.capture = null; this.showKeys(); this.tell(text); this.hooks.keys(); }
  private tell(text: string, bad = false): void { this.keyNote.textContent = text; this.keyNote.classList.toggle("bad", bad); }
  private beginCapture(capture: NonNullable<Menu["capture"]>): void {
    if (capture.pad && !activePad()) { this.tell("Chưa thấy tay cầm. Cắm tay cầm, bấm một nút trên đó rồi thử lại.", true); return; }
    this.cancelCapture(); this.capture = capture; this.padFree = false; capture.cell.classList.add("wait"); capture.cell.textContent = capture.pad ? "bấm nút…" : "bấm phím…"; this.settle();
    this.tell(capture.pad ? "Bấm nút muốn dùng trên tay cầm. Esc để thôi." : "Bấm phím muốn dùng. Esc để thôi, Delete để bỏ trống.");
  }
  private cancelCapture(): void { if (!this.capture) return; this.capture = null; this.showKeys(); this.tell(HELP_KEYS); }
  private take(code: string | number): void {
    const { command, slot, pad, clash } = this.capture!, swap = clash === code, name = pad ? padName(code as number) : keyName(code as string), what = COMMANDS.find(({ id }) => id === command)!.name;
    const { text, clash: other } = pad ? assignPad(this.bindings, command, code as number, swap) : assignKey(this.bindings, command, slot, code as string, swap);
    if (text) { this.capture!.clash = other ? code : null; this.tell(text, true); return; }
    this.changedKeys(`${what}: ${name}.${swap ? " Lệnh kia đã nhận phím cũ." : ""}`);
  }
  /** Phím bấm trong lúc chờ gán. */
  private captureKey(event: KeyboardEvent): void {
    event.preventDefault(); if (event.repeat) return; const { command, slot, pad } = this.capture!;
    if (event.code === "Escape") { this.cancelCapture(); return; }
    if (pad) return;
    if (event.code === "Delete") {
      const keys = this.bindings.keys[command]; if (keys.filter((code, i) => i !== slot && code).length === 0) { this.tell("Mỗi lệnh phải còn ít nhất một phím.", true); return; }
      keys[slot] = ""; this.changedKeys("Đã bỏ trống."); return;
    }
    this.take(event.code);
  }

  /** Lần đầu mở game: mời học lái, và báo mức đồ họa vừa tự chọn. */
  private welcome(): HTMLElement {
    return make("section", "", make("h2", "", "Lần đầu chơi?"), make("p", "note", "Bài học ngắn khoảng 1 phút: tăng tốc, lái, phanh, drift. Chạy thử trên đường quanh hồ, không tính giờ."), this.greeting,
      make("div", "list", button("primary", () => this.hooks.learn(), "Học lái"), button("", () => { this.hooks.seen(); this.show("main"); }, "Bỏ qua, vào menu")));
  }
  /** @param text dòng báo mức đồ họa, để trống nếu không đo. */
  showWelcome(text: string): void { this.greeting.textContent = text; this.showGraphics(); this.show("welcome"); }

  private pause(): HTMLElement {
    return make("section", "", make("h2", "", "Tạm dừng"), make("div", "list",
      button("primary", () => this.hooks.resume(), "Tiếp tục"), button("", () => this.hooks.restart(), "Chạy lại từ đầu"), this.link("Cài đặt", "settings", ""), this.link("Bảng phím", "keys", ""), button("", () => this.hooks.quit(), "Về menu chính")));
  }

  // ---- di chuyển bằng phím và tay cầm

  private items(): HTMLElement[] {
    return this.screen ? [...this.screens[this.screen].querySelectorAll<HTMLElement>("button:not([tabindex='-1']), input")].filter((item) => item.offsetParent !== null) : [];
  }

  private move(direction: "up" | "down" | "left" | "right"): void {
    const items = this.items(), current = document.activeElement as HTMLElement, at = items.indexOf(current), step = direction === "up" || direction === "left" ? -1 : 1;
    // Bảng phím đi theo ô: lên xuống giữ nguyên cột.
    const cell = current.dataset?.cell?.split(",").map(Number);
    if (cell) {
      const [row, column] = cell as [number, number], next = direction === "up" || direction === "down" ? items.find((item) => item.dataset.cell === `${row + step},${column}`) ?? (column === 2 ? items.find((item) => item.dataset.cell === `${row + 3 * step},2`) : undefined) : items.find((item) => item.dataset.cell === `${row},${column + step}`);
      if (next) { next.focus(); return; }
      if (direction === "left" || direction === "right") return;
      (step > 0 ? items.find((item) => !item.dataset.cell) : items.at(-1))?.focus(); return;
    }
    if (direction === "left" || direction === "right") {
      if (current instanceof HTMLInputElement) { if (step < 0) current.stepDown(); else current.stepUp(); current.dispatchEvent(new Event("input", { bubbles: true })); return; }
      if (current.classList.contains("choice")) { current.dispatchEvent(new CustomEvent("step", { detail: step })); return; }
      if (this.screen === "car") { this.turn(step); return; }
    }
    items[at < 0 ? 0 : (at + step + items.length) % items.length]?.focus();
  }

  private key(event: KeyboardEvent): void {
    // Hộp thoại Credits tự lo Esc, Tab và cuộn.
    if (this.credits.open) { event.stopImmediatePropagation(); return; }
    if (!this.open || event.ctrlKey || event.metaKey || event.altKey || /^F\d+$/.test(event.code)) return;
    event.stopImmediatePropagation();
    if (this.capture) { this.captureKey(event); return; }
    const direction = ({ ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" } as const)[event.code as "KeyW"];
    if (direction) { event.preventDefault(); this.move(direction); }
    else if (event.code === "Escape") { event.preventDefault(); if (!event.repeat) this.back(); }
    else if ((event.code === "Enter" || event.code === "Space") && (event.repeat || !this.items().includes(document.activeElement as HTMLElement))) { event.preventDefault(); if (!event.repeat) this.items()[0]?.focus(); }
  }

  /** Gọi mỗi khung hình khi menu đang mở. */
  poll(now: number): void {
    const pad = activePad();
    if (!pad) { this.held.clear(); return; }
    if (this.capture) {
      const pressed = pad.buttons.findIndex((each) => each.pressed); if (pressed < 0) { this.padFree = true; return; }
      if (this.padFree && this.capture.pad) { this.padFree = false; this.take(pressed); this.settle(); }
      return;
    }
    const [x = 0, y = 0] = pad.axes, down = (i: number) => pad.buttons[i]?.pressed ?? false;
    const wants = { up: down(12) || y < -0.6, down: down(13) || y > 0.6, left: down(14) || x < -0.6, right: down(15) || x > 0.6, ok: down(0), back: down(1), start: down(9) };
    for (const [name, on] of Object.entries(wants) as [keyof typeof wants, boolean][]) {
      const fresh = on && !this.held.has(name), moving = name === "up" || name === "down" || name === "left" || name === "right";
      if (!on) { this.held.delete(name); continue; }
      this.held.add(name);
      if (!fresh && !(moving && now > this.repeatAt)) continue;
      if (moving) this.repeatAt = now + (fresh ? 420 : 130);
      if (this.credits.open) { if (moving) this.credits.scrollBy({ top: name === "up" ? -80 : 80 }); else if (fresh) this.credits.close(); continue; }
      if (moving) this.move(name);
      else if (name === "ok") { const items = this.items(), current = document.activeElement as HTMLElement; if (items.includes(current)) current.click(); else items[0]?.focus(); }
      else if (name === "back") this.back();
      else if (this.screen === "pause") this.hooks.resume();
      if (!this.open) return;
    }
  }

  /** Nút tay cầm đang giữ lúc mở menu (ví dụ Start) coi như đã xử lý. */
  settle(): void { for (const name of ["ok", "back", "start", "up", "down", "left", "right"]) this.held.add(name); this.repeatAt = Infinity; }
}
