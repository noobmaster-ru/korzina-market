// Модуль платформы (PLAN §4.1, §5.2): единственное место, где вызывается tma.js.
// Компоненты и остальной код работают только с этим API — так под MAX подменяется
// одна реализация, а не всё приложение.
// Dev-мок окружения — отдельно (./dev-env.ts), подключается из main.tsx только в dev.
export { CONTACT_TYPES, type ContactType, openContact } from './contacts.ts';
export {
  launchPlatform,
  type MountPlatformOptions,
  mountPlatform,
  type PlatformInfo,
} from './init.ts';
export { getRawInitData, openLink, openTelegramLink } from './links.ts';
export { type InvoiceResult, onAppResume, openInvoice } from './payments.ts';
export { isLowEndDevice, markDevicePerformance } from './performance.ts';
