import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { compatibilityDate: "2026-08-22" },
    }),
  ],
  test: {
    testTimeout: 120000,
    hookTimeout: 120000,
    fileParallelism: false,
    include: ["src/server/integration/**/*.test.ts"],
  },
});
