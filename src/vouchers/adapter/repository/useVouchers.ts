import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import type { Order, Store, Voucher } from "../../../server/domain/types";
export const useVouchers = () => { const [rows, setRows] = useState<Voucher[]>([]); const [orders, setOrders] = useState<Order[]>([]); const [stores, setStores] = useState<Store[]>([]); useEffect(() => { const storesRequest = typeof api.stores === "function" ? api.stores() : Promise.resolve([] as Store[]); Promise.all([api.vouchers(), api.orders(), storesRequest]).then(([vouchers, nextOrders, nextStores]) => { setRows(vouchers); setOrders(nextOrders); setStores(nextStores); }).catch(() => window.alert("通信に失敗しました")); }, []); return { rows, orders, stores, setRows }; };
