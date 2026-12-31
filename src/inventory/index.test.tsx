import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const readError = vi.hoisted(() => new Error("inventory read failed"));

vi.mock("./adapter/repository/inventoryRepository", () => ({
  inventoryRepository: {
    read: vi.fn().mockRejectedValue(readError),
  },
}));

import Inventory from "./index";

describe("Inventory read failure", () => {
  it("logs the failure and keeps the loading skeleton", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = render(<Inventory />);

    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(readError));
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    consoleError.mockRestore();
  });
});
