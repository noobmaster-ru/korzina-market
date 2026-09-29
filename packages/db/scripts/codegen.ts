import { fileURLToPath } from 'node:url';
import { ArrayExpressionNode, Cli, GenericExpressionNode, IdentifierNode } from 'kysely-codegen';
import { createTestDatabase } from '../src/testing.ts';

// Генерирует src/generated/db.ts (коммитится). Схему берём не из dev-БД, а из одноразовой БД,
// накатанной по реестру миграций: типы всегда соответствуют ровно тому, что уедет в прод,
// а не экспериментам в локальной базе. С флагом --verify только сверяет файл (для CI).

const verify = process.argv.includes('--verify');
const outFile = fileURLToPath(new URL('../src/generated/db.ts', import.meta.url));

// Колонка с DEFAULT: необязательна при вставке.
function generated(typeName: string): GenericExpressionNode {
  return new GenericExpressionNode('Generated', [new IdentifierNode(typeName)]);
}

// Колонку нельзя передать ни во вставке, ни в обновлении.
function readOnly(typeName: string): GenericExpressionNode {
  return new GenericExpressionNode('ColumnType', [
    new IdentifierNode(typeName),
    new IdentifierNode('never'),
    new IdentifierNode('never'),
  ]);
}

await using testDb = await createTestDatabase();

await new Cli().generate({
  url: testDb.connectionString,
  dialect: 'postgres',
  outFile,
  verify,
  logLevel: 'info',
  // Совпадает с парсерами pg в src/client.ts: date — строка, int8 — number.
  dateParser: 'string',
  typeMapping: { int8: 'number' },
  // text + CHECK вместо enum PostgreSQL (проще менять по expand/contract), поэтому
  // union-типы подставляем сами из src/enums.ts.
  customImports: {
    AccessState: '../enums.ts#AccessState',
    AdminRole: '../enums.ts#AdminRole',
    CatalogSource: '../enums.ts#CatalogSource',
    ConsentChannel: '../enums.ts#ConsentChannel',
    ConsentType: '../enums.ts#ConsentType',
    ContactType: '../enums.ts#ContactType',
    Currency: '../enums.ts#Currency',
    DuplicatePolicy: '../enums.ts#DuplicatePolicy',
    FaqAnswerBlock: '../json.ts#FaqAnswerBlock',
    FxSource: '../enums.ts#FxSource',
    NotificationKind: '../enums.ts#NotificationKind',
    ImageStatus: '../enums.ts#ImageStatus',
    LegalDocumentType: '../enums.ts#LegalDocumentType',
    PaymentCurrency: '../enums.ts#PaymentCurrency',
    PaymentKind: '../enums.ts#PaymentKind',
    PaymentMethodStatus: '../enums.ts#PaymentMethodStatus',
    PaymentProvider: '../enums.ts#PaymentProvider',
    PaymentStatus: '../enums.ts#PaymentStatus',
    Platform: '../enums.ts#Platform',
    ProductStatus: '../enums.ts#ProductStatus',
    RefundReason: '../enums.ts#RefundReason',
    RefundStatus: '../enums.ts#RefundStatus',
    RevocationChannel: '../enums.ts#RevocationChannel',
    RevocationReason: '../enums.ts#RevocationReason',
    SubscriptionStatus: '../enums.ts#SubscriptionStatus',
    TileTargetType: '../enums.ts#TileTargetType',
  },
  // Узлы AST надёжнее строк: не зависят от парсера типов. Строковые override-ы kysely-codegen
  // разбирает через JS API компилятора; его даёт TS 6, подложенный kysely-codegen через
  // packageExtensions в pnpm-workspace.yaml (PLAN §3: tsc 7 нативный и JS API не имеет).
  overrides: {
    columns: {
      'users.access_state': generated('AccessState'),
      'users.currency': generated('Currency'),
      'user_identities.platform': new IdentifierNode('Platform'),
      // Этап 1 (PLAN §9).
      'tiles.target_type': new IdentifierNode('TileTargetType'),
      'suppliers.source': generated('CatalogSource'),
      'supplier_contacts.type': new IdentifierNode('ContactType'),
      'products.status': generated('ProductStatus'),
      'products.source': generated('CatalogSource'),
      // tsvector-колонки только для чтения: search_tsv — generated, supplier_tsv ведут триггеры.
      'products.search_tsv': readOnly('string'),
      'products.supplier_tsv': readOnly('string'),
      'product_images.status': generated('ImageStatus'),
      // jsonb-массив пишется только строкой JSON.stringify (см. src/json.ts).
      'faq_items.answer_blocks': new GenericExpressionNode('Generated', [
        new GenericExpressionNode('ColumnType', [
          new ArrayExpressionNode(new IdentifierNode('FaqAnswerBlock')),
          new IdentifierNode('string'),
          new IdentifierNode('string'),
        ]),
      ]),
      'app_settings.duplicate_policy': generated('DuplicatePolicy'),
      'fx_rates.source': new IdentifierNode('FxSource'),
      'admin_users.role': new IdentifierNode('AdminRole'),
      // Этап 4 (PLAN §9).
      'notifications_sent.kind': new IdentifierNode('NotificationKind'),
      // Этап 5 (PLAN §9).
      'payment_methods.status': generated('PaymentMethodStatus'),
      'subscriptions.provider': new IdentifierNode('PaymentProvider'),
      'subscriptions.status': generated('SubscriptionStatus'),
      'subscriptions.price_currency': new IdentifierNode('PaymentCurrency'),
      'payments.provider': new IdentifierNode('PaymentProvider'),
      'payments.kind': new IdentifierNode('PaymentKind'),
      'payments.currency': new IdentifierNode('PaymentCurrency'),
      'payments.status': generated('PaymentStatus'),
      'refunds.status': generated('RefundStatus'),
      'refunds.reason': new IdentifierNode('RefundReason'),
      'legal_documents.type': new IdentifierNode('LegalDocumentType'),
      // sha256 текста считает триггер БД: при вставке значение не передаётся.
      'legal_documents.sha256': generated('string'),
      'consents.type': new IdentifierNode('ConsentType'),
      'consents.channel': new IdentifierNode('ConsentChannel'),
      'consent_revocations.reason': new IdentifierNode('RevocationReason'),
      'consent_revocations.channel': new IdentifierNode('RevocationChannel'),
      'webhook_events.provider': new IdentifierNode('PaymentProvider'),
    },
  },
});
