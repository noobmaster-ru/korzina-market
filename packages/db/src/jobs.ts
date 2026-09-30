import { CompiledQuery, type Kysely, sql } from 'kysely';
import type { NotificationKind } from './enums.ts';
import type { DB } from './generated/db.ts';

// Очереди pg-boss (PLAN §10) и формы их данных. Лежат в @tema/db, потому что его импортируют
// и тот, кто ставит задачу (apps/api, apps/bot), и тот, кто её выполняет (apps/worker): задача
// ставится в той же БД, часто в той же транзакции, что и запись (§3, §4 принцип 4, pg-boss).
// Здесь имена, TS-формы и постановка в транзакции Kysely; валидация данных задачи (zod) — у
// обработчика в worker.

/** Имена очередей pg-boss. Остальные (§10) добавляются вместе со своими этапами. */
export const JOB_QUEUES = {
  /** sharp (EXIF, ≤ 2048 px), sha256-ключ, ThumbHash, прогрев пресетов imgproxy (§10, этап 1.2). */
  imagesProcess: 'images.process',
  /** Курс KZT раз в час: ЦБ РФ, фолбэк Нацбанк РК (§8.5, этап 1.5). */
  fxFetch: 'fx.fetch',
  /** Фото пользователя из Telegram → S3: первый вход и раз в неделю (§5.4, §10, этап 3.7). */
  avatarsFetch: 'avatars.fetch',
  /** Прежние фото пользователей — из S3, если на них больше никто не ссылается (§5.4, §10). */
  avatarsCleanup: 'avatars.cleanup',
  /**
   * Профиль бота в Telegram: описание, короткое описание, команды, кнопка меню (§5.2, §7.1,
   * этап 4.1). Worker ставит задачу при старте и раз в сутки, admin API — после правки профиля.
   */
  botProfileSync: 'bot.profile_sync',
  /**
   * Сообщения бота (§7.2, §7.3, этап 4.6): все сообщения — B1–B4, ответы на кнопки и команды,
   * ссылка в канал — отправляет worker через общий лимитер. Очередь с NOTIFY: worker
   * просыпается сразу, ответ на апдейт уходит без задержки опроса (решение 29.09.2026).
   */
  outboxDispatch: 'outbox.dispatch',
  /** FAQ бота B3 через ≈11 минут после старта триала, один раз на пользователя (§7.2, §10). */
  botFaq: 'bot.faq',
  /**
   * Переходы `users.access_state` (§8.1, §10, этап 4.3): по событию (`user_id`) и раз в 5 минут
   * по расписанию (без данных) — доступ кончается сам, по времени.
   */
  accessRecompute: 'access.recompute',
  /**
   * Закрытый канал (§7.4, этап 4.5): одноразовая ссылка, когда у пользователя появился доступ, —
   * ставят старт триала (apps/bot), `access.recompute` и оплата (`applyPayment`, этап 5.1: B6 со
   * ссылкой внутри).
   */
  channelInvite: 'channel.invite',
  /** Доступ закончился: удалить из канала (unban) и отозвать неиспользованные ссылки (§7.4). */
  channelKick: 'channel.kick',
  /** Вход по ссылке бота (апдейт `chat_member`): отметить вход и сразу отозвать ссылку (§7.4). */
  channelRevoke: 'channel.revoke',
  /**
   * Ссылка на оплату в боте (§7.2 B5, §8.3 п. 3–4; этап 5.2): бот записал строку `payments`,
   * worker создаёт платёж ЮKassa и ставит B5. «🔁 Обновить ссылку» — с `supersedes`.
   */
  yookassaCreateLink: 'yookassa.create_link',
  /** Уведомление ЮKassa (§8.3 п. 6): API записал `webhook_events`, worker делает GET и applyPayment. */
  yookassaProcessEvent: 'yookassa.process_event',
  /** Сверка раз в 2 минуты: платежи `creating`/`pending` младше 70 минут (§8.3 п. 7). */
  yookassaReconcilePending: 'yookassa.reconcile_pending',
  /** Сверка раз в сутки: список платежей ЮKassa ↔ `metadata.payment_row_id` (§8.3 п. 7). */
  yookassaReconcileDaily: 'yookassa.reconcile_daily',
  /**
   * Возврат (§8.3 п. 8–9): строка `refunds` (`pending`) — дубль оплаты (applyPayment) или
   * админка; worker отправляет его провайдеру и, когда он прошёл, откатывает период.
   */
  billingRefund: 'billing.refund',
  /**
   * Автосписания (§8.3 «Автопродление», этап 5.3): раз в 10 минут, одна задача за раз —
   * подписки ЮKassa с `next_charge_at <= now`; повторы D+1/3/5 ставит исход отказа.
   */
  billingChargeDue: 'billing.charge_due',
  /**
   * Stars (§8.4, этап 5.4): бот записал апдейт (`successful_payment`, `refunded_payment`,
   * `subscription`) в `webhook_events`, worker применяет его — applyPayment, возврат, флаг
   * автопродления.
   */
  starsProcessEvent: 'stars.process_event',
  /** Отменить автопродление подписки Stars у Telegram (`editUserStarSubscription`). */
  starsCancel: 'stars.cancel',
  /** Сверка раз в сутки: `getStarTransactions` ↔ платежи и возвраты (§8.4 п. 5). */
  starsReconcile: 'stars.reconcile',
} as const;

