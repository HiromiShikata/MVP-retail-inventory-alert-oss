import { departmentLabel, type Department } from "./entities";

type OrgUnitDisplayNameSource = { kind: string; name: string };
type OrgUnitGroupSource = OrgUnitDisplayNameSource & {
  id: string;
  parentId: string | null;
};

const departmentCodes: readonly Department[] = [
  "trading-card",
  "game",
  "hobby",
  "book",
  "magazine",
  "cd",
  "stationery",
  "goods",
  "gashapon",
];

export const orgUnitDisplayName = ({
  kind,
  name,
}: OrgUnitDisplayNameSource): string =>
  kind === "部署" && departmentCodes.includes(name as Department)
    ? departmentLabel(name as Department)
    : name;

const byId = (left: { id: string }, right: { id: string }): number =>
  left.id < right.id ? -1 : left.id > right.id ? 1 : 0;

export const departmentCanonicalIdMap = (
  units: readonly OrgUnitGroupSource[],
): Map<string, string> => {
  const standingIdByGroup = new Map<string, string>();
  const canonicalIds = new Map<string, string>();
  for (const unit of [...units].sort(byId)) {
    const isDepartmentCode =
      unit.kind === "部署" && departmentCodes.includes(unit.name as Department);
    if (!isDepartmentCode) {
      canonicalIds.set(unit.id, unit.id);
      continue;
    }
    const group = `${unit.parentId ?? ""}\u0000${orgUnitDisplayName(unit)}`;
    const standingId = standingIdByGroup.get(group) ?? unit.id;
    standingIdByGroup.set(group, standingId);
    canonicalIds.set(unit.id, standingId);
  }
  return canonicalIds;
};

export const withGroupedMemberships = (
  selectedIds: readonly string[],
  currentIds: readonly string[],
  canonicalIds: ReadonlyMap<string, string>,
): string[] => {
  const canonicalOf = (id: string) => canonicalIds.get(id) ?? id;
  const selectedGroups = new Set(selectedIds.map(canonicalOf));
  return [
    ...new Set([
      ...selectedIds,
      ...currentIds.filter((id) => selectedGroups.has(canonicalOf(id))),
    ]),
  ];
};
