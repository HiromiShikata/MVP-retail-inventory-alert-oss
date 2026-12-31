import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "../api/client";
import { smaregiPurchaseCsv } from "../server/domain/__fixtures__/import/smaregiPurchase";
import { smaregiSalesCsv } from "../server/domain/__fixtures__/import/smaregiSales";
import { yayoiPurchaseCsv } from "../server/domain/__fixtures__/import/yayoiPurchase";
import { yayoiSalesCsv } from "../server/domain/__fixtures__/import/yayoiSales";
import Import, { submitImport } from "./index";

vi.mock("../api/client", () => ({
  api: { importCsv: vi.fn().mockResolvedValue({ inserted: 1, rejected: [] }) }
}));

describe("import submission", () => {
  it("sends server mapping keys and server kind values", async () => {
    await submitImport("売上", "JAN,店舗,日付,数量\n9780000003218,サンプル店,2026-12-17,1", {
      JAN: 0,
      店舗: 1,
      日付: 2,
      数量: 3,
      unmapped: 4
    });

    expect(api.importCsv).toHaveBeenCalledWith("sales", expect.any(String), {
      jan: 0,
      store: 1,
      date: 2,
      quantity: 3
    });
  });
});

describe("import screen accepts the standard-format files without a column mapping", () => {
  const standardFiles = [
    { name: "smaregi-sales.csv", text: smaregiSalesCsv },
    { name: "smaregi-purchase.csv", text: smaregiPurchaseCsv },
    { name: "yayoi-sales.csv", text: yayoiSalesCsv },
    { name: "yayoi-purchase.csv", text: yayoiPurchaseCsv },
  ];

  it.each(standardFiles)("accepts $name without a column mapping and runs it from the screen", async ({ name, text }) => {
    vi.mocked(api.importCsv).mockClear();
    const { container, unmount } = render(<Import />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([text], name, { type: "text/csv" })] } });

    const runButton = await waitFor(() => {
      const button = screen.getByRole("button", { name: "取り込む" }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      return button;
    });
    fireEvent.click(runButton);

    expect(await screen.findByText("登録: 1件")).toBeTruthy();
    expect(api.importCsv).toHaveBeenCalledWith("sales", text, {});
    unmount();
  });
});

describe("import file reading", () => {
  class ControlledFileReader {
    static instances: ControlledFileReader[] = [];
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    result: ArrayBuffer | null = null;

    constructor() {
      ControlledFileReader.instances.push(this);
    }

    readAsArrayBuffer() {}
  }

  const fileText = (text: string) => new TextEncoder().encode(text).buffer;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("disables the import button while a file is being read", async () => {
    ControlledFileReader.instances = [];
    vi.mocked(api.importCsv).mockClear();
    vi.stubGlobal("FileReader", ControlledFileReader);
    const { container, unmount } = render(<Import />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([smaregiSalesCsv], "sales.csv", { type: "text/csv" });

    fireEvent.change(input, { target: { files: [file] } });
    const button = screen.getByRole("button", { name: "読み込み中" });
    expect(button).toBeDisabled();
    expect(api.importCsv).not.toHaveBeenCalled();
    unmount();
  });

  it("applies only the most recently chosen file when reads finish out of order", async () => {
    ControlledFileReader.instances = [];
    vi.mocked(api.importCsv).mockClear();
    vi.stubGlobal("FileReader", ControlledFileReader);
    const { container, unmount } = render(<Import />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File([smaregiSalesCsv], "first.csv", { type: "text/csv" });
    const second = new File(["new-header\nnew-value"], "second.csv", { type: "text/csv" });

    fireEvent.change(input, { target: { files: [first] } });
    const firstReader = ControlledFileReader.instances[0];
    fireEvent.change(input, { target: { files: [second] } });
    const secondReader = ControlledFileReader.instances[1];
    expect(screen.getByRole("button", { name: "読み込み中" })).toBeDisabled();
    expect(screen.queryByRole("option", { name: "new-header" })).toBeNull();

    secondReader.result = fileText(await second.text());
    act(() => secondReader.onload?.());
    expect(screen.getAllByRole("option", { name: "new-header" })).toHaveLength(5);
    expect(screen.getByRole("button", { name: "取り込む" })).toBeDisabled();
    firstReader.result = fileText(await first.text());
    act(() => firstReader.onload?.());

    expect(api.importCsv).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option", { name: "new-header" })).toHaveLength(5);
    expect(screen.queryByRole("option", { name: "取引明細ID" })).toBeNull();
    expect(screen.getByRole("button", { name: "取り込む" })).toBeDisabled();
    unmount();
  });

  it("discards a successful file when a newer file read is pending", async () => {
    ControlledFileReader.instances = [];
    vi.mocked(api.importCsv).mockClear();
    vi.stubGlobal("FileReader", ControlledFileReader);
    const { container, unmount } = render(<Import />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File([smaregiSalesCsv], "first.csv", { type: "text/csv" });
    const second = new File(["new-header\nnew-value"], "second.csv", { type: "text/csv" });

    fireEvent.change(input, { target: { files: [first] } });
    const firstReader = ControlledFileReader.instances[0];
    firstReader.result = fileText(await first.text());
    act(() => firstReader.onload?.());

    expect(screen.getByLabelText("JAN")).toBeTruthy();
    expect(screen.getByRole("button", { name: "取り込む" })).toBeEnabled();

    fireEvent.change(input, { target: { files: [second] } });

    expect(screen.queryByLabelText("JAN")).toBeNull();
    expect(screen.getByRole("button", { name: "読み込み中" })).toBeDisabled();
    expect(api.importCsv).not.toHaveBeenCalled();
    unmount();
  });

  it("disables importing after a failed read follows a mapped file", async () => {
    ControlledFileReader.instances = [];
    vi.mocked(api.importCsv).mockClear();
    vi.stubGlobal("FileReader", ControlledFileReader);
    const { container, unmount } = render(<Import />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const first = new File(["JAN,店舗,日付,数量\n9780000003218,サンプル店,2026-12-17,1"], "first.csv", { type: "text/csv" });
    const second = new File(["unreadable"], "second.csv", { type: "text/csv" });

    fireEvent.change(input, { target: { files: [first] } });
    const firstReader = ControlledFileReader.instances[0];
    firstReader.result = fileText(await first.text());
    act(() => firstReader.onload?.());

    for (const key of ["JAN", "店舗", "日付", "数量"]) {
      fireEvent.change(screen.getByLabelText(key), { target: { value: key } });
    }
    expect(screen.getByRole("button", { name: "取り込む" })).toBeEnabled();

    fireEvent.change(input, { target: { files: [second] } });
    const secondReader = ControlledFileReader.instances[1];
    act(() => secondReader.onerror?.());

    const runButton = screen.getByRole("button", { name: "取り込む" });
    expect(runButton).toBeDisabled();
    fireEvent.click(runButton);
    expect(api.importCsv).not.toHaveBeenCalled();
    unmount();
  });

  it("logs a failed read and disables importing", () => {
    ControlledFileReader.instances = [];
    vi.mocked(api.importCsv).mockClear();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("FileReader", ControlledFileReader);
    const { container, unmount } = render(<Import />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["bad"], "bad.csv")] } });

    act(() => ControlledFileReader.instances[0].onerror?.());

    expect(consoleError).toHaveBeenCalled();
    expect(api.importCsv).not.toHaveBeenCalled();
    expect(screen.queryByText(/失敗|エラー|error/i)).toBeNull();
    expect(screen.getByRole("button", { name: "取り込む" })).toBeDisabled();
    unmount();
  });
});
