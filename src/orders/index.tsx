import { useState } from "react";
import { api } from "../api/client";
import { useOrders } from "./adapter/repository/useOrders";
import OrdersPresentation from "./adapter/presentation";
import type { Order } from "../server/domain/types";
export default function Orders({ storeId = "" }: { storeId?: string }) {
  const { rows: allRows, products, setRows, loaded, error } = useOrders();
  const rows = storeId
    ? allRows.filter((order) => order.storeId === storeId)
    : allRows;
  const [selected, setSelected] = useState<Order>();
  const current = rows.find((order) => order.id === selected?.id) ?? rows[0];
  const onTransition = async (status: Order["status"]) => {
    if (!current) return;
    const next = await api.transitionOrder(current.id, status);
    setRows((current) =>
      current.map((order) => (order.id === next.id ? next : order)),
    );
    setSelected(next);
  };
  if (error)
    return (
      <div
        role="alert"
        className="rounded-md border border-destructive p-3 text-destructive"
      >
        {error}
      </div>
    );
  return (
    <OrdersPresentation
      rows={rows}
      products={products}
      selected={current}
      onSelect={setSelected}
      onTransition={onTransition}
      loaded={loaded}
    />
  );
}
