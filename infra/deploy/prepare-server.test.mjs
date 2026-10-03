import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./prepare-server.sh', import.meta.url));
// Только фиктивная открытая часть: приватные ключи в тестах не создаются.
const key = (byte, comment) =>
  `ssh-ed25519 ${Buffer.concat([
    Buffer.from([0, 0, 0, 11]),
    Buffer.from('ssh-ed25519'),
    Buffer.from([0, 0, 0, 32]),
    Buffer.alloc(32, byte),
  ]).toString('base64')} ${comment}`;

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'korzina-bootstrap-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return {
    directory,
    destination: join(directory, 'authorized_keys'),
    source: join(directory, 'root_authorized_keys'),
  };
}

function merge({ destination, source }) {
  return spawnSync(
    'bash',
    [
      '-euc',
      'source "$1"; merge_authorized_keys "$2" "$3" "$4" "$5"',
      'bootstrap-test',
      script,
      destination,
      source,
      String(process.getuid()),
      String(process.getgid()),
    ],
    { encoding: 'utf8' },
  );
}

test('bootstrap preserves the deploy CI key, imports root keys and handles missing final newline', (t) => {
  const files = fixture(t);
  const ciKey = key(1, 'ci');
  const operatorKey = key(2, 'operator');
  writeFileSync(files.destination, `# existing CI access\n${ciKey}`);
  writeFileSync(files.source, `${operatorKey}\n${ciKey}\n`);
  const result = merge(files);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    readFileSync(files.destination, 'utf8'),
    `# existing CI access\n${ciKey}\n${operatorKey}\n`,
  );
  assert.equal(statSync(files.destination).mode & 0o777, 0o600);
  const first = readFileSync(files.destination);
  assert.equal(merge(files).status, 0);
  assert.deepEqual(readFileSync(files.destination), first);
  assert.deepEqual(readdirSync(files.directory).sort(), [
    'authorized_keys',
    'root_authorized_keys',
  ]);
});

test('a deploy-only CI key remains usable when root authorized_keys is absent', (t) => {
  const files = fixture(t);
  const ciKey = `restrict ${key(3, 'ci-only')}`;
  writeFileSync(files.destination, `${ciKey}\n`);
  const result = merge(files);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(files.destination, 'utf8'), `${ciKey}\n`);
});

test('a fresh deploy file imports the existing operator key', (t) => {
  const files = fixture(t);
  const operatorKey = key(4, 'operator');
  writeFileSync(files.source, `${operatorKey}\n`);
  const result = merge(files);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(files.destination, 'utf8'), `${operatorKey}\n`);
});

test('invalid keys stop bootstrap and leave the old authorized_keys file intact', (t) => {
  const files = fixture(t);
  const original = '# no valid keys\ninvalid key\n';
  writeFileSync(files.destination, original);
  const result = merge(files);
  assert.notEqual(result.status, 0);
  assert.equal(readFileSync(files.destination, 'utf8'), original);
  assert.deepEqual(readdirSync(files.directory), ['authorized_keys']);
});

test('missing keys stop bootstrap without creating an empty destination', (t) => {
  const files = fixture(t);
  assert.notEqual(merge(files).status, 0);
  assert.deepEqual(readdirSync(files.directory), []);
});

test('an unknown environment is rejected before host preparation', () => {
  const result = spawnSync('bash', [script, 'development'], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /staging\|prod/);
  assert.equal(result.stdout, '');
});

test('importing the helper does not start host preparation', () => {
  const output = execFileSync(
    'bash',
    ['-euc', 'source "$1"; type -t merge_authorized_keys', 'test', script],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(output, 'function\n');
});
