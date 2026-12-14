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

import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  seedPlan,
  ownerWorksheet,
  acceptedPlan,
  checkVendorReceipt,
  knowledgeReviewWorksheet,
  reviewedKnowledgePin,
  patchCandidate,
  checkCandidateDifference,
} from '../../deploy/phase15/anisha-release-evidence.mjs';

const head = 'a'.repeat(40);
const checksum = 'b'.repeat(64);
const riya = 'knowledge.quickfurno.riya.owner.v1.20261207';
const revision = 'knowledge.quickfurno.anisha.owner.v1.20261210';
const prior = 'knowledge.quickfurno.anisha.owner.v1.20261208';
const instant = '2026-12-10T11:30:00.000Z';
const now = Date.parse(instant);
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function seed() {
  return Array.from({ length: 20 }, (_, i) => ({
    id: 'anisha.quickfurno.v1.faq.ai-20261210-fixture-' + i,
    text: 'Synthetic question ' + i + '\nEN: test only\nHI: परीक्षण\nHINGLISH: test only',
  }));
}
function evidence() {
  const records = seed();
  const acceptance = {
    ...ownerWorksheet(records, head),
    decision: 'ACCEPT',
    knowledgeRevision: revision,
    reviewRef: 'synthetic owner fixture only',
    acceptedAt: instant,
  };
  const plan = acceptedPlan(records, acceptance, head, now - 1000, now);
  const evaluation = {
    protocol: 'qfj.anisha.faq-evaluation.v1',
    sourceHeadSha: head,
    knowledgeRevision: revision,
    corpusSha256: plan.corpusSha256,
    storedSha256: plan.storedSha256,
    acceptanceSha256: plan.acceptanceSha256,
    mode: 'EXACT_APPROVED_FAQ_ONLY',
    evaluatedAt: instant,
    records: records.map((r) => ({ id: r.id, answerSha256: hash(r.text), result: 'PASS' })),
    unknownQuestion: 'REFUSED',
  };
  const review = {
    ...knowledgeReviewWorksheet(plan, evaluation),
    decision: 'ACCEPT',
    reviewerRef: 'synthetic reviewer only',
    reviewRef: 'synthetic review only',
    reviewedAt: instant,
  };
  const seal = {
    protocol: 'qfj.anisha.faq-seal.v1',
    sourceHeadSha: head,
    knowledgeRevision: revision,
    corpusSha256: plan.corpusSha256,
    storedSha256: plan.storedSha256,
    acceptedAt: instant,
    acceptanceSha256: plan.acceptanceSha256,
    evaluationSha256: hash(evaluation),
    reviewSha256: hash(review),
    reviewedAt: instant,
    mode: 'EXACT_APPROVED_FAQ_ONLY',
  };
  const pin = reviewedKnowledgePin(plan, evaluation, review, seal);
  return { records, acceptance, plan, evaluation, review, seal, pin };
}
function receipt(command, role, before, after, plan = null) {
  const result = {
    preflight: 'PREFLIGHT_OK',
    publish: 'PUBLISHED_INACTIVE',
    verify: 'VERIFIED',
    evaluate: 'FAQ_EVALUATED',
    seal: 'FAQ_SEALED',
    activate: 'ACTIVATED',
  }[command];
  return {
    protocol: 'qfj.anisha.knowledge-receipt.v1',
    command,
    result,
    sourceHeadSha: head,
    vendorRevision: plan?.revision ?? null,
    corpusSha256: plan?.corpusSha256 ?? null,
    storedSha256: plan?.storedSha256 ?? null,
    acceptanceSha256: plan?.acceptanceSha256 ?? null,
    schemaChecksum: checksum,
    role,
    documents: plan === null && before === null ? 0 : 20,
    riyaActiveRevisionBefore: riya,
    riyaActiveRevisionAfter: riya,
    vendorActiveRevisionBefore: before,
    vendorActiveRevisionAfter: after,
    releaseState: plan === null && before === null ? 'ABSENT' : 'SEALED',
    workerStarted: false,
    completedAt: instant,
  };
}
function shell(body, args = [], input = '') {
  const r = spawnSync('bash', ['-c', 'source "$1"; shift\n' + body, 'test', script, ...args], {
    input,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.ifError(r.error);
  return r;
}
test('AI path is explicit and defaults TICKET_ONLY', () => {
  const prefix = ['--execute-reviewed-release', head, '/synthetic/download', '/synthetic/original'];
  for (const [extra, mode] of [
    [[], 'TICKET_ONLY'],
    [['--anisha-ai-assisted'], 'AI_ASSISTED'],
  ]) {
    const r = shell('parse_release_args "$@"; printf "%s" "$RELEASE_VENDOR_MODE"', [
      ...prefix,
      ...extra,
    ]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, mode);
  }
  for (const args of [
    [...prefix, '--skip-review'],
    [...prefix, '--anisha-ai-assisted', '--force'],
    ['--anisha-ai-assisted', ...prefix],
    prefix.slice(0, 3),
  ]) {
    assert.notEqual(shell('parse_release_args "$@"', args).status, 0);
  }
});
test('real default path and explicit AI opt-in retain all 15 steps', () => {
  for (const mode of ['TICKET_ONLY', 'AI_ASSISTED']) {
    const r = shell(
      [
        'RELEASE_VENDOR_MODE="$1"; SOURCE_SHA=synthetic',
        ...ordered.map((n) => n + '(){ printf "%s:%s\\n" "$RELEASE_VENDOR_MODE" ' + n + '; }'),
        'run_release',
      ].join('\n'),
      [mode],
    );
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(
      r.stdout.split('\n').filter((s) => s.startsWith(mode + ':')),
      ordered.map((n) => mode + ':' + n),
    );
  }
});
test('AI mode adds Core-specific gates before any hold mutation; default unchanged', () => {
  for (const mode of ['TICKET_ONLY', 'AI_ASSISTED']) {
    const r = shell(
      'RELEASE_VENDOR_MODE="$1"; BASELINE_DIGEST=fixture; gate(){ printf "%s\\n" "$@"; return 8; }; bash(){ echo MUTATION; }; stop_worker(){ echo MUTATION; }; hold_worker',
      [mode],
    );
    assert.notEqual(r.status, 0);
    assert.doesNotMatch(r.stdout, /MUTATION/);
    for (const key of [
      'admissionPaused',
      'inFlightReconciled',
      'outboxReconciled',
      'exclusiveOperator',
      'spoolSchemaCompatible',
    ])
      assert.match(r.stdout, new RegExp(key));
    assert.equal(r.stdout.includes('anishaAdmissionPaused'), mode === 'AI_ASSISTED');
  }
});
test('AI pointer activation cannot precede its separate real acceptance gate', () => {
  const r = shell(
    'CANDIDATE_DIGEST=fixture; require_hold(){ echo HOLD; }; gate(){ printf "%s\\n" "$@"; return 8; }; anisha_knowledge_cli(){ echo POINTER_WRITE; }; activate_anisha_knowledge',
  );
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /anisha-knowledge-activation-approved/);
  assert.match(r.stdout, /ownerVendorPointerAuthorized/);
  assert.doesNotMatch(r.stdout, /POINTER_WRITE/);
});
test('cosign v2 uses the exact pinned image, read-only and no host socket', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-cosign-fixture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const audit = join(dir, 'audit');
  mkdirSync(audit);
  mkdirSync(join(audit, 'download'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const native = join(bin, 'cosign');
  writeFileSync(native, '#!/bin/bash\nprintf "GitVersion: v2.4.3\\n"\n', { mode: 0o700 });
  const r = shell(
    [
      'AUDIT="$1"; export PATH="$2:$PATH"; shift 2',
      'docker(){ if [[ "$1" == pull ]]; then printf "PULL:%s\\n" "$2" >> "$AUDIT/docker.txt"; return 0; fi; printf "%s\\n" "$@" >> "$AUDIT/docker.txt"; if [[ " $* " == *" version " ]]; then printf "GitVersion: v3.0.6\\n"; fi; }',
      'setup_cosign',
      'cosign_run verify-blob --bundle riya-release-package.sigstore.json --certificate-identity "$IDENTITY" --certificate-oidc-issuer "$ISSUER" riya-release-package.tar.gz',
      'printf "%s" "$COSIGN_MODE"',
    ].join('\n'),
    [audit, bin],
  );
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'CONTAINER');
  const trace = readFileSync(join(audit, 'docker.txt'), 'utf8');
  assert.match(
    trace,
    /ghcr\.io\/sigstore\/cosign\/cosign:v3\.0\.6@sha256:de9c65609e6bde17e6b48de485ee788407c9502fa08b8f4459f595b21f56cd00/,
  );
  assert.match(trace, /--read-only\n/);
  assert.match(trace, /dst=\/verified-input,readonly/);
  assert.match(trace, /--cap-drop\nALL/);
  assert.match(trace, /--certificate-identity\nhttps:\/\/github\.com\/quickfurno-maker\/qf-jarvis/);
  assert.doesNotMatch(trace, /docker\.sock|\/srv\/qf-jarvis\/secrets/);
  assert.equal(readFileSync(join(audit, 'cosign-mode.txt'), 'utf8').trim(), 'CONTAINER');
});
test('native v3 remains selected and verification failure does not try fallback', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-native-fixture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'cosign'),
    '#!/bin/bash\nif [[ "$1" == version ]]; then printf "GitVersion: v3.0.6\\n"; else exit 7; fi\n',
    { mode: 0o700 },
  );
  const r = shell(
    'AUDIT="$1"; export PATH="$2:$PATH"; docker(){ echo UNEXPECTED_DOCKER; return 1; }; setup_cosign; cosign_run verify-blob fixture; echo BAD_SUCCESS',
    [dir, bin],
  );
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /UNEXPECTED_DOCKER|BAD_SUCCESS/);
  assert.equal(readFileSync(join(dir, 'cosign-mode.txt'), 'utf8').trim(), 'NATIVE');
});
test('pinned container version mismatch refuses', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-bad-version-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'cosign'), '#!/bin/bash\nprintf "GitVersion: v2.4.3\\n"\n', {
    mode: 0o700,
  });
  const r = shell(
    'AUDIT="$1"; export PATH="$2:$PATH"; docker(){ if [[ "$1" == pull ]]; then return 0; fi; printf "GitVersion: v2.4.3\\n"; }; setup_cosign; echo BAD_SUCCESS',
    [dir, bin],
  );
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /BAD_SUCCESS/);
});
test('separate seed worksheet is never owner approval', () => {
  const records = seed();
  const sheet = ownerWorksheet(records, head);
  assert.equal(sheet.decision, 'REVIEW_REQUIRED');
  assert.equal(sheet.acceptedAt, null);
  assert.equal(sheet.knowledgeRevision, null);
  assert.equal(sheet.corpusSha256, hash(records));
  assert.throws(() => acceptedPlan(records, sheet, head, now - 1000, now));
});
test('accepted Anisha corpus has exact source and canonical stored digest', () => {
  const e = evidence();
  assert.equal(e.plan.corpusSha256, hash(e.records));
  assert.equal(
    e.plan.storedSha256,
    hash([...e.records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))),
  );
  assert.equal(e.plan.revision, revision);
  assert.equal(e.pin.sealSha256, hash(e.seal));
});
for (const [label, mutate] of [
  ['wrong source', (a) => ({ ...a, sourceHeadSha: 'f'.repeat(40) })],
  ['wrong corpus', (a) => ({ ...a, corpusSha256: 'f'.repeat(64) })],
  ['future review', (a) => ({ ...a, acceptedAt: new Date(now + 1).toISOString() })],
  ['stale approval', (a) => ({ ...a, acceptedAt: new Date(now - 1001).toISOString() })],
  ['not owner', (a) => ({ ...a, ownerRef: 'other' })],
  ['wrong lane', (a) => ({ ...a, knowledgeRevision: riya })],
  ['unreviewed', (a) => ({ ...a, decision: 'REVIEW_REQUIRED' })],
  ['extra approval field', (a) => ({ ...a, override: true })],
]) {
  test('reject ' + label, () => {
    const e = evidence();
    assert.throws(() => acceptedPlan(e.records, mutate(e.acceptance), head, now - 1000, now));
  });
}
test('reject Riya records and duplicate vendor IDs', () => {
  const records = seed();
  assert.throws(() =>
    seedPlan([{ ...records[0], id: 'riya.quickfurno.v1.pricing' }, ...records.slice(1)], head),
  );
  assert.throws(() => seedPlan([records[1], ...records.slice(1)], head));
});
test('both preflight roles must prove the same pointer and exact schema', () => {
  for (const p of [null, prior]) {
    for (const role of ['qf_jarvis_runtime', 'qf_jarvis_knowledge_ingestor']) {
      const r = receipt('preflight', role, p, p);
      const args = { head, role, command: 'preflight', prior: p, after: p, checksum };
      assert.equal(checkVendorReceipt(r, args), r);
      assert.throws(() => checkVendorReceipt({ ...r, vendorActiveRevisionAfter: revision }, args));
      assert.throws(() => checkVendorReceipt({ ...r, schemaChecksum: 'f'.repeat(64) }, args));
      assert.throws(() => checkVendorReceipt({ ...r, role: 'wrong' }, args));
    }
  }
});
test('publish remains inactive and activation requires the exact prior CAS and unchanged Riya', () => {
  const e = evidence();
  for (const command of ['publish', 'verify', 'evaluate', 'seal', 'activate']) {
    const role =
      command === 'publish' || command === 'activate'
        ? 'qf_jarvis_knowledge_ingestor'
        : 'qf_jarvis_runtime';
    const after = command === 'activate' ? revision : prior;
    const r = receipt(command, role, prior, after, e.plan);
    const args = { head, role, command, prior, after, checksum, plan: e.plan };
    assert.equal(checkVendorReceipt(r, args), r);
    for (const patch of [
      { riyaActiveRevisionAfter: revision },
      { vendorActiveRevisionBefore: null },
      { storedSha256: 'f'.repeat(64) },
      { documents: 19 },
      { workerStarted: true },
    ]) {
      assert.throws(() => checkVendorReceipt({ ...r, ...patch }, args));
    }
  }
});
test('FAQ review worksheet requires genuine review, exact evaluation and seal', () => {
  const e = evidence();
  assert.equal(knowledgeReviewWorksheet(e.plan, e.evaluation).decision, 'REVIEW_REQUIRED');
  assert.throws(() =>
    reviewedKnowledgePin(
      e.plan,
      e.evaluation,
      knowledgeReviewWorksheet(e.plan, e.evaluation),
      e.seal,
    ),
  );
  assert.throws(() =>
    reviewedKnowledgePin(
      e.plan,
      { ...e.evaluation, records: e.evaluation.records.slice(1) },
      e.review,
      e.seal,
    ),
  );
  assert.throws(() =>
    reviewedKnowledgePin(e.plan, e.evaluation, e.review, {
      ...e.seal,
      reviewSha256: 'f'.repeat(64),
    }),
  );
  assert.throws(() =>
    reviewedKnowledgePin(e.plan, e.evaluation, e.review, {
      ...e.seal,
      sourceHeadSha: 'f'.repeat(40),
    }),
  );
});
test('AI candidate preserves Riya, signing identities and unrelated private fields', () => {
  const e = evidence();
  const baseline = {
    revision: 'old',
    agentLanes: ['RIYA', 'ANISHA'],
    knowledge: { mode: 'HYBRID', revision: riya },
    openai: { sealFile: '/run/secrets/old', credentialFile: '/run/secrets/provider.key' },
    quickfurno: { keyId: 'synthetic-riya' },
    vendorSupport: {
      mode: 'TICKET_ONLY',
      requestKey: { keyId: 'synthetic-vendor', privateKeyFile: '/run/secrets/vendor.key' },
      gatewaySigningIdentity: { keyId: 'synthetic-gateway', spkiSha256: 'd'.repeat(64) },
    },
    database: { tls: { mode: 'verify-full' } },
  };
  const base = structuredClone(baseline);
  const candidate = patchCandidate(
    { ...baseline, revision: head, openai: { ...baseline.openai, sealFile: '/run/secrets/new' } },
    e.pin,
  );
  assert.deepEqual(baseline, base);
  assert.equal(candidate.vendorSupport.mode, 'AI_ASSISTED');
  assert.deepEqual(candidate.vendorSupport.knowledge, e.pin);
  assert.ok(checkCandidateDifference(baseline, candidate, true, e.pin));
  assert.ok(checkCandidateDifference(baseline, base, false));
  assert.throws(() => checkCandidateDifference(baseline, candidate, false));
  assert.throws(() =>
    checkCandidateDifference(
      baseline,
      { ...candidate, quickfurno: { keyId: 'changed' } },
      true,
      e.pin,
    ),
  );
  assert.throws(() =>
    checkCandidateDifference(
      baseline,
      {
        ...candidate,
        vendorSupport: { ...candidate.vendorSupport, requestKey: { keyId: 'changed' } },
      },
      true,
      e.pin,
    ),
  );
  assert.throws(() => patchCandidate(candidate, e.pin));
  assert.throws(() => patchCandidate({ openai: {} }, e.pin));
});
test('actual evidence helper CLI writes only new files and refuses overwrite', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-evidence-fixture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = fileURLToPath(
    new URL('../../deploy/phase15/anisha-release-evidence.mjs', import.meta.url),
  );
  const e = evidence();
  const write = (name, v) => {
    const p = join(dir, name);
    writeFileSync(p, JSON.stringify(v));
    return p;
  };
  const run = (...args) =>
    spawnSync(process.execPath, [path, ...args], { encoding: 'utf8', timeout: 10000 });
  const seedPath = write('seed.json', e.records);
  const evaluation = write('evaluation.json', e.evaluation);
  const plan = write('plan.json', e.plan);
  const worksheet = join(dir, 'worksheet.json');
  const review = join(dir, 'review.json');
  assert.equal(run('worksheet', seedPath, head, worksheet).status, 0);
  assert.equal(run('worksheet', seedPath, head, worksheet).status, 1);
  assert.equal(run('knowledge-review', plan, evaluation, review).status, 0);
  assert.equal(JSON.parse(readFileSync(review, 'utf8')).decision, 'REVIEW_REQUIRED');
  const receiptPath = write('receipt.json', { output: e.evaluation });
  const extracted = join(dir, 'extracted.json');
  assert.equal(run('extract', receiptPath, extracted).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(extracted, 'utf8')), e.evaluation);
});

