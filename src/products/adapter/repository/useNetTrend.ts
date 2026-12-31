import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import type { NetTrendView } from "../../../domain/entities";
export type NetTrendState = { status: "loading" } | { status: "loaded"; view: NetTrendView } | { status: "failed"; message: string };
export const useNetTrend = (productId: string | null, savedTerm?: string | null): NetTrendState => {
  const requestKey = productId === null ? null : `${productId}\u0000${savedTerm ?? ""}`;
  const [result, setResult] = useState<{ key: string | null; state: NetTrendState }>({ key: null, state: { status: "loading" } });
  useEffect(() => {
    if (!productId) return;
    let active = true;
    api.netTrend(productId).then(view => {
      if (active) setResult({ key: requestKey, state: { status: "loaded", view } });
    }).catch(error => {
      if (active) setResult({ key: requestKey, state: { status: "failed", message: error instanceof Error ? error.message : "通信に失敗しました" } });
    });
    return () => { active = false; };
  }, [productId, requestKey]);
  return result.key === requestKey ? result.state : { status: "loading" };
};
