import { api, type OrgUnit } from "../../../api/client";
export const orgRepository = {
  list: (): Promise<OrgUnit[]> => api.orgUnits(),
  create: api.createOrgUnit,
  rename: api.renameOrgUnit,
  move: api.moveOrgUnit,
  remove: api.deleteOrgUnit,
  users: api.users,
  stores: api.orgStores,
  linkStore: api.linkStoreOrgUnit,
};
