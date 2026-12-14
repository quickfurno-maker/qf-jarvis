import { z } from 'zod';
import {
  normalizeKnowledgeText,
  normalizeSourceDocument,
  prepareKnowledgeBatch,
  sha256Hex,
  type KnowledgeSourceDocumentInput,
} from '@qf-jarvis/knowledge-ingestion';
import { hasAnishaLeadDeliveryTiming } from '@qf-jarvis/quickfurno-gateway/anisha-lead-policy';

export const OWNER_RAG_DEFAULT_ENABLED = false;
export const OWNER_RAG_CHUNKING = Object.freeze({
  targetChars: 4000,
  maxChars: 4000,
  overlapChars: 0,
  maxChunksPerDocument: 1,
});
export const ownerRagAgentSchema = z.enum(['ANISHA', 'AAROHI']);
const hash = z.string().regex(/^[0-9a-f]{64}$/u);
const head = z.string().regex(/^[0-9a-f]{40}$/u);
const revision = z
  .string()
  .regex(/^knowledge\.quickfurno\.(?:anisha|aarohi)\.rag\.owner\.v[1-9][0-9]{0,5}\.[0-9]{8}$/u);
const ref = z
  .string()
  .min(1)
  .max(256)
  .refine((s) => s === s.trim() && !/[\p{Cc}\p{Cf}]/u.test(s));
