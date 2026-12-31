import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { build } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ProductsPresentation } from "./index";
import type { Product } from "../../../server/domain/types";
import { products as sampleProducts } from "../../../domain/sampleData";

const rows: Product[] = sampleProducts.map((product) => ({
  ...product,
  targetStock: product.targetStock ?? product.stock,
  safetyStock: product.targetStock ?? product.stock,
  stock: product.stock,
  stockByStore: product.storeInventory?.map((stock) => ({ storeId: stock.storeId, onHand: stock.stock, targetStock: stock.targetStock })),
}));

const layoutProblems = () => {
  const intersects = (a: DOMRect, b: DOMRect) =>
    a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const problems: string[] = [];
  document.querySelectorAll<HTMLElement>("button.grid").forEach((row, rowIndex) => {
    const cells = [...row.children] as HTMLElement[];
    cells.forEach((cell, i) => {
      cells.slice(i + 1).forEach((other, offset) => {
        if (intersects(cell.getBoundingClientRect(), other.getBoundingClientRect()))
          problems.push(`row ${rowIndex}: cell ${i} overlaps cell ${i + offset + 1}`);
      });
      const cellRect = cell.getBoundingClientRect();
      cell.querySelectorAll("a").forEach((link) => {
        const linkRect = link.getBoundingClientRect();
        if (linkRect.left < cellRect.left - 1 || linkRect.right > cellRect.right + 1)
          problems.push(`row ${rowIndex}: store link escapes cell ${i}`);
      });
    });
  });
  return problems;
};

const clippedStoreLinks = () => {
  const problems: string[] = [];
  document.querySelectorAll<HTMLElement>("button.grid").forEach((row, rowIndex) => {
    row.querySelectorAll("a").forEach((link) => {
      const frame = link.closest<HTMLElement>(".overflow-x-auto");
      if (frame && link.getBoundingClientRect().right > frame.getBoundingClientRect().right + 1)
        problems.push(`row ${rowIndex}: store link is clipped by the list frame`);
    });
  });
  return problems;
};

const unlabeledValueCells = () => {
  const header = document.querySelector<HTMLElement>('div[class*="md:grid"][class*="border-b"]');
  const labels = [...(header?.children ?? [])].map((cell) => cell.textContent ?? "");
  const problems: string[] = [];
  document.querySelectorAll<HTMLElement>("button.grid").forEach((row, rowIndex) => {
    const cells = [...row.children] as HTMLElement[];
    labels.forEach((label, i) => {
      if (i > 0 && !(cells[i]?.textContent ?? "").includes(label))
        problems.push(`row ${rowIndex}: cell ${i} is not labelled ${label}`);
    });
  });
  return problems;
};

