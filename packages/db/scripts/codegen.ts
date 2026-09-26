import { fileURLToPath } from 'node:url';
import { Cli, GenericExpressionNode, IdentifierNode } from 'kysely-codegen';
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
    Currency: '../enums.ts#Currency',
    Platform: '../enums.ts#Platform',
  },
  // Узлы AST надёжнее строк: не зависят от парсера типов. Строковые override-ы kysely-codegen
  // разбирает через JS API компилятора; его даёт TS 6, подложенный kysely-codegen через
  // packageExtensions в pnpm-workspace.yaml (PLAN §3: tsc 7 нативный и JS API не имеет).
  overrides: {
    columns: {
      'users.access_state': generated('AccessState'),
      'users.currency': generated('Currency'),
      'user_identities.platform': new IdentifierNode('Platform'),
    },
  },
});
