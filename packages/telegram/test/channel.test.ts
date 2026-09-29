import { Api, GrammyError } from 'grammy';
import { describe, expect, it } from 'vitest';
import {
  createTelegramInvite,
  isTelegramChatMember,
  removeFromTelegramChat,
  revokeTelegramInvite,
  telegramChannelRights,
} from '../src/channel.ts';
import { telegramMessenger } from '../src/messenger.ts';

// Закрытый канал (PLAN §7.4; этап 4.5): Bot API без сети — трансформер grammY отвечает сам и
// записывает вызовы. Ошибка — `{ error }`: grammY превращает её в GrammyError.

const TOKEN = '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';
const CHANNEL = -1_003_772_043_383;
const USER = 5_000_001;

interface Call {
  readonly method: string;
  readonly payload: Record<string, unknown>;
}

type Responder = (call: Call) => unknown;

function fakeApi(responder: Responder) {
  const calls: Call[] = [];
  const api = new Api(TOKEN);
  api.config.use(async (_prev, method, payload) => {
    const call = { method, payload: payload as Record<string, unknown> };
    calls.push(call);
    const result = responder(call);
    if (typeof result === 'object' && result !== null && 'error' in result) {
      return { ok: false, ...(result as { error: object }).error } as never;
    }
    return { ok: true, result } as never;
  });
  return { api, calls };
}

const badRequest = (description: string) => ({
  error: { error_code: 400, description: `Bad Request: ${description}` },
});

const member = (status: string, extra: object = {}) => ({
  status,
  user: { id: USER, is_bot: false, first_name: 'Тест' },
  ...extra,
});

describe('createTelegramInvite', () => {
  it('member_limit и имя, без срока действия (§7.4)', async () => {
    const { api, calls } = fakeApi(() => ({
      invite_link: 'https://t.me/+AbCdEf0123456789',
      creator: { id: 7012345678, is_bot: true, first_name: 'tema' },
      creates_join_request: false,
      is_primary: false,
      is_revoked: false,
      member_limit: 1,
    }));
    expect(await createTelegramInvite(api, CHANNEL, { name: 'user-name', memberLimit: 1 })).toEqual(
      { inviteLink: 'https://t.me/+AbCdEf0123456789' },
    );
    expect(calls).toEqual([
      {
        method: 'createChatInviteLink',
        payload: { chat_id: CHANNEL, name: 'user-name', member_limit: 1 },
      },
    ]);
  });
});

describe('revokeTelegramInvite', () => {
  it('отзывает; ссылки уже нет — не ошибка; нет прав — исключение', async () => {
    const link = 'https://t.me/+AbCdEf0123456789';
    const ok = fakeApi(() => ({ invite_link: link, is_revoked: true }));
    await revokeTelegramInvite(ok.api, CHANNEL, link);
    expect(ok.calls).toEqual([
      { method: 'revokeChatInviteLink', payload: { chat_id: CHANNEL, invite_link: link } },
    ]);

    const gone = fakeApi(() => badRequest('INVITE_HASH_EXPIRED'));
    await expect(revokeTelegramInvite(gone.api, CHANNEL, link)).resolves.toBeUndefined();

    const noRights = fakeApi(() => badRequest('not enough rights to manage chat invite links'));
    await expect(revokeTelegramInvite(noRights.api, CHANNEL, link)).rejects.toBeInstanceOf(
      GrammyError,
    );
  });
});

describe('isTelegramChatMember', () => {
  it.each([
    ['creator', {}, true],
    ['administrator', {}, true],
    ['member', {}, true],
    ['restricted', { is_member: true }, true],
    ['restricted', { is_member: false }, false],
    ['left', {}, false],
    ['kicked', { until_date: 0 }, false],
  ])('%s %o → %s', async (status, extra, expected) => {
    const { api, calls } = fakeApi(() => member(status, extra));
    expect(await isTelegramChatMember(api, CHANNEL, USER)).toBe(expected);
    expect(calls).toEqual([
      { method: 'getChatMember', payload: { chat_id: CHANNEL, user_id: USER } },
    ]);
  });

  it('Telegram не знает пользователя — не участник; прочие ошибки — исключение', async () => {
    const unknown = fakeApi(() => badRequest('user not found'));
    expect(await isTelegramChatMember(unknown.api, CHANNEL, USER)).toBe(false);
    const noChat = fakeApi(() => badRequest('chat not found'));
    await expect(isTelegramChatMember(noChat.api, CHANNEL, USER)).rejects.toBeInstanceOf(
      GrammyError,
    );
  });
});

