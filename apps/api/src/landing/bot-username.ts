import type { Api } from 'grammy';

// @username бота для кнопки «Открыть в Telegram» на лендинге (этап 5.7): `getMe` один раз на
// процесс, через ретранслятор. Страница его не ждёт: пока ответа нет (или Bot API недоступен),
// кнопки нет, а следующий запрос страницы пробует снова.

export function cachedBotUsername(
  api: Pick<Api, 'getMe'>,
  onError: (error: unknown) => void,
): () => string | null {
  let username: string | null = null;
  let inflight = false;
  const refresh = () => {
    if (username !== null || inflight) return;
    inflight = true;
    api
      .getMe()
      .then((me) => {
        username = me.username;
      }, onError)
      .finally(() => {
        inflight = false;
      });
  };
  refresh();
  return () => {
    refresh();
    return username;
  };
}
