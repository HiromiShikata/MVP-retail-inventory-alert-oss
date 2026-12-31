import { api, type RoleView } from "../../../api/client";

export const roleRepository = {
  list: (): Promise<RoleView[]> => api.roles(),
  create: api.createRole,
  update: api.updateRole,
  remove: api.deleteRole,
};
