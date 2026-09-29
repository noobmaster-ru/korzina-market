import { z } from 'zod';
import { YOOKASSA_API_URL } from './client.ts';
import { DEFAULT_RECEIPT_SETTINGS, type ReceiptSettings } from './receipt.ts';

// Настройки ЮKassa из окружения — общие для api и worker (PLAN §8.3, §13.1). Не задан
// YOOKASSA_SHOP_ID — оплата картой выключена (dev без ключей); задан — нужны секретный ключ и
// адрес возврата. Ключи — только через sops (infra/secrets), в репозитории — `.env.example`.

export interface YooKassaConfig {
  readonly shopId: string;
  readonly secretKey: string;
  readonly apiUrl: string;
  /** `confirmation.return_url`: куда ЮKassa вернёт после оплаты — чат с ботом (§8.3 п. 2). */
  readonly returnUrl: string;
  readonly receipt: ReceiptSettings;
}

type Env = Readonly<Record<string, string | undefined>>;

const blankToUndefined = (value: unknown) => (value === '' ? undefined : value);

const envSchema = z.object({
  YOOKASSA_SHOP_ID: z.preprocess(blankToUndefined, z.string().regex(/^\d+$/).optional()),
  YOOKASSA_SECRET_KEY: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^(live|test)_[\w-]+$/, 'ожидается ключ вида live_… или test_…')
      .optional(),
  ),
  YOOKASSA_API_URL: z.preprocess(blankToUndefined, z.url({ protocol: /^https?$/ }).optional()),
  YOOKASSA_RETURN_URL: z.preprocess(blankToUndefined, z.url({ protocol: /^https$/ }).optional()),
  YOOKASSA_VAT_CODE: z.preprocess(
    blankToUndefined,
    z.coerce.number().int().min(1).max(12).default(DEFAULT_RECEIPT_SETTINGS.vatCode),
  ),
  YOOKASSA_PAYMENT_SUBJECT: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^[a-z_]+$/)
      .default(DEFAULT_RECEIPT_SETTINGS.paymentSubject),
  ),
  YOOKASSA_PAYMENT_MODE: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^[a-z_]+$/)
      .default(DEFAULT_RECEIPT_SETTINGS.paymentMode),
  ),
});

/**
 * Разбор окружения; `null` — ЮKassa не настроена. Ошибка — без значений переменных: ключ
 * магазина не должен попасть в stderr и Loki.
 */
export function yookassaConfigFromEnv(env: Env): YooKassaConfig | null {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Некорректные настройки ЮKassa:\n${z.prettifyError(parsed.error)}`);
  }
  const data = parsed.data;
  if (data.YOOKASSA_SHOP_ID === undefined) return null;
  const missing = [
    ...(data.YOOKASSA_SECRET_KEY === undefined ? ['YOOKASSA_SECRET_KEY'] : []),
    ...(data.YOOKASSA_RETURN_URL === undefined ? ['YOOKASSA_RETURN_URL'] : []),
  ];
  if (missing.length > 0) {
    throw new Error(`Задан YOOKASSA_SHOP_ID, но не заданы: ${missing.join(', ')}`);
  }
  return {
    shopId: data.YOOKASSA_SHOP_ID,
    secretKey: data.YOOKASSA_SECRET_KEY ?? '',
    apiUrl: data.YOOKASSA_API_URL ?? YOOKASSA_API_URL,
    returnUrl: data.YOOKASSA_RETURN_URL ?? '',
    receipt: {
      vatCode: data.YOOKASSA_VAT_CODE,
      paymentSubject: data.YOOKASSA_PAYMENT_SUBJECT,
      paymentMode: data.YOOKASSA_PAYMENT_MODE,
    },
  };
}
