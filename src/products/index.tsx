import { useEffect, useState } from "react";
import { useProducts } from "./adapter/repository/useProducts";
import { useNetTrend } from "./adapter/repository/useNetTrend";
import {
  useAmountOutlookRows,
  useProductAmountOutlook,
} from "./adapter/repository/useAmountOutlook";
import { useDemandForecast } from "./adapter/repository/useDemandForecast";
import { api } from "../api/client";
import { selectedAsOfForApi } from "../api/timePoint";
import ProductsPresentation from "./adapter/presentation";
import { hashWithProductId, productIdFromHash, selectProduct } from "./selectProduct";
export default function Products({ storeId = "", timePointEnabled = false, demandForecastEnabled = false }: { storeId?: string; timePointEnabled?: boolean; demandForecastEnabled?: boolean }) {
  const { rows: allRows } = useProducts();
  const outlookRows = useAmountOutlookRows();
  const rows = storeId
    ? allRows.filter((product) =>
        product.stockByStore?.some((stock) => stock.storeId === storeId),
      )
    : allRows;
  const [selectedProductId, setSelectedProductId] = useState<string | null>(() =>
    timePointEnabled ? productIdFromHash(location.hash) : null,
  );
  const [canEditNetTrendTerm, setCanEditNetTrendTerm] = useState(false);
  const [savedNetTrendTerm, setSavedNetTrendTerm] = useState<string | null>();
  const asOf = selectedAsOfForApi();
  const explicitProduct = rows.find((product) => product.id === selectedProductId);
  const current = asOf ? explicitProduct : selectProduct(rows, selectedProductId);
  const trend = useNetTrend(current?.id ?? null, savedNetTrendTerm);
  const selectedOutlook = useProductAmountOutlook(current?.id ?? null);
  const demandForecast = useDemandForecast(current?.id ?? null);
  const outlookByProductId = Object.fromEntries(
    outlookRows.map((row) => [row.productId, row]),
  );
  useEffect(() => {
    if (!timePointEnabled) return;
    const syncSelectionWithHash = () =>
      setSelectedProductId(productIdFromHash(location.hash));
    addEventListener("hashchange", syncSelectionWithHash);
    return () => removeEventListener("hashchange", syncSelectionWithHash);
  }, [timePointEnabled]);
  useEffect(() => {
    api
      .me()
      .then((user) =>
        setCanEditNetTrendTerm(
          user.permissions?.includes("data-import") ?? false,
        ),
      )
      .catch(() => setCanEditNetTrendTerm(false));
  }, []);
  return (
    <ProductsPresentation
      rows={rows}
      selected={current}
      onSelect={(product) => {
        setSelectedProductId(product.id);
        if (timePointEnabled)
          history.replaceState(null, "", hashWithProductId(location.hash, product.id));
      }}
      netTrendState={trend}
      demandForecast={demandForecastEnabled ? demandForecast : undefined}
      canEditNetTrendTerm={canEditNetTrendTerm}
      onSaveNetTrendTerm={(term) => {
        if (current)
          void api
            .updateNetTrendTerm(current.id, term)
            .then((product) =>
              setSavedNetTrendTerm(product.netTrendTerm ?? null),
            );
      }}
      outlookByProductId={outlookByProductId}
      selectedOutlook={selectedOutlook}
      asOf={asOf}
      timePointEnabled={timePointEnabled}
    />
  );
}
