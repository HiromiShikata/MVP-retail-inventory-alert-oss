import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NetTrendPanel } from "./NetTrendPanel";

const weeks = Array.from({ length: 12 }, (_, index) => ({ weekStart: `2026-09-${String(28 + index).padStart(2, "0")}`, views: index + 1 }));
const posts = weeks.map((week, index) => ({ weekStart: week.weekStart, count: index === 4 ? 10000 : index === 0 ? 54 : 10, capped: index === 4 }));
const state = { status: "loaded" as const, view: { state: "ok" as const, term: "PlayStation 5", weeks, posts, changeRatePercent: -9.8 } };

describe("NetTrendPanel", () => {
  it("renders heading, source, term, twelve points and the change footer", () => {
    render(<NetTrendPanel state={state} canEditTerm={false} onSaveTerm={vi.fn()} />);
    expect(screen.getByText("ネットの話題（週ごと）")).toBeInTheDocument(); expect(screen.getByText("Wikipedia の閲覧数")).toBeInTheDocument(); expect(screen.getByText("Bluesky の投稿数")).toBeInTheDocument(); expect(screen.getByText("検索語 PlayStation 5")).toBeInTheDocument(); expect(screen.getByText("前週比 -9.8%")).toBeInTheDocument(); expect(screen.getByText("10000 以上")).toBeInTheDocument(); expect(screen.getByText("54")).toBeInTheDocument(); expect(screen.queryByText("上限以上")).not.toBeInTheDocument(); expect(screen.getAllByRole("img").length).toBeGreaterThanOrEqual(2);
  });
  it("shows 該当なし without any chart when no source has values", () => { render(<NetTrendPanel state={{ status: "loaded", view: { state: "noValues", term: "term" } }} canEditTerm={false} onSaveTerm={vi.fn()} />); expect(screen.getByText("該当なし")).toBeInTheDocument(); expect(screen.getByText("検索語 term")).toBeInTheDocument(); expect(screen.queryByRole("img")).not.toBeInTheDocument(); });
  it("shows 該当なし for Wikipedia when the article is not found and still charts Bluesky", () => { render(<NetTrendPanel state={{ status: "loaded", view: { state: "ok", term: "term", weeks: null, posts, changeRatePercent: null } }} canEditTerm={false} onSaveTerm={vi.fn()} />); expect(screen.getByText("該当なし")).toBeInTheDocument(); expect(screen.queryByLabelText("Wikipedia の閲覧数")).not.toBeInTheDocument(); expect(screen.getByLabelText("Bluesky の投稿数")).toBeInTheDocument(); expect(screen.queryByText(/前週比/)).not.toBeInTheDocument(); });
  it("does not show 該当なし while loading and shows failure text", () => { const { rerender } = render(<NetTrendPanel state={{ status: "loading" }} canEditTerm={false} onSaveTerm={vi.fn()} />); expect(screen.queryByText("該当なし")).not.toBeInTheDocument(); rerender(<NetTrendPanel state={{ status: "failed", message: "failed" }} canEditTerm={false} onSaveTerm={vi.fn()} />); expect(screen.getByText("failed")).toBeInTheDocument(); });
  it("shows no edit input without permission and saves trimmed input with empty as null", () => { const save = vi.fn(); const { rerender } = render(<NetTrendPanel state={state} canEditTerm={false} onSaveTerm={save} />); expect(screen.queryByLabelText("検索語")).not.toBeInTheDocument(); rerender(<NetTrendPanel state={state} canEditTerm onSaveTerm={save} />); const input = screen.getByLabelText("検索語"); fireEvent.change(input, { target: { value: "  Nintendo Switch  " } }); fireEvent.click(screen.getByRole("button", { name: /保存/ })); expect(save).toHaveBeenCalledWith("Nintendo Switch"); fireEvent.change(input, { target: { value: "   " } }); fireEvent.click(screen.getByRole("button", { name: /保存/ })); expect(save).toHaveBeenCalledWith(null); });
  it("keeps the save button on one line and stops it shrinking beside the term input", () => { render(<NetTrendPanel state={state} canEditTerm onSaveTerm={vi.fn()} />); const button = screen.getByRole("button", { name: "保存" }); expect(button).toHaveClass("shrink-0"); expect(button).toHaveClass("whitespace-nowrap"); });
});
