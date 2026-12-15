#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(import.meta.dirname, '..');
const MAX_PACKET_BYTES = 4 * 1024 * 1024;
const SHA = /^[0-9a-f]{64}$/u;
const HEAD = /^[0-9a-f]{40}$/u;
const SAFE_ENV = new Set([
  'PATH',
  'HOME',
  'USERPROFILE',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'TEMP',
  'TMP',
  'TMPDIR',
  'LOCALAPPDATA',
  'APPDATA',
  'PNPM_HOME',
  'XDG_CACHE_HOME',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'LANG',
  'LC_ALL',
]);
const safeEnvironment = () => ({
  ...Object.fromEntries(
    [...SAFE_ENV].flatMap((name) =>
      typeof process.env[name] === 'string' ? [[name, process.env[name]]] : [],
    ),
  ),
  CI: 'true',
  TZ: 'UTC',
  NODE_ENV: 'test',
  GIT_OPTIONAL_LOCKS: '0',
});
const EVALUATIONS = Object.freeze([
  'packages/riya-prompts/src/tests',
  'packages/model-evaluation/src/tests',
  'packages/knowledge-index/src/tests/quality.test.ts',
  'packages/governed-memory-foundation/src/tests',
  'packages/postgres-governed-memory-store/src/tests',
  'packages/core-data-tools/src/tests',
  'packages/knowledge-freshness/src/tests',
  'packages/model-intelligence-control/src/tests',
  'packages/semantic-context-engine/src/tests',
  'packages/multimodal-turn-planning/src/tests',
  'packages/governed-agent-handoff/src/tests',
  'packages/digital-twin-simulation/src/tests',
  'packages/jao-action-registry/src/tests',
  'apps/api/src/tests/jf6-core-data-tools.test.ts',
  'apps/api/src/tests/jf6-riya-structured-action-boundary.test.ts',
  'apps/api/src/tests/governed-memory-runtime.test.ts',
  'apps/api/src/tests/knowledge-freshness-coordinator.test.ts',
  'apps/api/src/tests/knowledge-freshness-manifest-source.test.ts',
  'apps/worker/src/tests/jao-action-registry-binding.test.ts',
  'apps/worker/src/tests/jao-maturity-gate.test.ts',
  'packages/jarvis-runtime/src/tests/hybrid-grounding.test.ts',
  'packages/jarvis-runtime/src/tests/jf4-three-agent-rag.test.ts',
  'packages/jarvis-runtime/src/tests/fail-closed.test.ts',
  'apps/api/src/tests/jf4-shared-retrieval-port.test.ts',
  'apps/api/src/tests/jf5b-certification-runner.test.ts',
  'apps/api/src/tests/jf5b-forbidden-claim-matcher.test.ts',
  'apps/api/src/tests/credential-containment.test.ts',
  'apps/api/src/tests/vendor-support-processor.test.ts',
  'apps/api/src/tests/riya-model-release.test.ts',
  'apps/api/src/tests/anisha-conversation-v2-runtime.test.ts',
  'apps/api/src/tests/anisha-v2-serving.test.ts',
  'apps/api/src/tests/anisha-launch-rag-review.test.ts',
  'apps/api/src/tests/anisha-vendor-golden-20261213.test.ts',
  'apps/api/src/tests/owner-rag-input.test.ts',
  'apps/api/src/tests/owner-rag-quality.test.ts',
  'apps/api/src/tests/core-tools-v1-bounded-loop.test.ts',
  'apps/api/src/tests/core-knowledge-export.test.ts',
  'apps/api/src/tests/aarohi-inbound-v2.test.ts',
  'apps/api/src/tests/weekly-quality-report.test.ts',
]);
const step = (name, args) => Object.freeze({ name, args: Object.freeze(args) });
export const RELEASE_CHECK_STEPS = Object.freeze([
  step('TYPECHECK', ['run', 'typecheck']),
  step('BUILD', ['run', 'build']),
  step('UNIT_TESTS', ['run', 'test:unit']),
  step('RELEASE_CHECK_TESTS', [
    'exec',
    'node',
    '--test',
    'scripts/jarvis-release-check.test.mjs',
    'scripts/prepare-anisha-v2-canary.test.mjs',
  ]),
  step('DIST_CONTAINMENT', ['run', 'check:dist-containment']),
  step('EVALUATION_REGRESSION', ['exec', 'vitest', 'run', ...EVALUATIONS]),
]);
/** The injected commands are the fixed repository-local checks above. No
 * command, argument list, environment or path comes from the review packet. */
