import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { auditLogs } = vi.hoisted(() => ({ auditLogs: vi.fn() }));
vi.mock("../../../api/client", () => ({ api: { auditLogs } }));
import { useAuditLogList } from "./useAuditLogList";

function Harness({ filters }: { filters: Record<string, string> }) {
  const result = useAuditLogList(filters, 25);
  return <output data-testid="result">{JSON.stringify({ loading: result.loading, error: result.error, total: result.total })}</output>;
}

afterEach(() => vi.clearAllMocks());

describe("useAuditLogList", () => {
  it("converts URL filters, local date boundaries, limit, and offset into the API query", async () => {
    auditLogs.mockResolvedValue({ items: [], total: 0, actors: [], kinds: [] });
    render(<Harness filters={{ kind: "user", actorUserId: "actor-1", target: "user-1", from: "2026-12-20", to: "2026-12-21", offset: "25" }} />);

    await waitFor(() => expect(auditLogs).toHaveBeenCalledTimes(1));
    const query = new URLSearchParams(auditLogs.mock.calls[0][0]);
    expect(query.get("kind")).toBe("user");
    expect(query.get("actorUserId")).toBe("actor-1");
    expect(query.get("target")).toBe("user-1");
    expect(query.get("from")).toBe(new Date("2026-12-20T00:00:00").toISOString());
    expect(query.get("to")).toBe(new Date("2026-12-21T23:59:59.999").toISOString());
    expect(query.get("limit")).toBe("25");
    expect(query.get("offset")).toBe("25");
    expect(screen.getByTestId("result")).toHaveTextContent('"loading":false');
  });

  it("reports loading and API errors", async () => {
    let reject!: (reason: unknown) => void;
    auditLogs.mockReturnValue(new Promise((_, fail) => { reject = fail; }));
    render(<Harness filters={{}} />);
    expect(screen.getByTestId("result")).toHaveTextContent('"loading":true');

    reject(new Error("監査ログを取得できません"));
    await waitFor(() => expect(screen.getByTestId("result")).toHaveTextContent("監査ログを取得できません"));
    expect(screen.getByTestId("result")).toHaveTextContent('"loading":false');
  });
});
