import type { Insertable, Selectable, Updateable } from 'kysely';
import type {
  AdminUsers,
  AppSettings,
  AuditLog,
  BotAssets,
  BotTexts,
  Categories,
  Consents,
  ContactReveals,
  FaqItems,
  FxRates,
  LegalDocuments,
  PaymentMethods,
  Payments,
  Plans,
  ProductImages,
  Products,
  Refunds,
  Subscriptions,
  SupplierContacts,
  Suppliers,
  Tiles,
  UserIdentities,
  Users,
  WebhookEvents,
} from './generated/db.ts';

// Строки таблиц для кода приложений; сами интерфейсы таблиц — в src/generated/db.ts.
export type User = Selectable<Users>;
export type NewUser = Insertable<Users>;
export type UserUpdate = Updateable<Users>;

export type UserIdentity = Selectable<UserIdentities>;
export type NewUserIdentity = Insertable<UserIdentities>;
export type UserIdentityUpdate = Updateable<UserIdentities>;

// ─── Этап 1: каталог (PLAN §9) ────────────────────────────────────────────
export type Category = Selectable<Categories>;
export type NewCategory = Insertable<Categories>;
export type CategoryUpdate = Updateable<Categories>;

export type Tile = Selectable<Tiles>;
export type NewTile = Insertable<Tiles>;
export type TileUpdate = Updateable<Tiles>;

export type Supplier = Selectable<Suppliers>;
export type NewSupplier = Insertable<Suppliers>;
export type SupplierUpdate = Updateable<Suppliers>;

export type SupplierContact = Selectable<SupplierContacts>;
export type NewSupplierContact = Insertable<SupplierContacts>;

export type Product = Selectable<Products>;
export type NewProduct = Insertable<Products>;
export type ProductUpdate = Updateable<Products>;

export type ProductImage = Selectable<ProductImages>;
export type NewProductImage = Insertable<ProductImages>;
export type ProductImageUpdate = Updateable<ProductImages>;

export type FaqItem = Selectable<FaqItems>;
export type NewFaqItem = Insertable<FaqItems>;
export type FaqItemUpdate = Updateable<FaqItems>;

export type ContactReveal = Selectable<ContactReveals>;

// ─── Этап 1: настройки, тариф, курс, админка ──────────────────────────────
export type Plan = Selectable<Plans>;
export type PlanUpdate = Updateable<Plans>;

export type Settings = Selectable<AppSettings>;
export type SettingsUpdate = Updateable<AppSettings>;

export type FxRate = Selectable<FxRates>;
export type NewFxRate = Insertable<FxRates>;

export type AdminUser = Selectable<AdminUsers>;
export type NewAdminUser = Insertable<AdminUsers>;
export type AdminUserUpdate = Updateable<AdminUsers>;

export type AuditLogEntry = Selectable<AuditLog>;
export type NewAuditLogEntry = Insertable<AuditLog>;

// ─── Этап 4: бот (PLAN §7, §9) ─────────────────────────────────────────────
export type BotText = Selectable<BotTexts>;
export type BotAsset = Selectable<BotAssets>;

// ─── Этап 5: подписки и платежи (PLAN §8, §9) ──────────────────────────────
export type Subscription = Selectable<Subscriptions>;
export type NewSubscription = Insertable<Subscriptions>;
export type SubscriptionUpdate = Updateable<Subscriptions>;

export type Payment = Selectable<Payments>;
export type NewPayment = Insertable<Payments>;
export type PaymentUpdate = Updateable<Payments>;

export type PaymentMethod = Selectable<PaymentMethods>;
export type NewPaymentMethod = Insertable<PaymentMethods>;

export type Refund = Selectable<Refunds>;
export type NewRefund = Insertable<Refunds>;

export type LegalDocument = Selectable<LegalDocuments>;
export type Consent = Selectable<Consents>;
export type NewConsent = Insertable<Consents>;
export type WebhookEvent = Selectable<WebhookEvents>;
export type NewWebhookEvent = Insertable<WebhookEvents>;
