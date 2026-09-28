import { randomInt } from 'node:crypto';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createS3Client } from '@tema/storage/s3';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import { sql } from 'kysely';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AvatarsCleanupContext,
  type AvatarsCleanupResult,
  runAvatarsCleanup,
} from '../src/avatars/cleanup.ts';
import { lockAvatarKey } from '../src/avatars/storage.ts';

// avatars.cleanup (PLAN §5.4 «Аватар», §10; 152-ФЗ, §15): прежние фото профиля — из S3, если
// на них больше никто не ссылается. Настоящий PostgreSQL (очередь `avatar_cleanup` наполняет
// триггер из миграции 20260928100000) и fake-S3.

let testDb: TestDatabase;
let fake: FakeS3;
let ctx: AvatarsCleanupContext;
let serial = 0;

/** Новый ключ фото профиля на каждый вызов: fake-S3 общий на весь файл. */
function newKey(): string {
  serial += 1;
  return `avatars/${String(serial).padStart(64, '0')}.jpg`;
}

const photoFields = (key: string) => ({
  avatar_key: key,
  avatar_w: 640,
  avatar_h: 640,
  avatar_thumbhash: Buffer.from([1, 2, 3]),
  avatar_file_unique_id: `u-${key}`,
});

const NO_PHOTO = {
  avatar_key: null,
  avatar_w: null,
  avatar_h: null,
  avatar_thumbhash: null,
  avatar_file_unique_id: null,
};

/** Пользователь с фото `key` в профиле; объект фото — в S3. */
async function seedIdentity(key: string): Promise<string> {
  fake.put(key, 'jpeg', 'image/jpeg');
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
      external_id: randomInt(1_000_000, 2 ** 40),
      ...photoFields(key),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return identity.id;
}

async function setPhoto(id: string, key: string | null): Promise<void> {
  if (key !== null) fake.put(key, 'jpeg', 'image/jpeg');
  await testDb.db
    .updateTable('user_identities')
    .set(key === null ? NO_PHOTO : photoFields(key))
    .where('id', '=', id)
    .execute();
}

async function queued(): Promise<string[]> {
  const rows = await testDb.db.selectFrom('avatar_cleanup').select('key').orderBy('key').execute();
  return rows.map((row) => row.key);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  [testDb, fake] = await Promise.all([createTestDatabase(), createFakeS3()]);
  ctx = { db: testDb.db, s3: createS3Client(fake.config()), logger: pino({ level: 'silent' }) };
});

afterAll(async () => {
  await Promise.all([testDb?.destroy(), fake?.close()]);
});

beforeEach(async () => {
  await sql`TRUNCATE avatar_cleanup`.execute(testDb.db);
});

