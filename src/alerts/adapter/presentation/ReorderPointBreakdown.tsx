import type { ReorderBreakdown } from "../../../server/domain/types";
import { Panel } from "../../../components/ui/panel";
export const ReorderPointBreakdown = ({ breakdown }: { breakdown: ReorderBreakdown }) => (
  <Panel>
    <h3 className="mb-3 font-semibold">発注点の内訳</h3>
    <div className="space-y-2 text-base leading-6">
      <p><span className="text-muted-foreground">有効在庫:</span> {breakdown.effectiveStock} 個（手持 {breakdown.onHand} ＋ 輸送中 {breakdown.inTransit} ＋ 発注残 {breakdown.onOrder}）</p>
      <p><span className="text-muted-foreground">予測日販:</span> {breakdown.dailyDemand === null ? "－" : `${breakdown.dailyDemand.toFixed(1)} 個`}（月ごとの販売数 ÷ 在庫がある日数の指数平滑）</p>
      <p><span className="text-muted-foreground">リードタイム:</span> {breakdown.leadTimeDays} 日（{breakdown.leadTimeSource === "observed" ? "実績の中央値" : "実績なしのため既定"}）</p>
      <p><span className="text-muted-foreground">安全在庫:</span> {breakdown.safetyStock === null ? "－" : `${breakdown.safetyStock.toFixed(1)} 個`}（欠品しない割合 {breakdown.serviceLevel * 100}%、z × √((発注間隔 ＋ リードタイム) × 日販標準偏差² ＋ 日販² × リードタイム標準偏差²)）</p>
      <p><span className="text-muted-foreground">発注点:</span> {breakdown.reorderPoint === null ? "－" : `${breakdown.reorderPoint.toFixed(1)} 個`}（予測日販 × (発注間隔 {breakdown.reviewPeriodDays} 日 ＋ リードタイム {breakdown.leadTimeDays} 日) ＋ 安全在庫）</p>
      <p><span className="text-muted-foreground">目標在庫:</span> {breakdown.targetStock === null ? "－" : `${breakdown.targetStock.toFixed(1)} 個`}（発注点 ＋ 予測日販 × 発注間隔）</p>
      <p><span className="text-muted-foreground">発注量:</span> {breakdown.orderQuantity === null ? "－" : `${breakdown.orderQuantity} 個`}（目標在庫 − 有効在庫、切り上げ）</p>
    </div>
  </Panel>
);
