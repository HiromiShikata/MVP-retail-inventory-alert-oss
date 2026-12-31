import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ me: vi.fn(), login: vi.fn(), logout: vi.fn(), prefetchScreen: vi.fn() }));
vi.mock("../api/client", () => ({ api: apiMock }));
import { AuthGate } from "./index";

describe("AuthGate loading message", () => {
  it("shows a visible loading message while the session is being checked", () => {
    apiMock.me.mockReturnValue(new Promise(() => undefined));
    render(<AuthGate>{() => <div>children</div>}</AuthGate>);

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
  });
});
