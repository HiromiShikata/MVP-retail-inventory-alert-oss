import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TenantSelector } from "./TenantSelector";

describe("TenantSelector", () => {
  it("renders only the supplied tenants and reports the selected tenant id", () => {
    const onSelect = vi.fn();
    const setItem = vi.spyOn(Storage.prototype, "setItem");

    render(
      <TenantSelector
        tenants={[
          { id: "tenant-a", name: "A" },
          { id: "tenant-b", name: "B" },
        ]}
        selectedTenantId="tenant-a"
        onSelect={onSelect}
      />,
    );

    const selector = screen.getByRole("combobox", { name: "テナント" });
    expect(selector).toHaveValue("tenant-a");
    expect(screen.getByRole("option", { name: "A" })).toBeVisible();
    expect(screen.getByRole("option", { name: "B" })).toBeVisible();

    fireEvent.change(selector, { target: { value: "tenant-b" } });

    expect(onSelect).toHaveBeenCalledWith("tenant-b");
    expect(setItem).not.toHaveBeenCalled();
  });
});
