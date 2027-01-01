/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { handleApi } from "./router";
import { MemoryDeps } from "../memory";
import {
  listAlerts,
  recomputeAlerts,
} from "../../usecases/alerts";
import { rebuildPurchaseCostsFromImports } from "../../usecases/purchaseCosts";
import { parseCsvRecords, parseImportLines } from "../../domain/salesImport";
import { smaregiPurchaseCsv } from "../../domain/__fixtures__/import/smaregiPurchase";
import type { Product } from "../../domain/types";

const request = (path: string) => new Request(`https://test.local${path}`);
const computationDate = new Date("2026-12-25T00:00:00Z");

const product: Product = {
  id: "P-1",
  name: "商品 P-1",
  code: "C-P-1",
  jan: "4900000000001",
  department: "本・コミック",
  condition: "new",
  price: 500,
  leadTimeDays: 3,
  safetyStock: 0,
  targetStock: 0,
  tradeTerm: "買切",
  returnDeadline: null,
};

const applyPurchaseLines = async (deps: MemoryDeps) => {
  const parsed = parseImportLines("smaregi-purchase", parseCsvRecords(smaregiPurchaseCsv));
  for (const line of parsed.lines) {
    await deps.imports.applyImportLine({
      sourceKey: line.sourceKey,
      format: "smaregi-purchase",
      importedAt: "2026-12-24T00:00:00Z",
      storeId: line.storeCode,
      productId: product.id,
      date: line.date,
      kind: "purchase",
      quantity: line.quantity,
      orderedOn: line.orderedOn,
    });
  }
};

const scenario = async () => {
  const deps = new MemoryDeps();
  deps.productsData.push(product);
  deps.stocks.push({
    storeId: "S-001",
    productId: product.id,
    onHand: 1,
    inTransit: 0,
    onOrder: 0,
    asOf: "2026-12-18",
  });
  deps.alertsData.push({
    id: "A-1",
    kind: "shortage-risk",
    productId: product.id,
    storeId: "S-001",
    status: "未対応",
    createdAt: "2026-12-18",
  });
  deps.importCsvData.push({ kind: "smaregi-purchase", csv: smaregiPurchaseCsv });
  await applyPurchaseLines(deps);
  return deps;
};

const serialAlerts = async (deps: MemoryDeps) => {
  await rebuildPurchaseCostsFromImports(deps, computationDate.toISOString());
  const read = await recomputeAlerts(deps, computationDate, true);
  return listAlerts(deps, undefined, read, true);
};

describe("GET alerts rebuild and recompute order", () => {
  it("returns the response produced by serial rebuild, recompute, and list order", async () => {
    const expected = await serialAlerts(await scenario());
    const response = await handleApi(request("/api/alerts"), await scenario());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expected);
  });
});
