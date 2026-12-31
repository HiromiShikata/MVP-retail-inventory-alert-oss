import type { StoreProductStock } from "../../../domain/storeProductStock";
import { Panel } from "../../../components/ui/panel";

const labels: Record<
  StoreProductStock["ageBuckets"][number]["bucket"],
  string
> = {
  "0-30": "0–30日",
  "31-60": "31–60日",
  "61-90": "61–90日",
  "91-180": "91–180日",
  "181-": "181日以上",
  unknown: "仕入日不明",
};
const colors = [
  "bg-[#0f6b3e]",
  "bg-[#3f8f6c]",
  "bg-[#6aa487]",
  "bg-[#9bc6ad]",
  "bg-[#d6e8dc]",
  "bg-[#e4e4e2]",
];
export function AgeBucketBar({ stock }: { stock: StoreProductStock }) {
  const total = stock.ageBuckets.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <Panel>
      <h3 className="mb-3 font-semibold text-primary">
        仕入日別の残数 計 {stock.onHand}点
      </h3>
      <div className="flex h-7 overflow-hidden rounded">
        {stock.ageBuckets.map(
          (item, index) =>
            item.quantity > 0 && (
              <span
                key={item.bucket}
                className={colors[index]}
                style={{
                  width: `${(item.quantity / Math.max(total, 1)) * 100}%`,
                }}
                title={`${labels[item.bucket]} ${item.quantity}`}
              >
                {item.quantity > total * 0.08 && (
                  <b className="block text-center text-xs leading-7 text-white">
                    {item.quantity}
                  </b>
                )}
              </span>
            ),
        )}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
        {stock.ageBuckets.map((item, index) => (
          <span key={item.bucket}>
            <i
              className={`mr-1 inline-block h-2 w-2 rounded-sm ${colors[index]}`}
            />
            {labels[item.bucket]} {item.quantity}
          </span>
        ))}
      </div>
    </Panel>
  );
}
