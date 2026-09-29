import { setTimeout as delay } from 'node:timers/promises';
import { type RunnerHandle, run } from '@grammyjs/runner';
import {
  type ApiRootPool,
  type ApiRootPoolEvent,
  createApiRootPool,
  createBotApiTransport,
} from '@tema/telegram';
import type { Bot, BotError, Context } from 'grammy';
import type { Update } from 'grammy/types';
import type { BotActions } from './actions.ts';
import { ALLOWED_UPDATES, createBot } from './bot.ts';
import type { BotConfig } from './config.ts';
import { type HealthFile, startHealthFile } from './health-file.ts';
import type { Logger } from './logger.ts';
import { createPollingMonitor } from './transformers.ts';

/** Таймаут long polling, с. */
export const LONG_POLL_TIMEOUT_S = 30;
/**
 * Таймаут любого запроса к Bot API, с. У grammY по умолчанию 500 с, а ТСПУ рвёт соединения
 * молча: без таймаута зависший `getUpdates` заметили бы только через 8 минут.
 * Больше таймаута long polling, чтобы не обрывать нормальное ожидание.
 */
export const API_TIMEOUT_S = 60;
/**
 * Пауза между повторами `getUpdates` (а до первого успеха — и getMe со снятием webhook), мс.
 * Постоянная, а не экспоненциальная: у runner экспонента без потолка (через 15 ошибок — почти
 * час), и бот долго не замечал бы восстановление ретранслятора.
 */
export const POLL_RETRY_INTERVAL_MS = 3_000;
/**
 * Весь бюджет остановки, мс: остановка runner, обработка полученных апдейтов и подтверждение
 * offset. Меньше `stop_grace_period` контейнера (у Docker по умолчанию 10 с, у бота в
 * compose.prod — 30 с), иначе процесс убьёт SIGKILL.
 */
export const SHUTDOWN_TIMEOUT_MS = 8_000;

export interface StartBotOptions {
  readonly config: BotConfig;
  readonly logger: Logger;
  /** Что бот делает по апдейтам (actions.ts): в проде — над БД, pg-boss и Valkey. */
  readonly actions: BotActions;
  /** Для тестов: короче паузы и таймауты. */
  readonly tuning?: {
    readonly pollRetryIntervalMs?: number;
    readonly longPollTimeoutS?: number;
    readonly healthTimeoutMs?: number;
    readonly shutdownTimeoutMs?: number;
    readonly healthFileIntervalMs?: number;
  };
}

export interface RunningBot {
  readonly bot: Bot;
  readonly pool: ApiRootPool;
  /**
   * Завершается, когда runner остановлен через `stop()`. Отклоняется, если runner упал сам:
   * 401 (токен отозван), 409 (второй экземпляр бота или webhook). Процессу пора выходить.
   */
  readonly done: Promise<void>;
  /** Graceful stop: прекращает polling, ждёт обработку, подтверждает offset. Идемпотентен. */
  stop(): Promise<void>;
}

/**
 * Ошибка запуска с понятным текстом для лога; процесс выходит с кодом 1. Только ошибки
 * конфигурации: недоступность корней Bot API к ним не относится (см. {@link startBot}).
 */
export class StartupError extends Error {
  override readonly name = 'StartupError';
}

/**
 * Запускает бота: пул корней с health-check → long polling через runner (§4 принцип 2, §7.1,
 * §13.2).
 *
 * Runner стартует, даже если ни один корень не жив: процесс не выходит, пульс HEALTH_FILE
 * пишется (контракт health-file.ts). Рестарт контейнера блокировку ретранслятора не лечит,
 * а с Docker HEALTHCHECK падение на старте откатило бы весь релиз (§13.3). Недоступность
 * видна по событиям пула (алерт «недоступен ретранслятор», §13.4); getMe и снятие webhook
 * выполняются перед первым getUpdates — как только корень оживёт (см. {@link createPreparation}).
 *
 * `StartupError` — только если все корни ответили 401: токен отклонён, это ошибка конфигурации.
 * 401 позже (токен отозван) и 409 (второй экземпляр) роняют runner: `done` отклоняется.
 */