describe("products screen rendered in a real browser with the built stylesheet", () => {
  const outDir = mkdtempSync(join(tmpdir(), "products-rendered-"));
  let browser: Browser;
  let page: Page;
  let html: string;
  beforeAll(async () => {
    await build({ logLevel: "silent", build: { outDir, emptyOutDir: true } });
    const assets = join(outDir, "assets");
    const css = readdirSync(assets)
      .filter((file) => file.endsWith(".css"))
      .map((file) => readFileSync(join(assets, file), "utf8"))
      .join("\n");
    html = renderToString(<ProductsPresentation rows={rows} selected={rows[0]} onSelect={() => {}} timePointEnabled={true} />);
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><style>${css}body{margin:0}#screen{padding:16px}@media (min-width:768px){body{padding-left:224px}#screen{padding:32px}}</style></head><body><main id="screen">${html}</main></body></html>`);
  }, 120000);
  afterAll(async () => {
    await browser?.close();
    rmSync(outDir, { recursive: true, force: true });
  });

  it("keeps the product name cell at least 99px wide at PC 1280x800", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const widths = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("button.grid")].map(
        (row) => row.children[0]?.getBoundingClientRect().width ?? 0,
      ),
    );
    expect(widths.every((width) => width >= 99)).toBe(true);
  });

  it("keeps rendered text in separate cells apart at PC 1280x800", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const overlaps = await page.evaluate(() => {
      const intersects = (a: DOMRect, b: DOMRect) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const textRects = (cell: Element) => {
        const nodes: Text[] = [];
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) if (node.textContent?.trim()) nodes.push(node as Text);
        return nodes.flatMap((textNode) => {
          const range = document.createRange();
          range.selectNodeContents(textNode);
          return [...range.getClientRects()];
        });
      };
      const problems: string[] = [];
      document.querySelectorAll<HTMLElement>("button.grid").forEach((row, rowIndex) => {
        const cells = [...row.children];
        const rects = cells.map(textRects);
        rects.forEach((cellRects, cellIndex) => {
          rects.slice(cellIndex + 1).forEach((otherRects, offset) => {
            if (cellRects.some((a) => otherRects.some((b) => intersects(a, b))))
              problems.push(`row ${rowIndex}: text in cell ${cellIndex} intersects cell ${cellIndex + offset + 1}`);
          });
        });
      });
      return problems;
    });
    expect(overlaps).toEqual([]);
  });

  it.each([
    ["phone 412x915", 412, 915],
    ["phone 400x915", 400, 915],
    ["980 px wide (the width the owner's phone renders at)", 980, 2000],
    ["PC 1280x800", 1280, 800],
  ])("keeps store-stock links and cells apart at %s", async (_label, width, height) => {
    await page.setViewportSize({ width, height });
    const problems = await page.evaluate(layoutProblems);
    expect(problems).toEqual([]);
  });

  it.each([
    ["phone 412x915", 412, 915],
    ["phone 400x915", 400, 915],
    ["980 px wide", 980, 2000],
    ["PC 1280x800", 1280, 800],
  ])("does not push the page wider than the viewport at %s", async (_label, width, height) => {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  it.each([
    ["phone 412x915", 412, 915],
    ["phone 400x915", 400, 915],
    ["980 px wide", 980, 2000],
    ["PC 1280x800", 1280, 800],
  ])("keeps every store-stock link inside the visible list frame at %s", async (_label, width, height) => {
    await page.setViewportSize({ width, height });
    const problems = await page.evaluate(clippedStoreLinks);
    expect(problems).toEqual([]);
  });

  it.each([
    ["1280 px wide", 1280, 900],
  ])("keeps product rows and header cells inside the visible list frame at %s", async (_label, width, height) => {
    await page.setViewportSize({ width, height });
    const problems = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>(".overflow-hidden");
      if (!frame) return ["product list frame is missing"];
      const frameRight = frame.getBoundingClientRect().right;
      const header = frame.querySelector<HTMLElement>('div[class*="md:grid"][class*="border-b"]');
      const elements = [
        ...(header ? [...header.children] : []),
        ...frame.querySelectorAll<HTMLElement>("button.grid"),
      ];
      return elements.flatMap((element) =>
        element.getBoundingClientRect().right > frameRight + 1
          ? [`${element.tagName.toLowerCase()} extends past the visible list frame`]
          : [],
      );
    });
    expect(problems).toEqual([]);
  });

  it("labels every value cell with its column name at phone width", async () => {
    await page.setViewportSize({ width: 412, height: 915 });
    const problems = await page.evaluate(unlabeledValueCells);
    expect(problems).toEqual([]);
  });

  it.each([["phone 400x915", 400, 915], ["PC 1280x800", 1280, 800]])("keeps JAN and price text apart at %s", async (_label, width, height) => {
    await page.setViewportSize({ width, height });
    const overlaps = await page.evaluate(() => {
      const intersects = (a: DOMRect, b: DOMRect) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const textRects = (cell: Element, matches: (text: string) => boolean) => {
        const nodes: Text[] = [];
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) if (node.textContent && matches(node.textContent.trim())) nodes.push(node as Text);
        return nodes.flatMap((textNode) => {
          const range = document.createRange();
          range.selectNodeContents(textNode);
          return [...range.getClientRects()];
        });
      };
      const problems: string[] = [];
      document.querySelectorAll<HTMLElement>("button.grid").forEach((row, rowIndex) => {
        const janRects = textRects(row.children[1]!, (text) => /^(?:\d{13}|U-\d+)$/.test(text));
        const priceRects = textRects(row.children[2]!, (text) => text.startsWith("¥"));
        if (janRects.length === 0 || priceRects.length === 0) problems.push(`row ${rowIndex}: missing JAN or price text rectangle`);
        for (const janRect of janRects) for (const priceRect of priceRects)
          if (intersects(janRect, priceRect)) problems.push(`row ${rowIndex}: JAN and price text overlap`);
      });
      return problems;
    });
    expect(overlaps).toEqual([]);
  });
});
