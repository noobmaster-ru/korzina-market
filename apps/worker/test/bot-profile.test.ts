import { JOB_QUEUES } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { BOT_TEXTS } from '@tema/telegram';
import type { BotCommand, MenuButton } from 'grammy/types';
import { PgBoss } from 'pg-boss';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type BotProfileApi, runProfileSync } from '../src/bot/profile.ts';
import type { WorkerConfig } from '../src/config.ts';
import { BOT_PROFILE_SYNC_CRON, registerBotProfileSync } from '../src/jobs/bot-profile-sync.ts';

// bot.profile_sync (PLAN §5.2, §7.1; этап 4.1) на настоящем PostgreSQL. Bot API — в памяти:
// профиль, как его держит Telegram, и журнал set-запросов.

const logger = pino({ level: 'silent' });
const MINIAPP = 'https://app.staging.example.ru/?v=build-42';

interface FakeProfile {
  api: BotProfileApi;
  state: {
    name: string;
    channel_title: string;
    description: string;
    short_description: string;
    commands: BotCommand[];
    menu: MenuButton;
  };
  sets: string[];
}

function fakeProfile(): FakeProfile {
  const state: FakeProfile['state'] = {
    name: 'Корзина',
    channel_title: 'Корзина',
    description: '',
    short_description: '',
    commands: [],
    menu: { type: 'default' },
  };
  const sets: string[] = [];
  return {
    state,
    sets,
    api: {
      getMyName: async () => ({ name: state.name }),
      setMyName: async (name) => {
        sets.push('name');
        state.name = name;
        return true;
      },
      getChannelTitle: async () => state.channel_title,
      setChannelTitle: async (_chatId, title) => {
        sets.push('channel_title');
        state.channel_title = title;
        return true;
      },
      getMyDescription: async () => ({ description: state.description }),
      setMyDescription: async (description) => {
        sets.push('description');
        state.description = description;
        return true;
      },
      getMyShortDescription: async () => ({ short_description: state.short_description }),
      setMyShortDescription: async (shortDescription) => {
        sets.push('short_description');
        state.short_description = shortDescription;
        return true;
      },
      getMyCommands: async () => state.commands,
      setMyCommands: async (commands) => {
        sets.push('commands');
        state.commands = [...commands];
        return true;
      },
      getChatMenuButton: async () => state.menu,
      setChatMenuButton: async (menu) => {
        sets.push('menu_button');
        state.menu = menu;
        return true;
      },
    },
  };
}

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
  // Каталог: 12 видимых поставщиков и товар у каждого, плюс скрытые — они не считаются.
  const category = await testDb.db
    .insertInto('categories')
    .values({ title: 'Женщинам' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const sub = await testDb.db
    .insertInto('categories')
    .values({ title: 'Платья', parent_id: category.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  for (let i = 0; i < 14; i += 1) {
    const supplier = await testDb.db
      .insertInto('suppliers')
      .values({ name: `Поставщик ${i}`, is_active: i < 12 })
      .returning('id')
      .executeTakeFirstOrThrow();
    await testDb.db
      .insertInto('products')
      .values({
        supplier_id: supplier.id,
        category_id: sub.id,
        title: `Товар ${i}`,
        price_rub: 100_000,
        status: i === 0 ? 'draft' : 'published',
        published_at: new Date(),
      })
      .execute();
  }
}, 30_000);

afterAll(async () => {
  await testDb?.destroy();
});

beforeEach(async () => {
  await testDb.db.deleteFrom('bot_texts').execute();
});

describe('runProfileSync', () => {
  it('переименовывает только старый бренд в настроенном канале; повтор не делает set', async () => {
    const fake = fakeProfile();
    fake.state.channel_title = 'ТЕМА — поставщики';
    const context = {
      db: testDb.db,
      api: fake.api,
      logger,
      miniAppUrl: MINIAPP,
      channelId: -1001234567890,
    };
    expect((await runProfileSync(context)).changed).toContain('channel_title');
    expect(fake.state.channel_title).toBe('Корзина — поставщики');
    fake.sets.length = 0;
    expect((await runProfileSync(context)).changed).toEqual([]);
    expect(fake.sets).toEqual([]);
  });
  it('переименовывает старый бренд в имени, сохраняя суффикс; повтор не делает set', async () => {
    const fake = fakeProfile();
    fake.state.name = 'ТЕМА тест';
    const context = { db: testDb.db, api: fake.api, logger, miniAppUrl: MINIAPP };
    expect((await runProfileSync(context)).changed).toContain('name');
    expect(fake.state.name).toBe('Корзина тест');
    fake.sets.length = 0;
    expect((await runProfileSync(context)).changed).toEqual([]);
    expect(fake.sets).toEqual([]);
  });
  it('пустой профиль: описание с числом поставщиков, короткое, команды и кнопка меню', async () => {
    const fake = fakeProfile();
    const result = await runProfileSync({
      db: testDb.db,
      api: fake.api,
      logger,
      miniAppUrl: MINIAPP,
    });
    expect(result.changed).toEqual(['description', 'short_description', 'commands', 'menu_button']);
    // 12 видимых поставщиков → «10+» (округление вниз, TEXTS.md конфликт #2).
    expect(fake.state.description).toBe(
      BOT_TEXTS['profile.description'].default.replace('{SUPPLIERS}', '10+'),
    );
    expect(fake.state.short_description).toBe(BOT_TEXTS['profile.short_description'].default);
    expect(fake.state.commands).toEqual([
      { command: 'start', description: 'Запустить бота' },
      { command: 'paysupport', description: 'Помощь с оплатой' },
      { command: 'terms', description: 'Оферта и политика конфиденциальности' },
    ]);
    expect(fake.state.menu).toEqual({
      type: 'web_app',
      text: 'Приложение',
      web_app: { url: MINIAPP },
    });

    // Повторный запуск — профиль совпадает, set-запросов нет.
    fake.sets.length = 0;
    expect(
      await runProfileSync({ db: testDb.db, api: fake.api, logger, miniAppUrl: MINIAPP }),
    ).toEqual({ changed: [] });
    expect(fake.sets).toEqual([]);
  });

  it('правки из админки и новая сборка: пишутся только изменённые поля', async () => {
    const fake = fakeProfile();
    await runProfileSync({ db: testDb.db, api: fake.api, logger, miniAppUrl: MINIAPP });
    await testDb.db
      .insertInto('bot_texts')
      .values([
        { key: 'profile.menu_button', body: 'Каталог' },
        { key: 'command.terms', body: 'Документы' },
      ])
      .execute();
    fake.sets.length = 0;

    const next = 'https://app.staging.example.ru/?v=build-43';
    const result = await runProfileSync({ db: testDb.db, api: fake.api, logger, miniAppUrl: next });
    expect(result.changed).toEqual(['commands', 'menu_button']);
    expect(fake.state.menu).toEqual({ type: 'web_app', text: 'Каталог', web_app: { url: next } });
    expect(fake.state.commands.at(-1)).toEqual({ command: 'terms', description: 'Документы' });
  });
});

describe('registerBotProfileSync', () => {
  let boss: PgBoss;

  beforeAll(async () => {
    boss = new PgBoss({
      connectionString: testDb.connectionString,
      schema: 'pgboss',
      schedule: false,
    });
    boss.on('error', () => {});
    await boss.start();
  }, 30_000);

  afterAll(async () => {
    await boss?.stop({ graceful: false });
  }, 30_000);

  const config = { telegram: undefined } as unknown as WorkerConfig;

  it('выключено без BOT_PROFILE_SYNC: очередь есть, расписания и обработчика нет', async () => {
    await registerBotProfileSync(boss, { db: testDb.db, logger, config, telegram: undefined });
    expect(await boss.getQueue(JOB_QUEUES.botProfileSync)).toMatchObject({ policy: 'stately' });
    expect(await boss.getSchedules(JOB_QUEUES.botProfileSync)).toEqual([]);
  });

  it('включено: задача при старте обновляет профиль, расписание раз в сутки', async () => {
    const fake = fakeProfile();
    await registerBotProfileSync(
      boss,
      { db: testDb.db, logger, config, telegram: undefined },
      { api: fake.api, miniAppUrl: MINIAPP },
    );
    await expect
      .poll(() => fake.state.menu, { timeout: 20_000, interval: 250 })
      .toEqual({ type: 'web_app', text: 'Приложение', web_app: { url: MINIAPP } });
    expect(await boss.getSchedule(JOB_QUEUES.botProfileSync)).toMatchObject({
      cron: BOT_PROFILE_SYNC_CRON,
      timezone: 'UTC',
      options: { missed: 'once', retryLimit: 5, retryBackoff: true },
    });
  }, 30_000);
});
