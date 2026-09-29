import {
  type Database,
  type LegalDocumentType,
  productIsVisible,
  supplierIsVisible,
} from '@tema/db';
import { formatApproxCount } from '@tema/telegram';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import type { RouteModule } from '../app.ts';
import { documentsHtml, LANDING_CSP, type LandingDocument, landingHtml } from './pages.ts';

// Лендинг `<APP_DOMAIN>` (PLAN §3 «Лендинг», §13.1; этап 5.7): Caddy сайта `<APP_DOMAIN>`
// проксирует сюда `/`, `/offer` и `/privacy` (решение заказчика 29.09.2026: страницы — из БД).
// Тариф — действующий `plans`, числа каталога — те же, что в сообщениях бота, документы —
// действующие редакции `legal_documents`: те, на которые пользователи дают согласие в шторке
// оплаты. Оферта — вместе с условиями автоплатежей (`/offer#autopay`), политика — с согласием
// на обработку ПД (`/privacy#consent`): ссылки бота и Mini App ведут на `/offer` и `/privacy`.

export interface LandingDeps {
  /** @username бота для «Открыть в Telegram»: уже известный или `null`, не ждёт Bot API. */
  readonly botUsername: () => string | null;
}

/** Страницы на пять минут: новая редакция документа видна не позже. */
const CACHE_CONTROL = 'public, max-age=300';

const DOCUMENT_PAGES = {
  '/offer': {
    title: 'Публичная оферта',
    documents: [
      { type: 'offer', anchor: 'offer' },
      { type: 'autopay_terms', anchor: 'autopay' },
    ],
  },
  '/privacy': {
    title: 'Политика обработки персональных данных',
    documents: [
      { type: 'privacy', anchor: 'privacy' },
      { type: 'pd_consent', anchor: 'consent' },
    ],
  },
} as const satisfies Record<
  string,
  {
    readonly title: string;
    readonly documents: readonly { readonly type: LegalDocumentType; readonly anchor: string }[];
  }
>;

/** staging и dev не индексируем: у прода свой домен. */
function noindex(request: FastifyRequest): boolean {
  const host = request.hostname.toLowerCase();
  return host.startsWith('staging.') || host === 'localhost' || host.startsWith('127.');
}

function send(reply: FastifyReply, html: string) {
  return reply
    .header('content-type', 'text/html; charset=utf-8')
    .header('content-security-policy', LANDING_CSP)
    .header('cache-control', CACHE_CONTROL)
    .send(html);
}

async function catalogCounts(db: Database) {
  const [suppliers, products] = await Promise.all([
    db
      .selectFrom('suppliers')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where(supplierIsVisible())
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('products')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where(productIsVisible())
      .executeTakeFirstOrThrow(),
  ]);
  // Пустой каталог (новое окружение) — без «0 поставщиков»: лид без чисел.
  const count = (value: number) => (value > 0 ? formatApproxCount(value) : null);
  return {
    suppliers: count(Number(suppliers.count)),
    products: count(Number(products.count)),
  };
}

/** Действующие редакции документов: самая поздняя вступившая в силу (как у согласий). */
async function currentDocuments(
  db: Database,
  types: readonly LegalDocumentType[],
): Promise<ReadonlyMap<LegalDocumentType, Omit<LandingDocument, 'anchor'>>> {
  const rows = await db
    .selectFrom('legal_documents')
    .select(['type', 'version', 'title', 'body', 'effective_from'])
    .distinctOn('type')
    .where('type', 'in', [...types])
    .where('effective_from', '<=', sql<Date>`now()`)
    .orderBy('type')
    .orderBy('effective_from', 'desc')
    .orderBy('id', 'desc')
    .execute();
  return new Map(
    rows.map((row) => [
      row.type,
      {
        title: row.title,
        version: row.version,
        effectiveFrom: row.effective_from,
        body: row.body,
      },
    ]),
  );
}

export const landingRoutes: RouteModule = (app, ctx) => {
  app.get('/', async (request, reply) => {
    const [plan, settings, counts] = await Promise.all([
      ctx.db
        .selectFrom('plans')
        .select(['title', 'price_rub', 'price_xtr', 'period_label', 'period_days', 'trial_days'])
        .where('is_active', '=', true)
        .executeTakeFirstOrThrow(),
      ctx.db
        .selectFrom('app_settings')
        .select(['stars_enabled', 'support_username'])
        .executeTakeFirstOrThrow(),
      catalogCounts(ctx.db),
    ]);
    return send(
      reply,
      landingHtml({
        planTitle: plan.title,
        priceRub: plan.price_rub,
        priceXtr: plan.price_xtr,
        periodLabel: plan.period_label,
        periodDays: plan.period_days,
        trialDays: plan.trial_days,
        starsEnabled: settings.stars_enabled,
        ...counts,
        supportUsername: settings.support_username,
        botUsername: ctx.landing?.botUsername() ?? null,
        noindex: noindex(request),
      }),
    );
  });

  for (const [path, page] of Object.entries(DOCUMENT_PAGES)) {
    app.get(path, async (request, reply) => {
      const current = await currentDocuments(
        ctx.db,
        page.documents.map((document) => document.type),
      );
      const documents = page.documents.flatMap((document) => {
        const found = current.get(document.type);
        return found === undefined ? [] : [{ ...found, anchor: document.anchor }];
      });
      return send(reply, documentsHtml(page.title, documents, noindex(request)));
    });
  }
};
