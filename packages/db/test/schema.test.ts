import { randomUUID } from 'node:crypto';
import { type Insertable, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEV_TELEGRAM_USER, seedDevUser } from '../src/dev-user.ts';
import { ACCESS_STATES, CURRENCIES, PLATFORMS } from '../src/enums.ts';
import type { Database, Platform, Users } from '../src/index.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// Коды ошибок PostgreSQL.
const UNIQUE_VIOLATION = { code: '23505' };
const FOREIGN_KEY_VIOLATION = { code: '23503' };
const CHECK_VIOLATION = { code: '23514' };

let testDb: TestDatabase;
let db: Database;

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
});

afterAll(async () => {
  await testDb?.destroy();
});

beforeEach(async () => {
  await sql`TRUNCATE users CASCADE`.execute(db);
});

// Тесты намеренно передают недопустимые значения, поэтому вход не типизирован.
async function insertUser(values: Record<string, unknown> = {}): Promise<string> {
  const insert = db.insertInto('users');
  const row = await (Object.keys(values).length
    ? insert.values(values as Insertable<Users>)
    : insert.defaultValues()
  )
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function insertIdentity(userId: string, externalId: number, platform = 'telegram') {
  return db
    .insertInto('user_identities')
    .values({ user_id: userId, platform: platform as Platform, external_id: externalId })
    .returningAll()
    .executeTakeFirstOrThrow();
}

describe('users', () => {
  it('id по умолчанию — uuidv7, значения по умолчанию из плана', async () => {
    const id = await insertUser();
    const user = await db
      .selectFrom('users')
      .selectAll()
      .select(sql<number>`uuid_extract_version(id)`.as('version'))
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(user.version).toBe(7);
    expect(user.currency).toBe('RUB');
    expect(user.access_state).toBe('inactive');
    expect(user.trial_started_at).toBeNull();
    expect(user.created_at).toBeInstanceOf(Date);
  });

  it('CHECK currency принимает ровно CURRENCIES', async () => {
    for (const currency of CURRENCIES) await insertUser({ currency });
    await expect(insertUser({ currency: 'USD' })).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('CHECK access_state принимает ровно ACCESS_STATES', async () => {
    for (const access_state of ACCESS_STATES) await insertUser({ access_state });
    await expect(insertUser({ access_state: 'active' })).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('CHECK триала: обе даты или ни одной, конец позже начала', async () => {
    const start = new Date('2026-09-26T00:00:00Z');
    const end = new Date('2026-10-26T00:00:00Z');
    await insertUser({ trial_started_at: start, trial_ends_at: end });
    await expect(insertUser({ trial_started_at: start })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertUser({ trial_ends_at: end })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(insertUser({ trial_started_at: end, trial_ends_at: start })).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
  });

  it('старт триала по §8.1 срабатывает один раз', async () => {
    const id = await insertUser();
    const startTrial = () =>
      sql`
        UPDATE users SET trial_started_at = now(), trial_ends_at = now() + interval '30 days'
        WHERE id = ${id} AND trial_started_at IS NULL
      `.execute(db);
    expect((await startTrial()).numAffectedRows).toBe(1n);
    expect((await startTrial()).numAffectedRows).toBe(0n);
  });
});

describe('user_identities', () => {
  it('id — uuidv7, external_id читается как number', async () => {
    const userId = await insertUser();
    const identity = await insertIdentity(userId, 7_000_000_001);
    expect(identity.external_id).toBe(7_000_000_001);
    expect(identity.allows_write_to_pm).toBe(false);
    const { rows } = await sql<{ v: number }>`
      SELECT uuid_extract_version(${identity.id}::uuid) AS v
    `.execute(db);
    expect(rows[0]?.v).toBe(7);
  });

  it('UNIQUE (platform, external_id)', async () => {
    const a = await insertUser();
    const b = await insertUser();
    await insertIdentity(a, 42);
    await expect(insertIdentity(b, 42)).rejects.toMatchObject(UNIQUE_VIOLATION);
    // Тот же номер на другой платформе — другой аккаунт.
    await insertIdentity(b, 42, 'max');
  });

  it('UNIQUE (user_id, platform): один аккаунт платформы на пользователя', async () => {
    const userId = await insertUser();
    await insertIdentity(userId, 1);
    await expect(insertIdentity(userId, 2)).rejects.toMatchObject(UNIQUE_VIOLATION);
  });

  it('CHECK platform принимает ровно PLATFORMS', async () => {
    let externalId = 100;
    for (const platform of PLATFORMS)
      await insertIdentity(await insertUser(), externalId++, platform);
    await expect(insertIdentity(await insertUser(), externalId, 'vk')).rejects.toMatchObject(
      CHECK_VIOLATION,
    );
  });

  it('FK на users: несуществующий пользователь, каскадное удаление', async () => {
    await expect(insertIdentity(randomUUID(), 5)).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);

    const userId = await insertUser();
    await insertIdentity(userId, 5);
    await db.deleteFrom('users').where('id', '=', userId).execute();
    const left = await db.selectFrom('user_identities').select('id').execute();
    expect(left).toEqual([]);
  });

  it('updated_at сдвигается только при реальном изменении', async () => {
    const identity = await insertIdentity(await insertUser(), 9);

    const same = await db
      .updateTable('user_identities')
      .set({ username: null })
      .where('id', '=', identity.id)
      .returning('updated_at')
      .executeTakeFirstOrThrow();
    expect(same.updated_at).toEqual(identity.updated_at);

    const changed = await db
      .updateTable('user_identities')
      .set({ username: 'renamed' })
      .where('id', '=', identity.id)
      .returning('updated_at')
      .executeTakeFirstOrThrow();
    expect(changed.updated_at.getTime()).toBeGreaterThan(identity.updated_at.getTime());
  });
});

describe('user_identities: фото профиля (миграция 20260928100000)', () => {
  const avatar = (key: string) => ({
    avatar_key: key,
    avatar_w: 640,
    avatar_h: 640,
    avatar_thumbhash: Buffer.from([1, 2, 3]),
    avatar_file_unique_id: `u-${key}`,
  });
  const NO_AVATAR = {
    avatar_key: null,
    avatar_w: null,
    avatar_h: null,
    avatar_thumbhash: null,
    avatar_file_unique_id: null,
  };

  async function setAvatar(id: string, values: Record<string, unknown>) {
    await db.updateTable('user_identities').set(values).where('id', '=', id).execute();
  }

  async function queued(): Promise<string[]> {
    const rows = await db.selectFrom('avatar_cleanup').select('key').orderBy('key').execute();
    return rows.map((row) => row.key);
  }

  beforeEach(async () => {
    await sql`TRUNCATE avatar_cleanup`.execute(db);
  });

  it('CHECK: фото целиком или никак, ключ — только в avatars/', async () => {
    const { id } = await insertIdentity(await insertUser(), 11);
    await setAvatar(id, avatar('avatars/a.jpg'));
    // Пустая ширина при ключе и ключ без остальных полей (NULL в CHECK — не «да»).
    await expect(setAvatar(id, { avatar_w: null })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(setAvatar(id, { avatar_key: null })).rejects.toMatchObject(CHECK_VIOLATION);
    // Картинки каталога лежат в images/: на них фото профиля ссылаться не может.
    await expect(setAvatar(id, avatar('images/a.jpg'))).rejects.toMatchObject(CHECK_VIOLATION);
    await setAvatar(id, NO_AVATAR);
    await expect(
      db.insertInto('avatar_cleanup').values({ key: 'images/a.jpg' }).execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('строка перестала ссылаться на фото — ключ в очереди avatar_cleanup, один раз', async () => {
    const a = await insertIdentity(await insertUser(), 12);
    const b = await insertIdentity(await insertUser(), 13);
    await setAvatar(a.id, avatar('avatars/1.jpg'));
    await setAvatar(b.id, avatar('avatars/1.jpg'));
    expect(await queued()).toEqual([]);

    // То же значение и правки без ключа — не повод.
    await setAvatar(a.id, avatar('avatars/1.jpg'));
    await setAvatar(a.id, { avatar_checked_at: new Date() });
    expect(await queued()).toEqual([]);

    // Новое фото, затем «фото нет»; у второго то же прежнее фото — ключ в очереди один.
    await setAvatar(a.id, avatar('avatars/2.jpg'));
    await setAvatar(b.id, NO_AVATAR);
    await setAvatar(a.id, NO_AVATAR);
    expect(await queued()).toEqual(['avatars/1.jpg', 'avatars/2.jpg']);
  });

  it('удаление identity и каскадное удаление пользователя тоже ставят ключ', async () => {
    const userA = await insertUser();
    const a = await insertIdentity(userA, 14);
    const b = await insertIdentity(await insertUser(), 15);
    await setAvatar(a.id, avatar('avatars/a.jpg'));
    await setAvatar(b.id, avatar('avatars/b.jpg'));

    await db.deleteFrom('user_identities').where('id', '=', b.id).execute();
    await db.deleteFrom('users').where('id', '=', userA).execute();
    expect(await queued()).toEqual(['avatars/a.jpg', 'avatars/b.jpg']);
  });
});

describe('парсеры типов pg', () => {
  it('int8 → number, вне safe integer — ошибка', async () => {
    const { rows } = await sql<{ n: number }>`SELECT 9007199254740991::int8 AS n`.execute(db);
    expect(rows[0]?.n).toBe(Number.MAX_SAFE_INTEGER);
    await expect(sql`SELECT 9007199254740992::int8 AS n`.execute(db)).rejects.toThrow(RangeError);
  });

  it('date → строка YYYY-MM-DD, numeric → строка', async () => {
    const { rows } = await sql<{ d: string; x: string }>`
      SELECT '2026-09-26'::date AS d, 5.94::numeric AS x
    `.execute(db);
    expect(rows[0]).toEqual({ d: '2026-09-26', x: '5.94' });
  });
});

describe('dev-сид', () => {
  it('создаёт одного пользователя с telegram-identity и идемпотентен', async () => {
    const first = await seedDevUser(db);
    const second = await seedDevUser(db);
    expect(second.userId).toBe(first.userId);

    const identities = await db.selectFrom('user_identities').selectAll().execute();
    expect(identities).toHaveLength(1);
    expect(identities[0]).toMatchObject({
      user_id: first.userId,
      platform: 'telegram',
      external_id: DEV_TELEGRAM_USER.id,
      username: DEV_TELEGRAM_USER.username,
      first_name: DEV_TELEGRAM_USER.first_name,
      allows_write_to_pm: true,
    });
    const users = await db.selectFrom('users').select('access_state').execute();
    expect(users).toEqual([{ access_state: 'inactive' }]);
  });
});
