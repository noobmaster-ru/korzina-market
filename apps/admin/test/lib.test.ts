import { uploadSignBodySchema } from '@tema/contracts';
import { describe, expect, it, vi } from 'vitest';
import { pluralizeRu } from '../src/components/uppy-locale.ts';
import { installCspShims, readCspNonce } from '../src/csp.ts';
import { RU_DICTIONARY, translate } from '../src/i18n.ts';
import { contactWarningText, formatDateTime } from '../src/lib/labels.ts';
import { formatRub, kopecksToRub, rubInputProps, rubToKopecks } from '../src/lib/money.ts';
import { proposedObjectKey, toSignBody } from '../src/lib/uppy-sign.ts';

describe('деньги: рубли в форме, копейки в API', () => {
  it('рубли → копейки без двоичной погрешности', () => {
    expect(rubToKopecks(499)).toBe(49_900);
    expect(rubToKopecks(0.29)).toBe(29);
    expect(rubToKopecks(1234.56)).toBe(123_456);
    expect(rubToKopecks('10,5')).toBe(1050);
    expect(rubToKopecks(null)).toBeNull();
    expect(rubToKopecks('')).toBeNull();
    expect(rubToKopecks('abc')).toBeNull();
  });

  it('копейки → рубли и форматирование', () => {
    expect(kopecksToRub(49_900)).toBe(499);
    expect(kopecksToRub(null)).toBeNull();
    expect(formatRub(49_900).replace(/\s/g, ' ')).toBe('499 ₽');
    expect(formatRub(149_990).replace(/\s/g, ' ')).toBe('1 499,9 ₽');
    expect(formatRub(null)).toBe('—');
  });

  it('Form.Item хранит копейки, показывает рубли', () => {
    expect(rubInputProps.getValueProps(59_900)).toEqual({ value: 599 });
    expect(rubInputProps.normalize(599.99)).toBe(59_999);
    expect(rubInputProps.normalize(null)).toBeNull();
  });
});

describe('подпись запросов Uppy → operation admin API', () => {
  const key = 'uploads/0192f2a4-0000-7000-8000-000000000001.jpg';
  const cases: [Parameters<typeof toSignBody>[0], unknown][] = [
    [
      { method: 'PUT', key: 'upload.jpg' },
      { operation: 'put_object', key: 'upload.jpg' },
    ],
    [
      { method: 'POST', key: 'upload.png' },
      { operation: 'create_multipart', key: 'upload.png' },
    ],
    [
      { method: 'PUT', key, uploadId: 'u1', partNumber: 3 },
      { operation: 'upload_part', key, upload_id: 'u1', part_number: 3 },
    ],
    [
      { method: 'POST', key, uploadId: 'u1' },
      { operation: 'complete_multipart', key, upload_id: 'u1' },
    ],
    [
      { method: 'DELETE', key, uploadId: 'u1' },
      { operation: 'abort_multipart', key, upload_id: 'u1' },
    ],
    [
      { method: 'GET', key, uploadId: 'u1' },
      { operation: 'list_parts', key, upload_id: 'u1' },
    ],
  ];

  it.each(cases)('%o', (request, expected) => {
    const body = toSignBody(request);
    expect(body).toEqual(expected);
    expect(uploadSignBodySchema.safeParse(body).success).toBe(true);
  });

  it('удаление объекта и PUT части без номера не подписываются', () => {
    expect(() => toSignBody({ method: 'DELETE', key })).toThrow();
    expect(() => toSignBody({ method: 'GET', key })).toThrow();
    expect(() => toSignBody({ method: 'PUT', key, uploadId: 'u1' })).toThrow(/partNumber/);
  });

  it('предлагаемый ключ — без имени файла, только расширение', () => {
    expect(proposedObjectKey({ name: 'Мой товар.JPEG', type: 'image/jpeg' })).toBe('upload.jpg');
    expect(proposedObjectKey({ name: 'photo.webp', type: '' })).toBe('upload.webp');
    expect(proposedObjectKey({ name: 'photo.HEIC' })).toBe('upload.heic');
    expect(proposedObjectKey({ name: 'без расширения' })).toBe('upload.bin');
  });
});

