import { departmentKeyFromLabel } from "../../domain/entities";

export type Placement = { storeNodeIds: ReadonlyMap<string, string>; departmentNodeIds: ReadonlyMap<string, ReadonlyMap<string, string>> };
export const nodeForStoreProduct = (placement: Placement, storeId: string, productDepartment: string): string | null => {
  const departmentNodes = placement.departmentNodeIds.get(storeId);
  const exactNode = departmentNodes?.get(productDepartment);
  if (exactNode) return exactNode;
  const canonicalDepartment = departmentKeyFromLabel(productDepartment);
  return departmentNodes?.get(canonicalDepartment) ?? (productDepartment === "magazine" ? departmentNodes?.get("book") : null) ?? placement.storeNodeIds.get(storeId) ?? null;
};
