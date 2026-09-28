import { type AvatarsFetchJob, JOB_QUEUES } from '@tema/db';

// Фото пользователя в «Профиле» (PLAN §5.4 «Аватар», §10 `avatars.fetch`; решение заказчика
// 28.09.2026): bootstrap ставит задачу, если платформу о фото ещё не спрашивали или спрашивали
// больше недели назад. Задачу выполняет worker: Bot API → S3, без фото — пусто. Пока она не
// выполнилась, bootstrap отдаёт прежнее фото (или `null`).

/** Как часто перепроверять фото (§10: «раз в неделю»). */
export const AVATAR_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Не чаще раза в час на identity: пока задача ждёт очереди, падает и повторяется, повторные
 * bootstrap новых не ставят (throttle pg-boss по ключу).
 */
export const AVATAR_THROTTLE_SECONDS = 60 * 60;

/** Постановка `avatars.fetch`. */
export interface AvatarJobs {
  enqueue(identityId: string): Promise<void>;
}

/** Часть API PgBoss (pg-boss 12), которой ставится задача. `PgBoss` подходит без приведения. */
export interface PgBossThrottledSender {
  sendThrottled(
    name: string,
    data: object,
    options: object | null,
    seconds: number,
    key?: string,
  ): Promise<string | null>;
}

/**
 * `avatars.fetch` через pg-boss. Очередь и её повторы создаёт worker при старте
 * (apps/worker/src/jobs/avatars-fetch.ts); API только ставит задачу.
 */
export function pgBossAvatarJobs(boss: PgBossThrottledSender): AvatarJobs {
  return {
    async enqueue(identityId) {
      const job: AvatarsFetchJob = { identity_id: identityId };
      await boss.sendThrottled(
        JOB_QUEUES.avatarsFetch,
        job,
        null,
        AVATAR_THROTTLE_SECONDS,
        `avatar:${identityId}`,
      );
    },
  };
}

/** Спросить платформу о фото: ещё ни разу или больше недели назад. */
export function avatarStale(checkedAt: Date | null, now: Date): boolean {
  return checkedAt === null || now.getTime() - checkedAt.getTime() >= AVATAR_REFRESH_MS;
}
