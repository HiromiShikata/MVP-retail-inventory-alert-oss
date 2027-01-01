import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GoogleTrendPanel } from "./GoogleTrendPanel";

describe("Google Trend fetch date", () => {
  it("displays the date attached to the fetched values", () => {
    render(<GoogleTrendPanel trend={{ state: "ok", term: "fictional-search-term", fetchedAt: "2026-12-30T03:00:00.000Z", weeks: [{ weekStart: "2026-12-21", value: 42 }] }} />);
    expect(screen.getByText((_, element) => element?.textContent === "出典: Google トレンド　取得日 2026-12-30")).toBeInTheDocument();
  });
});