describe('removeFromTelegramChat', () => {
  it('unban без only_if_banned: участник удалён, но может вернуться (§7.4)', async () => {
    const { api, calls } = fakeApi(() => true);
    expect(await removeFromTelegramChat(api, CHANNEL, USER)).toBe('removed');
    expect(calls).toEqual([
      { method: 'unbanChatMember', payload: { chat_id: CHANNEL, user_id: USER } },
    ]);
  });

  it('владелец и администраторы — protected; неизвестный — removed; нет прав у бота — исключение', async () => {
    const owner = fakeApi(() => badRequest("can't remove chat owner"));
    expect(await removeFromTelegramChat(owner.api, CHANNEL, USER)).toBe('protected');
    const admin = fakeApi(() => badRequest('user is an administrator of the chat'));
    expect(await removeFromTelegramChat(admin.api, CHANNEL, USER)).toBe('protected');
    const unknown = fakeApi(() => badRequest('PARTICIPANT_ID_INVALID'));
    expect(await removeFromTelegramChat(unknown.api, CHANNEL, USER)).toBe('removed');
    const noRights = fakeApi(() =>
      badRequest('not enough rights to restrict/unrestrict chat member'),
    );
    await expect(removeFromTelegramChat(noRights.api, CHANNEL, USER)).rejects.toBeInstanceOf(
      GrammyError,
    );
    const adminRequired = fakeApi(() => badRequest('CHAT_ADMIN_REQUIRED'));
    await expect(removeFromTelegramChat(adminRequired.api, CHANNEL, USER)).rejects.toBeInstanceOf(
      GrammyError,
    );
  });
});

describe('telegramChannelRights', () => {
  const me = { id: 7012345678, is_bot: true, first_name: 'tema', username: 'tema_test_bot' };

  it('администратор: права из getChatMember бота', async () => {
    const { api, calls } = fakeApi(({ method }) =>
      method === 'getMe'
        ? me
        : member('administrator', {
            user: me,
            can_be_edited: false,
            is_anonymous: false,
            can_manage_chat: true,
            can_delete_messages: false,
            can_manage_video_chats: false,
            can_restrict_members: false,
            can_promote_members: false,
            can_change_info: false,
            can_invite_users: true,
            can_post_stories: false,
            can_edit_stories: false,
            can_delete_stories: false,
          }),
    );
    expect(await telegramChannelRights(api, CHANNEL)).toEqual({
      isAdmin: true,
      canInviteUsers: true,
      canRestrictMembers: false,
    });
    expect(calls.map((call) => call.method)).toEqual(['getMe', 'getChatMember']);
    expect(calls[1]?.payload).toEqual({ chat_id: CHANNEL, user_id: me.id });
  });

  it('не администратор — прав нет; владелец — все', async () => {
    const plain = fakeApi(({ method }) => (method === 'getMe' ? me : member('member')));
    expect(await telegramChannelRights(plain.api, CHANNEL)).toEqual({
      isAdmin: false,
      canInviteUsers: false,
      canRestrictMembers: false,
    });
    const owner = fakeApi(({ method }) =>
      method === 'getMe' ? me : member('creator', { is_anonymous: false }),
    );
    expect(await telegramChannelRights(owner.api, CHANNEL)).toEqual({
      isAdmin: true,
      canInviteUsers: true,
      canRestrictMembers: true,
    });
  });
});

describe('telegramMessenger', () => {
  it('методы канала — через те же функции', async () => {
    const { api, calls } = fakeApi(({ method }) =>
      method === 'getChatMember' ? member('left') : true,
    );
    const messenger = telegramMessenger(api);
    expect(messenger.platform).toBe('telegram');
    expect(await messenger.isChatMember(CHANNEL, USER)).toBe(false);
    expect(await messenger.removeFromChat(CHANNEL, USER)).toBe('removed');
    expect(calls.map((call) => call.method)).toEqual(['getChatMember', 'unbanChatMember']);
  });
});
