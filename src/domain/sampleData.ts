import { averageDailySalesOverTwelveMonths, stockDays } from "./inventory";
import { deriveAlertKinds, type AlertSnapshot } from "./alert";
import { departmentKey, departmentThresholds } from "../stores/domain/metrics";
import type { InventoryAlert, Order, Product, Store, Voucher } from "./entities";

export const stores: Store[] = [
  ["S-001", "サンプル店舗A", ["book", "magazine", "stationery", "goods", "trading-card", "game", "hobby"]],
  ["S-002", "サンプル店舗B", ["trading-card", "hobby", "game"]],
  ["S-003", "サンプル店舗C", ["book", "magazine", "stationery", "goods", "trading-card", "game", "cd"]],
  ["S-004", "サンプル店舗D", ["book", "magazine", "stationery", "goods", "trading-card", "game"]],
  ["S-005", "サンプル店舗E", ["book", "magazine", "stationery", "goods", "trading-card", "game", "gashapon"]],
  ["S-006", "サンプル店舗F", ["book", "magazine", "stationery", "goods", "trading-card", "game", "gashapon"]],
  ["S-007", "サンプル店舗G", ["book", "magazine", "stationery", "goods", "trading-card", "game"]],
].map(([id, name, departments]) => ({ id, name, departments } as Store));

