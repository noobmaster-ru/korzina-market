import { openLink, openTelegramLink } from './links.ts';

/**
 * Типы контактов поставщика (PLAN §9 `supplier_contacts.type`, §19 п. 37).
 * На этапе 1.1 тип переедет в @tema/contracts вместе со схемой контактов.
 */
export const CONTACT_TYPES = ['telegram', 'website', 'vk', 'whatsapp', 'max', 'other'] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

const TELEGRAM_HOSTS = new Set(['t.me', 'telegram.me', 'telegram.dog']);
const TELEGRAM_USERNAME_RE = /^@?([A-Za-z][A-Za-z0-9_]{3,31})$/;

/** Схема в начале значения (`https:`, `tg:`, `javascript:`…). Без неё значение — адрес сайта. */
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
/** Табуляция и переводы строк: парсер URL (WHATWG) вырезает их из любого места строки. */
const TAB_NEWLINE_RE = /[\t\n\r]/g;
/**
 * Всё, что парсер для http(s) пропускает перед userinfo и хостом: схема и любая смесь `/`
 * и `\` после неё. `https:\/host`, `https:host`, `//host`, `/\host` для него — `https://host`.
 */
const AUTHORITY_PREFIX_RE = /^(?:[a-z][a-z0-9+.-]*:)?[/\\]*/i;
/**
 * `@` раньше пути, запроса и фрагмента. `\` концом хоста здесь не считаем, хотя парсер считает:
 * `https://evil.com\@vk.com` ведёт на evil.com, а человек прочтёт его как ссылку на vk.com.
 */
const AUTHORITY_AT_RE = /^[^/?#]*@/;
const HTTP_PROTOCOLS = new Set(['http:', 'https:']);
/**
 * Метка домена: буквы, цифры, `_` и дефис не по краям (IDN парсер URL уже перевёл в punycode).
 * `_` запрещает только правило имён хостов RFC 1123, а не DNS; парсер URL и браузеры такие
 * адреса открывают (`my_shop.example.ru`), поэтому и мы их не отсекаем.
 */
const DOMAIN_LABEL_RE = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/;
/** Домен верхнего уровня: буквы или punycode (`рф` → `xn--p1ai`). IP-адрес его не пройдёт. */
const TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * Строка → http(s)-URL без userinfo, иначе null. Без схемы дописываем `https://`: модератор
 * может ввести `vk.com/supplier`.
 *
 * Инварианты проверяем на разобранном URL, а не на строке: парсер пропускает перед хостом
 * любые `/` и `\` (`//evil.com@vk.com`, `https:\/evil.com@vk.com`) и вырезает `\t\n\r`,
 * так что проверка строки до разбора такие варианты не видит. Userinfo отклоняем всегда:
 * `https://evil.com@vk.com` ведёт на vk.com и служит фишинговым приёмом, а e-mail
 * `supplier@mail.ru` иначе стал бы `https://supplier@mail.ru/`.
 *
 * Пустой userinfo (`https://@vk.com`, `@supplier.ru`) парсер отбрасывает бесследно, поэтому
 * `@` до пути ищем ещё и в строке, приведённой к виду, который видит парсер. Такое значение —
 * `@username`, а не адрес сайта.
 *
 * Точку в конце хоста (`shop.ru.` — обычно конец скопированного предложения) снимаем:
 * сайт тот же, а заголовок `Host: shop.ru.` многие серверы не принимают.
 */
function parseHttpUrl(value: string): URL | null {
  const input = value.replace(TAB_NEWLINE_RE, '').trim();
  if (!input) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(SCHEME_RE.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (!HTTP_PROTOCOLS.has(url.protocol) || url.username !== '' || url.password !== '') {
    return null;
  }
  if (AUTHORITY_AT_RE.test(input.replace(AUTHORITY_PREFIX_RE, ''))) {
    return null;
  }
  if (url.hostname.endsWith('.')) {
    url.hostname = url.hostname.slice(0, -1);
  }
  return url;
}

/**
 * Имя хоста похоже на публичный сайт: не меньше двух непустых меток и буквенный домен верхнего
 * уровня. Отсекает то, что парсер URL принимает, но открыть бессмысленно: телефон
 * (`+79991234567`), одно слово (`supplier`, `localhost`), IP-адрес, пустую метку (`vk..com`).
 * Рабочие адреса, которые браузер открывает (`_` в метке, точка в конце хоста — её снимает
 * parseHttpUrl), не отклоняем: отклонённый контакт по тапу молча не открывается.
 */
function isPublicHostname(hostname: string): boolean {
  const labels = hostname.split('.');
  const tld = labels.at(-1) ?? '';
  return (
    labels.length >= 2 && labels.every((label) => DOMAIN_LABEL_RE.test(label)) && TLD_RE.test(tld)
  );
}

/**
 * Значение контакта Telegram → `https://t.me/…`. Принимает `@name`, `name`, `t.me/name`
 * и полную ссылку t.me / telegram.me. Голый `t.me` без пути никуда не ведёт — отклоняем.
 * [уточнить] формат `supplier_contacts.value` — зафиксировать валидацией в админке (этап 1.6).
 */
export function toTelegramUrl(value: string): string | null {
  const username = TELEGRAM_USERNAME_RE.exec(value.trim());
  if (username) {
    return `https://t.me/${username[1]}`;
  }
  const url = parseHttpUrl(value);
  if (!url || !TELEGRAM_HOSTS.has(url.hostname) || url.pathname === '/') {
    return null;
  }
  return `https://t.me${url.pathname}${url.search}`;
}

/**
 * Значение внешнего контакта → абсолютный http(s)-URL публичного сайта; остальные схемы
 * и значения, которые не являются ссылкой, не открываем (null).
 */
export function toExternalUrl(value: string): string | null {
  const url = parseHttpUrl(value);
  return url && isPublicHostname(url.hostname) ? url.href : null;
}

/**
 * Открывает контакт поставщика (§5.2): `telegram` — внутри Telegram через openTelegramLink,
 * остальные типы — во внешнем браузере через openLink. Для `max` §5.2 правила не задаёт:
 * открываем как внешнюю ссылку. Вызывать синхронно в обработчике тапа.
 *
 * Возвращает false, если ничего не открыто: значение не ссылка или клиент не принял вызов.
 * Значения без ссылки — телефон у `whatsapp` или `other`, e-mail, `@username` у типов кроме
 * `telegram` — сейчас не открываем: превращать ли их в `wa.me/<номер>`, `tel:` или `mailto:`,
 * план не задаёт. [уточнить] формат `value` по типам (§9, §19 п. 37) — решить вместе со схемой
 * контактов в @tema/contracts (этап 1.1) и валидацией в админке (этап 1.6).
 */
export function openContact(type: ContactType, value: string): boolean {
  if (type === 'telegram') {
    const url = toTelegramUrl(value);
    return url !== null && openTelegramLink(url);
  }
  const url = toExternalUrl(value);
  return url !== null && openLink(url);
}
