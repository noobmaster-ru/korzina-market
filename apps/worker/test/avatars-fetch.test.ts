import { randomInt, randomUUID } from 'node:crypto';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createImgproxySigner } from '@tema/storage';
import { createS3Client } from '@tema/storage/s3';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import { sql } from 'kysely';
import pino from 'pino';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AvatarsFetchContext,
  type ProfilePhotoSize,
  runAvatarsFetch,
  type TelegramPhotos,
} from '../src/avatars/fetch.ts';
import { IMAGE_CACHE_CONTROL } from '../src/images/process-job.ts';
import { createFakeImgcache, type FakeImgcache, TEST_IMGPROXY } from './images-helpers.ts';

// avatars.fetch (PLAN §5.4 «Аватар», §10; решение заказчика 28.09.2026) на настоящем PostgreSQL,
// fake-S3 и fake-imgcache. Bot API подменён: внешней сети нет.

let testDb: TestDatabase;
let fake: FakeS3;
let imgcache: FakeImgcache;
let photo: Buffer;
let clock = new Date('2026-09-28T10:00:00Z');

const SIZES: ProfilePhotoSize[] = [
  { file_id: 'small', file_unique_id: 'u-small', width: 160, height: 160 },
  { file_id: 'big', file_unique_id: 'u-big', width: 640, height: 640 },
  { file_id: 'mid', file_unique_id: 'u-mid', width: 320, height: 320 },
];

interface FakeTelegram {
  telegram: TelegramPhotos;
  files: string[];
  downloads: string[];
}

/**
 * Bot API: фото профиля (`null` — нет фото) или ошибка `getUserProfilePhotos`. `body` — файл
 * фото (по умолчанию `photo`).
 */
function fakeTelegram(
  sizes: ProfilePhotoSize[] | null,
  fail?: unknown,
  body?: () => Buffer,
): FakeTelegram {
  const files: string[] = [];
  const downloads: string[] = [];
  return {
    files,
    downloads,
    telegram: {
      async getUserProfilePhotos() {
        if (fail !== undefined) throw fail;
        return sizes === null
          ? { total_count: 0, photos: [] }
          : { total_count: 1, photos: [sizes] };
      },
      async getFile(fileId) {
        files.push(fileId);
        return { file_path: `photos/${fileId}.jpg` };
      },
      async fetchFile(filePath) {
        downloads.push(filePath);
        return new Response(new Uint8Array(body?.() ?? photo), {
          headers: { 'content-type': 'image/jpeg' },
        });
      },
    },
  };
}

function context(telegram: TelegramPhotos): AvatarsFetchContext {
  return {
    db: testDb.db,
    logger: pino({ level: 'silent' }),
    s3: createS3Client(fake.config()),
    telegram,
    warmup: {
      signer: createImgproxySigner(TEST_IMGPROXY),
      imgcacheUrl: imgcache.url,
      timeoutMs: 2_000,
    },
    now: () => clock,
  };
}

/** Пользователь с identity платформы. */
async function seedIdentity(platform: 'telegram' | 'max' = 'telegram'): Promise<string> {
  const user = await testDb.db
    .insertInto('users')
    .defaultValues()
    .returning('id')
    .executeTakeFirstOrThrow();
  const identity = await testDb.db
    .insertInto('user_identities')
    .values({ user_id: user.id, platform, external_id: randomInt(1_000_000, 2 ** 40) })
    .returning('id')
    .executeTakeFirstOrThrow();
  return identity.id;
}

/** Ключи в очереди на удаление из S3 (`avatar_cleanup`, её наполняет триггер БД). */
async function queuedForCleanup(): Promise<string[]> {
  const rows = await testDb.db.selectFrom('avatar_cleanup').select('key').orderBy('key').execute();
  return rows.map((row) => row.key);
}

