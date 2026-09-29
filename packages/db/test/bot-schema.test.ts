import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NOTIFICATION_KINDS } from '../src/enums.ts';
import type { Database } from '../src/index.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

// Схема бота (PLAN §7, §9; этап 4): тексты — правки админки, баннеры — слоты с кэшем file_id,
// контакт поддержки в настройках.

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

describe('bot_texts', () => {
  it('ключ — строчные, цифры, «.» и «_»; пустой текст нельзя', async () => {
    await db.insertInto('bot_texts').values({ key: 'button.pay_card', body: 'Оплата' }).execute();
    for (const key of ['B1', 'b1.', '.b1', 'b 1', 'b1..x']) {
      await expect(
        db.insertInto('bot_texts').values({ key, body: 'x' }).execute(),
        key,
      ).rejects.toMatchObject(CHECK_VIOLATION);
    }
    await expect(
      db.insertInto('bot_texts').values({ key: 'b3', body: ' \n ' }).execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe('bot_assets', () => {
  it('миграции создают слоты B1, B3, B4 и B6 без картинок', async () => {
    expect(
      await db
        .selectFrom('bot_assets')
        .select(['key', 's3_key', 'telegram_file_id'])
        .orderBy('key')
        .execute(),
    ).toEqual([
      { key: 'b1', s3_key: null, telegram_file_id: null },
      { key: 'b3', s3_key: null, telegram_file_id: null },
      { key: 'b4', s3_key: null, telegram_file_id: null },
      { key: 'b6', s3_key: null, telegram_file_id: null },
    ]);
  });

  it('картинка — ключ images/ вместе с размерами; file_id — вместе с ключом, для которого получен', async () => {
    const set = (values: Record<string, unknown>) =>
      db.updateTable('bot_assets').set(values).where('key', '=', 'b1').execute();
    await set({ s3_key: 'images/a.jpg', width: 1080, height: 1080 });
    await set({ telegram_file_id: 'AgAC', telegram_file_key: 'images/a.jpg' });
    await expect(set({ width: null })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(set({ s3_key: 'uploads/a.jpg' })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(set({ height: 0 })).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(set({ telegram_file_key: null })).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it('updated_at меняется при правке', async () => {
    const before = await db
      .selectFrom('bot_assets')
      .select('updated_at')
      .where('key', '=', 'b3')
      .executeTakeFirstOrThrow();
    await sql`SELECT pg_sleep(0.01)`.execute(db);
    await db
      .updateTable('bot_assets')
      .set({ upload_key: 'uploads/b3.jpg' })
      .where('key', '=', 'b3')
      .execute();
    const after = await db
      .selectFrom('bot_assets')
      .select('updated_at')
      .where('key', '=', 'b3')
      .executeTakeFirstOrThrow();
    expect(after.updated_at.getTime()).toBeGreaterThan(before.updated_at.getTime());
  });
});

describe('app_settings.support_username', () => {
  it('временно — username ведущего проект; формат username Telegram без «@»; NULL — без контакта', async () => {
    const settings = await db
      .selectFrom('app_settings')
      .select('support_username')
      .executeTakeFirstOrThrow();
    expect(settings.support_username).toBe('noobmaster_rus');
    for (const bad of ['@tema_help', 'ab', '1tema_help', 'tema help', 'tema_help_']) {
      await expect(
        db.updateTable('app_settings').set({ support_username: bad }).execute(),
        bad,
      ).rejects.toMatchObject(CHECK_VIOLATION);
    }
    await db.updateTable('app_settings').set({ support_username: null }).execute();
    await db.updateTable('app_settings').set({ support_username: 'Tema_Help1' }).execute();
  });
});

describe('notifications_sent', () => {
  it('виды из src/enums.ts; отправлено или отказ — что-то одно; удаление пользователя — каскадом', async () => {
    const user = await db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('notifications_sent')
      .values(NOTIFICATION_KINDS.map((kind) => ({ user_id: user.id, kind, ref: 'trial' })))
      .execute();
    await expect(
      db
        .insertInto('notifications_sent')
        .values({ user_id: user.id, kind: 'b1', ref: 'trial' })
        .execute(),
    ).rejects.toMatchObject({ code: '23505' });
    await expect(
      sql`INSERT INTO notifications_sent (user_id, kind, ref) VALUES (${user.id}, 'b9', 'x')`.execute(
        db,
      ),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await expect(
      db
        .updateTable('notifications_sent')
        .set({ sent_at: new Date(), failure: 'blocked' })
        .where('kind', '=', 'b1')
        .execute(),
    ).rejects.toMatchObject(CHECK_VIOLATION);
    await db.deleteFrom('users').where('id', '=', user.id).execute();
    expect(
      await db
        .selectFrom('notifications_sent')
        .selectAll()
        .where('user_id', '=', user.id)
        .execute(),
    ).toEqual([]);
  });
});
