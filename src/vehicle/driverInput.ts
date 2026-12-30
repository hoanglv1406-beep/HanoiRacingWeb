import type { Controls } from "./vehicle";

export type DriveAction = "camera" | "reset" | "mode" | "car" | "pause";
const KEYS = { throttle: ["KeyW", "ArrowUp"], brake: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"], handbrake: ["Space"] };
const ACTIONS: Record<string, DriveAction> = { KeyC: "camera", KeyR: "reset", KeyF: "mode", KeyV: "car", Escape: "pause" };
/** Tay cầm chuẩn: A phanh tay, Y camera, B reset, nút View đổi chế độ, RB đổi xe, Start tạm dừng, RT ga, LT phanh, cần trái lái. */
const PAD_ACTIONS: [button: number, action: DriveAction][] = [[3, "camera"], [1, "reset"], [8, "mode"], [5, "car"], [9, "pause"]];
const DEAD_ZONE = 0.12;

/** Cần lái: bỏ vùng chết rồi làm mềm quanh giữa cho dễ chỉnh. */
export function stickCurve(value: number): number {
  const size = Math.abs(value);
  if (size < DEAD_ZONE) return 0;
  return Math.sign(value) * ((size - DEAD_ZONE) / (1 - DEAD_ZONE)) ** 1.6;
}

/** Bàn phím và tay cầm. */
export class DriverInput {
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  padName = "";
  private readonly held = new Set<string>();
  private readonly padHeld = new Set<number>();

  constructor(private readonly onAction: (action: DriveAction) => void) {
    window.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Đang kéo thanh trong bảng F2 thì phím mũi tên thuộc về thanh đó.
      if (event.target instanceof HTMLInputElement && event.code.startsWith("Arrow")) return;
      this.held.add(event.code);
      if (event.code === "Space") event.preventDefault();
      const action = ACTIONS[event.code];
      if (action && !event.repeat) this.onAction(action);
    });
    window.addEventListener("keyup", (event) => this.held.delete(event.code));
    window.addEventListener("blur", () => this.held.clear());
  }

  /** Nút tay cầm đang giữ coi như đã xử lý. Gọi khi rời menu, để nút B vừa dùng để quay lại không thành lệnh đặt lại xe. */
  settle(): void {
    navigator.getGamepads?.().find((p) => p?.connected && p.mapping === "standard")?.buttons.forEach(({ pressed }, i) => { if (pressed) this.padHeld.add(i); });
  }

  /** Rung tay cầm, `strength` 0..1. Tay cầm hoặc trình duyệt không hỗ trợ thì thôi. */
  rumble(strength: number, ms: number): void {
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === "standard");
    pad?.vibrationActuator?.playEffect("dual-rumble", { duration: ms, strongMagnitude: Math.min(strength, 1), weakMagnitude: Math.min(strength * 0.7, 1) }).catch(() => undefined);
  }

  /** Gọi mỗi khung hình. `active` là false khi đang ở camera bay: xe đứng yên, chỉ nhận nút chức năng. */
  poll(active: boolean): Controls {
    const on = (codes: string[]) => (codes.some((code) => this.held.has(code)) ? 1 : 0);
    const { controls } = this;
    controls.throttle = on(KEYS.throttle); controls.brake = on(KEYS.brake);
    controls.steer = on(KEYS.left) - on(KEYS.right); controls.handbrake = on(KEYS.handbrake) === 1;

    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === "standard");
    this.padName = pad?.id ?? "";
    if (pad) {
      controls.throttle = Math.max(controls.throttle, pad.buttons[7]?.value ?? 0);
      controls.brake = Math.max(controls.brake, pad.buttons[6]?.value ?? 0);
      // Cần gạt sang phải là dương, còn lái dương là rẽ trái.
      if (controls.steer === 0) controls.steer = -stickCurve(pad.axes[0] ?? 0) + 0;
      controls.handbrake ||= pad.buttons[0]?.pressed ?? false;
      for (const [button, action] of PAD_ACTIONS) {
        if (!pad.buttons[button]?.pressed) this.padHeld.delete(button);
        else if (!this.padHeld.has(button)) { this.padHeld.add(button); this.onAction(action); }
      }
    }
    if (!active) { controls.throttle = 0; controls.brake = 0; controls.steer = 0; controls.handbrake = true; }
    return controls;
  }
}
