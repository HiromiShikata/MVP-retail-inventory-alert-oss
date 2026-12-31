import type { StoreProductStockView } from "../../../domain/storeProductStock";
import { departmentKeyFromLabel, departmentLabel } from "../../../domain/entities";
import { Panel } from "../../../components/ui/panel";

export function ProductInfoCards({
  data,
  storeId,
  productId,
}: {
  data?: StoreProductStockView;
  storeId?: string;
  productId?: string;
}) {
  const items = [
    ["商品名", data?.productName ?? productId ?? ""],
    ["JAN", data?.productJan ?? "—"],
    ["部門", data?.department ? departmentLabel(departmentKeyFromLabel(data.department), data.condition) : "—"],
    ["店舗名", data?.storeName ?? storeId ?? ""],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1.4fr_.8fr_.8fr_1.4fr]">
      {items.map(([label, value]) => (
        <Panel key={label} className="p-3">
          <small className="text-muted-foreground">{label}</small>
          <strong className="mt-1 block text-sm">{value}</strong>
        </Panel>
      ))}
    </div>
  );
}
