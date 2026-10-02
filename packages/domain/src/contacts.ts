// Контакты поставщиков (PLAN §9 `supplier_contacts`, §19 п. 37, §5.2 openContact) и поиск
// контактов в тексте товара (§6.2, правило paywall 4). Чистые функции без платформы.

/**
 * Тип контакта. Совпадает с `CONTACT_TYPES` из @tema/db и `contactTypeSchema` из
 * @tema/contracts; пакеты друг от друга не зависят, поэтому значения повторены.
 */
export type ContactType = 'telegram' | 'website' | 'vk' | 'whatsapp' | 'max' | 'other';

export const CONTACT_TYPES: readonly ContactType[] = [
  'telegram',
  'website',
  'vk',
  'whatsapp',
  'max',
  'other',
];

export type ContactInvalidReason = 'empty' | 'too_long' | 'invalid_format';

export type ContactValidation =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly reason: ContactInvalidReason };

/** Верхняя граница длины значения: ссылки длиннее на практике не встречаются. */
export const CONTACT_VALUE_MAX_LENGTH = 2048;

const invalid = (reason: ContactInvalidReason): ContactValidation => ({ ok: false, reason });
const valid = (value: string): ContactValidation => ({ ok: true, value });

/**
 * Username Telegram: латиница, цифры и «_», начинается с буквы, не кончается на «_».
 * 4 символа — коллекционные имена с Fragment, обычные — от 5.
 */
const TELEGRAM_USERNAME = /^[A-Za-z][A-Za-z0-9_]{2,30}[A-Za-z0-9]$/;
/** Ссылка-приглашение (`t.me/+hash`, `t.me/joinchat/hash`) или номер (`t.me/+79991234567`). */
const TELEGRAM_INVITE = /^(?:\+|joinchat\/)[A-Za-z0-9_-]{5,64}$/;

/** Схема и хост из строки без схемы: `t.me/x` → `https://t.me/x`. */
function parseUrlLoose(raw: string): URL | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    return new URL(withScheme);
  } catch {
    return null;
  }
}

function isHttp(url: URL): boolean {
  return url.protocol === 'https:' || url.protocol === 'http:';
}

function hostIs(url: URL, ...hosts: string[]): boolean {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  return hosts.includes(host);
}

/** Путь без ведущего и завершающего «/». */
function trimmedPath(url: URL): string {
  return url.pathname.replace(/^\/+|\/+$/g, '');
}

/**
 * telegram → `https://t.me/<username>` (так ссылку открывает `openTelegramLink`, §5.2, 9303–9304).
 * Принимает `@name`, `name`, `t.me/name`, `telegram.me/name`, `tg://resolve?domain=name`,
 * приглашения `t.me/+hash` и `t.me/joinchat/hash`.
 */
function normalizeTelegram(raw: string): ContactValidation {
  const bare = raw.startsWith('@') ? raw.slice(1) : raw;
  if (TELEGRAM_USERNAME.test(bare)) return valid(`https://t.me/${bare}`);

  if (/^tg:\/\//i.test(raw)) {
    const url = parseUrlLoose(raw);
    const domain = url?.searchParams.get('domain') ?? '';
    if (url?.hostname === 'resolve' && TELEGRAM_USERNAME.test(domain)) {
      return valid(`https://t.me/${domain}`);
    }
    return invalid('invalid_format');
  }

  const url = parseUrlLoose(raw);
  if (url === null || !isHttp(url) || !hostIs(url, 't.me', 'telegram.me')) {
    return invalid('invalid_format');
  }
  const path = trimmedPath(url);
  if (TELEGRAM_USERNAME.test(path) || TELEGRAM_INVITE.test(path)) {
    return valid(`https://t.me/${path}`);
  }
  return invalid('invalid_format');
}

