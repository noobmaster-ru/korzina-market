import {
  type Database,
  enqueueOutbox,
  JOB_QUEUES,
  kyselyJobExecutor,
  type PgBossSender,
} from '@tema/db';
import { trialEndsAt } from '@tema/domain';

// Старт триала на первом /start (PLAN §8.1, решение 7; этап 4.3): месяц доступа без карты,
// один раз на пользователя. Атомарно — `UPDATE … WHERE trial_started_at IS NULL`: двойной /start
// (даже из двух процессов) начнёт один триал и поставит одно B1 (§18 п. 9). В той же транзакции:
// - `access_state = 'trial'` — переход «доступ появился» случился здесь (§8.1);
// - B1 в outbox с учётом `notifications_sent (b1, trial)` — ответ на /start (§7.2);
// - `bot.faq` через `app_settings.faq_delay_s` (§10: 660 с) — FAQ B3 один раз;
// - `channel.invite` — ссылка в закрытый канал (§7.4): доступ появился. Сообщение со ссылкой
//   worker поставит после B1. Канал не задан у worker — задача ждёт в очереди.

export interface TrialContext {
  readonly db: Database;
  readonly boss: PgBossSender;
  readonly now: () => Date;
}

export type TrialStart =
  | { readonly started: true; readonly trialEndsAt: Date }
  /** Триал уже был (или выключен в админке: `trial_days = 0`). */
  | { readonly started: false };

export async function startTrialIfNew(ctx: TrialContext, userId: string): Promise<TrialStart> {
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx) => {
    const [plan, settings] = await Promise.all([
      trx
        .selectFrom('plans')
        .select('trial_days')
        .where('is_active', '=', true)
        .executeTakeFirstOrThrow(),
      trx.selectFrom('app_settings').select('faq_delay_s').executeTakeFirstOrThrow(),
    ]);
    if (plan.trial_days <= 0) return { started: false } as const;
    const endsAt = trialEndsAt(now, plan.trial_days);
    const started = await trx
      .updateTable('users')
      .set({
        trial_started_at: now,
        trial_ends_at: endsAt,
        access_state: 'trial',
        access_state_changed_at: now,
      })
      .where('id', '=', userId)
      .where('trial_started_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
    if (started === undefined) return { started: false } as const;

    await enqueueOutbox(ctx.boss, trx, {
      user_id: userId,
      kind: 'b1',
      priority: 'reply',
      notification: { kind: 'b1', ref: 'trial' },
    });
    await ctx.boss.send(
      JOB_QUEUES.botFaq,
      { user_id: userId },
      {
        db: kyselyJobExecutor(trx),
        startAfter: settings.faq_delay_s,
        singletonKey: `faq:${userId}`,
      },
    );
    await ctx.boss.send(
      JOB_QUEUES.channelInvite,
      { user_id: userId },
      { db: kyselyJobExecutor(trx) },
    );
    return { started: true, trialEndsAt: endsAt } as const;
  });
}
