import type { Bindings, Command } from "./bindings";
import type { Controls } from "./vehicle";

export type DriveAction = "camera" | "reset" | "mode" | "car" | "pause";
const ACTIONS: readonly DriveAction[] = ["camera", "reset", "mode", "car", "pause"];
const DEAD_ZONE = 0.12;

/** Cần lái: bỏ vùng chết rồi làm mềm quanh giữa cho dễ chỉnh. */
export function stickCurve(value: number): number {
  const size = Math.abs(value);
  if (size < DEAD_ZONE) return 0;
  return Math.sign(value) * ((size - DEAD_ZONE) / (1 - DEAD_ZONE)) ** 1.6;
}
export const activePad = (): Gamepad | undefined => navigator.getGamepads?.().find((p) => p?.connected && p.mapping === "standard") ?? undefined;

/** Bàn phím và tay cầm. Phím nào làm gì đọc từ `bindings`, đổi bảng đó là có tác dụng ngay. */
export class DriverInput {
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  padName = "";
  private readonly held = new Set<string>();
  private readonly padHeld = new Set<number>();

  constructor(private readonly bindings: Bindings, private readonly onAction: (action: DriveAction) => void) {
    window.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Đang kéo thanh trong bảng F2 thì phím mũi tên thuộc về thanh đó.
      if (event.target instanceof HTMLInputElement && event.code.startsWith("Arrow")) return;
      this.held.add(event.code);
      // Phím đang dùng để lái không được cuộn trang hay mở ô tìm kiếm của trình duyệt.
      if (Object.values(bindings.keys).some((codes) => codes.includes(event.code))) event.preventDefault();
      // Esc luôn tạm dừng, dù bảng phím đổi thế nào.
      const action = event.code === "Escape" ? "pause" : ACTIONS.find((each) => bindings.keys[each].includes(event.code));
      if (action && !event.repeat) this.onAction(action);
    });
    window.addEventListener("keyup", (event) => this.held.delete(event.code));
    window.addEventListener("blur", () => this.held.clear());
  }

  /** Nút tay cầm đang giữ coi như đã xử lý. Gọi khi rời menu, để nút B vừa dùng để quay lại không thành lệnh đặt lại xe. */
  settle(): void { activePad()?.buttons.forEach(({ pressed }, i) => { if (pressed) this.padHeld.add(i); }); }

  /** Rung tay cầm, `strength` 0..1. Tay cầm hoặc trình duyệt không hỗ trợ thì thôi. */
  rumble(strength: number, ms: number): void {
    activePad()?.vibrationActuator?.playEffect("dual-rumble", { duration: ms, strongMagnitude: Math.min(strength, 1), weakMagnitude: Math.min(strength * 0.7, 1) }).catch(() => undefined);
  }

  /** Gọi mỗi khung hình. `active` là false khi đang ở camera bay: xe đứng yên, chỉ nhận nút chức năng. */
  poll(active: boolean): Controls {
    const { controls, bindings: { keys, pad: buttons } } = this, on = (command: Command) => (keys[command].some((code) => code !== "" && this.held.has(code)) ? 1 : 0);
    controls.throttle = on("throttle"); controls.brake = on("brake");
    controls.steer = on("left") - on("right"); controls.handbrake = on("handbrake") === 1;

    const pad = activePad();
    this.padName = pad?.id ?? "";
    if (pad) {
      const value = (command: Command) => pad.buttons[buttons[command]]?.value ?? 0;
      controls.throttle = Math.max(controls.throttle, value("throttle")); controls.brake = Math.max(controls.brake, value("brake"));
      // Cần gạt sang phải là dương, còn lái dương là rẽ trái.
      if (controls.steer === 0) controls.steer = -stickCurve(pad.axes[0] ?? 0) + 0;
      controls.handbrake ||= value("handbrake") > 0.5;
      for (const action of ACTIONS) {
        const button = buttons[action];
        if (!pad.buttons[button]?.pressed) this.padHeld.delete(button);
        else if (!this.padHeld.has(button)) { this.padHeld.add(button); this.onAction(action); }
      }
    }
    if (!active) { controls.throttle = 0; controls.brake = 0; controls.steer = 0; controls.handbrake = true; }
    return controls;
  }
}
