import { type AdminRoleName, adminLoginBodySchema, adminRoleSchema } from '@tema/contracts';
import type { Database } from '@tema/db';
import { writeAudit } from '../catalog/writer-support.ts';
import { hashPassword, passwordProblem } from './password.ts';
import { generateTotpSecret, sealTotpSecret, totpUri } from './totp.ts';

// Создание админа и сброс его входа (PLAN §11). CRUD админов в admin API нет [уточнить]:
// админов заводит оператор CLI-скриптом `pnpm --filter @tema/api admin:create`
// (scripts/admin-create.ts). Секрет TOTP генерируется здесь и показывается ОДИН раз
// (otpauth:// URI для приложения-аутентификатора); в БД — только argon2-хеш пароля и секрет
// (зашифрованный, если задан ADMIN_TOTP_KEY). Пароль и секрет не логируются и не пишутся в журнал.

/** `audit_log.entity` для учётных записей админки. */
export const ADMIN_USERS_AUDIT_ENTITY = 'admin_users';

export class AdminAccountError extends Error {
  override readonly name = 'AdminAccountError';
}

export interface AdminAccountInput {
  readonly email: string;
  readonly role: AdminRoleName;
  readonly password: string;
}

export interface AdminAccountOptions {
  /** Ключ шифрования секрета TOTP (ADMIN_TOTP_KEY); `null` — секрет хранится как есть. */
  readonly totpKey: Buffer | null;
  /** Подпись в приложении-аутентификаторе, например `admin.<domain>`. */
  readonly issuer: string;
  /**
   * `true` — админ уже есть: новый пароль и новый TOTP (старый код перестаёт работать), роль из
   * входа, учётная запись включается. `false` — создать; существующий email — ошибка.
   */
  readonly reset?: boolean;
}

export interface AdminAccountResult {
  readonly id: string;
  readonly email: string;
  readonly role: AdminRoleName;
  readonly created: boolean;
  /** Секрет TOTP в base32 — показать один раз вместе с `totpUri`. */
  readonly totpSecret: string;
  readonly totpUri: string;
}

/** Email как у входа: без пробелов по краям, в нижнем регистре (CHECK admin_users_email_check). */
export function normalizeAdminEmail(email: string): string {
  const parsed = adminLoginBodySchema.shape.email.safeParse(email);
  if (!parsed.success) throw new AdminAccountError('некорректный email');
  return parsed.data;
}

export async function upsertAdminAccount(
  db: Database,
  input: AdminAccountInput,
  options: AdminAccountOptions,
): Promise<AdminAccountResult> {
  const email = normalizeAdminEmail(input.email);
  const role = adminRoleSchema.safeParse(input.role);
  if (!role.success) throw new AdminAccountError('роль — admin или moderator');
  const problem = passwordProblem(input.password);
  if (problem !== null) throw new AdminAccountError(problem);

  const passwordHash = await hashPassword(input.password);
  const totpSecret = generateTotpSecret();
  const storedSecret = sealTotpSecret(totpSecret, options.totpKey);
  const system = { adminId: null };

  const account = await db
    .transaction()
    .execute(async (trx) => {
      const existing = await trx
        .selectFrom('admin_users')
        .select(['id', 'role', 'is_active'])
        .where('email', '=', email)
        .forUpdate()
        .executeTakeFirst();
      if (existing !== undefined) {
        if (options.reset !== true) {
          throw new AdminAccountError(
            'админ с таким email уже есть; новый пароль и TOTP — с флагом --reset',
          );
        }
        await trx
          .updateTable('admin_users')
          .set({
            password_hash: passwordHash,
            totp_secret: storedSecret,
            // Новый секрет — новая шкала шагов: прежний последний шаг к нему не относится.
            totp_last_step: null,
            role: role.data,
            is_active: true,
          })
          .where('id', '=', existing.id)
          .execute();
        await writeAudit(trx, system, {
          action: 'reset_credentials',
          entity: ADMIN_USERS_AUDIT_ENTITY,
          entityId: existing.id,
          diff: {
            role: [existing.role, role.data],
            is_active: [existing.is_active, true],
          },
        });
        return { id: existing.id, created: false };
      }
      if (options.reset === true) {
        throw new AdminAccountError('админа с таким email нет; создать — без флага --reset');
      }
      const created = await trx
        .insertInto('admin_users')
        .values({ email, password_hash: passwordHash, totp_secret: storedSecret, role: role.data })
        .returning('id')
        .executeTakeFirstOrThrow();
      await writeAudit(trx, system, {
        action: 'create',
        entity: ADMIN_USERS_AUDIT_ENTITY,
        entityId: created.id,
        diff: { email: [null, email], role: [null, role.data] },
      });
      return { id: created.id, created: true };
    })
    .catch((error: unknown) => {
      // Параллельное создание того же email: второй INSERT упирается в UNIQUE.
      if ((error as { code?: unknown }).code === '23505') {
        throw new AdminAccountError('админ с таким email уже есть');
      }
      throw error;
    });

  return {
    id: account.id,
    email,
    role: role.data,
    created: account.created,
    totpSecret,
    totpUri: totpUri({ secret: totpSecret, account: email, issuer: options.issuer }),
  };
}
