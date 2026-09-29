import { BlockList, isIP } from 'node:net';
import { type YooNotification, yooNotificationSchema } from './schemas.ts';

// Вебхуки ЮKassa (PLAN §8.3 п. 6, §15): принимаем только с адресов ЮKassa, тело — лишь повод
// спросить платёж заново (GET — источник истины). Список — из документации ЮKassa
// («Входящие уведомления», раздел про IP-адреса).

export const YOOKASSA_WEBHOOK_NETWORKS = [
  '185.71.76.0/27',
  '185.71.77.0/27',
  '77.75.153.0/25',
  '77.75.156.11',
  '77.75.156.35',
  '77.75.154.128/25',
  '2a02:5180::/32',
] as const;

/** Проверка IP по списку адресов и подсетей (IPv4 и IPv6, IPv4 в IPv6-записи `::ffff:`). */
export function createIpAllowlist(networks: readonly string[]): (ip: string) => boolean {
  const list = new BlockList();
  for (const network of networks) {
    const [address = '', prefix] = network.split('/');
    const family = isIP(address) === 6 ? 'ipv6' : 'ipv4';
    if (prefix === undefined) list.addAddress(address, family);
    else list.addSubnet(address, Number(prefix), family);
  }
  return (ip) => {
    const plain = ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
    const version = isIP(plain);
    if (version === 0) return false;
    return list.check(plain, version === 6 ? 'ipv6' : 'ipv4');
  };
}

export const isYooKassaIp = createIpAllowlist(YOOKASSA_WEBHOOK_NETWORKS);

/** Разбор тела уведомления; `null` — не уведомление ЮKassa. */
export function parseNotification(body: unknown): YooNotification | null {
  const parsed = yooNotificationSchema.safeParse(body);
  return parsed.success ? parsed.data : null;
}
