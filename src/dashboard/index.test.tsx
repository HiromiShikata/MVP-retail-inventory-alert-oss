import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const readError = vi.hoisted(() => new Error("dashboard read failed"));

vi.mock("./adapter/repository/dashboardRepository", () => ({
  dashboardRepository: {
    read: vi.fn().mockRejectedValue(readError),
    createOrderFromAlert: vi.fn(),
  },
}));

import Dashboard from "./index";

describe("Dashboard read failure", () => {
  it("logs the failure and keeps the loading skeleton", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = render(<Dashboard />);

    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(readError));
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    consoleError.mockRestore();
  });
});
