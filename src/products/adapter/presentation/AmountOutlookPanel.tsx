import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type {
  AmountOutlook,
  AmountOutlookPoint,
  OutlookMeasure,
  OutlookUnit,
} from "../../../server/domain/amountOutlook";

const useChartWidth = (ref: RefObject<SVGSVGElement | null>): number | null => {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const measured = Math.round(entry?.contentRect.width ?? 0);
      if (measured > 0) setWidth(measured);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
};

export const measureLabel = (measure: OutlookMeasure): string =>
  ({
    household_spending: "支出",
    store_sales_amount: "販売額",
    sales_quantity: "販売数量",
  })[measure];

export const unitLabel = (unit: OutlookUnit): string =>
  ({ yen: "円", million_yen: "百万円", piece: "個" })[unit];

export const formatOutlookValue = (value: number | null): string =>
  value === null
    ? "−"
    : value.toLocaleString("ja-JP", { maximumFractionDigits: 1 });

export const formatDifferenceRate = (rate: number | null): string =>
  rate === null ? "−" : `${rate >= 0 ? "+" : ""}${rate.toFixed(1)}`;

export const outlookChartGeometry = (
  points: readonly AmountOutlookPoint[],
  width = 500,
  height = 200,
) => {
  const values = points
    .flatMap((point) => [point.actual, point.forecast, point.actualAfter])
    .filter((value): value is number => value !== null);
  const maximum = Math.max(...values, 0);
  const tickStepCandidates = Array.from({ length: 20 }, (_, exponent) => {
    const power = 10 ** (exponent - 6);
    return [1, 2, 5].map((multiple) => multiple * power);
  })
    .flat()
    .filter((step) => step * 2 <= maximum)
    .sort((left, right) => right - left);
  const tickStep = tickStepCandidates[0] ?? 1;
  const tickMaximum = Math.max(tickStep, Math.floor(maximum / tickStep) * tickStep);
  const axisMaximum = Math.max(maximum, 1);
  const plotLeft = 58;
  const plotRight = width - 20;
  const x = (index: number) =>
    plotLeft + (index / Math.max(points.length - 1, 1)) * (plotRight - plotLeft);
  const y = (value: number) => height - 40 - (value / axisMaximum) * (height - 60);
  const firstYear = Number(points[0]?.period.slice(0, 4) ?? 0);
  const lastYear = Number(points.at(-1)?.period.slice(0, 4) ?? firstYear);
  const yearTicks = Array.from(
    { length: Math.floor((lastYear - firstYear) / 2) + 1 },
    (_, index) => firstYear + index * 2,
  );
  const valueTicks = Array.from(
    { length: Math.floor(tickMaximum / tickStep) + 1 },
    (_, index) => index * tickStep,
  );
  const line = (pick: (point: AmountOutlookPoint) => number | null) =>
    points
      .map((point, index) => ({ value: pick(point), index }))
      .filter(
        (item): item is { value: number; index: number } => item.value !== null,
      )
      .map((item) => `${x(item.index)},${y(item.value)}`)
      .join(" ");
  return { line, x, y, yearTicks, valueTicks, plotLeft, plotRight };
};

