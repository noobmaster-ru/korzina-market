import { randomBytes } from 'node:crypto';
import type { Database } from '@tema/db';
import { Api } from 'grammy';
import { Redis } from 'iovalkey';
import pino from 'pino';
import { closeValkey, createValkey, type Valkey } from '../src/valkey.ts';

// Помощники тестов сообщений бота (этап 4): Bot API без сети — трансформер grammY отвечает
// сам и записывает вызовы; пользователи с telegram-identity; Valkey со своим префиксом.

// Формат настоящий, значения выдуманные (как в apps/bot/test/helpers.ts).
export const BOT_TOKEN = '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';
export const TEST_VALKEY_URL = process.env.TEST_VALKEY_URL || 'redis://localhost:6379/1';
export const silentLogger = pino({ level: 'silent' });

export interface BotApiCall {
  readonly method: string;
  readonly payload: Record<string, unknown>;
}

export type BotApiResponder = (call: BotApiCall) =>
  | unknown
  | {
      readonly error: {
        readonly error_code: number;
        readonly description: string;
        readonly parameters?: object;
      };
    };

export interface FakeBotApi {
  readonly api: Api;
  readonly calls: BotApiCall[];
  /** Ответ на следующие вызовы: результат или `{ error }` — ошибка Bot API (GrammyError). */
  respond(responder: BotApiResponder): void;
}

let messageId = 100;

/** Ответ Bot API по умолчанию: сообщение (у фото — два размера). */
export function defaultResult(call: BotApiCall): unknown {
  messageId += 1;
  const chat = { id: call.payload.chat_id, type: 'private' };
  if (call.method === 'sendPhoto') {
    return {
      message_id: messageId,
      date: 0,
      chat,
      photo: [
        { file_id: 'photo-small', file_unique_id: 's', width: 90, height: 90 },
        { file_id: 'photo-big', file_unique_id: 'b', width: 1080, height: 1080 },
      ],
    };
  }
  if (call.method.startsWith('send')) return { message_id: messageId, date: 0, chat };
  return true;
}

export function fakeBotApi(): FakeBotApi {
  const calls: BotApiCall[] = [];
  let responder: BotApiResponder = defaultResult;
  const api = new Api(BOT_TOKEN);
  api.config.use(async (_prev, method, payload) => {
    const call = { method, payload: payload as Record<string, unknown> };
    calls.push(call);
    const result = await responder(call);
    if (typeof result === 'object' && result !== null && 'error' in result) {
      return { ok: false, ...(result as { error: object }).error } as never;
    }
    return { ok: true, result } as never;
  });
  return {
    api,
    calls,
    respond(next) {
      responder = next;
    },
  };
}

export interface TestUser {
  readonly userId: string;
  readonly identityId: string;
  readonly chatId: number;
}

let nextChatId = 5_000_000;

/** Пользователь с telegram-identity; триал — по желанию. */
export async function createTestUser(
  db: Database,
  options: { readonly trialEndsAt?: Date | null; readonly blockedAt?: Date | null } = {},
): Promise<TestUser> {
  const trialEndsAt = options.trialEndsAt ?? null;
  const user = await db
    .insertInto('users')
    .values({
      trial_started_at:
        trialEndsAt === null ? null : new Date(trialEndsAt.getTime() - 30 * 86_400_000),
      trial_ends_at: trialEndsAt,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  nextChatId += 1;
  const identity = await db
    .insertInto('user_identities')
    .values({
      user_id: user.id,
      platform: 'telegram',
      external_id: nextChatId,
      first_name: 'Тест',
      bot_blocked_at: options.blockedAt ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { userId: user.id, identityId: identity.id, chatId: nextChatId };
}

export interface TestValkey {
  readonly client: Valkey;
  cleanup(): Promise<void>;
}

/** Valkey с префиксом прогона: ключи лимитера не пересекаются с другими тестами. */
export function createTestValkey(): TestValkey {
  const prefix = `tema-test:worker:${randomBytes(6).toString('hex')}:`;
  const client = createValkey(TEST_VALKEY_URL, { logger: silentLogger, keyPrefix: prefix });
  return {
    client,
    async cleanup() {
      // SCAN не добавляет keyPrefix к шаблону — чистим отдельным клиентом без префикса.
      const raw = new Redis(TEST_VALKEY_URL, { connectionName: 'tema-worker-test-cleanup' });
      try {
        let cursor = '0';
        do {
          const [next, keys] = await raw.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 1000);
          if (keys.length > 0) await raw.del(...keys);
          cursor = next;
        } while (cursor !== '0');
      } finally {
        await closeValkey(raw);
        await closeValkey(client);
      }
    },
  };
}
