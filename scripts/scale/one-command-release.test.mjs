import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const script = fileURLToPath(
  new URL('../../deploy/phase15/release-one-command.sh', import.meta.url),
);
const ordered = [
  'verify_packet',
  'verify_images',
  'capture_baseline',
  'accept_owner',
  'hold_worker',
  'preflight_roles',
  'verify_knowledge',
  'evaluate_model',
  'review_model',
  'seal_model',
  'candidate_config',
  'install_candidate',
  'promote_held',
  'verify_held',
  'activate_and_accept',
];
function exercise(failure = '', rollbackFails = false) {
  // Real orchestration and EXIT handler, stubbed side-effect boundaries. No network,
  // Docker, credentials, real review or deployment.
  const harness = [
    'source "$1"',
    'SOURCE_SHA=synthetic',
    'fail="$2"; badrollback="$3"',
    'step_stub(){ printf "TRACE:%s\\n" "$1"; if [[ "$1" == hold_worker ]]; then MUTATION_STARTED=1; fi; if [[ "$1" == "$fail" ]]; then return 7; fi; }',
    ...ordered.map((name) => name + '(){ step_stub ' + name + '; }'),
    'rollback(){ printf "TRACE:rollback\\n"; [[ "$badrollback" != true ]]; }',
    'run_release',
  ].join('\n');
  const result = spawnSync(
    'bash',
    ['-c', harness, 'test', script, failure, String(rollbackFails)],
    { encoding: 'utf8', timeout: 10000 },
  );
  assert.ifError(result.error);
  return {
    status: result.status,
    trace: result.stdout
      .split('\n')
      .filter((s) => s.startsWith('TRACE:'))
      .map((s) => s.slice(6)),
    stdout: result.stdout,
    stderr: result.stderr,
  };
}
test('shell syntax is valid', () => assert.equal(spawnSync('bash', ['-n', script]).status, 0));
test('exact 15 steps in order; success never rolls back', () => {
  const r = exercise();
  assert.equal(r.status, 0);
  assert.deepEqual(r.trace, ordered);
  assert.match(r.stdout, /QFJ_ONE_RELEASE_ACCEPTED/);
});
for (const [index, step] of ordered.entries()) {
  test(
    'failure at ' +
      step +
      ' refuses later steps and ' +
      (index < 4 ? 'does not mutate' : 'recovers held baseline'),
    () => {
      const r = exercise(step);
      assert.notEqual(r.status, 0);
      assert.deepEqual(r.trace, [
        ...ordered.slice(0, index + 1),
        ...(index < 4 ? [] : ['rollback']),
      ]);
      assert.doesNotMatch(r.stdout, /QFJ_ONE_RELEASE_ACCEPTED/);
    },
  );
}
test('rollback failure is never reported as success', () => {
  const r = exercise('promote_held', true);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /QFJ_ONE_RELEASE_RECOVERY_INCOMPLETE/);
});
test('acceptance cannot be skipped or manufactured by run_release', () => {
  const r = exercise('accept_owner');
  assert.deepEqual(r.trace, ordered.slice(0, 4));
  assert.notEqual(r.status, 0);
});
test('real acceptance gate rejects EOF and refusal', () => {
  for (const input of ['', 'NO\n', 'ACCEPT\n']) {
    const result = spawnSync(
      'bash',
      ['-c', 'source "$1"; wait_file /nonexistent/synthetic-approval.json review', 'test', script],
      { input, encoding: 'utf8', timeout: 10000 },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /QFJ_ONE_RELEASE_REFUSED/);
  }
});
