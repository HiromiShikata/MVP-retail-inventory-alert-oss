import { demandPlanningDefaults } from "../domain/demandPlanning";
import { ForbiddenError } from "../domain/errors";
import { decodeImportBytes, detectImportFormat, parseCsvRecords, parseImportLines, parsePurchaseCostLines, type ImportFormat } from "../domain/salesImport";
import { departmentKeyFromLabel, departmentLabel, isDepartmentLabelRecognized } from "../../domain/entities";
import type { Deps } from "./ports";
import { ensurePurchaseCostsFromLines } from "./purchaseCosts";

export const purchaseImportFormats: readonly ImportFormat[] = ["smaregi-purchase", "yayoi-purchase"];

export const importSalesAndPurchases = async (deps: Deps, bytes: Uint8Array, importedAt: string, allowedFormats: readonly ImportFormat[] | undefined, demandForecastEnabled: boolean): Promise<{ format: ImportFormat | null; inserted: number; duplicates: number; rejected: { line: number; reason: string }[] }> => {
  const text = decodeImportBytes(bytes), records = parseCsvRecords(text), format = detectImportFormat(records);
  if (!format || (allowedFormats !== undefined && !allowedFormats.includes(format))) return { format: null, inserted: 0, duplicates: 0, rejected: [{ line: 1, reason: "形式を判別できません" }] };
  const parsed = parseImportLines(format, records), rejected = [...parsed.rejected];
  let inserted = 0, duplicates = 0;
  const acceptedLines = new Set<number>();
  const addedDepartmentsByStore = new Map<string, Set<ReturnType<typeof departmentKeyFromLabel>>>();
  const stores = await deps.stores.codesForImport(), products = [...(await deps.products.listForImport())];
  const rootOrgUnit = (await deps.orgUnits.listAll()).find((unit) => unit.parentId === null);
  for (const line of parsed.lines) {
    let store: { id: string; name: string; code: string; orgUnitId?: string } | undefined = (() => {
      const candidate = stores.find((store) => store.code === line.storeCode) ?? (format === "smaregi-purchase" ? stores.find((store) => store.name === line.storeName) : undefined);
      return candidate ? { ...candidate, code: candidate.code ?? line.storeCode } : undefined;
    })();
    if (!store) {
      const createdStore = { id: `S-${crypto.randomUUID()}`, name: format === "smaregi-purchase" ? line.storeName : line.storeCode, code: line.storeCode, orgUnitId: rootOrgUnit?.id };
      store = createdStore;
    }
    let product = products.find((candidate) => candidate.jan === line.productJan);
    const importedDepartment = departmentKeyFromLabel(line.department);
    if (!product) {
      const departmentProduct = products.find((candidate) => departmentKeyFromLabel(candidate.department) === importedDepartment);
      product = { id: `P-${crypto.randomUUID()}`, name: line.productName, code: line.productJan, jan: line.productJan, department: importedDepartment, condition: departmentProduct?.condition ?? null, price: line.unitPrice ?? 0, leadTimeDays: demandPlanningDefaults.defaultLeadTimeDays, safetyStock: 0, targetStock: 0 };
    }
    const storedDepartment = departmentKeyFromLabel(product.department);
    const storedDepartmentLabelKey = departmentKeyFromLabel(departmentLabel(storedDepartment));
    const departmentToApply = format.startsWith("smaregi") && isDepartmentLabelRecognized(line.department) && storedDepartmentLabelKey !== importedDepartment ? importedDepartment : product.department;
    try {
      await deps.imports.assertImportLineScope({ storeId: store.id, storeOrgUnitId: store.orgUnitId ?? null, productId: product.id, department: product.department });
      if (departmentToApply !== product.department) {
        await deps.imports.assertImportLineScope({ storeId: store.id, storeOrgUnitId: store.orgUnitId ?? null, productId: product.id, department: departmentToApply });
      }
      if (!stores.some((candidate) => candidate.id === store!.id)) {
        await deps.stores.create(store);
        stores.push(store);
      }
      if (!products.some((candidate) => candidate.id === product!.id)) {
        await deps.products.create(product);
        products.push(product);
      }
      if (departmentToApply !== product.department) {
        await deps.products.updateDepartment(product.id, departmentToApply);
        product.department = departmentToApply;
      }
      const department = departmentKeyFromLabel(product.department);
      const addedDepartments = addedDepartmentsByStore.get(store.id) ?? new Set<typeof department>();
      if (!addedDepartments.has(department)) {
        await deps.stores.addDepartments(store.id, [department]);
        addedDepartments.add(department);
        addedDepartmentsByStore.set(store.id, addedDepartments);
      }
      if (line.kind === "sale" && product.price === 0 && (line.unitPrice ?? 0) > 0) {
        await deps.products.fillMissingPrice(product.id, line.unitPrice!);
        product.price = line.unitPrice!;
      }
      const result = await deps.imports.applyImportLine({ sourceKey: line.sourceKey, format, importedAt, storeId: store.id, productId: product.id, date: line.date, kind: line.kind, quantity: line.quantity, orderedOn: line.orderedOn, ...(demandForecastEnabled ? { amount: line.amount } : {}) });
      acceptedLines.add(line.line);
      if (result === "duplicate") duplicates += 1;
      else inserted += 1;
    } catch (error) {
      if (error instanceof ForbiddenError) rejected.push({ line: line.line, reason: "担当範囲外です" });
      else throw error;
    }
  }
  if (format === "smaregi-purchase") await ensurePurchaseCostsFromLines(deps, parsePurchaseCostLines(records).filter((cost) => acceptedLines.has(cost.line)));
  await deps.imports.record(format, text, inserted, rejected.length);
  return { format, inserted, duplicates, rejected };
};
