import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["e2e/**/*.e2e.ts"],
    environment: "node",
    fileParallelism: false,
    sequence: { concurrent: false },
    maxWorkers: 1,
    minWorkers: 1,
    globalSetup: ["./e2e/globalSetup.ts"],
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
