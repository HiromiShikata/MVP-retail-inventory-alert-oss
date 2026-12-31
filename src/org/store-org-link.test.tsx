import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OrgPanel } from "./adapter/presentation/OrgPanel";

const units = [
  { id: "OU-A", name: "A組織", kind: "店舗", parentId: null, tenantId: "A" },
  { id: "OU-B", name: "B組織", kind: "店舗", parentId: null, tenantId: "A" },
];

const stores = [{ id: "S-NEW", name: "新店舗", code: "STORE-NEW", orgUnitId: null }];

describe("OrgPanel unlinked store management", () => {
  it("lists an unlinked store by name and code and links it to the selected org node", async () => {
    const onLinkStore = vi.fn().mockResolvedValue({ storeId: "S-NEW", orgUnitId: "OU-B" });
    const props = {
      units,
      users: [],
      stores,
      onLinkStore,
      onCreate: vi.fn().mockResolvedValue({}),
      onRename: vi.fn().mockResolvedValue({}),
      onMove: vi.fn().mockResolvedValue({}),
      onDelete: vi.fn().mockResolvedValue({}),
    } as Parameters<typeof OrgPanel>[0];

    render(<OrgPanel {...props} />);

    expect(screen.getByText("新店舗")).toBeVisible();
    expect(screen.getByText("STORE-NEW")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "B組織" }));
    fireEvent.click(screen.getByRole("button", { name: /新店舗/ }));
    await waitFor(() => expect(onLinkStore).toHaveBeenCalledWith("S-NEW", "OU-B"));
  });
});
