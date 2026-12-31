import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, setSelectedTenantId } from "../api/client";
import { App } from "../App";

vi.mock("../alerts", () => ({ default: () => <div /> }));
vi.mock("../products", () => ({ default: () => <div /> }));
vi.mock("../stores", () => ({ default: () => <div /> }));
vi.mock("../orders", () => ({ default: () => <div /> }));
vi.mock("../vouchers", () => ({ default: () => <div /> }));
vi.mock("../import", () => ({ default: () => <div /> }));
vi.mock("../dashboard", () => ({ default: () => <div /> }));
vi.mock("../org", () => ({ default: () => <div /> }));
vi.mock("../users", () => ({ default: () => <div /> }));

describe("selected tenant request header", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    setSelectedTenantId(null);
  });

  it("uses the saved tenant on the first request after mount and the newly selected tenant on the next request", async () => {
    localStorage.setItem("selectedTenantId", "tenant-saved");
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const path = String(input);
        if (path === "/api/auth/me") {
          return new Response(
            JSON.stringify({
              userId: "u",
              displayName: "利用者",
              roleId: "superuser",
              permissions: ["tenant-switching"],
            }),
          );
        }
        if (path === "/api/stores") return new Response(JSON.stringify([]));
        if (path === "/api/dashboard")
          return new Response(JSON.stringify({ qualifies: true, nodes: [] }));
        if (path === "/api/tenants")
          return new Response(
            JSON.stringify([{ id: "tenant-next", name: "次" }]),
          );
        expect(init?.headers).toEqual(
          expect.objectContaining({ "x-tenant-id": "tenant-next" }),
        );
        return new Response(JSON.stringify({ qualifies: true, nodes: [] }));
      });

    render(<App />);

    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/stores",
        expect.objectContaining({
          headers: expect.objectContaining({ "x-tenant-id": "tenant-saved" }),
        }),
      ),
    );
    fireEvent.change(
      await screen.findByRole("combobox", { name: "テナント" }),
      { target: { value: "tenant-next" } },
    );
    await api.dashboard();
  });
});