test('no native cosign also selects pinned v3.0.6', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-no-native-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  // Only the grep dependency is needed for the fake container version check.
  writeFileSync(join(bin, 'grep'), '#!/bin/bash\nexec /bin/grep "$@"\n', { mode: 0o700 });
  const r = shell(
    'AUDIT="$1"; export PATH="$2"; docker(){ if [[ "$1" == pull ]]; then return 0; fi; printf "GitVersion: v3.0.6\\n"; }; setup_cosign; printf "%s" "$COSIGN_MODE"',
    [dir, bin],
  );
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'CONTAINER');
});
test('vendor publication refuses before any DB command when the separate gate declines', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-publication-gate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const work = join(dir, 'work'),
    audit = join(dir, 'audit');
  mkdirSync(work);
  mkdirSync(audit);
  for (const path of [
    'anisha-records.json',
    'anisha-owner-acceptance.json',
    'anisha-preflight-ingestor/anisha-knowledge-preflight.json',
    'anisha-preflight-runtime/anisha-knowledge-preflight.json',
  ]) {
    const parent = join(work, path).split('/').slice(0, -1).join('/');
    mkdirSync(parent, { recursive: true });
    writeFileSync(join(work, path), '{}');
  }
  const r = shell(
    'WORK="$1"; AUDIT="$2"; require_hold(){ echo HELD; }; gate(){ printf "%s\\n" "$@"; return 8; }; anisha_knowledge_cli(){ echo UNEXPECTED_DB_COMMAND; }; publish_anisha_knowledge',
    [work, audit],
  );
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /anisha-publication-approved/);
  assert.match(r.stdout, /ownerKnowledgeAccepted/);
  assert.doesNotMatch(r.stdout, /UNEXPECTED_DB_COMMAND/);
});
test('actual Anisha model gate refuses before seal creation if reviewer declines', () => {
  const r = shell(
    [
      'NETWORK=synthetic; WORKER_REF=synthetic; WORK=/synthetic; SOURCE_SHA=synthetic',
      'require_hold(){ echo HELD; }',
      'qfj_tool(){ printf "MODEL:%s\\n" "$*"; }',
      'wait_file(){ printf "REVIEW:%s\\n" "$1"; return 8; }',
      'seal_anisha_model',
    ].join('\n'),
  );
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /--anisha-support evaluate --run-live-evaluation/);
  assert.match(r.stdout, /REVIEW:\/synthetic\/anisha-model-review.json/);
  assert.doesNotMatch(r.stdout, /--anisha-support seal/);
});