describe('avatars.cleanup', () => {
  it('прежнее фото — из S3; то же фото у другого пользователя — остаётся до его смены', async () => {
    const [own, shared, fresh] = [newKey(), newKey(), newKey()];
    const a = await seedIdentity(own);
    const b = await seedIdentity(shared);
    const c = await seedIdentity(shared);

    await setPhoto(a, fresh);
    await setPhoto(b, null);
    expect(await queued()).toEqual([own, shared].sort());

    expect(await runAvatarsCleanup(ctx)).toEqual({ deleted: 1, kept: 1 });
    expect(fake.get(own)).toBeUndefined();
    expect(fake.get(shared)).toBeDefined();
    expect(fake.get(fresh)).toBeDefined();
    expect(await queued()).toEqual([]);

    // Последний владелец убрал фото — теперь его можно удалить.
    await setPhoto(c, null);
    expect(await runAvatarsCleanup(ctx)).toEqual({ deleted: 1, kept: 0 });
    expect(fake.get(shared)).toBeUndefined();
  });

  it('удаление пользователя (каскадом) тоже удаляет его фото', async () => {
    const key = newKey();
    const id = await seedIdentity(key);
    const { user_id } = await testDb.db
      .selectFrom('user_identities')
      .select('user_id')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    await testDb.db.deleteFrom('users').where('id', '=', user_id).execute();

    expect(await runAvatarsCleanup(ctx)).toEqual({ deleted: 1, kept: 0 });
    expect(fake.get(key)).toBeUndefined();
  });

  it('не больше limit ключей за запуск, остальные — следующим', async () => {
    const keys = [newKey(), newKey(), newKey()];
    await testDb.db
      .insertInto('avatar_cleanup')
      .values(keys.map((key) => ({ key })))
      .execute();

    expect(await runAvatarsCleanup(ctx, { limit: 2 })).toEqual({ deleted: 2, kept: 0 });
    expect(await queued()).toHaveLength(1);
    expect(await runAvatarsCleanup(ctx, { limit: 2 })).toEqual({ deleted: 1, kept: 0 });
    expect(await runAvatarsCleanup(ctx)).toEqual({ deleted: 0, kept: 0 });
  });

  it('сбой S3 — ошибка наружу (повтор pg-boss), ключ остаётся в очереди', async () => {
    const key = newKey();
    fake.put(key, 'jpeg', 'image/jpeg');
    await testDb.db.insertInto('avatar_cleanup').values({ key }).execute();

    // 503 на все попытки клиента (1 + 3 повтора).
    fake.failNext(4);
    await expect(runAvatarsCleanup(ctx)).rejects.toThrow();
    expect(await queued()).toEqual([key]);
    expect(fake.get(key)).toBeDefined();

    expect(await runAvatarsCleanup(ctx)).toEqual({ deleted: 1, kept: 0 });
    expect(fake.get(key)).toBeUndefined();
  });

  it('другой пользователь сейчас записывает то же фото — очистка ждёт его и оставляет объект', async () => {
    // Ключ в очереди, ссылок нет. Параллельно avatars.fetch другого пользователя кладёт то же
    // фото (тот же хеш): под блокировкой ключа — объект в S3, затем ссылка из строки.
    const key = newKey();
    fake.put(key, 'jpeg', 'image/jpeg');
    await testDb.db.insertInto('avatar_cleanup').values({ key }).execute();
    const otherPrevious = newKey();
    const other = await seedIdentity(otherPrevious);

    let settled = false;
    let cleanup: Promise<AvatarsCleanupResult> | undefined;
    await testDb.db.transaction().execute(async (trx) => {
      await lockAvatarKey(trx, key);
      cleanup = runAvatarsCleanup(ctx).finally(() => {
        settled = true;
      });
      await pause(300);
      expect(settled).toBe(false);
      await trx
        .updateTable('user_identities')
        .set(photoFields(key))
        .where('id', '=', other)
        .execute();
    });

    // Тот же запуск разбирает и прежнее фото `other`: его поставил триггер при COMMIT.
    expect(await cleanup).toEqual({ deleted: 1, kept: 1 });
    expect(fake.get(key)).toBeDefined();
    expect(fake.get(otherPrevious)).toBeUndefined();
  });

  it('пользователь отпускает фото, пока очистка его проверяет, — объект всё равно удалён', async () => {
    // Фото у двоих; первый уже сменил его (ключ в очереди). Второй убирает фото в транзакции,
    // которая ещё не закоммичена, а очистка как раз берёт этот ключ. Триггер держит блокировку
    // ключа до COMMIT: очистка увидит, что ссылок больше нет. Без неё она сочла бы фото занятым
    // и сняла ключ с очереди, а вставка триггера уже упёрлась в этот ключ — фото осталось бы
    // в S3 навсегда.
    const key = newKey();
    const first = await seedIdentity(key);
    const second = await seedIdentity(key);
    await setPhoto(first, null);
    expect(await queued()).toEqual([key]);

    let cleanup: Promise<AvatarsCleanupResult> | undefined;
    await testDb.db.transaction().execute(async (trx) => {
      await trx.updateTable('user_identities').set(NO_PHOTO).where('id', '=', second).execute();
      cleanup = runAvatarsCleanup(ctx);
      await pause(300);
    });

    expect(await cleanup).toEqual({ deleted: 1, kept: 0 });
    expect(fake.get(key)).toBeUndefined();
    expect(await queued()).toEqual([]);
  });
});
