// Проверяем изменения работающего релиза на заглушках, без Docker/SSH/реальных БД.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function scenario({
  pull = false,
  pullFail = false,
  preflightFail = false,
  migrateFail = false,
  legacyPrevious = false,
  action = 'deploy',
  environment = 'staging',
  firstDeploy = false,
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'korzina-deploy-test-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const log = join(dir, 'calls.jsonl');
    writeFileSync(log, '');
    const fake = (name, code) => {
      const file = join(bin, name);
      writeFileSync(file, `#!${process.execPath}\n${code}\n`);
      chmodSync(file, 0o700);
    };
    fake('flock', 'process.exit(0)');
    fake('curl', 'process.exit(0)');
    fake(
      'readlink',
      "import {realpathSync} from 'node:fs';try{console.log(realpathSync(process.argv.at(-1)))}catch{process.exit(1)}",
    );
    fake(
      'sops',
      "import {readFileSync} from 'node:fs';process.stdout.write(readFileSync(process.argv.at(-1)))",
    );
    fake(
      'docker',
      `import {appendFileSync,readFileSync} from 'node:fs';const a=process.argv.slice(2);appendFileSync(process.env.KORZINA_TEST_LOG,JSON.stringify(a)+'\\n');
      if(a[0]==='login' && (!process.env.DOCKER_CONFIG || a[a.indexOf('--username')+1]!=='fixture-user' || readFileSync(0,'utf8')!=='fixture-password'))process.exit(1);
      if(a[0]==='compose' && a.includes('pull') && process.env.KORZINA_PULL_FAIL==='true')process.exit(1);
      if(a[0]==='compose' && a.includes('run')){
        if(a.includes('dist/service-check.js'))process.exit(process.env.KORZINA_PREFLIGHT_FAIL==='true'?1:0);
        process.exit(process.env.KORZINA_MIGRATE_FAIL==='true'?1:0);
      }
      if(a[0]==='compose' && a.includes('ps') && a.includes('-q'))console.log('fake-container');
      if(a[0]==='inspect')console.log(a.some(x=>x.includes('.State.Status'))?'running healthy 0':'0');`,
    );
    for (const [name, legacy] of [
      ['old', legacyPrevious],
      ['new', false],
    ]) {
      const release = join(dir, 'releases', name);
      mkdirSync(join(release, 'deploy'), { recursive: true });
      mkdirSync(join(release, 'secrets'));
      copyFileSync('infra/deploy/deploy.sh', join(release, 'deploy/deploy.sh'));
      writeFileSync(
        join(release, 'release.env'),
        `DEPLOY_ENV=${environment}\nTAG=${name}\nREGISTRY=${name}.registry.invalid/korzina\n`,
      );
      writeFileSync(
        join(release, `deploy/${environment}.env`),
        `DEPLOY_ENV=${environment}\nAPP_DOMAIN=example.invalid\nREGISTRY=obsolete.registry.invalid/tema\n`,
      );
      writeFileSync(
        join(release, 'compose.prod.yaml'),
        legacy ? 'services:\n  postgres:\n' : 'services:\n  api-1:\n',
      );
      writeFileSync(
        join(release, `secrets/${environment}.env`),
        legacy
          ? 'POSTGRES_PASSWORD=fake\n'
          : "DATABASE_URL=postgres://fake:fake@managed.invalid/catalog\nVALKEY_URL=redis://fake:fake@redis.invalid/0\nREGISTRY_USERNAME='fixture-user'\nREGISTRY_PASSWORD='fixture-password'\n",
      );
    }
    if (!firstDeploy) symlinkSync(join(dir, 'releases/old'), join(dir, 'current'));
    symlinkSync(join(dir, 'releases/old'), join(dir, 'previous'));
    writeFileSync(join(dir, 'fake-age-key'), 'fixture only');
    const result = spawnSync('bash', [join(dir, 'releases/new/deploy/deploy.sh'), action], {
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        PULL: pull || pullFail ? '1' : '0',
        KORZINA_PULL_FAIL: String(pullFail),
        API_SETTLE_S: '0',
        SETTLE_S: '0',
        SOPS_AGE_KEY_FILE: join(dir, 'fake-age-key'),
        XDG_RUNTIME_DIR: dir,
        KORZINA_TEST_LOG: log,
        KORZINA_PREFLIGHT_FAIL: String(preflightFail),
        KORZINA_MIGRATE_FAIL: String(migrateFail),
      },
    });
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    return { ...result, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const migrationCalls = (calls) =>
  calls.filter(
    (a) => a[0] === 'compose' && a.includes('run') && !a.includes('dist/service-check.js'),
  );
const upCalls = (calls) => calls.filter((a) => a[0] === 'compose' && a.includes('up'));

test('only a first prod deploy seeds base settings after migrations and before writers', () => {
  for (const [environment, firstDeploy, seeds] of [
    ['prod', true, 1],
    ['prod', false, 0],
    ['staging', true, 0],
  ]) {
    const r = scenario({ environment, firstDeploy });
    assert.equal(r.status, 0, r.stderr);
    const seedCalls = r.calls.filter((a) => a.includes('dist/seed.js'));
    assert.equal(seedCalls.length, seeds);
    if (seeds) {
      assert.ok(r.calls.indexOf(seedCalls[0]) > r.calls.indexOf(migrationCalls(r.calls)[0]));
      assert.ok(r.calls.indexOf(seedCalls[0]) < r.calls.indexOf(upCalls(r.calls)[0]));
    }
  }
});

test('failed external preflight leaves current release untouched, with no migration/rollback', () => {
  const r = scenario({ preflightFail: true });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(migrationCalls(r.calls).length, 0);
  assert.equal(upCalls(r.calls).length, 0);
});

test('managed deploy checks services first, migrates and restarts API sequentially without DB containers', () => {
  const r = scenario();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(migrationCalls(r.calls).length, 1);
  const ups = upCalls(r.calls);
  assert.equal(ups.length, 3);
  assert.equal(ups[0].at(-1), 'api-1');
  assert.equal(ups[1].at(-1), 'api-2');
  assert.ok(!ups.some((a) => a.includes('postgres') || a.includes('valkey')));
});

test('migration failure rolls app back on managed config without reverse migrations', () => {
  const r = scenario({ migrateFail: true });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(migrationCalls(r.calls).length, 1);
  assert.equal(upCalls(r.calls).length, 3);
});

test('legacy rollback and infra command cannot recreate local databases', () => {
  for (const action of ['rollback', 'infra']) {
    const r = scenario({ legacyPrevious: true, action });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(upCalls(r.calls).length, 0);
    assert.equal(migrationCalls(r.calls).length, 0);
  }
});

test('failed image pull stops before migrations and any app rollback', () => {
  const r = scenario({ pullFail: true });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(migrationCalls(r.calls).length, 0);
  assert.equal(upCalls(r.calls).length, 0);
});

test('deploy and rollback log in to the registry pinned to the selected release', () => {
  for (const action of ['deploy', 'rollback']) {
    const r = scenario({ pull: true, action });
    assert.equal(r.status, 0, r.stderr);
    const logins = r.calls.filter((args) => args[0] === 'login');
    assert.equal(logins.length, 1);
    assert.equal(logins[0].at(-1), `${action === 'rollback' ? 'old' : 'new'}.registry.invalid`);
    assert.ok(!r.stdout.includes('fixture-password') && !r.stderr.includes('fixture-password'));
  }
});
