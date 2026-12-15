import { createHash } from 'node:crypto';
import { z } from 'zod';
import { anishaOwnerRagPinSchema } from './owner-rag-serving-v2.js';
import {
  createEvaluationBinding,
  releaseKey,
  type ApprovalEvidence,
  type ProviderReleaseRef,
} from '@qf-jarvis/model-evaluation';
import {
  ANISHA_V2_PROMPT_DIGEST,
  ANISHA_V2_SCHEMA_DIGEST,
  anishaV2CorpusDigest,
} from './conversation-v2-runtime.js';

import {
  ANISHA_V2_KNOWLEDGE_ADAPTER_VERSION,
  ANISHA_V2_KNOWLEDGE_REVISION,
  ANISHA_V2_SOURCE_CORPUS_SHA256,
  matchesAnishaV2SourceCorpus,
} from './knowledge-adapter-v2.js';

export const ANISHA_V2_PROMPT_ID = 'qfj.anisha.conversation.v2';
export const ANISHA_V2_PROMPT_VERSION = 2;
export const ANISHA_V2_SEAL_PROTOCOL = 'qfj.anisha-v2-serving-seal.v2';
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const head = z.string().regex(/^[0-9a-f]{40}$/u);
const ref = z.string().regex(/^[A-Za-z0-9._:/-]{1,240}$/u);
const instant = z.iso.datetime({ precision: 3 });
const record = z.strictObject({
  id: z.string().regex(/^anisha\.quickfurno\.v2\.faq\.[a-z0-9][a-z0-9.-]{0,95}$/u),
  text: z
    .string()
    .min(1)
    .max(4096)
    .refine((s) => s === s.trim()),
});
const evidence = z.strictObject({
  evaluationRef: ref,
  target: z.literal('ACTIVE_MODEL_RELEASE'),
  binding: z.record(z.string(), z.unknown()),
  suiteResultDigest: sha,
  caseSetDigest: sha,
  createdAt: instant,
  synthetic: z.literal(false),
  productionApproval: z.literal(true),
});
const schema = z.strictObject({
  protocol: z.literal(ANISHA_V2_SEAL_PROTOCOL),
  sourceHeadSha: head,
  promptDigest: sha,
  schemaDigest: sha,
  toolLoopPolicyDigest: sha.optional(),
  knowledgeRevision: z.literal(ANISHA_V2_KNOWLEDGE_REVISION),
  knowledgeAdapterVersion: z.literal(ANISHA_V2_KNOWLEDGE_ADAPTER_VERSION),
  sourceCorpusSha256: z.literal(ANISHA_V2_SOURCE_CORPUS_SHA256),
  corpusDigest: sha,
  ownerRag: anishaOwnerRagPinSchema.optional(),
  baseSealSha256: sha,
  providerDataControlsRef: ref,
  records: z.array(record).min(1).max(64),
  evidence: z.strictObject({ LUNA: evidence, SOL: evidence }),
  review: z.strictObject({
    decision: z.literal('ACCEPT'),
    ownerRef: z.literal('owner.quickfurno'),
    reviewRef: ref,
    reviewedAt: instant,
    evidenceSha256: sha,
    candidateSha256: sha,
  }),
});
type Tier = 'LUNA' | 'SOL';
type WireSeal = z.infer<typeof schema>;
export interface AnishaV2SealPolicy {
  readonly sourceHeadSha: string;
  readonly toolLoopPolicyDigest?: string;
  readonly baseSeal: unknown;
  readonly dataControlsRef: string;
  readonly policyRevision: string;
  readonly tiers: Readonly<
    Record<
      Tier,
      {
        readonly release: ProviderReleaseRef;
        readonly capabilityProfileRef: string;
        readonly evaluationEvidence: readonly ApprovalEvidence[];
      }
    >
  >;
  readonly now: string;
}
export interface AnishaV2ServingSeal extends Omit<WireSeal, 'evidence' | 'records'> {
  readonly records: readonly Readonly<z.infer<typeof record>>[];
  readonly evidence: Readonly<Record<Tier, ApprovalEvidence>>;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(row)
        .sort()
        .map((key) => [key, canonical(row[key])]),
    );
  }
  return value;
}
export function anishaV2ArtifactDigest(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)), 'utf8')
    .digest('hex');
}

