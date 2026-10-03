import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Update, UserFromGetMe } from 'grammy/types';
import type {
  BotActions,
  BotReply,
  ChannelJoin,
  PayOutcome,
  PreCheckoutAnswer,
  StarsPreCheckout,
  StarsUpdate,
} from '../src/actions.ts';
import { createLogger, type Logger } from '../src/logger.ts';
import type { BotUserProfile } from '../src/users.ts';

// Формат настоящий, значения выдуманные.
export const BOT_TOKEN = '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';
export const RELAY_SECRET = 'relay-secret-for-tests-0123456789';

export const BOT_INFO: UserFromGetMe = {
  id: 7012345678,
  is_bot: true,
  first_name: 'tema',
  username: 'tema_test_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  can_manage_bots: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  supports_join_request_queries: false,
};

export interface MemoryLog {
  readonly logger: Logger;
  /** Сырые строки ровно в том виде, в каком ушли бы в stdout. */
  readonly lines: string[];
  text(): string;
  records(): Array<Record<string, unknown>>;
}

export function memoryLogger(level: 'debug' | 'info' = 'debug'): MemoryLog {
  const lines: string[] = [];
  const logger = createLogger({
    level,
    botToken: BOT_TOKEN,
    destination: { write: (line: string) => void lines.push(line) },
  });
  return {
    logger,
    lines,
    text: () => lines.join(''),
    records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

let nextUpdateId = 1000;
let nextMessageId = 1;

/**
 * Апдейт с текстовым сообщением. `chatId > 0` — личный чат (его id — id пользователя), `< 0` —
 * группа.
 */
export function textUpdate(text: string, chatId = 42, fromId = chatId > 0 ? chatId : 42): Update {
  const isCommand = text.startsWith('/');
  const commandLength = text.split(' ')[0]?.length ?? 0;
  return {
    update_id: nextUpdateId++,
    message: {
      message_id: nextMessageId++,
      date: Math.floor(Date.now() / 1000),
      chat:
        chatId > 0
          ? { id: chatId, type: 'private', first_name: 'Тест' }
          : { id: chatId, type: 'group', title: 'Группа' },
      from: { id: fromId, is_bot: false, first_name: 'Тест' },
      text,
      ...(isCommand
        ? { entities: [{ type: 'bot_command', offset: 0, length: commandLength }] }
        : {}),
    },
  } as Update;
}

/** Нажатие inline-кнопки в личном чате. */
export function callbackUpdate(data: string, chatId = 42): Update {
  return {
    update_id: nextUpdateId++,
    callback_query: {
      id: `cb-${nextUpdateId}`,
      from: { id: chatId, is_bot: false, first_name: 'Тест' },
      chat_instance: 'ci',
      data,
      message: {
        message_id: nextMessageId++,
        date: Math.floor(Date.now() / 1000),
        chat: { id: chatId, type: 'private', first_name: 'Тест' },
        text: 'сообщение бота',
      },
    },
  } as Update;
}

/** Смена статуса бота в чате: kicked — пользователь заблокировал бота, member — запустил снова. */
export function myChatMemberUpdate(status: 'kicked' | 'member', chatId = 42): Update {
  const chat =
    chatId > 0
      ? { id: chatId, type: 'private', first_name: 'Тест' }
      : { id: chatId, type: 'channel', title: 'Канал' };
  return {
    update_id: nextUpdateId++,
    my_chat_member: {
      chat,
      from: { id: Math.abs(chatId), is_bot: false, first_name: 'Тест' },
      date: Math.floor(Date.now() / 1000),
      old_chat_member: { status: status === 'kicked' ? 'member' : 'kicked', user: BOT_INFO },
      new_chat_member: { status, user: BOT_INFO },
    },
  } as unknown as Update;
}

export const CHANNEL_ID = -1_003_772_043_383;

type MemberStatus = 'left' | 'kicked' | 'member' | 'administrator' | 'creator';

/**
 * Смена статуса пользователя в канале (`chat_member`): вход по ссылке `link` (создатель —
 * `creatorId`), выход, удаление.
 */
export function chatMemberUpdate(options: {
  readonly from: MemberStatus;
  readonly to: MemberStatus;
  readonly userId?: number;
  readonly chatId?: number;
  readonly link?: string;
  readonly creatorId?: number;
}): Update {
  const user = { id: options.userId ?? 42, is_bot: false, first_name: 'Тест' };
  const chatMember = (status: MemberStatus) =>
    status === 'kicked' ? { status, user, until_date: 0 } : { status, user };
  return {
    update_id: nextUpdateId++,
    chat_member: {
      chat: { id: options.chatId ?? CHANNEL_ID, type: 'channel', title: 'Корзина' },
      from: user,
      date: Math.floor(Date.now() / 1000),
      old_chat_member: chatMember(options.from),
      new_chat_member: chatMember(options.to),
      ...(options.link === undefined
        ? {}
        : {
            invite_link: {
              invite_link: options.link,
              creator: {
                id: options.creatorId ?? BOT_INFO.id,
                is_bot: true,
                first_name: 'tema',
              },
              creates_join_request: false,
              is_primary: false,
              is_revoked: false,
              member_limit: 1,
            },
          }),
    },
  } as unknown as Update;
}

/** Права бота в канале сменились (`my_chat_member` канала). */
export function channelRightsUpdate(
  rights: { readonly canInviteUsers: boolean; readonly canRestrictMembers: boolean } | 'left',
  chatId = CHANNEL_ID,
): Update {
  const admin = (can: {
    readonly canInviteUsers: boolean;
    readonly canRestrictMembers: boolean;
  }) => ({
    status: 'administrator',
    user: BOT_INFO,
    can_be_edited: false,
    is_anonymous: false,
    can_manage_chat: true,
    can_delete_messages: false,
    can_manage_video_chats: false,
    can_restrict_members: can.canRestrictMembers,
    can_promote_members: false,
    can_change_info: false,
    can_invite_users: can.canInviteUsers,
    can_post_stories: false,
    can_edit_stories: false,
    can_delete_stories: false,
  });
  return {
    update_id: nextUpdateId++,
    my_chat_member: {
      chat: { id: chatId, type: 'channel', title: 'Корзина' },
      from: { id: 1, is_bot: false, first_name: 'Владелец' },
      date: Math.floor(Date.now() / 1000),
      old_chat_member: admin({ canInviteUsers: true, canRestrictMembers: true }),
      new_chat_member: rights === 'left' ? { status: 'left', user: BOT_INFO } : admin(rights),
    },
  } as unknown as Update;
}

export interface SeenCall {
  readonly method: string;
  readonly httpMethod: string;
  readonly body: Record<string, unknown>;
  readonly headers: IncomingHttpHeaders;
}

type Reply = {
  status: number;
  body: unknown;
  contentType?: string;
  /** Отдать заголовки и начало тела, а конец — никогда (обрыв ответа посреди тела, ТСПУ). */
  stallBody?: boolean;
};

/**
 * Локальный Bot API на 127.0.0.1: getMe, getUpdates с offset и long polling, sendMessage,
 * webhook. Внешней сети нет. Семантика offset как у Telegram: апдейты с `update_id < offset`
 * считаются подтверждёнными и больше не выдаются.
 */
export interface FakeBotApi {
  readonly root: string;
  readonly calls: SeenCall[];
  webhookUrl: string;
  /** Сколько ответов со `stallBody` клиент оборвал сам (abort дошёл до сокета). */
  abortedStalls: number;
  /** Переопределить ответ метода (например, 409 для getUpdates или 401 для getMe). */
  override(method: string, reply: Reply | null): void;
  push(...updates: Update[]): void;
  /** Апдейты, которые Telegram ещё считает неподтверждёнными. */
  pending(): Update[];
  callsOf(method: string): SeenCall[];
  close(): Promise<void>;
}

const servers: Server[] = [];

export async function closeAllServers(): Promise<void> {
  await Promise.all(
    servers.splice(0).map(async (server) => {
      server.closeAllConnections();
      if (server.listening) {
        server.close();
        await once(server, 'close');
      }
    }),
  );
}

/**
 * @param port 0 — любой свободный; конкретный — чтобы «оживить» корень, который был мёртв
 *   на старте бота (тот же адрес в TG_API_ROOTS).
 */
export async function startFakeBotApi(token = BOT_TOKEN, port = 0): Promise<FakeBotApi> {
  let queue: Update[] = [];
  const waiters = new Set<() => void>();
  const overrides = new Map<string, Reply>();

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const match = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? '');
      const method = match?.[2] ?? '';
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      api.calls.push({ method, httpMethod: req.method ?? '', body, headers: req.headers });

      const send = (reply: Reply): void => {
        if (res.writableEnded || res.destroyed) return;
        const contentType = reply.contentType ?? 'application/json';
        res.writeHead(reply.status, { 'content-type': contentType });
        if (reply.stallBody) {
          res.on('close', () => {
            if (!res.writableEnded) api.abortedStalls += 1;
          });
          res.write(JSON.stringify(reply.body).slice(0, 10));
          return;
        }
        res.end(
          contentType === 'application/json' ? JSON.stringify(reply.body) : String(reply.body),
        );
      };
      const ok = (result: unknown): void => send({ status: 200, body: { ok: true, result } });

      if (match?.[1] !== token) {
        send({ status: 401, body: { ok: false, error_code: 401, description: 'Unauthorized' } });
        return;
      }
      const override = overrides.get(method);
      if (override) {
        send(override);
        return;
      }
      switch (method) {
        case 'getMe':
          ok(BOT_INFO);
          return;
        case 'getWebhookInfo':
          ok({ url: api.webhookUrl, has_custom_certificate: false, pending_update_count: 0 });
          return;
        case 'deleteWebhook':
          api.webhookUrl = '';
          ok(true);
          return;
        case 'sendMessage':
          ok({
            message_id: nextMessageId++,
            date: Math.floor(Date.now() / 1000),
            chat: { id: body.chat_id, type: 'private' },
            text: body.text,
          });
          return;
        case 'getUpdates': {
          const offset = typeof body.offset === 'number' ? body.offset : 0;
          const limit = typeof body.limit === 'number' ? body.limit : 100;
          const timeoutS = typeof body.timeout === 'number' ? body.timeout : 0;
          queue = queue.filter((update) => update.update_id >= offset);
          const respond = (): void => ok(queue.slice(0, limit));
          if (queue.length > 0 || timeoutS === 0) {
            respond();
            return;
          }
          // Long polling: ждём новые апдейты не дольше 200 мс, чтобы тесты шли быстро.
          const wake = (): void => {
            clearTimeout(timer);
            waiters.delete(wake);
            queue = queue.filter((update) => update.update_id >= offset);
            respond();
          };
          const timer = setTimeout(wake, 200);
          waiters.add(wake);
          res.on('close', () => {
            clearTimeout(timer);
            waiters.delete(wake);
          });
          return;
        }
        default:
          ok(true);
      }
    });
  });
  servers.push(server);
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const { port: listening } = server.address() as AddressInfo;

  const api: FakeBotApi = {
    root: `http://127.0.0.1:${listening}`,
    calls: [],
    webhookUrl: '',
    abortedStalls: 0,
    override(method, reply) {
      if (reply === null) overrides.delete(method);
      else overrides.set(method, reply);
    },
    push(...updates) {
      queue.push(...updates);
      for (const wake of [...waiters]) wake();
    },
    pending: () => [...queue],
    callsOf: (method) => api.calls.filter((call) => call.method === method),
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    },
  };
  return api;
}

