import type { AccessDto } from '@tema/contracts';
import { ApiError } from './client.ts';

/**
 * Есть ли доступ по данным bootstrap (§8.1): сервер уже посчитал `state` и `until`, клиент только
 * сверяет `until` с часами — доступ мог закончиться, пока приложение открыто. Решает всё равно
 * сервер: без доступа закрытые маршруты отвечают 402 (§6.2).
 */
export function hasAccessNow(access: AccessDto, now = Date.now()): boolean {
  return access.state !== 'inactive' && access.until !== null && Date.parse(access.until) > now;
}

/**
 * Ответ 402 (§6.2, правило paywall 5): доступа нет — вместо данных открывается шторка оплаты
 * [решение 11]. Её данные (цены, способы оплаты) те же, что в bootstrap (`payments`).
 */
export function isPaymentRequired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 402;
}