test('release host preflight needs only the nine agreed commands and no jq', () => {
  const source = readFileSync(script, 'utf8');
  assert.doesNotMatch(source, /jq/u);
  assert.match(
    source,
    /for c in bash docker node sha256sum tar awk flock stat realpath; do command -v/u,
  );
});
test('Node host JSON checks preserve each release gate and refuse malformed or negative evidence', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qfj-host-json-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'evidence.json');
  const goodHead = 'a'.repeat(40),
    sum = 'b'.repeat(64),
    rev = 'knowledge.quickfurno.riya.owner.v1.20261207',
    time = '2026-12-10T12:00:00.000Z';
  const call = (op, value, ...args) => {
    writeFileSync(path, JSON.stringify(value));
    return shell('release_json "$@"', [op, path, ...args]);
  };
  const manifest = {
    system: 'JARVIS',
    sourceSha: goodHead,
    images: ['jarvis-gateway', 'jarvis-os', 'jarvis-worker'].map((role, i) => ({
      role,
      sourceSha: goodHead,
      ref: 'ghcr.io/quickfurno-maker/qf-' + role + '@sha256:' + String(i + 1).repeat(64),
    })),
  };
  const gate = {
    decision: 'ACCEPT',
    sourceHeadSha: goodHead,
    gate: 'config-reviewed',
    evidenceSha256: sum,
    reviewRef: 'review-fixture',
    acceptedAt: time,
    checks: { one: true, two: true },
  };
  const packageData = {
    sourceHeadSha: goodHead,
    controllerChecksumsSha256: sum,
    files: [
      { path: 'docs/operations/anisha-ai-seed.REVIEW_REQUIRED.json' },
      { path: 'deploy/phase15/anisha-release-evidence.mjs' },
    ],
  };
  const config = {
    revision: goodHead,
    knowledge: { mode: 'HYBRID', revision: rev },
    agentLanes: ['RIYA', 'ANISHA'],
    openai: { sealFile: '/run/secrets/openai-v1-production-seal.json' },
    vendorSupport: { mode: 'TICKET_ONLY' },
  };
  const owner = {
    schemaVersion: 1,
    decision: 'ACCEPT',
    ownerRef: 'owner.quickfurno',
    sourceHeadSha: goodHead,
    knowledgeRevision: rev,
    corpusSha256: sum,
    reviewRef: 'fixture',
    acceptedAt: time,
  };
  const receipt = {
    sourceHeadSha: goodHead,
    databaseRole: 'qf_jarvis_runtime',
    result: 'VERIFIED',
    knowledgeRevision: rev,
    corpusSha256: sum,
    releaseState: 'SEALED',
    activeRevisionBefore: rev,
    activeRevisionAfter: rev,
    documents: 11,
    schemaChecksum: sum,
    workerStarted: false,
    chunks: 11,
    acceptedAt: time,
    acceptanceSha256: null,
    embeddingModelRef: 'text-embedding-3-small',
    embeddingDimension: 1536,
  };
  const mounts = [
    '/var/run/qfj-control',
    '/run/secrets/qf-jarvis-whatsapp-worker.json',
    '/run/secrets/openai-v1-production-seal.json',
  ].map((Destination) => ({ Destination, RW: false }));
  const checks = [
    ['manifest', manifest, { ...manifest, images: manifest.images.slice(1) }, [goodHead]],
    [
      'manifest',
      manifest,
      {
        ...manifest,
        images: [
          ...manifest.images.slice(0, 2),
          { ...manifest.images[2], sourceSha: 'c'.repeat(40) },
        ],
      },
      [goodHead],
    ],
    [
      'gate',
      gate,
      { ...gate, checks: { one: true, two: false } },
      [goodHead, 'config-reviewed', sum, 'one', 'two'],
    ],
    [
      'gate',
      gate,
      { ...gate, acceptedAt: 'invalid' },
      [goodHead, 'config-reviewed', sum, 'one', 'two'],
    ],
    [
      'bundle',
      { mediaType: 'application/vnd.dev.sigstore.bundle.v0.3+json' },
      { mediaType: 'other' },
      [],
    ],
    ['package', packageData, { ...packageData, controllerChecksumsSha256: 'x' }, [goodHead]],
    ['closure', packageData, { controllerChecksumsSha256: null }, []],
    [
      'image',
      manifest,
      { ...manifest, images: [...manifest.images, manifest.images[2]] },
      ['jarvis-worker'],
    ],
    ['images', manifest, { images: [] }, []],
    ['anisha-package', packageData, { files: [] }, []],
    ['slot', { activeSlot: 'blue' }, { activeSlot: 'red' }, []],
    ['source', manifest, { sourceSha: 'bad' }, []],
    ['baseline', config, { ...config, vendorSupport: { mode: 'AI_ASSISTED' } }, [goodHead, rev]],
    ['seal-source', { sourceHeadSha: goodHead }, { sourceHeadSha: 'wrong' }, [goodHead]],
    [
      'anisha-baseline',
      config,
      { ...config, vendorSupport: { ...config.vendorSupport, knowledge: null } },
      [],
    ],
    ['owner', owner, { ...owner, decision: 'REVIEW_REQUIRED' }, [goodHead, rev, sum]],
    [
      'vendor-revision',
      { revision: 'knowledge.quickfurno.anisha.owner.v1.20261210' },
      { revision: rev },
      [],
    ],
    ['vendor-pointer', { vendorActiveRevisionAfter: null }, { vendorActiveRevisionAfter: 123 }, []],
    ['operator-config', { sourceHeadSha: 'old', private: 'synthetic' }, null, [goodHead]],
    [
      'riya-receipt',
      receipt,
      { ...receipt, activeRevisionAfter: 'other' },
      [goodHead, rev, sum, 'qf_jarvis_runtime', 'VERIFIED', time],
    ],
    [
      'riya-receipt',
      receipt,
      { ...receipt, embeddingDimension: 1 },
      [goodHead, rev, sum, 'qf_jarvis_runtime', 'VERIFIED', time],
    ],
    ['schema-checksum', receipt, { schemaChecksum: 'bad' }, []],
    ['candidate', config, { ...config, agentLanes: ['RIYA', 'ANISHA', 'AAROHI'] }, [goodHead, rev]],
    [
      'capabilities',
      {
        automaticWorkerActivation: false,
        heldCommands: ['promote-held', 'rollback-held', 'restore-current-held'],
      },
      { automaticWorkerActivation: true, heldCommands: [] },
      [],
    ],
    [
      'mounts',
      mounts,
      [...mounts, { Destination: '/run/secrets/knowledge-ingestor.json', RW: false }],
      [],
    ],
    ['mounts', mounts, mounts.map((x) => ({ ...x, RW: true })), []],
    ['original-approval', owner, { ...owner, corpusSha256: 'wrong' }, [rev, sum]],
  ];
  for (const [op, yes, no, args] of checks) {
    assert.equal(call(op, yes, ...args).status, 0, op);
    const refused = call(op, no, ...args);
    assert.notEqual(refused.status, 0, op + ' must fail');
    assert.match(refused.stderr, /QFJ_RELEASE_JSON_REFUSED/u);
  }
  for (const extra of [
    { anishaV2: { enabled: true } },
    { coreToolsV1: { JARVIS_CORE_TOOLS_MODE: 'production' } },
    { coreToolsV1: { JARVIS_CORE_TOOLS_MODE: 'OFF', flags: { READ_CLIENT_ENQUIRY_STATUS: true } } },
    { decisionIntelligence: { mode: 'SHADOW' } },
  ]) {
    assert.notEqual(call('baseline', { ...config, ...extra }, goodHead, rev).status, 0);
    assert.notEqual(call('candidate', { ...config, ...extra }, goodHead, rev).status, 0);
  }
  // Non-object vendor support must never be interpreted as default TICKET_ONLY.
  for (const vendorSupport of ['TICKET_ONLY', [], 0, true]) {
    const invalid = { ...config, vendorSupport };
    assert.notEqual(call('baseline', invalid, goodHead, rev).status, 0);
    assert.notEqual(call('anisha-baseline', invalid).status, 0);
  }
  writeFileSync(path, '{not json');
  assert.notEqual(shell('release_json "$@"', ['source', path]).status, 0);
  const pipe = shell(
    'release_json capabilities -',
    [],
    JSON.stringify({
      automaticWorkerActivation: false,
      heldCommands: ['promote-held', 'rollback-held', 'restore-current-held'],
    }),
  );
  assert.equal(pipe.status, 0, pipe.stderr);
  assert.equal(call('vendor-pointer', { vendorActiveRevisionAfter: null }).stdout.trim(), 'NONE');
  assert.equal(call('image', manifest, 'jarvis-worker').stdout.trim(), manifest.images[2].ref);
  assert.equal(
    JSON.parse(
      call('operator-config', { sourceHeadSha: 'old', private: 'synthetic' }, goodHead).stdout,
    ).sourceHeadSha,
    goodHead,
  );
});

