import { randomInt, randomUUID } from 'node:crypto';
import { JOB_QUEUES } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import { PgBoss } from 'pg-boss';
import pino from 'pino';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// Постановка задачи из bootstrap (apps/api). Импорт через границу приложений — только в тесте,
// как в images-e2e: связку «API ставит → worker выполняет» с настоящим pg-boss видно только здесь.
import { pgBossAvatarJobs } from '../../api/src/avatars.ts';
import type { TelegramPhotos } from '../src/avatars/fetch.ts';
import { AVATARS_CLEANUP_CRON, registerAvatarsCleanup } from '../src/jobs/avatars-cleanup.ts';
import { AVATARS_FETCH_QUEUE_OPTIONS, registerAvatarsFetch } from '../src/jobs/avatars-fetch.ts';
import type { JobDeps } from '../src/jobs.ts';
import { createFakeImgcache, type FakeImgcache, TEST_IMGPROXY } from './images-helpers.ts';

// avatars.fetch целиком (PLAN §5.4, §10): bootstrap ставит задачу через pg-boss 12 с throttle
// по identity, воркер её забирает, фото профиля — в S3 и в `user_identities`. avatars.cleanup —
// по расписанию удаляет из S3 прежнее фото.

const queue = JOB_QUEUES.avatarsFetch;
let testDb: TestDatabase;
let fake: FakeS3;
let imgcache: FakeImgcache;
let boss: PgBoss;
let photo: Buffer;

const telegram: TelegramPhotos = {
  async getUserProfilePhotos() {
    return {
      total_count: 1,
      photos: [[{ file_id: 'big', file_unique_id: 'u-big', width: 640, height: 640 }]],
    };
  },
  async getFile(fileId) {
    return { file_path: `photos/${fileId}.jpg` };
  },
  async fetchFile() {
    return new Response(new Uint8Array(photo), { headers: { 'content-type': 'image/jpeg' } });
  },
};

beforeAll(async () => {
  [testDb, fake, imgcache, photo] = await Promise.all([
    createTestDatabase(),
    createFakeS3(),
    createFakeImgcache(),
    sharp({ create: { width: 640, height: 640, channels: 3, background: '#5ab0e0' } })
      .jpeg()
      .toBuffer(),
  ]);
  // pg-boss в одноразовой БД: схема удалится вместе с ней. Без расписаний и обслуживания.
  boss = new PgBoss({
    connectionString: testDb.connectionString,
    schema: `pgboss_${randomUUID().replaceAll('-', '').slice(0, 8)}`,
    schedule: false,
    supervise: false,
  });
  boss.on('error', () => {});
  await boss.start();
  const deps: JobDeps = {
    logger: pino({ level: 'silent' }),
    db: testDb.db,
    config: {
      databaseUrl: testDb.connectionString,
      logLevel: 'silent',
      healthFile: undefined,
      telegram: undefined,
      images: {
        s3: fake.config(),
        warmup: { imgcacheUrl: imgcache.url, imgproxy: TEST_IMGPROXY },
      },
    },
    telegram: undefined,
  };
  await registerAvatarsFetch(boss, deps, { telegram });
  await registerAvatarsCleanup(boss, deps);
}, 60_000);

afterAll(async () => {
  await boss?.stop({ graceful: false }).catch(() => {});
  await Promise.all([testDb?.destroy(), fake?.close(), imgcache?.close()]);
}, 60_000);

describe('avatars.fetch через pg-boss', () => {
  it('настройки очереди: повторы с экспонентой и срок попытки', async () => {
    expect(await boss.getQueue(queue)).toMatchObject({
      retryLimit: AVATARS_FETCH_QUEUE_OPTIONS.retryLimit,
      retryDelay: AVATARS_FETCH_QUEUE_OPTIONS.retryDelay,
      retryBackoff: true,
      expireInSeconds: AVATARS_FETCH_QUEUE_OPTIONS.expireInSeconds,
    });
  });

  it('bootstrap ставит задачу (повтор в пределах часа — нет), воркер кладёт фото', async () => {
    const user = await testDb.db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    const identity = await testDb.db
      .insertInto('user_identities')
      .values({ user_id: user.id, platform: 'telegram', external_id: randomInt(1e6, 2 ** 40) })
      .returning('id')
      .executeTakeFirstOrThrow();

    const jobs = pgBossAvatarJobs(boss);
    await jobs.enqueue(identity.id);
    await jobs.enqueue(identity.id);
    expect(await boss.findJobs(queue, { data: { identity_id: identity.id } })).toHaveLength(1);

    await expect
      .poll(
        async () =>
          (
            await testDb.db
              .selectFrom('user_identities')
              .select('avatar_key')
              .where('id', '=', identity.id)
              .executeTakeFirstOrThrow()
          ).avatar_key,
        { timeout: 20_000, interval: 200 },
      )
      .toMatch(/^avatars\/[0-9a-f]{64}\.jpg$/);
    expect(fake.keys().filter((key) => key.startsWith('avatars/'))).toHaveLength(1);
    expect(fake.keys().filter((key) => key.startsWith('images/'))).toEqual([]);
  }, 40_000);

  it('avatars.cleanup: расписание раз в 10 минут; задача удаляет из S3 прежнее фото', async () => {
    expect(await boss.getSchedules(JOB_QUEUES.avatarsCleanup)).toMatchObject([
      { name: JOB_QUEUES.avatarsCleanup, cron: AVATARS_CLEANUP_CRON },
    ]);

    // Прежнее фото пользователя (ключ поставил в очередь триггер) — объект ещё в S3.
    const previous = `avatars/${'e'.repeat(64)}.jpg`;
    fake.put(previous, 'jpeg', 'image/jpeg');
    const user = await testDb.db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    const identity = await testDb.db
      .insertInto('user_identities')
      .values({
        user_id: user.id,
        platform: 'telegram',
        external_id: randomInt(1e6, 2 ** 40),
        avatar_key: previous,
        avatar_w: 640,
        avatar_h: 640,
        avatar_thumbhash: Buffer.from([1, 2, 3]),
        avatar_file_unique_id: 'u-previous',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await testDb.db
      .updateTable('user_identities')
      .set({
        avatar_key: null,
        avatar_w: null,
        avatar_h: null,
        avatar_thumbhash: null,
        avatar_file_unique_id: null,
      })
      .where('id', '=', identity.id)
      .execute();

    // Запуск по расписанию — та же задача без данных.
    await boss.send(JOB_QUEUES.avatarsCleanup, {});
    await expect.poll(() => fake.get(previous), { timeout: 20_000, interval: 200 }).toBeUndefined();
    expect(await testDb.db.selectFrom('avatar_cleanup').select('key').execute()).toEqual([]);
  }, 40_000);
});
