import { lookup } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { allowedUrl, HOSTS, MarketplaceError } from './url.ts';

const denied = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  denied.addSubnet(address, prefix, 'ipv4');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
for (const [address, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  denied.addSubnet(address, prefix, 'ipv6');
export function publicAddress(address: string): boolean {
  const version = isIP(address);
  return version === 4
    ? !denied.check(address, 'ipv4')
    : version === 6 && globalV6.check(address, 'ipv6') && !denied.check(address, 'ipv6');
}
export interface HttpPage {
  url: URL;
  body: string;
  status: number;
}
// 7.1: Маркет >2 МиБ; 4 МиБ — ограниченный предел, не неограниченная загрузка.
export const MAX_BODY_BYTES = 4 * 1024 * 1024;
export const MAX_BASKET_BODY_BYTES = 1024 * 1024;
export type PageLoader = (url: URL, signal: AbortSignal) => Promise<HttpPage>;

const RESOURCE_HOSTS = new Set(
  Array.from({ length: 15 }, (_, i) => `basket-${String(i + 1).padStart(2, '0')}.wbbasket.ru`),
);
type ResourcePolicy = boolean | 'basket';
function destination(raw: string, resource: ResourcePolicy = false): URL {
  if (!resource) return allowedUrl(raw);
  const url = new URL(raw);
  if (resource === 'basket') {
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.hostname !== 'wbx-api-gateway.wildberries.ru' ||
      !/^\/share-basket\/api\/v1\/basket\/[A-Za-z0-9_-]{1,128}$/.test(url.pathname) ||
      url.search ||
      url.hash
    )
      throw new MarketplaceError('unsupported_url');
    return url;
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !RESOURCE_HOSTS.has(url.hostname)
  )
    throw new MarketplaceError('unsupported_url');
  return url;
}
async function one(
  url: URL,
  signal: AbortSignal,
  resource: ResourcePolicy = false,
): Promise<{ body: string; status: number; location?: string }> {
  destination(url.href, resource);
  const maxBytes = resource === 'basket' ? MAX_BASKET_BODY_BYTES : MAX_BODY_BYTES;
  return new Promise((resolve, reject) => {
    const fail = () => new MarketplaceError('source_unavailable');
    let pinned: string | undefined;
    const req = request(
      url,
      {
        method: 'GET',
        agent: false,
        signal,
        headers: {
          accept: 'text/html,application/json',
          'accept-encoding': 'gzip, br',
          'user-agent': 'KorzinaCatalog/1.0',
        },
        lookup: (hostname, _options, callback) => {
          lookup(hostname, { all: true }, (error, addresses) => {
            if (
              error ||
              addresses.length === 0 ||
              addresses.some((a) => !publicAddress(a.address))
            ) {
              callback(fail(), '', 4);
              return;
            }
            const address = addresses[0];
            if (!address) {
              callback(fail(), '', 4);
              return;
            }
            pinned = address.address;
            // Node может запросить lookup(all=true): возвращаем ровно один проверенный адрес.
            if (_options.all) callback(null, [address]);
            else callback(null, address.address, address.family);
          });
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.destroy();
          resolve({
            body: '',
            status,
            ...(res.headers.location ? { location: res.headers.location } : {}),
          });
          return;
        }
        if (status !== 200) {
          res.destroy();
          reject(
            new MarketplaceError(
              status === 404 || status === 410 ? 'title_not_found' : 'source_unavailable',
            ),
          );
          return;
        }
        const encoding = res.headers['content-encoding'];
        const decoder =
          encoding === 'gzip'
            ? createGunzip()
            : encoding === 'br'
              ? createBrotliDecompress()
              : encoding === 'deflate'
                ? createInflate()
                : null;
        if (encoding && !decoder && encoding !== 'identity') {
          res.destroy();
          reject(fail());
          return;
        }
        let wire = 0;
        res.on('data', (chunk: Buffer) => {
          wire += chunk.length;
          if (wire > maxBytes) req.destroy(fail());
        });
        const body = decoder ? res.pipe(decoder) : res;
        let bytes = 0;
        const chunks: Buffer[] = [];
        body.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > maxBytes) {
            body.destroy(fail());
            req.destroy(fail());
          } else chunks.push(chunk);
        });
        body.on('error', () => {
          req.destroy();
          reject(fail());
        });
        res.on('error', () => {
          body.destroy();
          reject(fail());
        });
        body.on('end', () => resolve({ body: Buffer.concat(chunks).toString('utf8'), status }));
      },
    );
    const total = setTimeout(() => req.destroy(fail()), 8_000);
    const connect = setTimeout(() => req.destroy(fail()), 3_000);
    req.on('socket', (socket) =>
      socket.once('secureConnect', () => {
        clearTimeout(connect);
        // Использован именно pinned DNS-адрес, TLS по исходному hostname.
        const actual = socket.remoteAddress?.replace(/^::ffff:/, '');
        if (!actual || actual !== pinned?.replace(/^::ffff:/, '') || !publicAddress(actual))
          req.destroy(fail());
      }),
    );
    req.once('close', () => {
      clearTimeout(total);
      clearTimeout(connect);
    });
    req.on('error', () => reject(fail()));
    req.end();
  });
}
function loader(resource: ResourcePolicy = false): PageLoader {
  return async (initial, signal) => {
    const loadSignal = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
    let url = destination(initial.href, resource);
    const source = resource ? url.hostname : HOSTS[url.hostname];
    for (let redirects = 0; redirects <= 3; redirects++) {
      const page = await one(url, loadSignal, resource);
      if (page.status === 200) return { url, body: page.body, status: page.status };
      // У API общей корзины подтверждён прямой 200; redirect может сменить shareId.
      if (resource === 'basket') throw new MarketplaceError('source_unavailable');
      if (!page.location || redirects === 3) break;
      try {
        url = destination(new URL(page.location, url).href, resource);
      } catch {
        throw new MarketplaceError('source_unavailable');
      }
      if ((resource ? url.hostname : HOSTS[url.hostname]) !== source)
        throw new MarketplaceError('source_unavailable');
    }
    throw new MarketplaceError('source_unavailable');
  };
}
export const loadPage = loader();
export const loadResource = loader(true);
export const loadBasketPage = loader('basket');
