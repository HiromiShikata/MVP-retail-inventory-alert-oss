import { describe, expect, it, vi } from "vitest";
import { deflateRawSync } from "node:zlib";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import household2015 from "../src/server/domain/__fixtures__/publicStatistics/household-2015-excerpt.csv?raw";
import household2020 from "../src/server/domain/__fixtures__/publicStatistics/household-2020-excerpt.csv?raw";
import commercialHomeImprovement from "../src/server/domain/__fixtures__/publicStatistics/commercial-home-improvement-monthly-excerpt.json";
import {
  readCommercialDynamicsMonthlySheet,
  readFinestHouseholdSurveyGoods,
} from "../src/server/domain/publicStatistics";
import {
  buildPublicStatisticsLoadPlan,
  buildPublicStatisticsNameUpdateSql,
  buildPublicStatisticsSql,
  formatPublicStatisticsCounts,
  parsePublicStatisticsArguments,
  readXlsxCells,
  runPublicStatisticsLoad,
} from "./load-japanese-public-statistics";

const crc32 = (data: Buffer): number => {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const createXlsx = (entries: Record<string, string>): Buffer => {
  const localParts: Buffer[] = [];
  const directoryParts: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(text);
    const compressed = deflateRawSync(data);
    const checksum = crc32(data);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localParts.push(localHeader, nameBytes, compressed);

    const directoryHeader = Buffer.alloc(46);
    directoryHeader.writeUInt32LE(0x02014b50, 0);
    directoryHeader.writeUInt16LE(20, 4);
    directoryHeader.writeUInt16LE(20, 6);
    directoryHeader.writeUInt16LE(8, 10);
    directoryHeader.writeUInt32LE(checksum, 16);
    directoryHeader.writeUInt32LE(compressed.length, 20);
    directoryHeader.writeUInt32LE(data.length, 24);
    directoryHeader.writeUInt16LE(nameBytes.length, 28);
    directoryHeader.writeUInt32LE(offset, 42);
    directoryParts.push(directoryHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + compressed.length;
  }
  const directory = Buffer.concat(directoryParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, directory, end]);
};

