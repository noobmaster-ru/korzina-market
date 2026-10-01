---
name: stage-3-progress
description: "ЧЕКПОИНТ (29.09.2026): этап 3 фактически закрыт — CI зелёный, заказчик проверил в боте; осталось отметить в CLAUDE.md и поправить Lighthouse в CI (решение 29.09.2026); дальше этап 4 — порядок и хвосты внутри"
metadata:
  node_type: memory
  type: project
  originSessionId: d86c3dce-19af-44db-810c-fb5b88dcee41
  modified: 2026-09-29T05:30:36.172Z
---

## ЧЕКПОИНТ — 29.09.2026

**Состояние**
- Этап 3: 3.1–3.9 отмечены `[x]` в CLAUDE.md. 3.9 закоммичен тремя коммитами и запушен 29.09.2026 (по просьбе пользователя): 5d72921 токены (тени inline, слабые Android) → b55a0ac бюджеты, скелетон, ранний bootstrap, Lighthouse, CI → 067324f RUM. `origin/main` = `origin/stage-3` = 067324f, CI-запуск 36533653750 ([[stage-branches]], [[github-ci]]).
- CI-запуск 36533653750 на 067324f **зелёный** (check 7 мин 52 с: size, E2E 38/38 за 1,5 мин, Lighthouse), staging выкачен 29.09.2026 07:06 UTC. Заказчик проверил в боте на своём устройстве: «всё открывается быстро и качественно» — и сказал переходить к этапу 4.
- **Сделать первым в следующей сессии** (отдельный коммит-исправление 3.9, коммит — по просьбе в промпте):
  - Lighthouse в CI: повторный LCP на раннере 1493 мс при бюджете 1500 (локально 1383), холодный 2,0 с, TBT 223. Решение заказчика 29.09.2026: в замере bootstrap отвечает за типичные 50 мс, а не p95 150 (`tooling/measure-server.ts`, `bootstrapDelayMs`), прогонов 5 (`tooling/lighthouse.ts`, `RUNS`); p95 сервера — отдельный бюджет §5.3. Ожидание в CI ≈ 1,39 с. Поправить PLAN §5.3 (строка LCP) и CLAUDE.md (3.9);
  - закрыть этап 3 в CLAUDE.md: «Текущий этап: 4», под «Готово, когда» — чем подтверждено (E2E, сверка 323/0, бюджеты и Lighthouse в CI, проверка заказчика в боте 29.09.2026); полная матрица §18.2 (Android LOW, Desktop, Web A/K) — перед пилотом, этап 7.

**Что сделано в 3.9 (цифры — 29.09.2026)**
- size-limit 14 (`apps/miniapp/.size-limit.ts` → `tooling/size-budgets.ts`, граф — манифест Vite `dist/.vite/manifest.json`, в образ не идёт — Dockerfile его удаляет): старт 140,9 КБ gz **одним чанком** (главная — `codeSplitGroupings: []`, группа Rolldown `codeSplitting.groups: [{ tags: ['$initial'] }]`), маршруты ≤ 14, шторки 32,0 (свой бюджет 35), web-vitals 3,3, CSS 14,4, HTML 9,7 без сжатия.
- Скелетон главной в `index.html` (свой CSS, без шиммера, поверх каркаса, `#boot`), убирает AppShell, когда экран получил данные старта, ошибку или bootstrap встал на паузу без сети (`src/shell/boot.ts`). CSS приложения — `preload` (`tooling/deferred-styles.ts`), stylesheet вставляет `loadAppStyles()` до рендера.
- Ранний bootstrap: инлайн-скрипт шага 0 шлёт `GET /api/v1/bootstrap` с initData из `#tgWebAppData`, клиент API берёт ответ (`earlyBootstrap`, один раз, при совпадении initData).
- CSS: тени в `@theme inline` (генератор ui-tokens); сужать сканирование Tailwind не стали (выигрыш 0,03 КБ).
- Слабые Android: `data-perf="low"` по UA `Telegram-Android/… LOW` (`src/platform/performance.ts`), правила снятия свечений и blur — генерируются в `theme.css`.
- Lighthouse 13.5 напрямую (`pnpm lighthouse`, `tooling/lighthouse.ts` + `tooling/measure-server.ts`), корневые devDeps — см. [[perf-measurement]].
- RUM: контракт `rum` (`POST /api/v1/rum`), `@prometheus-io/client` в API (`prom-client` помечен устаревшим в его пользу — тот же API и формат), внутренний `GET /metrics` (`tema_rum_seconds`, `tema_rum_cls`), задание Prometheus `api` (`SCRAPE_API`), клиент `src/rum.ts` (web-vitals лениво после bootstrap).
- CI: после build — `pnpm size`, E2E Mini App, `pnpm lighthouse`, артефакты при падении.

**Решения заказчика 29.09.2026** (в PLAN §5.2/§5.3 и CLAUDE.md): шторки — свой бюджет 35 КБ; скелетон — как 9294 (карточка + плитки + нав-бар); Lighthouse — профиль 4G + VPN (9 Мбит/с, RTT 70 + 100), бюджеты плана; ранний bootstrap — оставить.

**Открытые хвосты**
- persist публичных ответов Query (приём §5.3) — не сделан, [уточнить] у пользователя;
- стадию `web-build` Dockerfile (удаление `dist/.vite`) в Docker не собрать: Docker Desktop не достаёт до Docker Hub; её `RUN` проверен без Docker на копии dist — проверит CI при пуше в main;
- тест worker `health-file` («пишет сразу и затем по таймеру») однажды упал в последовательном прогоне, при повторах зелёный — гонка в тесте, не чинил;
- GitHub Pro «потом»; `.env` с `NODE_OPTIONS=--use-env-proxy` ломает node на 24.3 ([[local-toolchain]]); `infra/secrets/prod.env` не заведён.

**Why:** сессии обрываются; без чекпоинта пришлось бы восстанавливать по диффу.

**How to apply:** после /clear прочитать этот файл, [[perf-measurement]], [[github-ci]], [[local-toolchain]], [[miniapp-test-gotchas]]; `git status`, `gh run list`; закрытие этапа 3 — после устройств и CI; дальше — этап 4 (4.1 → 4.3 → 4.2 → 4.4 → 4.6 → 4.5), затем 5.
