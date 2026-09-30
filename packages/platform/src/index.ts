// Интерфейсы задела под MAX (PLAN §4.1). О Telegram этот пакет не знает.
export type {
  AuthFailure,
  AuthFailureCode,
  AuthFailureReason,
  AuthSuccess,
  PlatformAuth,
  VerifyResult,
} from './auth.ts';
export {
  type ExternalId,
  PLATFORMS,
  type Platform,
  type PlatformIdentity,
  toExternalId,
} from './identity.ts';
export type {
  ChannelRights,
  EditResult,
  InlineButton,
  InlineKeyboard,
  MediaSource,
  MessengerBot,
  OutgoingMessage,
  RemoveFromChatResult,
  SendResult,
} from './messenger.ts';
export type {
  CreatedPayment,
  CreatePaymentInput,
  Money,
  PaymentKind,
  PaymentMetadata,
  PaymentProvider,
  PaymentProviderId,
  RefundInput,
  RemotePayment,
  RemotePaymentStatus,
  SavedPaymentMethod,
} from './payments.ts';
