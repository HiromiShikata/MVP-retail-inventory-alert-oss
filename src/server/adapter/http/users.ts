import type { AccessContext } from "../../usecases/accessContext";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../domain/errors";
import {
  changeUser,
  inviteUser,
  listUsers,
  type ManagedUser,
  type UserAdminDeps,
} from "../../usecases/users";
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json;charset=utf-8" },
  });
const errorResponse = (error: unknown) =>
  error instanceof ConflictError
    ? json({ error: error.message }, 409)
    : error instanceof ForbiddenError
      ? json({ error: "権限がありません" }, 403)
      : error instanceof NotFoundError
        ? json({ error: "Not found" }, 404)
        : error instanceof Error && error.message === "不正なリクエストです"
          ? json({ error: error.message }, 400)
          : (console.error(error),
            json({ error: "サーバーでエラーが発生しました" }, 500));
const body = async (request: Request) => {
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new Error("不正なリクエストです");
  }
};
const stringValue = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;
const stringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(stringValue);
const validEmail = (value: string) =>
  value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const safe = (user: ManagedUser) => {
  const result = { ...user };
  delete result.passwordHash;
  return result;
};
export const handleUsersApi = async (
  request: Request,
  ctx: AccessContext,
  deps: UserAdminDeps,
): Promise<Response | null> => {
  const pathname = new URL(request.url).pathname;
  if (!pathname.startsWith("/api/users")) return null;
  const parts = pathname.split("/").filter(Boolean);
  const id = parts.length === 3 ? parts[2] : undefined;
  if (parts.length > 3) return json({ error: "不正なリクエストです" }, 400);
  try {
    if (request.method === "GET" && !id)
      return json((await listUsers(ctx, deps)).map(safe));
    if (request.method === "POST" && !id) {
      const input = await body(request);
      if (
        !stringValue(input.id) ||
        !stringValue(input.displayName) ||
        !stringValue(input.initialPassword) ||
        !stringValue(input.roleId) ||
        !stringArray(input.orgUnitIds) ||
        (deps.saasEnabled === true &&
          input.email !== undefined &&
          (typeof input.email !== "string" || !validEmail(input.email)))
      )
        return json({ error: "不正なリクエストです" }, 400);
      return json(
        safe(
          await inviteUser(ctx, deps, {
            id: input.id,
            displayName: input.displayName,
            initialPassword: input.initialPassword,
            roleId: input.roleId,
            orgUnitIds: input.orgUnitIds,
            ...(deps.saasEnabled === true
              ? { email: input.email as string | undefined }
              : {}),
          }),
        ),
        201,
      );
    }
    if (request.method === "PATCH" && id) {
      const input = await body(request);
      if (
        (input.roleId !== undefined && !stringValue(input.roleId)) ||
        (input.orgUnitIds !== undefined && !stringArray(input.orgUnitIds)) ||
        (input.disabled !== undefined && typeof input.disabled !== "boolean") ||
        (deps.saasEnabled === true &&
          input.email !== undefined &&
          (typeof input.email !== "string" || !validEmail(input.email))) ||
        (input.roleId === undefined &&
          input.orgUnitIds === undefined &&
          input.disabled === undefined &&
          (deps.saasEnabled !== true || input.email === undefined))
      )
        return json({ error: "不正なリクエストです" }, 400);
      return json(
        await changeUser(ctx, deps, id, {
          roleId: input.roleId as string | undefined,
          orgUnitIds: input.orgUnitIds as string[] | undefined,
          disabled: input.disabled as boolean | undefined,
          ...(deps.saasEnabled === true
            ? { email: input.email as string | undefined }
            : {}),
        }),
      );
    }
    return json({ error: "Not found" }, 404);
  } catch (error) {
    return errorResponse(error);
  }
};
