import type { PaymentProvider } from '@tema/platform';
import type { TransactionalJobs } from '../jobs.ts';

// Зависимости оплаты в API (PLAN §8.3; этап 5.2). Собирает src/main.ts; в тестах — подменный
// сервер ЮKassa (@tema/yookassa/testing) и запись задач.

export interface YooKassaDeps {
  readonly provider: PaymentProvider;
  /** `confirmation.return_url` и ссылка «Вернуться в Telegram» на страницах `/pay`. */
  readonly returnUrl: string;
}

export interface BillingDeps {
  /** Задачи в транзакции: вебхук → `yookassa.process_event`. */
  readonly jobs: TransactionalJobs;
  /** `null` — ЮKassa не настроена: оплата картой в Mini App недоступна. */
  readonly yookassa: YooKassaDeps | null;
  /** Ключ подписи ссылок редиректора (`payLinkKey`, src/billing/pay-link.ts). */
  readonly payLinkKey: Buffer;
  /** Проверка IP уведомлений; по умолчанию — подсети ЮKassa (`isYooKassaIp`). */
  readonly webhookIpAllowed?: (ip: string) => boolean;
}
