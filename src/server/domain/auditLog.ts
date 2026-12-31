export type AuditLogActor = {
  tenantId: string | null;
  userId: string;
  name: string;
};

export type AuditLogEntry = {
  id: string;
  kind: string;
  target: string;
  at: string;
  actorUserId: string | null;
  actorName: string | null;
  before: unknown;
  after: unknown;
};

export type AuditLogFilter = {
  tenantId: string;
  kind?: string;
  actorUserId?: string;
  target?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
};

export type AuditLogPage = {
  items: AuditLogEntry[];
  total: number;
  actors: Array<{ userId: string; name: string }>;
  kinds: string[];
};
