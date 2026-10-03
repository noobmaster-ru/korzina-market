import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('release bundle pins its registry and rejects an invalid prefix before creating output', () => {
  const root = mkdtempSync(join(tmpdir(), 'korzina-bundle-test-'));
  try {
    const put = (path, value = '') => {
      const parent = path.slice(0, path.lastIndexOf('/'));
      mkdirSync(join(root, parent), { recursive: true });
      writeFileSync(join(root, path), value);
    };
    put('infra/deploy/bundle.sh');
    copyFileSync('infra/deploy/bundle.sh', join(root, 'infra/deploy/bundle.sh'));
    put('scripts/secrets.sh', '#!/bin/sh\nexit 0\n');
    chmodSync(join(root, 'scripts/secrets.sh'), 0o700);
    for (const path of [
      'infra/compose.prod.yaml',
      'infra/deploy/deploy.sh',
      'infra/imgproxy/imgproxy.env',
      'infra/imgproxy/presets.conf',
      'infra/nginx-imgcache/default.conf.template',
      'infra/monitoring/compose.yaml',
    ])
      put(path);
    for (const name of ['stage', 'prod']) {
      put(`certs/${name}_ca_postgres.crt`);
      copyFileSync(`certs/${name}_ca_postgres.crt`, join(root, `certs/${name}_ca_postgres.crt`));
    }
    const git = (...args) => {
      const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    };
    git('init', '-q');
    git('add', 'infra/monitoring');
    for (const [environment, prefix] of [
      ['staging', 'stage'],
      ['prod', 'prod'],
    ]) {
      put(`infra/deploy/${environment}.env`, `DEPLOY_ENV=${environment}\n`);
      put(`infra/secrets/${environment}.env`, '# fixture, no credentials\n');
      const registry = `${prefix}-korzina-registry.registry.twcstorage.ru/korzina`;
      const out = join(root, `out-${environment}`);
      const r = spawnSync(
        'bash',
        [join(root, 'infra/deploy/bundle.sh'), environment, 'a'.repeat(40), out, registry],
        {
          cwd: root,
          encoding: 'utf8',
        },
      );
      assert.equal(r.status, 0, r.stderr);
      const release = readFileSync(join(out, 'release.env'), 'utf8');
      assert.ok(release.includes(`REGISTRY=${registry}\n`));
      assert.ok(release.includes(`DEPLOY_ENV=${environment}\n`));
      assert.ok(existsSync(join(out, 'certs/stage_ca_postgres.crt')));
      assert.ok(!release.includes('POSTGRES_TAG'));
    }
    const invalidOut = join(root, 'invalid-out');
    const invalid = spawnSync(
      'bash',
      [
        join(root, 'infra/deploy/bundle.sh'),
        'staging',
        'a'.repeat(40),
        invalidOut,
        'https://registry.invalid/korzina',
      ],
      {
        cwd: root,
        encoding: 'utf8',
      },
    );
    assert.notEqual(invalid.status, 0);
    assert.ok(!existsSync(invalidOut));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
