import { afterEach, expect, it, vi } from 'vitest';
import { STATE_TEXTS } from '../src/texts.ts';
import { renderApp, unmountAll } from './render-app.tsx';

// Упавший экран не роняет каркас: на его месте — текст ошибки, нав-бар и другие табы работают.

vi.mock('../src/screens/catalog/CatalogPage.tsx', () => ({
  CatalogPage: () => {
    throw new Error('экран упал');
  },
}));

afterEach(unmountAll);

it('сбой экрана — текст ошибки на его месте, нав-бар на месте', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const app = await renderApp('/catalog');
  await vi.waitFor(() => expect(app.pane('catalog')?.textContent).toContain(STATE_TEXTS.loadError));
  expect(app.container.querySelector('nav')).not.toBeNull();
});
