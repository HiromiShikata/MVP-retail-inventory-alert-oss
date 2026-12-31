import { describe, expect, it } from "vitest";
import {
  departmentCanonicalIdMap,
  withGroupedMemberships,
} from "./orgUnitDisplayName";

type Unit = { id: string; name: string; kind: string; parentId: string | null };

const store = (id: string): Unit => ({
  id,
  name: id,
  kind: "店舗",
  parentId: "OU-T",
});
const department = (id: string, name: string, parentId: string): Unit => ({
  id,
  name,
  kind: "部署",
  parentId,
});

describe("departmentCanonicalIdMap", () => {
  it.each([
    {
      case: "book and magazine under one store share the display name 本・コミック",
      units: [
        store("OU-S-001"),
        department("OU-S-001-magazine", "magazine", "OU-S-001"),
        department("OU-S-001-book", "book", "OU-S-001"),
      ],
      expected: {
        "OU-S-001": "OU-S-001",
        "OU-S-001-magazine": "OU-S-001-book",
        "OU-S-001-book": "OU-S-001-book",
      },
    },
    {
      case: "the same department code under two stores stays separate",
      units: [
        store("OU-S-001"),
        store("OU-S-002"),
        department("OU-S-001-book", "book", "OU-S-001"),
        department("OU-S-002-book", "book", "OU-S-002"),
      ],
      expected: {
        "OU-S-001": "OU-S-001",
        "OU-S-002": "OU-S-002",
        "OU-S-001-book": "OU-S-001-book",
        "OU-S-002-book": "OU-S-002-book",
      },
    },
    {
      case: "two user-named departments with one name are not merged",
      units: [
        store("OU-S-001"),
        department("OU-S-001-a", "文庫", "OU-S-001"),
        department("OU-S-001-b", "文庫", "OU-S-001"),
      ],
      expected: {
        "OU-S-001": "OU-S-001",
        "OU-S-001-a": "OU-S-001-a",
        "OU-S-001-b": "OU-S-001-b",
      },
    },
  ])("$case", ({ units, expected }) => {
    expect(Object.fromEntries(departmentCanonicalIdMap(units))).toEqual(
      expected,
    );
  });
});

describe("withGroupedMemberships", () => {
  const canonicalIds = new Map([
    ["OU-S-001-magazine", "OU-S-001-book"],
    ["OU-S-001-book", "OU-S-001-book"],
    ["OU-S-001-game", "OU-S-001-game"],
  ]);

  it.each([
    {
      case: "keeps the second code of a selected department group",
      selected: ["OU-S-001-book"],
      current: ["OU-S-001-magazine"],
      expected: ["OU-S-001-book", "OU-S-001-magazine"],
    },
    {
      case: "drops the second code when its group is deselected",
      selected: ["OU-S-001-game"],
      current: ["OU-S-001-magazine"],
      expected: ["OU-S-001-game"],
    },
    {
      case: "adds a selection without a current membership unchanged",
      selected: ["OU-S-001-game"],
      current: [],
      expected: ["OU-S-001-game"],
    },
    {
      case: "returns no unit when nothing is selected",
      selected: [],
      current: ["OU-S-001-magazine"],
      expected: [],
    },
  ])("$case", ({ selected, current, expected }) => {
    expect(withGroupedMemberships(selected, current, canonicalIds)).toEqual(
      expected,
    );
  });
});
