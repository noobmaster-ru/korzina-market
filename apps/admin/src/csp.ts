// CSP админки (PLAN §13.1, §15; infra/caddy/Caddyfile.prod): `style-src 'self' 'nonce-…'`.
// antd 5 — CSS-in-JS: стили вставляются тегами <style> во время работы, поэтому хешей мало,
// а 'unsafe-inline' не используем. Nonce страницы Caddy кладёт в <meta name="csp-nonce">.

/** Грамматика nonce-source (CSP3 base64-value): так отсекается шаблон Caddy в dev. */
const NONCE_RE = /^[A-Za-z0-9+/_-]{16,}={0,2}$/;

/** Nonce из `<meta name="csp-nonce">`; `undefined` — CSP нет (dev) или разметка без подстановки. */
export function readCspNonce(doc: Document = document): string | undefined {
  const content = doc.querySelector('meta[name="csp-nonce"]')?.getAttribute('content') ?? '';
  return NONCE_RE.test(content) ? content : undefined;
}

const PATCHED = Symbol.for('tema.admin.cspShims');

type Patchable = { [PATCHED]?: true };

/**
 * Совместимость библиотек интерфейса со строгим `style-src` (проверено в Chrome на сборке):
 *
 * 1. Каждому `<style>`, созданному скриптом, — nonce страницы. antd сам ставит nonce из
 *    `ConfigProvider csp`, но часть rc-компонентов (измерение полосы прокрутки, блокировка
 *    прокрутки под модальным окном) создаёт `<style>` без него.
 * 2. `setAttribute('style', …)` из скрипта → `element.style.cssText` (CSSOM). CSP блокирует
 *    style-атрибут, заданный через setAttribute (`style-src-attr`), но не CSSOM — а rc-textarea
 *    (TextArea autoSize) так прячет свою мерную textarea: без шима она видна внизу страницы и
 *    высота полей считается неверно.
 *
 * Разметку, вставленную парсером (HTML, innerHTML), шимы не затрагивают: `<style>` и
 * style-атрибуты из неё по-прежнему блокируются. Повторный вызов ничего не делает.
 */
export function installCspShims(doc: Document, nonce: string): void {
  const target = doc as Document & Patchable;
  if (target[PATCHED]) {
    return;
  }
  target[PATCHED] = true;

  const createElement = doc.createElement;
  doc.createElement = function patchedCreateElement(
    this: Document,
    tagName: string,
    options?: ElementCreationOptions,
  ): HTMLElement {
    const element = createElement.call(this, tagName, options);
    if (element.localName === 'style') {
      element.setAttribute('nonce', nonce);
    }
    return element;
  } as typeof doc.createElement;

  const view = doc.defaultView;
  if (!view) {
    return;
  }
  const elementPrototype = view.Element.prototype as Element & Patchable;
  if (elementPrototype[PATCHED]) {
    return;
  }
  elementPrototype[PATCHED] = true;
  const setAttribute = elementPrototype.setAttribute;
  // Реализация cssText может сама звать setAttribute('style') (так в happy-dom) — без флага
  // вышла бы бесконечная рекурсия.
  let inCssText = false;
  elementPrototype.setAttribute = function patchedSetAttribute(
    this: Element,
    name: string,
    value: string,
  ): void {
    if (!inCssText && name.toLowerCase() === 'style' && 'style' in this) {
      inCssText = true;
      try {
        (this as HTMLElement | SVGElement).style.cssText = String(value);
      } finally {
        inCssText = false;
      }
      return;
    }
    setAttribute.call(this, name, value);
  };
}
