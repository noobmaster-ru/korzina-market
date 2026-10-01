import { describe, expect, it } from 'vitest';
import {
  avatarExtension,
  avatarManifestSchema,
  telegramAvatarUrl,
} from '../src/catalog/import/telegram-avatars.ts';

describe('Публичный аватар Telegram', () => {
  it('берёт фото профиля, а не общий og:image', () => {
    expect(
      telegramAvatarUrl('<meta property="og:image" content="https://telegram.org/img/logo.png">'),
    ).toBeUndefined();
    expect(
      telegramAvatarUrl(
        '<img class="tgme_page_photo_image" src="https://cdn4.telesco.pe/file/avatar.jpg?a=1&amp;b=2">',
      ),
    ).toBe('https://cdn4.telesco.pe/file/avatar.jpg?a=1&b=2');
  });
  it('не скачивает произвольный адрес из HTML', () => {
    for (const url of [
      'http://cdn4.telesco.pe/avatar.jpg',
      'https://localhost/avatar.jpg',
      'https://cdn4.telesco.pe.evil.test/a.jpg',
    ]) {
      expect(telegramAvatarUrl(`<img class="tgme_page_photo_image" src="${url}">`)).toBeUndefined();
    }
  });
  it('проверяет содержимое картинки вместо расширения адреса', () => {
    expect(avatarExtension(Buffer.from('<html>error</html>'))).toBeUndefined();
    expect(avatarExtension(Buffer.from([255, 216, 255]))).toBe('jpg');
    expect(avatarExtension(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe('png');
    expect(avatarExtension(Buffer.from('RIFF0000WEBP'))).toBe('webp');
  });
  it('не позволяет манифесту читать файл вне каталога', () => {
    expect(
      avatarManifestSchema.safeParse({
        entries: [
          {
            externalRef: 'sadovod:shop',
            name: 'Магазин',
            source: 'https://t.me/shop',
            file: '../secret.jpg',
            sha256: 'a'.repeat(64),
          },
        ],
        missing: [],
      }).success,
    ).toBe(false);
  });
});
