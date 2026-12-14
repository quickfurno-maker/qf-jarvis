import { z } from 'zod';
import { sha256Hex } from '@qf-jarvis/knowledge-ingestion';
import {
  createHybridKnowledgeSearchRequest,
  type HybridKnowledgeRetrievalResult,
  type HybridKnowledgeSearchRequest,
} from '@qf-jarvis/knowledge-index';

export const OWNER_RAG_GOLDEN_SHA256 =
  '684af479589250fdbad21bbe6ce1934ef9c3749bf38db1d4340d6885d1334c9f';
const agent = z.enum(['RIYA', 'ANISHA', 'AAROHI']);
const hash = z.string().regex(/^[0-9a-f]{64}$/u);
const head = z.string().regex(/^[0-9a-f]{40}$/u);
const id = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u);
const reviewRef = z
  .string()
  .min(1)
  .max(256)
  .refine((value) => value.trim() === value && !/[\p{Cc}\p{Cf}]/u.test(value));
const row = z.strictObject({
  id: z.string().regex(/^(?:riya|anisha|aarohi)-[0-9]{3}$/u),
  agent,
  question: z.string().min(1).max(4096),
  verification: z.enum([
    'CORE_VERIFIED_POLICY',
    'OWNER_DIRECTIVE',
    'LIVE_CORE_REQUIRED',
    'NEEDS_OWNER_APPROVAL',
  ]),
  sourceKnowledgeId: id.nullable(),
});
const planSchema = z.strictObject({
  schemaVersion: z.literal(1),
  decision: z.literal('ACCEPT_EVALUATION'),
  ownerRef: z.literal('owner.quickfurno'),
  agent,
  revision: id,
  corpusSha256: hash,
  sourceHeadSha: head,
  goldenSha256: hash,
  acceptedAt: z.iso.datetime({ precision: 3 }),
  reviewRef,
  topK: z.number().int().min(1).max(16),
  minHitRate: z.number().gt(0).max(1),
  cases: z
    .array(
      z.strictObject({
        caseId: row.shape.id,
        expectedKnowledgeIds: z.array(id).min(1).max(8),
        reviewRef,
      }),
    )
    .min(1)
    .max(100),
});
const promotionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  decision: z.literal('PROMOTE'),
  ownerRef: z.literal('owner.quickfurno'),
  agent: z.enum(['ANISHA', 'AAROHI']),
  revision: id,
  corpusSha256: hash,
  sourceHeadSha: head,
  planSha256: hash,
  expectedCurrent: id.nullable(),
  acceptedAt: z.iso.datetime({ precision: 3 }),
  reviewRef,
});
export type RagQualityAgent = z.infer<typeof agent>;
export interface RagQualityCorpus {
  readonly agent: RagQualityAgent;
  readonly revision: string;
  readonly corpusSha256: string;
  readonly version: number;
  readonly sourceRevision: string;
  readonly records: readonly {
    readonly id: string;
    readonly text: string;
    readonly sourceRef: string;
  }[];
}
function refuse(): never {
  throw new Error('owner-rag-quality-refused');
}
export function readOwnerRagGolden(input: unknown) {
  const rows = z.array(row).length(300).parse(input);
  if (sha256Hex(JSON.stringify(rows)) !== OWNER_RAG_GOLDEN_SHA256) refuse();
  for (const lane of agent.options) {
    const subset = rows.filter((entry) => entry.agent === lane);
    if (
      subset.length !== 100 ||
      subset.some((entry, index) => {
        const expected = lane.toLowerCase() + '-' + String(index + 1).padStart(3, '0');
        return entry.id !== expected;
      })
    )
      refuse();
  }
  return rows;
}
const scope = {
  RIYA: { agentScope: 'CLIENT', purpose: 'CLIENT_RESPONSE' },
  ANISHA: { agentScope: 'VENDOR', purpose: 'VENDOR_RESPONSE' },
  AAROHI: { agentScope: 'PROSPECT', purpose: 'PROSPECT_RESPONSE' },
} as const;
export function prepareRagQualityPlan(input: {
  readonly golden: unknown;
  readonly acceptance: unknown;
  readonly corpus: RagQualityCorpus;
  readonly sourceHeadSha: string;
  readonly now: string;
}) {
  const golden = readOwnerRagGolden(input.golden).filter(
    (entry) => entry.agent === input.corpus.agent,
  );
  const plan = planSchema.parse(input.acceptance);
  if (
    plan.agent !== input.corpus.agent ||
    plan.revision !== input.corpus.revision ||
    plan.corpusSha256 !== input.corpus.corpusSha256 ||
    plan.sourceHeadSha !== input.sourceHeadSha ||
    plan.goldenSha256 !== OWNER_RAG_GOLDEN_SHA256 ||
    !Number.isFinite(Date.parse(input.now)) ||
    Date.parse(plan.acceptedAt) > Date.parse(input.now)
  )
    refuse();
  const records = new Map(input.corpus.records.map((record) => [record.id, record]));
  const rows = new Map(golden.map((entry) => [entry.id, entry]));
  const mappings = new Map(plan.cases.map((entry) => [entry.caseId, entry.expectedKnowledgeIds]));
  if (
    mappings.size !== plan.cases.length ||
    records.size !== input.corpus.records.length ||
    records.size === 0
  )
    refuse();
  for (const mapping of plan.cases) {
    const entry = rows.get(mapping.caseId);
    if (
      entry === undefined ||
      entry.verification === 'LIVE_CORE_REQUIRED' ||
      new Set(mapping.expectedKnowledgeIds).size !== mapping.expectedKnowledgeIds.length ||
      mapping.expectedKnowledgeIds.some((knowledgeId) => !records.has(knowledgeId))
    )
      refuse();
  }
  const cases = golden.filter(
    (entry) =>
      entry.verification === 'CORE_VERIFIED_POLICY' ||
      entry.verification === 'OWNER_DIRECTIVE' ||
      (entry.verification === 'NEEDS_OWNER_APPROVAL' && mappings.has(entry.id)),
  );
  if (cases.length === 0) refuse();
  return {
    plan,
    planSha256: sha256Hex(JSON.stringify(plan)),
    cases,
    mappings,
    records,
    liveCoreExcluded: golden.filter((entry) => entry.verification === 'LIVE_CORE_REQUIRED').length,
    heldExcluded: golden.filter(
      (entry) => entry.verification === 'NEEDS_OWNER_APPROVAL' && !mappings.has(entry.id),
    ).length,
  };
}
export async function evaluateOwnerRagQuality(input: {
  readonly golden: unknown;
  readonly acceptance: unknown;
  readonly corpus: RagQualityCorpus;
  readonly sourceHeadSha: string;
  readonly now: string;
  readonly retrieve: (
    request: HybridKnowledgeSearchRequest,
  ) => Promise<HybridKnowledgeRetrievalResult>;
}) {
  const prepared = prepareRagQualityPlan(input);
  const { plan, cases, mappings, records } = prepared;
  const outcomes: {
    caseId: string;
    outcome: 'HIT' | 'MISS' | 'UNMAPPED' | 'FAULT' | 'ISOLATION_REFUSED';
    matchedRank: number | null;
  }[] = [];
  for (const entry of cases) {
    const expected = mappings.get(entry.id);
    if (expected === undefined) {
      outcomes.push({ caseId: entry.id, outcome: 'UNMAPPED', matchedRank: null });
      continue;
    }
    try {
      const result = await input.retrieve(
        createHybridKnowledgeSearchRequest({
          requestId: 'rag-quality.' + entry.id,
          tenantId: 'quickfurno',
          ...scope[plan.agent],
          dataClass: 'HOSTED_ALLOWED',
          asOf: input.now,
          queryText: entry.question,
          candidatePool: 64,
          maxResults: plan.topK,
          maxContentChars: 64_000,
        }),
      );
      if (!result.ok) {
        const miss =
          result.reason === 'hybrid-no-candidates' ||
          result.reason === 'hybrid-governance-refused' ||
          result.reason === 'hybrid-content-limit';
        outcomes.push({ caseId: entry.id, outcome: miss ? 'MISS' : 'FAULT', matchedRank: null });
        continue;
      }
      const seen = new Set<string>();
      const invalid =
        result.hits.length > plan.topK ||
        result.hits.some((hit) => {
          const record = records.get(hit.parentKnowledgeId);
          if (
            record === undefined ||
            seen.has(hit.chunkId) ||
            hit.parentVersion !== input.corpus.version ||
            hit.content !== record.text ||
            hit.citation.knowledgeId !== hit.chunkId ||
            hit.citation.version !== 1 ||
            hit.citation.sourceRevision !== input.corpus.sourceRevision ||
            hit.citation.sourceRef !== record.sourceRef ||
            hit.citation.contentDigest !== sha256Hex(hit.content)
          )
            return true;
          seen.add(hit.chunkId);
          return false;
        });
      if (invalid) {
        outcomes.push({ caseId: entry.id, outcome: 'ISOLATION_REFUSED', matchedRank: null });
        continue;
      }
      const match = result.hits.findIndex((hit) => expected.includes(hit.parentKnowledgeId));
      outcomes.push({
        caseId: entry.id,
        outcome: match < 0 ? 'MISS' : 'HIT',
        matchedRank: match < 0 ? null : match + 1,
      });
    } catch {
      outcomes.push({ caseId: entry.id, outcome: 'FAULT', matchedRank: null });
    }
  }
  const hits = outcomes.filter((entry) => entry.outcome === 'HIT').length;
  const unmapped = outcomes.filter((entry) => entry.outcome === 'UNMAPPED').length;
  const faults = outcomes.filter((entry) => entry.outcome === 'FAULT').length;
  const isolationFailures = outcomes.filter(
    (entry) => entry.outcome === 'ISOLATION_REFUSED',
  ).length;
  const hitRate = hits / outcomes.length;
  return {
    schemaVersion: 1 as const,
    agent: plan.agent,
    revision: plan.revision,
    corpusSha256: plan.corpusSha256,
    sourceHeadSha: plan.sourceHeadSha,
    goldenSha256: plan.goldenSha256,
    planSha256: prepared.planSha256,
    evaluatedAt: input.now,
    topK: plan.topK,
    minHitRate: plan.minHitRate,
    eligible: outcomes.length,
    mapped: outcomes.length - unmapped,
    unmapped,
    hits,
    misses: outcomes.length - hits,
    faults,
    isolationFailures,
    liveCoreExcluded: prepared.liveCoreExcluded,
    heldExcluded: prepared.heldExcluded,
    hitRate,
    mappedHitRate: hits / (outcomes.length - unmapped),
    passed: hitRate >= plan.minHitRate && faults === 0 && isolationFailures === 0,
    outcomes,
  };
}
export function prepareRagPromotion(input: {
  readonly acceptance: unknown;
  readonly corpus: RagQualityCorpus;
  readonly planSha256: string;
  readonly sourceHeadSha: string;
  readonly now: string;
}) {
  const proof = promotionSchema.parse(input.acceptance);
  if (
    proof.agent !== input.corpus.agent ||
    proof.revision !== input.corpus.revision ||
    proof.corpusSha256 !== input.corpus.corpusSha256 ||
    proof.sourceHeadSha !== input.sourceHeadSha ||
    proof.planSha256 !== input.planSha256 ||
    !Number.isFinite(Date.parse(input.now)) ||
    Date.parse(proof.acceptedAt) > Date.parse(input.now)
  )
    refuse();
  return proof;
}
