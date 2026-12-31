import { api, type ManagedUser, type OrgUnit } from "../../../api/client";

export const userRepository = {
  me: () => api.me(),
  list: (): Promise<ManagedUser[]> => api.users(),
  units: (): Promise<OrgUnit[]> => api.orgUnits(),
  invite: api.inviteUser,
  update: api.updateUser,
  disable: (id: string, disabled: boolean) => api.updateUser(id, { disabled }),
};