export type JobQueue = (typeof JOB_QUEUES)[keyof typeof JOB_QUEUES];

/**
 * Данные `images.process`. `upload_key` — ключ загрузки админки в S3 (Uppy, §11).
 * - `product_image`: строка `product_images` уже создана в статусе `pending` с `upload_key`;
 *   обработчик заполняет `s3_key`, размеры, ThumbHash и ставит `ready` (или `failed` + `error`).
 * - `supplier_avatar`, `category_image`, `tile_image`, `bot_banner`: своей строки у картинки нет.
 *   CatalogWriter (баннер бота — admin API, apps/api/src/admin/bot.ts) ставит ожидаемую загрузку
 *   (`suppliers.avatar_upload_key`, `categories.image_upload_key`, `tiles.image_upload_key`,
 *   `bot_assets.upload_key`) в той же транзакции, что и задачу, и обнуляет её при удалении
 *   картинки (миграции 20260927100300, 20260929110000). Worker пишет результат, только если
 *   `upload_key` задачи совпадает с этим ключом (под FOR UPDATE), и обнуляет его после записи
 *   или окончательной ошибки: старая задача не перезапишет более новую или удалённую картинку.
 * - `product_hot`: товар стал Hot — прогреть пресет `hot` у готовых фото, без повторной
 *   обработки. Ставит CatalogWriter при переходе `is_hot` false → true (§5.4, 9326).
 * После записи — прогрев пресетов в imgcache. `app_settings.catalog_version` поднимает
 * триггер БД при COMMIT (миграция 20260927100100), вручную не нужно.
 */
export type ImagesProcessJob =
  | { readonly target: 'product_image'; readonly image_id: string }
  | {
      readonly target: 'supplier_avatar';
      readonly supplier_id: string;
      readonly upload_key: string;
    }
  | { readonly target: 'category_image'; readonly category_id: string; readonly upload_key: string }
  | { readonly target: 'tile_image'; readonly tile_id: string; readonly upload_key: string }
  /** Баннер сообщения бота (`bot_assets.key`, §12.8): ожидаемая загрузка — `bot_assets.upload_key`. */
  | { readonly target: 'bot_banner'; readonly banner: string; readonly upload_key: string }
  /** Товар стал Hot: прогреть пресет `hot` у готовых фото, без повторной обработки. */
  | { readonly target: 'product_hot'; readonly product_id: string };

/** `fx.fetch` без данных: запускается по расписанию (`boss.schedule`, раз в час). */
export type FxFetchJob = Record<string, never>;

/**
 * Данные `avatars.fetch`: identity пользователя (`user_identities.id`). Ставит bootstrap, если
 * фото ещё не проверяли или проверяли больше недели назад; worker спрашивает Telegram
 * (`getUserProfilePhotos`), кладёт фото в S3 и пишет `avatar_*`, а без фото — очищает их.
 */
export interface AvatarsFetchJob {
  readonly identity_id: string;
}

/**
 * `avatars.cleanup` без данных: запускается по расписанию и разбирает таблицу `avatar_cleanup`
 * (ключи ставит триггер БД, когда строка перестаёт ссылаться на фото; миграция 20260928100000).
 */
export type AvatarsCleanupJob = Record<string, never>;

/**
 * `bot.profile_sync` без данных: профиль собирается из текущих текстов бота, каталога и
 * MINIAPP_URL worker. Одна задача в очереди и одна в работе (политика `stately`): правки подряд
 * не множат запросы к Telegram.
 */
export type BotProfileSyncJob = Record<string, never>;

// ─── Постановка в транзакции ───────────────────────────────────────────────

