// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { collectInlineHashes } from './csp-hashes.ts';

const sha = (text: string) => `sha256-${createHash('sha256').update(text).digest('base64')}`;

describe('collectInlineHashes (§13.1)', () => {
  it('хеширует инлайн-скрипты и стили, внешние скрипты пропускает', () => {
    const html = [
      '<head>',
      '<script>(function(){})();</script>',
      '<script type="module" crossorigin src="/assets/index-abc.js"></script>',
      '<style>html{background:#f8fafe}</style>',
      '<link rel="stylesheet" href="/assets/index.css">',
      '</head>',
    ].join('\n');

    expect(collectInlineHashes(html)).toEqual({
      'script-src': [sha('(function(){})();')],
      'style-src': [sha('html{background:#f8fafe}')],
    });
  });

  it('CRLF хешируется как LF — так текст видит браузер после парсинга HTML', () => {
    const lf = collectInlineHashes('<script>\na();\nb();\n</script>');
    const crlf = collectInlineHashes('<script>\r\na();\r\nb();\r\n</script>');
    expect(crlf).toEqual(lf);
  });

  it('одинаковые блоки — один хеш', () => {
    const hashes = collectInlineHashes('<style>a{}</style><style>a{}</style>');
    expect(hashes['style-src']).toHaveLength(1);
  });

  it.each([
    '<div style="color:red"></div>',
    '<img src="x.png" onerror="alert(1)">',
    '<body onload="init()">',
  ])('запрещает то, что не разрешается хешем: %s', (html) => {
    expect(() => collectInlineHashes(html)).toThrow(/CSP/);
  });

  it('текст внутри скрипта атрибутами не считается', () => {
    const html = '<script>el.innerHTML = \'<b style="x" onclick="y">\';</script>';
    expect(() => collectInlineHashes(html)).not.toThrow();
  });
});
