import type { Track } from "../race/track";
import type { RoadGraph } from "../world/mapData";

/** Kích thước khung (điểm ảnh CSS), phải khớp với ui.css. */
const WIDTH = 170, HEIGHT = 270;
/** Chạy tự do: bản đồ đi theo xe, điểm ảnh cho một mét. */
const FREE_SCALE = 0.55;
const COLORS = { street: "#aebfd8", lane: "#62789b", water: "#3f86c4", loop: "#f2b632", car: "#ffffff", ghost: "#8fd0ff" };

interface Marker { x: number; z: number; heading: number }
interface Sheet { image: HTMLCanvasElement; /** Tọa độ game ở góc trên trái, điểm ảnh cho một mét. */ x: number; z: number; scale: number }

/** Bản đồ nhỏ, bắc ở trên, vẽ từ đồ thị đường OSM. Nền vẽ sẵn một lần, mỗi lượt chỉ dán nền rồi chấm xe. */
export class Minimap {
  readonly canvas = document.createElement("canvas");
  private readonly g: CanvasRenderingContext2D;
  private readonly ratio = Math.min(Math.ceil(window.devicePixelRatio), 2);
  private readonly race: Sheet;
  private readonly free: Sheet;

  constructor(graph: RoadGraph, water: [number, number][][], private readonly track: Track, bounds: readonly [number, number, number, number]) {
    this.canvas.width = WIDTH * this.ratio; this.canvas.height = HEIGHT * this.ratio; this.canvas.id = "minimap";
    this.canvas.setAttribute("role", "img"); this.canvas.setAttribute("aria-label", "Bản đồ nhỏ, hướng bắc ở trên");
    this.g = this.canvas.getContext("2d")!;
    // Đường đua: cả vòng nằm gọn trong khung.
    const loop = Array.from({ length: Math.ceil(track.length / 4) }, (_, i) => track.offset(i * 4, 0));
    const [x0, x1] = [Math.min(...loop.map((p) => p[0])), Math.max(...loop.map((p) => p[0]))], [z0, z1] = [Math.min(...loop.map((p) => p[2])), Math.max(...loop.map((p) => p[2]))];
    const scale = Math.min((WIDTH - 24) / (x1 - x0), (HEIGHT - 24) / (z1 - z0));
    this.race = this.sheet(graph, water, (x0 + x1) / 2 - WIDTH / 2 / scale, (z0 + z1) / 2 - HEIGHT / 2 / scale, WIDTH, HEIGHT, scale, loop);
    const [west, south, east, north] = bounds;
    this.free = this.sheet(graph, water, west, -north, (east - west) * FREE_SCALE, (north - south) * FREE_SCALE, FREE_SCALE, null);
  }

  private sheet(graph: RoadGraph, water: [number, number][][], x: number, z: number, width: number, height: number, scale: number, loop: [number, number, number][] | null): Sheet {
    const image = document.createElement("canvas"), k = scale * this.ratio;
    image.width = Math.round(width * this.ratio); image.height = Math.round(height * this.ratio);
    const g = image.getContext("2d")!;
    g.setTransform(k, 0, 0, k, -x * k, -z * k); g.lineCap = "round"; g.lineJoin = "round";
    g.fillStyle = COLORS.water; g.beginPath();
    for (const ring of water) { ring.forEach(([px, pz], i) => (i ? g.lineTo(px, pz) : g.moveTo(px, pz))); g.closePath(); }
    g.fill("evenodd");
    const small = (kind: string) => kind === "service" || kind === "pedestrian" || kind === "residential";
    for (const minor of [true, false]) {
      for (const edge of graph.edges) {
        if (small(edge.kind) !== minor || (loop && edge.kind === "service")) continue;
        g.strokeStyle = minor ? COLORS.lane : COLORS.street; g.globalAlpha = loop ? 0.55 : 1;
        g.lineWidth = Math.max(minor ? edge.width * 0.6 : edge.width, (minor ? 0.8 : 1.4) / scale);
        g.beginPath(); edge.points.forEach(([px, , pz], i) => (i ? g.lineTo(px, pz) : g.moveTo(px, pz))); g.stroke();
      }
    }
    g.globalAlpha = 1;
    if (loop) {
      g.strokeStyle = COLORS.loop; g.lineWidth = 4 / scale; g.beginPath(); loop.forEach(([px, , pz], i) => (i ? g.lineTo(px, pz) : g.moveTo(px, pz))); g.closePath(); g.stroke();
      const [a, b] = [this.track.offset(0, 7 / scale), this.track.offset(0, -7 / scale)];
      g.strokeStyle = COLORS.car; g.lineWidth = 3 / scale; g.beginPath(); g.moveTo(a[0], a[2]); g.lineTo(b[0], b[2]); g.stroke();
    }
    return { image, x, z, scale };
  }

  /** @param rivals chấm của các xe đối thủ, vẽ dưới mũi tên của người chơi */
  draw(racing: boolean, car: Marker, ghost: Marker | null, rivals: readonly { x: number; z: number; color: string }[] = []): void {
    const { g, ratio } = this, { image, x, z, scale } = racing ? this.race : this.free;
    const left = racing ? 0 : (car.x - x) * scale - WIDTH / 2, top = racing ? 0 : (car.z - z) * scale - HEIGHT / 2;
    g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, WIDTH, HEIGHT);
    g.drawImage(image, -left, -top, image.width / ratio, image.height / ratio);
    const at = (m: { x: number; z: number }) => [(m.x - x) * scale - left, (m.z - z) * scale - top] as const;
    if (ghost) { const [px, py] = at(ghost); g.fillStyle = COLORS.ghost; g.strokeStyle = "#0b2f63"; g.lineWidth = 1.5; g.beginPath(); g.arc(px, py, 4.5, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.strokeStyle = "#0b2f63"; g.lineWidth = 1.5;
    for (const rival of rivals) { const [rx, ry] = at(rival); g.fillStyle = rival.color; g.beginPath(); g.arc(rx, ry, 5, 0, Math.PI * 2); g.fill(); g.stroke(); }
    const [px, py] = at(car);
    // Hướng 0 là +z (nam, xuống dưới màn hình).
    g.translate(px, py); g.rotate(Math.PI - car.heading);
    g.fillStyle = COLORS.car; g.strokeStyle = "#0b2f63"; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3.5); g.lineTo(-6, 7); g.closePath(); g.stroke(); g.fill();
  }
}
