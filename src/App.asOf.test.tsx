import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  me: vi.fn().mockResolvedValue({ userId: "user-1", displayName: "利用者", permissions: [], roleId: "staff", tenantId: "tenant-1", tenantName: "SAMPLE" }),
  stores: vi.fn().mockResolvedValue([]),
  prefetch: vi.fn(),
}));
vi.mock("./api/client", () => ({ api: apiMock }));
vi.mock("./api/timePoint", () => ({ setSelectedAsOf: vi.fn() }));
vi.mock("./dashboard", () => ({ default: () => <div>dashboard-screen</div> }));
vi.mock("./inventory", () => ({ default: () => <div>inventory-screen</div> }));
vi.mock("./orders", () => ({ default: () => <div>orders-screen</div> }));
vi.mock("./vouchers", () => ({ default: () => <div>vouchers-screen</div> }));
vi.mock("./alerts", () => ({ default: () => <div>alerts-screen</div> }));
vi.mock("./products", () => ({ default: () => <div>products-screen</div> }));
vi.mock("./stores", () => ({ default: () => <div>stores-screen</div> }));
vi.mock("./import", () => ({ default: () => <div>import-screen</div> }));
vi.mock("./org", () => ({ default: () => <div>org-screen</div> }));
vi.mock("./users", () => ({ default: () => <div>users-screen</div> }));

import { App } from "./App";

beforeEach(() => {
  apiMock.me.mockResolvedValue({ userId: "user-1", displayName: "利用者", permissions: [], roleId: "staff", tenantId: "tenant-1", tenantName: "SAMPLE" });
});
afterEach(() => {
  window.location.hash = "";
  vi.clearAllMocks();
});

describe("time-point-supported screens", () => {
  it.each(["dashboard", "inventory", "orders", "vouchers"])("does not show an unsupported-screen notice on %s", async (screenName) => {
    window.location.hash = `#/${screenName}?asOf=2026-12-20`;
    render(<App initialAuthUser={{ userId: "user-1", displayName: "利用者", permissions: [], roleId: "staff", tenantId: "tenant-1", tenantName: "SAMPLE" }} />);
    await act(async () => {});
    expect(screen.queryByText(/この画面は選んだ時点に対応していないため/)).toBeNull();
  });
});
