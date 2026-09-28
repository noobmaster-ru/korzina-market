import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TAB_SCREEN_ATTR, TabScreen } from '../src/screens/_layout/index.ts';

afterEach(cleanup);

describe('TabScreen', () => {
  it('корень — свой скролл таба с атрибутом, без отскока (§5.1); ref и className пробрасываются', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <TabScreen ref={ref} className="extra" data-testid="screen">
        <p>контент</p>
      </TabScreen>,
    );
    const root = screen.getByTestId('screen');
    expect(ref.current).toBe(root);
    expect(root.hasAttribute(TAB_SCREEN_ATTR)).toBe(true);
    expect(root.className).toContain('overflow-y-auto');
    expect(root.className).toContain('overscroll-y-none');
    expect(root.className).toContain('extra');
  });

  it('фон gradient-page и отступ 106 — на контенте (прокручиваются вместе с ним)', () => {
    render(
      <TabScreen data-testid="screen">
        <p>контент</p>
      </TabScreen>,
    );
    const content = screen.getByTestId('screen').firstElementChild;
    expect(content?.className).toContain('bg-page');
    expect(content?.className).toContain('pb-106');
    expect(content?.textContent).toBe('контент');
  });

  it('header уезжает, pinned — sticky в слое z-sticky, до контента', () => {
    render(
      <TabScreen header={<div>лого</div>} pinned={<div>поиск</div>}>
        <p>контент</p>
      </TabScreen>,
    );
    const pinned = screen.getByText('поиск').parentElement;
    expect(pinned?.className).toContain('sticky');
    expect(pinned?.className).toContain('z-sticky');
    expect(screen.getByText('лого').parentElement?.className).not.toContain('sticky');
    const order = [...(pinned?.parentElement?.children ?? [])].map((el) => el.textContent);
    expect(order).toEqual(['лого', 'поиск', 'контент']);
  });

  it('без pinned обёртки sticky нет', () => {
    const { container } = render(
      <TabScreen>
        <p>контент</p>
      </TabScreen>,
    );
    expect(container.querySelector('.sticky')).toBeNull();
  });
});
