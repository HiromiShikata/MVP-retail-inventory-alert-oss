import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "../api/client";
import { smaregiPurchaseCsv } from "../server/domain/__fixtures__/import/smaregiPurchase";
import Import, { submitImport } from "./index";

vi.mock("../api/client", () => ({
  api: { importCsv: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.mocked(api.importCsv).mockReset();
});

describe("purchase kind submission", () => {
  it("passes the purchase kind through unchanged and sends no mapping", async () => {
    vi.mocked(api.importCsv).mockResolvedValue({ format: null, inserted: 0, duplicates: 0, rejected: [] } as never);
    await submitImport("purchase", "a,b\n1,2", {});
    expect(api.importCsv).toHaveBeenCalledWith("purchase", "a,b\n1,2", {});
  });
});

describe("purchase kind on the import screen", () => {
  it("runs an undetermined purchase file without a mapping and shows its file name and rejection reason", async () => {
    vi.mocked(api.importCsv).mockResolvedValue({
      format: null,
      inserted: 0,
      duplicates: 0,
      rejected: [{ line: 1, reason: "形式を判別できません" }],
    } as never);
    const { container } = render(<Import importPurchaseEnabled />);
    fireEvent.change(screen.getByRole("combobox", { name: "種別" }), { target: { value: "purchase" } });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["a,b\n1,2"], "purchase-unknown.csv", { type: "text/csv" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText("purchase-unknown.csv")).toBeVisible();

    const runButton = await waitFor(() => {
      const button = screen.getByRole("button", { name: "取り込む" }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      return button;
    });
    fireEvent.click(runButton);

    expect(await screen.findByText("1行目: 形式を判別できません")).toBeVisible();
    expect(screen.getByText("却下: 1件")).toBeVisible();
    expect(screen.queryByText(/^重複:/)).toBeNull();
    expect(api.importCsv).toHaveBeenCalledWith("purchase", "a,b\n1,2", {});
  });

  it("keeps a purchase-format file under the sales kind on format detection", async () => {
    vi.mocked(api.importCsv).mockResolvedValue({ format: "smaregi-purchase", inserted: 1, duplicates: 0, rejected: [] } as never);
    const { container } = render(<Import importPurchaseEnabled />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([smaregiPurchaseCsv], "p.csv", { type: "text/csv" })] } });
    const runButton = await waitFor(() => {
      const button = screen.getByRole("button", { name: "取り込む" }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      return button;
    });
    fireEvent.click(runButton);
    expect(await screen.findByText("登録: 1件")).toBeVisible();
    expect(api.importCsv).toHaveBeenCalledWith("sales", smaregiPurchaseCsv, {});
  });
});

describe("purchase feature off on the import screen", () => {
  it("offers no 仕入れ kind when the feature is off", () => {
    render(<Import />);
    expect(screen.queryByRole("option", { name: "仕入れ" })).toBeNull();
    expect(screen.getByRole("option", { name: "売上" })).toBeVisible();
  });
});
