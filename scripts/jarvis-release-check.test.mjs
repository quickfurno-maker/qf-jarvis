import test from 'node:test';
import assert from 'node:assert/strict';
import { runDryRunCheck, RELEASE_CHECK_STEPS } from './jarvis-release-check.mjs';

const head = 'a'.repeat(40);
function fixture({ fail = '', verifyPass = true, dirty = false, afterDirty = false } = {}) {
  const calls = [],
    reports = [];
  let sourceChecks = 0;
  const deps = {
    packet: { sourceHeadSha: head },
    head,
    run: (args) => {
      const step = RELEASE_CHECK_STEPS.find((entry) => entry.args === args);
      assert.ok(step);
      calls.push(step.name);
      return step.name !== fail;
    },
    stillExact: (expected) => expected === head && !dirty && !(++sourceChecks > 1 && afterDirty),
    verify: () => {
      calls.push('SEAL');
      return Promise.resolve({ status: verifyPass ? 'PASS' : 'HOLD' });
    },
    report: (step, status) => reports.push([step, status]),
  };
  return { deps, calls, reports };
}
test('one dry-run command performs fixed checks, then seal verification, no deploy', async () => {
  const f = fixture();
  assert.equal(await runDryRunCheck(f.deps), 'PASS');
  assert.deepEqual(f.calls, [...RELEASE_CHECK_STEPS.map((s) => s.name), 'SEAL']);
  assert.equal(f.reports.at(-1)[0], 'SEAL_AND_CI_EVIDENCE');
  assert.ok(
    RELEASE_CHECK_STEPS.every(
      (s) => !s.args.some((a) => /deploy|release-one-command|db:migrate|docker|install/i.test(a)),
    ),
  );
});
test('every failed check stops before seal verification', async () => {
  for (const [i, s] of RELEASE_CHECK_STEPS.entries()) {
    const f = fixture({ fail: s.name });
    assert.equal(await runDryRunCheck(f.deps), 'HOLD');
    assert.deepEqual(
      f.calls,
      RELEASE_CHECK_STEPS.slice(0, i + 1).map((e) => e.name),
    );
  }
});
test('dirty or mismatched source refuses without executing, post-check mutation refuses', async () => {
  const f = fixture({ dirty: true });
  assert.equal(await runDryRunCheck(f.deps), 'HOLD');
  assert.deepEqual(f.calls, []);
  const g = fixture();
  g.deps.packet = { sourceHeadSha: 'b'.repeat(40) };
  assert.equal(await runDryRunCheck(g.deps), 'HOLD');
  assert.deepEqual(g.calls, []);
  const h = fixture({ afterDirty: true });
  assert.equal(await runDryRunCheck(h.deps), 'HOLD');
  assert.equal(h.calls.includes('SEAL'), false);
});
test('invalid seal is HOLD; no false release readiness', async () => {
  const f = fixture({ verifyPass: false });
  assert.equal(await runDryRunCheck(f.deps), 'HOLD');
  assert.equal(f.reports.at(-1)[1], 'HOLD');
});
