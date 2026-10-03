import type { Database } from '@tema/db';
import { renderBotText } from '@tema/telegram';
import type { Api } from 'grammy';
import type { BotCommand, MenuButton } from 'grammy/types';
import type { Logger } from '../logger.ts';
import { loadBotTexts, loadCatalogCounts } from './texts.ts';

// Профиль бота в Telegram (PLAN §5.2, §7.1; этап 4.1): описание («Что умеет этот бот?», 9286),
// короткое описание, меню команд и кнопка меню Mini App. Тексты — из «Бота» в админке, URL
// кнопки — MINIAPP_URL с `?v=<build>`: worker перезапускается на каждом релизе, и кнопка сразу
// ведёт на новую сборку (против залипания старой версии, §5.2).
//
// Каждое поле сначала читаем и пишем, только если оно отличается: задача идёт при каждом старте
// worker, после правки профиля в админке и раз в сутки (число поставщиков в описании), а
// лишние set-запросы Telegram ограничивает. Старый бренд в имени также заменяется (PLAN §19 п. 63),
// суффикс тестового бота сохраняется. Аватар, экран загрузки и Main Mini App — в BotFather.

/** Команды меню в этом порядке (§7.1): /start, обязательная для Stars /paysupport, /terms. */
const COMMANDS = [
  { command: 'start', text: 'command.start' },
  { command: 'paysupport', text: 'command.paysupport' },
  { command: 'terms', text: 'command.terms' },
] as const;

/** Методы Bot API профиля — часть `Api` grammY; в тестах подменяются. */
export interface BotProfileApi {
  getMyName(): Promise<{ name: string }>;
  setMyName(name: string): Promise<true>;
  getChannelTitle(chatId: number): Promise<string | undefined>;
  setChannelTitle(chatId: number, title: string): Promise<true>;
  getMyDescription(): Promise<{ description: string }>;
  setMyDescription(description: string): Promise<true>;
  getMyShortDescription(): Promise<{ short_description: string }>;
  setMyShortDescription(shortDescription: string): Promise<true>;
  getMyCommands(): Promise<BotCommand[]>;
  setMyCommands(commands: readonly BotCommand[]): Promise<true>;
  getChatMenuButton(): Promise<MenuButton>;
  setChatMenuButton(menuButton: MenuButton): Promise<true>;
}

/** `BotProfileApi` поверх `Api` grammY. */
export function botProfileApi(api: Api): BotProfileApi {
  return {
    getMyName: () => api.getMyName(),
    setMyName: (name) => api.setMyName(name),
    getChannelTitle: async (chatId) => {
      const chat = await api.getChat(chatId);
      return 'title' in chat ? chat.title : undefined;
    },
    setChannelTitle: (chatId, title) => api.setChatTitle(chatId, title),
    getMyDescription: () => api.getMyDescription(),
    setMyDescription: (description) => api.setMyDescription(description),
    getMyShortDescription: () => api.getMyShortDescription(),
    setMyShortDescription: (shortDescription) => api.setMyShortDescription(shortDescription),
    getMyCommands: () => api.getMyCommands(),
    setMyCommands: (commands) => api.setMyCommands(commands),
    getChatMenuButton: () => api.getChatMenuButton(),
    // Без chat_id — кнопка по умолчанию для всех личных чатов (§7.1: «глобально»).
    setChatMenuButton: (menuButton) => api.setChatMenuButton({ menu_button: menuButton }),
  };
}

export interface ProfileSyncContext {
  readonly db: Database;
  readonly api: BotProfileApi;
  readonly logger: Logger;
  /** URL Mini App для кнопки меню (MINIAPP_URL). */
  readonly miniAppUrl: string;
  /** Настроенный закрытый канал (TG_CHANNEL_ID). */
  readonly channelId?: number;
}

export type ProfileField =
  | 'name'
  | 'channel_title'
  | 'description'
  | 'short_description'
  | 'commands'
  | 'menu_button';

export interface ProfileSyncResult {
  /** Какие поля пришлось записать; пусто — профиль уже совпадал. */
  readonly changed: readonly ProfileField[];
}

function sameMenuButton(current: MenuButton, wanted: MenuButton): boolean {
  return (
    current.type === 'web_app' &&
    wanted.type === 'web_app' &&
    current.text === wanted.text &&
    current.web_app.url === wanted.web_app.url
  );
}

function rebrandName(name: string): string {
  return name.replace(/(?<![\p{L}\p{N}_])ТЕМА(?![\p{L}\p{N}_])/giu, 'Корзина');
}

export async function runProfileSync(ctx: ProfileSyncContext): Promise<ProfileSyncResult> {
  const { api } = ctx;
  const [texts, counts] = await Promise.all([loadBotTexts(ctx.db), loadCatalogCounts(ctx.db)]);
  const description = renderBotText(
    'profile.description',
    texts.text('profile.description'),
    counts,
  );
  const shortDescription = texts.text('profile.short_description');
  const commands: BotCommand[] = COMMANDS.map(({ command, text }) => ({
    command,
    description: texts.text(text),
  }));
  const menuButton: MenuButton = {
    type: 'web_app',
    text: texts.text('profile.menu_button'),
    web_app: { url: ctx.miniAppUrl },
  };

  const changed: ProfileField[] = [];
  const currentName = (await api.getMyName()).name;
  const name = rebrandName(currentName);
  if (name !== currentName) {
    await api.setMyName(name);
    changed.push('name');
  }
  if ((await api.getMyDescription()).description !== description) {
    await api.setMyDescription(description);
    changed.push('description');
  }
  if ((await api.getMyShortDescription()).short_description !== shortDescription) {
    await api.setMyShortDescription(shortDescription);
    changed.push('short_description');
  }
  if (JSON.stringify(await api.getMyCommands()) !== JSON.stringify(commands)) {
    await api.setMyCommands(commands);
    changed.push('commands');
  }
  if (!sameMenuButton(await api.getChatMenuButton(), menuButton)) {
    await api.setChatMenuButton(menuButton);
    changed.push('menu_button');
  }
  if (ctx.channelId !== undefined) {
    const title = await api.getChannelTitle(ctx.channelId);
    if (title !== undefined && rebrandName(title) !== title) {
      await api.setChannelTitle(ctx.channelId, rebrandName(title));
      changed.push('channel_title');
    }
  }
  if (changed.length > 0) {
    ctx.logger.info(
      { changed, menuButtonUrl: ctx.miniAppUrl },
      'bot.profile_sync: профиль обновлён',
    );
  }
  return { changed };
}
