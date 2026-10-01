---
name: perf-measurement
description: "Как мерить производительность Mini App (этап 3.9, 29.09.2026): size-limit по манифесту Vite, разбивка по source maps, Lighthouse с применённым троттлингом и калибровкой CPU, ловушки Lantern и tma.js вне Telegram"
metadata:
  node_type: memory
  type: reference
  originSessionId: d86c3dce-19af-44db-810c-fb5b88dcee41
  modified: 2026-09-29T20:22:12.347Z
---

- **Размер:** `pnpm build && pnpm size`. Старт = вход + чанки маршрута `/home` + статические импорты рекурсивно; маршрут = его замыкание минус старт. Сумма gzip level 9 по файлам меньше отчёта Vite (147,1 против 148,3 до 3.9) — бюджет меряет size-limit. Разбивка по пакетам: `vite build --sourcemap --outDir <scratchpad>` и скрипт на `@jridgewell/trace-mapping` (байты между сегментами → источник, gz пропорционально).
- **Эксперименты со сборкой без правки конфига:** свой конфиг в scratchpad с `mergeConfig` и `pnpm exec vite build --configLoader native --config <файл>`; `vite` импортировать абсолютным путём (`.../node_modules/.pnpm/vite@…/dist/node/index.js`), иначе ERR_MODULE_NOT_FOUND. Скрипты, которым нужны пакеты репозитория (lighthouse, chrome-launcher), класть внутрь репозитория (например, `apps/miniapp/.lighthouse/`, в .gitignore) — из scratchpad они не резолвятся.
- **Rolldown:** `experimental.chunkOptimization.mergeCommonChunks` сам общие чанки во вход не сливает; работает группа `codeSplitting.groups: [{ name: 'app', tags: ['$initial'] }]` (сливается во вход). `entriesAware`-слияние мелких чанков маршрутов даёт им чужой код (шторки 35,4, профиль +3,8) — не брать.
- **Lighthouse вне Telegram:** tma.js `init()` без транспорта бросает UnknownEnvError → приложение стартует без bootstrap. `measure-server.ts` вставляет в HTML `window.TelegramWebviewProxy={postEvent(){}}`; launch params — во фрагменте URL.
- **Lantern (throttlingMethod simulate) врёт для этого приложения:** считает запросы, закончившиеся до наблюдаемого FCP, блокирующими (локально JS приходит за 20 мс → FCP 2,5 с); модульный скрипт (High) и preload CSS (VeryHigh) — «render-blocking»; DNS = 2 RTT (пол FCP при RTT 250 — 1,0 с); ранний bootstrap штрафует (+250 мс вместо −880). Поэтому — применённый троттлинг (devtools): latency = RTT × 3,75, полоса × 0,9, как у Lighthouse.
- **CPU ×4 зависит от машины:** Apple M4 — `benchmarkIndex` ≈ 4100 (×4 = флагман). Раннер калибрует: множитель = индекс / 500 (×4 от ПК с индексом 2000). На M4 — ×8,2.
- **Раннер CI (GitHub, ubuntu-24.04, 2 vCPU):** `benchmarkIndex` 3307 → ×6,6. Калибровка недооценивает раннер: там FCP 0,76, LCP 2,0 / 1,49, TBT 223 (на M4 — 0,72 / 1,76 / 1,38, TBT 53). Отсюда решение 29.09.2026: bootstrap в замере — 50 мс, прогонов 5 ([[stage-3-progress]]).
- **Повторный LCP на CI — на границе бюджета:** 29.09.2026 вечером CI run 36617733582 (коммиты без правок Mini App) упал на Lighthouse: LCP повторного старта 1507 мс / бюджет 1500 (1513, 1507, 1504, 1518, 1493), раннер с индексом 2372 → CPU ×4,7; остальное в норме (FCP 768, LCP холодный 2085, TBT 286). Из-за этого пропущены сборка образов и деплой staging. Флак: разброс раннеров ±20 мс при бюджете в 7 мс от медианы. Попытка 3 того же прогона: индекс 3115 → ×6,2, повторный LCP 1477 (1475, 1477, 1472, 1515, 1501) — прошло: чем быстрее раннер, тем больше калибровка его «замедляет», но разброс по раннерам остаётся ±25 мс у границы. Лечится перезапуском упавшего job (`gh run rerun <id> --failed`, деплой идёт следом) — только с согласия пользователя; менять бюджет или делать Lighthouse неблокирующим для деплоя — решение пользователя (PLAN §5.3). **Решение 29.09.2026: бюджет повторного LCP — 1600 мс** (коммит 9f50494); Lighthouse по-прежнему блокирует деплой.
- **Итог 29.09.2026 (4G + VPN, CPU откалиброван):** FCP 0,72 с, LCP 1,76 / 1,38 с, CLS 0, TBT 53. На мобильном профиле Lighthouse (1,6 Мбит/с, RTT 250) — FCP 1,02, LCP 2,91 / 1,96 (не про бюджеты, решение заказчика). Без раннего bootstrap холодный LCP был 3,78 на мобильном профиле.

**Why:** на выяснение этих ловушек ушло несколько часов 29.09.2026; цифры Lantern выглядели правдоподобно, но были артефактом.

**How to apply:** менять бюджеты или стратегию чанков — сначала `pnpm size`; спорные цифры Lighthouse — смотреть наблюдаемые метрики (`audits.metrics.details.items[0].observed*`) и `network-requests`. Ход этапа — [[stage-3-progress]].
