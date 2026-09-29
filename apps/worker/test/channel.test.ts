import { randomUUID } from 'node:crypto';
import { JOB_QUEUES, type PgBossSender } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import type { ChannelRights, ExternalId, RemoveFromChatResult } from '@tema/platform';
import { PgBoss } from 'pg-boss';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type ChannelApi, type ChannelContext, inviteName } from '../src/channel/context.ts';
import { runChannelInvite } from '../src/channel/invite.ts';
import { runChannelKick } from '../src/channel/kick.ts';
import { runChannelRevoke } from '../src/channel/revoke.ts';
import { checkChannelRights } from '../src/channel/rights.ts';
import type { WorkerConfig } from '../src/config.ts';
import { CHANNEL_QUEUE_OPTIONS, registerChannel } from '../src/jobs/channel.ts';
import { createTestUser, silentLogger } from './bot-helpers.ts';

// Закрытый канал (PLAN §7.4, §10, §18 п. 7; этап 4.5) на настоящем PostgreSQL: ссылка при
// появлении доступа, отзыв после входа, удаление по окончании доступа. Bot API подменён записью
// вызовов, pg-boss для постановки сообщений — записью задач.

const NOW = new Date('2026-10-01T12:00:00Z');
const CHAT = -1_003_772_043_383;
const ACTIVE = new Date('2026-10-29T12:00:00Z');
const EXPIRED = new Date('2026-09-30T12:00:00Z');

let testDb: TestDatabase;

interface Call {
  readonly method: string;
  readonly args: readonly unknown[];
}

interface FakeChannel extends ChannelApi {
  readonly calls: Call[];
  readonly members: Set<ExternalId>;
  readonly admins: Set<ExternalId>;
  rights: ChannelRights;
  /** Следующий вызов метода бросит ошибку (сеть, нет прав). */
  failNext(method: keyof ChannelApi, error: Error): void;
}

function fakeChannel(): FakeChannel {
  let links = 0;
  const failures = new Map<string, Error>();
  const record = (method: keyof ChannelApi, ...args: unknown[]) => {
    fake.calls.push({ method, args });
    const failure = failures.get(method);
    if (failure !== undefined) {
      failures.delete(method);
      throw failure;
    }
  };
  const fake: FakeChannel = {
    calls: [],
    members: new Set(),
    admins: new Set(),
    rights: { isAdmin: true, canInviteUsers: true, canRestrictMembers: true },
    failNext(method, error) {
      failures.set(method, error);
    },
    async createInvite(chatId, options) {
      record('createInvite', chatId, options);
      links += 1;
      return { inviteLink: `https://t.me/+test${randomUUID().slice(0, 8)}${links}` };
    },
    async revokeInvite(chatId, inviteLink) {
      record('revokeInvite', chatId, inviteLink);
    },
    async isChatMember(chatId, userId) {
      record('isChatMember', chatId, userId);
      return fake.members.has(userId) || fake.admins.has(userId);
    },
    async removeFromChat(chatId, userId): Promise<RemoveFromChatResult> {
      record('removeFromChat', chatId, userId);
      if (fake.admins.has(userId)) return 'protected';
      fake.members.delete(userId);
      return 'removed';
    },
    async channelRights(chatId) {
      record('channelRights', chatId);
      return fake.rights;
    },
  };
  return fake;
}

interface SentJob {
  readonly name: string;
  readonly data: Record<string, unknown>;
}

const sent: SentJob[] = [];
const boss: PgBossSender = {
  async send(name, data) {
    sent.push({ name, data: data as Record<string, unknown> });
    return randomUUID();
  },
};

function contextWith(channel: ChannelApi, logger = silentLogger): ChannelContext {
  return { db: testDb.db, boss, channel, chatId: CHAT, logger, now: () => NOW };
}

