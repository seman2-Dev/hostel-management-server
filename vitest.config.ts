import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { setupFiles: ["tests/setup.ts"], testTimeout: 30_000, hookTimeout: 60_000, fileParallelism: false, include: ["tests/**/*.test.ts"] },
});
