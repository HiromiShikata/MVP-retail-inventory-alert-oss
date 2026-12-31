import type { StockCount } from "../../../server/domain/stockHistory";
import { Panel } from "../../../components/ui/panel";
export const StockCountList = ({ stockCounts }: { stockCounts: StockCount[] }) => <Panel><h3 className="mb-3 font-semibold">棚卸差異</h3><div className="space-y-1 text-sm">{stockCounts.map((count) => <p key={count.countedOn}>{count.countedOn}: 帳簿 {count.bookQuantity} 個、実在庫 {count.countedQuantity} 個、差異 {count.difference > 0 ? `+${count.difference}` : count.difference} 個</p>)}</div></Panel>;
