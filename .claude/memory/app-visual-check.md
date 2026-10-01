---
name: app-visual-check
description: "Как посмотреть экран Mini App в браузере на данных, похожих на эталон, и почему на скриншоте бывает «второй нав-бар»"
metadata:
  node_type: memory
  type: project
  originSessionId: 1c0e444e-07b8-45f8-bf73-f6a8e06409b0
  modified: 2026-09-28T07:47:33.410Z
---

Для сравнения экрана приложения с эталоном `baza_competitor` нужны три вещи.
- Dev-сервер: `vite --port 5173` в `apps/miniapp` с `VITE_DEV_INIT_DATA` в виде любой строки initData с полями `user`, `auth_date`, `signature`, `hash`. Мок Telegram разбирает её сам, подпись не проверяется.
- Playwright на установленном Chrome, 390×719 @3x.
- `page.route` на `/api/v1/**` с ответами в форме контрактов, образец — `apps/miniapp/e2e/mock-api.ts`. Картинки `/img/*` отдаём файлами из `packages/ui/visual/fixtures` (их генерирует `pnpm --filter @tema/ui fixtures`, в git их нет).

**Подвох:** часть фикстур вырезана из эталонов вместе с оверлеями конкурента. Например, в `tile-*-home.png` и `product-search-*.webp` впечатан кусок его нав-бара. На скриншоте приложения это выглядит как «второй нав-бар» над настоящим. Это не баг вёрстки: на стенде оверлеи стирает `erasedFixtureUrls`.

**Why:** 28.09.2026 из-за этого пришлось отлаживать несуществующий баг. Пиксельную сверку всё равно делает стенд (`visual:compare`), браузер нужен, чтобы посмотреть экран целиком.

**How to apply:** для глазной проверки экранов этапа 3 бери E2E-мок. Помни, что фикстуры не чистые. Тулчейн — [[local-toolchain]].
