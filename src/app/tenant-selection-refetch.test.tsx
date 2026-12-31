import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setSelectedTenantId } from "../api/client";

vi.mock("../alerts", () => ({ default: () => <div /> }));
vi.mock("../products", () => ({ default: () => <div /> }));
vi.mock("../stores", () => ({ default: () => <div /> }));
vi.mock("../orders", () => ({ default: () => <div /> }));
vi.mock("../vouchers", () => ({ default: () => <div /> }));
vi.mock("../import", () => ({ default: () => <div /> }));
vi.mock("../overview", () => ({ default: () => <div /> }));
vi.mock("../users", () => ({ default: () => <div /> }));

import { App } from "../App";

type OrgUnitResponse = {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
  tenantId: string;
};

const tenantNames: Record<string, string> = {
  "tenant-a": "株式会社A",
  "tenant-b": "株式会社B",
  "T-SAMPLE": "株式会社サンプル",
};

const unitsFor = (tenantId: string): OrgUnitResponse[] => [
  {
    id: `${tenantId}-root`,
    name: tenantNames[tenantId] ?? tenantId,
    kind: "会社",
    parentId: null,
    tenantId,
  },
];

const createFetchStub = (
  authUser: Record<string, unknown>,
  tenants: string[],
) => {
  const requests: Array<{ path: string; tenantId: string | null }> = [];
  const fetchStub = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const path = String(input);
      const headers = new Headers(init?.headers);
      const tenantId = headers.get("x-tenant-id");
      requests.push({ path, tenantId });

      if (path === "/api/auth/me")
        return new Response(JSON.stringify(authUser));
      if (path === "/api/stores" || path === "/api/stores?scope=organization")
        return new Response(JSON.stringify([]));
      if (path === "/api/overview") {
        return new Response(JSON.stringify({ qualifies: true, nodes: [] }));
      }
      if (path === "/api/tenants") {
        return new Response(
          JSON.stringify(
            tenants.map((id) => ({ id, name: tenantNames[id] ?? id })),
          ),
        );
      }
      if (path === "/api/org-units") {
        return new Response(JSON.stringify(tenantId ? unitsFor(tenantId) : []));
      }
      if (path === "/api/users") return new Response(JSON.stringify([]));
      throw new Error(`Unexpected request: ${path}`);
    });
  return { fetchStub, requests };
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  setSelectedTenantId(null);
  location.hash = "#/alerts";
});

describe("tenant selection and mounted screen data", () => {
  it("refetches the mounted org screen with the newly selected tenant", async () => {
    const { requests } = createFetchStub(
      {
        userId: "superuser",
        displayName: "サンプル管理者",
        roleId: "superuser",
        permissions: ["organization-management", "tenant-switching"],
        tenantId: null,
        tenantName: null,
      },
      ["T-SAMPLE"],
    );
    location.hash = "#/org";

    render(<App />);

    const tenantSelector = await screen.findByRole("combobox", {
      name: "テナント",
    });
    expect(screen.queryByRole("button", { name: "株式会社サンプル" })).toBeNull();

    fireEvent.change(tenantSelector, { target: { value: "T-SAMPLE" } });

    await waitFor(() => {
      expect(
        requests.filter(({ path }) => path === "/api/org-units"),
      ).toHaveLength(2);
    });
    expect(requests.filter(({ path }) => path === "/api/org-units")[1]).toEqual(
      { path: "/api/org-units", tenantId: "T-SAMPLE" },
    );
    expect(await screen.findByText("株式会社サンプル")).toBeVisible();
  });

  it.each([
    ["tenant-a", "tenant-b"],
    ["tenant-b", "tenant-a"],
  ] as const)(
    "replaces the mounted tree when changing from %s to %s",
    async (initialTenantId, nextTenantId) => {
      localStorage.setItem("selectedTenantId", initialTenantId);
      const { requests } = createFetchStub(
        {
          userId: "superuser",
          displayName: "サンプル管理者",
          roleId: "superuser",
          permissions: ["organization-management", "tenant-switching"],
          tenantId: null,
          tenantName: null,
        },
        [initialTenantId, nextTenantId],
      );
      location.hash = "#/org";

      render(<App />);

      expect(
        await screen.findByRole("button", {
          name: tenantNames[initialTenantId],
        }),
      ).toBeVisible();
      fireEvent.change(
        await screen.findByRole("combobox", { name: "テナント" }),
        {
          target: { value: nextTenantId },
        },
      );

      await waitFor(() => {
        expect(
          requests.filter(({ path }) => path === "/api/org-units"),
        ).toHaveLength(2);
      });
      expect(
        await screen.findByRole("button", { name: tenantNames[nextTenantId] }),
      ).toBeVisible();
      expect(
        screen.queryByRole("button", { name: tenantNames[initialTenantId] }),
      ).toBeNull();
    },
  );

  it("does not provide a selector path or refetch for a tenant-admin", async () => {
    const { requests } = createFetchStub(
      {
        userId: "tenant-admin",
        displayName: "管理者",
        roleId: "tenant-admin",
        permissions: ["organization-management"],
        tenantId: "tenant-a",
        tenantName: tenantNames["tenant-a"],
      },
      [],
    );
    location.hash = "#/org";

    render(<App />);

    expect(screen.queryByRole("combobox", { name: "テナント" })).toBeNull();
    await waitFor(() => {
      expect(
        requests.filter(({ path }) => path === "/api/org-units"),
      ).toHaveLength(1);
    });
  });
});
