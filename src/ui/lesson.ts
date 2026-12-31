import { type Bindings, promptFor } from "../vehicle/bindings";

/** Những gì bài học cần biết về xe mỗi khung hình. */
export interface LessonCar { kmh: number; steer: number; /** Góc trượt, radian. */ slip: number; handbrake: boolean }
interface Step { id: "ga" | "lai" | "phanh" | "drift" | "xong"; title: string; text(say: (command: Parameters<typeof promptFor>[1]) => string): string; tip?: string }
const STEPS: Step[] = [
  { id: "ga", title: "Tăng tốc", text: (say) => `Giữ ${say("throttle")} tới khi đạt 40 km/h.` },
  { id: "lai", title: "Lái", text: (say) => `Vừa chạy vừa rẽ: ${say("left")} sang trái, ${say("right")} sang phải.`, tip: "Nhấn nhả từng nhịp thì xe đi êm hơn giữ lì." },
  { id: "phanh", title: "Phanh", text: (say) => `Lên lại 40 km/h rồi giữ ${say("brake")} tới khi gần dừng.`, tip: "Phanh trước khi vào cua, đừng phanh trong cua. Giữ tiếp khi đã dừng thì xe lùi." },
  { id: "drift", title: "Drift", text: (say) => `Chạy trên 45 km/h, bẻ lái một bên rồi giữ ${say("handbrake")} một nhịp cho đuôi xe văng ra.`, tip: "Văng rồi thì đánh lái về hướng ngược lại và giữ ga để xe thẳng lại." },
  { id: "xong", title: "Xong rồi", text: (say) => `Kẹt xe thì đặt lại bằng ${say("reset")}, đổi góc nhìn bằng ${say("camera")}. Esc để tạm dừng, vào menu.` },
];

/** Bài học lái: bốn bước, mỗi bước tự qua khi người chơi làm được. Không đụng tới trang web để thử được. */
export class Lesson {
  private at = 0; private left = 0; private right = 0; private fast = false; private slide = 0; private rest = 9;
  get step(): Step | null { return STEPS[this.at] ?? null; }
  get number(): number { return this.at + 1; }
  skip(): void { this.at += 1; this.fast = false; }
  update(dt: number, { kmh, steer, slip, handbrake }: LessonCar): boolean {
    const before = this.at, id = this.step?.id;
    if (id === "ga") { if (kmh >= 40) this.skip(); }
    else if (id === "lai") { if (kmh > 12) { if (steer > 0.3) this.left += dt; if (steer < -0.3) this.right += dt; } if (this.left > 0.4 && this.right > 0.4) this.skip(); }
    else if (id === "phanh") { this.fast ||= kmh >= 38; if (this.fast && kmh < 8) this.skip(); }
    else if (id === "drift") { this.fast ||= handbrake && kmh > 30; if (this.fast && Math.abs(slip) > 0.2 && kmh > 12) this.slide += dt; if (this.slide > 0.25) this.skip(); }
    else if (id === "xong") { this.rest -= dt; if (this.rest <= 0) this.skip(); }
    return this.at !== before;
  }
}

/** Tấm biển bài học ở giữa phía trên màn hình. */
export class LessonView {
  private readonly root = document.createElement("div"); private readonly title = document.createElement("b"); private readonly text = document.createElement("p"); private readonly tip = document.createElement("small"); private readonly skip = document.createElement("span");
  constructor(parent: HTMLElement) { this.root.id = "lesson"; this.root.hidden = true; this.root.setAttribute("role", "status"); this.root.append(this.title, this.text, this.tip, this.skip); parent.append(this.root); }
  show(lesson: Lesson | null, bindings: Bindings, pad: boolean): void {
    const step = lesson?.step; this.root.hidden = !step; if (!step) return;
    const last = step.id === "xong", set = (node: HTMLElement, text: string) => { if (node.textContent !== text) node.textContent = text; };
    set(this.title, last ? step.title : `${lesson!.number}/${STEPS.length - 1}  ${step.title}`); set(this.text, step.text((command) => promptFor(bindings, command, pad))); set(this.tip, step.tip ?? ""); this.tip.hidden = !step.tip;
    set(this.skip, last ? `${pad ? "Nút X" : "Enter"} để đóng` : pad ? "Nút X: sang bước sau. Start: tạm dừng, về menu" : "Enter: sang bước sau. Backspace: thôi học");
  }
}
