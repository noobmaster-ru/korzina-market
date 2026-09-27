// Минимальный разбор XML-ответов S3 (PLAN §3: S3 в РФ, API S3). Ответы S3 — плоский XML
// фиксированной формы (ошибка, InitiateMultipartUploadResult, ListPartsResult,
// CompleteMultipartUploadResult), без атрибутов и пространств имён в нужных полях, поэтому
// полноценный парсер не нужен: пакет обходится одной зависимостью (aws4fetch).

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** Раскрывает сущности XML: `&amp;`, `&#34;`, `&#x22;`… */
export function decodeXmlText(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return ENTITIES[entity.toLowerCase()] ?? whole;
  });
}

/** Экранирует текст для вставки в XML (тело CompleteMultipartUpload). */
export function escapeXmlText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function tagPattern(tag: string): RegExp {
  // Префикс пространства имён (`<s3:Code>`) допускаем, атрибуты у открывающего тега — тоже.
  return new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'g');
}

/** Текст первого элемента `<tag>` (уже с раскрытыми сущностями) или `undefined`. */
export function xmlText(xml: string, tag: string): string | undefined {
  const match = tagPattern(tag).exec(xml);
  return match === null ? undefined : decodeXmlText((match[1] ?? '').trim());
}

/** Внутренний XML каждого элемента `<tag>` по порядку (элементы одного уровня, без вложения). */
export function xmlBlocks(xml: string, tag: string): string[] {
  return [...xml.matchAll(tagPattern(tag))].map((match) => match[1] ?? '');
}
