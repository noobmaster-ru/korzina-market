import { bootstrapResponseSchema, tmaAuthorization } from '@tema/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AVATAR_REFRESH_MS, type AvatarJobs } from '../src/avatars.ts';
import {
  createTestContext,
  randomTelegramUser,
  signUser,
  type TelegramUser,
  type TestContext,
} from './helpers.ts';

// Фото пользователя в bootstrap (PLAN §5.4 «Аватар», §10 `avatars.fetch`; решение заказчика
// 28.09.2026): фото из S3 — пресет `avatar`, нет — `null`; задача worker ставится, если фото ещё
// не проверяли или проверяли больше недели назад, и её сбой не ломает вход.

let ctx: TestContext;
const enqueued: string[] = [];
let failEnqueue = false;
let clock = new Date('2026-09-28T10:00:00Z');

const avatars: AvatarJobs = {
  async enqueue(identityId) {
    if (failEnqueue) throw new Error('pg-boss недоступен');
    enqueued.push(identityId);
  },
};

beforeAll(async () => {
  ctx = await createTestContext({
    initDataMaxAgeSeconds: 10 * 365 * 24 * 3600,
    deps: { avatars, now: () => clock },
  });
});

afterAll(async () => {
  await ctx?.close();
});

beforeEach(() => {
  enqueued.length = 0;
  failEnqueue = false;
  clock = new Date('2026-09-28T10:00:00Z');
});

async function bootstrap(user: TelegramUser) {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: { authorization: tmaAuthorization(signUser(user)) },
  });
  expect(response.statusCode, response.body).toBe(200);
  return bootstrapResponseSchema.parse(response.json());
}

async function identityId(user: TelegramUser): Promise<string> {
  const row = await ctx.db
    .selectFrom('user_identities')
    .select('id')
    .where('platform', '=', 'telegram')
    .where('external_id', '=', user.id)
    .executeTakeFirstOrThrow();
  return row.id;
}

describe('bootstrap: фото профиля', () => {
  it('первый вход — фото нет, задача avatars.fetch поставлена', async () => {
    const user = randomTelegramUser();
    const body = await bootstrap(user);
    expect(body.user.identity.avatar).toBeNull();
    expect(enqueued).toEqual([await identityId(user)]);
  });

  it('фото загружено — пресет avatar; неделю не перепроверяем, потом — снова задача', async () => {
    const user = randomTelegramUser();
    await bootstrap(user);
    const id = await identityId(user);
    await ctx.db
      .updateTable('user_identities')
      .set({
        avatar_key: 'avatars/avatar.jpg',
        avatar_w: 640,
        avatar_h: 640,
        avatar_thumbhash: Buffer.from([1, 2, 3]),
        avatar_file_unique_id: 'AQADphoto',
        avatar_checked_at: clock,
      })
      .where('id', '=', id)
      .execute();
    enqueued.length = 0;

    const body = await bootstrap(user);
    const avatar = body.user.identity.avatar;
    expect(avatar).toMatchObject({ width: 640, height: 640, thumbhash: 'AQID' });
    // Подписанные URL пресета `avatar` (60×60, §5.4), ключ S3 наружу не уходит.
    expect(avatar?.avif.x3).toMatch(/^\/img\/[\w-]+\/avatar:x3\/[\w-]+\.avif$/);
    expect(JSON.stringify(avatar)).not.toContain('avatars/avatar.jpg');
    expect(enqueued).toEqual([]);

    clock = new Date(clock.getTime() + AVATAR_REFRESH_MS - 60_000);
    await bootstrap(user);
    expect(enqueued).toEqual([]);

    clock = new Date(clock.getTime() + 120_000);
    await bootstrap(user);
    expect(enqueued).toEqual([id]);
  });

  it('задача не поставилась — вход всё равно проходит, в логе предупреждение', async () => {
    failEnqueue = true;
    const body = await bootstrap(randomTelegramUser());
    expect(body.user.identity.avatar).toBeNull();
    expect(ctx.logs.text()).toContain('не удалось поставить avatars.fetch');
  });
});