test('new launch evidence gates retain the 15-step order and refuse before mutation', () => {
  const accepted = shell(
    'PACKAGE=/synthetic; sha(){ echo fixture; }; gate(){ printf "%s\\n" "$@"; return 8; }; install(){ echo UNEXPECTED_MUTATION; }; accept_owner',
    [],
  );
  assert.notEqual(accepted.status, 0);
  for (const field of [
    'release-ci-reviewed',
    'exactHeadCiGreen',
    'mandatoryRedTeamGreen',
    'corePeerCompatibilityReviewed',
  ]) {
    assert.match(accepted.stdout, new RegExp(field, 'u'));
  }
  assert.doesNotMatch(accepted.stdout, /UNEXPECTED_MUTATION/u);
  const drift = shell(
    'BASELINE_DIGEST=fixture; gate(){ return 0; }; recheck_baseline(){ echo DRIFT; return 1; }; bash(){ echo UNEXPECTED_MUTATION; }; stop_worker(){ echo UNEXPECTED_MUTATION; }; hold_worker',
    [],
  );
  assert.notEqual(drift.status, 0);
  assert.match(drift.stdout, /DRIFT/u);
  assert.doesNotMatch(drift.stdout, /UNEXPECTED_MUTATION/u);
  const source = readFileSync(script, 'utf8');
  for (const field of [
    'riyaLive01GreetingPassed',
    'riyaLive02HindiDiscoveryPassed',
    'riyaLive03SmallTalkPassed',
    'riyaLive04NoMenuLoopPassed',
    'riyaFirstContactTextOnlyVerified',
  ]) {
    assert.ok(source.includes(field));
  }
});
