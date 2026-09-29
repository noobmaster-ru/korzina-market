// Разметка сообщений бота — HTML Telegram (`parse_mode=HTML`, PLAN §7.1). Тексты правят в админке
// (§11), поэтому до отправки их проверяем здесь по правилам Bot API «HTML style»: только
// поддержанные теги и атрибуты, правильная вложенность, сущности — `&lt;`, `&gt;`, `&amp;`,
// `&quot;` и числовые, «голые» `<`, `>` и `&` запрещены. Иначе Telegram ответит 400 «can't parse
// entities», и сообщение не уйдёт. Длина считается как у Telegram: текст без разметки, в UTF-16.

/** Ошибка разметки: текст для модератора и позиция в исходнике (с 0). */
export interface HtmlIssue {
  readonly message: string;
  readonly offset: number;
}

export interface HtmlCheck {
  readonly issues: readonly HtmlIssue[];
  /** Текст без разметки, сущности раскрыты: его длину Telegram сравнивает с лимитом. */
  readonly text: string;
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
};

/** Теги Bot API и их допустимые атрибуты. */
const TAGS: Readonly<Record<string, readonly string[]>> = {
  b: [],
  strong: [],
  i: [],
  em: [],
  u: [],
  ins: [],
  s: [],
  strike: [],
  del: [],
  span: ['class'],
  'tg-spoiler': [],
  a: ['href'],
  code: ['class'],
  pre: [],
  blockquote: ['expandable'],
  'tg-emoji': ['emoji-id'],
};

/** Схемы ссылок, которые принимает Telegram в `<a href>`. */
const HREF = /^(?:https?:\/\/[^\s"]+|tg:\/\/[^\s"]+)$/i;

interface OpenTag {
  readonly name: string;
  readonly offset: number;
}

