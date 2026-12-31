import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("NetTrendPanel in a real browser with the built stylesheet", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "net-trend-rendered-"));
  const entryFile = join(tempDir, "entry.tsx");
  const outDir = join(tempDir, "dist");
  let browser: Browser;
  let css: string;
  let bundleFile: string;

  beforeAll(async () => {
    const sourcePath = join(process.cwd(), "src/products/adapter/presentation/NetTrendPanel.tsx").replaceAll("\\", "/");
    const stylePath = join(process.cwd(), "src/index.css").replaceAll("\\", "/");
    const weeks = Array.from({ length: 12 }, (_, index) => ({ weekStart: `2026-09-${String(28 + index).padStart(2, "0")}`, views: index + 1 }));
    const posts = weeks.map(week => ({ weekStart: week.weekStart, count: 10, capped: false }));
    const state = { status: "loaded", view: { state: "ok", term: "PlayStation 5", weeks, posts, changeRatePercent: -9.8 } };
    writeFileSync(entryFile, `import { createElement } from "react"; import { createRoot } from "react-dom/client"; import "${stylePath}"; import { NetTrendPanel } from "${sourcePath}"; const state = ${JSON.stringify(state)}; createRoot(document.getElementById("root")!).render(createElement("div", { className: "p-4" }, createElement("div", { className: "rounded-lg border p-4" }, createElement(NetTrendPanel, { state, canEditTerm: true, onSaveTerm: () => {} })))); document.body.dataset.entryLoaded = "yes";`);
    await build({ configFile: false, root: process.cwd(), resolve: { alias: { react: join(process.cwd(), "node_modules/react"), "react-dom": join(process.cwd(), "node_modules/react-dom") } }, plugins: [react(), tailwindcss()], build: { outDir, emptyOutDir: true, rollupOptions: { input: entryFile } }, logLevel: "silent" });
    const files = readdirSync(outDir, { recursive: true }) as string[];
    const cssFiles = files.filter(file => file.endsWith(".css"));
    bundleFile = join(outDir, files.find(file => file.endsWith(".js"))!);
    css = cssFiles.map(file => readFileSync(join(outDir, file), "utf8")).join("\n");
    browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  }, 120000);

  afterAll(async () => {
    await browser?.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("keeps the save button on one line at 400px while a vertical scrollbar is visible", async () => {
    const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
    await page.setContent(`<html><head><style>${css}</style></head><body><div id="root"></div><div style="height:3000px"></div></body></html>`);
    await page.addScriptTag({ content: readFileSync(bundleFile, "utf8") });
    await page.waitForFunction(() => document.body.dataset.entryLoaded === "yes", undefined, { timeout: 3000 });
    const measured = await page.evaluate(() => {
      const button = Array.from(document.querySelectorAll("button")).find(candidate => candidate.textContent === "保存");
      if (!button) return null;
      const style = getComputedStyle(button);
      return { scrollbarWidth: window.innerWidth - document.documentElement.clientWidth, height: button.getBoundingClientRect().height, lineHeight: parseFloat(style.lineHeight) };
    });
    expect(measured).not.toBeNull();
    expect(measured!.scrollbarWidth).toBeGreaterThan(0);
    expect(measured!.height).toBeLessThan(measured!.lineHeight * 1.5);
  }, 60000);
});
