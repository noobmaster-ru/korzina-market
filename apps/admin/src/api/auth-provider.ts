import type { AuthProvider } from '@refinedev/core';
import type { AdminMe, AdminRoleName, AdminSessionResponse } from '@tema/contracts';
import { AdminApiError, type AdminHttp, errorText } from './http.ts';
import { adminPaths } from './resources.ts';

// authProvider Refine (§11): вход email + пароль + TOTP, сессия — httpOnly-cookie на origin
// admin.<domain>, которую ставит и снимает admin API. Токена у скрипта нет: состояние входа
// узнаём только запросом `GET /auth/me`.

export interface LoginParams {
  email: string;
  password: string;
  totp: string;
}

export interface AdminIdentity {
  id: string;
  email: string;
  role: AdminRoleName;
  /** Для шапки ThemedLayout: у админов нет имени — показываем email. */
  name: string;
}

export const LOGIN_PATH = '/login';

/**
 * Сколько держим ответ `/auth/me`: Refine почти одновременно зовёт check, getIdentity и
 * getPermissions на каждый переход — без кэша это три запроса подряд.
 */
const ME_CACHE_MS = 5_000;

export interface AdminAuthProvider extends AuthProvider {
  /** Роль текущего админа (из того же кэша `/auth/me`) — для accessControlProvider. */
  getRole(): Promise<AdminRoleName | undefined>;
}

function isStatus(error: unknown, ...statuses: number[]): error is AdminApiError {
  return error instanceof AdminApiError && statuses.includes(error.statusCode);
}

function toIdentity(admin: AdminMe): AdminIdentity {
  return { id: admin.id, email: admin.email, role: admin.role, name: admin.email };
}

export function createAuthProvider(
  http: AdminHttp,
  options: { now?: () => number } = {},
): AdminAuthProvider {
  const now = options.now ?? Date.now;
  let cached: { at: number; promise: Promise<AdminMe> } | undefined;

  function remember(admin: AdminMe): void {
    cached = { at: now(), promise: Promise.resolve(admin) };
  }

  function forget(): void {
    cached = undefined;
  }

  /** Текущий админ; параллельные вызовы делят один запрос, ошибка в кэше не остаётся. */
  function loadMe(): Promise<AdminMe> {
    if (cached && now() - cached.at < ME_CACHE_MS) {
      return cached.promise;
    }
    const promise = http
      .request<AdminSessionResponse>(adminPaths.me)
      .then((response) => response.admin);
    const entry = { at: now(), promise };
    cached = entry;
    promise.catch(() => {
      if (cached === entry) {
        forget();
      }
    });
    return promise;
  }

  async function currentAdmin(): Promise<AdminMe | undefined> {
    try {
      return await loadMe();
    } catch (error) {
      if (isStatus(error, 401, 403)) {
        return undefined;
      }
      throw error;
    }
  }

  return {
    async login(params: LoginParams) {
      forget();
      try {
        const response = await http.request<AdminSessionResponse>(adminPaths.login, {
          method: 'POST',
          body: {
            email: params.email.trim().toLowerCase(),
            password: params.password,
            totp: params.totp.trim(),
          },
        });
        remember(response.admin);
        return { success: true, redirectTo: '/' };
      } catch (error) {
        const message =
          error instanceof AdminApiError ? error.message : errorText(0, undefined, undefined);
        return {
          success: false,
          error: { name: 'Вход не выполнен', message },
        };
      }
    },

    async logout() {
      forget();
      try {
        await http.request(adminPaths.logout, { method: 'POST' });
      } catch (error) {
        // Сессия уже истекла (401) — выход и так состоялся. Иное — сервер не снял сессию:
        // показываем ошибку, но со страницы всё равно уходим (cookie httpOnly, сами не удалим).
        if (!isStatus(error, 401)) {
          return {
            success: true,
            redirectTo: LOGIN_PATH,
            error: error instanceof Error ? error : new Error(String(error)),
          };
        }
      }
      return { success: true, redirectTo: LOGIN_PATH };
    },

    async check() {
      try {
        const admin = await currentAdmin();
        return admin
          ? { authenticated: true }
          : { authenticated: false, logout: true, redirectTo: LOGIN_PATH };
      } catch (error) {
        // Сервер недоступен: проверить вход нельзя — отправляем на форму входа с причиной.
        return {
          authenticated: false,
          redirectTo: LOGIN_PATH,
          error: error instanceof Error ? error : new Error(String(error)),
        };
      }
    },

    async onError(error: unknown) {
      if (isStatus(error, 401)) {
        forget();
        return { logout: true, redirectTo: LOGIN_PATH, error };
      }
      // 403 — роль не подходит: остаёмся в админке, ошибку покажет уведомление.
      return {};
    },

    async getIdentity() {
      const admin = await currentAdmin().catch(() => undefined);
      return admin ? toIdentity(admin) : null;
    },

    async getPermissions() {
      const admin = await currentAdmin().catch(() => undefined);
      return admin?.role ?? null;
    },

    async getRole() {
      const admin = await currentAdmin().catch(() => undefined);
      return admin?.role;
    },
  };
}