function memoryLogger() {
  const lines: string[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
  return {
    logger,
    records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

async function invitesOf(userId: string) {
  return testDb.db
    .selectFrom('channel_invites')
    .selectAll()
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .execute();
}

async function insertInvite(
  userId: string,
  values: { readonly usedBy?: number; readonly revoked?: boolean } = {},
): Promise<string> {
  const link = `https://t.me/+seed${randomUUID().slice(0, 12)}`;
  await testDb.db
    .insertInto('channel_invites')
    .values({
      invite_link: link,
      user_id: userId,
      chat_id: CHAT,
      used_by: values.usedBy ?? null,
      used_at: values.usedBy === undefined ? null : NOW,
      revoked_at: values.revoked === true ? NOW : null,
    })
    .execute();
  return link;
}

beforeAll(async () => {
  testDb = await createTestDatabase();
});

afterAll(async () => {
  await testDb?.destroy();
});

beforeEach(() => {
  sent.length = 0;
});

describe('channel.invite', () => {
  it('доступ есть, в канале нет — ссылка на одного без срока, строка и сообщение с учётом', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const channel = fakeChannel();
    const outcome = await runChannelInvite(contextWith(channel), { user_id: user.userId });
    expect(outcome).toMatchObject({ status: 'invited', created: true, queued: true });
    const link = outcome.status === 'invited' ? outcome.inviteLink : '';

    expect(channel.calls).toEqual([
      { method: 'isChatMember', args: [CHAT, user.chatId] },
      {
        method: 'createInvite',
        args: [CHAT, { name: user.userId.replaceAll('-', ''), memberLimit: 1 }],
      },
    ]);
    expect(inviteName(user.userId)).toHaveLength(32);
    expect(await invitesOf(user.userId)).toEqual([
      expect.objectContaining({
        invite_link: link,
        chat_id: CHAT,
        used_by: null,
        used_at: null,
        revoked_at: null,
      }),
    ]);
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        data: {
          user_id: user.userId,
          kind: 'invite',
          priority: 'transactional',
          notification: { kind: 'invite', ref: link },
          invite_link: link,
        },
      },
    ]);
  });

  it('повтор задачи — та же открытая ссылка, без второго сообщения', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const channel = fakeChannel();
    const first = await runChannelInvite(contextWith(channel), { user_id: user.userId });
    const second = await runChannelInvite(contextWith(channel), { user_id: user.userId });
    expect(second).toEqual({
      status: 'invited',
      inviteLink: first.status === 'invited' ? first.inviteLink : '',
      created: false,
      queued: false,
      b6: false,
    });
    expect(channel.calls.filter((call) => call.method === 'createInvite')).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(await invitesOf(user.userId)).toHaveLength(1);
  });

  it('уже в канале, нет доступа, нет Telegram, нет пользователя — ссылку не создаём', async () => {
    const member = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const channel = fakeChannel();
    channel.members.add(member.chatId);
    expect(await runChannelInvite(contextWith(channel), { user_id: member.userId })).toEqual({
      status: 'skipped',
      reason: 'already_member',
    });

    const expired = await createTestUser(testDb.db, { trialEndsAt: EXPIRED });
    expect(await runChannelInvite(contextWith(channel), { user_id: expired.userId })).toEqual({
      status: 'skipped',
      reason: 'no_access',
    });

    const noTelegram = await testDb.db
      .insertInto('users')
      .values({ trial_started_at: NOW, trial_ends_at: ACTIVE })
      .returning('id')
      .executeTakeFirstOrThrow();
    expect(await runChannelInvite(contextWith(channel), { user_id: noTelegram.id })).toEqual({
      status: 'skipped',
      reason: 'no_identity',
    });
    expect(await runChannelInvite(contextWith(channel), { user_id: randomUUID() })).toEqual({
      status: 'skipped',
      reason: 'no_user',
    });
    expect(await runChannelInvite(contextWith(channel), { user: 'x' })).toEqual({
      status: 'failed',
      reason: 'invalid_job',
    });
    expect(channel.calls.map((call) => call.method)).toEqual(['isChatMember']);
    expect(sent).toEqual([]);
  });

  it('Telegram не создал ссылку — исключение, в БД ничего: повтор pg-boss начнёт заново', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const channel = fakeChannel();
    channel.failNext('createInvite', new Error('not enough rights to manage chat invite links'));
    await expect(runChannelInvite(contextWith(channel), { user_id: user.userId })).rejects.toThrow(
      /not enough rights/,
    );
    expect(await invitesOf(user.userId)).toEqual([]);
    expect(
      await testDb.db
        .selectFrom('notifications_sent')
        .select('kind')
        .where('user_id', '=', user.userId)
        .execute(),
    ).toEqual([]);
  });
});