const catalog = [
  ["コミック新刊", "book", "new", 1200, ["青春", "日常", "冒険", "恋愛"]], ["ビジネス書", "book", "new", 1800, ["入門", "実践", "応用", "資料"]], ["中古 PS5 ソフト", "game", "used", 4040, ["アクション", "RPG", "スポーツ", "パズル"]],
  ["トレカ 拡張パック（BOX）", "trading-card", "new", 9100, ["基本", "限定", "再録", "特別"]], ["ボールペン 0.5mm 10本", "stationery", "new", 800, ["黒", "青", "赤", "緑"]], ["雑貨セット", "goods", "new", 1500, ["キッチン", "バス", "収納", "旅行"]],
  ["中古トレカ", "trading-card", "used", 6500, ["ノーマル", "ホロ", "プロモ", "限定"]], ["ホビー模型", "hobby", "new", 4200, ["戦車", "航空機", "艦船", "自動車"]], ["雑誌", "magazine", "new", 900, ["春号", "夏号", "秋号", "冬号"]], ["CD アルバム", "cd", "new", 2200, ["ベスト", "ライブ", "アコースティック", "リミックス"]],
  ["ガシャポン景品", "gashapon", "new", 500, ["動物", "乗り物", "恐竜", "宇宙"]], ["中古ゲーム機", "game", "used", 7800, ["携帯型", "据置型", "限定版", "レトロ"]],
] as const;
const jan = (index: number, department: string): string => {
  const prefix = department === "book" ? "978" : department === "magazine" ? "491" : "4549";
  const body = `${prefix}${String(321457 + index * 7919).padStart(12, "0")}`.slice(0, 12);
  const sum = body.split("").reduce((total, digit, position) => total + Number(digit) * (position % 2 ? 3 : 1), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
};
type SampleProduct = Product & Pick<AlertSnapshot, "leadTimeDays" | "reorderPoint" | "categoryBaselineTurnoverDays" | "returnDeadline">;

export const AS_OF_DATE = "2026-12-17";

export const products: SampleProduct[] = Array.from({ length: 48 }, (_, index) => {
  const [base, department, condition, price, descriptors] = catalog[index % catalog.length];
  const catalogCycle = Math.floor(index / catalog.length);
  const used = condition === "used";
  const initialStock = index % 10 === 0 ? 3 + (index % 3) : index % 7 === 0 ? 150 + index : (index * 17 + 9) % 201;
  const sale = index % 7 === 0 ? 1 : index % 10 === 0 ? 32 : Math.max(1, Math.round(initialStock / 25) + (index % 5));
  const sellingPrice = Math.min(used && department === "game" ? 8000 : price + (index % 4) * (used ? 200 : 100), price + (index % 4) * (used ? 200 : 100));
  const tradeTerm = used ? "中古買取" : department === "book" || department === "magazine" ? (index % 3 === 0 ? "新刊委託" : "買切") : "買切";
  const eligibleStores = stores.filter((store) => store.departments.includes(department));
  const leadTimeDays = 7 + (index % 15);

  const returnDeadline = tradeTerm === "新刊委託" ? index % 2 === 0 ? "2026-12-27" : "2027-02-15" : null;
  const primaryStoreId = eligibleStores[index % eligibleStores.length].id;
  const storeInventory = eligibleStores.map((store, storeIndex) => { const storeStock = Math.floor(initialStock / eligibleStores.length) + (storeIndex < initialStock % eligibleStores.length ? 1 : 0); return { storeId: store.id, stock: storeStock, dailySales: Number((((sale + storeIndex) * 12) / 365).toFixed(2)), inTransit: store.id === primaryStoreId ? 0 : storeIndex % 3, onOrder: storeIndex % 4 === 0 ? 2 : 0, targetStock: storeStock + 10 }; });
  const stock = storeInventory.reduce((total, snapshot) => total + snapshot.stock, 0);
  const reorderPoint = stock + (index % 10 === 0 ? 4 : 1);
  return { id: `P-${String(index + 1).padStart(3, "0")}`, name: `${base} ${descriptors[catalogCycle]}`, code: used ? `U-${String(index + 1).padStart(3, "0")}` : `C-${String(index + 1).padStart(3, "0")}`, jan: used ? `U-${String(731000 + index)}` : jan(index, department), department, condition, price: sellingPrice, stock, storeId: primaryStoreId, tradeTerm, targetStock: stock + 10, reorderPoint, inTransit: 0, onOrder: 0, cost: Math.round(price * 0.68), monthlySales: Array.from({ length: 12 }, (_, month) => sale + (month % 3)), resalePrice: used ? sellingPrice : undefined, marketPrice: used ? Math.round(sellingPrice * (index % 2 ? 0.78 : 0.98)) : undefined, leadTimeDays, storeInventory, categoryBaselineTurnoverDays: departmentThresholds[departmentKey(department, condition)], returnDeadline };
});
export const sampleAlertSnapshot = (product: SampleProduct): AlertSnapshot => {
  const dailySales = averageDailySalesOverTwelveMonths(product.monthlySales);
  const turnoverDays = stockDays(product.stock, dailySales);
  if (turnoverDays === null) throw new Error(`Sample product ${product.id} has no sales history`);
  return { onHand: product.stock, dailySales, leadTimeDays: product.leadTimeDays, reorderPoint: product.reorderPoint, turnoverDays, categoryBaselineTurnoverDays: product.categoryBaselineTurnoverDays, consignment: product.tradeTerm === "新刊委託", returnDeadline: product.returnDeadline, asOfDate: AS_OF_DATE, isUsed: product.condition === "used", resalePrice: product.resalePrice ?? null, marketPrice: product.marketPrice ?? null };
};
export const alerts: InventoryAlert[] = products.flatMap((product, productIndex) => deriveAlertKinds(sampleAlertSnapshot(product)).map((kind, kindIndex) => ({ id: `A-${String(productIndex * 5 + kindIndex + 1).padStart(3, "0")}`, kind, productId: product.id, storeId: product.storeId, status: (["未対応", "対応中", "対応済み"] as const)[(productIndex + kindIndex) % 3], createdAt: `2026-12-${String(1 + productIndex % 15).padStart(2, "0")}` })));
export const orders: Order[] = [
  { id: "O-001", storeId: "S-003", status: "提案", supplier: "サンプル卸A", createdAt: "2026-12-12", lines: [{ productId: "P-001", quantity: 3, unitPrice: 1200 }] }, { id: "O-002", storeId: "S-001", status: "承認待ち", supplier: "サンプル卸B", createdAt: "2026-12-13", lines: [{ productId: "P-005", quantity: 4, unitPrice: 800 }] }, { id: "O-003", storeId: "S-002", status: "発注済み", supplier: "中古買取（直接買取）", createdAt: "2026-12-14", lines: [{ productId: "P-003", quantity: 2, unitPrice: 4040 }] },
];
const voucherLine = (productId: string, quantity: number, unitPrice: number) => ({ name: products.find((product) => product.id === productId)?.name ?? productId, quantity, unitPrice });
const voucherLineSets = [
  [voucherLine("P-001", 3, 1200)],
  [voucherLine("P-003", 2, 4040), voucherLine("P-007", 4, 6500)],
  [voucherLine("P-004", 3, 9100), voucherLine("P-008", 2, 4200)],
  [voucherLine("P-005", 8, 800), voucherLine("P-006", 6, 1500), voucherLine("P-009", 5, 900)],
  [voucherLine("P-011", 4, 500), voucherLine("P-012", 3, 7800)],
  [voucherLine("P-002", 12, 1800), voucherLine("P-010", 5, 2200)],
  [voucherLine("P-007", 3, 6500), voucherLine("P-008", 4, 4200), voucherLine("P-003", 2, 4040)],
  [voucherLine("P-004", 2, 9100), voucherLine("P-012", 3, 7800)],
  [voucherLine("P-006", 7, 1500), voucherLine("P-002", 4, 1800), voucherLine("P-005", 5, 800)],
  [voucherLine("P-003", 4, 4040), voucherLine("P-010", 6, 2200)],
];
export const vouchers: Voucher[] = voucherLineSets.map((lines, index) => ({ id: `V-${String(index + 1).padStart(3, "0")}`, supplier: ["サンプル卸A", "中古買取（直接買取）", "サンプル卸B", "サンプル卸C"][index % 4], type: index % 2 ? "納品書" : "請求書", amount: lines.reduce((total, line) => total + line.quantity * line.unitPrice, 0), lines, status: (["読取済み", "確認待ち", "確定"] as const)[index % 3], receivedAt: `2026-12-${String(6 + index).padStart(2, "0")}`, sourceOrderId: orders[index % orders.length].id }));
