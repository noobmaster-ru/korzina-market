import { expect, test } from '@playwright/test';
import { BLOUSES, LIST, mockApi, WOMEN } from './mock-api.ts';

// «Профиль» и FAQ (этап 3.7, PLAN §2.2): пользователь, валюта RUB / KZT и курс [9296] — цены
// каталога пересчитываются и после перезагрузки остаются в выбранной валюте (§8.5); FAQ
// [9306–9313] — несколько раскрытых пунктов, «назад» — в «Профиль».

const profilePane = '[data-tab-pane="profile"]';

const [first] = LIST;
if (!first) throw new Error('пустой список в моке');

test('профиль [9296]: пользователь и курс; KZT — цены каталога сразу в тенге и после перезагрузки', async ({
  page,
}) => {
  const calls = await mockApi(page);
  // Список каталога уже открыт в своём табе: цены в рублях. Первый товар — 5 000 ₽.
  expect(first.price).toBe(500_000);
  await page.goto(`/catalog/c/${WOMEN}/${BLOUSES}`);
  const catalogCard = page.locator('[data-tab-pane="catalog"] article').first();
  await expect(catalogCard).toContainText(/5\s000\s₽/);

  await page.getByRole('button', { name: 'Профиль', exact: true }).click();
  await expect(page).toHaveURL(/\/profile$/);
  const pane = page.locator(profilePane);
  await expect(pane.getByRole('heading', { name: 'Профиль', level: 1 })).toBeVisible();
  await expect(pane.getByText('Личный кабинет')).toBeVisible();
  await expect(pane.getByText('E2E', { exact: true })).toBeVisible();
  await expect(pane.getByText('@e2e')).toBeVisible();
  await expect(pane.getByText('Telegram', { exact: true })).toBeVisible();
  await expect(pane.getByText(/^1\s₽ = 5,94\s₸$/)).toBeVisible();

  const currency = pane.getByRole('radiogroup', { name: 'Валюта товаров' });
  await expect(currency.getByRole('radio', { name: /RUB/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await currency.getByRole('radio', { name: /KZT/ }).click();
  await expect(currency.getByRole('radio', { name: /KZT/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect.poll(() => calls).toContain('PATCH /api/v1/me/settings');

  // Тот же экран списка (таб живёт в <Activity>): цены пересчитаны по курсу из bootstrap без
  // новых запросов — 5 000 ₽ × 5,94 = 29 700 ₸ (§8.5).
  const before = calls.length;
  await page.getByRole('button', { name: 'Каталог', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}/${BLOUSES}$`));
  await expect(catalogCard).toContainText(/29\s700\s₸/);
  expect(calls.slice(before).filter((call) => !call.includes('/products?'))).toEqual([]);

  // Сохранилось на сервере: после перезагрузки bootstrap отдаёт KZT.
  await page.reload();
  await expect(page.locator('[data-tab-pane="catalog"] article').first()).toContainText(
    /29\s700\s₸/,
  );
});

test('FAQ [9306]: из профиля, все пункты закрыты, раскрываются по одному, «назад» — профиль', async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto('/profile');
  const pane = page.locator(profilePane);
  await pane.getByRole('button', { name: /FAQ/ }).click();
  await expect(page).toHaveURL(/\/profile\/faq$/);
  await expect(pane.getByRole('heading', { name: 'FAQ', level: 1 })).toBeVisible();
  await expect(pane.getByText('Короткие ответы о каталоге, поставщиках и подписке.')).toBeVisible();
  expect(calls).toContain('GET /api/v1/faq');

  const order = pane.getByRole('button', { name: 'Как оформить заказ?' });
  const delivery = pane.getByRole('button', { name: 'Почему доставка платная?' });
  // При открытии все закрыты (решение заказчика, §19 п. 49).
  await expect(order).toHaveAttribute('aria-expanded', 'false');
  await expect(delivery).toHaveAttribute('aria-expanded', 'false');
  await order.click();
  await expect(order).toHaveAttribute('aria-expanded', 'true');
  await expect(pane.getByText('Откройте пост поставщика.')).toBeVisible();
  await delivery.click();
  await expect(delivery).toHaveAttribute('aria-expanded', 'true');
  await expect(pane.getByText('Мы не занимаемся доставкой товаров.')).toBeVisible();
  await expect(order).toHaveAttribute('aria-expanded', 'true');

  await pane.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(pane.getByRole('heading', { name: 'Профиль', level: 1 })).toBeVisible();
});

test('фото профиля (§5.4) — грузится с нашего origin через /img', async ({ page }) => {
  await mockApi(page, { avatar: true });
  await page.goto('/profile');
  const photo = page.locator(`${profilePane} section picture img`);
  await expect(photo).toBeVisible();
  // Картинка загрузилась и декодируется (мок /img/* отдаёт PNG 1×1): битая — `decode()` отклонит.
  // naturalWidth не годится: он делится на плотность из srcset, и 1×1 по «3x» даёт 1/3 → 0.
  const loaded = await photo.evaluate((img: HTMLImageElement) =>
    img.decode().then(
      () => img.currentSrc.replace(location.origin, ''),
      (error: Error) => error.name,
    ),
  );
  // Кадр @3x: браузер взял источник 3x пресета `avatar`, адрес — на нашем origin.
  expect(loaded).toBe('/img/avatar@3x');
});

test('«Настройки» [9305, 9440]: «Выключить автопродление» — «Уверены, что хотите уйти?» [9441], итог [9443], экран после отмены [9444]', async ({
  page,
}) => {
  const calls = await mockApi(page, { access: 'paid' });
  await page.goto('/profile');
  const pane = page.locator(profilePane);
  await pane.getByRole('button', { name: /Настройки/ }).click();
  await expect(page).toHaveURL(/\/profile\/settings$/);
  await expect(pane.getByRole('heading', { name: 'Настройки', level: 1 })).toBeVisible();
  await expect(pane.getByText('Оплачен', { exact: true })).toBeVisible();
  await expect(pane.getByText('Включено', { exact: true })).toBeVisible();

  // «ОСТАВИТЬ ДОСТУП» закрывает шторку без запроса.
  await pane.getByRole('button', { name: 'Выключить автопродление' }).click();
  await expect(page).toHaveURL(/\/profile\/settings\?sheet=cancel$/);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Уверены, что хотите уйти?')).toBeVisible();
  await sheet.getByRole('button', { name: '👉 ОСТАВИТЬ ДОСТУП' }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/profile\/settings$/);
  expect(calls).not.toContain('POST /api/v1/billing/autorenew');

  // «Всё равно отменить» — отказ от автосписаний и итог поверх экрана в новом состоянии.
  await pane.getByRole('button', { name: 'Выключить автопродление' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Всё равно отменить' }).click();
  await expect(page).toHaveURL(/\/profile\/settings\?sheet=cancelled$/);
  const done = page.getByRole('dialog');
  await expect(done.getByRole('heading', { name: 'Автопродление отключено' })).toBeVisible();
  await expect(
    done.getByText(/^Доступ к Корзине сохранится до .+\. Новых списаний не будет\.$/),
  ).toBeVisible();
  await done.getByRole('button', { name: 'Готово' }).click();
  await expect(done).toBeHidden();
  await expect(page).toHaveURL(/\/profile\/settings$/);

  await expect(pane.getByText('Доступ активен', { exact: true })).toBeVisible();
  await expect(pane.getByText('Выключено', { exact: true })).toBeVisible();
  await expect(pane.getByText('Не запланировано', { exact: true })).toBeVisible();
  await expect(
    pane.getByText(/^Доступ сохранится до .+\. Новых списаний не будет\.$/),
  ).toBeVisible();
  await expect(pane.getByRole('button', { name: 'Выключить автопродление' })).toBeHidden();
  expect(calls).toContain('POST /api/v1/billing/autorenew');
  const paidUntil = await pane
    .getByText(/Доступ активен до/)
    .locator('..')
    .textContent();
  await pane.getByRole('button', { name: 'Включить автопродление' }).click();
  const renew = page.getByRole('dialog');
  const checkbox = renew.getByRole('checkbox');
  await expect(checkbox).not.toBeChecked();
  await expect(renew.getByRole('button', { name: 'Включить автопродление' })).toBeDisabled();
  await expect(renew.getByText(/Сейчас оплата не требуется/)).toBeVisible();
  await expect(renew.getByRole('link', { name: 'Условия автоплатежей' })).toHaveAttribute(
    'href',
    /\/offer#autopay$/,
  );
  await renew.locator('label > span[aria-hidden]').click();
  await page.screenshot({
    path: test.info().outputPath('autorenew-confirm.png'),
    animations: 'disabled',
  });
  await expect(checkbox).toBeChecked();
  await renew.getByRole('button', { name: 'Включить автопродление' }).click();
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Автопродление включено' }),
  ).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Готово' }).click();
  await expect(pane.getByText('Включено', { exact: true })).toBeVisible();
  expect(
    await pane
      .getByText(/Доступ активен до/)
      .locator('..')
      .textContent(),
  ).toBe(paidUntil);
  await expect(pane.getByRole('button', { name: 'Выключить автопродление' })).toBeVisible();
});

test('«Настройки» без доступа [9327]: «Нет активного доступа», кнопка оплаты есть, выключать нечего', async ({
  page,
}) => {
  await mockApi(page, { access: 'inactive' });
  await page.goto('/profile/settings');
  const pane = page.locator(profilePane);
  await expect(pane.getByText('Неактивен', { exact: true })).toBeVisible();
  await expect(pane.getByRole('heading', { name: 'Нет активного доступа' })).toBeVisible();
  await expect(pane.getByText('Нет активного периода')).toBeVisible();
  await expect(pane.getByRole('button', { name: 'Выключить автопродление' })).toBeHidden();
  await expect(pane.getByRole('button', { name: 'Оформить подписку' })).toBeVisible();
});
