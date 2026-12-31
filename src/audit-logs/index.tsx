import { useEffect, useState } from "react";
import { Page } from "../components/ui/page";
import { parseRoute, buildRoute } from "../domain/route";
import { AuditLogList } from "./adapter/presentation/AuditLogList";
import { useAuditLogList } from "./adapter/repository/useAuditLogList";
export default function AuditLogs() {
  const [filters, setFilters] = useState(() => parseRoute(location.hash).filters ?? {});
  useEffect(() => { const onHash = () => setFilters(parseRoute(location.hash).filters ?? {}); addEventListener("hashchange", onHash); return () => removeEventListener("hashchange", onHash); }, []);
  const data = useAuditLogList(filters);
  const update = (next: Record<string, string>) => { const route = parseRoute(location.hash); if (route.screen !== "store-product") { const hash = buildRoute({ ...route, filters: next }); history.pushState({}, "", hash); dispatchEvent(new HashChangeEvent("hashchange")); } setFilters(next); };
  return <Page title="監査ログ"><AuditLogList {...data} filters={filters} limit={50} offset={Number(filters.offset ?? 0)} onFiltersChange={update} /></Page>;
}