/** Экранирование текста для HTML Telegram: подставленные значения не превращаются в разметку. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function decodeEntity(body: string): string | undefined {
  if (body.startsWith('#x') || body.startsWith('#X')) {
    const code = Number.parseInt(body.slice(2), 16);
    return /^[0-9a-f]+$/i.test(body.slice(2)) && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : undefined;
  }
  if (body.startsWith('#')) {
    const code = Number.parseInt(body.slice(1), 10);
    return /^\d+$/.test(body.slice(1)) && code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
  }
  return NAMED_ENTITIES[body];
}

const ATTRIBUTE = /\s*([a-z][a-z0-9-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/iy;

function parseAttributes(source: string): Map<string, string | null> | undefined {
  const attributes = new Map<string, string | null>();
  ATTRIBUTE.lastIndex = 0;
  while (ATTRIBUTE.lastIndex < source.length) {
    if (/^\s*$/.test(source.slice(ATTRIBUTE.lastIndex))) break;
    const match = ATTRIBUTE.exec(source);
    if (match === null) return undefined;
    const name = (match[1] ?? '').toLowerCase();
    attributes.set(name, match[2] ?? match[3] ?? null);
  }
  return attributes;
}

/** Правила атрибутов тега: `null` — всё в порядке, иначе причина. */
function checkAttributes(name: string, attributes: Map<string, string | null>): string | null {
  const allowed = TAGS[name] ?? [];
  for (const attribute of attributes.keys()) {
    if (!allowed.includes(attribute)) return `у <${name}> нет атрибута ${attribute}`;
  }
  switch (name) {
    case 'a': {
      const href = attributes.get('href');
      if (href === undefined || href === null) return '<a> без href';
      return HREF.test(href) ? null : `ссылка «${href}» должна начинаться с https:// или tg://`;
    }
    case 'span':
      return attributes.get('class') === 'tg-spoiler'
        ? null
        : '<span> допустим только с class="tg-spoiler"';
    case 'code': {
      const lang = attributes.get('class');
      return lang === undefined || (lang !== null && /^language-[\w+#-]+$/.test(lang))
        ? null
        : 'у <code> допустим только class="language-…"';
    }
    case 'blockquote':
      return attributes.has('expandable') && attributes.get('expandable') !== null
        ? 'expandable у <blockquote> пишется без значения'
        : null;
    case 'tg-emoji': {
      const id = attributes.get('emoji-id');
      return id !== undefined && id !== null && /^\d+$/.test(id) ? null : '<tg-emoji> без emoji-id';
    }
    default:
      return null;
  }
}

/** Вложенность, которую Telegram не принимает. */
function checkNesting(
  name: string,
  stack: readonly OpenTag[],
  attributes: Map<string, string | null>,
): string | null {
  const parent = stack.at(-1)?.name;
  if (parent === 'code' || (parent === 'pre' && name !== 'code')) {
    return `внутри <${parent}> разметка не поддерживается`;
  }
  if (name === 'code' && attributes.has('class') && parent !== 'pre') {
    return 'язык (class="language-…") указывается только у <code> внутри <pre>';
  }
  if ((name === 'a' || name === 'blockquote') && stack.some((open) => open.name === name)) {
    return `<${name}> не может быть внутри другого <${name}>`;
  }
  return null;
}

/**
 * Проверка HTML Telegram. Ошибки — по порядку в тексте; текст без разметки собирается и при
 * ошибках (по тому, что удалось разобрать), чтобы админка показывала длину сразу.
 */
export function checkTelegramHtml(source: string): HtmlCheck {
  const issues: HtmlIssue[] = [];
  const stack: OpenTag[] = [];
  let text = '';
  let index = 0;
  while (index < source.length) {
    const char = source[index] as string;
    if (char === '&') {
      const end = source.indexOf(';', index);
      const body = end === -1 ? '' : source.slice(index + 1, end);
      const decoded = end === -1 || end - index > 12 ? undefined : decodeEntity(body);
      if (decoded === undefined) {
        issues.push({
          message:
            end === -1 || body === '' || /\s/.test(body)
              ? 'символ & пишется как &amp;'
              : `сущность &${body}; не поддерживается: только &lt; &gt; &amp; &quot; и числовые`,
          offset: index,
        });
        text += char;
        index += 1;
        continue;
      }
      text += decoded;
      index = end + 1;
      continue;
    }
    if (char === '>') {
      issues.push({ message: 'символ > пишется как &gt;', offset: index });
      text += char;
      index += 1;
      continue;
    }
    if (char !== '<') {
      text += char;
      index += 1;
      continue;
    }
    const end = source.indexOf('>', index);
    const inner = end === -1 ? '' : source.slice(index + 1, end);
    const closing = inner.startsWith('/');
    const match = /^\/?([a-z][a-z0-9-]*)([\s\S]*)$/i.exec(inner);
    if (end === -1 || match === null || source.slice(index + 1, end).includes('<')) {
      issues.push({ message: 'символ < пишется как &lt;', offset: index });
      text += char;
      index += 1;
      continue;
    }
    const name = (match[1] ?? '').toLowerCase();
    const rest = match[2] ?? '';
    index = end + 1;
    if (!(name in TAGS)) {
      issues.push({
        message: `тег <${name}> не поддерживается Telegram`,
        offset: index - inner.length - 2,
      });
      continue;
    }
    const offset = index - inner.length - 2;
    if (closing) {
      if (rest.trim() !== '')
        issues.push({ message: `у закрывающего </${name}> не бывает атрибутов`, offset });
      const top = stack.at(-1);
      if (top === undefined) {
        issues.push({ message: `</${name}> без открывающего тега`, offset });
      } else if (top.name !== name) {
        issues.push({ message: `</${name}> закрывает <${top.name}>: теги перепутаны`, offset });
        // Восстановление: ищем такой же открытый тег ниже по стеку.
        const at = stack.map((open) => open.name).lastIndexOf(name);
        if (at !== -1) stack.length = at;
      } else {
        stack.pop();
      }
      continue;
    }
    const attributes = parseAttributes(rest);
    if (attributes === undefined) {
      issues.push({ message: `не разобрать атрибуты <${name}>`, offset });
      stack.push({ name, offset });
      continue;
    }
    const problem = checkAttributes(name, attributes) ?? checkNesting(name, stack, attributes);
    if (problem !== null) issues.push({ message: problem, offset });
    stack.push({ name, offset });
  }
  for (const open of stack) {
    issues.push({ message: `<${open.name}> не закрыт`, offset: open.offset });
  }
  issues.sort((a, b) => a.offset - b.offset);
  return { issues, text };
}
