import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import type { Alert, Product, Store } from "../../../server/domain/types";

const emptySummary = {
  sellThroughRate: null as number | null,
  crossRatio: null as number | null,
  productsWithoutCostCount: 0,
  stockoutRate: null as number | null,
};

export const useAlerts = (storeId = "") => {
  const [rows, setRows] = useState<Alert[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [summary, setSummary] = useState(emptySummary);
  const [countsLoadedStoreId, setCountsLoadedStoreId] = useState<string | null>(null);
  const [referencesLoadedStoreId, setReferencesLoadedStoreId] = useState<string | null>(null);
  const [failedAlertsStoreId, setFailedAlertsStoreId] = useState<string | null>(null);
  const [failedReferencesStoreId, setFailedReferencesStoreId] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    Promise.all([api.alerts(), api.alertSummary(storeId || undefined)]).then(
      ([alerts, nextSummary]) => {
        if (!current) return;
        setRows([...alerts].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
        setSummary({ ...emptySummary, ...nextSummary });
        setCountsLoadedStoreId(storeId);
        setFailedAlertsStoreId(null);
      },
      (error: unknown) => {
        console.error(error);
        if (current) setFailedAlertsStoreId(storeId);
      },
    );
    Promise.all([api.products(), api.stores()]).then(
      ([nextProducts, nextStores]) => {
        if (!current) return;
        setProducts(nextProducts);
        setStores(nextStores);
        setReferencesLoadedStoreId(storeId);
        setFailedReferencesStoreId(null);
      },
      (error: unknown) => {
        console.error(error);
        if (current) setFailedReferencesStoreId(storeId);
      },
    );
    return () => {
      current = false;
    };
  }, [storeId]);
  const countsLoaded = countsLoadedStoreId === storeId;
  const referencesLoaded = referencesLoadedStoreId === storeId;
  const loaded = countsLoaded && referencesLoaded;
  const loadFailed =
    failedAlertsStoreId === storeId || failedReferencesStoreId === storeId;
  return {
    rows,
    products,
    stores,
    summary,
    loaded,
    countsLoaded,
    referencesLoaded,
    loadFailed,
    setRows,
    setProducts,
  };
};
