// Документы на лендинге (PLAN §8.3 п. 1, этап 5.7): оферта и политика ПД живут на `<APP_DOMAIN>`,
// Mini App — на `app.<APP_DOMAIN>` (один origin приложения), как ссылки в сообщениях бота.

export type LegalPage = 'offer' | 'privacy';

export function legalUrl(
  page: LegalPage,
  location: Pick<Location, 'protocol' | 'host'> = window.location,
): string {
  return `${location.protocol}//${location.host.replace(/^app\./, '')}/${page}`;
}
