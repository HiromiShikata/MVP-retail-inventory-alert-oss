import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./adapter/repository/useAuditLogList", () => ({
  useAuditLogList: (filters: Record<string, string>) => ({
    items: [], total: 0, actors: [], kinds: ["user"], loading: false, error: null, filters,
  }),
}));
import AuditLogs from "./index";

afterEach(() => {
  location.hash = "#/dashboard";
  vi.clearAllMocks();
});

describe("audit logs screen", () => {
  it("initializes filters from the hash and writes filter changes back to the hash", async () => {
    location.hash = "#/audit-logs?kind=user";
    render(<AuditLogs />);

    expect(screen.getByLabelText("操作の種類")).toHaveValue("user");
    fireEvent.change(screen.getByLabelText("対象"), { target: { value: "order-1" } });

    await waitFor(() => expect(location.hash).toBe("#/audit-logs?kind=user&target=order-1"));
  });
});
