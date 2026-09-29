import { createHash } from 'node:crypto';
import { CHECKOUT_CONSENT_TEXTS, checkoutDataRoute } from '@tema/contracts';
import { CONSENT_DOCUMENTS, type ConsentType, loadCurrentDocuments } from '@tema/db';
import type { RouteModule } from '../app.ts';
import { requireUser } from '../auth.ts';
import { loadPaywall } from '../paywall.ts';

// Оплата в Mini App (PLAN §6.2, §8.3; этап 5.2). Здесь — данные для чека и согласия перед
// первой оплатой картой (§8.3 п. 1, [закон]): email пишется в `users.email`, каждое согласие —
// строкой `consents` с версией документа, sha256 подписи у галочки, каналом, хэшем
// launch-данных сессии, IP и User-Agent. Всё — одной транзакцией.

/** Какую подпись видел человек у каждого согласия: оферта и автоплатёж — одна галочка. */
const CONSENT_TEXT: Record<ConsentType, string> = {
  offer: CHECKOUT_CONSENT_TEXTS.offer_autopay,
  autopay: CHECKOUT_CONSENT_TEXTS.offer_autopay,
  pd_processing: CHECKOUT_CONSENT_TEXTS.pd_processing,
};

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** User-Agent — в журнал согласий, не длиннее разумного. */
const UA_MAX_LENGTH = 512;

export const billingRoutes: RouteModule = (app, ctx) => {
  app.route({
    ...ctx.route(checkoutDataRoute),
    handler: async (request) => {
      const user = requireUser(request);
      const documents = await loadCurrentDocuments(ctx.db);
      const consents = (Object.keys(CONSENT_DOCUMENTS) as ConsentType[]).map((type) => {
        const document = documents.get(CONSENT_DOCUMENTS[type]);
        // Черновики вставляет миграция: без действующей версии — ошибка конфигурации (500).
        if (document === undefined) {
          throw new Error(`Нет действующей версии документа ${CONSENT_DOCUMENTS[type]}`);
        }
        return {
          user_id: user.id,
          type,
          document_id: document.id,
          text_sha256: sha256(CONSENT_TEXT[type]),
          channel: 'miniapp' as const,
          launch_data_hash: user.launchDataHash,
          ip: request.ip,
          ua: request.headers['user-agent']?.slice(0, UA_MAX_LENGTH) ?? null,
        };
      });
      await ctx.db.transaction().execute(async (trx) => {
        await trx
          .updateTable('users')
          .set({ email: request.body.email })
          .where('id', '=', user.id)
          .execute();
        await trx.insertInto('consents').values(consents).execute();
      });
      return loadPaywall(ctx.db, user.id);
    },
  });
};
