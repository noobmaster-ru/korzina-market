// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProfileCard, ProfileHeading } from '../src/cards/ProfileCard.tsx';

afterEach(cleanup);

describe('ProfileCard', () => {
  it('имя, чипы платформы и @username; фото декоративное (alt пустой)', () => {
    const { container } = render(
      <ProfileCard
        name="Kirill Kozlov"
        avatarSrc="/avatar.webp"
        platformLabel="Telegram"
        username="@noobmaster_rus"
      />,
    );
    const name = screen.getByText('Kirill Kozlov');
    expect(name.className).toContain('type-title-xl');
    expect(name.className).toContain('truncate');
    expect(
      screen.getByText('Telegram').closest('[data-variant]')?.getAttribute('data-variant'),
    ).toBe('tg');
    expect(
      screen.getByText('@noobmaster_rus').closest('[data-variant]')?.getAttribute('data-variant'),
    ).toBe('neutral');
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/avatar.webp');
    expect(img?.getAttribute('alt')).toBe('');
    // Бокс 60 со скруглением — у обёртки фото.
    expect(img?.parentElement?.className).toContain('size-60');
    expect(img?.parentElement?.className).toContain('rounded-20');
  });

  it('фото из приложения — <picture>: AVIF, затем WebP, сразу (первый экран)', () => {
    const { container } = render(
      <ProfileCard
        name="Kirill Kozlov"
        avatarSrc={{
          src: '/img/a.webp',
          srcSet: '/img/a.webp 2x, /img/a3.webp 3x',
          sources: [{ type: 'image/avif', srcSet: '/img/a.avif 2x, /img/a3.avif 3x' }],
        }}
        platformLabel="Telegram"
      />,
    );
    const picture = container.querySelector('picture');
    expect(picture?.querySelector('source')?.getAttribute('type')).toBe('image/avif');
    expect(picture?.querySelector('img')?.getAttribute('loading')).toBe('eager');
    expect(picture?.parentElement?.className).toContain('size-60');
  });

  it('без фото — заглушка, скрытая от скринридера; без username — только чип платформы', () => {
    const { container } = render(<ProfileCard name="Анна" platformLabel="Telegram" />);
    expect(container.querySelector('img')).toBeNull();
    const placeholder = container.querySelector('[data-variant="placeholder"]');
    expect(placeholder?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('[data-variant="neutral"]')).toHaveLength(0);
  });

  it('загрузка: та же карточка, aria-busy, скелетоны фото, строки имени и чипов', () => {
    const ref = createRef<HTMLElement>();
    const { container } = render(<ProfileCard loading ref={ref} className="mt-10" />);
    const card = container.firstElementChild as HTMLElement;
    expect(ref.current).toBe(card);
    expect(card.tagName).toBe('SECTION');
    expect(card.getAttribute('aria-busy')).toBe('true');
    for (const cls of ['h-94', 'rounded-24', 'bg-surface-tint', 'shadow-card', 'mt-10']) {
      expect(card.className).toContain(cls);
    }
    expect(container.querySelector('img')).toBeNull();
    expect(
      container.querySelectorAll('[data-variant="tg"], [data-variant="neutral"]'),
    ).toHaveLength(0);
    // Фото и два чипа — Skeleton, имя — та же строка `title-xl` с `trim-cap` и шиммером.
    const skeletons = container.querySelectorAll('[data-variant="loading"]');
    expect(skeletons).toHaveLength(3);
    expect(skeletons[0]?.className).toContain('size-60');
    expect(skeletons[0]?.className).toContain('rounded-20');
    expect(skeletons[1]?.className).toContain('h-26');
    const nameLine = container.querySelector('p');
    expect(nameLine?.getAttribute('aria-hidden')).toBe('true');
    for (const cls of ['type-title-xl', 'trim-cap', 'skeleton']) {
      expect(nameLine?.className).toContain(cls);
    }
  });

  it('с данными — aria-busy нет', () => {
    const { container } = render(<ProfileCard name="Kirill" platformLabel="Telegram" />);
    expect((container.firstElementChild as HTMLElement).hasAttribute('aria-busy')).toBe(false);
  });

  it('карточка h 94 на токенах: surface-tint, r 24, shadow-card; ref и className', () => {
    const ref = createRef<HTMLElement>();
    render(
      <ProfileCard
        name="Kirill"
        platformLabel="Telegram"
        ref={ref}
        className="mt-10"
        aria-label="Профиль пользователя"
      />,
    );
    const card = screen.getByLabelText('Профиль пользователя');
    expect(ref.current).toBe(card);
    expect(card.tagName).toBe('SECTION');
    for (const cls of ['h-94', 'rounded-24', 'bg-surface-tint', 'shadow-card', 'mt-10']) {
      expect(card.className).toContain(cls);
    }
  });
});

describe('ProfileHeading', () => {
  it('заголовок экрана — h1, надзаголовок над ним; оба обрезаны до cap', () => {
    render(<ProfileHeading overline="Личный кабинет" title="Профиль" className="px-18" />);
    const title = screen.getByRole('heading', { level: 1, name: 'Профиль' });
    expect(title.className).toContain('type-display');
    expect(title.className).toContain('trim-cap');
    const overline = screen.getByText('Личный кабинет');
    expect(overline.className).toContain('type-overline');
    expect(overline.className).toContain('text-text-muted-2');
    expect(title.closest('header')?.className).toContain('px-18');
  });
});
