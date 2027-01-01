import { Page } from "../../../components/ui/page";
import { Panel } from "../../../components/ui/panel";
import { yen } from "../../../components/ui/screen";
import type { Product } from "../../../server/domain/types";
import { buildStoreProductRoute } from "../../../domain/route";
import { NetTrendPanel } from "./NetTrendPanel";
import type { NetTrendPanelState } from "./NetTrendPanel";
import { AmountOutlookPanel, formatDifferenceRate, formatOutlookValue, unitLabel } from "./AmountOutlookPanel";
import type { AmountOutlookRow } from "../../../server/usecases/amountOutlook";
import type { ProductAmountOutlookState } from "../repository/useAmountOutlook";
import { OutlookTable, type OutlookTableRow } from "./OutlookTable";
import { ProductDetailPanel } from "./ProductDetailPanel";
import { formatRecentDifference } from "./recentSales";
import { GoogleTrendPanel } from "./GoogleTrendPanel";
import { RecentSalesBars } from "./RecentSalesBars";
import { DemandForecastPanel } from "./DemandForecastPanel";
import type { DemandForecastState } from "../repository/useDemandForecast";
import type { ProductDemandForecastView } from "../../../domain/entities";
import { useRef } from "react";

const productListColumns =
  "md:grid-cols-[minmax(99px,120px)_minmax(72px,120px)_minmax(45px,80px)_minmax(35px,70px)_minmax(60px,100px)_minmax(45px,70px)_minmax(70px,130px)_minmax(75px,130px)_minmax(75px,130px)_minmax(35px,80px)] legacy-grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,100px)_minmax(0,70px)_minmax(0,120px)_minmax(0,100px)_minmax(0,130px)_minmax(0,130px)_minmax(0,130px)_minmax(0,80px)] xl:grid-cols-[minmax(0,1fr)_120px_84px_52px_96px_56px_70px_76px_92px_52px]";
const compactProductListColumns =
  "md:grid-cols-[minmax(0,1.8fr)_minmax(120px,1fr)_70px_60px_70px_100px_100px_100px_40px]";
const mobileColumnLabel = "block text-xs font-medium md:hidden";
export const conditionLabel = (condition: string | null) =>
  condition === null ? "" : ({ new: "新品", used: "中古" })[condition] ?? condition;
