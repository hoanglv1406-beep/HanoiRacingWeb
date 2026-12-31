import { defineConfig } from "vitest/config";

export default defineConfig({
  // Dev server chỉ cần theo dõi mã nguồn. Quét cả .venv (gần 8.000 file) làm nó đứng hơn 25 giây lúc khởi động.
  server: { watch: { ignored: ["**/.venv/**", "**/artifacts/**", "**/data/**"] } },
  // Hai trang: game, và trang nghe thử từng âm thanh.
  build: { rolldownOptions: { input: ["index.html", "nghe-thu.html"] } },
  test: { setupFiles: ["tests/setup.ts"], maxWorkers: 6, testTimeout: 20000 },
});