/** Исполнитель SQL для pg-boss (`IDatabase` из pg-boss 12). */
export interface PgBossExecutor {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

/**
 * SQL pg-boss через соединение транзакции Kysely — то же, что `fromKysely` из pg-boss 12
 * (dist/adapters/kysely.js): сырой запрос с параметрами `$1…`. Задача пишется ТЕМ ЖЕ
 * соединением, что и правка: откат правки откатывает и задачу, worker видит задачу после COMMIT.
 */
export function kyselyJobExecutor(trx: Kysely<DB>): PgBossExecutor {
  return {
    async executeSql(text, values = []) {
      const result = await trx.executeQuery(CompiledQuery.raw(text, [...values]));
      return { rows: [...result.rows] };
    },
  };
}

/** Опции `send` pg-boss 12, которые ставят задачи этого проекта. */
export interface JobSendOptions {
  /** Свой id задачи; без него pg-boss берёт случайный UUID. */
  readonly id?: string;
  readonly singletonKey?: string;
  readonly priority?: number;
  readonly startAfter?: number | string | Date;
  readonly group?: { readonly id: string };
}

/** Часть API PgBoss (pg-boss 12) для постановки задач: экземпляр PgBoss подходит без приведения. */
export interface PgBossSender {
  send(
    name: string,
    data: object,
    options: JobSendOptions & { readonly db: PgBossExecutor },
  ): Promise<string | null>;
}

// ─── Outbox: сообщения бота (§7.2, §7.3) ───────────────────────────────────

/** Сообщения, которые отправляет `outbox.dispatch`; тексты — @tema/telegram (bot-texts.ts). */
export const OUTBOX_KINDS = [
  'b1',
  'b2',
  'b3',
  'b4',
  'b4a',
  'b5',
  'b6',
  'b8',
  'stars_conflict',
  'invite',
  'support',
  'paysupport',
  'terms',
] as const;
export type OutboxKind = (typeof OUTBOX_KINDS)[number];

/**
 * Приоритет (§7.3): ответ на апдейт уходит сразу и не ждёт лимитера; транзакционные (инвайт,
 * B6) — раньше отложенных (B3, B4 по окончании доступа). Число — приоритет pg-boss: выше —
 * раньше из очереди.
 */
export const OUTBOX_PRIORITIES = { reply: 30, transactional: 20, background: 10 } as const;
export type OutboxPriority = keyof typeof OUTBOX_PRIORITIES;

export interface OutboxDispatchJob {
  /** Кому: `users.id`; чат — telegram-identity пользователя. */
  readonly user_id: string;
  readonly kind: OutboxKind;
  readonly priority: OutboxPriority;
  /**
   * Строка `notifications_sent`, поставленная в той же транзакции: «одно B1», «B3 ровно один
   * раз», «B4 без дублей» (§18 п. 9). Worker отмечает её отправленной (или причину отказа) и
   * перед отправкой проверяет, что её ещё не отправили: повтор задачи не шлёт сообщение второй раз.
   */
  readonly notification?: { readonly kind: NotificationKind; readonly ref: string };
  /**
   * Уведомления, которые это же сообщение закрывает попутно: B6 со ссылкой в канал внутри
   * (§7.2, 9290) закрывает и `invite` этой ссылки — отдельного сообщения со ссылкой не будет.
   * Строки ставятся вместе с `notification` (уже есть — не мешают), отметку об отправке или
   * отказе worker ставит всем сразу.
   */
  readonly covers?: readonly { readonly kind: NotificationKind; readonly ref: string }[];
  /** `invite`, `b6`: одноразовая ссылка в канал (§7.4). У B6 без ссылки — нет. */
  readonly invite_link?: string;
  /** `b5`: ссылка на оплату (`confirmation_url` ЮKassa) и платёж для «🔁 Обновить ссылку». */
  readonly pay_url?: string;
  readonly payment_id?: string;
  /**
   * `b5` по «🔁 Обновить ссылку»: id сообщения с прежней ссылкой — его правим, а не шлём новое
   * (решение заказчика 30.09.2026). Правка не удалась (сообщение удалено) — новое сообщение.
   */
  readonly edit_message_id?: string;
  /**
   * `b8`: автосписание не прошло (§8.3). `retry` — мягкий отказ, следующая попытка
   * `next_charge_at` (ISO); `stopped` — жёсткий отказ или попытки кончились, автопродление
   * выключено.
   */
  readonly b8?:
    | { readonly outcome: 'retry'; readonly next_charge_at: string }
    | { readonly outcome: 'stopped' };
}

/**
 * Ставит сообщение в outbox в транзакции `trx`. С `notification` — только если такого
 * уведомления ещё не было: `false` — строка уже есть, сообщение не ставится. Группа — пользователь:
 * его сообщения worker отправляет по одному, в порядке постановки. Порядок pg-boss — по времени
 * создания задачи, а оно в одной транзакции одно (`now()`): одному пользователю — одно сообщение
 * на транзакцию, иначе их порядок не определён.
 *
 * id задачи — `uuidv7()` из БД, то есть тоже порядок постановки: worker выбирает задачи пачкой
 * (apps/worker/src/jobs/outbox-dispatch.ts), а из нескольких задач одной группы в выборке pg-boss
 * берёт задачу с наименьшим id. Со случайным UUID по умолчанию второе сообщение пользователю
 * могло уйти раньше первого.
 */
export async function enqueueOutbox(
  boss: PgBossSender,
  trx: Kysely<DB>,
  job: OutboxDispatchJob,
): Promise<boolean> {
  if (!trx.isTransaction) throw new Error('outbox: сообщение ставится только внутри транзакции');
  if (job.notification !== undefined) {
    const inserted = await trx
      .insertInto('notifications_sent')
      .values({ user_id: job.user_id, kind: job.notification.kind, ref: job.notification.ref })
      .onConflict((oc) => oc.columns(['user_id', 'kind', 'ref']).doNothing())
      .returning('kind')
      .executeTakeFirst();
    if (inserted === undefined) return false;
  }
  if (job.covers !== undefined && job.covers.length > 0) {
    await trx
      .insertInto('notifications_sent')
      .values(job.covers.map(({ kind, ref }) => ({ user_id: job.user_id, kind, ref })))
      .onConflict((oc) => oc.columns(['user_id', 'kind', 'ref']).doNothing())
      .execute();
  }
  const { rows } = await sql<{ id: string }>`SELECT uuidv7()::text AS id`.execute(trx);
  const jobId = rows[0]?.id;
  if (jobId === undefined) throw new Error('outbox: uuidv7() не вернул id задачи');
  const id = await boss.send(JOB_QUEUES.outboxDispatch, job, {
    db: kyselyJobExecutor(trx),
    id: jobId,
    priority: OUTBOX_PRIORITIES[job.priority],
    group: { id: job.user_id },
  });
  if (id === null) throw new Error('pg-boss не поставил задачу outbox.dispatch');
  return true;
}

/** `bot.faq`: чей FAQ отправить; ставится со `startAfter` = `app_settings.faq_delay_s`. */
export interface BotFaqJob {
  readonly user_id: string;
}

/** `access.recompute`: пользователь (событие) или без данных — обход по расписанию. */
export interface AccessRecomputeJob {
  readonly user_id?: string;
}

// ─── Закрытый канал (§7.4) ─────────────────────────────────────────────────
// Канал — TG_CHANNEL_ID worker, а не данные задачи: задачи, поставленные до настройки канала,
// ждут в очереди и выполняются, когда его зададут. Доступ worker перепроверяет под блокировкой
// строки `users` — задача, пережившая смену доступа, ничего не ломает.

/**
 * `channel.invite`: кому выдать ссылку, если доступ есть, а в канале его нет. С `b6_payment_id`
 * (оплата, этап 5.1) вместо отдельного сообщения со ссылкой уходит B6 «оплата произведена
 * успешно» — со ссылкой внутри, если человека нет в канале, иначе без неё (§7.2, 9290).
 */
export interface ChannelInviteJob {
  readonly user_id: string;
  readonly b6_payment_id?: string;
}

/** `channel.kick`: кого удалить из канала, если доступа нет. */
export interface ChannelKickJob {
  readonly user_id: string;
}

// ─── Платежи ЮKassa (§8.3, этап 5.2) ───────────────────────────────────────

/**
 * `yookassa.create_link`: строка `payments` (`creating`), записанная ботом. С `supersedes` —
 * «🔁 Обновить ссылку»: сначала спросить прежний платёж, вдруг он уже оплачен (§8.3 п. 4);
 * `edit_message_id` — сообщение B5 с этой кнопкой, новая ссылка встанет в него.
 */
export interface YookassaCreateLinkJob {
  readonly payment_id: string;
  readonly supersedes?: string;
  readonly edit_message_id?: string;
}

/** `billing.refund`: строка `refunds` в статусе `pending`. */
export interface BillingRefundJob {
  readonly refund_id: string;
}

/** `stars.process_event`: строка `webhook_events` (provider `stars`). */
export interface StarsProcessEventJob {
  readonly event_id: string;
}

/** `stars.cancel`: подписка Stars, у которой выключить продление у Telegram. */
export interface StarsCancelJob {
  readonly subscription_id: string;
}

/** `yookassa.process_event`: строка `webhook_events`. */
export interface YookassaProcessEventJob {
  readonly event_id: string;
}

/** `channel.revoke`: вход по ссылке бота — канал, ссылка и Telegram id вошедшего. */
export interface ChannelRevokeJob {
  readonly chat_id: number;
  readonly invite_link: string;
  readonly used_by: number;
}
