import * as THREE from "three";

const MOVE_KEYS: Record<string, [number, number, number]> = {
  KeyW: [0, 0, -1], KeyS: [0, 0, 1], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyE: [0, 1, 0], KeyQ: [0, -1, 0],
  ArrowUp: [0, 0, -1], ArrowDown: [0, 0, 1], ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0],
};

/** Camera bay: WASD di chuyển, Q/E xuống/lên, chuột xoay (bấm để khóa chuột), lăn chuột đổi tốc độ, Shift bay nhanh. */
export class FlyCamera {
  speed = 30;
  /** Tắt khi đang lái xe: không khóa chuột, không đổi tốc độ. */
  enabled = true;
  private yaw = 0;
  private pitch = 0;
  private readonly held = new Set<string>();
  private readonly velocity = new THREE.Vector3();
  private readonly wish = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera, element: HTMLElement) {
    camera.rotation.order = "YXZ";
    element.addEventListener("click", () => {
      if (!this.enabled) return;
      // Trình duyệt từ chối nếu vừa nhấn Esc xong bấm lại ngay; bấm lần nữa là được.
      Promise.resolve(element.requestPointerLock()).catch(() => undefined);
    });
    document.addEventListener("mousemove", (event) => {
      if (document.pointerLockElement !== element) return;
      this.yaw -= event.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - event.movementY * 0.0022, -1.55, 1.55);
    });
    element.addEventListener("wheel", (event) => {
      event.preventDefault();
      if (!this.enabled) return;
      this.speed = THREE.MathUtils.clamp(this.speed * (event.deltaY < 0 ? 1.2 : 1 / 1.2), 3, 250);
    }, { passive: false });
    window.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      this.held.add(event.code);
      if (event.code.startsWith("Arrow")) event.preventDefault();
    });
    window.addEventListener("keyup", (event) => this.held.delete(event.code));
    window.addEventListener("blur", () => this.held.clear());
  }

  lookFrom(position: THREE.Vector3Like, target: THREE.Vector3Like): void {
    this.camera.position.copy(position);
    const dx = target.x - position.x, dy = target.y - position.y, dz = target.z - position.z;
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.55, 1.55);
    this.velocity.set(0, 0, 0);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  /** Bắt đầu bay từ đúng chỗ camera đang nhìn. */
  takeOver(): void {
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    this.lookFrom(this.camera.position, forward.add(this.camera.position));
  }

  /** `floor` là cao độ thấp nhất camera được xuống. */
  update(dt: number, floor: (x: number, z: number) => number): void {
    this.wish.set(0, 0, 0);
    for (const code of this.held) {
      const move = MOVE_KEYS[code];
      if (move) this.wish.add(new THREE.Vector3(...move));
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    const lift = this.wish.y;
    this.wish.setY(0).applyQuaternion(this.camera.quaternion);
    this.wish.y += lift;
    const fast = this.held.has("ShiftLeft") || this.held.has("ShiftRight") ? 4 : 1;
    if (this.wish.lengthSq() > 0) this.wish.normalize().multiplyScalar(this.speed * fast);
    this.velocity.lerp(this.wish, 1 - Math.exp(-dt * 8));
    this.camera.position.addScaledVector(this.velocity, dt);
    const { x, z } = this.camera.position;
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, floor(x, z), 1500);
  }
}
