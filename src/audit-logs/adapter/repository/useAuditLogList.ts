import { useEffect, useState } from "react";
import { api, type AuditLogResponse } from "../../../api/client";
import type { AuditLogFilters } from "../../domain/auditLog";
const day = (value: string, end: boolean) => {
  const date = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00"}`);
  return date.toISOString();
};
export const useAuditLogList = (filters: AuditLogFilters, limit = 50) => {
  const [data, setData] = useState<AuditLogResponse>({ items: [], total: 0, actors: [], kinds: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    for (const key of ["kind", "actorUserId", "target"]) if (filters[key]) params.set(key, filters[key]);
    if (filters.from) params.set("from", day(filters.from, false));
    if (filters.to) params.set("to", day(filters.to, true));
    params.set("limit", String(limit));
    params.set("offset", filters.offset || "0");
    api.auditLogs(`?${params}`).then((next) => { if (active) setData(next); }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "読み込めません"); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, limit]);
  return { ...data, loading, error };
};
