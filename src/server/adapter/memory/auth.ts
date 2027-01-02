import type { AuthDeps, SessionRecord, User } from "../../usecases/ports";
import type { OrgUnit } from "../../domain/orgTree";
import type { PermissionId } from "../../domain/permissions";
import type { Placement } from "../../domain/placement";
import { MemoryTwoFactorRepository } from "./twoFactor";
export class MemoryAuthDeps implements AuthDeps {
  twoFactor = new MemoryTwoFactorRepository();
  private readonly userData = new Map<string, User>();
  private readonly sessionData = new Map<string, SessionRecord>();
  private readonly roleData = new Map<
    string,
    { id: string; name: string; permissions: PermissionId[] }
  >();
  private readonly tenantData = new Map<string, { id: string; name: string }>();
  private readonly orgUnitData = new Map<string, OrgUnit>();
  private readonly affiliationData = new Map<string, Set<string>>();
  private readonly placementData = new Map<string, Placement>();
  users = {
    get: async (id: string) => this.userData.get(id),
    upsert: async (user: User) => {
      this.userData.set(user.id, user);
    },
    updatePasswordHashIfCurrent: async (id: string, expectedHash: string, newHash: string) => {
      const current = this.userData.get(id);
      if (!current || current.passwordHash !== expectedHash) return false;
      this.userData.set(id, { ...current, passwordHash: newHash });
      return true;
    },
  };
  sessions = {
    create: async (tokenHash: string, record: SessionRecord) => {
      this.sessionData.set(tokenHash, record);
    },
    get: async (tokenHash: string) => this.sessionData.get(tokenHash),
    getUser: async (tokenHash: string) => {
      const record = this.sessionData.get(tokenHash);
      const user = record && this.userData.get(record.userId);
      return record && user ? { record, user } : undefined;
    },
    delete: async (tokenHash: string) => {
      this.sessionData.delete(tokenHash);
    },
    deleteForUser: async (userId: string) => {
      for (const [tokenHash, record] of this.sessionData)
        if (record.userId === userId) this.sessionData.delete(tokenHash);
    },
  };
  loadAccessContextData = async (user: User) => ({
    role: user.roleId ? await this.roles.get(user.roleId) : undefined,
    permissions: user.roleId ? await this.roles.permissionsOf(user.roleId) : [],
    units: await this.orgUnits.listAll(),
    affiliatedUnitIds: await this.orgUnits.affiliatedUnitIds(user.id),
    placement: user.tenantId ? await this.orgUnits.placement(user.tenantId) : { storeNodeIds: new Map(), departmentNodeIds: new Map() },
  });
  roles = {
    permissionsOf: async (roleId: string) =>
      this.roleData.get(roleId)?.permissions ?? [],
    get: async (roleId: string) => {
      const role = this.roleData.get(roleId);
      return role ? { id: role.id, name: role.name } : undefined;
    },
  };
  tenants = {
    get: async (id: string) => this.tenantData.get(id),
    list: async () => [...this.tenantData.values()],
  };
  orgUnits = {
    listAll: async () => [...this.orgUnitData.values()],
    affiliatedUnitIds: async (userId: string) => [
      ...(this.affiliationData.get(userId) ?? []),
    ],
    placement: async (tenantId: string) =>
      this.placementData.get(tenantId) ?? {
        storeNodeIds: new Map(),
        departmentNodeIds: new Map(),
      },
  };
  addTenant(tenant: { id: string; name: string }) {
    this.tenantData.set(tenant.id, tenant);
  }
  addRole(roleId: string, name: string, permissions: PermissionId[]) {
    this.roleData.set(roleId, { id: roleId, name, permissions });
  }
  addOrgUnit(unit: OrgUnit) {
    this.orgUnitData.set(unit.id, unit);
  }
  setPlacement(tenantId: string, placement: Placement) {
    this.placementData.set(tenantId, placement);
  }
  affiliate(userId: string, nodeId: string) {
    const ids = this.affiliationData.get(userId) ?? new Set<string>();
    ids.add(nodeId);
    this.affiliationData.set(userId, ids);
  }
  unaffiliate(userId: string, nodeId: string) {
    this.affiliationData.get(userId)?.delete(nodeId);
  }
}
