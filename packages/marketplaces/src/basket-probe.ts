// Только обезличенная диагностика. Ни одна эвристика здесь не подтверждает состав корзины.
const FIELDS = new Set([
  'id',
  'nmId',
  'nm_id',
  'chrtId',
  'chrt_id',
  'quantity',
  'qty',
  'count',
  'items',
  'products',
  'basket',
  'sharedBasket',
  'data',
]);

export function probeJsonShape(value: unknown): Record<string, number> {
  const counts: Record<string, number> = {};
  let visited = 0;
  function visit(item: unknown, depth: number) {
    if (!item || typeof item !== 'object' || depth > 8 || visited++ >= 1000) return;
    for (const [key, child] of Object.entries(item).slice(0, 100)) {
      if (FIELDS.has(key)) counts[key] = (counts[key] ?? 0) + 1;
      visit(child, depth + 1);
    }
  }
  visit(value, 0);
  return counts;
}

export function probeEndpoint(raw: string, shareId: string) {
  const url = new URL(raw);
  const path = url.pathname
    .split('/')
    .slice(0, 12)
    .map((part) => {
      let decoded = part;
      for (let i = 0; i < 3; i++) {
        try {
          decoded = decodeURIComponent(decoded);
        } catch {
          return '[segment]';
        }
      }
      if (
        decoded.toLowerCase().includes(shareId.toLowerCase()) ||
        (/[0-9]/.test(decoded) && !/^v\d{1,2}$/.test(decoded)) ||
        !/^[A-Za-z_.-]{0,48}$/.test(decoded.replace(/^v\d{1,2}$/, 'version'))
      )
        return '[segment]';
      return decoded;
    })
    .join('/');
  return {
    // origin не включает credentials; query values и fragment никогда не возвращаются.
    origin: url.origin.replaceAll(shareId, '[id]'),
    path,
    query_keys: [...new Set(url.searchParams.keys())]
      .filter((key) => /^[A-Za-z_]{1,32}$/.test(key) && !key.includes(shareId))
      .slice(0, 20),
  };
}

export function probePageState(status: number | undefined, body: string) {
  if (
    [403, 429, 498].includes(status ?? 0) ||
    /подозрительная активность|проверка безопасности|captcha|доступ ограничен/i.test(body)
  )
    return 'source_blocked';
  if (status === 401 || /войдите.*(?:аккаунт|профиль)|вход в аккаунт/i.test(body))
    return 'login_hint';
  return status === 200 ? 'page_loaded' : 'source_unavailable';
}
