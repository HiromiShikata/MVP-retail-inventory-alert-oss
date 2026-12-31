import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Tenant from ".";

const repository = vi.hoisted(() => ({
  list: vi.fn().mockResolvedValue([
    { id: "tenant-a", name: "A" },
    { id: "tenant-b", name: "B" },
  ]),
  selected: vi.fn().mockReturnValue("tenant-b"),
  switch: vi.fn(),
}));

vi.mock("./adapter/repository/tenantRepository", () => ({
  tenantRepository: repository,
}));
vi.mock("./adapter/presentation/TenantSelector", () => ({
  TenantSelector: ({
    tenants,
    selectedTenantId,
    errorMessage,
  }: {
    tenants: Array<{ id: string; name: string }>;
    selectedTenantId: string;
    errorMessage?: string;
  }) => (
    <>
      <select aria-label="テナント" value={selectedTenantId}>
        {tenants.map((tenant) => (
          <option key={tenant.id} value={tenant.id}>
            {tenant.name}
          </option>
        ))}
      </select>
      {errorMessage && <p>{errorMessage}</p>}
    </>
  ),
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Tenant container", () => {
  it("loads tenants through its repository and passes them to the selector", async () => {
    render(<Tenant />);

    expect(await screen.findByRole("option", { name: "A" })).toBeVisible();
    expect(screen.getByRole("option", { name: "B" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "テナント" })).toHaveValue(
      "tenant-b",
    );
    expect(repository.list).toHaveBeenCalled();
  });

  it("logs a tenant list failure and shows an error message", async () => {
    const error = new Error("tenant list failed");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    repository.list.mockRejectedValueOnce(error);

    render(<Tenant />);

    expect(
      await screen.findByText("テナントの一覧を取得できませんでした"),
    ).toBeVisible();
    expect(consoleError).toHaveBeenCalledWith(error);
  });
});
