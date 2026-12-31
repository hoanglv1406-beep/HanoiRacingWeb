/** Trang nghe thử: từng tiếng một, rồi các cảnh trộn bằng đúng bàn trộn của game. Kết quả duyệt lưu trong trình duyệt này. */
import type { SkyId } from "../view/weatherKinds";
import { Mixer, type Scene } from "./mixer";
import { FULL, measure, pack, render, run, still } from "./offline";
import { loadSounds, type Sounds, source } from "./sounds";

const CARS = [["sport", "Thể thao", "8 máy, tiếng gắt, ống xả nổ lách tách khi nhả ga"], ["sedan", "Sedan", "4 máy, êm, ống xả dài"], ["suv", "SUV", "6 máy, trầm, nặng"]] as const;
const OWN = "tự tổng hợp", REAL = "bản ghi CC0 của BigSoundBank";
/** Tiếng lẻ: file, đoạn, tên, mô tả, nguồn. */
const SINGLES: [title: string, about: string, rows: [string, string, string, string][]][] = [
  ["Lốp, gió, quệt", "Trong game to nhỏ theo độ trượt và tốc độ. Ở đây phát đều để nghe chất tiếng.", [["lop-rit", "dai", "Lốp rít", `${REAL} số 2371`], ["duong", "lan", "Lốp lăn trên đường khô", OWN], ["duong", "uot", "Lốp trên đường ướt", OWN], ["duong", "gio", "Gió", OWN], ["duong", "que", "Thân xe quệt tường", OWN]]],
  ["Va chạm", "Va nhẹ dùng hai tiếng đầu, va mạnh dùng hai tiếng sau.", [["va", "nhe1", "Va nhẹ 1", `${REAL} số 0971, 1778, thêm phần tự tổng hợp`], ["va", "nhe2", "Va nhẹ 2", "như trên"], ["va", "manh1", "Va mạnh 1", "như trên"], ["va", "manh2", "Va mạnh 2", "như trên"], ["va", "via1", "Leo vỉa hè 1", OWN], ["va", "via2", "Leo vỉa hè 2", OWN], ["va", "via3", "Leo vỉa hè 3", OWN]]],
  ["Sang số, ống xả, đếm ngược", "", [["va", "so-sport", "Sang số, thể thao", OWN], ["va", "so-sedan", "Sang số, sedan", OWN], ["va", "so-suv", "Sang số, SUV", OWN], ["va", "no1", "Ống xả nổ 1", OWN], ["va", "no2", "Ống xả nổ 2", OWN], ["va", "no3", "Ống xả nổ 3", OWN], ["va", "dem", "Đếm ngược", OWN], ["va", "chay", "Xuất phát", OWN]]],
  ["Không khí", "Nghe ít nhất 30 giây mỗi tiếng để biết có nhận ra chỗ lặp không.", [["nen-pho", "lap", "Phố xa", `${REAL} số 3030, thu ở một ngã tư Paris, chỉ giữ phần trầm`], ["nen-chim", "lap", "Chim ven hồ, ban ngày", `${REAL} số 3575 và 1068, chim châu Âu và chim sẻ`], ["nen-dem", "lap", "Côn trùng, ban đêm", `${REAL} số 3187 và 1470`], ["nen-mua", "lap", "Mưa", `${REAL} số 1290, thêm nền tự tổng hợp`], ["nen-noc", "lap", "Mưa trên nóc xe, nghe từ trong xe", `${REAL} số 1293`], ["nen-khan-gia", "lap", "Khán giả", `${REAL} số 0021, 0236, 0237`]]],
  ["Nhạc", "", [["nhac-menu", "lap", "Nhạc menu", `${OWN}, tự soạn, thang ngũ cung, tiếng gảy kiểu đàn tranh`]]],
];

type Live = { context: AudioContext; mixer: Mixer; timer: number };
interface Note { verdict?: "ok" | "fix"; text?: string }
const KEY = "hanoi-racing.nghe-thu.1", list = document.querySelector<HTMLElement>("#list")!, notes: Record<string, Note> = JSON.parse(localStorage.getItem(KEY) ?? "{}"), names: [string, string][] = [];
let sounds: Sounds, context: AudioContext | null = null, live: Live | null = null, playing: { node: AudioBufferSourceNode; button: HTMLButtonElement } | null = null, liveButton: HTMLButtonElement | null = null;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: (Node | string)[]) => { const node = document.createElement(tag); if (className) node.className = className; node.append(...children); return node; };
const press = (className: string, label: string, run: (button: HTMLButtonElement) => void) => { const node = make("button", className, label); node.type = "button"; node.addEventListener("click", () => run(node)); return node; };
const save = () => { localStorage.setItem(KEY, JSON.stringify(notes)); document.querySelector("#count")!.textContent = `Đã duyệt ${names.filter(([id]) => notes[id]?.verdict).length} trên ${names.length}`; };

