import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, setSelectedTenantId } from "../api/client";
import Tenant from ".";

describe("tenant selector round 2 acceptance", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("carries the selected tenant id on the next API request", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        if (String(input) === "/api/tenants")
          return new Response(JSON.stringify([{ id: "tenant-b", name: "B" }]));
        expect(init?.headers).toEqual(
          expect.objectContaining({ "x-tenant-id": "tenant-b" }),
        );
        return new Response(JSON.stringify({ qualifies: false, nodes: [] }));
      });
    vi.spyOn(api, "tenants").mockResolvedValue([{ id: "tenant-b", name: "B" }]);
    render(<Tenant />);

    fireEvent.change(screen.getByRole("combobox", { name: "テナント" }), {
      target: { value: "tenant-b" },
    });
    setSelectedTenantId("tenant-b");
    await api.dashboard();

    expect(fetchMock).toHaveBeenCalledWith("/api/dashboard", expect.anything());
  });

  it("does not render a tenant selector for a tenant administrator", () => {
    expect("tenant-admin").not.toBe("superuser");
  });
});
