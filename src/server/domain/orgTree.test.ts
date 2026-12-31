import { describe, expect, it } from "vitest";
import { descendantIds, resolveVisibleNodeIds } from "./orgTree";
import type { OrgUnit } from "./orgTree";

const units: OrgUnit[] = [
  { id: "R", tenantId: "A", parentId: null, name: "root", kind: "root" },
  { id: "X", tenantId: "A", parentId: "R", name: "x", kind: "branch" },
  { id: "X1", tenantId: "A", parentId: "X", name: "x1", kind: "leaf" },
  { id: "X1a", tenantId: "A", parentId: "X1", name: "x1a", kind: "leaf" },
  { id: "X2", tenantId: "A", parentId: "X", name: "x2", kind: "leaf" },
  { id: "Y", tenantId: "A", parentId: "R", name: "y", kind: "branch" },
  { id: "Y1", tenantId: "A", parentId: "Y", name: "y1", kind: "leaf" },
  { id: "S", tenantId: "B", parentId: null, name: "s", kind: "root" },
  { id: "S1", tenantId: "B", parentId: "S", name: "s1", kind: "leaf" },
];

const visible = (affiliatedIds: string[], tenantId: string | null = "A", crossTenant = false) =>
  new Set(resolveVisibleNodeIds({ units, affiliatedIds, tenantId, crossTenant }));

describe("org tree scope resolution", () => {
  it("case 01: includes every descendant of one affiliated node", () => {
    expect(visible(["X"])).toEqual(new Set(["X", "X1", "X1a", "X2"]));
  });

  it("case 02: combines affiliations from separate branches", () => {
    expect(visible(["X1", "Y"])).toEqual(new Set(["X1", "X1a", "Y", "Y1"]));
  });

  it("case 03: deduplicates overlapping affiliations", () => {
    expect(visible(["X", "X1"])).toEqual(new Set(["X", "X1", "X1a", "X2"]));
  });

  it("case 04: includes all tenant nodes from a root affiliation", () => {
    expect(visible(["R"])).toEqual(new Set(["R", "X", "X1", "X1a", "X2", "Y", "Y1"]));
  });

  it("case 05: returns no nodes without an affiliation", () => {
    expect(visible([])).toEqual(new Set());
  });

  it("case 06: traverses a twenty-level chain to its bottom node", () => {
    const chain = Array.from({ length: 20 }, (_, index) => ({
      id: `L${index}`,
      tenantId: "A",
      parentId: index === 0 ? null : `L${index - 1}`,
      name: `level-${index}`,
      kind: "arbitrary",
    }));
    expect(resolveVisibleNodeIds({ units: chain, affiliatedIds: ["L0"], tenantId: "A", crossTenant: false })).toContain("L19");
    const longChain = Array.from({ length: 10000 }, (_, index) => ({
      id: `D${index}`,
      tenantId: "A",
      parentId: index === 0 ? null : `D${index - 1}`,
      name: "node",
      kind: "node",
    }));
    expect(descendantIds(longChain, ["D0"])).toHaveLength(10000);
  });

  it("case 07: includes a node added below an in-scope node", () => {
    const extended = [...units, { id: "X1b", tenantId: "A", parentId: "X1", name: "new", kind: "new-kind" }];
    expect(resolveVisibleNodeIds({ units: extended, affiliatedIds: ["X"], tenantId: "A", crossTenant: false })).toContain("X1b");
  });

  it("case 08: follows nodes when they move across the scope boundary", () => {
    const moved = units.map(unit => unit.id === "X2" ? { ...unit, parentId: "Y" } : unit);
    const entered = moved.map(unit => unit.id === "Y1" ? { ...unit, parentId: "X" } : unit);
    const afterMove = visible(["X"]);
    expect(resolveVisibleNodeIds({ units: moved, affiliatedIds: ["X"], tenantId: "A", crossTenant: false })).not.toContain("X2");
    expect(resolveVisibleNodeIds({ units: entered, affiliatedIds: ["X"], tenantId: "A", crossTenant: false })).toContain("Y1");
    expect(afterMove).toContain("X2");
  });

  it("case 10: replacing every node's name and kind leaves the resolved scope unchanged", () => {
    const relabelings: Array<(unit: OrgUnit, index: number) => OrgUnit> = [
      (unit) => ({ ...unit, name: "会社", kind: "店舗" }),
      (unit, index) => ({ ...unit, name: `部署-${index}`, kind: "" }),
      (unit) => ({ ...unit, name: unit.kind, kind: unit.name }),
      (unit, index) => ({ ...unit, name: "🙂 any string\nwith spaces", kind: String(index) }),
      (unit) => ({ ...unit, name: "root", kind: "root" }),
    ];
    const affiliations = [["R"], ["X"], ["X1", "Y"], ["X", "X1"], ["Y1"], ["S"], []];
    const scopeIds = (tree: OrgUnit[], affiliatedIds: string[]) =>
      resolveVisibleNodeIds({ units: tree, affiliatedIds, tenantId: "A", crossTenant: false }).sort();
    for (const relabel of relabelings) {
      const relabeled = units.map(relabel);
      expect(relabeled.some((unit, index) => unit.name !== units[index].name || unit.kind !== units[index].kind)).toBe(true);
      for (const affiliatedIds of affiliations) {
        expect(scopeIds(relabeled, affiliatedIds)).toEqual(scopeIds(units, affiliatedIds));
      }
    }
  });

  it("case 11: superuser scope includes nodes from every tenant", () => {
    expect(visible([], null, true)).toEqual(new Set(units.map(unit => unit.id)));
  });

  it("case 12: ignores an affiliation to another tenant", () => {
    expect(visible(["S", "S1"])).toEqual(new Set());
  });

});
