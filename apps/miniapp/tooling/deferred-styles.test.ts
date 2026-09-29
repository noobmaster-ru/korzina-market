// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { APP_STYLES_ATTR, deferStylesheet } from './deferred-styles.ts';

const head = (links: string) =>
  [
    '<head>',
    '<script type="module" crossorigin src="/assets/index-a.js"></script>',
    links,
    '</head>',
  ].join('\n');

describe('deferStylesheet (§5.3)', () => {
  it('ссылка на CSS входа — preload с атрибутом приложения, остальное как было', () => {
    const html = head('<link rel="stylesheet" crossorigin href="/assets/index-a.css">');
    expect(deferStylesheet(html)).toBe(
      head(
        `<link rel="preload" as="style" crossorigin href="/assets/index-a.css" ${APP_STYLES_ATTR}>`,
      ),
    );
  });

  it('другие link не трогает', () => {
    const html = head(
      [
        '<link rel="icon" href="/favicon.svg">',
        '<link rel="stylesheet" crossorigin href="/assets/index-a.css">',
      ].join('\n'),
    );
    expect(deferStylesheet(html)).toContain('<link rel="icon" href="/favicon.svg">');
    expect(deferStylesheet(html)).not.toContain('rel="stylesheet"');
  });

  it.each([
    ['ни одной', ''],
    [
      'две',
      '<link rel="stylesheet" href="/assets/a.css"><link rel="stylesheet" href="/assets/b.css">',
    ],
  ])('ссылок на CSS %s — ошибка сборки', (_, links) => {
    expect(() => deferStylesheet(head(links))).toThrow('одна ссылка');
  });
});
