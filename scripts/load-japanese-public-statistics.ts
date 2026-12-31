import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { inflateRawSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { TextDecoder } from "node:util";
import type {
  CommercialDynamicsSeries,
  HouseholdSurveyItemSeries,
  PublicStatisticsSource,
} from "../src/server/domain/publicStatistics.ts";
import {
  hasLoadableRunEndingAtCutoff,
  isLoadableCommercialSeries,
  isLoadableHouseholdGoodsSeries,
  isNonFoodGoodsSeries,
  householdMajorCategoryName,
  joinHouseholdSurveySeries,
  readCommercialDynamicsMonthlySheet,
  readFinestHouseholdSurveyGoods,
} from "../src/server/domain/publicStatistics.ts";

type PublicStatisticsProduct = {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  department: string;
};
type PublicStatisticsProductSource = {
  tenantId: string;
  productId: string;
  source: PublicStatisticsSource;
  sourceCode: string;
  unit: "yen" | "million_yen";
};
type PublicStatisticsSalesAmount = {
  tenantId: string;
  storeId: string;
  productId: string;
  period: string;
  amount: number;
  unit: "yen" | "million_yen";
};
export type PublicStatisticsLoadPlan = {
  tenant: { id: string; name: string };
  orgUnits: {
    id: string;
    name: string;
    kind: string;
    parentId: string | null;
  }[];
  store: { id: string; name: string; code: string; orgUnitId: string };
  products: PublicStatisticsProduct[];
  productSources: PublicStatisticsProductSource[];
  salesAmounts: PublicStatisticsSalesAmount[];
  countsBySource: Record<string, number>;
};

const tenantId = "T-SAMPLE-SHOP";
const storeId = "S-T-SAMPLE-SHOP-ZENKOKU";
const escapeSql = (value: string): string => `'${value.replaceAll("'", "''")}'`;
const productPrefix = (
  series: HouseholdSurveyItemSeries | CommercialDynamicsSeries,
): string =>
  "store" in series
    ? { "home-improvement": "HI", drugstore: "DR", electronics: "EL" }[
        series.store
      ]
    : "HH";

export const parsePublicStatisticsArguments = (
  argv: string[],
):
  | { mode: "dry-run" }
  | { mode: "name-only" }
  | { mode: "local" }
  | { mode: "remote" }
  | { error: string } => {
  const modes = argv.filter((argument) =>
    ["--local", "--remote", "--name-only"].includes(argument),
  );
  if (modes.length > 1)
    return { error: "execution modes cannot be combined" };
  if (
    argv.some(
      (argument, index) => argument === "--source-dir" && !argv[index + 1],
    )
  )
    return { error: "--source-dir requires a directory" };
  if (
    argv.some((argument) =>
      argument === "--source-dir"
        ? false
        : argument.startsWith("--") &&
          !["--local", "--remote", "--name-only"].includes(argument),
    )
  ) {
    const unknown = argv.find(
      (argument) =>
        argument.startsWith("--") &&
        !["--local", "--remote", "--source-dir"].includes(argument),
    );
    if (unknown) return { error: `unknown argument ${unknown}` };
  }
  return modes[0] === "--local"
    ? { mode: "local" }
    : modes[0] === "--remote"
      ? { mode: "remote" }
      : argv.includes("--name-only")
        ? { mode: "name-only" }
      : { mode: "dry-run" };
};

const householdDepartment = (series: HouseholdSurveyItemSeries): string => {
  const department = householdMajorCategoryName(series.majorCategory);
  if (!department)
    throw new Error(
      `Unknown household major category code: ${series.majorCategory}`,
    );
  return department;
};
const householdSeries = (series: HouseholdSurveyItemSeries): boolean => {
  if (series.code === "-") return false;
  householdDepartment(series);
  return isNonFoodGoodsSeries(series);
};
const commercialDepartment = (
  store: CommercialDynamicsSeries["store"],
): string =>
  ({
    "home-improvement": "ホームセンター",
    drugstore: "ドラッグストア",
    electronics: "家電大型専門店",
  })[store];
const commercialProductName = (series: CommercialDynamicsSeries): string =>
  series.name === "その他"
    ? series.excludes
      ? `その他（${commercialDepartment(series.store)}・${series.excludes}を除く）`
      : `その他（${commercialDepartment(series.store)}）`
    : series.name;

export const xlsxEntry = (archive: Buffer, entryName: string): string => {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const directoryOffset = archive.readUInt32LE(end + 16);
  const directorySize = archive.readUInt32LE(end + 12);
  let offset = directoryOffset;
  while (offset < directoryOffset + directorySize) {
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const name = archive
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString();
    const compressedSize = archive.readUInt32LE(offset + 20);
    const uncompressedSize = archive.readUInt32LE(offset + 24);
    const method = archive.readUInt16LE(offset + 10);
    const dataOffset = archive.readUInt32LE(offset + 42);
    const localNameLength = archive.readUInt16LE(dataOffset + 26);
    const localExtraLength = archive.readUInt16LE(dataOffset + 28);
    if (name === entryName) {
      const data = archive.subarray(
        dataOffset + 30 + localNameLength + localExtraLength,
        dataOffset + 30 + localNameLength + localExtraLength + compressedSize,
      );
      return (method === 8 ? inflateRawSync(data) : data)
        .subarray(0, uncompressedSize)
        .toString();
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`Missing XLSX entry: ${entryName}`);
};

const withoutPhoneticRuns = (xml: string): string =>
  xml.replace(/<rPh\b[^>]*\/>|<rPh\b[^>]*>[\s\S]*?<\/rPh>/g, "");

export const readXlsxCells = (filePath: string): string[][] => {
  const archive = readFileSync(filePath);
  const workbook = xlsxEntry(archive, "xl/workbook.xml");
  const relationships = xlsxEntry(archive, "xl/_rels/workbook.xml.rels");
  const relationshipId =
    workbook.match(
      /<sheet[^>]+name="[^"]*月次[^"]*"[^>]+r:id="([^"]+)"/,
    )?.[1] ?? workbook.match(/<sheet[^>]+r:id="([^"]+)"/)?.[1];
  const target = relationshipId
    ? relationships.match(
        new RegExp(
          `<Relationship[^>]+Id="${relationshipId}"[^>]+Target="([^"]+)"`,
        ),
      )?.[1]
    : undefined;
  const sheet = xlsxEntry(
    archive,
    target
      ? `xl/${target.replace(/^\//, "").replace(/^xl\//, "")}`
      : "xl/worksheets/sheet1.xml",
  );
  const sharedXml = xlsxEntry(archive, "xl/sharedStrings.xml");
  const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) =>
    [...withoutPhoneticRuns(match[1]).matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
      .map((text) => text[1])
      .join(""),
  );
  const cells: string[][] = [];
  for (const rowMatch of sheet.matchAll(
    /<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g,
  )) {
    const row: string[] = [];
    for (const cellMatch of rowMatch[2].matchAll(
      /<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const reference = cellMatch[1].match(/\br="([A-Z]+)\d+"/)?.[1];
      if (!reference) continue;
      let column = 0;
      for (const character of reference)
        column = column * 26 + character.charCodeAt(0) - 64;
      const cellBody = withoutPhoneticRuns(cellMatch[2] ?? "");
      const value =
        cellBody.match(/<v>([\s\S]*?)<\/v>/)?.[1] ??
        cellBody.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ??
        "";
      row[column - 1] = cellMatch[1].match(/\bt="s"/)
        ? (shared[Number(value)] ?? "")
        : value;
    }
    cells[Number(rowMatch[1]) - 1] = row.map((value) => value ?? "");
  }
  return cells;
};

