import type { PaymentProvider } from '@tema/platform';
import type { Api } from 'grammy';
import type { TransactionalJobs } from '../jobs.ts';

// Зависимости оплаты в API (PLAN §8.3, §8.4; этапы 5.2, 5.4). Собирает src/main.ts; в тестах —
// подменный сервер ЮKassa (@tema/yookassa/testing), Bot API без сети и запись задач.

export interface YooKassaDeps {
  readonly provider: PaymentProvider;
  /** `confirmation.return_url` и ссылка «Вернуться в Telegram» на страницах `/pay`. */
  readonly returnUrl: string;
}

export interface BillingDeps {
  /** Задачи в транзакции: вебхук → `yookassa.process_event`, отмена Stars → `stars.cancel`. */
  readonly jobs: TransactionalJobs;
  /** `null` — ЮKassa не настроена: оплата картой в Mini App недоступна. */
  readonly yookassa: YooKassaDeps | null;
  /** Bot API для счёта Stars (§8.4 п. 1); `null` — оплата звёздами в Mini App недоступна. */
  readonly stars: { readonly api: Api } | null;
  /** Ключ подписи ссылок редиректора (`payLinkKey`, src/billing/pay-link.ts). */
  readonly payLinkKey: Buffer;
  /** Проверка IP уведомлений; по умолчанию — подсети ЮKassa (`isYooKassaIp`). */
  readonly webhookIpAllowed?: (ip: string) => boolean;
}
