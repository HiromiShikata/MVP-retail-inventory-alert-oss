import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import type { Order, Product } from "../../../server/domain/types";
export const useOrders = () => {
  const [rows, setRows] = useState<Order[]>([]),
    [products, setProducts] = useState<Product[]>([]),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([api.orders(), api.products()])
      .then(([orders, nextProducts]) => {
        setRows(orders);
        setProducts(nextProducts);
        setLoaded(true);
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "読み込めません"),
      );
  }, []);
  return { rows, products, setRows, loaded, error };
};
