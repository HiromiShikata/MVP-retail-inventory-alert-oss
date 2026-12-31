import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import OrdersPresentation from "./index";
const order = { id: "O", storeId: "S", status: "承認待ち" as const, supplier: "仕入先", createdAt: "2026-12-18", lines: [] };
describe("order presentation", () => it("has headers, one primary next-step action, and a status badge", () => {
  render(<OrdersPresentation rows={[order]} products={[]} selected={order} onSelect={vi.fn()} onTransition={vi.fn()} />);
  expect(screen.getByRole("columnheader", { name: "発注日" })).toBeTruthy();
  const listRow = screen.getAllByRole("button").find(button => button.textContent?.includes(order.id));
  expect(within(listRow!).getByText("承認待ち").className).toContain("rounded-full");
  expect(screen.getAllByRole("button").filter(button => button.className.includes("bg-primary"))).toHaveLength(1);
  expect(screen.getByRole("button", { name: "発注済み" })).toBeTruthy();
}));
it("does not wrap order date and amount cells", () => {
  render(<OrdersPresentation rows={[order]} products={[]} selected={order} onSelect={vi.fn()} onTransition={vi.fn()} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes("2026-12-18"));
  expect(row?.children[2].className).toMatch(/whitespace-nowrap/);
  expect(row?.children[3].className).toMatch(/whitespace-nowrap/);
});
it.each([
  ["2026-12-18", "2026-12-18"],
  ["2026-12-12T10:20:30.000Z", "2026-12-12"],
])("renders the order date as YYYY-MM-DD for createdAt %s", (createdAt, expectedDate) => {
  const listedOrder = { ...order, createdAt };
  render(<OrdersPresentation rows={[listedOrder]} products={[]} selected={listedOrder} onSelect={vi.fn()} onTransition={vi.fn()} />);
  expect(screen.getByText(expectedDate)).toBeTruthy();
});
it("shows the order display number O-### in place of a UUID order id", () => {
  const legacyOrder = { ...order, id: "6f1c2a0e-1111-4aaa-8bbb-000000000001", displayNumber: "O-004" };
  render(<OrdersPresentation rows={[legacyOrder]} products={[]} selected={legacyOrder} onSelect={vi.fn()} onTransition={vi.fn()} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes("仕入先"));
  expect(row?.children[0].textContent).toBe("O-004");
  expect(screen.queryByText(legacyOrder.id)).toBeNull();
});
it("places the current order status badge in each list row's status cell", () => {
  render(<OrdersPresentation rows={[order]} products={[]} selected={order} onSelect={vi.fn()} onTransition={vi.fn()} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.startsWith(`${order.id}${order.supplier}`));
  expect(row?.children).toHaveLength(5);
  expect(row?.children[4].textContent).toContain("承認待ち");
  expect(row?.children[4].className).toContain("rounded-full");
});
it("keeps the next-step label and action on one line", () => {
  render(<OrdersPresentation rows={[order]} products={[]} selected={order} onSelect={vi.fn()} onTransition={vi.fn()} />);
  const label = screen.getAllByText("次のステップ")[0];
  const button = screen.getAllByRole("button", { name: "発注済み" })[0];
  expect(label.className).toMatch(/whitespace-nowrap/);
  expect(button.className).toMatch(/whitespace-nowrap/);
});
it("keeps each order status badge on one line", () => {
  render(<OrdersPresentation rows={[order]} products={[]} selected={order} onSelect={vi.fn()} onTransition={vi.fn()} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.startsWith(`${order.id}${order.supplier}`));
  expect(row?.children[4].className).toMatch(/whitespace-nowrap/);
  const detailPanel = screen.getByText("次のステップ").closest("[class*='rounded-lg']") as HTMLElement;
  expect(within(detailPanel).getByText(order.status).className).toMatch(/whitespace-nowrap/);
});
it("pins the order list row with its number, supplier, date and amount", () => {
  const listedOrder = { ...order, id: "O-001", lines: [{ productId: "P-1", quantity: 2, unitPrice: 300 }] };
  render(<OrdersPresentation rows={[listedOrder]} products={[]} selected={listedOrder} onSelect={vi.fn()} onTransition={vi.fn()} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes("O-001"));
  expect(row).toHaveTextContent("O-001");
  expect(row).toHaveTextContent("仕入先");
  expect(row).toHaveTextContent("2026-12-18");
  expect(row).toHaveTextContent("¥600");
});
it("wraps the order detail next-step and status row inside the card", () => {
  render(<OrdersPresentation rows={[order]} products={[]} selected={order} onSelect={vi.fn()} onTransition={vi.fn()} />);
  const nextStep = screen.getByText("次のステップ");
  expect(nextStep.parentElement?.className).toMatch(/(?:^| )flex-wrap(?: |$)/);
});
