import { resolveAccess } from '@tema/domain';
import { type Kysely, sql } from 'kysely';
import { expect, it } from 'vitest';
import { loadAccessSources, loadCurrentDocuments } from '../src/index.ts';
import { createMigrator, migrateToLatest } from '../src/migrate.ts';
import { up } from '../src/migrations/20261004120000_paid_access_and_autorenew.ts';
import { createTestDatabase } from '../src/testing.ts';

it('бесплатные периоды заканчиваются; оплаты/история/согласия сохранены, повтор не возвращает бесплатный доступ', async () => {
  await using test = await createTestDatabase({ migrate: false });
  const { db } = test;
  const result = await createMigrator(db).migrateTo('20261003120000_brand_korzina');
  expect(result.error).toBeUndefined();
  const plan = await db
    .selectFrom('plans')
    .selectAll()
    .where('is_active', '=', true)
    .executeTakeFirstOrThrow();
  const started = new Date(Date.now() - 5 * 86_400_000);
  const future = new Date(Date.now() + 25 * 86_400_000);
  const expiredEnd = new Date(Date.now() - 86_400_000);
  const expiredStart = new Date(Date.now() - 31 * 86_400_000);
  const [trial, paid, expired, futureStart] = await db
    .insertInto('users')
    .values([
      { trial_started_at: started, trial_ends_at: future, access_state: 'trial' },
      { trial_started_at: started, trial_ends_at: future, access_state: 'paid' },
      { trial_started_at: expiredStart, trial_ends_at: expiredEnd, access_state: 'inactive' },
      {
        trial_started_at: future,
        trial_ends_at: new Date(future.getTime() + 86_400_000),
        access_state: 'trial',
      },
    ])
    .returning('id')
    .execute();
  if (!trial || !paid || !expired || !futureStart) throw new Error('Не созданы пользователи');
  const subscription = await db
    .insertInto('subscriptions')
    .values({
      user_id: paid.id,
      plan_id: plan.id,
      provider: 'yookassa',
      auto_renew: false,
      price_amount: 49_900,
      price_currency: 'RUB',
      period_days: 30,
      current_period_start: started,
      current_period_end: future,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  const oldDocuments = await loadCurrentDocuments(db);
  const oldAutopay = oldDocuments.get('autopay_terms');
  if (!oldAutopay) throw new Error('Нет документа');
  const oldBody = await db
    .selectFrom('legal_documents')
    .select('body')
    .where('id', '=', oldAutopay.id)
    .executeTakeFirstOrThrow();
  const consent = await db
    .insertInto('consents')
    .values({
      user_id: paid.id,
      type: 'autopay',
      channel: 'miniapp',
      document_id: oldAutopay.id,
      text_sha256: 'a'.repeat(64),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await db
    .insertInto('bot_texts')
    .values([
      { key: 'b1', body: 'Дарим всем первый месяц бесплатно!' },
      { key: 'profile.short_description', body: 'Первый месяц бесплатно.' },
    ])
    .execute();
  await migrateToLatest(db);
  const now = new Date();
  const trialRow = await db
    .selectFrom('users')
    .selectAll()
    .where('id', '=', trial.id)
    .executeTakeFirstOrThrow();
  expect(trialRow.trial_started_at).toEqual(started);
  expect(trialRow.trial_ends_at?.getTime()).toBeLessThanOrEqual(now.getTime());
  // access_state оставлен worker: B4 и channel.kick идут обычным путём; API уже видит inactive.
  expect(trialRow.access_state).toBe('trial');
  const trialSources = await loadAccessSources(db, trial.id);
  expect(
    resolveAccess(
      {
        trialEndsAt: trialSources?.trialEndsAt ?? null,
        subscriptions: trialSources?.subscriptions ?? [],
      },
      now,
    ).hasAccess,
  ).toBe(false);
  const paidSources = await loadAccessSources(db, paid.id);
  expect(
    resolveAccess(
      {
        trialEndsAt: paidSources?.trialEndsAt ?? null,
        subscriptions: paidSources?.subscriptions ?? [],
      },
      now,
    ),
  ).toMatchObject({ state: 'paid', hasAccess: true, until: future });
  expect(
    await db
      .selectFrom('subscriptions')
      .selectAll()
      .where('id', '=', subscription.id)
      .executeTakeFirstOrThrow(),
  ).toEqual(subscription);
  expect(
    await db
      .selectFrom('consents')
      .selectAll()
      .where('id', '=', consent.id)
      .executeTakeFirstOrThrow(),
  ).toEqual(consent);
  expect(
    await db
      .selectFrom('users')
      .select(['trial_started_at', 'trial_ends_at'])
      .where('id', '=', expired.id)
      .executeTakeFirstOrThrow(),
  ).toEqual({ trial_started_at: expiredStart, trial_ends_at: expiredEnd });
  expect(
    await db
      .selectFrom('users')
      .select(['trial_started_at', 'trial_ends_at'])
      .where('id', '=', futureStart.id)
      .executeTakeFirstOrThrow(),
  ).toEqual({ trial_started_at: null, trial_ends_at: null });
  expect(
    (
      await db
        .selectFrom('plans')
        .select('trial_days')
        .where('id', '=', plan.id)
        .executeTakeFirstOrThrow()
    ).trial_days,
  ).toBe(0);
  const currentDocuments = await loadCurrentDocuments(db);
  expect(currentDocuments.size).toBe(4);
  const currentBodies = await db
    .selectFrom('legal_documents')
    .selectAll()
    .where('version', '=', '2026-10-04.paid-access')
    .execute();
  for (const document of currentBodies) {
    expect(document.body).not.toMatch(
      /Бесплатного месяца|Бесплатный месяц|бесплатного или оплаченного/,
    );
  }
  expect(currentBodies.find((row) => row.type === 'autopay_terms')?.body).toContain(
    'новое согласие',
  );
  expect(
    await db
      .selectFrom('legal_documents')
      .select('body')
      .where('id', '=', oldAutopay.id)
      .executeTakeFirstOrThrow(),
  ).toEqual(oldBody);
  expect(
    (await db.selectFrom('bot_texts').select('body').execute()).map((row) => row.body).join(' '),
  ).not.toContain('бесплатно');
  await db.transaction().execute((trx) => up(trx as unknown as Kysely<unknown>));
  expect(
    (
      await sql<{
        count: number;
      }>`SELECT count(*)::int AS count FROM legal_documents WHERE version = '2026-10-04.paid-access'`.execute(
        db,
      )
    ).rows[0]?.count,
  ).toBe(4);
});
