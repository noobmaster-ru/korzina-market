import { describe, expect, it } from 'vitest';
import {
  BOT_PLACEHOLDERS,
  BOT_TEXT_KEYS,
  BOT_TEXTS,
  type BotTextKey,
  botTextSpec,
  checkTelegramHtml,
  formatApproxCount,
  isBotTextKey,
  renderBotText,
  validateBotText,
} from '../src/index.ts';

describe('реестр текстов бота', () => {
  it('тексты по умолчанию проходят ту же проверку, что правки в админке', () => {
    for (const key of BOT_TEXT_KEYS) {
      expect(validateBotText(key, botTextSpec(key).default), key).toEqual([]);
    }
  });

  it('каждый объявленный плейсхолдер известен, баннер — только у сообщений с лимитом подписи', () => {
    for (const key of BOT_TEXT_KEYS) {
      const spec = botTextSpec(key);
      for (const name of spec.placeholders) expect(BOT_PLACEHOLDERS, key).toHaveProperty(name);
      if (spec.banner !== undefined) {
        expect(spec.format, key).toBe('html');
        expect(spec.maxLength, key).toBe(1024);
      }
    }
  });

  it('бренд — «Корзина», бренда конкурента и плейсхолдеров бренда нет', () => {
    const all = JSON.stringify(BOT_TEXTS);
    expect(all).not.toMatch(/БАЗ[АЕУЫ]|BAZA|\{BRAND/);
    expect(all).toContain('Корзина');
  });

  it('решения 29.09.2026 по TEXTS.md: без скидки и конкурсов, числа — плейсхолдерами', () => {
    const b4 = BOT_TEXTS.b4.default;
    expect(b4).not.toMatch(/скидк|590|1500/);
    expect(b4).toContain('<b>Подписка — {PRICE}</b>');
    expect(b4).toContain('Выбери способ оплаты 👇');
    expect(b4).toContain('✔️ {SUPPLIERS} проверенных поставщиков');
    expect(BOT_TEXTS['profile.description'].default).toContain('база из {SUPPLIERS} проверенных');
    expect(BOT_TEXTS.b3.default).not.toMatch(/конкурс|розыгрыш/);
    // Про наш бесплатный месяц не говорим «пробный» (TEXTS.md, конфликт #5).
    for (const key of BOT_TEXT_KEYS) {
      expect(botTextSpec(key).default, key).not.toMatch(/пробн/i);
    }
  });

  it('этап 5.1: B2 оплаченной подписки — 9291 1 в 1, B6 — 9290 (ссылка внутри), B6 без ссылки — без неё', () => {
    expect(BOT_TEXTS['b2.paid'].default).toBe(
      [
        'Информация: Статус подписки: ✅ <b>Подписка активна</b>',
        'Дней до окончания подписки: <b>{DAYS}</b>',
        'Дата следующего списания: <b>{DATE}</b> UTC',
        'Автопродление подписки: ✅ <b>Включено</b>',
      ].join('\n'),
    );
    const b6 = BOT_TEXTS.b6.default;
    expect(b6.startsWith('✅ <b>ОПЛАТА ПРОИЗВЕДЕНА УСПЕШНО</b>')).toBe(true);
    expect(b6).toContain('<b>{INVITE_URL}</b>');
    expect(b6.endsWith('ОТКРЫВАЙТЕ ПРИЛОЖЕНИЕ ПО КНОПКЕ НИЖЕ ⬇️')).toBe(true);
    const noLink = BOT_TEXTS['b6.no_link'].default;
    expect(noLink).not.toMatch(/INVITE_URL|ссылка/i);
    // Без строк ссылки (5–10-я) B6 — то же сообщение.
    const lines = b6.split('\n');
    expect(noLink).toBe([...lines.slice(0, 4), ...lines.slice(10)].join('\n'));
    expect(botTextSpec('b6').banner).toBe('b6');
    expect(botTextSpec('b6.no_link').banner).toBe('b6');
  });

  it('этап 6: B2 после отмены автопродления — 9465, «Тех поддержка» — 9466, B5 — 9467 со сроком «в течение часа»', () => {
    expect(BOT_TEXTS['b2.paid_no_renew'].default).toBe(
      [
        'Информация: Статус подписки: ✅ <b>Подписка активна</b>',
        'Дней до окончания подписки: <b>{DAYS}</b>',
        'Дата следующего списания: <b>---</b> UTC',
        'Автопродление подписки: ❌ <b>Выключено</b>',
      ].join('\n'),
    );
    expect(BOT_TEXTS.support.default).toBe(
      'Если у тебя возникли сложности или вопросы, свяжись с нами: {SUPPORT}',
    );
    const b5 = BOT_TEXTS.b5.default;
    expect(b5.startsWith('🔗 Ссылка для оплаты доступна ниже 🇷🇺 👇\n{PAY_URL}\n\n')).toBe(true);
    // Платёж ЮKassa ждёт оплаты час, а не 10 минут, как пишет конкурент (решение 30.09.2026).
    expect(b5).toContain('Данная ссылка действительна в течение часа.');
    expect(b5).not.toContain('10 минут');
    expect(b5).toContain(
      'с условиями договора <a href="{OFFER_URL}">оферты</a> и <a href="{PRIVACY_URL}">политикой ОПД.</a>',
    );
    expect(b5).toContain('будет списана сумма в размере {AMOUNT} для продления доступа');
    expect(b5).toMatch(/^<blockquote expandable>.*<\/blockquote>$/m);
    expect(
      renderBotText('b5', b5, {
        PAY_URL: 'https://yoomoney.ru/checkout/payments/v2/contract?orderId=1',
        OFFER_URL: 'https://tema.example.ru/offer',
        PRIVACY_URL: 'https://tema.example.ru/privacy',
        AMOUNT: '499 руб.',
      }),
    ).toContain('в размере 499 руб. для продления');
  });

  it('isBotTextKey: только ключи реестра', () => {
    expect(isBotTextKey('b1')).toBe(true);
    expect(isBotTextKey('button.profile')).toBe(true);
    expect(isBotTextKey('toString')).toBe(false);
    expect(isBotTextKey('b9')).toBe(false);
  });
});

describe('renderBotText', () => {
  it('подставляет значения; в HTML экранирует, в простом тексте — как есть', () => {
    expect(renderBotText('support', 'Поддержка — {SUPPORT}', { SUPPORT: '@a_<b>' })).toBe(
      'Поддержка — @a_&lt;b&gt;',
    );
    expect(
      renderBotText('profile.description', 'из {SUPPLIERS} поставщиков', { SUPPLIERS: '<400+>' }),
    ).toBe('из <400+> поставщиков');
  });

  it('значение в href остаётся ссылкой, текст проходит проверку Telegram', () => {
    const html = renderBotText('terms', BOT_TEXTS.terms.default, {
      OFFER_URL: 'https://seller-watcher.ru/offer?a=1&b=2',
      PRIVACY_URL: 'https://seller-watcher.ru/privacy',
    });
    expect(html).toContain('<a href="https://seller-watcher.ru/offer?a=1&amp;b=2">');
    expect(checkTelegramHtml(html).issues).toEqual([]);
  });

  it('чужой плейсхолдер не трогает, без значения своего — ошибка', () => {
    expect(renderBotText('b3', 'Текст {DAYS}', {})).toBe('Текст {DAYS}');
    expect(() => renderBotText('b2.trial', '{DAYS}', {})).toThrow(
      'bot_texts b2.trial: нет значения {DAYS}',
    );
  });
});

describe('validateBotText', () => {
  const problems = (key: BotTextKey, body: string) =>
    validateBotText(key, body).map((problem) => problem.message);

  it('пустой текст, чужие плейсхолдеры, ошибки разметки со строкой', () => {
    expect(problems('b1', '  \n')).toEqual(['текст пустой']);
    expect(problems('b3', 'FAQ {SUPPORT}')).toEqual([
      'плейсхолдер {SUPPORT} здесь не подставляется — в этом тексте их нет',
    ]);
    expect(problems('support', '{DAYS} {SUPPORT}')).toEqual([
      'плейсхолдер {DAYS} здесь не подставляется; можно: {SUPPORT}',
    ]);
    expect(problems('b3', 'строка\n<b>жир')).toEqual(['строка 2: <b> не закрыт']);
  });

  it('длина — с самыми длинными значениями плейсхолдеров; подпись баннера — 1024', () => {
    const base = 'x'.repeat(1024 - BOT_PLACEHOLDERS.PRICE.sample.length);
    expect(problems('b4', `${base}{PRICE}`)).toEqual([]);
    expect(problems('b4', `${base}x{PRICE}`)).toEqual([
      'длиннее 1024 символов: 1025 с самыми длинными значениями плейсхолдеров',
    ]);
    // Сущности и теги в длину не входят.
    expect(problems('b3', `<b>${'&amp;'.repeat(1024)}</b>`)).toEqual([]);
    expect(problems('profile.short_description', 'x'.repeat(121))).toEqual([
      'длиннее 120 символов: 121 с самыми длинными значениями плейсхолдеров',
    ]);
  });

  it('переносы строк — только в описаниях бота; простой текст не проверяется как HTML', () => {
    expect(problems('button.profile', 'Про\nфиль')).toEqual(['здесь не бывает переносов строк']);
    expect(problems('command.start', 'Запустить\nбота')).toEqual([
      'здесь не бывает переносов строк',
    ]);
    expect(problems('profile.description', 'Строка\nещё строка')).toEqual([]);
    expect(problems('button.profile', '<Профиль> & Co')).toEqual([]);
  });
});

describe('formatApproxCount: округление вниз для рекламных строк', () => {
  it.each([
    [0, '0'],
    [9, '9'],
    [10, '10+'],
    [37, '30+'],
    [437, '400+'],
    [999, '900+'],
    [1234, '1 000+'],
    [10_523, '10 000+'],
    [999_999, '999 000+'],
  ])('%i → %s', (count, text) => {
    expect(formatApproxCount(count)).toBe(text);
  });
});
