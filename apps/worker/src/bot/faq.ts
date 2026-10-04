import { type Database, enqueueOutbox, type PgBossSender } from '@tema/db';
import { z } from 'zod';
import type { Logger } from '../logger.ts';

// bot.faq (PLAN §7.2 B3, §10; этап 4.6): FAQ бота через ≈11 минут после /start — ровно
// один раз на пользователя (§18 п. 9). Задачу ставит бот после /start, без бесплатного доступа
// (`startAfter` = `app_settings.faq_delay_s`, singleton `faq:<uid>`). Здесь B3 уходит в outbox
// в одной транзакции с отметкой `users.faq_sent_at`: повтор задачи или вторая задача того же
// пользователя FAQ не дублируют; строка `notifications_sent` (b3, faq) — второй рубеж.

const jobSchema = z.object({ user_id: z.uuid() });

export interface BotFaqContext {
  readonly db: Database;
  readonly boss: PgBossSender;
  readonly logger: Logger;
  readonly now: () => Date;
}

export type BotFaqOutcome =
  | { readonly status: 'queued' }
  | { readonly status: 'skipped'; readonly reason: 'already_sent' | 'no_user' }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

export async function runBotFaq(ctx: BotFaqContext, data: unknown): Promise<BotFaqOutcome> {
  const parsed = jobSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'bot.faq: неверные данные задачи');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const userId = parsed.data.user_id;
  return ctx.db.transaction().execute(async (trx) => {
    const user = await trx
      .selectFrom('users')
      .select('faq_sent_at')
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirst();
    if (user === undefined) return { status: 'skipped', reason: 'no_user' } as const;
    if (user.faq_sent_at !== null) return { status: 'skipped', reason: 'already_sent' } as const;
    await trx
      .updateTable('users')
      .set({ faq_sent_at: ctx.now() })
      .where('id', '=', userId)
      .execute();
    await enqueueOutbox(ctx.boss, trx, {
      user_id: userId,
      kind: 'b3',
      priority: 'background',
      notification: { kind: 'b3', ref: 'faq' },
    });
    return { status: 'queued' } as const;
  });
}
