import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./adapter/repository/dashboardRepository", () => ({
  dashboardRepository: {
    read: vi.fn(() => new Promise(() => undefined)),
    createOrderFromAlert: vi.fn(),
  },
}));

import Dashboard from "./index";

describe("Dashboard while loading", () => {
  it("shows a visible loading message instead of an empty body", () => {
    render(<Dashboard />);

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
  });
});
