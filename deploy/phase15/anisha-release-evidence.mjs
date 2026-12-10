// Pure release evidence checks plus bounded operator file I/O. No provider/DB calls.
// Used only by the explicit held release orchestrator. The serving worker is unchanged.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const HEAD = /^[a-f0-9]{40}$/u;
const SHA = /^[a-f0-9]{64}$/u;
const REV = /^knowledge\.quickfurno\.anisha\.owner\.v1\.[0-9]{8}$/u;
const ID = /^anisha\.quickfurno\.v1\.faq\.ai-20261210-[a-z0-9.-]+$/u;
const RIYA = 'knowledge.quickfurno.riya.owner.v1.20261207';
const fail = () => {
  throw new Error('anisha-release-evidence-refused');
};
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const digest = (x) => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');
const shaString = (x) => typeof x === 'string' && SHA.test(x);
const same = (a, b) => isDeepStrictEqual(a, b);
const canonicalTime = (value) =>
  typeof value === 'string' &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
const exact = (x, keys) =>
  object(x) && Object.keys(x).length === keys.length && keys.every((k) => Object.hasOwn(x, k));

export function seedPlan(records, head) {
  if (
    !HEAD.test(head) ||
    !Array.isArray(records) ||
    records.length !== 20 ||
    !records.every(
      (r) =>
        exact(r, ['id', 'text']) &&
        typeof r.id === 'string' &&
        ID.test(r.id) &&
        typeof r.text === 'string' &&
        r.text.length > 0 &&
        r.text.length <= 4000 &&
        r.text.trim() === r.text &&
        r.text.split('\n').length === 4 &&
        r.text
          .split('\n')
          .slice(1)
          .every((v, i) => v.startsWith(['EN: ', 'HI: ', 'HINGLISH: '][i])) &&
        r.text.split('\n').every((line) => !/[\p{Cc}\p{Cf}]/u.test(line)),
    ) ||
    new Set(records.map((r) => r.id)).size !== 20
  )
    fail();
  const canonical = records.map(({ id, text }) => ({ id, text }));
  return {
    sourceHeadSha: head,
    corpusSha256: digest(canonical),
    storedSha256: digest([...canonical].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))),
    recordCount: 20,
  };
}
export function ownerWorksheet(records, head) {
  const plan = seedPlan(records, head);
  return {
    schemaVersion: 1,
    ownerRef: 'owner.quickfurno',
    reviewRef: null,
    decision: 'REVIEW_REQUIRED',
    sourceHeadSha: head,
    knowledgeRevision: null,
    corpusSha256: plan.corpusSha256,
    recordCount: 20,
    acceptedAt: null,
  };
}
export function acceptedPlan(records, acceptance, head, started, now = Date.now()) {
  const plan = seedPlan(records, head);
  const keys = [
    'schemaVersion',
    'ownerRef',
    'reviewRef',
    'decision',
    'sourceHeadSha',
    'knowledgeRevision',
    'corpusSha256',
    'recordCount',
    'acceptedAt',
  ];
  if (
    !exact(acceptance, keys) ||
    acceptance.schemaVersion !== 1 ||
    acceptance.ownerRef !== 'owner.quickfurno' ||
    acceptance.decision !== 'ACCEPT' ||
    acceptance.sourceHeadSha !== head ||
    acceptance.corpusSha256 !== plan.corpusSha256 ||
    acceptance.recordCount !== 20 ||
    typeof acceptance.knowledgeRevision !== 'string' ||
    !REV.test(acceptance.knowledgeRevision) ||
    typeof acceptance.reviewRef !== 'string' ||
    acceptance.reviewRef.trim() !== acceptance.reviewRef ||
    acceptance.reviewRef.length < 1 ||
    acceptance.reviewRef.length > 500 ||
    /[\p{Cc}\p{Cf}]/u.test(acceptance.reviewRef) ||
    !canonicalTime(acceptance.acceptedAt) ||
    !Number.isFinite(started) ||
    Date.parse(acceptance.acceptedAt) < started ||
    Date.parse(acceptance.acceptedAt) > now
  )
    fail();
  // Same ordered parsed fields as the existing strict Zod acceptance contract.
  const ordered = Object.fromEntries(keys.map((k) => [k, acceptance[k]]));
  return {
    ...plan,
    revision: acceptance.knowledgeRevision,
    acceptedAt: acceptance.acceptedAt,
    acceptanceSha256: digest(ordered),
  };
}
export function checkVendorReceipt(
  receipt,
  { head, role, command, prior, after, checksum, plan = null },
) {
  const results = {
    preflight: ['PREFLIGHT_OK'],
    publish: ['PUBLISHED_INACTIVE', 'ALREADY_SEALED'],
    verify: ['VERIFIED'],
    evaluate: ['FAQ_EVALUATED'],
    seal: ['FAQ_SEALED'],
    activate: ['ACTIVATED'],
  };
  if (
    !object(receipt) ||
    receipt.protocol !== 'qfj.anisha.knowledge-receipt.v1' ||
    receipt.command !== command ||
    !results[command]?.includes(receipt.result) ||
    receipt.sourceHeadSha !== head ||
    receipt.role !== role ||
    receipt.riyaActiveRevisionBefore !== RIYA ||
    receipt.riyaActiveRevisionAfter !== RIYA ||
    receipt.vendorActiveRevisionBefore !== prior ||
    receipt.vendorActiveRevisionAfter !== after ||
    receipt.workerStarted !== false ||
    !shaString(checksum) ||
    receipt.schemaChecksum !== checksum ||
    !canonicalTime(receipt.completedAt)
  )
    fail();
  if (command === 'preflight') {
    if (
      receipt.vendorRevision !== null ||
      receipt.corpusSha256 !== null ||
      receipt.storedSha256 !== null ||
      receipt.acceptanceSha256 !== null ||
      prior !== after ||
      (prior === null
        ? receipt.releaseState !== 'ABSENT' || receipt.documents !== 0
        : !REV.test(prior) || receipt.releaseState !== 'SEALED' || receipt.documents !== 20)
    )
      fail();
  } else {
    if (
      !object(plan) ||
      receipt.vendorRevision !== plan.revision ||
      receipt.corpusSha256 !== plan.corpusSha256 ||
      receipt.storedSha256 !== plan.storedSha256 ||
      receipt.acceptanceSha256 !== plan.acceptanceSha256 ||
      receipt.releaseState !== 'SEALED' ||
      receipt.documents !== 20
    )
      fail();
  }
  return receipt;
}
export function knowledgeReviewWorksheet(plan, evaluation) {
  if (
    !object(evaluation) ||
    evaluation.protocol !== 'qfj.anisha.faq-evaluation.v1' ||
    evaluation.sourceHeadSha !== plan.sourceHeadSha ||
    evaluation.knowledgeRevision !== plan.revision ||
    evaluation.corpusSha256 !== plan.corpusSha256 ||
    evaluation.storedSha256 !== plan.storedSha256 ||
    evaluation.acceptanceSha256 !== plan.acceptanceSha256 ||
    !Array.isArray(evaluation.records) ||
    evaluation.records.length !== 20 ||
    !evaluation.records.every((r) => r.result === 'PASS' && shaString(r.answerSha256)) ||
    evaluation.unknownQuestion !== 'REFUSED' ||
    !canonicalTime(evaluation.evaluatedAt)
  )
    fail();
  return {
    schemaVersion: 1,
    decision: 'REVIEW_REQUIRED',
    reviewerRef: null,
    reviewRef: null,
    sourceHeadSha: plan.sourceHeadSha,
    knowledgeRevision: plan.revision,
    corpusSha256: plan.corpusSha256,
    evaluationSha256: digest(evaluation),
    reviewedAt: null,
  };
}
export function reviewedKnowledgePin(plan, evaluation, review, seal) {
  const worksheet = knowledgeReviewWorksheet(plan, evaluation);
  if (
    !exact(review, Object.keys(worksheet)) ||
    review.schemaVersion !== 1 ||
    typeof review.reviewerRef !== 'string' ||
    review.reviewerRef.trim() !== review.reviewerRef ||
    !review.reviewerRef ||
    typeof review.reviewRef !== 'string' ||
    review.reviewRef.trim() !== review.reviewRef ||
    !review.reviewRef
  )
    fail();
  const orderedReview = Object.fromEntries(Object.keys(worksheet).map((key) => [key, review[key]]));
  if (
    !object(evaluation) ||
    !object(review) ||
    !object(seal) ||
    seal.protocol !== 'qfj.anisha.faq-seal.v1' ||
    seal.mode !== 'EXACT_APPROVED_FAQ_ONLY' ||
    seal.sourceHeadSha !== plan.sourceHeadSha ||
    seal.knowledgeRevision !== plan.revision ||
    seal.corpusSha256 !== plan.corpusSha256 ||
    seal.storedSha256 !== plan.storedSha256 ||
    seal.acceptanceSha256 !== plan.acceptanceSha256 ||
    seal.acceptedAt !== plan.acceptedAt ||
    seal.evaluationSha256 !== digest(evaluation) ||
    seal.reviewSha256 !== digest(orderedReview) ||
    review.decision !== 'ACCEPT' ||
    review.sourceHeadSha !== plan.sourceHeadSha ||
    review.knowledgeRevision !== plan.revision ||
    review.corpusSha256 !== plan.corpusSha256 ||
    review.evaluationSha256 !== digest(evaluation) ||
    review.reviewedAt !== seal.reviewedAt ||
    !canonicalTime(seal.reviewedAt) ||
    !canonicalTime(evaluation.evaluatedAt) ||
    Date.parse(seal.reviewedAt) < Date.parse(evaluation.evaluatedAt)
  )
    fail();
  return {
    revision: plan.revision,
    corpusSha256: plan.corpusSha256,
    storedSha256: plan.storedSha256,
    sealSha256: digest(seal),
  };
}
export function patchCandidate(base, pin) {
  if (
    !object(base) ||
    !object(base.vendorSupport) ||
    (base.vendorSupport.mode ?? 'TICKET_ONLY') !== 'TICKET_ONLY' ||
    base.vendorSupport.knowledge !== undefined ||
    !exact(pin, ['revision', 'corpusSha256', 'storedSha256', 'sealSha256']) ||
    !REV.test(pin.revision) ||
    ![pin.corpusSha256, pin.storedSha256, pin.sealSha256].every(shaString)
  )
    fail();
  return { ...base, vendorSupport: { ...base.vendorSupport, mode: 'AI_ASSISTED', knowledge: pin } };
}
export function checkCandidateDifference(baseline, candidate, enableAi, pin = null) {
  if (
    !object(baseline) ||
    !object(candidate) ||
    !object(baseline.openai) ||
    !object(candidate.openai)
  )
    fail();
  function ordinaryFields(x) {
    const rest = Object.fromEntries(
      Object.entries(x).filter(
        ([key]) => !['revision', 'agentLanes', 'knowledge', 'openai'].includes(key),
      ),
    );
    return {
      ...rest,
      openai: Object.fromEntries(Object.entries(x.openai).filter(([key]) => key !== 'sealFile')),
    };
  }
  const expected = enableAi ? patchCandidate(baseline, pin) : baseline;
  if (!same(ordinaryFields(expected), ordinaryFields(candidate))) fail();
  return true;
}
function read(path) {
  const st = lstatSync(path);
  if (!st.isFile() || st.isSymbolicLink() || st.size < 2 || st.size > 512 * 1024) fail();
  return JSON.parse(readFileSync(path, 'utf8'));
}
function write(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}
function main(args) {
  const [cmd, ...a] = args;
  if (cmd === 'worksheet' && a.length === 3) write(a[2], ownerWorksheet(read(a[0]), a[1]));
  else if (cmd === 'accept' && a.length === 5)
    write(a[4], acceptedPlan(read(a[0]), read(a[1]), a[2], Number(a[3])));
  else if (cmd === 'receipt' && a.length === 8) {
    const [file, head, role, command, prior, after, checksum, plan] = a;
    checkVendorReceipt(read(file), {
      head,
      role,
      command,
      prior: prior === 'NONE' ? null : prior,
      after: after === 'NONE' ? null : after,
      checksum,
      plan: plan === 'NONE' ? null : read(plan),
    });
  } else if (cmd === 'knowledge-review' && a.length === 3)
    write(a[2], knowledgeReviewWorksheet(read(a[0]), read(a[1])));
  else if (cmd === 'extract' && a.length === 2) {
    const receipt = read(a[0]);
    if (!object(receipt.output)) fail();
    write(a[1], receipt.output);
  } else if (cmd === 'pin' && a.length === 5)
    write(a[4], reviewedKnowledgePin(read(a[0]), read(a[1]), read(a[2]), read(a[3])));
  else if (cmd === 'patch' && a.length === 3) write(a[2], patchCandidate(read(a[0]), read(a[1])));
  else if (cmd === 'diff' && a.length === 4)
    checkCandidateDifference(
      read(a[0]),
      read(a[1]),
      a[2] === 'AI_ASSISTED',
      a[3] === 'NONE' ? null : read(a[3]),
    );
  else fail();
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main(process.argv.slice(2));
  } catch {
    process.stderr.write('QFJ_ANISHA_RELEASE_EVIDENCE_REFUSED\n');
    process.exitCode = 1;
  }
}