describe('CSP nonce стилей', () => {
  function withMeta(content: string): Document {
    const doc = document.implementation.createHTMLDocument('t');
    const meta = doc.createElement('meta');
    meta.setAttribute('name', 'csp-nonce');
    meta.setAttribute('content', content);
    doc.head.append(meta);
    return doc;
  }

  it('nonce от Caddy читается, шаблон в dev — нет', () => {
    expect(readCspNonce(withMeta('0f8c3a52-6e1b-4f0e-9a51-5b7c2d9e4a10'))).toBe(
      '0f8c3a52-6e1b-4f0e-9a51-5b7c2d9e4a10',
    );
    expect(readCspNonce(withMeta('{{placeholder `http.request.uuid`}}'))).toBeUndefined();
    expect(readCspNonce(withMeta(''))).toBeUndefined();
    expect(readCspNonce(document.implementation.createHTMLDocument('t'))).toBeUndefined();
  });

  it('каждый <style>, созданный скриптом, получает nonce; другие элементы — нет', () => {
    const doc = document.implementation.createHTMLDocument('t');
    installCspShims(doc, 'nonce-value-1234567890');
    installCspShims(doc, 'другой — повторная установка игнорируется');
    expect(doc.createElement('style').getAttribute('nonce')).toBe('nonce-value-1234567890');
    expect(doc.createElement('STYLE').getAttribute('nonce')).toBe('nonce-value-1234567890');
    expect(doc.createElement('div').hasAttribute('nonce')).toBe(false);
    expect(doc.createElement('script').hasAttribute('nonce')).toBe(false);
  });

  it('setAttribute("style") из скрипта идёт через CSSOM; прочие атрибуты — как обычно', () => {
    installCspShims(document, 'nonce-value-1234567890');
    const cssText = vi.spyOn(CSSStyleDeclaration.prototype, 'cssText', 'set');
    const element = document.createElement('textarea');
    element.setAttribute('style', 'height: 0px; visibility: hidden');
    expect(cssText).toHaveBeenCalledWith('height: 0px; visibility: hidden');
    expect(element.style.visibility).toBe('hidden');
    element.setAttribute('aria-hidden', 'true');
    expect(element.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('интерфейс по-русски', () => {
  it('словарь Refine: строковый второй аргумент — текст по умолчанию', () => {
    expect(translate('buttons.save', 'Save')).toBe('Сохранить');
    expect(translate('buttons.unknown', 'Fallback')).toBe('Fallback');
    expect(translate('buttons.unknown')).toBe('buttons.unknown');
    expect(translate('notifications.createSuccess', { resource: 'Товар' }, 'x')).toBe(
      'Создано: Товар',
    );
    expect(translate('missing', { n: 2 }, 'Всего {{n}}')).toBe('Всего 2');
    expect(RU_DICTIONARY['products.titles.list']).toBe('Товары');
    expect(RU_DICTIONARY['suppliers.suppliers']).toBe('Поставщик');
  });

  it('ошибка удаления — без английского имени ресурса (useDelete его не переводит)', () => {
    // @refinedev/core 5 useDelete: `translate('notifications.deleteError', { resource: 'category', statusCode })`.
    expect(
      translate('notifications.deleteError', { resource: 'category', statusCode: 409 }, 'x'),
    ).toBe('Не удалось удалить (HTTP 409)');
  });

  it('плюрализация Uppy: файл / файла / файлов', () => {
    expect([1, 2, 5, 11, 12, 21, 22, 25, 101, 111].map(pluralizeRu)).toEqual([
      0, 1, 2, 2, 2, 0, 1, 2, 0, 2,
    ]);
  });

  it('даты — по Москве', () => {
    expect(formatDateTime('2026-09-27T21:30:00.000Z')).toBe('28.09.2026, 00:30');
    expect(formatDateTime(null)).toBe('—');
  });

  it('предупреждение о контакте в тексте товара', () => {
    expect(contactWarningText({ field: 'description', kind: 'phone', match: '+7 999' })).toBe(
      'телефон в описании: +7 999',
    );
  });
});