function identityRow(id: string) {
  return testDb.db
    .selectFrom('user_identities')
    .select([
      'avatar_key',
      'avatar_w',
      'avatar_h',
      'avatar_thumbhash',
      'avatar_file_unique_id',
      'avatar_checked_at',
    ])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

beforeAll(async () => {
  [testDb, fake, imgcache, photo] = await Promise.all([
    createTestDatabase(),
    createFakeS3(),
    createFakeImgcache(),
    sharp({ create: { width: 640, height: 640, channels: 3, background: '#3a7bd5' } })
      .jpeg()
      .toBuffer(),
  ]);
});

afterAll(async () => {
  await Promise.all([testDb?.destroy(), fake?.close(), imgcache?.close()]);
});

beforeEach(async () => {
  imgcache.paths.length = 0;
  clock = new Date('2026-09-28T10:00:00Z');
  await sql`TRUNCATE avatar_cleanup`.execute(testDb.db);
});

describe('avatars.fetch', () => {
  it('фото есть — самый крупный размер в S3, поля аватара, прогрев пресета avatar', async () => {
    const id = await seedIdentity();
    const tg = fakeTelegram(SIZES);
    const outcome = await runAvatarsFetch(context(tg.telegram), { identity_id: id });

    expect(outcome.status).toBe('saved');
    expect(tg.files).toEqual(['big']);
    expect(tg.downloads).toEqual(['photos/big.jpg']);
    const row = await identityRow(id);
    expect(row).toMatchObject({
      avatar_w: 640,
      avatar_h: 640,
      avatar_file_unique_id: 'u-big',
      avatar_checked_at: clock,
    });
    // Фото профиля — отдельно от картинок каталога (images/): их удаляет avatars.cleanup.
    expect(row.avatar_key).toMatch(/^avatars\/[0-9a-f]{64}\.jpg$/);
    expect(row.avatar_thumbhash?.byteLength).toBeGreaterThan(0);
    const stored = fake.get(row.avatar_key as string);
    expect(stored?.contentType).toBe('image/jpeg');
    expect(stored?.cacheControl).toBe(IMAGE_CACHE_CONTROL);
    // Пресет `avatar` (§5.4): AVIF и WebP, 2x и 3x.
    expect(imgcache.paths).toHaveLength(4);
    for (const path of imgcache.paths) expect(path).toMatch(/\/avatar:x[23]\//);
    expect(outcome).toMatchObject({ key: row.avatar_key, warmed: 4 });
  });

  it('фото сменили — новое в S3 и в строке, прежнее — в очереди на удаление', async () => {
    const id = await seedIdentity();
    await runAvatarsFetch(context(fakeTelegram(SIZES).telegram), { identity_id: id });
    const before = await identityRow(id);

    const other = await sharp({
      create: { width: 640, height: 640, channels: 3, background: '#d53a7b' },
    })
      .jpeg()
      .toBuffer();
    const renewed: ProfilePhotoSize[] = [
      { file_id: 'new', file_unique_id: 'u-new', width: 640, height: 640 },
    ];
    const outcome = await runAvatarsFetch(
      context(fakeTelegram(renewed, undefined, () => other).telegram),
      { identity_id: id },
    );
    expect(outcome.status).toBe('saved');
    const after = await identityRow(id);
    expect(after.avatar_key).not.toBe(before.avatar_key);
    expect(after.avatar_file_unique_id).toBe('u-new');
    expect(fake.get(after.avatar_key as string)).toBeDefined();
    // Прежний объект удалит avatars.cleanup, проверив, что на него больше никто не ссылается.
    expect(await queuedForCleanup()).toEqual([before.avatar_key]);
    expect(fake.get(before.avatar_key as string)).toBeDefined();
  });

  it('фото то же — не качаем, только отметка проверки', async () => {
    const id = await seedIdentity();
    await runAvatarsFetch(context(fakeTelegram(SIZES).telegram), { identity_id: id });
    const before = await identityRow(id);

    clock = new Date('2026-10-06T10:00:00Z');
    const tg = fakeTelegram(SIZES);
    const outcome = await runAvatarsFetch(context(tg.telegram), { identity_id: id });
    expect(outcome.status).toBe('unchanged');
    expect(tg.files).toEqual([]);
    expect(await identityRow(id)).toEqual({ ...before, avatar_checked_at: clock });
  });

  it('фото убрали (или скрыли) — поля аватара очищены: в профиле пусто', async () => {
    const id = await seedIdentity();
    await runAvatarsFetch(context(fakeTelegram(SIZES).telegram), { identity_id: id });

    const outcome = await runAvatarsFetch(context(fakeTelegram(null).telegram), {
      identity_id: id,
    });
    expect(outcome.status).toBe('none');
    expect(await queuedForCleanup()).toEqual([expect.stringMatching(/^avatars\//)]);
    expect(await identityRow(id)).toEqual({
      avatar_key: null,
      avatar_w: null,
      avatar_h: null,
      avatar_thumbhash: null,
      avatar_file_unique_id: null,
      avatar_checked_at: clock,
    });
  });

  it('Telegram отказал (400) — прежнее фото остаётся, проверка отмечена', async () => {
    const id = await seedIdentity();
    await runAvatarsFetch(context(fakeTelegram(SIZES).telegram), { identity_id: id });
    const before = await identityRow(id);

    clock = new Date('2026-10-06T10:00:00Z');
    const rejected = Object.assign(new Error('Bad Request: user not found'), { error_code: 400 });
    const outcome = await runAvatarsFetch(context(fakeTelegram(SIZES, rejected).telegram), {
      identity_id: id,
    });
    expect(outcome).toEqual({ status: 'skipped', reason: 'rejected' });
    expect(await identityRow(id)).toEqual({ ...before, avatar_checked_at: clock });
  });

  it('сеть или 5xx — ошибка наружу (повтор pg-boss), в БД ничего не меняется', async () => {
    const id = await seedIdentity();
    const outcome = runAvatarsFetch(
      context(fakeTelegram(SIZES, new Error('ECONNRESET')).telegram),
      {
        identity_id: id,
      },
    );
    await expect(outcome).rejects.toThrow('ECONNRESET');
    expect((await identityRow(id)).avatar_checked_at).toBeNull();
  });

  it('не Telegram, нет identity, неверные данные — пропуск без запросов', async () => {
    const tg = fakeTelegram(SIZES);
    const ctx = context(tg.telegram);
    expect(await runAvatarsFetch(ctx, { identity_id: await seedIdentity('max') })).toEqual({
      status: 'skipped',
      reason: 'not_telegram',
    });
    expect(await runAvatarsFetch(ctx, { identity_id: randomUUID() })).toEqual({
      status: 'skipped',
      reason: 'identity_missing',
    });
    expect(await runAvatarsFetch(ctx, { identity_id: 'нет' })).toEqual({
      status: 'skipped',
      reason: 'invalid_job',
    });
    expect(tg.files).toEqual([]);
  });
});
