import type { Product } from "../../../server/domain/types";
import type { RefObject } from "react";
import { formatRecentDifference } from "./recentSales";
import type {
  AmountOutlook,
  AmountOutlookPoint,
  OutlookMeasure,
  OutlookUnit,
} from "../../../server/domain/amountOutlook";
import {
  AmountOutlookChart,
  AmountOutlookPanel,
  measureLabel,
} from "./AmountOutlookPanel";

const emptyOutlook: AmountOutlook = {
  method: null,
  lastPeriod: "",
  forecastPeriods: [],
  latestActual: null,
  forecastPerMonth: 0,
  forecastTotal: 0,
  actualTotal: null,
  differenceRate: null,
};

type ProductDetail = Pick<Product, "id" | "name"> & Partial<Pick<Product, "stockByStore" | "condition" | "stock" | "recent4WeeksSales" | "previous4WeeksSales">> & {
  measure: OutlookMeasure;
  unit: OutlookUnit;
};

export type ProductDetailPanelProps = {
  product: ProductDetail;
  points: AmountOutlookPoint[];
  asOf?: string;
  outlook?: Partial<AmountOutlook>;
  forecastMethod?: string;
  source?: string;
  storeProductRoute?: (storeId: string, productId: string) => string;
  timePointEnabled?: boolean;
  headingRef?: RefObject<HTMLHeadingElement | null>;
};

export function ProductDetailPanel({
  product,
  points,
  asOf = "",
  outlook = emptyOutlook,
  forecastMethod,
  source,
  storeProductRoute,
  timePointEnabled = false,
  headingRef,
}: ProductDetailPanelProps) {
  const displayOutlook: AmountOutlook = { ...emptyOutlook, ...outlook };
  const displayPoints = points.map((point) => {
    const legacyPoint = point as AmountOutlookPoint & {
      series?: string;
      value?: number;
    };
    if (legacyPoint.series === undefined) return point;
    return {
      period: legacyPoint.period,
      actual: legacyPoint.series === "actual-before" ? legacyPoint.value ?? null : null,
      forecast: legacyPoint.series === "forecast" ? legacyPoint.value ?? null : null,
      actualAfter: legacyPoint.series === "actual-after" ? legacyPoint.value ?? null : null,
    };
  });
  const forecastPoints = displayPoints.filter((point) => point.forecast !== null);
  const hasLaterActual = displayPoints.some((point) => point.actualAfter !== null);
  return (
    <section aria-label="商品詳細" className="space-y-4">
      <h3 ref={headingRef} aria-label={timePointEnabled ? product.name : undefined} className="text-lg font-semibold">{timePointEnabled ? `商品 ${product.name}` : product.name}</h3>
      {product.stockByStore && product.stockByStore.length > 0 && (
        <div>
          <span>店舗在庫</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {product.stockByStore.map((stock) =>
              storeProductRoute ? (
                <a
                  key={stock.storeId}
                  href={storeProductRoute(stock.storeId, product.id)}
                  className="text-primary underline"
                >
                  {stock.storeName || stock.storeId} {stock.onHand}点
                </a>
              ) : (
                <span key={stock.storeId}>{stock.storeName || stock.storeId} {stock.onHand}点</span>
              ),
            )}
          </div>
        </div>
      )}
      {product.condition && <p>取引条件 {product.condition}</p>}
      {product.recent4WeeksSales !== undefined && (
        <p>直近4週販売数 {product.recent4WeeksSales ?? 0} <span className="text-sm text-muted-foreground">{formatRecentDifference(product)}</span></p>
      )}
      {asOf && !timePointEnabled ? (
        <>
          <h4 className="font-semibold">月別{measureLabel(product.measure)}</h4>
          <AmountOutlookPanel
            measure={product.measure}
            unit={product.unit}
            asOf={asOf}
            outlook={displayOutlook}
            points={displayPoints}
            timePointEnabled={false}
            showMonthlyRows
          />
          {forecastMethod && source && (
            <p className="text-xs text-muted-foreground">
              予測方法: {forecastMethod} / 出典: {source}
            </p>
          )}
        </>
      ) : asOf ? (
        <>
          <AmountOutlookPanel
            measure={product.measure}
            unit={product.unit}
            asOf={asOf}
            outlook={displayOutlook}
            points={displayPoints}
            showFootnote={!forecastMethod || !source}
          />
          {forecastMethod && source && (
            <p className="text-xs text-muted-foreground">
              予測の方法: 時点までの月次の値に需要予測（{forecastMethod}）を当てた月あたりの値。{hasLaterActual && forecastPoints.length > 0 && `予測期間は${forecastPoints[0]!.period}〜${forecastPoints.at(-1)!.period}。`}差(%)＝(実績−予測)÷予測×100。出典: {source}。
            </p>
          )}
        </>
      ) : timePointEnabled ? (
        <AmountOutlookPanel
          measure={product.measure}
          unit={product.unit}
          asOf={asOf}
          outlook={displayOutlook}
          points={displayPoints}
        />
      ) : (
        <>
          <h4 className="font-semibold">月別{measureLabel(product.measure)}</h4>
          <AmountOutlookChart points={displayPoints} timePointPeriod={displayOutlook.lastPeriod} timePointEnabled={false} />
        </>
      )}
    </section>
  );
}
