import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import type { ProductDemandForecastView } from "../../../domain/entities";

export type DemandForecastState =
  | { status: "loading" }
  | { status: "loaded"; view: ProductDemandForecastView }
  | { status: "failed"; message: string };

export const useDemandForecast = (productId: string | null): DemandForecastState => {
  const [result, setResult] = useState<{ key: string | null; state: DemandForecastState }>({ key: null, state: { status: "loading" } });
  useEffect(() => {
    if (!productId) return;
    let active = true;
    api.demandForecast(productId).then(view => {
      if (active) setResult({ key: productId, state: { status: "loaded", view } });
    }).catch(error => {
      if (active) setResult({ key: productId, state: { status: "failed", message: error instanceof Error ? error.message : "通信に失敗しました" } });
    });
    return () => { active = false; };
  }, [productId]);
  return result.key === productId ? result.state : { status: "loading" };
};
