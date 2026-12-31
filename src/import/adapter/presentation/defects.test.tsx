import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ImportPresentation from "./index";
describe("import field layout", () => it("renders each label immediately before its own control", () => {
  render(<ImportPresentation kind="sales" headers={[]} mapping={{}} result={undefined} onKind={vi.fn()} onFile={vi.fn()} onMapping={vi.fn()} onRun={vi.fn()} />);
  const kind = screen.getByText("種類"); const file = screen.getByText("ファイル");
  expect(kind.nextElementSibling?.querySelector("select")).toBeTruthy();
  expect(file.nextElementSibling?.querySelector("input[type=file]")).toBeTruthy();
}));
