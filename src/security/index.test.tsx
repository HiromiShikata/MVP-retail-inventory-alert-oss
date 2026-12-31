import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const apiMock = vi.hoisted(() => ({
  getTwoFactorRequirement: vi.fn(),
  setTwoFactorRequirement: vi.fn(),
}));
vi.mock("../api/client", () => ({ api: apiMock }));
import { SecurityScreen } from "./index";

describe("SecurityScreen", () => {
  it("shows the tenant two-factor requirement switch", () => {
    apiMock.getTwoFactorRequirement.mockResolvedValue({ required: false });
    render(<SecurityScreen />);
    expect(
      screen.getByRole("switch", { name: "二要素認証を必須にする" }),
    ).toBeVisible();
  });

  it("updates the tenant requirement through the API client", async () => {
    apiMock.getTwoFactorRequirement.mockResolvedValue({ required: false });
    apiMock.setTwoFactorRequirement.mockResolvedValue({ required: true });
    render(<SecurityScreen />);
    const toggle = await screen.findByRole("switch", {
      name: "二要素認証を必須にする",
    });
    toggle.click();
    expect(apiMock.setTwoFactorRequirement).toHaveBeenCalledWith(true);
  });
});
