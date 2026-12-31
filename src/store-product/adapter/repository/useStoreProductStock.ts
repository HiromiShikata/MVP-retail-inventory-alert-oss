import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import type { StoreProductStockView } from "../../../domain/storeProductStock";

export type StoreProductStockRequestState = {
  data?: StoreProductStockView;
  error: boolean;
  requestKey: string;
};
export const useStoreProductStock = (
  storeId: string,
  productId: string,
): StoreProductStockRequestState => {
  const requestKey = `${storeId}:${productId}`;
  const [state, setState] = useState<StoreProductStockRequestState>({
    error: false,
    requestKey,
  });
  useEffect(() => {
    let active = true;
    api
      .storeProductStock(storeId, productId)
      .then((data) => {
        if (active) setState({ data, error: false, requestKey });
      })
      .catch(() => {
        if (active) setState({ error: true, requestKey });
      });
    return () => {
      active = false;
    };
  }, [storeId, productId, requestKey]);
  return state.requestKey === requestKey ? state : { error: false, requestKey };
};