export async function runDryRunCheck({ packet, head, run, stillExact, verify, report = () => {} }) {
  if (!HEAD.test(head) || !packet || packet.sourceHeadSha !== head || !stillExact(head))
    return 'HOLD';
  for (const entry of RELEASE_CHECK_STEPS) {
    if (!run(entry.args)) {
      report(entry.name, 'HOLD');
      return 'HOLD';
    }
    report(entry.name, 'PASS');
  }
  if (!stillExact(head)) {
    report('SOURCE_HEAD', 'HOLD');
    return 'HOLD';
  }
  try {
    const result = await verify(packet, head);
    if (result.status !== 'PASS') {
      report('SEAL_AND_CI_EVIDENCE', 'HOLD');
      return 'HOLD';
    }
  } catch {
    report('SEAL_AND_CI_EVIDENCE', 'HOLD');
    return 'HOLD';
  }
  report('SEAL_AND_CI_EVIDENCE', 'PASS');
  return 'PASS';
}
function git(args) {
  const result = spawnSync('git', args, {
    cwd: ROOT,
    env: safeEnvironment(),
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0 || result.error) throw new Error('git-check-refused');
  return result.stdout.trim();
}
function readPinnedPacket(path, expectedSha) {
  if (typeof path !== 'string' || !isAbsolute(path) || !SHA.test(expectedSha ?? ''))
    throw new Error('packet-arguments-refused');
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > MAX_PACKET_BYTES)
    throw new Error('packet-file-refused');
  const bytes = readFileSync(path);
  if (
    bytes.length !== stat.size ||
    createHash('sha256').update(bytes).digest('hex') !== expectedSha
  )
    throw new Error('packet-digest-refused');
  const raw = bytes.toString('utf8');
  const packet = JSON.parse(raw);
  // Require exact compact JSON so duplicate keys cannot hide behind JSON.parse.
  if (JSON.stringify(packet) !== raw) throw new Error('packet-json-refused');
  return packet;
}
function runPnpm(args) {
  // Windows needs the command shim. All args originate from fixed source.
  // Never include user-controlled strings in a shell command.
  const result = spawnSync('pnpm', args, {
    cwd: ROOT,
    env: safeEnvironment(),
    shell: process.platform === 'win32',
    stdio: ['ignore', 'ignore', 'ignore'],
    timeout: 20 * 60_000,
  });
  return result.status === 0 && !result.error;
}
async function main(argv) {
  try {
    if (argv.length !== 4 || argv[0] !== '--packet' || argv[2] !== '--sha256')
      throw new Error('arguments-refused');
    const packet = readPinnedPacket(argv[1], argv[3]);
    const head = git(['rev-parse', 'HEAD']);
    const stillExact = (expected) =>
      git(['rev-parse', 'HEAD']) === expected &&
      git(['status', '--porcelain=v1', '--untracked-files=all']) === '';
    return await runDryRunCheck({
      packet,
      head,
      run: runPnpm,
      stillExact,
      verify: async (candidate, expected) => {
        const { verifyDryRunReleasePacket } =
          await import('../apps/api/dist/observability/release-check.js');
        return verifyDryRunReleasePacket(candidate, expected, new Date().toISOString());
      },
      report: (step, status) => console.log(step + '=' + status),
    });
  } catch {
    return 'HOLD';
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await main(process.argv.slice(2));
  console.log('JARVIS_RELEASE_CHECK=' + result);
  process.exitCode = result === 'PASS' ? 0 : 1;
}
