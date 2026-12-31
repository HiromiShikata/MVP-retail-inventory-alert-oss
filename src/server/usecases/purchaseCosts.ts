import { latestPurchaseCosts, type PurchaseCost } from "../domain/purchaseCost";
import { parseCsvRecords, parseImportLines, parsePurchaseCostLines, type PurchaseCostLine } from "../domain/salesImport";
import type { Deps } from "./ports";

const costsFromLines = (
  lines: readonly PurchaseCostLine[],
  products: readonly { id: string; jan: string }[],
): PurchaseCost[] => {
  const productIdByJan = new Map(products.map((product) => [product.jan, product.id]));
  const candidates: PurchaseCost[] = [];
  for (const line of lines) {
    const productId = productIdByJan.get(line.productJan);
    if (productId !== undefined)
      candidates.push({ productId, unitCost: line.unitCost, arrivedOn: line.arrivedOn });
  }
  return latestPurchaseCosts(candidates);
};

export const ensurePurchaseCostsFromLines = async (
  deps: Deps,
  lines: readonly PurchaseCostLine[],
): Promise<void> => {
  const products = await deps.products.listBase();
  for (const cost of costsFromLines(lines, products)) await deps.purchaseCosts.apply(cost);
};

export const rebuildPurchaseCostsFromImports = async (
  deps: Deps,
  rebuiltAt: string,
): Promise<void> => {
  if (await deps.purchaseCosts.isRebuilt()) return;
  const csvs = await deps.imports.listPurchaseCsvs();
  const appliedSourceKeys = new Set(await deps.imports.listAppliedSourceKeys());
  const lines = csvs.flatMap((csv) => {
    const records = parseCsvRecords(csv);
    const parsedLines = parseImportLines("smaregi-purchase", records).lines;
    const sourceKeyByLine = new Map(parsedLines.map((line) => [line.line, line.sourceKey]));
    return parsePurchaseCostLines(records).filter((line) => appliedSourceKeys.has(sourceKeyByLine.get(line.line) ?? ""));
  });
  await deps.purchaseCosts.replaceAll(costsFromLines(lines, await deps.products.listBase()));
  await deps.purchaseCosts.markRebuilt(rebuiltAt);
};
