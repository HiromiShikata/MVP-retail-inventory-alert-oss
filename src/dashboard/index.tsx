import { useEffect, useState } from "react";
import { Page } from "../components/ui/page";
import { Skeleton } from "../components/ui/skeleton";
import type { DashboardView } from "../api/client";
import { DashboardPanel } from "./adapter/presentation/DashboardPanel";
import { dashboardRepository } from "./adapter/repository/dashboardRepository";

export default function Dashboard() {
  const [data, setData] = useState<DashboardView | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [orderFailed, setOrderFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [creatingOrderAlertIds, setCreatingOrderAlertIds] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    let current = true;
    dashboardRepository
      .read()
      .then((next) => {
        if (current) setData(next);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (current) setLoadFailed(true);
      });
    return () => {
      current = false;
    };
  }, [revision]);

  if (loadFailed)
    return (
      <Page title="ダッシュボード">
        <p role="alert" className="text-sm text-destructive">
          ダッシュボードを読み込めませんでした。時間をおいて再度開いてください。
        </p>
      </Page>
    );
  if (!data)
    return (
      <Skeleton role="status" className="min-h-24 animate-pulse rounded-md bg-muted">
        読み込み中
      </Skeleton>
    );
  return (
    <Page title="ダッシュボード">
      {orderFailed && (
        <p role="alert" className="text-sm text-destructive">
          発注を作成できませんでした。もう一度お試しください。
        </p>
      )}
      <DashboardPanel
        data={data}
        creatingOrderAlertIds={creatingOrderAlertIds}
        onCreateOrder={(alertId) => {
          setCreatingOrderAlertIds((current) => new Set(current).add(alertId));
          dashboardRepository
            .createOrderFromAlert(alertId)
            .then(() => {
              setOrderFailed(false);
              setRevision((count) => count + 1);
            })
            .catch((error: unknown) => {
              console.error(error);
              setOrderFailed(true);
            })
            .finally(() => {
              setCreatingOrderAlertIds((current) => {
                const next = new Set(current);
                next.delete(alertId);
                return next;
              });
            });
        }}
      />
    </Page>
  );
}
