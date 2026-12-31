import { useEffect, useState } from "react";
import { Page } from "../components/ui/page";
import { Skeleton } from "../components/ui/skeleton";
import type { InventoryRow } from "../api/client";
import { InventoryTable } from "./adapter/presentation/InventoryTable";
import { inventoryRepository } from "./adapter/repository/inventoryRepository";

export default function Inventory() {
  const [rows, setRows] = useState<InventoryRow[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let current = true;
    inventoryRepository
      .read()
      .then((next) => {
        if (current) setRows(next);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (current) setLoadFailed(true);
      });
    return () => {
      current = false;
    };
  }, []);

  if (loadFailed)
    return (
      <Page title="在庫">
        <p role="alert" className="text-sm text-destructive">
          在庫を読み込めませんでした。時間をおいて再度開いてください。
        </p>
      </Page>
    );
  if (!rows) return <Skeleton role="status" className="min-h-24" />;
  return (
    <Page title="在庫">
      <InventoryTable rows={rows} />
    </Page>
  );
}