export function AmountOutlookChart({
  points,
  timePointPeriod,
  timePointEnabled = true,
}: {
  points: readonly AmountOutlookPoint[];
  timePointPeriod: string;
  timePointEnabled?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const measuredWidth = useChartWidth(svgRef);
  const chartWidth = timePointEnabled ? (measuredWidth ?? 500) : 500;
  const chartHeight =
    timePointEnabled && measuredWidth !== null ? (measuredWidth < 640 ? 230 : 340) : 200;
  const { line, x, y, yearTicks, valueTicks, plotLeft, plotRight } =
    outlookChartGeometry(points, chartWidth, chartHeight);
  const timeIndex = points.findIndex(
    (point) => point.period === timePointPeriod,
  );
  const timePointLabel = `時点 ${timePointPeriod}`;
  const timePointLabelWidth = timePointLabel.length * 7;
  const timePointX = timeIndex >= 0 ? x(timeIndex) : 0;
  const timePointHasRoomBefore = timePointX - 4 - timePointLabelWidth >= 0;
  const timePointLabelX = timePointHasRoomBefore
    ? timePointX - 4
    : Math.min(timePointX + 4, chartWidth - timePointLabelWidth);
  const legacyValues = points
    .flatMap((point) => [point.actual, point.forecast, point.actualAfter])
    .filter((value): value is number => value !== null);
  const legacyMaximum = Math.max(...legacyValues, 1);
  const legacyX = (index: number) =>
    (index / Math.max(points.length - 1, 1)) * 480;
  const legacyY = (value: number) => 160 - (value / legacyMaximum) * 140;
  const legacyLine = (pick: (point: AmountOutlookPoint) => number | null) =>
    points
      .map((point, index) => ({ value: pick(point), index }))
      .filter(
        (item): item is { value: number; index: number } => item.value !== null,
      )
      .map((item) => `${legacyX(item.index)},${legacyY(item.value)}`)
      .join(" ");
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${chartWidth} ${chartHeight}`}
      className={timePointEnabled ? "h-auto w-full" : "h-56 w-full"}
      role="img"
      aria-label="予測と実績の推移"
    >
      {!timePointEnabled && <>
        <line x1="0" y1="160" x2="480" y2="160" stroke="var(--foreground)" />
        <line x1="0" y1="20" x2="0" y2="160" stroke="var(--foreground)" />
      </>}
      {timeIndex >= 0 && (
        <>
          <line
            x1={timePointEnabled ? x(timeIndex) : legacyX(timeIndex)}
            y1="20"
            x2={timePointEnabled ? x(timeIndex) : legacyX(timeIndex)}
            y2={timePointEnabled ? chartHeight - 40 : 160}
            stroke="var(--foreground)"
            strokeDasharray="4 4"
            aria-label="時点"
          />
        </>
      )}
      <polyline
        points={timePointEnabled ? line((point) => point.actual) : legacyLine((point) => point.actual)}
        fill="none"
        stroke="#000000"
        strokeWidth="2"
        aria-label="実績（時点まで）"
      />
      <polyline
        points={timePointEnabled ? line((point) => point.forecast) : legacyLine((point) => point.forecast)}
        fill="none"
        stroke="#0070c0"
        strokeWidth="3"
        strokeDasharray="6 4"
        aria-label="当時の予測"
      />
      <polyline
        points={timePointEnabled ? line((point) => point.actualAfter) : legacyLine((point) => point.actualAfter)}
        fill="none"
        stroke="#ed7d31"
        strokeWidth="3"
        aria-label="実績（その後）"
      />
      {timePointEnabled && valueTicks.map((value) => (
        <g key={value}>
          <line
            x1={plotLeft}
            y1={y(value)}
            x2={plotRight}
            y2={y(value)}
            stroke="#d9d9d9"
            aria-label="y-gridline"
          />
          <text
            x={plotLeft - 8}
            y={y(value) + 5}
            fill="var(--foreground)"
            fontSize="14"
            textAnchor="end"
          >
            {formatOutlookValue(value)}
          </text>
        </g>
      ))}
      {!timePointEnabled && <>
        <text x="6" y="16" fill="var(--foreground)" fontSize="14">{formatOutlookValue(legacyMaximum)}</text>
        <text x="6" y="154" fill="var(--foreground)" fontSize="14">0</text>
        {points.length > 0 && <text x="0" y="190" fill="var(--foreground)" fontSize="14">{points[0]!.period}</text>}
        {points.length > 0 && <text x="480" y="190" fill="var(--foreground)" fontSize="14" textAnchor="end">{points.at(-1)!.period}</text>}
      </>}
      {timePointEnabled && yearTicks.map((year) => {
        const index = points.findIndex((point) => point.period.startsWith(`${year}-`));
        return index < 0 ? null : (
          <text key={year} x={Math.min(Math.max(x(index), 24), chartWidth - 44)} y={chartHeight - 10} fill="var(--foreground)" fontSize="14" textAnchor="middle">
            {year}
          </text>
        );
      })}
      {timePointEnabled && timeIndex >= 0 && (
        <text
          x={timePointLabelX}
          y="14"
          fill="var(--foreground)"
          fontSize="12"
          textAnchor={timePointHasRoomBefore ? "end" : "start"}
        >
          {timePointLabel}
        </text>
      )}
    </svg>
  );
}

export function AmountOutlookTable({
  outlook,
  unit,
  points = [],
  showMonthlyRows = false,
  timePointEnabled = true,
}: {
  outlook: AmountOutlook;
  unit: OutlookUnit;
  points?: readonly AmountOutlookPoint[];
  showMonthlyRows?: boolean;
  timePointEnabled?: boolean;
}) {
  const legacy = timePointEnabled === false;
  const monthlyRows = legacy && showMonthlyRows ? outlook.forecastPeriods.map((period) => ({
    period,
    forecast:
      outlook.forecastPerMonth ??
      (outlook.forecastTotal ?? 0) / Math.max(outlook.forecastPeriods.length, 1),
    actual: points.find((point) => point.period === period)?.actualAfter ?? null,
  })) : [];
  return (
    <table className={legacy ? "w-full text-sm" : "w-full min-w-0 table-fixed text-xs sm:text-sm"}>
      <thead>
        <tr className="border-b border-border text-left">
          <th className={legacy ? "py-2" : "whitespace-nowrap px-1 py-2"}>期間</th>
          <th className={legacy ? "py-2 text-right" : "whitespace-nowrap px-1 py-2 text-right"}>予測（{unitLabel(unit)}）</th>
          <th className={legacy ? "py-2 text-right" : "whitespace-nowrap px-1 py-2 text-right"}>実績（{unitLabel(unit)}）</th>
          <th className={legacy ? "py-2 text-right" : "whitespace-nowrap px-1 py-2 text-right"}>差(%)</th>
        </tr>
      </thead>
      <tbody>
        {monthlyRows.length > 0 ? monthlyRows.map((row) => (
          <tr key={row.period}>
            <td className="py-2">{row.period}</td>
            <td className="py-2 text-right">{formatOutlookValue(row.forecast)}</td>
            <td className="py-2 text-right">{formatOutlookValue(row.actual)}</td>
            <td className="py-2 text-right">
              {formatDifferenceRate(
                row.actual === null || row.forecast === 0
                  ? null
                  : ((row.actual - row.forecast) / row.forecast) * 100,
              )}
            </td>
          </tr>
        )) : <tr>
          <td className={legacy ? "py-2" : "whitespace-nowrap px-1 py-2"}>{legacy ? `${outlook.forecastPeriods[0] ?? ""}〜${outlook.forecastPeriods.at(-1) ?? ""}` : summaryPeriod(outlook)}</td>
          <td className={legacy ? "py-2 text-right" : "whitespace-nowrap px-1 py-2 text-right"}>{formatOutlookValue(outlook.forecastTotal)}</td>
          <td className={legacy ? "py-2 text-right" : "whitespace-nowrap px-1 py-2 text-right"}>{formatOutlookValue(outlook.actualTotal)}</td>
          <td className={legacy ? "py-2 text-right" : "whitespace-nowrap px-1 py-2 text-right"}>{formatDifferenceRate(outlook.differenceRate)}</td>
        </tr>}
      </tbody>
    </table>
  );
}

const summaryPeriod = (outlook: AmountOutlook): string => {
  const first = outlook.forecastPeriods[0] ?? "";
  const last = outlook.forecastPeriods.at(-1) ?? "";
  return `${first}〜${last.slice(0, 4) === first.slice(0, 4) ? last.slice(5) : last}`;
};

export type AmountOutlookPanelProps = {
  measure: OutlookMeasure;
  unit: OutlookUnit;
  asOf: string;
  outlook: AmountOutlook;
  points: AmountOutlookPoint[];
  showMonthlyRows?: boolean;
  timePointEnabled?: boolean;
  showFootnote?: boolean;
};

export function AmountOutlookPanel({
  measure,
  unit,
  asOf,
  outlook,
  points,
  timePointEnabled = true,
  showFootnote = true,
  showMonthlyRows = false,
}: AmountOutlookPanelProps) {
  const firstPeriod = points[0]?.period ?? asOf.slice(0, 7);
  const lastPeriod = points.at(-1)?.period ?? asOf.slice(0, 7);
  return (
    <section aria-label="予測と実績" className="space-y-3">
      <h4 className="font-semibold">
        {timePointEnabled ? measure === "store_sales_amount" ? <>
          <span>{`月別${measureLabel(measure)}`}</span>
          <span>{`（${unitLabel(unit)}） ${firstPeriod}〜${lastPeriod}`}</span>
        </> : <>
          <span className="sr-only">月別{measureLabel(measure)}</span>
          <span>{`月別${measureLabel(measure)}（${unitLabel(unit)}） ${firstPeriod}〜${lastPeriod}`}</span>
        </> : `${asOf.slice(0, 7)} 時点`}
      </h4>
      <div className={timePointEnabled ? "flex flex-wrap gap-x-2 gap-y-1 text-xs" : "flex flex-wrap gap-3 text-xs"} aria-label="凡例">
        <span className="inline-flex items-center gap-1">
          <svg aria-hidden="true" viewBox="0 0 24 4" className={timePointEnabled ? "h-1 w-4" : "h-1 w-6"}>
            <line x1="0" y1="2" x2="24" y2="2" stroke="#000000" />
          </svg>
          <span>実績（時点まで）</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <svg aria-hidden="true" viewBox="0 0 24 4" className={timePointEnabled ? "h-1 w-4" : "h-1 w-6"}>
            <line
              x1="0"
              y1="2"
              x2="24"
              y2="2"
              stroke="#0070c0"
              strokeDasharray="6 4"
            />
          </svg>
          <span>当時の予測</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <svg aria-hidden="true" viewBox="0 0 24 4" className={timePointEnabled ? "h-1 w-4" : "h-1 w-6"}>
            <line x1="0" y1="2" x2="24" y2="2" stroke="#ed7d31" />
          </svg>
          <span>実績（その後）</span>
        </span>
      </div>
      <AmountOutlookChart
        points={points}
        timePointPeriod={outlook.lastPeriod || asOf.slice(0, 7)}
        timePointEnabled={timePointEnabled}
      />
      {points.length > 0 && (timePointEnabled ? (
        <AmountOutlookTable outlook={outlook} unit={unit} timePointEnabled />
      ) : (
        <AmountOutlookTable
          outlook={outlook}
          unit={unit}
          points={points}
          showMonthlyRows={showMonthlyRows}
          timePointEnabled={false}
        />
      ))}
      {showFootnote && <p className="text-xs text-muted-foreground">
        予測＝時点までの月次の値に需要予測（
        {outlook.method?.toUpperCase() ?? "−"}）を当てた月あたりの値を次の
        3 か月に出す。差(%)＝(実績−予測)÷予測×100
      </p>}
    </section>
  );
}

export default AmountOutlookPanel;
