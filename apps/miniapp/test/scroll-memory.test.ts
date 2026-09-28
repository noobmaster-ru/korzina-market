import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScrollMemoryRef, type ScrollPositions } from '../src/shell/scroll-memory.ts';

// Память прокрутки экранов (§5.1): возврат на таб и «назад» в табе.

/** Скролл-контейнер без раскладки: прокрутка упирается в высоту контента, как в браузере. */
function scroller(contentHeight: number, viewport = 700) {
  const element = document.createElement('div');
  element.append(document.createElement('div'));
  let top = 0;
  const box = { contentHeight };
  Object.defineProperty(element, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      const next = Math.min(Math.max(value, 0), Math.max(box.contentHeight - viewport, 0));
      if (next !== top) {
        top = next;
        element.dispatchEvent(new Event('scroll'));
      }
    },
  });
  return { element, box };
}

/** ResizeObserver, которому тест сам сообщает об изменении размера. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  readonly callback: () => void;
  constructor(callback: () => void) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }
  observe(target: Element) {
    this.observed.push(target);
  }
  disconnect() {
    this.disconnected = true;
  }
  fire() {
    if (!this.disconnected) this.callback();
  }
}

let store: ScrollPositions;

beforeEach(() => {
  store = new Map();
  FakeResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createScrollMemoryRef', () => {
  it('новый экран — сверху, прокрутка запоминается', () => {
    const { element } = scroller(3000);
    const cleanup = createScrollMemoryRef('k1', store)(element);
    expect(element.scrollTop).toBe(0);
    element.scrollTop = 420;
    expect(store.get('k1')).toBe(420);
    cleanup?.();
  });

  it('позиция возвращается при повторном подключении (показ скрытого таба)', () => {
    const { element } = scroller(3000);
    store.set('k1', 812);
    createScrollMemoryRef('k1', store)(element);
    expect(element.scrollTop).toBe(812);
    expect(FakeResizeObserver.instances).toHaveLength(0);
  });

  it('контент короче позиции — ждём, пока он вырастет, промежуточное не сохраняем', () => {
    const { element, box } = scroller(900);
    store.set('k1', 1500);
    createScrollMemoryRef('k1', store)(element);
    expect(element.scrollTop).toBe(200);
    expect(store.get('k1')).toBe(1500);

    const observer = FakeResizeObserver.instances[0];
    expect(observer?.observed).toEqual([element.firstElementChild]);
    box.contentHeight = 1800;
    observer?.fire();
    expect(element.scrollTop).toBe(1100);
    box.contentHeight = 3000;
    observer?.fire();
    expect(element.scrollTop).toBe(1500);
    expect(observer?.disconnected).toBe(true);
  });

  it('пользователь тронул экран — восстановление прекращается, дальше позиция его', () => {
    const { element, box } = scroller(900);
    store.set('k1', 1500);
    createScrollMemoryRef('k1', store)(element);
    element.dispatchEvent(new Event('touchstart'));
    element.scrollTop = 50;
    expect(store.get('k1')).toBe(50);
    box.contentHeight = 3000;
    FakeResizeObserver.instances[0]?.fire();
    expect(element.scrollTop).toBe(50);
  });

  it('после отцепления ref прокрутка не пишется (скрытый таб сбросил её в 0)', () => {
    const { element } = scroller(3000);
    const cleanup = createScrollMemoryRef('k1', store)(element);
    element.scrollTop = 600;
    cleanup?.();
    element.scrollTop = 0;
    expect(store.get('k1')).toBe(600);
  });

  it('ключи независимы: другой экземпляр экрана — своя позиция', () => {
    const first = scroller(3000);
    const second = scroller(3000);
    createScrollMemoryRef('k1', store)(first.element);
    createScrollMemoryRef('k2', store)(second.element);
    first.element.scrollTop = 300;
    expect(store.get('k2')).toBeUndefined();
    expect(second.element.scrollTop).toBe(0);
  });
});