describe('channel.invite с B6 (оплата, этап 5.1)', () => {
  async function notificationsOf(userId: string) {
    return testDb.db
      .selectFrom('notifications_sent')
      .select(['kind', 'ref'])
      .where('user_id', '=', userId)
      .orderBy('kind')
      .execute();
  }

  it('в канале нет — ссылка внутри B6 [9290], отдельного invite нет; повтор — без второго B6', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const paymentId = randomUUID();
    const channel = fakeChannel();
    const job = { user_id: user.userId, b6_payment_id: paymentId };
    const outcome = await runChannelInvite(contextWith(channel), job);
    expect(outcome).toMatchObject({ status: 'invited', created: true, queued: true, b6: true });
    const link = outcome.status === 'invited' ? outcome.inviteLink : '';
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        data: {
          user_id: user.userId,
          kind: 'b6',
          priority: 'transactional',
          notification: { kind: 'b6', ref: paymentId },
          invite_link: link,
          covers: [{ kind: 'invite', ref: link }],
        },
      },
    ]);
    expect(await notificationsOf(user.userId)).toEqual([
      { kind: 'b6', ref: paymentId },
      { kind: 'invite', ref: link },
    ]);

    // Повтор той же задачи — та же ссылка, B6 не ставится снова.
    expect(await runChannelInvite(contextWith(channel), job)).toEqual({
      status: 'invited',
      inviteLink: link,
      created: false,
      queued: false,
      b6: true,
    });
    // Обычная выдача ссылки после этого — тоже без второго сообщения.
    expect(await runChannelInvite(contextWith(channel), { user_id: user.userId })).toMatchObject({
      status: 'invited',
      inviteLink: link,
      queued: false,
    });
    expect(sent).toHaveLength(1);
  });

  it('уже в канале — B6 без ссылки', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const paymentId = randomUUID();
    const channel = fakeChannel();
    channel.members.add(user.chatId);
    expect(
      await runChannelInvite(contextWith(channel), {
        user_id: user.userId,
        b6_payment_id: paymentId,
      }),
    ).toEqual({ status: 'announced', reason: 'already_member', queued: true });
    expect(sent).toEqual([
      {
        name: JOB_QUEUES.outboxDispatch,
        data: {
          user_id: user.userId,
          kind: 'b6',
          priority: 'transactional',
          notification: { kind: 'b6', ref: paymentId },
        },
      },
    ]);
    expect(channel.calls.map((call) => call.method)).toEqual(['isChatMember']);
  });

  it('Telegram не ответил — B6 без ссылки сразу, ссылка — отдельной задачей с повторами', async () => {
    for (const method of ['isChatMember', 'createInvite'] as const) {
      sent.length = 0;
      const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
      const paymentId = randomUUID();
      const channel = fakeChannel();
      channel.failNext(method, new Error('relay timeout'));
      expect(
        await runChannelInvite(contextWith(channel), {
          user_id: user.userId,
          b6_payment_id: paymentId,
        }),
        method,
      ).toEqual({ status: 'announced', reason: 'channel_unavailable', queued: true });
      expect(sent.map((job) => [job.name, job.data.kind ?? null])).toEqual([
        [JOB_QUEUES.outboxDispatch, 'b6'],
        [JOB_QUEUES.channelInvite, null],
      ]);
      expect(sent[1]?.data).toEqual({ user_id: user.userId });
      expect(await invitesOf(user.userId)).toEqual([]);
    }
  });

  it('доступа уже нет (платёж вернули) — ни ссылки, ни B6', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: EXPIRED });
    const channel = fakeChannel();
    expect(
      await runChannelInvite(contextWith(channel), {
        user_id: user.userId,
        b6_payment_id: randomUUID(),
      }),
    ).toEqual({ status: 'skipped', reason: 'no_access' });
    expect(sent).toEqual([]);
    expect(channel.calls).toEqual([]);
  });
});

