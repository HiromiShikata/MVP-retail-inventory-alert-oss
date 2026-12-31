import type { AuditLogItem } from "../../domain/auditLog";
import { Panel } from "../../../components/ui/panel";
import { Input } from "../../../components/ui/input";
import { Select } from "../../../components/ui/select";
type Props = { items: AuditLogItem[]; total: number; actors: Array<{ userId: string; name: string }>; kinds: string[]; filters: Record<string, string>; limit: number; offset: number; onFiltersChange: (filters: Record<string, string>) => void; loading: boolean; error: string | null };
const date = (value: string) => new Date(value).toLocaleString("ja-JP");
const kindLabels: Record<string, string> = {
  login: "ログイン",
  user: "利用者の変更",
  role: "ロールの変更",
  organization: "組織の変更",
  "two-factor-enable": "二要素認証の有効化",
  "two-factor-disable": "二要素認証の無効化",
  "two-factor-recovery-codes-regenerate": "リカバリーコードの再発行",
  "two-factor-requirement-update": "二要素認証の必須設定",
  product: "商品の変更",
  order: "発注",
  voucher: "帳票",
};
const kindLabel = (kind: string) => kindLabels[kind] ?? kind;
const displayTarget = (item: AuditLogItem) => {
  if (item.kind === "login") return item.actorName ?? item.target;
  for (const value of [item.after, item.before]) {
    if (typeof value !== "object" || value === null) continue;
    const record = value as Record<string, unknown>;
    if (typeof record.displayName === "string") return record.displayName;
    if (typeof record.name === "string") return record.name;
  }
  return item.target;
};
export function AuditLogList({ items, total, actors, kinds, filters, limit, offset, onFiltersChange, loading, error }: Props) {
  const change = (key: string, value: string) => onFiltersChange(Object.fromEntries(Object.entries({ ...filters, [key]: value }).filter(([filterKey, current]) => filterKey !== "offset" && current)));
  const pageCount = Math.ceil(total / limit);
  const page = Math.floor(offset / limit) + 1;
  const movePage = (nextOffset: number) => onFiltersChange(nextOffset > 0 ? { ...filters, offset: String(nextOffset) } : Object.fromEntries(Object.entries({ ...filters, offset: "" }).filter(([, current]) => current)));
  return <Panel className="space-y-4">
    <div className="grid min-w-0 gap-3 md:grid-cols-5">
      <label className="flex min-w-0 flex-col gap-1">開始日<Input className="w-full min-w-0" type="date" aria-label="開始日" value={filters.from ?? ""} onChange={(event) => change("from", event.target.value)} /></label>
      <label className="flex min-w-0 flex-col gap-1">終了日<Input className="w-full min-w-0" type="date" aria-label="終了日" value={filters.to ?? ""} onChange={(event) => change("to", event.target.value)} /></label>
      <label className="flex min-w-0 flex-col gap-1">操作した利用者<Select className="w-full min-w-0" aria-label="操作した利用者" value={filters.actorUserId ?? ""} onChange={(event) => change("actorUserId", event.target.value)}><option value="">すべて</option>{actors.map((actor) => <option key={actor.userId} value={actor.userId}>{actor.name}</option>)}</Select></label>
      <label className="flex min-w-0 flex-col gap-1">操作の種類<Select className="w-full min-w-0" aria-label="操作の種類" value={filters.kind ?? ""} onChange={(event) => change("kind", event.target.value)}><option value="">すべて</option>{kinds.map((kind) => <option key={kind} value={kind}>{kindLabel(kind)}</option>)}</Select></label>
      <label className="flex min-w-0 flex-col gap-1">対象<Input className="w-full min-w-0" aria-label="対象" value={filters.target ?? ""} onChange={(event) => change("target", event.target.value)} /></label>
    </div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {loading && <p role="status">読み込み中</p>}
    {!loading && !error && items.length === 0 && <p>記録はありません</p>}
    {items.length > 0 && <div className="max-w-full overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead><tr className="border-b"><th className="px-3 py-2">日時</th><th className="px-3 py-2">利用者</th><th className="px-3 py-2">操作</th><th className="px-3 py-2">対象</th></tr></thead><tbody>{items.map((item) => <tr key={item.id} className="border-b"><td className="px-3 py-2">{date(item.at)}</td><td className="px-3 py-2">{item.actorName ?? item.actorUserId ?? "—"}</td><td className="px-3 py-2">{kindLabel(item.kind)}</td><td className="px-3 py-2">{displayTarget(item)}</td></tr>)}</tbody></table></div>}
    <p className="text-sm text-muted-foreground">{total}件</p>
    <nav className="flex items-center justify-between gap-3" aria-label="ページ切り替え"><button type="button" className="rounded-md border px-3 py-2 disabled:opacity-50" disabled={offset === 0} onClick={() => movePage(Math.max(0, offset - limit))}>前へ</button><span className="text-sm">{page} / {Math.max(1, pageCount)}ページ</span><button type="button" className="rounded-md border px-3 py-2 disabled:opacity-50" disabled={offset + limit >= total} onClick={() => movePage(offset + limit)}>次へ</button></nav>
  </Panel>;
}