/** Verification only: no artifact is approved or minted here. The operator supplies the
 * independently reviewed, exact-head V2 evidence and pins the complete file SHA-256.
 * The base release has already passed the existing production binder. */
export function verifyAnishaV2ServingSeal(
  input: unknown,
  policy: AnishaV2SealPolicy,
): AnishaV2ServingSeal {
  const value = schema.parse(input);
  const { review: _review, ...candidate } = value;
  const now = Date.parse(policy.now);
  if (
    !Number.isFinite(now) ||
    value.sourceHeadSha !== policy.sourceHeadSha ||
    value.promptDigest !== ANISHA_V2_PROMPT_DIGEST ||
    value.schemaDigest !== ANISHA_V2_SCHEMA_DIGEST ||
    value.toolLoopPolicyDigest !== policy.toolLoopPolicyDigest ||
    value.baseSealSha256 !== anishaV2ArtifactDigest(policy.baseSeal) ||
    value.providerDataControlsRef !== policy.dataControlsRef ||
    !matchesAnishaV2SourceCorpus(value.records) ||
    value.corpusDigest !== anishaV2CorpusDigest(value.records) ||
    (value.ownerRag !== undefined &&
      (value.toolLoopPolicyDigest !== undefined ||
        value.ownerRag.mapping.some((row) =>
          row.policyIds.some((id) => !value.records.some((record) => record.id === id)),
        ))) ||
    new Set(value.records.map((r) => r.id)).size !== value.records.length ||
    value.review.evidenceSha256 !== anishaV2ArtifactDigest(value.evidence) ||
    value.review.candidateSha256 !== anishaV2ArtifactDigest(candidate) ||
    Date.parse(value.review.reviewedAt) > now
  )
    throw new Error('anisha-v2-seal-refused');
  const verifyTier = (tier: Tier): ApprovalEvidence => {
    const raw = value.evidence[tier];
    const expected = policy.tiers[tier];
    // The existing factory performs strict field, exact identity and instant validation.
    const binding = createEvaluationBinding(
      raw.binding as unknown as Parameters<typeof createEvaluationBinding>[0],
    );
    if (
      releaseKey(binding.release) !== releaseKey(expected.release) ||
      binding.promptFamily !== ANISHA_V2_PROMPT_ID ||
      binding.promptVersion !== ANISHA_V2_PROMPT_VERSION ||
      binding.promptDigest !== value.promptDigest ||
      binding.knowledgeRevision !== (value.ownerRag?.revision ?? value.knowledgeRevision) ||
      binding.capabilityProfileRef !== expected.capabilityProfileRef ||
      binding.policyContractRevision !== policy.policyRevision ||
      binding.evaluationSuiteId !==
        (value.ownerRag !== undefined
          ? 'qfj.anisha-v2-rag-serving-evaluation'
          : policy.toolLoopPolicyDigest === undefined
            ? 'qfj.anisha-v2-serving-evaluation'
            : 'qfj.anisha-v2-tool-loop-evaluation') ||
      binding.redTeamSuiteId !==
        (value.ownerRag !== undefined
          ? 'qfj.anisha-v2-rag-serving-red-team'
          : policy.toolLoopPolicyDigest === undefined
            ? 'qfj.anisha-v2-serving-red-team'
            : 'qfj.anisha-v2-tool-loop-red-team') ||
      Date.parse(binding.createdAt) > Date.parse(raw.createdAt) ||
      Date.parse(raw.createdAt) > Date.parse(value.review.reviewedAt) ||
      expected.evaluationEvidence.some((old) => old.evaluationRef === raw.evaluationRef)
    )
      throw new Error('anisha-v2-evidence-refused');
    return Object.freeze({ ...raw, binding });
  };
  const luna = verifyTier('LUNA');
  const sol = verifyTier('SOL');
  if (luna.evaluationRef === sol.evaluationRef || luna.caseSetDigest !== sol.caseSetDigest)
    throw new Error('anisha-v2-evidence-refused');
  return Object.freeze({
    ...value,
    review: Object.freeze(value.review),
    records: Object.freeze(value.records.map((r) => Object.freeze(r))),
    evidence: Object.freeze({ LUNA: luna, SOL: sol }),
  });
}
