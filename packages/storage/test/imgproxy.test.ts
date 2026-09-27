import { describe, expect, it } from 'vitest';
import {
  createImgproxySigner,
  IMGPROXY_PRESETS,
  type ImgproxyConfig,
  signImgproxyPath,
} from '../src/imgproxy.ts';

// Dev-ключ и соль из infra/imgproxy/dev.env и .env.example (заведомо НЕсекретные).
const DEV: ImgproxyConfig = {
  key: '74656d612d6465762d696d6770726f78792d6b65792d4e4f542d534543524554',
  salt: '74656d612d6465762d696d6770726f78792d73616c742d4e4f542d534543524554',
  sourcePrefix: 'local:///',
};

describe('signImgproxyPath', () => {
  // Известные векторы: эти URL принял imgproxy v3.31.4 из infra/compose.yaml (200, а URL с
  // испорченной подписью — 403) при dev-ключе и соли; проверено 27.09.2026 через imgcache.
  it('известные векторы, принятые dev-imgproxy', () => {
    const source = 'bG9jYWw6Ly8vdGVzdC9wcm9kdWN0LnBuZw'; // base64url('local:///test/product.png')
    expect(signImgproxyPath(`/card:x2/${source}.avif`, DEV.key, DEV.salt)).toBe(
      '2CVsbXiIdGzsVtApYRDKJv060-sTXe26UozLwfrZ_8k',
    );
    expect(signImgproxyPath(`/card:x2/${source}.webp`, DEV.key, DEV.salt)).toBe(
      'KdHYN0HXt0lfz1QuuULtJ9rgEP9qGJgRNLTh2XTtTZ0',
    );
    expect(signImgproxyPath(`/card:x3/${source}.webp`, DEV.key, DEV.salt)).toBe(
      'BPM10_XjO_nlGgBLkmwASILdi2FtmbNBDu6qveDA4wc',
    );
  });

  it('не hex — ошибка', () => {
    expect(() => signImgproxyPath('/x', 'zz', '00')).toThrow(/hex/);
    expect(() => signImgproxyPath('/x', '', '00')).toThrow(/hex/);
  });
});

describe('createImgproxySigner', () => {
  const signer = createImgproxySigner(DEV);

  it('совпадает с infra/dev/sign-img-url.ts (card:x3, test/product.png, avif)', () => {
    // node --env-file=infra/imgproxy/dev.env infra/dev/sign-img-url.ts card:x3 test/product.png avif
    expect(signer.url('test/product.png', 'card', { density: 3, format: 'avif' })).toBe(
      '/img/cqaKLzIbpefwO4sjsszi5atqEaarexzkjDXYCI1fXKI/card:x3/bG9jYWw6Ly8vdGVzdC9wcm9kdWN0LnBuZw.avif',
    );
  });

  it('1x — пресет без плотности, по умолчанию webp; ведущий «/» ключа не влияет', () => {
    const url = signer.url('/test/product.png', 'thumb');
    expect(url).toMatch(/^\/img\/[\w-]{43}\/thumb\/bG9jYWw6Ly8vdGVzdC9wcm9kdWN0LnBuZw\.webp$/);
    expect(url).toBe(signer.url('test/product.png', 'thumb', { density: 1, format: 'webp' }));
  });

  it('sources: @2x/@3x в AVIF и WebP, подпись у каждого своя', () => {
    const sources = signer.sources('test/supplier.png', 'supplier-hero');
    const all = [sources.avif.x2, sources.avif.x3, sources.webp.x2, sources.webp.x3];
    expect(all.map((u) => u.split('/')[3])).toEqual([
      'supplier-hero:x2',
      'supplier-hero:x3',
      'supplier-hero:x2',
      'supplier-hero:x3',
    ]);
    expect(sources.avif.x2.endsWith('.avif')).toBe(true);
    expect(sources.webp.x3.endsWith('.webp')).toBe(true);
    expect(new Set(all.map((u) => u.split('/')[2])).size).toBe(4);
  });

  it('источник s3://<bucket>/ и свой префикс пути', () => {
    const prod = createImgproxySigner({
      ...DEV,
      sourcePrefix: 's3://tema-prod-images/',
      pathPrefix: '/img/',
    });
    const url = prod.url('ab/cd.jpg', 'gallery', { density: 2, format: 'avif' });
    const [, prefix, signature, options, source] = url.split('/');
    expect(prefix).toBe('img');
    expect(options).toBe('gallery:x2');
    expect(Buffer.from((source as string).replace('.avif', ''), 'base64url').toString()).toBe(
      's3://tema-prod-images/ab/cd.jpg',
    );
    expect(signature).toBe(signImgproxyPath(`/${options}/${source}`, DEV.key, DEV.salt));
  });

  it('warmupUrls: пресеты × @2x/@3x × avif/webp', () => {
    const urls = signer.warmupUrls('k.png', ['card', 'gallery']);
    expect(urls).toHaveLength(8);
    expect(new Set(urls).size).toBe(8);
  });

  it('все пресеты §5.4 известны', () => {
    expect(IMGPROXY_PRESETS).toEqual([
      'tile',
      'thumb',
      'card',
      'gallery',
      'avatar',
      'supplier-thumb',
      'supplier-hero',
      'hot',
    ]);
  });

  it('ошибки конфигурации — сразу при создании', () => {
    expect(() => createImgproxySigner({ ...DEV, key: 'nothex' })).toThrow(/IMGPROXY_KEY/);
    expect(() => createImgproxySigner({ ...DEV, salt: '' })).toThrow(/IMGPROXY_SALT/);
    expect(() => createImgproxySigner({ ...DEV, sourcePrefix: 'bucket' })).toThrow(
      /IMG_SOURCE_PREFIX/,
    );
    expect(() => signer.url(' ', 'card')).toThrow(/пустой ключ/);
  });
});
