import { describe, expect, it } from "vitest";
import household2015 from "./__fixtures__/publicStatistics/household-2015-excerpt.csv?raw";
import household2020 from "./__fixtures__/publicStatistics/household-2020-excerpt.csv?raw";
import household2025 from "./__fixtures__/publicStatistics/household-2025-excerpt.csv?raw";
import commercialHomeImprovement from "./__fixtures__/publicStatistics/commercial-home-improvement-monthly-excerpt.json";
import commercialDrugstore from "./__fixtures__/publicStatistics/commercial-drugstore-monthly-excerpt.json";
import commercialElectronics from "./__fixtures__/publicStatistics/commercial-electronics-monthly-excerpt.json";
import {
  consecutiveMonthsEndingAt,
  hasLoadableRunEndingAtCutoff,
  isLoadableCommercialSeries,
  isLoadableHouseholdGoodsSeries,
  isServiceItemName,
  isNonFoodGoodsSeries,
  joinHouseholdSurveySeries,
  longestConsecutiveMonths,
  readCommercialDynamicsMonthlySheet,
  readFinestHouseholdSurveyGoods,
  readHouseholdSurveyCsv,
  householdMajorCategoryName,
} from "./publicStatistics";
import type { HouseholdSurveyItemSeries } from "./publicStatistics";

describe("readHouseholdSurveyCsv", () => {
  it("maps the real header month to 2015-01 and preserves coded item values", () => {
    const series = readHouseholdSurveyCsv(household2015);
    expect(series).toEqual(
      expect.arrayContaining([
        {
          code: "-",
          name: "消費支出",
          majorCategory: "-",
          months: expect.arrayContaining([{ period: "2015-01", yen: 289847 }]),
        },
        {
          code: "-",
          name: "食料",
          majorCategory: "1",
          months: expect.arrayContaining([{ period: "2015-01", yen: 71406 }]),
        },
        {
          code: "102",
          name: "米",
          majorCategory: "1",
          months: expect.arrayContaining([{ period: "2015-01", yen: 1349 }]),
        },
        {
          code: "821-829",
          name: "文房具",
          majorCategory: "9",
          months: expect.arrayContaining([{ period: "2015-01", yen: 544 }]),
        },
        {
          code: "835-837",
          name: "玩具",
          majorCategory: "9",
          months: expect.arrayContaining([{ period: "2015-01", yen: 534 }]),
        },
        {
          code: "854",
          name: "書籍",
          majorCategory: "9",
          months: expect.arrayContaining([{ period: "2015-01", yen: 664 }]),
        },
      ]),
    );
    expect(series.every((item) => item.code !== "-")).toBe(false);
    expect(series.find((item) => item.name === "文房具")?.months).toHaveLength(
      60,
    );
  });
});

describe("householdMajorCategoryName", () => {
  it.each([
    ["1", "食料"],
    ["4", "家具・家事用品"],
    ["5", "被服及び履物"],
    ["6", "保健医療"],
    ["7", "交通・通信"],
    ["8", "教育"],
    ["9", "教養娯楽"],
    ["10", "その他の消費支出"],
  ])("maps code %s to %s", (code, expected) => {
    expect(householdMajorCategoryName(code)).toBe(expected);
  });

  it("returns null for an unknown code", () => {
    expect(householdMajorCategoryName("unknown")).toBeNull();
  });
});

describe("readFinestHouseholdSurveyGoods", () => {
  it("keeps only real finest non-service goods in the requested categories", () => {
    const series = readFinestHouseholdSurveyGoods(household2015);

    expect(series.map((item) => item.name)).toEqual([
      "エアコンディショナ",
      "ティッシュペーパー",
      "トイレットペーパー",
      "文房具",
      "玩具",
      "書籍",
    ]);
    expect(series).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "ティッシュペーパー",
          code: "531",
          majorCategory: "4",
          months: expect.arrayContaining([{ period: "2015-01", yen: 176 }]),
        }),
        expect.objectContaining({
          name: "トイレットペーパー",
          code: "532",
          majorCategory: "4",
          months: expect.arrayContaining([{ period: "2015-01", yen: 268 }]),
        }),
      ]),
    );
    expect(
      series.some(
        (item) => item.name === "ティッシュペーパー・トイレットペーパー",
      ),
    ).toBe(false);
    expect(series.some((item) => item.name === "家事代行料")).toBe(false);
    expect(series.some((item) => item.majorCategory === "1")).toBe(false);
  });
});

