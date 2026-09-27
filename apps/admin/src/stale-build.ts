// Устаревшая сборка после деплоя. Вкладка со старым index.html запрашивает ленивые чанки
// прошлого релиза (разделы, Uppy), а их в образе Caddy уже нет. У Mini App ассеты прошлых
// релизов хранятся в томе (infra/docker/caddy/entrypoint.sh), у админки — нет. Vite сообщает
// о такой ошибке событием `vite:preloadError`. Страницу перезагружаем, чтобы получить новый
// index.html (он отдаётся с `no-cache`).
//
// Защита от цикла: не чаще раза в RELOAD_INTERVAL_MS, отметка хранится в sessionStorage. Если
// чанк не грузится и после перезагрузки (сеть, битый релиз) или хранилище недоступно, ошибка
// идёт дальше как обычно.

export const STALE_BUILD_RELOAD_KEY = 'tema.admin.staleBuildReloadAt';
export const RELOAD_INTERVAL_MS = 60_000;

export interface StaleBuildWindow {
  addEventListener(type: 'vite:preloadError', listener: (event: Event) => void): void;
  readonly sessionStorage: Pick<Storage, 'getItem' | 'setItem'>;
  readonly location: Pick<Location, 'reload'>;
}

/** Решение по одной ошибке: `true` — страница перезагружается. */
export function reloadForStaleBuild(win: StaleBuildWindow, now: number): boolean {
  let last: number;
  try {
    last = Number(win.sessionStorage.getItem(STALE_BUILD_RELOAD_KEY) ?? 0);
    // Отметку не сохранить — не перезагружаем: иначе при сломанном чанке будет цикл.
    if (Number.isFinite(last) && now - last >= 0 && now - last < RELOAD_INTERVAL_MS) {
      return false;
    }
    win.sessionStorage.setItem(STALE_BUILD_RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  win.location.reload();
  return true;
}

export function installStaleBuildReload(
  win: StaleBuildWindow = window,
  clock: () => number = Date.now,
): void {
  win.addEventListener('vite:preloadError', () => {
    reloadForStaleBuild(win, clock());
  });
}