export const buildPublicStatisticsLoadPlan = (input: {
  household: HouseholdSurveyItemSeries[];
  commercial: CommercialDynamicsSeries[];
}): PublicStatisticsLoadPlan => {
  const household = input.household
    .filter(householdSeries)
    .filter(isLoadableHouseholdGoodsSeries)
    .filter((series) => hasLoadableRunEndingAtCutoff(series.months));
  const commercial = input.commercial
    .filter(isLoadableCommercialSeries)
    .filter((series) => hasLoadableRunEndingAtCutoff(series.months));
  const products: PublicStatisticsProduct[] = [];
  const productSources: PublicStatisticsProductSource[] = [];
  const salesAmounts: PublicStatisticsSalesAmount[] = [];
  const usedProductIds = new Set<string>();
  for (const series of [...household, ...commercial]) {
    const prefix = productPrefix(series);
    const unit = "store" in series ? "million_yen" : "yen";
    const plainProductId = `${tenantId}-${prefix}-${series.code}`;
    const productId = usedProductIds.has(plainProductId)
      ? `${plainProductId}-${"store" in series ? series.code : series.name}`
      : plainProductId;
    usedProductIds.add(productId);
    products.push({
      id: productId,
      tenantId,
      name: "store" in series ? commercialProductName(series) : series.name,
      code: series.code,
      department:
        "store" in series
          ? commercialDepartment(series.store)
          : householdDepartment(series),
    });
    productSources.push({
      tenantId,
      productId,
      source:
        "store" in series
          ? "meti-commercial-dynamics"
          : "estat-household-survey",
      sourceCode: series.code,
      unit,
    });
    for (const month of series.months)
      salesAmounts.push({
        tenantId,
        storeId,
        productId,
        period: month.period,
        amount: "store" in series ? month.million_yen : month.yen,
        unit,
      });
  }
  const countsBySource = {
    "estat-household-survey": household.length,
    "meti-commercial-dynamics": commercial.length,
  };
  return {
    tenant: { id: tenantId, name: "サンプル商店" },
    orgUnits: [
      { id: "OU-T-SAMPLE-SHOP", name: "サンプル商店", kind: "会社", parentId: null },
      {
        id: "OU-T-SAMPLE-SHOP-ZENKOKU",
        name: "全国",
        kind: "店舗",
        parentId: "OU-T-SAMPLE-SHOP",
      },
    ],
    store: {
      id: storeId,
      name: "全国",
      code: "ZENKOKU",
      orgUnitId: "OU-T-SAMPLE-SHOP-ZENKOKU",
    },
    products,
    productSources,
    salesAmounts,
    countsBySource,
  };
};