describe("readXlsxCells", () => {
  it("reads shared-string, numeric, and empty cells from the 月次 sheet", () => {
    const directory = mkdtempSync(join(tmpdir(), "read-xlsx-cells-"));
    const filePath = join(directory, "sample.xlsx");
    try {
      writeFileSync(
        filePath,
        createXlsx({
          "xl/workbook.xml":
            '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="月次販売額" r:id="rId1"/></sheets></workbook>',
          "xl/_rels/workbook.xml.rels":
            '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
          "xl/worksheets/sheet1.xml":
            '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>123</v></c><c r="C1"/></row></sheetData></worksheet>',
          "xl/sharedStrings.xml": "<sst><si><t>商品名</t></si></sst>",
        }),
      );

      expect(readXlsxCells(filePath)).toEqual([["商品名", "123", ""]]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("excludes furigana (rPh) runs from shared and inline strings", () => {
    const directory = mkdtempSync(join(tmpdir(), "read-xlsx-phonetic-"));
    const filePath = join(directory, "phonetic.xlsx");
    try {
      writeFileSync(
        filePath,
        createXlsx({
          "xl/workbook.xml":
            '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="月次販売額" r:id="rId1"/></sheets></workbook>',
          "xl/_rels/workbook.xml.rels":
            '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
          "xl/worksheets/sheet1.xml":
            '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>その他</t><rPh sb="0" eb="2"><t>タ</t></rPh></is></c><c r="C1" t="s"><v>1</v></c></row></sheetData></worksheet>',
          "xl/sharedStrings.xml":
            '<sst><si><t>ホームセンター</t><rPh sb="0" eb="5"><t>ホームセンター</t></rPh><phoneticPr fontId="1"/></si><si><t>その他</t><rPh sb="0" eb="2"><t>タ</t></rPh><rPh sb="2" eb="3"><t>ホ</t></rPh></si></sst>',
        }),
      );

      expect(readXlsxCells(filePath)).toEqual([["ホームセンター", "その他", "その他"]]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("commercial Japanese headings", () => {
  it("uses the Japanese heading above the English sales header and keeps store names distinct", () => {
    const cells = [
      ["", "", "商品販売額", "ＤＩＹ用具・素材", "その他"],
      ["時間軸コード", "年月", "sales of goods", "D.I.Y. tools and materials", "Others"],
      ...Array.from({ length: 60 }, (_, index) => {
        const totalMonths = 2021 * 12 + 10 + index;
        const year = Math.floor(totalMonths / 12);
        const month = (totalMonths % 12) + 1;
        return [
          `${year}${String(month).padStart(2, "0")}0101`,
          `${year}年${month}月`,
          "100",
          "200",
          "300",
        ];
      }),
    ];
    const homeImprovement = readCommercialDynamicsMonthlySheet(cells, "home-improvement");
    expect(homeImprovement.map((series) => series.name)).toContain("ＤＩＹ用具・素材");
    expect(homeImprovement.map((series) => series.name)).not.toContain("sales of goods");

    const otherCases = [
      { store: "drugstore" as const, expected: "その他（ドラッグストア）" },
      { store: "electronics" as const, expected: "その他（家電大型専門店）" },
    ];
    for (const testCase of otherCases) {
      const source = readCommercialDynamicsMonthlySheet(cells, testCase.store).find((series) => series.name === "その他");
      expect(source).toBeDefined();
      const plan = buildPublicStatisticsLoadPlan({ household: [], commercial: [source!] });
      expect(plan.products.map((product) => product.name)).toContain(testCase.expected);
    }
  });

  it("names the その他 under 住宅設備家電 as the remainder and keeps both product ids distinct", () => {
    const monthRows = Array.from({ length: 60 }, (_, index) => {
      const totalMonths = 2021 * 12 + 10 + index;
      const year = Math.floor(totalMonths / 12);
      const month = (totalMonths % 12) + 1;
      return [
        `${year}${String(month).padStart(2, "0")}0101`,
        `${year}年${month}月`,
        "100",
        "10",
        "20",
        "30",
        "40",
      ];
    });
    const cells = [
      ["", "", "商品販売額", "季節家電", "その他", "住宅設備家電", "その他"],
      ["時間軸コード", "年月", "sales of goods", "Seasonal appliances", "Others", "Housing equipment", "Others"],
      ...monthRows,
    ];
    const electronics = readCommercialDynamicsMonthlySheet(cells, "electronics");
    const plan = buildPublicStatisticsLoadPlan({ household: [], commercial: electronics });
    const products = plan.products.filter((product) => product.code === "Others");
    expect(products.map((product) => product.id)).toEqual([
      "T-SAMPLE-SHOP-EL-Others",
      "T-SAMPLE-SHOP-EL-Others-Others",
    ]);
    expect(products.map((product) => product.name)).toEqual([
      "その他（家電大型専門店）",
      "その他（家電大型専門店・住宅設備家電を除く）",
    ]);
  });
});

describe("parsePublicStatisticsArguments", () => {
  it.each([
    { name: "defaults to dry-run", argv: [], expected: { mode: "dry-run" } },
    { name: "accepts name-only with source directory", argv: ["--name-only", "--source-dir", "/source"], expected: { mode: "name-only" } },
    { name: "accepts local", argv: ["--local"], expected: { mode: "local" } },
    {
      name: "accepts remote",
      argv: ["--remote"],
      expected: { mode: "remote" },
    },
    {
      name: "rejects both execution modes",
      argv: ["--local", "--remote"],
      expectedError: true,
    },
    { name: "rejects an unknown flag", argv: ["--other"], expectedError: true },
  ])("$name", ({ argv, expected, expectedError }) => {
    const result = parsePublicStatisticsArguments(argv);
    if (expectedError)
      expect(result).toMatchObject({ error: expect.any(String) });
    else expect(result).toEqual(expected);
  });
});

const remapToCutoff = <T extends { months: { period: string }[] }>(
  series: T,
): T => {
  const length = Math.max(series.months.length, 60);
  return {
    ...series,
    months: Array.from({ length }, (_, index) => {
      const total = 2026 * 12 + 10 - 1 - (length - 1 - index);
      const period = `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
      return {
        ...series.months[index % series.months.length],
        period,
      };
    }),
  };
};
const household = readFinestHouseholdSurveyGoods(household2015)
  .filter((series) => ["文房具", "玩具"].includes(series.name))
  .map(remapToCutoff);
const commercial = readCommercialDynamicsMonthlySheet(
  commercialHomeImprovement as string[][],
  "home-improvement",
)
  .slice(0, 2)
  .map(remapToCutoff);
const plan = buildPublicStatisticsLoadPlan({ household, commercial });
const repeatedHousehold = [
  readFinestHouseholdSurveyGoods(household2015).find(
    (series) => series.code === "470" && series.name === "エアコンディショナ",
  )!,
  readFinestHouseholdSurveyGoods(household2020).find(
    (series) => series.code === "470" && series.name === "エアコン",
  )!,
].map(remapToCutoff);

describe("buildPublicStatisticsLoadPlan", () => {
  it("uses the English commercial source code as the suffix for a colliding product id", () => {
    const series = (name: string, sourceCode: string) => ({
      store: "electronics" as const,
      name,
      code: sourceCode,
      months: Array.from({ length: 60 }, (_, index) => {
        const total = 2026 * 12 + 10 - 1 - (60 - 1 - index);
        return { period: `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`, million_yen: 1 };
      }),
    });
    const collisionPlan = buildPublicStatisticsLoadPlan({
      household: [],
      commercial: [series("その他（全体）", "Others"), series("その他（専門店）", "Others")],
    });
    expect(collisionPlan.products.map((product) => product.id)).toEqual([
      "T-SAMPLE-SHOP-EL-Others",
      "T-SAMPLE-SHOP-EL-Others-Others",
    ]);
    expect(collisionPlan.products.map((product) => product.name)).toEqual([
      "その他（全体）",
      "その他（専門店）",
    ]);
  });

  it("builds one escaped, idempotent UPDATE per product and never INSERTs or DELETEs", () => {
    const namePlan = {
      ...plan,
      products: [
        { ...plan.products[0]!, id: "P-1", tenantId: "T-1", name: "O'Reilly" },
        { ...plan.products[1]!, id: "P-2", tenantId: "T-1", name: "商品" },
      ],
    };
    const statements = buildPublicStatisticsNameUpdateSql(namePlan);
    expect(statements).toEqual([
      "UPDATE products SET name='O''Reilly' WHERE tenant_id='T-1' AND id='P-1';",
      "UPDATE products SET name='商品' WHERE tenant_id='T-1' AND id='P-2';",
    ]);
    expect(buildPublicStatisticsNameUpdateSql(namePlan)).toEqual(statements);
    expect(statements.every((statement) => !/\b(?:INSERT|DELETE)\b/.test(statement))).toBe(true);
  });
  it("uses the household major category name as the product department", () => {
    const householdFurniture = remapToCutoff(
      readFinestHouseholdSurveyGoods(household2015).find(
        (series) => series.majorCategory === "4",
      )!,
    );
    const furniturePlan = buildPublicStatisticsLoadPlan({
      household: [householdFurniture],
      commercial: [],
    });

    expect(
      furniturePlan.products.find(
        (product) => product.code === householdFurniture.code,
      )?.department,
    ).toBe("家具・家事用品");
  });

  it("keeps repeated household source codes unique by suffixing the later name", () => {
    const repeatedPlan = buildPublicStatisticsLoadPlan({
      household: repeatedHousehold,
      commercial: [],
    });
    const productIds = ["T-SAMPLE-SHOP-HH-470", "T-SAMPLE-SHOP-HH-470-エアコン"];
    const salesCounts = repeatedPlan.salesAmounts.reduce<
      Record<string, number>
    >(
      (counts, amount) => ({
        ...counts,
        [amount.productId]: (counts[amount.productId] ?? 0) + 1,
      }),
      {},
    );

    expect(repeatedPlan.products.map((product) => product.id)).toEqual(
      productIds,
    );
    expect(repeatedPlan.products.map((product) => product.code)).toEqual([
      "470",
      "470",
    ]);
    expect(
      repeatedPlan.productSources.map((source) => source.productId),
    ).toEqual(productIds);
    expect(
      repeatedPlan.salesAmounts.every((amount) =>
        productIds.includes(amount.productId),
      ),
    ).toBe(true);
    expect(salesCounts).toEqual({
      [productIds[0]]: repeatedHousehold[0].months.length,
      [productIds[1]]: repeatedHousehold[1].months.length,
    });
    expect(repeatedPlan.countsBySource).toEqual({
      "estat-household-survey": 2,
      "meti-commercial-dynamics": 0,
    });
  });

  it("builds the サンプル商店 tenant, 全国 store, globally unique products and value-only sales amounts", () => {
    expect(plan.tenant).toEqual({ id: "T-SAMPLE-SHOP", name: "サンプル商店" });
    expect(plan.store).toEqual({
      id: "S-T-SAMPLE-SHOP-ZENKOKU",
      name: "全国",
      code: "ZENKOKU",
      orgUnitId: "OU-T-SAMPLE-SHOP-ZENKOKU",
    });
    expect(plan.orgUnits).toEqual(
      expect.arrayContaining([
        { id: "OU-T-SAMPLE-SHOP", name: "サンプル商店", kind: "会社", parentId: null },
        {
          id: "OU-T-SAMPLE-SHOP-ZENKOKU",
          name: "全国",
          kind: "店舗",
          parentId: "OU-T-SAMPLE-SHOP",
        },
      ]),
    );
    expect(plan.products.map((product) => product.id)).toEqual(
      expect.arrayContaining([
        "T-SAMPLE-SHOP-HH-821-829",
        "T-SAMPLE-SHOP-HH-835-837",
        ...plan.productSources
          .filter((source) => source.source === "meti-commercial-dynamics")
          .map((source) => `T-SAMPLE-SHOP-HI-${source.sourceCode}`),
      ]),
    );
    expect(plan.productSources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "estat-household-survey",
          sourceCode: "821-829",
          unit: "yen",
        }),
        expect.objectContaining({
          source: "meti-commercial-dynamics",
          sourceCode: "D.I.Y. tools and materials ",
          unit: "million_yen",
        }),
      ]),
    );
    expect(plan.countsBySource).toEqual({
      "estat-household-survey": 2,
      "meti-commercial-dynamics": 2,
    });
    expect(
      plan.salesAmounts.every(
        (amount) => amount.period && amount.amount !== undefined,
      ),
    ).toBe(true);
    expect(plan.salesAmounts.some((amount) => amount.amount === 0)).toBe(false);
    expect(plan.salesAmounts).toHaveLength(
      household.reduce((total, series) => total + series.months.length, 0) +
        commercial.reduce((total, series) => total + series.months.length, 0),
    );
  });
});

describe("formatPublicStatisticsCounts", () => {
  it("formats one count line for each source", () => {
    expect(formatPublicStatisticsCounts(plan)).toEqual([
      "estat-household-survey: 2 products",
      "meti-commercial-dynamics: 2 products",
    ]);
  });
});

describe("runPublicStatisticsLoad", () => {
  it("does not execute SQL during dry-run and returns counts", async () => {
    const executeSql = vi
      .fn<(statement: string) => Promise<void>>()
      .mockResolvedValue(undefined);
    const result = await runPublicStatisticsLoad(plan, "dry-run", executeSql);
    expect(executeSql).not.toHaveBeenCalled();
    expect(result).toEqual({ executed: 0 });
  });

  it.each(["local", "remote"] as const)(
    "executes every SQL statement once in %s mode",
    async (mode) => {
      const executeSql = vi
        .fn<(statement: string) => Promise<void>>()
        .mockResolvedValue(undefined);
      const result = await runPublicStatisticsLoad(plan, mode, executeSql);
      expect(executeSql).toHaveBeenCalledTimes(
        buildPublicStatisticsSql(plan).length,
      );
      expect(result).toEqual({
        executed: buildPublicStatisticsSql(plan).length,
      });
    },
  );
});

describe("buildPublicStatisticsSql", () => {
  it("escapes apostrophes and inserts every required entity and value", () => {
    const escapePlan = buildPublicStatisticsLoadPlan({
      household: [{ ...household[0], name: "文房具's sample" }],
      commercial: [],
    });
    const statements = buildPublicStatisticsSql(escapePlan).join("\n");
    expect(statements).toContain("文房具''s sample");
    for (const table of [
      "tenants",
      "org_units",
      "stores",
      "products",
      "product_sources",
      "sales_monthly_amount",
    ])
      expect(statements).toContain(table);
  });
});