export async function startBot(options: StartBotOptions): Promise<RunningBot> {
  const { config, logger } = options;
  const tuning = options.tuning ?? {};
  const token = config.botToken;

  const pool = createApiRootPool({
    roots: config.apiRoots,
    token,
    relaySecret: config.relaySecret,
    ...(tuning.healthTimeoutMs === undefined ? {} : { timeoutMs: tuning.healthTimeoutMs }),
    onEvent: (event) => logPoolEvent(logger, event),
  });

  try {
    // start() запускает первый раунд проверки, check() присоединяется к нему же: к старту
    // runner выбран первый живой корень, если такой есть.
    pool.start();
    await pool.check();
    checkRootsOnStart(pool, logger);

    const transport = createBotApiTransport({
      token,
      pool,
      relaySecret: config.relaySecret,
      timeoutSeconds: API_TIMEOUT_S,
    });
    const bot = createBot({
      token,
      logger,
      actions: options.actions,
      channelId: config.channelId,
      client: transport.clientOptions,
    });
    const monitor = createPollingMonitor(logger);
    bot.api.config.use(monitor.transformer);
    const prepare = createPreparation(bot, pool, logger);

    // Бот передаётся runner адаптером без `init`: иначе run() первым делом вызвал бы
    // bot.init() — getMe с ретраями grammY, где пауза растёт до 20 минут и которые не
    // прерывает stop(). Вместо этого getMe делает prepare внутри цикла повторов getUpdates:
    // с постоянной паузой POLL_RETRY_INTERVAL_MS и под сигналом остановки runner.
    const handle = run<Update, BotError<Context>>(
      {
        handleUpdate: (update) => bot.handleUpdate(update),
        errorHandler: (error) => bot.errorHandler(error),
        api: {
          getUpdates: async (args, signal) => {
            const grammySignal = signal as unknown as GrammySignal;
            await prepare(grammySignal);
            return bot.api.getUpdates(args, grammySignal);
          },
        },
      },
      {
        runner: {
          fetch: {
            timeout: tuning.longPollTimeoutS ?? LONG_POLL_TIMEOUT_S,
            allowed_updates: ALLOWED_UPDATES,
          },
          retryInterval: tuning.pollRetryIntervalMs ?? POLL_RETRY_INTERVAL_MS,
          // Повторяем без срока: при долгом падении ретрансляторов срабатывает алерт по событиям
          // пула, а бот сам продолжит работу, как только корень оживёт.
          maxRetryTime: Number.POSITIVE_INFINITY,
          silent: true,
        },
      },
    );
    const task = handle.task() ?? Promise.resolve();
    // Канал `null` — TG_CHANNEL_ID не задан: апдейты канала не обрабатываем (§7.4).
    logger.info(
      { allowed_updates: ALLOWED_UPDATES, channelId: config.channelId ?? null },
      'bot: long polling запущен',
    );
    // Пульс healthcheck: пока runner работает. При недоступных корнях (и на старте, и потом)
    // runner жив и повторяет getMe/getUpdates — файл обновляется (см. health-file.ts).
    const health = startHealthFile({
      path: config.healthFile,
      isHealthy: () => handle.isRunning(),
      logger,
      ...(tuning.healthFileIntervalMs === undefined
        ? {}
        : { intervalMs: tuning.healthFileIntervalMs }),
    });

    let stopping: Promise<void> | null = null;
    const stop = (): Promise<void> => {
      stopping ??= shutdown({
        bot,
        handle,
        pool,
        health,
        logger,
        lastUpdateId: monitor.lastUpdateId,
        timeoutMs: tuning.shutdownTimeoutMs ?? SHUTDOWN_TIMEOUT_MS,
      });
      return stopping;
    };

    return { bot, pool, done: task, stop };
  } catch (error) {
    pool.stop();
    throw error;
  }
}

/**
 * Итог первой проверки корней. Все ответили 401 — токен неверный: `StartupError`, повторы
 * не помогут. Ни один не жив по другой причине — предупреждение, и runner всё равно стартует.
 */
function checkRootsOnStart(pool: ApiRootPool, logger: Logger): void {
  const statuses = pool.status();
  if (statuses.some((status) => status.healthy === true)) {
    return;
  }
  const details = statuses.map((status) => `${status.root} — ${status.lastError ?? 'нет ответа'}`);
  // Health-check — это getMe с токеном, поэтому 401 от всех корней означает неверный токен.
  if (statuses.every((status) => status.lastError?.startsWith('HTTP 401') === true)) {
    throw new StartupError(`BOT_TOKEN отклонён Telegram (401): ${details.join('; ')}`);
  }
  logger.warn(
    { roots: details },
    'bot: ни один корень Bot API не отвечает — long polling всё равно запущен, бот подключится, когда корень оживёт',
  );
}

type GrammySignal = Parameters<Bot['api']['getUpdates']>[1];

/**
 * Подготовка перед первым getUpdates: getMe (без него `handleUpdate` не работает) и снятие
 * webhook (иначе getUpdates ответит 409 и уронит runner). Вызывается runner перед каждым
 * getUpdates, пока не пройдёт; ошибка уходит в цикл повторов runner. 401 на getMe runner
 * считает неустранимой — `done` отклоняется, процесс выходит.
 *
 * getMe — одна попытка, без `bot.init()`: его ретраи grammY с паузой до 20 минут задержали бы
 * возврат бота после восстановления ретранслятора.
 */