describe('channel.kick', () => {
  it('доступа нет: открытые ссылки отозваны, затем unban; использованные не трогаем', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: EXPIRED });
    const open = await insertInvite(user.userId);
    const used = await insertInvite(user.userId, { usedBy: user.chatId, revoked: true });
    const channel = fakeChannel();
    channel.members.add(user.chatId);

    expect(await runChannelKick(contextWith(channel), { user_id: user.userId })).toEqual({
      status: 'removed',
      revoked: 1,
    });
    expect(channel.calls).toEqual([
      { method: 'revokeInvite', args: [CHAT, open] },
      { method: 'removeFromChat', args: [CHAT, user.chatId] },
    ]);
    expect(channel.members.has(user.chatId)).toBe(false);
    const invites = await invitesOf(user.userId);
    expect(invites.find((row) => row.invite_link === open)?.revoked_at).toEqual(NOW);
    expect(invites.find((row) => row.invite_link === used)?.revoked_at).toEqual(NOW);

    // Повтор: ссылок уже нет, unban не участнику ничего не делает.
    expect(await runChannelKick(contextWith(channel), { user_id: user.userId })).toEqual({
      status: 'removed',
      revoked: 0,
    });
  });

  it('доступ снова есть (оплатил после постановки задачи) — не удаляем (§7.4)', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    await insertInvite(user.userId);
    const channel = fakeChannel();
    expect(await runChannelKick(contextWith(channel), { user_id: user.userId })).toEqual({
      status: 'skipped',
      reason: 'has_access',
    });
    expect(channel.calls).toEqual([]);
  });

  it('владелец или администратор канала — не удалить, в лог предупреждение', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: EXPIRED });
    const channel = fakeChannel();
    channel.admins.add(user.chatId);
    const log = memoryLogger();
    expect(
      await runChannelKick(contextWith(channel, log.logger), { user_id: user.userId }),
    ).toEqual({ status: 'skipped', reason: 'protected', revoked: 0 });
    expect(log.records()).toContainEqual(
      expect.objectContaining({
        level: 40,
        msg: 'channel.kick: владелец или администратор канала — удалить нельзя, доступа у него нет',
      }),
    );
  });
});

describe('channel.revoke', () => {
  it('вход по ссылке: отмечаем вошедшего и сразу отзываем ссылку; повтор ничего не меняет', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const link = await insertInvite(user.userId);
    const channel = fakeChannel();
    const job = { chat_id: CHAT, invite_link: link, used_by: user.chatId };

    expect(await runChannelRevoke(contextWith(channel), job)).toEqual({
      status: 'revoked',
      userId: user.userId,
      foreign: false,
    });
    expect(channel.calls).toEqual([{ method: 'revokeInvite', args: [CHAT, link] }]);
    expect(await invitesOf(user.userId)).toEqual([
      expect.objectContaining({ used_by: user.chatId, used_at: NOW, revoked_at: NOW }),
    ]);

    await runChannelRevoke(contextWith(channel), { ...job, used_by: 999 });
    expect(channel.calls).toHaveLength(1);
    expect((await invitesOf(user.userId))[0]?.used_by).toBe(user.chatId);
  });

  it('отзыв не прошёл — вход уже отмечен, повтор задачи отзывает', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const link = await insertInvite(user.userId);
    const channel = fakeChannel();
    channel.failNext('revokeInvite', new Error('fetch failed'));
    const job = { chat_id: CHAT, invite_link: link, used_by: user.chatId };
    await expect(runChannelRevoke(contextWith(channel), job)).rejects.toThrow('fetch failed');
    expect(await invitesOf(user.userId)).toEqual([
      expect.objectContaining({ used_by: user.chatId, revoked_at: null }),
    ]);
    await runChannelRevoke(contextWith(channel), job);
    expect((await invitesOf(user.userId))[0]?.revoked_at).toEqual(NOW);
  });

  it('вошёл не тот, кому выдали, — предупреждение, «чужих» не удаляем (§19 п. 11)', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: ACTIVE });
    const link = await insertInvite(user.userId);
    const channel = fakeChannel();
    const log = memoryLogger();
    expect(
      await runChannelRevoke(contextWith(channel, log.logger), {
        chat_id: CHAT,
        invite_link: link,
        used_by: 424_242,
      }),
    ).toMatchObject({ status: 'revoked', foreign: true });
    expect(channel.calls.map((call) => call.method)).toEqual(['revokeInvite']);
    expect(log.records()).toContainEqual(
      expect.objectContaining({
        level: 40,
        msg: 'channel.revoke: по ссылке вошёл не тот, кому её выдали (ссылку переслали)',
      }),
    );
  });

  it('ссылка не наша — не трогаем', async () => {
    const channel = fakeChannel();
    expect(
      await runChannelRevoke(contextWith(channel), {
        chat_id: CHAT,
        invite_link: 'https://t.me/+ownerlink',
        used_by: 77,
      }),
    ).toEqual({ status: 'skipped', reason: 'unknown_link' });
    expect(channel.calls).toEqual([]);
  });
});