describe("isServiceItemName", () => {
  it.each([
    ["家事代行料", true],
    ["清掃代", true],
    ["医科診療代", true],
    ["出産入院料", true],
    ["整骨(接骨)・鍼灸院治療代", true],
    ["家具・家事用品関連サービス", true],
    ["洗濯代", true],
    ["被服賃借料", true],
    ["国内パック旅行費", true],
    ["外国パック旅行費", true],
    ["語学月謝", true],
    ["他の教育的月謝", true],
    ["音楽月謝", true],
    ["他の教養的月謝", true],
    ["スポーツ月謝", true],
    ["家事月謝", true],
    ["他の月謝類", true],
    ["諸会費", true],
    ["信仰・祭祀費", true],
    ["婚礼関係費", true],
    ["葬儀関係費", true],
    ["他の冠婚葬祭費", true],
    ["保育費用", true],
    ["つきあい費", true],
    ["住宅関係負担費", true],
    ["他の負担費", true],
    ["旅行用かばん", false],
    ["理美容用電気器具", false],
    ["眼鏡", false],
    ["切り花", false],
    ["ゴルフ用具", false],
    ["紙おむつ", false],
    ["健康保持用摂取品", false],
    ["文房具", false],
    ["玩具", false],
    ["他の医薬品", false],
    ["ワイシャツ", false],
  ])("classifies %s as service=%s", (name, expected) => {
    expect(isServiceItemName(name)).toBe(expected);
  });
});

describe("joinHouseholdSurveySeries", () => {
  it("joins exact names across yearly files and retains missing-year gaps", () => {
    const joined = joinHouseholdSurveySeries([
      readHouseholdSurveyCsv(household2015),
      readHouseholdSurveyCsv(household2020),
      readHouseholdSurveyCsv(household2025),
    ]);
    const stationery = joined.find((item) => item.name === "文房具");
    const books = joined.find((item) => item.name === "書籍");
    expect(stationery?.months).toHaveLength(142);
    expect(stationery?.months[0]).toEqual({ period: "2015-01", yen: 544 });
    expect(stationery?.months.at(-1)).toEqual({ period: "2026-10", yen: 508 });
    expect(books?.months.some((month) => month.period === "2025-01")).toBe(
      true,
    );
    expect(
      longestConsecutiveMonths(
        books?.months.map((month) => month.period) ?? [],
      ),
    ).toBe(60);
  });
});

describe("isNonFoodGoodsSeries", () => {
  const series = readHouseholdSurveyCsv(household2015);
  it.each([
    { name: "rejects a food major category", item: "食料", expected: false },
    { name: "rejects rent service", item: "家賃地代", expected: false },
    { name: "accepts stationery goods", item: "文房具", expected: true },
    { name: "accepts toy goods", item: "玩具", expected: true },
  ])("$name", ({ item, expected }) => {
    expect(
      isNonFoodGoodsSeries(
        series.find(
          (entry) => entry.name === item,
        ) as HouseholdSurveyItemSeries,
      ),
    ).toBe(expected);
  });
});

describe("longestConsecutiveMonths", () => {
  it.each([
    { name: "returns zero for no periods", periods: [], expected: 0 },
    { name: "counts one period", periods: ["2026-10"], expected: 1 },
    {
      name: "breaks at a missing month",
      periods: ["2026-01", "2026-03", "2026-04"],
      expected: 2,
    },
    {
      name: "sorts unsorted input",
      periods: ["2020-02", "2019-12", "2020-01"],
      expected: 3,
    },
    {
      name: "crosses a year boundary",
      periods: ["2019-12", "2020-01"],
      expected: 2,
    },
  ])("$name", ({ periods, expected }) =>
    expect(longestConsecutiveMonths(periods)).toBe(expected),
  );
});

describe("readCommercialDynamicsMonthlySheet", () => {
  it("reads real monthly goods amounts, skips totals and omits marker months", () => {
    const cells = commercialHomeImprovement as string[][];
    const result = readCommercialDynamicsMonthlySheet(
      cells,
      "home-improvement",
    );
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((series) => series.store === "home-improvement")).toBe(
      true,
    );
    expect(
      result.every((series) =>
        series.months.every((month) => typeof month.million_yen === "number"),
      ),
    ).toBe(true);
    expect(
      result.find((series) => series.name === "sales of goods"),
    ).toBeUndefined();
    expect(
      result
        .find((series) => series.code === "D.I.Y. tools and materials ")
        ?.months.slice(0, 3),
    ).toEqual([
      { period: "2014-01", million_yen: 50939 },
      { period: "2014-02", million_yen: 48631 },
      { period: "2014-03", million_yen: 66835 },
    ]);

    const withMissingMarker = cells.map((row) => [...row]);
    withMissingMarker[2][3] = "***";
    const marked = readCommercialDynamicsMonthlySheet(
      withMissingMarker,
      "home-improvement",
    );
    expect(
      marked.find((series) => series.code === "D.I.Y. tools and materials ")
        ?.months[0],
    ).toEqual({ period: "2014-02", million_yen: 48631 });
    expect(
      marked.find((series) => series.code === "D.I.Y. tools and materials ")
        ?.months,
    ).not.toContainEqual({ period: "2014-01", million_yen: 0 });
  });

  it.each([
    {
      name: "drugstore",
      cells: commercialDrugstore,
      store: "drugstore" as const,
      knownSeries: "Dispensing pharmaceutical products",
      firstMillionYen: 28027,
    },
    {
      name: "electronics",
      cells: commercialElectronics,
      store: "electronics" as const,
      knownSeries: "Audio visual home electronics",
      firstMillionYen: 65827,
    },
  ])(
    "reads sales series and excludes non-sales columns for $name",
    ({ cells, store, knownSeries, firstMillionYen }) => {
      const result = readCommercialDynamicsMonthlySheet(cells, store);

      expect(result.length).toBeGreaterThan(0);
      expect(result.every((series) => series.store === store)).toBe(true);
      expect(result.map((series) => series.name)).not.toEqual(
        expect.arrayContaining([
          "Year",
          "Number of establishments",
          "sales of goods",
          "Sales of goods",
        ]),
      );
      expect(result.some((series) => /food/i.test(series.name))).toBe(false);
      expect(
        result.find((series) => series.name === knownSeries)?.months[0],
      ).toEqual({
        period: "2014-01",
        million_yen: firstMillionYen,
      });
    },
  );
});

