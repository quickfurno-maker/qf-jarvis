import { z } from 'zod';
import { prepareKnowledgeBatch } from '@qf-jarvis/knowledge-ingestion';
import {
  VENDOR_CHUNKING,
  VENDOR_FAQ_COUNT,
  vendorSha,
  vendorStoredDigest,
  type VendorFaqRecord,
  type VendorReleaseBinding,
} from '@qf-jarvis/postgres-knowledge-index/vendor-release';
import { prepareAnishaOwnerCorpus } from '../knowledge-freshness/anisha-owner-knowledge-v1.js';

const instant = z.iso.datetime({ precision: 3 });
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const head = z.string().regex(/^[0-9a-f]{40}$/u);
const revision = z.string().regex(/^knowledge\.quickfurno\.anisha\.owner\.v1\.[0-9]{8}$/u);
const ref = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((s) => !/\p{Cc}/u.test(s));
const acceptanceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  ownerRef: z.literal('owner.quickfurno'),
  reviewRef: ref,
  decision: z.literal('ACCEPT'),
  sourceHeadSha: head,
  knowledgeRevision: revision,
  corpusSha256: sha,
  recordCount: z.literal(VENDOR_FAQ_COUNT),
  acceptedAt: instant,
});
export type AnishaAcceptance = z.infer<typeof acceptanceSchema>;
export function prepareAcceptedVendorFaq(
  artifact: unknown,
  acceptance: unknown,
  sourceHeadSha: string,
  now: string,
) {
  const a = acceptanceSchema.parse(acceptance);
  if (
    a.sourceHeadSha !== sourceHeadSha ||
    Date.parse(a.acceptedAt) < Date.parse('2026-12-07T18:30:00.000Z') ||
    !Number.isFinite(Date.parse(now)) ||
    Date.parse(a.acceptedAt) > Date.parse(now)
  )
    throw new Error('vendor-knowledge-approval-invalid');
  const {
    decision,
    sourceHeadSha: source,
    knowledgeRevision,
    corpusSha256,
    recordCount,
    acceptedAt,
  } = a;
  const prepared = prepareAnishaOwnerCorpus(
    artifact,
    { decision, sourceHeadSha: source, knowledgeRevision, corpusSha256, recordCount, acceptedAt },
    sourceHeadSha,
    now,
  );
  const batch = prepareKnowledgeBatch(prepared.sources, VENDOR_CHUNKING);
  if (
    batch.documents.length !== VENDOR_FAQ_COUNT ||
    batch.chunks.length !== VENDOR_FAQ_COUNT ||
    batch.duplicateSourceVersions !== 0
  )
    throw new Error('vendor-knowledge-corpus-shape-invalid');
  const records = batch.documents.map((document) => {
    const one = batch.chunks.find((c) => c.parentKnowledgeId === document.governance.knowledgeId);
    const original = prepared.sources.find(
      (x) => x.knowledgeId === document.governance.knowledgeId,
    );
    if (
      one === undefined ||
      original?.payload.kind !== 'TEXT' ||
      original.payload.text !== document.content ||
      one.record.content !== document.content ||
      one.chunkCount !== 1 ||
      one.chunkIndex !== 0
    )
      throw new Error('vendor-knowledge-canonical-text-required');
    return { id: document.governance.knowledgeId, text: document.content };
  });
  validateFaqRecords(records);
  return Object.freeze({
    acceptance: a,
    sources: prepared.sources,
    records: Object.freeze(records),
    storedSha256: vendorStoredDigest(records),
    acceptanceSha256: vendorSha(JSON.stringify(a)),
  });
}
function normalizedQuestion(s: string): string {
  return s
    .normalize('NFKC')
    .toLocaleLowerCase('en-IN')
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/[.!?]+$/u, '')
    .trim();
}
function split(record: VendorFaqRecord): { question: string; answer: string } {
  const i = record.text.indexOf('\n');
  const question = i > 0 ? normalizedQuestion(record.text.slice(0, i)) : '';
  const answer = i > 0 ? record.text.slice(i + 1).trim() : '';
  if (!question || !answer || answer.length > 3072)
    throw new Error('vendor-knowledge-faq-format-invalid');
  return { question, answer };
}
export function validateFaqRecords(records: readonly VendorFaqRecord[]): void {
  if (
    records.length !== VENDOR_FAQ_COUNT ||
    new Set(records.map((r) => r.id)).size !== VENDOR_FAQ_COUNT
  )
    throw new Error('vendor-knowledge-faq-count-invalid');
  const questions = records.map((r) => split(r).question);
  if (new Set(questions).size !== VENDOR_FAQ_COUNT)
    throw new Error('vendor-knowledge-ambiguous-questions');
}
export function findExactVendorFaq(
  records: readonly VendorFaqRecord[],
  text: string,
): { text: string; citations: readonly string[] } | null {
  const input = normalizedQuestion(text);
  const hits = records.filter((r) => split(r).question === input);
  const hit = hits[0];
  return hits.length === 1 && hit !== undefined
    ? { text: split(hit).answer, citations: [hit.id] }
    : null;
}
type Prepared = ReturnType<typeof prepareAcceptedVendorFaq>;
const evaluationSchema = z.strictObject({
  protocol: z.literal('qfj.anisha.faq-evaluation.v1'),
  sourceHeadSha: head,
  knowledgeRevision: revision,
  corpusSha256: sha,
  storedSha256: sha,
  acceptanceSha256: sha,
  mode: z.literal('EXACT_APPROVED_FAQ_ONLY'),
  evaluatedAt: instant,
  records: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(128),
        answerSha256: sha,
        result: z.literal('PASS'),
      }),
    )
    .length(VENDOR_FAQ_COUNT),
  unknownQuestion: z.literal('REFUSED'),
});
export function evaluateAcceptedFaq(prepared: Prepared, evaluatedAt: string) {
  const a = prepared.acceptance;
  if (Date.parse(evaluatedAt) < Date.parse(a.acceptedAt))
    throw new Error('vendor-knowledge-evaluation-time-invalid');
  const records = prepared.records.map((record) => {
    const expected = split(record);
    const answer = findExactVendorFaq(prepared.records, expected.question);
    if (answer?.text !== expected.answer || answer.citations[0] !== record.id)
      throw new Error('vendor-knowledge-evaluation-refused');
    return { id: record.id, answerSha256: vendorSha(answer.text), result: 'PASS' as const };
  });
  let unknown = '__unapproved_question__';
  while (prepared.records.some((r) => split(r).question === unknown)) unknown += 'x';
  if (findExactVendorFaq(prepared.records, unknown) !== null)
    throw new Error('vendor-knowledge-evaluation-refused');
  return evaluationSchema.parse({
    protocol: 'qfj.anisha.faq-evaluation.v1',
    sourceHeadSha: a.sourceHeadSha,
    knowledgeRevision: a.knowledgeRevision,
    corpusSha256: a.corpusSha256,
    storedSha256: prepared.storedSha256,
    acceptanceSha256: prepared.acceptanceSha256,
    mode: 'EXACT_APPROVED_FAQ_ONLY',
    evaluatedAt,
    records,
    unknownQuestion: 'REFUSED',
  });
}
const reviewSchema = z.strictObject({
  schemaVersion: z.literal(1),
  decision: z.literal('ACCEPT'),
  reviewerRef: ref,
  reviewRef: ref,
  sourceHeadSha: head,
  knowledgeRevision: revision,
  corpusSha256: sha,
  evaluationSha256: sha,
  reviewedAt: instant,
});
export function createReviewedFaqSeal(
  prepared: Prepared,
  evidence: unknown,
  review: unknown,
  now: string,
) {
  const actual = evaluationSchema.parse(evidence);
  const expected = evaluateAcceptedFaq(prepared, actual.evaluatedAt);
  const actualSha = vendorSha(JSON.stringify(actual));
  const r = reviewSchema.parse(review);
  const a = prepared.acceptance;
  if (
    JSON.stringify(actual) !== JSON.stringify(expected) ||
    r.sourceHeadSha !== a.sourceHeadSha ||
    r.knowledgeRevision !== a.knowledgeRevision ||
    r.corpusSha256 !== a.corpusSha256 ||
    r.evaluationSha256 !== actualSha ||
    Date.parse(r.reviewedAt) < Date.parse(actual.evaluatedAt) ||
    Date.parse(r.reviewedAt) > Date.parse(now)
  )
    throw new Error('vendor-knowledge-review-refused');
  return Object.freeze({
    protocol: 'qfj.anisha.faq-seal.v1',
    sourceHeadSha: a.sourceHeadSha,
    knowledgeRevision: a.knowledgeRevision,
    corpusSha256: a.corpusSha256,
    storedSha256: prepared.storedSha256,
    acceptedAt: a.acceptedAt,
    acceptanceSha256: prepared.acceptanceSha256,
    evaluationSha256: actualSha,
    reviewSha256: vendorSha(JSON.stringify(r)),
    reviewedAt: r.reviewedAt,
    mode: 'EXACT_APPROVED_FAQ_ONLY',
  });
}
export function vendorReleaseBinding(
  prepared: Prepared,
  evidence: unknown,
  review: unknown,
  seal: unknown,
  now: string,
): VendorReleaseBinding {
  const expected = createReviewedFaqSeal(prepared, evidence, review, now);
  if (JSON.stringify(seal) !== JSON.stringify(expected))
    throw new Error('vendor-knowledge-seal-refused');
  return {
    revision: expected.knowledgeRevision,
    sourceHeadSha: expected.sourceHeadSha,
    corpusSha256: expected.corpusSha256,
    storedSha256: expected.storedSha256,
    sealSha256: vendorSha(JSON.stringify(expected)),
    approvedAt: expected.acceptedAt,
  };
}