export const formatPublicStatisticsCounts = (
  plan: PublicStatisticsLoadPlan,
): string[] =>
  Object.entries(plan.countsBySource).map(
    ([source, count]) => `${source}: ${count} products`,
  );

export const buildPublicStatisticsSql = (
  plan: PublicStatisticsLoadPlan,
): string[] => {
  const statements = [
    `INSERT OR IGNORE INTO tenants (id,name,created_at) VALUES (${escapeSql(plan.tenant.id)},${escapeSql(plan.tenant.name)},'2026-12-24');`,
  ];
  statements.push(
    ...plan.orgUnits.map(
      (unit) =>
        `INSERT OR IGNORE INTO org_units (id,tenant_id,parent_id,name,kind) VALUES (${escapeSql(unit.id)},${escapeSql(plan.tenant.id)},${unit.parentId === null ? "NULL" : escapeSql(unit.parentId)},${escapeSql(unit.name)},${escapeSql(unit.kind)});`,
    ),
  );
  statements.push(
    `INSERT OR IGNORE INTO stores (id,name,tenant_id,org_unit_id) VALUES (${escapeSql(plan.store.id)},${escapeSql(plan.store.name)},${escapeSql(plan.tenant.id)},${escapeSql(plan.store.orgUnitId)});`,
  );
  statements.push(
    ...plan.products.map(
      (product) =>
        `INSERT INTO products (id,tenant_id,name,code,department) VALUES (${escapeSql(product.id)},${escapeSql(product.tenantId)},${escapeSql(product.name)},${escapeSql(product.code)},${escapeSql(product.department)}) ON CONFLICT(id) DO UPDATE SET tenant_id=excluded.tenant_id,name=excluded.name,code=excluded.code,department=excluded.department;`,
    ),
  );
  statements.push(
    ...plan.productSources.map(
      (source) =>
        `INSERT INTO product_sources (tenant_id,product_id,source,source_code,unit) VALUES (${escapeSql(source.tenantId)},${escapeSql(source.productId)},${escapeSql(source.source)},${escapeSql(source.sourceCode)},${escapeSql(source.unit)}) ON CONFLICT(tenant_id,product_id) DO UPDATE SET source=excluded.source,source_code=excluded.source_code,unit=excluded.unit;`,
    ),
  );
  statements.push(
    ...plan.salesAmounts.map(
      (amount) =>
        `INSERT INTO sales_monthly_amount (tenant_id,store_id,product_id,period,amount,unit) VALUES (${escapeSql(amount.tenantId)},${escapeSql(amount.storeId)},${escapeSql(amount.productId)},${escapeSql(amount.period)},${amount.amount},${escapeSql(amount.unit)}) ON CONFLICT(tenant_id,store_id,product_id,period) DO UPDATE SET amount=excluded.amount,unit=excluded.unit;`,
    ),
  );
  return statements;
};

