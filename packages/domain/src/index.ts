// Доменная логика (PLAN §16) без знания о платформе (PLAN §4.1): ни Telegram, ни ЮKassa,
// ни БД здесь не импортируются. Подробности — README.md.
export {
  type Access,
  type AccessSources,
  type AccessState,
  accessUntil,
  daysLeft,
  hasAccess,
  resolveAccess,
  type SubscriptionAccessSource,
  type SubscriptionStatus,
  trialEndsAt,
} from './access.ts';
export {
  CONTACT_TYPES,
  CONTACT_VALUE_MAX_LENGTH,
  type ContactInvalidReason,
  type ContactType,
  type ContactValidation,
  findContactsInText,
  normalizeCatalogName,
  normalizePhoneDigits,
  type TextContactKind,
  type TextContactMatch,
  validateContact,
} from './contacts.ts';
export {
  DISCOUNT_RED_THRESHOLD_PERCENT,
  discountPercent,
  discountTone,
  KOPECKS_PER_RUB,
  kopecksToKzt,
  kztPerRubFromCbr,
  kztPerRubWithMarkup,
} from './money.ts';
