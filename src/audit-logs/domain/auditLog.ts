export type AuditLogItem = {
  id: string;
  kind: string;
  target: string;
  at: string;
  actorUserId: string | null;
  actorName: string | null;
  before: unknown;
  after: unknown;
};
export type AuditLogFilters = Record<string, string>;
