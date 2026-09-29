import { createHash } from 'node:crypto';
import {
  bearerAuthorization,
  bootstrapResponseSchema,
  CHECKOUT_CONSENT_TEXTS,
  errorResponseSchema,
  paywallSchema,
  tmaAuthorization,
} from '@tema/contracts';
import { loadCurrentDocuments } from '@tema/db';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, randomTelegramUser, signUser, type TestContext } from './helpers.ts';

// Форма шторки оплаты: email для чека и согласия (PLAN §6.2, §8.3 п. 1; этап 5.2).

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx?.close();
});

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

async function signIn() {
  const initData = signUser(randomTelegramUser());
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: { authorization: tmaAuthorization(initData), 'user-agent': 'TelegramBot/test' },
  });
  const body = bootstrapResponseSchema.parse(response.json());
  return { token: body.session.token, userId: body.user.id, initData, boot: body };
}

function submit(token: string | null, payload: unknown) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/billing/checkout-data',
    headers: {
      ...(token === null ? {} : { authorization: bearerAuthorization(token) }),
      'user-agent': 'Mozilla/5.0 (iPhone) Telegram',
    },
    payload: payload as object,
  });
}

const VALID = {
  email: '  Buyer@Example.COM ',
  accept_offer_autopay: true,
  accept_pd_processing: true,
};

describe('POST /api/v1/billing/checkout-data', () => {
  it('email для чека и три согласия на действующие версии; форма больше не нужна', async () => {
    const { token, userId, initData, boot } = await signIn();
    expect(boot.payments.email_form_required).toBe(true);

    const response = await submit(token, VALID);
    expect(response.statusCode, response.body).toBe(200);
    expect(paywallSchema.parse(response.json()).email_form_required).toBe(false);

    const user = await ctx.db
      .selectFrom('users')
      .select('email')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow();
    expect(user.email).toBe('buyer@example.com');

    const documents = await loadCurrentDocuments(ctx.db);
    const consents = await ctx.db
      .selectFrom('consents')
      .selectAll()
      .where('user_id', '=', userId)
      .orderBy('type')
      .execute();
    const common = {
      channel: 'miniapp',
      launch_data_hash: sha256(initData),
      ip: '127.0.0.1',
      ua: 'Mozilla/5.0 (iPhone) Telegram',
    };
    expect(
      consents.map(({ type, document_id, text_sha256, ...rest }) => ({
        type,
        document_id,
        text_sha256,
        channel: rest.channel,
        launch_data_hash: rest.launch_data_hash,
        ip: rest.ip,
        ua: rest.ua,
      })),
    ).toEqual([
      {
        type: 'autopay',
        document_id: documents.get('autopay_terms')?.id,
        text_sha256: sha256(CHECKOUT_CONSENT_TEXTS.offer_autopay),
        ...common,
      },
      {
        type: 'offer',
        document_id: documents.get('offer')?.id,
        text_sha256: sha256(CHECKOUT_CONSENT_TEXTS.offer_autopay),
        ...common,
      },
      {
        type: 'pd_processing',
        document_id: documents.get('pd_consent')?.id,
        text_sha256: sha256(CHECKOUT_CONSENT_TEXTS.pd_processing),
        ...common,
      },
    ]);
  });

  it('без галочки, с галочкой «false» или с кривым email — 400, ничего не записано', async () => {
    const { token, userId } = await signIn();
    for (const payload of [
      { ...VALID, accept_offer_autopay: false },
      { email: VALID.email, accept_pd_processing: true },
      { ...VALID, accept_pd_processing: 'true' },
      { ...VALID, email: 'не-адрес' },
      { ...VALID, email: `${'a'.repeat(250)}@x.ru` },
    ]) {
      const response = await submit(token, payload);
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(errorResponseSchema.parse(response.json()).error.code).toBe('bad_request');
    }
    expect(
      await ctx.db.selectFrom('consents').select('id').where('user_id', '=', userId).execute(),
    ).toEqual([]);
  });

  it('без сессии — 401', async () => {
    expect((await submit(null, VALID)).statusCode).toBe(401);
  });

  it('новая редакция оферты вступила в силу — форма снова нужна', async () => {
    const { token, initData } = await signIn();
    await submit(token, VALID);
    await ctx.db
      .insertInto('legal_documents')
      .values({
        type: 'offer',
        version: `v-${Date.now()}`,
        title: 'Публичная оферта',
        body: 'Новая редакция',
        effective_from: sql<Date>`now()`,
      })
      .execute();
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: { authorization: tmaAuthorization(initData) },
    });
    expect(bootstrapResponseSchema.parse(boot.json()).payments.email_form_required).toBe(true);
    const again = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/billing/checkout-data',
      headers: { authorization: bearerAuthorization(token) },
      payload: { ...VALID, email: 'second@example.com' },
    });
    // Повторная отправка формы закрывает новую редакцию.
    expect(paywallSchema.parse(again.json()).email_form_required).toBe(false);
  });
});
