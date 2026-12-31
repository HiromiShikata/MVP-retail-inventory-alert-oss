import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import type {
  AmountOutlookRow,
  ProductAmountOutlook,
} from "../../../server/usecases/amountOutlook";

export const useAmountOutlookRows = (): AmountOutlookRow[] => {
  const [rows, setRows] = useState<AmountOutlookRow[]>([]);
  useEffect(() => {
    let active = true;
    api
      .amountOutlook()
      .then((value) => {
        if (active) setRows(value);
      })
      .catch(() => {
        if (active) setRows([]);
      });
    return () => {
      active = false;
    };
  }, []);
  return rows;
};

export type ProductAmountOutlookState =
  | { status: "loading" }
  | { status: "loaded"; view: ProductAmountOutlook }
  | { status: "none" };

export const useProductAmountOutlook = (
  productId: string | null,
): ProductAmountOutlookState => {
  const [result, setResult] = useState<{
    key: string | null;
    state: ProductAmountOutlookState;
  }>({ key: null, state: { status: "loading" } });
  useEffect(() => {
    if (productId === null) return;
    let active = true;
    api
      .productAmountOutlook(productId)
      .then((view) => {
        if (active)
          setResult({
            key: productId,
            state: view ? { status: "loaded", view } : { status: "none" },
          });
      })
      .catch(() => {
        if (active) setResult({ key: productId, state: { status: "none" } });
      });
    return () => {
      active = false;
    };
  }, [productId]);
  if (productId === null) return { status: "none" };
  return result.key === productId ? result.state : { status: "loading" };
};
