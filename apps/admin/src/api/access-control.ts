import type { AccessControlProvider } from '@refinedev/core';
import type { AdminRoleName } from '@tema/contracts';
import { isResourceName, RESOURCE_ROLES } from './resources.ts';

// Роли в интерфейсе (§11): модератору не показываем настройки, тариф, пользователей и журнал.
// Это только удобство — права проверяет admin API (403 `forbidden`).

/** Доступен ли ресурс роли. Без ресурса (главная, 404) — любому вошедшему. */
export function canAccess(role: AdminRoleName | undefined, resource: string | undefined): boolean {
  if (role === undefined) {
    return false;
  }
  if (resource === undefined || !isResourceName(resource)) {
    return true;
  }
  return RESOURCE_ROLES[resource].includes(role);
}

export function createAccessControlProvider(
  getRole: () => Promise<AdminRoleName | undefined>,
): AccessControlProvider {
  return {
    async can({ resource }) {
      const role = await getRole();
      return canAccess(role, resource)
        ? { can: true }
        : { can: false, reason: 'Раздел доступен только администратору' };
    },
    options: {
      buttons: { enableAccessControl: true, hideIfUnauthorized: true },
    },
  };
}