const Chart = ({
  stock,
  sales,
  months,
}: {
  stock: number;
  sales: number[];
  months: string[];
}) => {
  const max = Math.max(...sales, stock, 1);
  const points = (values: number[]) =>
    values
      .map(
        (value, index) =>
          `${(index / Math.max(values.length - 1, 1)) * 480},${160 - (value / max) * 140}`,
      )
      .join(" ");
  return (
    <div className="space-y-3">
      <div className="relative h-56 border-b border-l border-border p-3">
        <svg
          viewBox="0 0 500 210"
          className="h-full w-full"
          role="img"
          aria-label="販売数と在庫数"
        >
          <g aria-label="x-axis">
            <line
              x1="0"
              y1="160"
              x2="480"
              y2="160"
              stroke="var(--foreground)"
            />
            <line x1="0" y1="20" x2="0" y2="160" stroke="var(--foreground)" />
          </g>
          <polyline
            points={points(sales)}
            fill="none"
            stroke="var(--chart-1)"
            strokeWidth="3"
          />
          <polyline
            points={points(sales.map(() => stock))}
            fill="none"
            stroke="var(--chart-2)"
            strokeWidth="3"
          />
          <text
            x="474"
            y={160 - (stock / max) * 140 - 6}
            fill="var(--foreground)"
            fontSize="16"
            textAnchor="end"
            aria-label="stock-value"
          >
            {stock}
          </text>
          <text
            x="6"
            y="16"
            fill="var(--foreground)"
            fontSize="16"
            aria-label="axis-max"
          >
            {max}
          </text>
          <text
            x="6"
            y="154"
            fill="var(--foreground)"
            fontSize="16"
            aria-label="axis-zero"
          >
            0
          </text>
          {months.map((month, index) =>
            [0, 4, 8, 11].includes(index) ? (
              <text
                key={month}
                x={(index / Math.max(months.length - 1, 1)) * 480}
                y="196"
                fill="var(--foreground)"
                fontSize="16"
                textAnchor={
                  index === 0 ? "start" : index === 11 ? "end" : "middle"
                }
                aria-label="x-tick"
              >
                {month}
              </text>
            ) : null,
          )}
        </svg>
      </div>
      <div className="flex gap-4 text-sm">
        <span className="inline-flex items-center gap-1">
          販売数{" "}
          <svg width="24" height="8">
            <line
              x1="0"
              y1="4"
              x2="24"
              y2="4"
              stroke="var(--chart-1)"
              strokeWidth="3"
            />
          </svg>
        </span>
        <span className="inline-flex items-center gap-1">
          在庫数{" "}
          <svg width="24" height="8">
            <line
              x1="0"
              y1="4"
              x2="24"
              y2="4"
              stroke="var(--chart-2)"
              strokeWidth="3"
            />
          </svg>
        </span>
      </div>
    </div>
  );
};
const WeeklySalesChart = ({
  weeklySales,
  weeklySalesStartDates,
}: {
  weeklySales: number[];
  weeklySalesStartDates?: string[];
}) => {
  const max = Math.max(...weeklySales, 1);
  return (
    <svg
      viewBox="0 0 540 200"
      className="h-48 w-full"
      role="img"
      aria-label="直近12週の販売数"
    >
      {weeklySales.map((value, index) => (
        <rect
          key={index}
          x={index * 40 + 40}
          y={160 - (value / max) * 140}
          width="30"
          height={(value / max) * 140}
          fill="var(--chart-1)"
          aria-label={`販売数 ${value}`}
        />
      ))}
      {weeklySales.map((value, index) => (
        <text
          key={`value-${index}`}
          x={index * 40 + 55}
          y={156 - (value / max) * 140}
          fill="var(--foreground)"
          fontSize="12"
          textAnchor="middle"
          aria-label="week-value"
        >
          {value}
        </text>
      ))}
      <text x="0" y="20" fill="var(--foreground)" fontSize="12" aria-label="axis-max">
        {max}
      </text>
      <text x="0" y="160" fill="var(--foreground)" fontSize="12" aria-label="axis-zero">
        0
      </text>
      {(weeklySalesStartDates ?? []).map((date, index) => (
        <text
          key={date}
          x={index * 40 + 55}
          y="194"
          fill="var(--foreground)"
          fontSize="12"
          textAnchor="middle"
          aria-label="x-tick"
        >
          {`${date.slice(5, 7)}/${date.slice(8, 10)}`}
        </text>
      ))}
    </svg>
  );
};
export type ProductsPresentationProps = {
  rows: Product[];
  selected?: Product;
  onSelect: (product: Product) => void;
  netTrendState?: NetTrendPanelState;
  canEditNetTrendTerm?: boolean;
  onSaveNetTrendTerm?: (term: string | null) => void;
  outlookByProductId?: Record<string, AmountOutlookRow>;
  selectedOutlook?: ProductAmountOutlookState;
  asOf?: string | null;
  demandForecast?: DemandForecastState | ProductDemandForecastView;
  timePointEnabled?: boolean;
};
const forecastView = (state: ProductsPresentationProps["demandForecast"]) => {
  if (!state || !("status" in state)) return state;
  return state.status === "loaded" ? state.view : undefined;
};
export function ProductsPresentation({
  rows,
  selected,
  onSelect,
  netTrendState,
  demandForecast,
  canEditNetTrendTerm = false,
  onSaveNetTrendTerm = () => {},
  outlookByProductId = {},
  selectedOutlook = { status: "none" },
  asOf = null,
  timePointEnabled = false,
}: ProductsPresentationProps) {
  const selectedDetailHeading = useRef<HTMLHeadingElement>(null);
  const selectedAsOfDetail = useRef<HTMLDivElement>(null);
  const scrollToSelectedDetail = (target: HTMLElement | null) => {
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const outOfView = rect.top < 0 || rect.top > window.innerHeight;
    if (window.innerWidth < 1280 || outOfView) {
      target.scrollIntoView({ block: "start" });
    }
  };
  const selectProduct = (product: Product) => {
    onSelect(product);
    requestAnimationFrame(() =>
      scrollToSelectedDetail(
        asOf ? selectedAsOfDetail.current : selectedDetailHeading.current,
      ),
    );
  };
  const view = forecastView(demandForecast);
  const forecastStatus = demandForecast && "status" in demandForecast ? demandForecast.status === "loaded" ? "loaded" : demandForecast.status : "loaded";
  const displayDemandForecast = view ?? {
    trend: { state: "noTerm" as const },
    forecast: { annualDaily: null, regularDaily: null, correction: { state: "noData" as const }, correctedDaily: null },
  };
  const recentWeeklySales = selected?.recentWeeklySales ?? selected?.weeklySales;
  const listColumns = demandForecast ? productListColumns : compactProductListColumns;
  const cellClass = (forecastClass: string, currentClass: string) => (demandForecast ? forecastClass : currentClass);
  const outlookTableRows: OutlookTableRow[] = rows.map((product) => {
    const outlookRow = outlookByProductId[product.id];
    const timePointProduct = product as Product & Partial<OutlookTableRow>;
    if (outlookRow) {
      const forecastPeriods = outlookRow.outlook.forecastPeriods;
      return {
        id: product.id,
        name: product.name,
        measure: outlookRow.measure,
        unit: outlookRow.unit,
        forecastPeriod: `${forecastPeriods[0] ?? ""}〜${forecastPeriods.at(-1) ?? ""}`,
        actualPeriod: `${forecastPeriods[0] ?? ""}〜${forecastPeriods.at(-1) ?? ""}`,
        forecast: outlookRow.outlook.forecastTotal,
        actual: outlookRow.outlook.actualTotal,
        asOfActual: outlookRow.outlook.latestActual,
      };
    }
    return {
      id: product.id,
      name: product.name,
      measure: timePointProduct.measure ?? "household_spending",
      unit: timePointProduct.unit ?? "yen",
      forecastPeriod: timePointProduct.forecastPeriod ?? "",
      actualPeriod: timePointProduct.actualPeriod ?? "",
      forecast: timePointProduct.forecast ?? 0,
      actual: timePointProduct.actual ?? null,
      asOfActual: timePointProduct.asOfActual ?? null,
    };
  });
  return (
    <Page title="商品​">
      {asOf && !selected ? (
        <Panel>
          <OutlookTable
            rows={outlookTableRows}
            asOf={asOf}
            onSelect={(row) => {
              const product = rows.find((item) => item.id === row.id);
              if (product) selectProduct(product);
            }}
          />
        </Panel>
      ) : asOf ? (
        <div ref={selectedAsOfDetail}>
          {selected && (
            <Panel>
              {(() => {
                const selectedProduct = selected as Product & Partial<OutlookTableRow>;
                const selectedOutlookRow = outlookByProductId[selected.id];
                const measure = selectedOutlookRow?.measure ?? selectedProduct.measure ?? "household_spending";
                const unit = selectedOutlookRow?.unit ?? selectedProduct.unit ?? "yen";
                const forecastMethod =
                  selectedOutlook.status === "loaded"
                    ? selectedOutlook.view.outlook.method?.toUpperCase() ?? "−"
                    : "−";
                return (
              <ProductDetailPanel
                product={{
                  ...selected,
                  condition: conditionLabel(selected.condition),
                  measure,
                  unit,
                }}
                asOf={
                  selectedOutlook.status === "loaded"
                    ? selectedOutlook.view.asOf
                    : asOf
                }
                outlook={
                  selectedOutlook.status === "loaded"
                    ? selectedOutlook.view.outlook
                    : undefined
                }
                timePointEnabled={timePointEnabled}
                forecastMethod={forecastMethod}
                source={
                  measure === "store_sales_amount"
                    ? "経済産業省 商業動態統計"
                    : "総務省 家計調査"
                }
                points={
                  selectedOutlook.status === "loaded"
                    ? selectedOutlook.view.points
                    : []
                }
                storeProductRoute={buildStoreProductRoute}
              />
                );
              })()}
            </Panel>
          )}
        </div>
      ) : (
      <div className={timePointEnabled ? "flex flex-col gap-4" : "grid gap-4 xl:grid-cols-[minmax(0,2.4fr)_minmax(320px,1fr)]"}>
        <Panel className={timePointEnabled ? "order-2 max-xl:[overflow-anchor:none] xl:order-1" : "max-xl:[overflow-anchor:none]"}>
          <div className="overflow-x-auto">
            <div className={demandForecast ? `overflow-hidden ${timePointEnabled ? "w-max min-w-full md:min-w-[75rem] xl:w-full xl:min-w-0" : "md:min-w-[75rem]"}` : timePointEnabled ? undefined : "md:min-w-[75rem]"}>
              <div className={`hidden ${listColumns} gap-3 border-b border-border pb-3 text-sm font-medium md:grid`}>
                <span>商品</span>
                <span>JAN・店舗内コード</span>
                <span>売価</span>
                <span>在庫</span>
                {demandForecast && <span>直近4週販売数</span>}
                <span>取引条件</span>
                <span>直近の実績</span>
                <span>予測（次の3か月）</span>
                <span>その後の実績（3か月）</span>
                <span>差(%)</span>
              </div>
              {rows.map((product) => (
                <button
                  key={product.id}
                  onClick={() => selectProduct(product)}
                  className={`grid w-full ${timePointEnabled && demandForecast ? "gap-3" : "gap-2"} border-b border-border py-3 text-left ${listColumns}`}
                >
                  <span className={demandForecast ? "min-w-0 break-words font-medium" : timePointEnabled ? "min-w-0 overflow-hidden break-words font-medium md:truncate md:whitespace-nowrap" : "min-w-0 break-words font-medium"}>
                    {demandForecast && <span className="hidden">{product.id}</span>}
                    <span className={mobileColumnLabel}>商品</span>
                    {product.name}
                    {product.stockByStore?.map((stock) => (
                      <a
                        key={stock.storeId}
                        href={buildStoreProductRoute(stock.storeId, product.id)}
                        className={timePointEnabled ? "block w-full min-w-0 max-w-full break-words text-primary underline" : "ml-2 inline-block break-words text-primary underline"}
                      >
                        {stock.storeName || stock.storeId} {stock.onHand}点
                      </a>
                    ))}
                  </span>
                  <span className={demandForecast ? "min-w-0 whitespace-nowrap" : timePointEnabled ? "min-w-0 break-words whitespace-nowrap" : "min-w-[8rem] whitespace-nowrap"}>
                    <span className={mobileColumnLabel}>JAN・店舗内コード</span>
                    {product.jan}
                    <br />
                    {product.code}
                  </span>
                  <span className={cellClass("min-w-0", timePointEnabled ? "min-w-0 text-right" : "min-w-[100px]")}><span className={mobileColumnLabel}>売価</span>{yen(product.price)}</span>
                  <span className={cellClass("min-w-0", timePointEnabled ? "min-w-0 text-right" : "min-w-[70px]")}><span className={mobileColumnLabel}>在庫</span>{product.stock ?? 0}</span>
                  {demandForecast && (
                  <span className="min-w-0"><span className={mobileColumnLabel}>直近4週販売数</span>{product.recent4WeeksSales ?? 0} <span className="text-sm text-muted-foreground">{formatRecentDifference(product)}</span></span>
                  )}
                  <span className={cellClass("min-w-0", timePointEnabled ? "min-w-0" : "min-w-[100px]")}>
                    <span className={mobileColumnLabel}>取引条件</span>
                    {conditionLabel(product.condition)}
                  </span>
                  <span className={cellClass("min-w-0", timePointEnabled ? "min-w-0 break-words text-right" : "min-w-[130px]")}>
                    <span className={mobileColumnLabel}>直近の実績</span>
                    {outlookByProductId[product.id] ? `${formatOutlookValue(outlookByProductId[product.id]!.outlook.latestActual)}${unitLabel(outlookByProductId[product.id]!.unit)}` : "−"}
                  </span>
                  <span className={cellClass("min-w-0", timePointEnabled ? "min-w-0 break-words text-right" : "min-w-[130px]")}>
                    <span className={mobileColumnLabel}>予測（次の3か月）</span>
                    {outlookByProductId[product.id] ? `${formatOutlookValue(outlookByProductId[product.id]!.outlook.forecastTotal)}${unitLabel(outlookByProductId[product.id]!.unit)}` : "−"}
                  </span>
                  <span className={cellClass("min-w-0", timePointEnabled ? "min-w-0 break-words text-right" : "min-w-[130px]")}>
                    <span className={mobileColumnLabel}>その後の実績（3か月）</span>
                    {outlookByProductId[product.id]?.outlook.actualTotal !== undefined && outlookByProductId[product.id]?.outlook.actualTotal !== null ? `${formatOutlookValue(outlookByProductId[product.id]!.outlook.actualTotal)}${unitLabel(outlookByProductId[product.id]!.unit)}` : "−"}
                  </span>
                  <span className={cellClass("min-w-0", timePointEnabled ? "min-w-0 break-words text-right" : "min-w-[80px]")}>
                    <span className={mobileColumnLabel}>差(%)</span>
                    {formatDifferenceRate(outlookByProductId[product.id]?.outlook.differenceRate ?? null)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </Panel>
        <Panel className={timePointEnabled ? "order-1 xl:order-2" : "order-first xl:order-none"}>
          {selected && (
            timePointEnabled ? (
              <ProductDetailPanel
                product={{
                  ...selected,
                  condition: conditionLabel(selected.condition),
                  measure: outlookByProductId[selected.id]?.measure ?? (selected as Product & Partial<OutlookTableRow>).measure ?? "household_spending",
                  unit: outlookByProductId[selected.id]?.unit ?? (selected as Product & Partial<OutlookTableRow>).unit ?? "yen",
                }}
                points={selectedOutlook.status === "loaded" ? selectedOutlook.view.points : []}
                outlook={selectedOutlook.status === "loaded" ? selectedOutlook.view.outlook : undefined}
                storeProductRoute={buildStoreProductRoute}
                timePointEnabled
                headingRef={selectedDetailHeading}
              />
            ) : (
            <>
              <h3
                ref={selectedDetailHeading}
                className="mb-4 text-lg font-semibold"
              >
                {selected.name}
              </h3>
              <div className="mb-4">
                <span>店舗在庫</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {selected.stockByStore?.map((stock) => (
                    <a
                      key={stock.storeId}
                      href={buildStoreProductRoute(stock.storeId, selected.id)}
                      className="text-primary underline"
                    >
                      {stock.storeName || stock.storeId} {stock.onHand}点
                    </a>
                  ))}
                </div>
              </div>
              <p className="mb-4">
                取引条件 {conditionLabel(selected.condition)}
              </p>
              {selectedOutlook.status === "loaded" && (
                <div className="mb-6">
                  <AmountOutlookPanel measure={selectedOutlook.view.measure} unit={selectedOutlook.view.unit} asOf={selectedOutlook.view.asOf} outlook={selectedOutlook.view.outlook} points={selectedOutlook.view.points} />
                </div>

              )}
            </>
            )
          )}
          {selected && (
            <>
              <Chart
                stock={selected.stock ?? 0}
                sales={selected.monthlySales ?? []}
                months={selected.salesMonths ?? []}
              />
              {selected.weeklySales?.length === 12 && (
                <WeeklySalesChart
                  weeklySales={selected.weeklySales}
                  weeklySalesStartDates={selected.weeklySalesStartDates}
                />
              )}
              {demandForecast && (
                <>
                  <GoogleTrendPanel trend={displayDemandForecast.trend} status={forecastStatus} />
                  {recentWeeklySales?.length === 12 && <RecentSalesBars recentWeeklySales={recentWeeklySales} />}
                  <DemandForecastPanel trend={displayDemandForecast.trend} forecast={displayDemandForecast.forecast} status={forecastStatus} />
                </>
              )}
              {netTrendState && (
                <NetTrendPanel
                  state={netTrendState}
                  canEditTerm={canEditNetTrendTerm}
                  onSaveTerm={onSaveNetTrendTerm}
                />
              )}
            </>
          )}
        </Panel>
      </div>
      )}
    </Page>
  );
}
export default ProductsPresentation;