const recordSchema = z.strictObject({
  id: z.string().regex(/^(?:anisha|aarohi)\.quickfurno\.rag\.[a-z0-9.-]{1,80}$/u),
  text: z.string().min(1).max(4000),
  sourceRef: ref,
});
export type OwnerApprovedRagRecord = z.infer<typeof recordSchema>;
const corpusSchema = z.strictObject({
  schemaVersion: z.literal(1),
  agent: ownerRagAgentSchema,
  revision,
  reviewStatus: z.literal('OWNER_APPROVED'),
  records: z.array(recordSchema).min(1).max(100),
  corpusSha256: hash,
});
const approvalSchema = z.strictObject({
  schemaVersion: z.literal(1),
  decision: z.literal('ACCEPT'),
  ownerRef: z.literal('owner.quickfurno'),
  agent: ownerRagAgentSchema,
  revision,
  sourceHeadSha: head,
  corpusSha256: hash,
  acceptedAt: z.iso.datetime({ precision: 3 }),
  reviewRef: ref,
  approvedRows: z
    .array(
      z.strictObject({
        id: recordSchema.shape.id,
        rowSha256: hash,
        decision: z.enum(['APPROVE', 'CHANGE']),
        reviewRef: ref,
      }),
    )
    .min(1)
    .max(100),
});
const rollbackSchema = z.strictObject({
  schemaVersion: z.literal(1),
  decision: z.literal('ROLLBACK'),
  ownerRef: z.literal('owner.quickfurno'),
  agent: ownerRagAgentSchema,
  sourceHeadSha: head,
  current: revision,
  previous: revision.nullable(),
  acceptedAt: z.iso.datetime({ precision: 3 }),
  reviewRef: ref,
});
function refuse(): never {
  throw new Error('owner-rag-approval-refused');
}
export function ownerRagRowSha(record: OwnerApprovedRagRecord): string {
  return sha256Hex(
    JSON.stringify({ id: record.id, text: record.text, sourceRef: record.sourceRef }),
  );
}
function ordered(records: readonly OwnerApprovedRagRecord[]) {
  return [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
export function approvedRagCorpusSha(records: readonly OwnerApprovedRagRecord[]): string {
  return sha256Hex(
    JSON.stringify(ordered(records).map(({ id, text, sourceRef }) => ({ id, text, sourceRef }))),
  );
}
function laneRevision(agent: string, value: string): boolean {
  return value.startsWith('knowledge.quickfurno.' + agent.toLowerCase() + '.rag.owner.');
}
export function prepareOwnerRagInput(input: {
  readonly agent: z.infer<typeof ownerRagAgentSchema>;
  readonly sourceHeadSha: string;
  readonly artifact: unknown;
  readonly acceptance: unknown;
  readonly now: string;
}) {
  const corpus = corpusSchema.parse(input.artifact);
  const approval = approvalSchema.parse(input.acceptance);
  const now = Date.parse(input.now);
  const records = ordered(corpus.records);
  if (
    corpus.agent !== input.agent ||
    approval.agent !== input.agent ||
    !laneRevision(input.agent, corpus.revision) ||
    approval.revision !== corpus.revision ||
    approval.sourceHeadSha !== input.sourceHeadSha ||
    approval.corpusSha256 !== corpus.corpusSha256 ||
    approvedRagCorpusSha(records) !== corpus.corpusSha256 ||
    !Number.isFinite(now) ||
    Date.parse(approval.acceptedAt) > now ||
    approval.approvedRows.length !== records.length ||
    new Set(records.map((row) => row.id)).size !== records.length ||
    new Set(approval.approvedRows.map((row) => row.id)).size !== records.length
  )
    refuse();
  const approvals = new Map(approval.approvedRows.map((row) => [row.id, row]));
  for (const record of records) {
    if (
      !record.id.startsWith(input.agent.toLowerCase() + '.quickfurno.rag.') ||
      approvals.get(record.id)?.rowSha256 !== ownerRagRowSha(record) ||
      normalizeKnowledgeText(record.text) !== record.text ||
      /\b(?:NEEDS_OWNER_APPROVAL|REVIEW_REQUIRED|LIVE_CORE_REQUIRED)\b/u.test(record.text) ||
      hasAnishaLeadDeliveryTiming(record.text)
    )
      refuse();
  }
  const version = Number(corpus.revision.split('.').at(-2)?.slice(1));
  if (!Number.isInteger(version) || version < 1 || version > 999999) refuse();
  const rule =
    input.agent === 'ANISHA'
      ? { scope: 'VENDOR' as const, purpose: 'VENDOR_RESPONSE' as const }
      : { scope: 'PROSPECT' as const, purpose: 'PROSPECT_RESPONSE' as const };
  const documents: readonly KnowledgeSourceDocumentInput[] = records.map((row) => ({
    knowledgeId: row.id,
    version,
    topic: input.agent.toLowerCase() + '.owner.rag',
    sourceLayer: 'POLICY_FAQ',
    sourceType: 'FAQ',
    authorityTier: 'APPROVED_BUSINESS_RULE',
    contentFormat: 'PLAIN_TEXT',
    payload: { kind: 'TEXT', text: row.text },
    sourceRef: row.sourceRef,
    sourceRevision: corpus.revision,
    owner: 'quickfurno',
    approvedBy: 'owner.quickfurno',
    approvedAt: approval.acceptedAt,
    effectiveFrom: approval.acceptedAt,
    classification: 'HOSTED_ALLOWED',
    lifecycleState: 'ACTIVE',
    permissions: {
      tenantScope: 'quickfurno',
      allowedAgentScopes: [rule.scope],
      allowedPurposes: [rule.purpose],
    },
  }));
  for (const document of documents) {
    const batch = prepareKnowledgeBatch([document], OWNER_RAG_CHUNKING);
    const normalized = normalizeSourceDocument(document);
    if (batch.chunks.length !== 1 || batch.chunks[0]?.record.content !== normalized.content)
      refuse();
  }
  return {
    binding: {
      agent: input.agent,
      revision: corpus.revision,
      sourceHeadSha: input.sourceHeadSha,
      corpusSha256: corpus.corpusSha256,
      acceptanceSha256: sha256Hex(JSON.stringify(approval)),
      approvedAt: approval.acceptedAt,
      recordCount: records.length,
    },
    records,
    documents,
  };
}
export function diffOwnerRag(
  before: readonly OwnerApprovedRagRecord[],
  after: readonly OwnerApprovedRagRecord[],
) {
  const old = new Map(before.map((row) => [row.id, ownerRagRowSha(row)]));
  const next = new Map(after.map((row) => [row.id, ownerRagRowSha(row)]));
  return {
    added: [...next.keys()].filter((id) => !old.has(id)).sort(),
    changed: [...next.keys()].filter((id) => old.has(id) && old.get(id) !== next.get(id)).sort(),
    removed: [...old.keys()].filter((id) => !next.has(id)).sort(),
    unchanged: [...next.keys()].filter((id) => old.get(id) === next.get(id)).sort(),
  };
}
export function prepareOwnerRagRollback(input: {
  readonly agent: z.infer<typeof ownerRagAgentSchema>;
  readonly sourceHeadSha: string;
  readonly acceptance: unknown;
  readonly now: string;
}) {
  const proof = rollbackSchema.parse(input.acceptance);
  if (
    proof.agent !== input.agent ||
    proof.sourceHeadSha !== input.sourceHeadSha ||
    !laneRevision(input.agent, proof.current) ||
    (proof.previous !== null && !laneRevision(input.agent, proof.previous)) ||
    !Number.isFinite(Date.parse(input.now)) ||
    Date.parse(proof.acceptedAt) > Date.parse(input.now)
  )
    refuse();
  return proof;
}
