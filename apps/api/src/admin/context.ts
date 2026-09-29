import type { Database } from '@tema/db';
import type { ImgproxySigner, S3Client } from '@tema/storage';
import type { App } from '../app.ts';
import type { CatalogWriter } from '../catalog/writer.ts';
import type { TransactionalJobs } from '../jobs.ts';
import type { Valkey } from '../valkey.ts';
import type { AdminConfig } from './config.ts';
import type { AdminGuard } from './guard.ts';
import type { AdminSessionStore } from './session.ts';

/**
 * Подпись запросов браузера к S3 (Uppy, §11) и проверка размера multipart перед сборкой:
 * `createS3Client(…)` из `@tema/storage/s3`.
 */
export type UploadSigner = Pick<S3Client, 'presign' | 'listParts' | 'abortMultipartUpload'>;

/**
 * Зависимости admin API, которых нет в общем контексте маршрутов (src/app.ts). Их собирает
 * main.ts: CatalogWriter поверх pg-boss (задачи `images.process` в той же транзакции, §10),
 * клиент S3 для подписи загрузок и окружение `loadAdminConfig()`.
 */
export interface AdminDeps {
  /** Единственная точка записи в каталог (§9 «Задел под импорт»). */
  readonly writer: CatalogWriter;
  /** Задачи pg-boss в транзакции правки вне каталога: баннеры бота (images.process). */
  readonly jobs: TransactionalJobs;
  /** `null` — S3 не настроен: `uploads/sign` отвечает 500, остальное работает. */
  readonly uploads: UploadSigner | null;
  readonly config: AdminConfig;
}

/** Всё, что нужно модулю маршрутов админки. */
export interface AdminContext {
  readonly db: Database;
  readonly valkey: Valkey;
  readonly imgproxy: ImgproxySigner;
  readonly now: () => Date;
  readonly writer: CatalogWriter;
  readonly jobs: TransactionalJobs;
  readonly uploads: UploadSigner | null;
  readonly config: AdminConfig;
  readonly sessions: AdminSessionStore;
  /** Опции маршрута по контракту: IP allowlist, CSRF, сессия и роль, обработчик ошибок. */
  readonly route: AdminGuard['route'];
}

export type AdminRouteModule = (app: App, ctx: AdminContext) => void;
