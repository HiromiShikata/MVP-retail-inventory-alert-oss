import type { AccessContext } from "../../usecases/accessContext";
import { ConflictError, ForbiddenError, NotFoundError, InvalidInputError } from "../../domain/errors";
import {
  createRole,
  deleteRole,
  listRoles,
  updateRole,
  type RoleAdminDeps,
} from "../../usecases/roles";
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
const parse = async (request: Request) => {
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new InvalidInputError("不正なリクエストです");
  }
};
const input = (value: Record<string, unknown>) => {
  if (
    typeof value.name !== "string" ||
    !Array.isArray(value.permissions) ||
    value.permissions.some((item) => typeof item !== "string")
  )
    throw new InvalidInputError("不正なリクエストです");
  return { name: value.name, permissions: value.permissions as string[] };
};
export const handleRolesApi = async (
  request: Request,
  ctx: AccessContext,
  deps: RoleAdminDeps,
): Promise<Response | null> => {
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  if (parts[1] !== "roles") return null;
  const id = parts[2];
  try {
    if (request.method === "GET" && !id)
      return json(await listRoles(ctx, deps));
    if (request.method === "POST" && !id)
      return json(
        await createRole(ctx, deps, input(await parse(request))),
        201,
      );
    if (request.method === "PUT" && id)
      return json(await updateRole(ctx, deps, id, input(await parse(request))));
    if (request.method === "DELETE" && id) {
      await deleteRole(ctx, deps, id);
      return new Response(null, { status: 204 });
    }
    return json({ error: "Not found" }, 404);
  } catch (error) {
    return errorResponse(error);
  }
};