function createPreparation(
  bot: Bot,
  pool: ApiRootPool,
  logger: Logger,
): (signal: GrammySignal) => Promise<void> {
  let ready = false;
  let failures = 0;
  return async (signal) => {
    if (ready) {
      return;
    }
    try {
      if (!bot.isInited()) {
        bot.botInfo = await bot.api.getMe(signal);
        logger.info(
          { username: bot.botInfo.username, id: bot.botInfo.id, root: pool.current() },
          'bot: getMe ok',
        );
      }
      await dropWebhook(bot, logger, signal);
      ready = true;
      if (failures > 0) {
        logger.info({ failures }, 'bot: подключение к Bot API установлено, начинаю приём апдейтов');
      }
    } catch (error) {
      // Прерывание при остановке — не ошибка.
      if (signal?.aborted !== true) {
        failures += 1;
        if (failures === 1) {
          logger.warn(
            { err: error, root: pool.current() },
            'bot: getMe/снятие webhook не прошли — runner повторит, когда корень Bot API оживёт',
          );
        } else {
          logger.debug({ err: error, failures }, 'bot: подготовка к long polling повторяется');
        }
      }
      throw error;
    }
  };
}

/**
 * Пока у бота стоит webhook, `getUpdates` отвечает 409 (требование Bot API). Снимаем его,
 * не сбрасывая накопленные апдейты. URL не логируем: в нём мог быть секрет.
 */
async function dropWebhook(bot: Bot, logger: Logger, signal: GrammySignal): Promise<void> {
  const info = await bot.api.getWebhookInfo(signal);
  if (info.url) {
    logger.warn('bot: у бота был webhook — снимаю, бот работает через long polling (§4)');
    await bot.api.deleteWebhook({ drop_pending_updates: false }, signal);
  }
}

function logPoolEvent(logger: Logger, event: ApiRootPoolEvent): void {
  switch (event.type) {
    case 'root_up':
      logger.info(event, 'api-roots: корень снова доступен');
      break;
    case 'root_down':
      logger.warn(event, 'api-roots: корень недоступен');
      break;
    case 'switched':
      logger.warn(event, 'api-roots: переключение корня Bot API');
      break;
    case 'all_down':
      logger.error(event, 'api-roots: недоступны все корни Bot API');
      break;
  }
}

interface ShutdownOptions {
  readonly bot: Bot;
  readonly handle: RunnerHandle;
  readonly pool: ApiRootPool;
  readonly health: HealthFile;
  readonly logger: Logger;
  readonly lastUpdateId: () => number | null;
  readonly timeoutMs: number;
}

async function shutdown(options: ShutdownOptions): Promise<void> {
  const { bot, handle, pool, health, logger, lastUpdateId } = options;
  const deadline = Date.now() + options.timeoutMs;
  try {
    // Останавливаемся — пульс больше не обновляем (запись на локальный tmpfs, ждать недолго).
    await health.stop();
    // Прерывает текущий getUpdates (транспорт обрывает и зависшее тело ответа). Обработку уже
    // полученных апдейтов runner не ждёт, поэтому ждём её сами по размеру sink.
    // Ожидание ограничено дедлайном: runner может спать непрерываемым сном — пауза между
    // повторами или `retry_after` после 429 (десятки секунд), — а процесс должен уложиться
    // в stop_grace_period. После падения runner `stop()` возвращает undefined.
    const stopped = await Promise.race([
      Promise.resolve(handle.stop()).then(
        () => true,
        () => true,
      ),
      delay(Math.max(deadline - Date.now(), 0), false, { ref: false }),
    ]);
    if (!stopped) {
      // Подтверждение offset сейчас бессмысленно: после 429 оно само получило бы 429.
      // Неподтверждённые апдейты Telegram пришлёт снова после рестарта (см. ниже).
      logger.warn(
        { inFlight: handle.size() },
        'bot: runner не остановился к дедлайну, offset не подтверждаю',
      );
      return;
    }
    const idle = await waitForIdle(handle, deadline);
    if (idle) {
      await confirmOffset(bot, lastUpdateId(), deadline, logger);
    } else {
      // Неподтверждённые апдейты Telegram пришлёт снова после рестарта: обработчики
      // должны быть идемпотентны (дедупликация по update_id — §7.1, этап 4).
      logger.warn({ inFlight: handle.size() }, 'bot: не дождались обработки апдейтов');
    }
  } finally {
    pool.stop();
  }
}

async function waitForIdle(handle: RunnerHandle, deadline: number): Promise<boolean> {
  while (handle.size() > 0) {
    if (Date.now() >= deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return true;
}

/**
 * Runner подтверждает offset только следующим `getUpdates`, а при остановке его не делает.
 * Без этого Telegram после каждого деплоя прислал бы последнюю пачку апдейтов повторно.
 * Так же поступает `bot.stop()` в самом grammY.
 */
async function confirmOffset(
  bot: Bot,
  lastUpdateId: number | null,
  deadline: number,
  logger: Logger,
): Promise<void> {
  if (lastUpdateId === null) {
    return;
  }
  const remaining = Math.max(deadline - Date.now(), 1);
  try {
    // В d.ts grammY сигнал — тип полифилла abort-controller; нативный он принимает
    // (проверка по addEventListener), а транспорт переводит его обратно для undici.
    const signal = AbortSignal.timeout(remaining) as unknown as GrammySignal;
    await bot.api.getUpdates({ offset: lastUpdateId + 1, limit: 1, timeout: 0 }, signal);
  } catch (error) {
    logger.warn({ err: error }, 'bot: не удалось подтвердить offset при остановке');
  }
}
