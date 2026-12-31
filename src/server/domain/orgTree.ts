export type OrgUnit = { id: string; tenantId: string; parentId: string | null; name: string; kind: string };

export const descendantIds = (units: readonly OrgUnit[], rootIds: readonly string[]): string[] => {
  const children = new Map<string, string[]>();
  for (const unit of units) {
    if (unit.parentId !== null) children.set(unit.parentId, [...(children.get(unit.parentId) ?? []), unit.id]);
  }
  const result: string[] = [];
  const seen = new Set<string>();
  const pending = [...rootIds];
  while (pending.length) {
    const id = pending.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    pending.push(...(children.get(id) ?? []));
  }
  return result;
};

export const resolveVisibleNodeIds = (input: { units: readonly OrgUnit[]; affiliatedIds: readonly string[]; tenantId: string | null; crossTenant: boolean }): string[] => {
  if (input.crossTenant) return input.units.map(unit => unit.id);
  if (input.tenantId === null) return [];
  const tenantUnits = input.units.filter(unit => unit.tenantId === input.tenantId);
  const ids = new Set(tenantUnits.map(unit => unit.id));
  return descendantIds(tenantUnits, input.affiliatedIds.filter(id => ids.has(id)));
};
