import type { AccessContext } from "./accessContext";
import type { AuditLogActor, AuditLogPage } from "../domain/auditLog";
import { ForbiddenError, InvalidInputError } from "../domain/errors";
import { hasPermission } from "../domain/permissions";
import type { ActionLogRepository } from "./ports";

export type AuditLogQuery = {
  kind?: string;
  actorUserId?: string;
  target?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
};

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const pageLimit = (limit: number | undefined) =>
  limit === undefined || !Number.isInteger(limit) || limit < 1
    ? DEFAULT_LIMIT
    : Math.min(limit, MAX_LIMIT);

const pageOffset = (offset: number | undefined) =>
  offset === undefined || !Number.isInteger(offset) || offset < 0 ? 0 : offset;

export const auditActorOf = (ctx: AccessContext): AuditLogActor => ({
  tenantId: ctx.tenantId,
  userId: ctx.user.id,
  name: ctx.user.displayName,
});

export const listAuditLogs = async (
  ctx: AccessContext,
  deps: { actions: ActionLogRepository },
  query: AuditLogQuery,
): Promise<AuditLogPage> => {
  if (!hasPermission(ctx.permissions, "audit-log-viewing"))
    throw new ForbiddenError();
  if (!ctx.tenantId) throw new InvalidInputError("テナントを選択してください");
  return deps.actions.search({
    tenantId: ctx.tenantId,
    kind: query.kind,
    actorUserId: query.actorUserId,
    target: query.target,
    from: query.from,
    to: query.to,
    limit: pageLimit(query.limit),
    offset: pageOffset(query.offset),
  });
};
