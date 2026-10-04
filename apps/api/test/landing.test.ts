import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cachedBotUsername } from '../src/landing/bot-username.ts';
import { documentBodyHtml } from '../src/landing/markup.ts';
import { LANDING_CSS } from '../src/landing/pages.ts';
import { createTestContext, type TestContext } from './helpers.ts';

// Лендинг `<APP_DOMAIN>` (PLAN §3 «Лендинг»; этап 5.7): главная с тарифом из `plans` и страницы
// документов — действующие редакции `legal_documents` (2026-10-04.paid-access).

let ctx: TestContext;
let username: string | null = 'tema_test_bot';

beforeAll(async () => {
  ctx = await createTestContext({ deps: { landing: { botUsername: () => username } } });
});

afterAll(async () => {
  await ctx?.close();
});

beforeEach(async () => {
  username = 'tema_test_bot';
  await ctx.db
    .updateTable('app_settings')
    .set({ stars_enabled: true, support_username: 'noobmaster_rus' })
    .execute();
});

const get = (url: string, host = 'seller-watcher.ru') =>
  ctx.app.inject({ method: 'GET', url, headers: { host } });

describe('главная', () => {
  it('тариф из plans, бесплатный месяц, только карта даже при старом флаге Stars, поддержка, кнопка бота', async () => {
    const response = await get('/');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    const html = response.body;
    expect(html).toContain('<h2>Подписка Корзина</h2>');
    expect(html).toMatch(/499\s₽ <small>\/мес<\/small>/);
    expect(html).not.toMatch(/Первые \d+\sдней — бесплатно/);
    expect(html).toContain('после оплаты подписки');
    expect(html).toMatch(/за 30\sдней при оплате картой через ЮKassa/);
    expect(html).not.toMatch(/⭐|Stars|звёзд/);
    expect(html).toContain('href="https://t.me/noobmaster_rus">@noobmaster_rus</a>');
    expect(html).toContain('<a class="button" href="https://t.me/tema_test_bot">');
    expect(html).toContain('href="/offer#autopay"');
    // Каталог пуст — лид без «0 поставщиков».
    expect(html).toContain('<p class="lead">Проверенные поставщики: женская и мужская одежда');
    // Реквизиты ИП (§19 п. 54) — в «Контактах» и в подвале; адрес без номера квартиры.
    const requisites =
      'ИП Козлов Артем Андреевич, ИНН 760401197136, ОГРНИП 321762700015435, адрес: 150014, г. Ярославль, пр-кт Толбухина, д. 19/74, электронная почта: kirillandreevickozlov@yandex.ru';
    expect(html).toContain(`<p>${requisites}</p>`);
    expect(html).toContain(`<p>© Корзина. ${requisites}</p>`);
    expect(html).not.toContain('[●]');
    expect(html).not.toContain('noindex');
    // Скриптов нет, стиль — только инлайн-блок с хэшем в CSP.
    expect(html).not.toContain('<script');
    const hash = createHash('sha256').update(LANDING_CSS, 'utf8').digest('base64');
    expect(html).toContain(`<style>${LANDING_CSS}</style>`);
    expect(response.headers['content-security-policy']).toContain(`style-src 'sha256-${hash}'`);
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['cache-control']).toBe('public, max-age=300');
  });

  it('звёзды выключены — без звёзд; бот ещё не известен — без кнопки; staging — noindex', async () => {
    await ctx.db
      .updateTable('app_settings')
      .set({ stars_enabled: false, support_username: null })
      .execute();
    username = null;
    const response = await get('/', 'staging.seller-watcher.ru');
    expect(response.body).not.toContain('⭐');
    expect(response.body).not.toContain('class="button"');
    expect(response.body).not.toContain('@noobmaster_rus');
    expect(response.body).toContain('<meta name="robots" content="noindex">');
  });

  it('HEAD — те же заголовки без тела', async () => {
    const response = await ctx.app.inject({ method: 'HEAD', url: '/' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-security-policy']).toBeDefined();
  });
});

describe('документы', () => {
  it('/offer — оферта и условия автоплатежей в действующей редакции, с разделами и списками', async () => {
    const response = await get('/offer');
    expect(response.statusCode).toBe(200);
    const html = response.body;
    expect(html).toContain('<article id="offer">\n<h1>Публичная оферта</h1>');
    expect(html).toContain('<article id="autopay">\n<h1>Условия автоплатежей</h1>');
    expect(html).toContain('(2026-10-04.paid-access)');
    expect(html).not.toMatch(/⭐|Stars|звёзд/);
    expect(html).toContain('<h2>5. Автоматическое продление</h2>');
    expect(html).toContain('<ul><li>через платёжный сервис ЮKassa');
    // Реквизиты Исполнителя — ИП, строки раздела 12 с переносами (§19 п. 54).
    expect(html).toContain(
      '<h2>12. Реквизиты Исполнителя</h2>\n<p>Индивидуальный предприниматель Козлов Артем Андреевич<br>ИНН 760401197136, ОГРНИП 321762700015435<br>Адрес: 150014, г. Ярославль, пр-кт Толбухина, д. 19/74<br>Электронная почта: kirillandreevickozlov@yandex.ru<br>',
    );
    expect(html).toContain('публичной оферты индивидуального предпринимателя Козлова Артема');
    expect(html).not.toMatch(/\[●\]|уточнить/);
    // Черновики остались в истории, но на странице — действующая редакция.
    expect(html).not.toContain('Черновик.');
    expect(response.headers['content-security-policy']).toBeDefined();
  });

  it('/privacy — политика и согласие на обработку ПД', async () => {
    const html = (await get('/privacy')).body;
    expect(html).toContain(
      '<article id="privacy">\n<h1>Политика обработки персональных данных</h1>',
    );
    expect(html).toContain(
      '<article id="consent">\n<h1>Согласие на обработку персональных данных</h1>',
    );
    expect(html).toContain('<h2>6. Трансграничная передача</h2>');
    expect(html).toContain(
      'хостинг-провайдер Оператора ООО «ТАЙМВЭБ.КЛАУД» (Timeweb Cloud, ИНН 7810945525)',
    );
    expect(html).toContain('даю индивидуальному предпринимателю Козлову Артему Андреевичу');
    expect(html).not.toMatch(/\[●\]|уточнить/);
  });

  it('новая редакция вытесняет прежнюю, текст экранируется', async () => {
    await ctx.db
      .insertInto('legal_documents')
      .values({
        type: 'pd_consent',
        version: 'v-test',
        title: 'Согласие <новое>',
        body: '## Раздел\n\n<script>alert(1)</script>',
        // Как и у миграций: часы БД. Часы Docker и хоста могут отличаться.
        effective_from: sql<Date>`now()`,
      } as never)
      .execute();
    const html = (await get('/privacy')).body;
    expect(html).toContain('<h1>Согласие &lt;новое&gt;</h1>');
    expect(html).toContain('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('(v-test)');
  });
});

describe('разметка документов', () => {
  it('«## » — раздел, строки «- » — список, остальное — абзацы с переносами', () => {
    expect(documentBodyHtml('## 1. Раздел\n\nАбзац\nстрока 2\n\n- один;\n- два')).toBe(
      '<h2>1. Раздел</h2>\n<p>Абзац<br>строка 2</p>\n<ul><li>один;</li><li>два</li></ul>',
    );
    expect(documentBodyHtml('## Заголовок\nтекст сразу под ним\r\n\r\n\r\nпосле')).toBe(
      '<h2>Заголовок</h2>\n<p>текст сразу под ним</p>\n<p>после</p>',
    );
  });
});

describe('username бота', () => {
  it('getMe один раз; не ответил — кнопки нет, следующий запрос пробует снова', async () => {
    const getMe = vi
      .fn()
      .mockRejectedValueOnce(new Error('ретранслятор недоступен'))
      .mockResolvedValue({ username: 'tema_bot' });
    const onError = vi.fn();
    const current = cachedBotUsername({ getMe } as never, onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(current()).toBeNull();
    await vi.waitFor(() => expect(current()).toBe('tema_bot'));
    current();
    expect(getMe).toHaveBeenCalledTimes(2);
  });
});
