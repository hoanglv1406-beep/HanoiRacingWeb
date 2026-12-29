export type GpuVendor = "nvidia" | "intel" | "amd" | "software" | "unknown";

export interface GpuInfo {
  renderer: string;
  vendor: GpuVendor;
}

export function classifyGpu(renderer: string): GpuVendor {
  if (/swiftshader|llvmpipe|basic render/i.test(renderer)) return "software";
  if (/nvidia|geforce/i.test(renderer)) return "nvidia";
  if (/intel/i.test(renderer)) return "intel";
  if (/\bamd\b|radeon/i.test(renderer)) return "amd";
  return "unknown";
}

/** Tên GPU mà trình duyệt thật sự dùng để vẽ, không phải danh sách GPU có trong máy. */
export function readGpu(gl: WebGLRenderingContext | WebGL2RenderingContext): GpuInfo {
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return { renderer, vendor: classifyGpu(renderer) };
}
