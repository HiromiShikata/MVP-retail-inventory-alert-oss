/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "./auth";

describe("MemoryAuthDeps", () => {
  it("provides independent user and session repositories", async () => {
    const deps = new MemoryAuthDeps();
    await deps.users.upsert({ id: "user", displayName: "表示", passwordHash: "hash", disabled: false });
    await deps.sessions.create("token-hash", { userId: "user", expiresAt: "2026-12-27T00:00:00.000Z" });
    expect(await deps.users.get("user")).toEqual({ id: "user", displayName: "表示", passwordHash: "hash", disabled: false });
    expect(await deps.sessions.get("token-hash")).toEqual({ userId: "user", expiresAt: "2026-12-27T00:00:00.000Z" });
  });
});
