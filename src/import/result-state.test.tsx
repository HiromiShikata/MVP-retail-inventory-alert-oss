import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { api } from "../api/client";
import Import from "./index";

vi.mock("../api/client", () => ({
  api: { importCsv: vi.fn().mockResolvedValue({ inserted: 1, duplicates: 0, rejected: [{ line: 2, reason: "日付が正しくありません" }] }) }
}));

const slow = { timeout: 20000 };
const salesCsv = "JAN,店舗,日付,数量\n9780000003218,Sample Shop A,2026-12-17,1";
const otherCsv = "商品,店舗,数量\n9780000003218,Sample Shop A,1";

const chooseFile = async (container: HTMLElement, name: string, text: string) => {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File([text], name, { type: "text/csv" })] } });
  await waitFor(() => expect(screen.queryByRole("button", { name: "読み込み中" })).toBeNull(), slow);
};

const mapSalesColumns = () => {
  for (const key of ["JAN", "店舗", "日付", "数量"]) {
    fireEvent.change(screen.getByRole("combobox", { name: key }), { target: { value: key } });
  }
};

const runImport = async () => {
  fireEvent.click(screen.getByRole("button", { name: "取り込む" }));
  await screen.findByText("却下: 1件", {}, slow);
};

const deferredImport = () => {
  let resolve: (value: { inserted: number; duplicates: number; rejected: [] }) => void = () => undefined;
  let reject: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<{ inserted: number; duplicates: number; rejected: [] }>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

afterEach(() => {
  cleanup();
  vi.mocked(api.importCsv).mockReset();
  vi.mocked(api.importCsv).mockResolvedValue({ inserted: 1, duplicates: 0, rejected: [{ line: 2, reason: "日付が正しくありません" }] });
});

describe("import result is cleared when the input changes", { timeout: 60000 }, () => {
  it("clears the previous result when the kind is changed", async () => {
    const { container } = render(<Import />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    await runImport();
    fireEvent.change(screen.getByRole("combobox", { name: "種別" }), { target: { value: "stock" } });
    expect(screen.queryByText("却下: 1件")).toBeNull();
    expect(screen.queryByText("2行目: 日付が正しくありません")).toBeNull();
  });

  it("keeps the selected file and shared column choices when the kind changes", async () => {
    const { container } = render(<Import />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    await runImport();

    fireEvent.change(screen.getByRole("combobox", { name: "種別" }), { target: { value: "stock" } });
    expect((container.querySelector('input[type="file"]') as HTMLInputElement).files?.[0]?.name).toBe("sales.csv");
    expect((screen.getByRole("combobox", { name: "JAN" }) as HTMLSelectElement).value).toBe("JAN");
    expect((screen.getByRole("combobox", { name: "店舗" }) as HTMLSelectElement).value).toBe("店舗");
    expect(screen.queryByText("却下: 1件")).toBeNull();

    fireEvent.change(screen.getByRole("combobox", { name: "種別" }), { target: { value: "sales" } });
    for (const key of ["JAN", "店舗", "日付", "数量"]) {
      expect((screen.getByRole("combobox", { name: key }) as HTMLSelectElement).value).toBe(key);
    }
  });

  it("clears the previous result when another file is chosen", async () => {
    const { container } = render(<Import />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    await runImport();
    await chooseFile(container, "other.csv", otherCsv);
    expect(screen.queryByText("却下: 1件")).toBeNull();
    expect(screen.queryByText("登録: 1件")).toBeNull();
  });

  it("does not show a result from an import started before another file was chosen", async () => {
    const { container } = render(<Import importPurchaseEnabled />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    const deferred = deferredImport();
    vi.mocked(api.importCsv).mockReturnValueOnce(deferred.promise);

    fireEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(screen.getByRole("button", { name: "取り込み中" })).toBeDisabled();
    await chooseFile(container, "other.csv", otherCsv);
    deferred.resolve({ inserted: 7, duplicates: 0, rejected: [] });

    await waitFor(() => expect(screen.queryByRole("button", { name: "取り込み中" })).toBeNull(), slow);
    expect(screen.queryByText("登録: 7件")).toBeNull();
  });

  it("does not show a failure from an import started before another file was chosen", async () => {
    const { container } = render(<Import importPurchaseEnabled />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    const deferred = deferredImport();
    vi.mocked(api.importCsv).mockReturnValueOnce(deferred.promise);

    fireEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(screen.getByRole("button", { name: "取り込み中" })).toBeDisabled();
    await chooseFile(container, "other.csv", otherCsv);
    deferred.reject(new Error("network"));

    await waitFor(() => expect(screen.queryByRole("button", { name: "取り込み中" })).toBeNull(), slow);
    expect(screen.queryByText("取り込みに失敗しました")).toBeNull();
  });

  it("does not show a result from an import started before the kind was changed", async () => {
    const { container } = render(<Import />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    const deferred = deferredImport();
    vi.mocked(api.importCsv).mockReturnValueOnce(deferred.promise);

    fireEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(screen.getByRole("button", { name: "取り込み中" })).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox", { name: "種別" }), { target: { value: "stock" } });
    deferred.resolve({ inserted: 7, duplicates: 0, rejected: [] });

    await waitFor(() => expect(screen.queryByRole("button", { name: "取り込み中" })).toBeNull(), slow);
    expect(screen.queryByText("登録: 7件")).toBeNull();
  });

  it("does not show a failure from an import started before the kind was changed", async () => {
    const { container } = render(<Import />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    const deferred = deferredImport();
    vi.mocked(api.importCsv).mockReturnValueOnce(deferred.promise);

    fireEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(screen.getByRole("button", { name: "取り込み中" })).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox", { name: "種別" }), { target: { value: "stock" } });
    deferred.reject(new Error("network"));

    await waitFor(() => expect(screen.queryByRole("button", { name: "取り込み中" })).toBeNull(), slow);
    expect(screen.queryByText("取り込みに失敗しました")).toBeNull();
  });

  it("clears the previous result when a new import starts and shows the running label until it ends", async () => {
    const { container } = render(<Import />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    await runImport();
    let finish: (value: { inserted: number; duplicates: number; rejected: [] }) => void = () => undefined;
    vi.mocked(api.importCsv).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(screen.queryByText("却下: 1件")).toBeNull();
    expect(screen.getByRole("button", { name: "取り込み中" })).toBeDisabled();
    finish({ inserted: 3, duplicates: 0, rejected: [] });
    expect(await screen.findByText("登録: 3件", {}, slow)).toBeTruthy();
    expect(screen.getByRole("button", { name: "取り込む" })).toBeEnabled();
  });

  it("shows that the import failed when the request fails", async () => {
    const { container } = render(<Import />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    vi.mocked(api.importCsv).mockRejectedValueOnce(new Error("network"));
    fireEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(await screen.findByText("取り込みに失敗しました", {}, slow)).toBeTruthy();
    expect(screen.getByRole("button", { name: "取り込む" })).toBeEnabled();
  });

  it("drops a column choice that the newly chosen file does not have", async () => {
    const { container } = render(<Import />);
    await chooseFile(container, "sales.csv", salesCsv);
    mapSalesColumns();
    await chooseFile(container, "other.csv", otherCsv);
    expect((screen.getByRole("combobox", { name: "JAN" }) as HTMLSelectElement).value).toBe("");
    expect((screen.getByRole("combobox", { name: "数量" }) as HTMLSelectElement).value).toBe("数量");
  });
});
