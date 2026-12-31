import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const integrationTests = "src/server/integration/**/*.test.ts";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    globals: false,
    projects: [
      {
        extends: true,
        test: {
          name: "jsdom",
          environment: "jsdom",
          setupFiles: ["./src/test-setup.ts"],
          include: ["src/**/*.test.tsx"],
          exclude: [integrationTests, "src/**/*.rendered.test.tsx"],
        },
      },
      {
        extends: true,
        test: {
          name: "unit-node",
          environment: "node",
          include: ["src/**/*.test.ts"],
          exclude: [integrationTests],
        },
      },
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          setupFiles: ["./src/test-setup.ts"],
          include: [
            "src/**/*.rendered.test.tsx",
            "*.test.ts",
            "scripts/**/*.test.ts",
          ],
        },
      },
    ],
  },
});
