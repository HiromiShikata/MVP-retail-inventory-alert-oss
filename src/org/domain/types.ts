export type OrgUnit = {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
  tenantId: string;
};
