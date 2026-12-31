import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const orderError = vi.hoisted(() => new Error("order create failed"));

vi.mock("./adapter/repository/dashboardRepository", () => ({
  dashboardRepository: {
    read: vi.fn().mockResolvedValue({}),
    createOrderFromAlert: vi.fn().mockRejectedValue(orderError),
  },
}));
vi.mock("./adapter/presentation/DashboardPanel", () => ({
  DashboardPanel: ({ onCreateOrder }: { onCreateOrder: (alertId: string) => Promise<void> }) => (
    <button type="button" onClick={() => void onCreateOrder("A-1")}>
      発注する
    </button>
  ),
}));

import Dashboard from "./index";

describe("Dashboard order creation failure", () => {
  it("logs the failure and shows a visible alert", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const { findByRole, getByRole } = render(<Dashboard />);
    fireEvent.click(await findByRole("button", { name: "発注する" }));

    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(orderError));
    expect(getByRole("alert").textContent).toContain("発注を作成できませんでした");
    consoleError.mockRestore();
  });
});
