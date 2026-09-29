// Класс производительности устройства (PLAN §5.3, этап 3.9). Telegram для Android пишет его в
// конец user agent: `Telegram-Android/11.2.3 (Samsung SM-A546B; Android 14; SDK 34; LOW)`,
// класс — LOW, AVERAGE или HIGH. На iOS и остальных клиентах класса нет.

const LOW_END_RE = /\bTelegram-Android\/\S+ \([^)]*;\s*LOW\)/;

/** Слабый Android: Telegram отнёс устройство к классу LOW. */
export function isLowEndDevice(userAgent: string): boolean {
  return LOW_END_RE.test(userAgent);
}

/**
 * На слабых Android — `data-perf="low"` на `<html>`: по нему CSS снимает свечения и размытие
 * подложки шторки (правила — в @tema/ui-tokens, theme.css). Вызывать до первого рендера.
 */
export function markDevicePerformance(
  root: HTMLElement = document.documentElement,
  userAgent: string = navigator.userAgent,
): void {
  if (isLowEndDevice(userAgent)) {
    root.dataset.perf = 'low';
  }
}