describe('права бота в канале', () => {
  it('в порядке — info; не хватает — error; не проверить — error', async () => {
    const channel = fakeChannel();
    const log = memoryLogger();
    await checkChannelRights(channel, CHAT, log.logger);
    channel.rights = { isAdmin: true, canInviteUsers: true, canRestrictMembers: false };
    await checkChannelRights(channel, CHAT, log.logger);
    channel.failNext('channelRights', new Error('Bad Request: chat not found'));
    expect(await checkChannelRights(channel, CHAT, log.logger)).toBeUndefined();
    expect(log.records().map(({ level, msg }) => ({ level, msg }))).toEqual([
      { level: 30, msg: 'channel: права бота в канале в порядке' },
      {
        level: 50,
        msg: 'channel: бот не администратор канала или без прав «Добавление участников» и «Блокировка» — ссылки и удаление не работают',
      },
      { level: 50, msg: 'channel: не удалось проверить права бота в канале' },
    ]);
  });
});

describe('registerChannel', () => {
  async function startBoss() {
    const pgBoss = new PgBoss({
      connectionString: testDb.connectionString,
      schema: `pgboss_${randomUUID().replaceAll('-', '').slice(0, 8)}`,
      schedule: false,
    });
    pgBoss.on('error', () => {});
    await pgBoss.start();
    return pgBoss;
  }

  it('канал не задан — очереди есть (их ставят бот и access.recompute), задачи ждут', async () => {
    const pgBoss = await startBoss();
    const log = memoryLogger();
    try {
      await registerChannel(pgBoss, {
        db: testDb.db,
        logger: log.logger,
        config: { channelDisabledReason: 'не задан TG_CHANNEL_ID' } as WorkerConfig,
        telegram: undefined,
      });
      for (const [queue, options] of Object.entries(CHANNEL_QUEUE_OPTIONS)) {
        expect(await pgBoss.getQueue(queue)).toMatchObject({ name: queue, ...options });
      }
      expect(log.records()).toContainEqual(
        expect.objectContaining({
          level: 40,
          reason: 'не задан TG_CHANNEL_ID',
          msg: 'channel: закрытый канал выключен — задачи канала ждут в очереди',
        }),
      );
    } finally {
      await pgBoss.stop({ graceful: false });
    }
  }, 30_000);

  it('канал задан — права проверены при старте, задача выдаёт ссылку', async () => {
    const pgBoss = await startBoss();
    const log = memoryLogger();
    const channel = fakeChannel();
    let rightsChecked = false;
    try {
      await registerChannel(
        pgBoss,
        { db: testDb.db, logger: log.logger, config: {} as WorkerConfig, telegram: undefined },
        {
          channel,
          chatId: CHAT,
          now: () => new Date(),
          onRightsChecked: () => {
            rightsChecked = true;
          },
        },
      );
      await expect.poll(() => rightsChecked, { timeout: 5_000 }).toBe(true);
      expect(log.records()).toContainEqual(
        expect.objectContaining({ msg: 'channel: права бота в канале в порядке' }),
      );

      const user = await createTestUser(testDb.db, {
        trialEndsAt: new Date(Date.now() + 86_400_000),
      });
      // Сообщение со ссылкой ставится в outbox той же транзакцией — очередь должна быть.
      await pgBoss.createQueue(JOB_QUEUES.outboxDispatch);
      await pgBoss.send(JOB_QUEUES.channelInvite, { user_id: user.userId });
      await expect
        .poll(async () => (await invitesOf(user.userId)).length, { timeout: 15_000, interval: 200 })
        .toBe(1);
    } finally {
      await pgBoss.stop({ graceful: false });
    }
  }, 30_000);
});