export interface RecordingActions extends BotActions {
  readonly starts: BotUserProfile[];
  readonly payments: {
    readonly profile: BotUserProfile;
    readonly refresh: string | null;
    /** «Обновить ссылку»: сообщение B5, в которое встанет новая ссылка. */
    readonly messageId?: string | undefined;
  }[];
  readonly preCheckouts: StarsPreCheckout[];
  readonly starsUpdates: StarsUpdate[];
  /** Что ответит pre_checkout. */
  preCheckoutAnswer: PreCheckoutAnswer;
  /** Что вернут кнопки оплаты. */
  payOutcome: PayOutcome;
  readonly replies: { readonly profile: BotUserProfile; readonly reply: BotReply }[];
  readonly blocked: { readonly externalId: number; readonly blocked: boolean }[];
  readonly joins: ChannelJoin[];
  /** Следующий вызов `start` бросит эту ошибку (проверка bot.catch). */
  failNextStart(error: Error): void;
}

/**
 * Действия бота без БД и Valkey: записывают вызовы. Для тестов polling и обработчиков; сами
 * действия проверяет test/actions.test.ts на настоящей БД.
 */
export function recordingActions(): RecordingActions {
  const seenIds = new Set<number>();
  let failure: Error | undefined;
  const actions: RecordingActions = {
    starts: [],
    payments: [],
    payOutcome: 'link',
    preCheckouts: [],
    starsUpdates: [],
    preCheckoutAnswer: { ok: true },
    replies: [],
    blocked: [],
    joins: [],
    failNextStart(error) {
      failure = error;
    },
    async start(profile) {
      if (failure !== undefined) {
        const error = failure;
        failure = undefined;
        throw error;
      }
      actions.starts.push(profile);
    },
    async reply(profile, reply) {
      actions.replies.push({ profile, reply });
    },
    async payCard(profile) {
      actions.payments.push({ profile, refresh: null });
      return actions.payOutcome;
    },
    async payRefresh(profile, paymentId, messageId) {
      actions.payments.push({ profile, refresh: paymentId, messageId });
      return actions.payOutcome;
    },
    async preCheckout(query) {
      actions.preCheckouts.push(query);
      return actions.preCheckoutAnswer;
    },
    async starsUpdate(update) {
      actions.starsUpdates.push(update);
    },
    async setBlocked(externalId, blocked) {
      actions.blocked.push({ externalId, blocked });
    },
    async channelJoined(join) {
      actions.joins.push(join);
    },
    async seen(updateId) {
      if (seenIds.has(updateId)) return true;
      seenIds.add(updateId);
      return false;
    },
  };
  return actions;
}
