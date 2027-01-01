import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "../server/domain/types";

const { api, productsPromise } = vi.hoisted(() => {
  let resolveProducts: (products: Product[]) => void = () => {};
  const productsPromise = new Promise<Product[]>((resolve) => {
    resolveProducts = resolve;
  });
  return {
    api: {
      me: vi.fn().mockResolvedValue({ permissions: [] }),
      products: vi.fn(() => productsPromise),
      netTrend: vi.fn().mockResolvedValue({ state: "noTerm" }),
      amountOutlook: vi.fn().mockResolvedValue([]),
      productAmountOutlook: vi.fn().mockResolvedValue(null),
      demandForecast: vi.fn().mockResolvedValue({
        trend: { state: "noTerm" },
        forecast: {
          annualDaily: null,
          regularDaily: null,
          correction: { state: "noData" },
          correctedDaily: null,
        },
      }),
      updateNetTrendTerm: vi.fn(),
    },
    productsPromise: {
      resolve: resolveProducts,
    },
  };
});

vi.mock("../api/client", () => ({ api }));

import Products from "./index";

const product: Product = {
  id: "P-001",
  name: "対象商品",
  code: "C-001",
  jan: "4900000000000",
  department: "book",
  condition: "new",
  price: 100,
  leadTimeDays: 1,
  safetyStock: 1,
  targetStock: 1,
};

describe("Products initial selection", () => {
  it("shows both detail panels when products arrive after the first render", async () => {
    render(<Products demandForecastEnabled />);

    productsPromise.resolve([product]);

    await waitFor(() => expect(screen.getByRole("button", { name: /対象商品/ })).toBeInTheDocument());
    expect(screen.getByText("Google トレンド 週次（52週）")).toBeInTheDocument();
    expect(screen.getByText("需要予測")).toBeInTheDocument();
  });
});
