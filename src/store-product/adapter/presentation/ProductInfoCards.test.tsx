import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { departmentKeyFromLabel, departmentLabel } from "../../../domain/entities";
import { ProductInfoCards } from "./ProductInfoCards";
import { storeProductStockFixture } from "./fixtures";

describe("ProductInfoCards department display", () => {
  it("keeps the existing product, JAN, and store values", () => {
    render(<ProductInfoCards data={storeProductStockFixture} />);

    expect(screen.getByText(storeProductStockFixture.productName)).toBeInTheDocument();
    expect(screen.getByText(storeProductStockFixture.productJan)).toBeInTheDocument();
    expect(screen.getByText(storeProductStockFixture.storeName)).toBeInTheDocument();
  });

  it.each(["book", "unclassified"])("renders %s as its Japanese department display name", (department) => {
    render(<ProductInfoCards data={{ ...storeProductStockFixture, department }} />);

    expect(screen.getByText(departmentLabel(departmentKeyFromLabel(department)))).toBeInTheDocument();
  });

  it.each([
    ["game", "ゲーム（中古）"],
    ["trading-card", "トレカ（中古）"],
  ] as const)("renders a used %s with its condition", (department, label) => {
    render(<ProductInfoCards data={{ ...storeProductStockFixture, department, condition: "used" }} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
