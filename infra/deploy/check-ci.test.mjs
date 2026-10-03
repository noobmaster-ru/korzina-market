import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const sha = 'a'.repeat(40);
const names = ['проверки CI', 'образ api', 'образ bot', 'образ worker', 'образ caddy'];

function run(jobs, conclusion = 'success', branch = 'main') {
  const dir = mkdtempSync(join(tmpdir(), 'korzina-ci-test-'));
  try {
    const gh = join(dir, 'gh');
    writeFileSync(
      gh,
      `#!${process.execPath}\nconst fixture=JSON.parse(process.env.KORZINA_TEST_CI);const args=process.argv.slice(2);if(args.some(a=>a.includes('/jobs?')))console.log(fixture.jobs.map(j=>JSON.stringify(j)).join('\\n'));else console.log(JSON.stringify(fixture.runs));\n`,
    );
    chmodSync(gh, 0o700);
    return spawnSync('bash', [resolve('infra/deploy/check-ci.sh'), branch, sha], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'test/repo',
        KORZINA_TEST_CI: JSON.stringify({
          jobs,
          runs: { workflow_runs: [{ id: 42, status: 'completed', conclusion }] },
        }),
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('manual release requires a successful CI and all four published images', () => {
  const jobs = names.map((name) => ({ name, conclusion: 'success' }));
  assert.equal(run(jobs).status, 0);
  assert.equal(run(jobs, 'failure').status, 1);
  assert.equal(run(jobs.slice(0, -1)).status, 1);
  assert.equal(
    run(
      jobs.map((job) => ({ ...job, conclusion: job.name === 'образ bot' ? 'skipped' : 'success' })),
    ).status,
    1,
  );
  assert.equal(run(jobs, 'success', 'feature').status, 2);
});

test('deployment shell scripts parse without executing or loading credentials', () => {
  execFileSync('bash', [
    '-n',
    'infra/deploy/check-ci.sh',
    'infra/deploy/bundle.sh',
    'infra/deploy/deploy.sh',
  ]);
});
