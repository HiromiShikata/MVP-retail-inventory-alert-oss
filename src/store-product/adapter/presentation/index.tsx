import { Page } from "../../../components/ui/page";
import { Panel } from "../../../components/ui/panel";
import type { StoreProductStockView } from "../../../domain/storeProductStock";
import { buildStoreProductRoute } from "../../../domain/route";
import { ProductInfoCards } from "./ProductInfoCards";
import { StoreProductMetrics } from "./StoreProductMetrics";
import { LeadTimeCard } from "./LeadTimeCard";
import { StockJudgementBar } from "./StockJudgementBar";
import { AgeBucketBar } from "./AgeBucketBar";
import { ReceiptLotTable } from "./ReceiptLotTable";

export type StoreProductPresentationProps = {
  data?: StoreProductStockView;
  storeId: string;
  productId: string;
  error?: boolean;
};

export function StoreProductPresentation({
  data,
  storeId,
  productId,
  error = false,
}: StoreProductPresentationProps) {
  const storeRoute = buildStoreProductRoute(storeId, productId).replace(
    `/products/${encodeURIComponent(productId)}`,
    "",
  );
  return (
    <Page title="店舗の商品在庫">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <a className="text-sm text-primary underline" href={storeRoute}>
            ← 店舗
          </a>
          <span className="text-sm text-muted-foreground">
            {data?.storeName ?? storeId}
          </span>
          <span className="text-sm text-muted-foreground">
            {data?.productName ?? productId}
          </span>
        </div>
        <ProductInfoCards data={data} storeId={storeId} productId={productId} />
        {data ? (
          <>
            <StoreProductMetrics stock={data.stock} />
            <div className="grid gap-3 lg:grid-cols-2">
              <LeadTimeCard stock={data.stock} />
              <StockJudgementBar stock={data.stock} />
            </div>
            <AgeBucketBar stock={data.stock} />
            <ReceiptLotTable stock={data.stock} />
          </>
        ) : (
          <Panel>
            <span role={error ? "alert" : "status"}>
              {error ? "通信に失敗しました" : "読み込み中"}
            </span>
          </Panel>
        )}
      </div>
    </Page>
  );
}
export default StoreProductPresentation;