const monthsEndingAt = (end: string, count: number): { period: string }[] => {
  const [year, month] = end.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const total = year * 12 + month - 1 - index;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    return { period: `${y}-${String(m).padStart(2, "0")}` };
  });
};

describe("consecutiveMonthsEndingAt", () => {
  it("counts the run that reaches the cutoff month backward", () => {
    expect(
      consecutiveMonthsEndingAt(
        monthsEndingAt("2026-10", 70).map((month) => month.period),
        "2026-10",
      ),
    ).toBe(70);
  });

  it("returns 0 when the cutoff month has no value", () => {
    expect(
      consecutiveMonthsEndingAt(
        monthsEndingAt("2024-12", 120).map((month) => month.period),
        "2026-10",
      ),
    ).toBe(0);
  });
});

describe("hasLoadableRunEndingAtCutoff", () => {
  it("accepts a series with 60 consecutive months through 2026-10", () => {
    expect(hasLoadableRunEndingAtCutoff(monthsEndingAt("2026-10", 60))).toBe(
      true,
    );
  });

  it("rejects a series with only 59 consecutive months through 2026-10", () => {
    expect(hasLoadableRunEndingAtCutoff(monthsEndingAt("2026-10", 59))).toBe(
      false,
    );
  });

  it("rejects a series that ended before 2026-10 even with 120 months", () => {
    expect(hasLoadableRunEndingAtCutoff(monthsEndingAt("2024-12", 120))).toBe(
      false,
    );
  });
});

describe("isLoadableHouseholdGoodsSeries", () => {
  const series = (name: string, code = "001") => ({
    code,
    name,
    majorCategory: "5",
    months: [],
  });

  it("keeps goods items, including the 園芸用植物 and ペット・他のペット用品 items with a letter in the code", () => {
    expect(isLoadableHouseholdGoodsSeries(series("電気洗濯機"))).toBe(true);
    expect(isLoadableHouseholdGoodsSeries(series("園芸用植物", "84A"))).toBe(
      true,
    );
    expect(
      isLoadableHouseholdGoodsSeries(series("ペット・他のペット用品", "84Y")),
    ).toBe(true);
  });

  it("excludes non-goods spending, breakdown parents and the breakdown item 電子レンジ", () => {
    for (const name of [
      "世帯主こづかい",
      "他のこづかい",
      "贈与金",
      "寄付金",
      "国内遊学仕送り金",
      "他の諸雑費のその他",
      "AV家電",
      "情報家電",
      "生活家電",
    ])
      expect(isLoadableHouseholdGoodsSeries(series(name))).toBe(false);
    expect(isLoadableHouseholdGoodsSeries(series("電子レンジ", "45X"))).toBe(
      false,
    );
  });
});

describe("isLoadableCommercialSeries", () => {
  it("keeps the store categories and excludes the electronics breakdown parents", () => {
    const row = (store: "electronics" | "drugstore", name: string) => ({
      store,
      code: name,
      name,
      months: [],
    });
    expect(isLoadableCommercialSeries(row("drugstore", "Others"))).toBe(true);
    expect(
      isLoadableCommercialSeries(row("electronics", "Visual home electronics")),
    ).toBe(true);
    expect(
      isLoadableCommercialSeries(row("electronics", "Information appliances")),
    ).toBe(false);
    expect(
      isLoadableCommercialSeries(
        row("electronics", "Audio visual home electronics"),
      ),
    ).toBe(false);
    expect(
      isLoadableCommercialSeries(row("electronics", "household appliances")),
    ).toBe(false);
  });
});