function stop(): void {
  if (playing) { playing.node.onended = null; playing.node.stop(); playing.button.textContent = "Nghe"; playing.button.classList.remove("on"); playing = null; }
  if (live) { clearInterval(live.timer); void live.context.close(); live = null; }
  if (liveButton) { liveButton.textContent = "Nghe"; liveButton.classList.remove("on"); liveButton = null; }
}
function single(sheet: string, key: string, button: HTMLButtonElement): void {
  const mine = playing?.button === button; stop(); if (mine) return;
  context ??= new AudioContext(); void context.resume(); const { node, play } = source(context, sounds, sheet, key), gain = context.createGain(); gain.gain.value = 0.8; node.connect(gain).connect(context.destination); play();
  playing = { node, button }; button.textContent = "Dừng"; button.classList.add("on"); node.onended = () => { if (playing?.node === node) stop(); };
}
/** Cảnh trộn trực tiếp: chạy bàn trộn của game 60 lần mỗi giây. */
function play(step: (t: number, mixer: Mixer) => Scene, button: HTMLButtonElement): void {
  const mine = liveButton === button; stop(); if (mine) return;
  const own = new AudioContext(), mixer = new Mixer(own, sounds, FULL), begin = performance.now(); let last = begin;
  live = { context: own, mixer, timer: window.setInterval(() => { const now = performance.now(); mixer.update((now - last) / 1000, step((now - begin) / 1000, mixer)); last = now; }, 1000 / 60) };
  liveButton = button; button.textContent = "Dừng"; button.classList.add("on");
}

function row(id: string, name: string, about: string, listen: (button: HTMLButtonElement) => void, tune?: HTMLElement): HTMLElement {
  names.push([id, name]); const note = notes[id] ??= {}, verdict = make("div", "verdict"), text = make("input"); text.type = "text"; text.placeholder = "Chưa ổn chỗ nào"; text.value = note.text ?? ""; text.setAttribute("aria-label", `Ghi chú cho ${name}`);
  const marks = ([["ok", "Được"], ["fix", "Sửa"]] as const).map(([value, label]) => { const mark = press(value, label, () => { if (note.verdict === value) delete note.verdict; else note.verdict = value; show(); save(); }); mark.dataset.value = value; return mark; });
  const show = () => { for (const mark of marks) mark.setAttribute("aria-pressed", String(note.verdict === mark.dataset.value)); };
  show(); verdict.append(...marks); text.addEventListener("input", () => { note.text = text.value; save(); });
  const title = make("div", "", name, make("small", "", about)), button = press("", "Nghe", listen); button.setAttribute("aria-label", `Nghe ${name}`); return make("div", "row", button, title, verdict, text, ...(tune ? [tune] : []));
}
const range = (label: string, min: number, max: number, value: number, unit: string) => { const input = make("input"), out = make("output"); Object.assign(input, { type: "range", min: String(min), max: String(max), step: String((max - min) / 100), value: String(value) }); const show = () => { out.textContent = `${Math.round(Number(input.value))}${unit}`; }; input.addEventListener("input", show); show(); return { node: make("label", "", label, input, out), get: () => Number(input.value) }; };
const check = (label: string) => { const input = make("input"); input.type = "checkbox"; return { node: make("label", "", input, label), get: () => input.checked }; };