/** website, other → http(s)-ссылка для `openLink` (§5.2). Без схемы — https. */
function normalizeWebLink(raw: string): ContactValidation {
  const url = parseUrlLoose(raw);
  if (url === null || !isHttp(url) || url.username !== '' || url.password !== '') {
    return invalid('invalid_format');
  }
  // Нужен хост с доменом верхнего уровня: «localhost» и одиночные слова — опечатки.
  if (!url.hostname.includes('.') || url.hostname.endsWith('.')) return invalid('invalid_format');
  // Храним как ввели (плюс схема), а не url.href: иначе кириллический домен станет punycode.
  return valid(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
}

/**
 * vk → `https://vk.com/<путь>`: `vk.com/x`, `vk.ru/x`, `m.vk.com/x` или короткое имя без точек
 * (имя с точкой неотличимо от домена — его вводят ссылкой).
 */
function normalizeVk(raw: string): ContactValidation {
  if (/^[A-Za-z0-9_]{2,64}$/.test(raw)) {
    return valid(`https://vk.com/${raw}`);
  }
  const url = parseUrlLoose(raw);
  if (url === null || !isHttp(url) || !hostIs(url, 'vk.com', 'vk.ru', 'm.vk.com', 'm.vk.ru')) {
    return invalid('invalid_format');
  }
  const path = trimmedPath(url);
  if (path === '') return invalid('invalid_format');
  return valid(`https://vk.com/${path}${url.search}`);
}

/**
 * Номер телефона → цифры E.164 без «+». 11 цифр с ведущей 8 — российский/казахстанский
 * формат, заменяем на 7. `null` — не телефон.
 */
export function normalizePhoneDigits(raw: string): string | null {
  if (!/^\+?[\d\s()-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8') && !raw.trim().startsWith('+')) {
    digits = `7${digits.slice(1)}`;
  }
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** whatsapp → `https://wa.me/<цифры>`; группы `chat.whatsapp.com/<код>` — как есть. */
function normalizeWhatsapp(raw: string): ContactValidation {
  const phone = normalizePhoneDigits(raw);
  if (phone !== null) return valid(`https://wa.me/${phone}`);

  const url = parseUrlLoose(raw);
  if (url === null || !isHttp(url)) return invalid('invalid_format');
  if (hostIs(url, 'wa.me')) {
    // WhatsApp Business публикует короткую ссылку с кодом вместо телефона.
    const business = /^message\/([A-Za-z0-9]{10,64})$/.exec(trimmedPath(url));
    if (business) return valid(`https://wa.me/message/${business[1]}`);
    const digits = normalizePhoneDigits(trimmedPath(url));
    return digits === null ? invalid('invalid_format') : valid(`https://wa.me/${digits}`);
  }
  if (hostIs(url, 'api.whatsapp.com', 'whatsapp.com') && trimmedPath(url) === 'send') {
    const digits = normalizePhoneDigits(url.searchParams.get('phone') ?? '');
    return digits === null ? invalid('invalid_format') : valid(`https://wa.me/${digits}`);
  }
  if (hostIs(url, 'chat.whatsapp.com') && /^[A-Za-z0-9]{10,64}$/.test(trimmedPath(url))) {
    return valid(`https://chat.whatsapp.com/${trimmedPath(url)}`);
  }
  return invalid('invalid_format');
}

/**
 * max → https-ссылка на max.ru [решение 10]. [уточнить] Формат ссылок MAX не зафиксирован:
 * принимаем любой путь на max.ru и его поддоменах.
 */
function normalizeMax(raw: string): ContactValidation {
  const url = parseUrlLoose(raw);
  if (url === null || !isHttp(url)) return invalid('invalid_format');
  const host = url.hostname.toLowerCase();
  if (host !== 'max.ru' && !host.endsWith('.max.ru')) return invalid('invalid_format');
  if (trimmedPath(url) === '') return invalid('invalid_format');
  return valid(`https://${host}${url.pathname}${url.search}`);
}

/**
 * Проверяет и нормализует значение контакта по типу (§19 п. 37). Результат — ссылка, которую
 * Mini App открывает через `openContact(type, value)` (§5.2): telegram — `openTelegramLink`,
 * остальные — `openLink`. Отображение (иконки) — [ждём скрин].
 */
export function validateContact(type: ContactType, value: string): ContactValidation {
  const raw = value.trim();
  if (raw === '') return invalid('empty');
  if (raw.length > CONTACT_VALUE_MAX_LENGTH) return invalid('too_long');
  switch (type) {
    case 'telegram':
      return normalizeTelegram(raw);
    case 'website':
    case 'other':
      return normalizeWebLink(raw);
    case 'vk':
      return normalizeVk(raw);
    case 'whatsapp':
      return normalizeWhatsapp(raw);
    case 'max':
      return normalizeMax(raw);
  }
}

// ─── Контакты в тексте товара (§6.2, правило paywall 4) ──────────────────────

export type TextContactKind = 'username' | 'telegram_link' | 'tg_link' | 'phone';

export interface TextContactMatch {
  readonly kind: TextContactKind;
  /** Найденный фрагмент как в тексте. */
  readonly match: string;
  /** Позиция в строке (UTF-16), для подсветки в админке. */
  readonly index: number;
}

// @username: не часть email (перед «@» нет буквы/цифры/точки) и не длиннее 32 символов.
const USERNAME_RE = /(?<![\p{L}\p{N}_.])@[A-Za-z][A-Za-z0-9_]{3,31}(?![A-Za-z0-9_])/gu;
// t.me/…, telegram.me/…, telegram.dog/… — с протоколом или без.
const TELEGRAM_LINK_RE =
  /(?<![\p{L}\p{N}_.-])(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.(?:me|dog)\/\S*/giu;
const TG_LINK_RE = /tg:\/\/\S*/giu;
// Телефоны: международный с «+» или российский/казахстанский 8/7 и 10 цифр, с пробелами,
// дефисами и скобками. Размеры и цены («40 42 44», «1 500 ₽») сюда не попадают.
const PHONE_RE =
  /(?<![\p{L}\p{N}])(?:\+\d[\d\s()-]{8,18}\d|[78][\s-]?\(?\d{3}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2})(?![\p{L}\p{N}])/gu;

// Знаки препинания в конце ссылки («… t.me/shop, а также») к ней не относятся.
const TRAILING_PUNCTUATION = /[.,;:!?)\]}»"']+$/u;

function collect(text: string, re: RegExp, kind: TextContactKind, out: TextContactMatch[]): void {
  for (const found of text.matchAll(re)) {
    const match = found[0].replace(TRAILING_PUNCTUATION, '');
    out.push({ kind, match, index: found.index });
  }
}

/**
 * Находит в тексте товара `@username`, ссылки `t.me/`, `tg://` и телефоны: `CatalogWriter`
 * показывает модератору предупреждение (§6.2 п. 4). Не блокирует запись — решает модератор.
 * Результат отсортирован по позиции; пересечения (ссылка t.me с номером внутри) остаются
 * обоими совпадениями — для предупреждения это не важно.
 */
export function findContactsInText(text: string): TextContactMatch[] {
  const out: TextContactMatch[] = [];
  collect(text, USERNAME_RE, 'username', out);
  collect(text, TELEGRAM_LINK_RE, 'telegram_link', out);
  collect(text, TG_LINK_RE, 'tg_link', out);
  for (const found of text.matchAll(PHONE_RE)) {
    const digits = found[0].replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 15) {
      out.push({ kind: 'phone', match: found[0], index: found.index });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Имя в каталоге: NFC и без пробелов по краям (§6.2: имена поставщиков — в NFC). */
export function normalizeCatalogName(name: string): string {
  return name.normalize('NFC').trim();
}
