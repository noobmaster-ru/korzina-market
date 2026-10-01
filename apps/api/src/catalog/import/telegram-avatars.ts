import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { UPLOAD_MAX_BYTES } from '../../admin/uploads.ts';
import { planSadovodImport } from './sadovod.ts';
import { readXlsx } from './xlsx.ts';

// Решение заказчика 01.10.2026 (PLAN §19 п. 59): аватары магазинов из каналов/контактов книги.
// Публичные страницы Telegram, без авторизации и сообщений поставщикам. Сначала канал,
// затем контакт из книги; произвольный поиск по имени не используется (риск чужого фото).
export const avatarManifestSchema = z.object({
  entries: z.array(
    z.object({
      externalRef: z.string().regex(/^sadovod:[a-z0-9_]+$/),
      name: z.string(),
      source: z.string().regex(/^https:\/\/t\.me\/[a-z0-9_]+$/i),
      file: z.string().regex(/^[a-z0-9_]+\.(jpg|png|webp)$/i),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  ),
  missing: z.array(z.object({ name: z.string(), externalRef: z.string() })),
});

export const avatarDigest = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

export function avatarExtension(bytes: Uint8Array): 'jpg' | 'png' | 'webp' | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return 'png';
  if (
    Buffer.from(bytes.subarray(0, 4)).toString() === 'RIFF' &&
    Buffer.from(bytes.subarray(8, 12)).toString() === 'WEBP'
  )
    return 'webp';
  return undefined;
}

/** Только реальная фотография профиля; og:image может содержать общий логотип Telegram. */
export function telegramAvatarUrl(html: string): string | undefined {
  const tag = html.match(/<img\b[^>]*\bclass="[^"]*\btgme_page_photo_image\b[^"]*"[^>]*>/)?.[0];
  const src = tag?.match(/\bsrc="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
  if (!src) return undefined;
  const url = new URL(src);
  // Ограничиваем домен CDN: адрес приходит из внешнего HTML.
  if (url.protocol !== 'https:' || !/^cdn\d*\.(telesco\.pe|telegram-cdn\.org)$/.test(url.hostname))
    return undefined;
  return url.href;
}

async function downloadAttempt(url: string, maxBytes: number): Promise<Uint8Array> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!response.ok || response.body === null) throw new Error(`HTTP ${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error('Файл слишком большой');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks);
}

async function download(url: string, maxBytes: number): Promise<Uint8Array> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await downloadAttempt(url, maxBytes);
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}

export async function prepareTelegramAvatars(
  book: string,
  dir: string,
): Promise<z.infer<typeof avatarManifestSchema>> {
  const plan = planSadovodImport(readXlsx(await readFile(book)));
  const entries: z.infer<typeof avatarManifestSchema>['entries'] = [];
  const missing: z.infer<typeof avatarManifestSchema>['missing'] = [];
  await mkdir(dir, { recursive: true });
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (;;) {
        const supplier = plan.suppliers[next++];
        if (supplier === undefined) return;
        const channel = supplier.externalRef.slice('sadovod:'.length);
        const contact = supplier.telegram.replace(/^@/, '').toLowerCase();
        let found = false;
        for (const username of new Set([channel, contact])) {
          if (!/^[a-z0-9_]+$/i.test(username)) continue;
          const source = `https://t.me/${username}`;
          try {
            const html = Buffer.from(await download(source, 1_000_000)).toString();
            const image = telegramAvatarUrl(html);
            if (!image) continue;
            const bytes = await download(image, UPLOAD_MAX_BYTES);
            const ext = avatarExtension(bytes);
            if (!ext) continue;
            const file = `${channel}.${ext}`;
            await writeFile(join(dir, file), bytes);
            entries.push({
              externalRef: supplier.externalRef,
              name: supplier.name,
              source,
              file,
              sha256: avatarDigest(bytes),
            });
            found = true;
            break;
          } catch {
            // Недоступный/удалённый канал не мешает остальным поставщикам.
          }
        }
        if (!found) missing.push({ name: supplier.name, externalRef: supplier.externalRef });
      }
    }),
  );
  entries.sort((a, b) => a.externalRef.localeCompare(b.externalRef));
  missing.sort((a, b) => a.externalRef.localeCompare(b.externalRef));
  const manifest = { entries, missing };
  await writeFile(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}