function build(): void {
  list.replaceChildren();
  const section = (title: string, about: string, ...rows: HTMLElement[]) => list.append(make("section", "", make("h2", "", title), make("p", "", about), ...rows));
  section("Động cơ", "Kéo vòng tua và chân ga để nghe các lớp trộn vào nhau. Chú ý: có đoạn nào nghe như hai máy cùng kêu, hoặc nghe giống còi điện không.",
    ...CARS.map(([id, name, about]) => {
      const top = { sport: 7800, sedan: 6400, suv: 6000 }[id], rpm = range("Vòng tua", 700, top, 2000, ""), load = range("Chân ga", 0, 100, 100, "%"), inside = check("Ngồi trong xe");
      return row(`may-${id}`, `Máy ${name}, tự kéo`, `${about}. ${OWN}`, (button) => play(() => { const scene = still(id); Object.assign(scene.own, { rpm: rpm.get(), load: load.get() / 100 }); return { ...scene, sky: "hoanghon", shore: 900, inside: inside.get() }; }, button), make("div", "tune", rpm.node, load.node, inside.node));
    }),
    ...CARS.map(([id, name]) => row(`chay-${id}`, `${name}, tăng tốc qua 4 số rồi nhả ga`, "Có tiếng sang số, gió, lốp lăn", (button) => play((t) => { const scene = still(id), now = run(id, t % 12); Object.assign(scene.own, now); return scene; }, button))));
  const scenes: [string, string, string, (t: number, mixer: Mixer) => Scene][] = [
    ["canh-6xe", "6 xe cùng chạy", "Chỉ 3 xe gần nhất kêu. Nghe xem có vỡ tiếng, có xe nào hiện ra đột ngột không", (t) => { const scene = still("sport"); Object.assign(scene.own, run("sport", t % 11)); return { ...scene, others: pack(t) }; }],
    ["canh-drift", "Vào cua, văng đuôi rồi bám lại", "Tiếng rít tăng dần rồi hết", (t) => { const scene = still("sport"), slide = Math.max(0, Math.sin(t * 1.4)) * 11; Object.assign(scene.own, { rpm: 4800 + 900 * Math.sin(t * 1.4), load: 0.7, gear: 2, kmh: 70 }); return { ...scene, own: { ...scene.own, wheels: [0, 0, slide, slide].map((scrub) => ({ contact: true, scrub })) } }; }],
    ["canh-va", "Húc tường, mạnh dần, rồi leo vỉa hè", "Mỗi giây một cú", (t, mixer) => { const second = Math.floor(t * 60) % 60 === 0 ? Math.floor(t) % 8 : -1; if (second >= 0) mixer.hit(second < 5 ? { kind: "wall", force: 1.5 + second * 2 } : { kind: "kerb", force: 1.2 + (second - 5) * 1.6 }); return { ...still("sedan") }; }],
    ["canh-mua", "Trời mưa, đổi trong xe và ngoài xe mỗi 5 giây", "Trong xe phải đục hơn, có tiếng mưa trên nóc", (t) => { const scene = still("sedan"); Object.assign(scene.own, { rpm: 3000, load: 0.5, gear: 3, kmh: 75 }); return { ...scene, sky: "mua", inside: t % 10 > 5 }; }],
    ["canh-ngang", "Một xe chạy vượt qua mặt", "Tiếng từ trái sang phải, cao rồi trầm xuống", (t) => { const scene = still("sedan"), at = ((t * 32) % 200) - 100; return { ...scene, ear: { ...scene.ear, forward: { x: 1, y: 0, z: 0 } }, others: [{ key: list, id: "sport", rpm: 6200, load: 1, position: { x: 7, y: 0.5, z: at }, velocity: { x: 0, y: 0, z: 32 } }] }; }],
  ];
  section("Trong game", "Trộn bằng đúng bàn trộn của game, đủ mọi lớp cùng lúc.", ...scenes.map(([id, name, about, step]) => row(id, name, about, (button) => play(step, button))));
  const skies: [SkyId, string][] = [["trua", "Trưa nắng"], ["hoanghon", "Hoàng hôn"], ["dem", "Đêm"], ["mua", "Mưa phùn"]];
  section("Nền theo kiểu trời", "Xe đứng yên cạnh hồ, gần khán giả.", ...skies.map(([sky, name]) => row(`troi-${sky}`, name, "Phố xa, thiên nhiên, khán giả cách 30 m", (button) => play(() => ({ ...still("sedan"), sky, crowd: { x: 30, y: 1, z: 0 } }), button))));
  for (const [title, about, rows] of SINGLES) section(title, about, ...rows.map(([sheet, key, name, from]) => row(`${sheet}/${key}`, name, `Nguồn: ${from}`, (button) => single(sheet, key, button))));
  save();
}
document.querySelector("#stop")!.addEventListener("click", stop);
document.querySelector("#copy")!.addEventListener("click", () => {
  const lines = names.map(([id, name]) => `${notes[id]?.verdict === "ok" ? "Được" : notes[id]?.verdict === "fix" ? "SỬA" : "chưa nghe"}: ${name}${notes[id]?.text ? `. ${notes[id]!.text}` : ""}`).join("\n"), area = document.querySelector<HTMLTextAreaElement>("#text")!;
  area.hidden = false; area.value = lines; area.select(); navigator.clipboard?.writeText(lines).then(() => { document.querySelector("#count")!.textContent = "Đã chép, dán vào chỗ nhắn cho Claude"; }, () => undefined);
});
/** Cho scripts/sound-test.mjs đo bàn trộn mà không cần nghe. */
declare global { interface Window { __mix?: { render: typeof render; measure: typeof measure; run: typeof run; pack: typeof pack; still: typeof still; sounds: Sounds } } }
loadSounds(import.meta.env.BASE_URL).then((loaded) => { sounds = loaded; window.__mix = { render, measure, run, pack, still, sounds }; build(); }).catch((error: unknown) => { list.replaceChildren(make("p", "", `Không tải được âm thanh: ${String(error)}`)); console.error(error); });
