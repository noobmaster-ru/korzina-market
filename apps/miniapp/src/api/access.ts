import type { AccessDto } from '@tema/contracts';

/**
 * Есть ли доступ по данным bootstrap (§8.1): сервер уже посчитал `state` и `until`, клиент только
 * сверяет `until` с часами — доступ мог закончиться, пока приложение открыто. Решает всё равно
 * сервер: без доступа закрытые маршруты отвечают 402 (§6.2).
 */
export function hasAccessNow(access: AccessDto, now = Date.now()): boolean {
  return access.state !== 'inactive' && access.until !== null && Date.parse(access.until) > now;
}
