import type { AlertKind } from "./alert";

export type Department = "trading-card" | "game" | "hobby" | "book" | "magazine" | "cd" | "stationery" | "goods" | "gashapon" | "unclassified";
export type Condition = "new" | "used" | null;
export type Product = {
  id: string;
  name: string;
  code: string;
  jan: string;
  department: Department;
  condition: Condition;
  price: number;
  stock: number;
  storeId: string;
  tradeTerm: "新刊委託" | "長期委託" | "常備寄託" | "委託" | "買切" | "注文" | "中古買取";
  targetStock?: number;
  reorderPoint?: number;
  inTransit?: number;
  onOrder?: number;
  unitCost?: number | null;
  monthlySales?: number[];
  resalePrice?: number;
  marketPrice?: number;
  returnDeadline?: string | null;
  leadTimeDays?: number;
  storeInventory?: StoreInventory[];
  netTrendTerm?: string | null;
  recent4WeeksSales?: number;
  previous4WeeksSales?: number;
  recentWeeklySales?: number[];
};
export type NetTrendView = { state: "noValues"; term: string } | { state: "ok"; term: string; weeks: { weekStart: string; views: number }[] | null; posts: { weekStart: string; count: number; capped: boolean }[]; changeRatePercent: number | null };
export type GoogleTrendView = { state: "noTerm" } | { state: "notFetched"; term: string } | { state: "noData"; term: string } | { state: "ok"; term: string; fetchedAt: string; weeks: { weekStart: string; value: number }[] };
export type DemandCorrectionView = { state: "noData" } | { state: "ok"; factor: number };
export type ProductDemandForecastView = { trend: GoogleTrendView; forecast: { annualDaily: number | null; regularDaily: number | null; saleWeeksUnpriced?: boolean; correction: DemandCorrectionView; correctedDaily: number | null } };
export type AlertView = { recent4WeeksSales: number; previous4WeeksSales: number };
export type StoreInventory = { storeId: string; stock: number; dailySales: number; inTransit: number; onOrder: number; targetStock: number };
export type Store = { id: string; name: string; departments: Department[] };
export type InventoryAlert = { id: string; kind: AlertKind; productId: string; storeId: string; status: "未対応" | "対応中" | "対応済み"; createdAt?: string };
export type OrderLine = { productId: string; quantity: number; unitPrice: number };
export type Order = { id: string; displayNumber?: string; storeId: string; status: "提案" | "承認待ち" | "発注済み" | "入荷済み"; supplier: string; createdAt?: string; lines?: OrderLine[] };
export type ReturnRecord = { id: string; alertId: string; productId: string; storeId: string };
export type TransferProposal = { id: string; alertId: string; productId: string; fromStoreId: string; toStoreId: string; quantity: number };
export type VoucherLine = { name: string; quantity: number; unitPrice: number };
export type Voucher = { id: string; supplier: string; type: "請求書" | "納品書"; amount: number; lines: VoucherLine[]; status: "読取済み" | "確認待ち" | "確定"; receivedAt?: string; sourceOrderId?: string };

export const departmentLabel = (department: Department, condition: Condition = "new"): string => ({
  book: "本・コミック",
  magazine: "本・コミック",
  stationery: "文具",
  goods: "雑貨",
  "trading-card": condition === null ? "トレカ" : condition === "used" ? "トレカ（中古）" : "トレカ（新品）",
  game: condition === null ? "ゲーム" : condition === "used" ? "ゲーム（中古）" : "ゲーム（新品）",
  hobby: "ホビー",
  cd: "CD・DVD",
  gashapon: "ガシャポン",
  unclassified: "未分類",
}[department]);

const departmentKeyByLabel: ReadonlyMap<string, Department> = new Map([
  ["本", "book"],
  ["コミック", "book"],
  ["本・コミック", "book"],
  ["ゲーム", "game"],
  ["ゲーム（新品）", "game"],
  ["ゲーム（中古）", "game"],
  ["トレカ", "trading-card"],
  ["トレカ（新品）", "trading-card"],
  ["トレカ（中古）", "trading-card"],
  ["ホビー", "hobby"],
  ["CD", "cd"],
  ["CD・DVD", "cd"],
  ["文具", "stationery"],
  ["雑貨", "goods"],
  ["グッズ", "goods"],
  ["ガシャポン", "gashapon"],
  ["未分類", "unclassified"],
  ["book", "book"],
  ["magazine", "magazine"],
  ["game", "game"],
  ["trading-card", "trading-card"],
  ["hobby", "hobby"],
  ["cd", "cd"],
  ["stationery", "stationery"],
  ["goods", "goods"],
  ["gashapon", "gashapon"],
  ["unclassified", "unclassified"],
]);

export const departmentKeyFromLabel = (label: string | null | undefined): Department =>
  departmentKeyByLabel.get(label?.trim() ?? "") ?? "unclassified";

export const isDepartmentLabelRecognized = (label: string | null | undefined): boolean =>
  departmentKeyByLabel.has(label?.trim() ?? "");
