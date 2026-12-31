import type { ProductDemandForecastView } from "../../../domain/entities";

const decimal = (value: number | null, empty: string) => value === null ? empty : value.toFixed(2);
const regularLabel = (forecast: ProductDemandForecastView["forecast"]) => forecast.regularDaily !== null ? forecast.regularDaily.toFixed(2) : forecast.saleWeeksUnpriced ? "売価がないため外していない" : "未算出";
export const DemandForecastPanel = ({ forecast }: { trend?: ProductDemandForecastView["trend"]; forecast: ProductDemandForecastView["forecast"] }) => <section className="mt-4"><h3 className="font-semibold">需要予測</h3><dl>{[["直近1年 日販", decimal(forecast.annualDaily, "未算出")], ["セール週除く", regularLabel(forecast)], ["トレンド補正", forecast.correction.state === "noData" ? "取得前" : forecast.correction.factor.toFixed(2)], ["補正後 日販", decimal(forecast.correctedDaily, "—")]].map(([label, value]) => <div key={label} className="flex justify-between border-b border-border py-2"><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>;