export const buildPublicStatisticsNameUpdateSql = (
  plan: PublicStatisticsLoadPlan,
): string[] =>
  plan.products.map(
    (product) =>
      `UPDATE products SET name=${escapeSql(product.name)} WHERE tenant_id=${escapeSql(product.tenantId)} AND id=${escapeSql(product.id)};`,
  );

export const runPublicStatisticsLoad = async (
  plan: PublicStatisticsLoadPlan,
  mode: "dry-run" | "local" | "remote" | "name-only",
  executeSql: (statement: string) => Promise<void>,
): Promise<{ executed: number }> => {
  if (mode === "dry-run") return { executed: 0 };
  const statements = mode === "name-only"
    ? buildPublicStatisticsNameUpdateSql(plan)
    : buildPublicStatisticsSql(plan);
  for (const statement of statements) await executeSql(statement);
  return { executed: statements.length };
};

const main = (): void => {
  const argumentsResult = parsePublicStatisticsArguments(process.argv.slice(2));
  if ("error" in argumentsResult) throw new Error(argumentsResult.error);
  const sourceIndex = process.argv.indexOf("--source-dir");
  const sourceDirectory =
    sourceIndex >= 0 ? resolve(process.argv[sourceIndex + 1]) : "";
  if (!sourceDirectory) throw new Error("--source-dir is required");
  const decoder = new TextDecoder("shift_jis");
  const householdFiles = [
    "000040270649.csv",
    "000040270650.csv",
    "000040270651.csv",
  ].map((file) =>
    readFinestHouseholdSurveyGoods(
      decoder.decode(readFileSync(join(sourceDirectory, file))),
    ),
  );
  const commercialFiles = (
    ["home-improvement", "drugstore", "electronics"] as const
  ).map((store, index) =>
    readCommercialDynamicsMonthlySheet(
      readXlsxCells(
        join(
          sourceDirectory,
          ["000031387998.xlsx", "000031387997.xlsx", "000031387996.xlsx"][
            index
          ],
        ),
      ),
      store,
    ),
  );
  const plan = buildPublicStatisticsLoadPlan({
    household: joinHouseholdSurveySeries(householdFiles),
    commercial: commercialFiles.flat(),
  });
  if (argumentsResult.mode === "name-only") {
    process.stdout.write(`${buildPublicStatisticsNameUpdateSql(plan).join("\n")}\n`);
    return;
  }
  process.stdout.write(`${formatPublicStatisticsCounts(plan).join("\n")}\n`);
  process.stdout.write(
    `${[...new Set(plan.products.map((product) => product.name))].join("\n")}\n`,
  );
  if (argumentsResult.mode === "dry-run") return;
  const directory = mkdtempSync(join(tmpdir(), "public-statistics-"));
  try {
    const sqlFile = join(directory, "load.sql");
    writeFileSync(sqlFile, buildPublicStatisticsSql(plan).join("\n"));
    const config = existsSync("wrangler.generated.jsonc")
      ? "wrangler.generated.jsonc"
      : "wrangler.jsonc";
    execFileSync(
      "npx",
      [
        "wrangler",
        "d1",
        "execute",
        "DB",
        "--file",
        sqlFile,
        argumentsResult.mode === "local" ? "--local" : "--remote",
        "--config",
        resolve(config),
      ],
      { stdio: "inherit" },
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)
)
  main();
