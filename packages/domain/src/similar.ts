// Начальные текстовые правила этапа 7, PLAN §6.5.5. Порог требует отложенной разметки.
export const RANKING_VERSION = '2';
const TYPES: readonly (readonly string[])[] = [
  ['худи', 'толстовк', 'свитшот'],
  ['плать', 'сарафан'],
  ['футболк', 'поло'],
  ['рубашк', 'сорочк'],
  ['джинс'],
  ['брюк', 'джоггер'],
  ['юбк'],
  ['кроссовк', 'кед'],
  ['ботин', 'сапог'],
  ['туфл'],
  ['сумк', 'шоппер', 'тоут'],
  ['рюкзак'],
  ['пижам'],
  ['трус'],
  ['носк'],
  ['куртк', 'пуховик'],
  ['жилет'],
  ['свитер', 'джемпер', 'пуловер'],
  ['костюм'],
  ['полотенц'],
  ['коврик'],
  ['крем'],
  ['шампун'],
  ['духи', 'парфюм', 'аромат'],
  ['легинс', 'лосин'],
  ['штор', 'жалюзи'],
];
const STOP = new Set(
  'купить доставка товар товары новый новая новинка стильный стильная модный модная качество люкс цена руб оптом розницу заказ бренд размер размеры коллекция сезон артикул для на из с и в по от это'.split(
    ' ',
  ),
);
export interface SimilarFeatures {
  type: number | null;
  terms: string[];
  audience: string | null;
  purpose: string | null;
}
/** Одна вставка/потеря/замена буквы — только для длинных слов, не для «топ/кот». */
function closeWord(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0,
    j = 0,
    edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
export function similarWords(text: string): string[] {
  return [
    ...new Set(
      (
        text
          .toLowerCase()
          .replaceAll('ё', 'е')
          .match(/[\p{L}]{3,}/gu) ?? []
      ).filter((w) => !STOP.has(w)),
    ),
  ].slice(0, 40);
}
export function similarFeatures(text: string): SimilarFeatures {
  const terms = similarWords(text);
  let type = TYPES.findIndex((group) =>
    group.some((stem) => terms.some((term) => term.startsWith(stem))),
  );
  if (type < 0)
    type = TYPES.findIndex((group) =>
      group.some((stem) => terms.some((term) => closeWord(term, stem))),
    );
  const kids = terms.some((w) => /^(?:детск|детям|девоч|мальчик|школьн)/.test(w));
  const female = terms.some((w) => /^(?:женск|женщ)/.test(w)),
    male = terms.some((w) => /^(?:мужск|мужчин)/.test(w));
  const purpose =
    type === 21
      ? terms.some((w) => /^(?:обув|ботин|сапог|кожан)/.test(w))
        ? 'shoe-care'
        : terms.some((w) => /^(?:лиц|кож|морщ|космет|тел|рук)/.test(w))
          ? 'skin-care'
          : null
      : type === 25 && terms.some((w) => /^(?:рулон|жалюз)/.test(w))
        ? 'roller'
        : null;
  return {
    type: type < 0 ? null : type,
    terms,
    audience: kids ? 'kids' : female && !male ? 'female' : male && !female ? 'male' : null,
    purpose,
  };
}
export function similarQuery(features: SimilarFeatures): string {
  // Только буквы из нормализованного словаря/ввода, никакого синтаксиса внешней строки.
  const terms = features.type === null ? features.terms.slice(0, 8) : (TYPES[features.type] ?? []);
  return terms.map((w) => `${w}:*`).join(' | ');
}
export function similarScore(
  query: SimilarFeatures,
  title: string,
  description: string,
  category = '',
): number {
  const heading = similarFeatures(title),
    all = similarFeatures(`${title} ${description}`),
    categoryFeatures = similarFeatures(category);
  const type = heading.type ?? all.type;
  if (query.type !== null && query.type !== type) return 0;
  const audience = all.audience ?? categoryFeatures.audience;
  if (query.audience && audience && query.audience !== audience) return 0;
  // Подтип, явно заданный источником, нельзя ослабить до другой функции товара.
  if (query.purpose && query.purpose !== all.purpose) return 0;
  const words = all.terms;
  const matched = query.terms.filter((w) =>
    words.some(
      (other) =>
        w === other ||
        closeWord(w, other) ||
        (w.length >= 5 && other.slice(0, -2) === w.slice(0, -2)),
    ),
  );
  if (query.type === null && (matched.length < 2 || matched.length / query.terms.length < 0.5))
    return 0;
  const titleMatches = query.terms.filter((w) => heading.terms.includes(w)).length;
  return (
    (query.type === null ? 0 : heading.type === query.type ? 10 : 6) +
    titleMatches * 2 +
    matched.length +
    (query.audience && query.audience === audience ? 2 : 0) +
    (query.type !== null && query.type === categoryFeatures.type ? 1 : 0)
  );
}
