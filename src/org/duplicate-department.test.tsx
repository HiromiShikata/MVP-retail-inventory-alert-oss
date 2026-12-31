import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OrgPanel } from "./adapter/presentation/OrgPanel";

describe("org tree shows one 本・コミック per store", () => {
  it("lists the department once", () => {
    const fn = vi.fn().mockResolvedValue(undefined);
    render(
      <OrgPanel
        units={[
          {
            id: "OU-S-001",
            name: "サンプル店舗A",
            kind: "店舗",
            parentId: null,
            tenantId: "T",
          },
          {
            id: "OU-S-001-magazine",
            name: "magazine",
            kind: "部署",
            parentId: "OU-S-001",
            tenantId: "T",
          },
          {
            id: "OU-S-001-book",
            name: "book",
            kind: "部署",
            parentId: "OU-S-001",
            tenantId: "T",
          },
        ]}
        users={[]}
        onCreate={fn}
        onRename={fn}
        onMove={fn}
        onDelete={fn}
      />,
    );

    expect(
      screen.getAllByRole("button", { name: "本・コミック" }),
    ).toHaveLength(1);
  });

  it("lists a user who belongs only to the second code under the one 本・コミック", () => {
    const fn = vi.fn().mockResolvedValue(undefined);
    render(
      <OrgPanel
        units={[
          {
            id: "OU-S-001",
            name: "サンプル店舗A",
            kind: "店舗",
            parentId: null,
            tenantId: "T",
          },
          {
            id: "OU-S-001-magazine",
            name: "magazine",
            kind: "部署",
            parentId: "OU-S-001",
            tenantId: "T",
          },
          {
            id: "OU-S-001-book",
            name: "book",
            kind: "部署",
            parentId: "OU-S-001",
            tenantId: "T",
          },
        ]}
        users={[
          {
            id: "u-magazine",
            displayName: "雑誌担当",
            orgUnitIds: ["OU-S-001-magazine"],
          },
        ]}
        onCreate={fn}
        onRename={fn}
        onMove={fn}
        onDelete={fn}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "本・コミック" }));

    expect(screen.getByText("雑誌担当")).toBeVisible();
  });
});
