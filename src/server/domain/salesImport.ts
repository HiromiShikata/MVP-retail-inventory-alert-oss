export type ImportFormat = "smaregi-sales" | "smaregi-purchase" | "yayoi-sales" | "yayoi-purchase";
export type ImportLine = { line: number; sourceKey: string; kind: "sale" | "purchase"; storeCode: string; storeName: string; productJan: string; productName: string; department: string; unitPrice: number | null; amount: number | null; date: string; orderedOn: string | null; quantity: number };
export const decodeImportBytes = (bytes: Uint8Array): string => { try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, ""); } catch { return new TextDecoder("shift_jis").decode(bytes).replace(/^\uFEFF/, ""); } };
export const parseCsvRecords = (text: string): string[][] => { const source = text.replace(/^\uFEFF/, ""); const records: string[][] = []; let record: string[] = [], field = "", quoted = false; for (let index = 0; index < source.length; index += 1) { const character = source[index]; if (quoted) { if (character === '"' && source[index + 1] === '"') { field += '"'; index += 1; } else if (character === '"') quoted = false; else field += character; } else if (character === '"' && field === "") quoted = true; else if (character === ",") { record.push(field); field = ""; } else if (character === "\n" || character === "\r") { if (character === "\r" && source[index + 1] === "\n") index += 1; record.push(field); field = ""; if (record.some((value) => value !== "")) records.push(record); record = []; } else field += character; } if (field !== "" || record.length) { record.push(field); if (record.some((value) => value !== "")) records.push(record); } return records; };
export const detectImportFormat = (records: readonly (readonly string[])[]): ImportFormat | null => { const first = records[0] ?? []; if (first.includes("取引明細ID") && first.includes("取引日時")) return "smaregi-sales"; if ((first.includes("入荷ID") && first.includes("入荷店舗")) || (first.includes("入荷日") && first.includes("商品コード"))) return "smaregi-purchase"; if (first.length === 58) return "yayoi-sales"; if (first.length === 52) return "yayoi-purchase"; return null; };
const numberValue = (value: string): number | null => { const parsed = Number(value); return value.trim() !== "" && Number.isFinite(parsed) ? parsed : null; };
const dateValue = (value: string): { date?: string; reason?: string } => { const trimmed = value.trim(); const reiwaYear = /^\d{6}$/.test(trimmed) ? Number(trimmed.slice(0, 2)) : null; if (reiwaYear === 0) return { reason: "日付が不正です" }; const normalized = reiwaYear !== null ? `${2018 + reiwaYear}-${trimmed.slice(2, 4)}-${trimmed.slice(4, 6)}` : /^\d{8}$/.test(trimmed) ? `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}` : trimmed.slice(0, 10).replaceAll("/", "-"); const raw = normalized; if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { reason: "日付が不正です" }; const [year, month, day] = raw.split("-").map(Number); const date = new Date(Date.UTC(year, month - 1, day)); return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? { date: raw } : { reason: "日付が不正です" }; };
export const parseImportLines = (
  format: ImportFormat,
  records: readonly (readonly string[])[],
): { lines: ImportLine[]; rejected: { line: number; reason: string }[] } => {
  const lines: ImportLine[] = [];
  const rejected: { line: number; reason: string }[] = [];
  const headers = format.startsWith("smaregi")
    ? new Map((records[0] ?? []).map((value, index) => [value, index]))
    : null;
  const rows = format.startsWith("smaregi") ? records.slice(1) : records;
  const occurrences = new Map<string, number>();
  const value = (row: readonly string[], name: string, position: number) =>
    row[headers?.get(name) ?? position] ?? "";

  rows.forEach((row, rowIndex) => {
    const line = rowIndex + (headers ? 2 : 1);
    const sale = format.endsWith("sales");
    const sourceId = value(
      row,
      sale && format === "smaregi-sales"
        ? "取引明細ID"
        : format === "smaregi-purchase"
          ? headers?.has("入荷ID")
            ? "入荷ID"
            : "取引明細ID"
          : "入荷ID",
      4,
    );
    const productJan = value(row, "商品コード", 15);
    const storeCode = value(row, "店舗コード", 22);
    const productName = value(row, "商品名", 17);
    const department = value(row, "部門名", -1);
    const date = dateValue(
      value(row, sale && format === "smaregi-sales" ? "取引日時" : "入荷日", 3),
    );
    const quantity = numberValue(value(row, "数量", 23));
    const unitPrice = sale ? numberValue(value(row, "販売単価", 24)) : null;
    const amount = sale ? numberValue(value(row, "値引き後計", 26)) ?? (unitPrice === null || quantity === null ? null : unitPrice * quantity) : null;
    const orderedOnValue = value(row, "発注日", -1).trim();
    const orderedDate: { date?: string; reason?: string } =
      !sale && orderedOnValue ? dateValue(orderedOnValue) : {};
    let sourceKey =
      format === "smaregi-sales"
        ? `smaregi-sales:${sourceId}`
        : format === "smaregi-purchase"
          ? `smaregi-purchase:${sourceId}:${productJan}:`
          : `${format}:${sourceId}:${value(row, "", 13)}`;

    if (format === "smaregi-purchase") {
      const key = `${sourceId}:${productJan}`;
      const count = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, count);
      sourceKey += count;
    }

    const reason =
      date.reason ??
      (orderedDate.reason
        ? "発注日 is not a valid date"
        : quantity === null
          ? "数量が数値ではありません"
          : !productJan
            ? "商品コードがありません"
            : !storeCode
              ? "店舗コードがありません"
              : undefined);

    if (reason || !date.date) {
      rejected.push({ line, reason: reason ?? "日付が不正です" });
    } else if (quantity !== null) {
      lines.push({
        line,
        sourceKey,
        kind: sale ? "sale" : "purchase",
        storeCode,
        storeName: format === "smaregi-purchase" ? value(row, "入荷店舗", 3) : "",
        productJan,
        productName,
        department,
        unitPrice,
        amount,
        date: date.date,
        orderedOn: orderedDate.date ?? null,
        quantity,
      });
    }
  });

  return { lines, rejected };
};

export type PurchaseCostLine = { line: number; productJan: string; arrivedOn: string; unitCost: number };

export const parsePurchaseCostLines = (records: readonly (readonly string[])[]): PurchaseCostLine[] => {
  const headers = new Map((records[0] ?? []).map((value, index) => [value, index]));
  const value = (row: readonly string[], name: string): string => row[headers.get(name) ?? -1] ?? "";
  const lines: PurchaseCostLine[] = [];
  records.slice(1).forEach((row, rowIndex) => {
    const date = dateValue(value(row, "入荷日"));
    const quantity = numberValue(value(row, "数量"));
    const totalCost = numberValue(value(row, "原価合計(税抜)"));
    const productJan = value(row, "商品コード");
    if (date.date === undefined || !productJan || quantity === null || quantity <= 0 || totalCost === null) return;
    lines.push({ line: rowIndex + 2, productJan, arrivedOn: date.date, unitCost: totalCost / quantity });
  });
  return lines;
};
