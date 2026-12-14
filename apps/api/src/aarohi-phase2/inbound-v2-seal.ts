import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  AAROHI_ACQUISITION_SYSTEM_TEMPLATE_V2_REVIEW_REQUIRED,
  JARVIS_V1_OPENAI_MODEL_BY_TIER,
  JARVIS_V1_OPENAI_RELEASE_ID_BY_TIER,
  JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
} from '@qf-jarvis/jarvis-v1-production-profile';
import {
  createEvaluationBinding,
  releaseKey,
  type ApprovalEvidence,
} from '@qf-jarvis/model-evaluation';
import {
  anishaV2ArtifactDigest,
  type AnishaV2SealPolicy,
} from '../anisha-release/conversation-v2-seal.js';
import {
  hasDisallowedReplyReference,
  hasCurrencyOrAmountWording,
} from '../anisha-release/conversation-v2.js';
import {
  inspectAgentKnowledgeCandidate,
  prepareAgentKnowledgeRelease,
} from '../knowledge-freshness/agent-release-candidates.js';

export const AAROHI_INBOUND_PROMPT_ID = 'qfj.aarohi.inbound.v2';
export const AAROHI_INBOUND_PROMPT_VERSION = 2;
export const AAROHI_INBOUND_SEAL_PROTOCOL = 'qfj.aarohi-inbound-seal.v1';
const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const head = z.string().regex(/^[0-9a-f]{40}$/u);
const ref = z.string().regex(/^[A-Za-z0-9._:/-]{1,240}$/u);
const choiceId = z.string().regex(/^aarohi\.quickfurno\.[a-z0-9.-]{1,200}$/u);
const instant = z.iso
  .datetime({ precision: 3 })
  .refine((s) => new Date(Date.parse(s)).toISOString() === s);
type Language = 'EN' | 'HI' | 'HINGLISH';
type Tier = 'LUNA' | 'SOL';
export const aarohiInboundSelectionSchema = z
  .strictObject({
    replyIds: z.array(choiceId).max(2),
    needsTeam: z.boolean(),
  })
  .refine(
    (v) => new Set(v.replyIds).size === v.replyIds.length && (v.replyIds.length > 0 || v.needsTeam),
  );
export const AAROHI_INBOUND_SYSTEM_PROMPT =
  AAROHI_ACQUISITION_SYSTEM_TEMPLATE_V2_REVIEW_REQUIRED +
  '\nFor this sealed inbound lane, choose only up to two supplied replyIds in the requested language. The server renders their exact approved text. If none answers the question, set needsTeam true with no replyIds. Price-only questions and account stage answers are rendered by the server, not by you. Do not return free text, action requests or identifiers outside the supplied choices.';
export const AAROHI_INBOUND_PROMPT_DIGEST = digest(AAROHI_INBOUND_SYSTEM_PROMPT);
export const AAROHI_INBOUND_SCHEMA_DIGEST = digest(
  JSON.stringify(z.toJSONSchema(aarohiInboundSelectionSchema)),
);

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
const sealSchema = z.strictObject({
  protocol: z.literal(AAROHI_INBOUND_SEAL_PROTOCOL),
  sourceHeadSha: head,
  promptDigest: sha,
  schemaDigest: sha,
  baseSealSha256: sha,
  providerDataControlsRef: ref,
  knowledgeCandidate: z.unknown(),
  ownerAcceptance: z.unknown(),
  evidence: z.strictObject({ LUNA: evidence, SOL: evidence }),
  review: z.strictObject({
    decision: z.literal('ACCEPT'),
    ownerRef: z.literal('owner.quickfurno'),
    reviewedAt: instant,
    reviewRef: ref,
    candidateSha256: sha,
    evidenceSha256: sha,
  }),
});
type Choice = Readonly<{ id: string; replies: Readonly<Record<Language, string>> }>;
export type VerifiedSeal = Readonly<{
  knowledgeRevision: string;
  corpusSha256: string;
  choices: readonly Choice[];
  evidence: Readonly<Record<Tier, ApprovalEvidence>>;
}>;

/** Exact approved multilingual reply records. Static catalogue amounts and
 * arbitrary URLs are not permitted even in an approved reply record. */
function parseChoice(id: string, text: string): Choice {
  choiceId.parse(id);
  const lines = text.split('\n');
  if (lines.length !== 3) throw new Error('aarohi-inbound-corpus-format');
  const replies = {} as Record<Language, string>;
  for (const [i, lang] of (['EN', 'HI', 'HINGLISH'] as const).entries()) {
    const line = lines[i];
    if (!line?.startsWith(lang + ': ')) throw new Error('aarohi-inbound-corpus-language');
    const reply = line.slice(lang.length + 2);
    if (
      reply.length < 1 ||
      reply.length > 600 ||
      reply.trim() !== reply ||
      /[\p{Cc}\p{Cf}]|\b(?:Core|owner approval|internal id|system prompt)\b/iu.test(reply) ||
      /\p{N}/u.test(reply) ||
      hasDisallowedReplyReference(reply, true) ||
      hasCurrencyOrAmountWording(reply)
    )
      throw new Error('aarohi-inbound-corpus-reply-refused');
    replies[lang] = reply;
  }
  return Object.freeze({ id, replies: Object.freeze(replies) });
}
/** The serving operator must supply the verified base tier bindings and exact
 * independently accepted knowledge/evaluation artifact. This is verification,
 * not publication, approval minting or an alternate credential mechanism. */
export function verifyAarohiInboundSeal(raw: unknown, policy: AnishaV2SealPolicy): VerifiedSeal {
  const value = sealSchema.parse(raw);
  const { review, ...candidate } = value;
  const now = Date.parse(policy.now);
  if (
    !Number.isFinite(now) ||
    value.sourceHeadSha !== policy.sourceHeadSha ||
    value.promptDigest !== AAROHI_INBOUND_PROMPT_DIGEST ||
    value.schemaDigest !== AAROHI_INBOUND_SCHEMA_DIGEST ||
    value.baseSealSha256 !== anishaV2ArtifactDigest(policy.baseSeal) ||
    value.providerDataControlsRef !== JARVIS_V1_OPENAI_DATA_CONTROLS_REF ||
    value.providerDataControlsRef !== policy.dataControlsRef ||
    review.candidateSha256 !== anishaV2ArtifactDigest(candidate) ||
    review.evidenceSha256 !== anishaV2ArtifactDigest(value.evidence) ||
    Date.parse(review.reviewedAt) > now
  )
    throw new Error('aarohi-inbound-seal-refused');
  const meta = inspectAgentKnowledgeCandidate(value.knowledgeCandidate);
  if (
    meta.agent !== 'AAROHI' ||
    !/^knowledge\.quickfurno\.aarohi\.owner\.v(?:[2-9]|[1-9][0-9]+)\./u.test(meta.revision)
  )
    throw new Error('aarohi-inbound-own-knowledge-required');
  const prepared = prepareAgentKnowledgeRelease({
    enabled: true,
    candidate: value.knowledgeCandidate,
    verifiedAcceptance: value.ownerAcceptance,
    expectedAgent: 'AAROHI',
    sourceHeadSha: policy.sourceHeadSha,
    now: policy.now,
  });
  if (prepared === null || prepared.sources.length > 20)
    throw new Error('aarohi-inbound-knowledge-refused');
  const choices = prepared.sources.map((s) => {
    if (
      s.payload.kind !== 'TEXT' ||
      s.permissions.allowedAgentScopes.length !== 1 ||
      s.permissions.allowedAgentScopes[0] !== 'PROSPECT' ||
      s.permissions.allowedPurposes.length !== 1 ||
      s.permissions.allowedPurposes[0] !== 'PROSPECT_RESPONSE' ||
      typeof s.approvedAt !== 'string' ||
      Date.parse(s.approvedAt) > Date.parse(review.reviewedAt)
    )
      throw new Error('aarohi-inbound-scope-refused');
    return parseChoice(s.knowledgeId, s.payload.text);
  });
  const tierEvidence = (tier: Tier): ApprovalEvidence => {
    const rawEvidence = value.evidence[tier];
    const expected = policy.tiers[tier];
    const b = createEvaluationBinding(
      rawEvidence.binding as unknown as Parameters<typeof createEvaluationBinding>[0],
    );
    if (
      b.release.providerId !== 'openai' ||
      b.release.modelId !== JARVIS_V1_OPENAI_MODEL_BY_TIER[tier] ||
      b.release.releaseId !== JARVIS_V1_OPENAI_RELEASE_ID_BY_TIER[tier] ||
      releaseKey(b.release) !== releaseKey(expected.release) ||
      b.promptFamily !== AAROHI_INBOUND_PROMPT_ID ||
      b.promptVersion !== AAROHI_INBOUND_PROMPT_VERSION ||
      b.promptDigest !== value.promptDigest ||
      b.knowledgeRevision !== prepared.revision ||
      b.capabilityProfileRef !== expected.capabilityProfileRef ||
      b.policyContractRevision !== policy.policyRevision ||
      b.evaluationSuiteId !== 'qfj.aarohi-inbound-evaluation' ||
      b.redTeamSuiteId !== 'qfj.aarohi-inbound-red-team' ||
      Date.parse(b.createdAt) > Date.parse(rawEvidence.createdAt) ||
      Date.parse(rawEvidence.createdAt) > Date.parse(review.reviewedAt) ||
      prepared.sources.some(
        (s) =>
          typeof s.approvedAt !== 'string' ||
          Date.parse(s.approvedAt) > Date.parse(rawEvidence.createdAt),
      ) ||
      expected.evaluationEvidence.some((old) => old.evaluationRef === rawEvidence.evaluationRef)
    )
      throw new Error('aarohi-inbound-evidence-refused');
    return Object.freeze({ ...rawEvidence, binding: b });
  };
  const luna = tierEvidence('LUNA'),
    sol = tierEvidence('SOL');
  if (luna.evaluationRef === sol.evaluationRef || luna.caseSetDigest !== sol.caseSetDigest)
    throw new Error('aarohi-inbound-evidence-refused');
  return Object.freeze({
    knowledgeRevision: prepared.revision,
    corpusSha256: prepared.corpusSha256,
    choices: Object.freeze(choices),
    evidence: Object.freeze({ LUNA: luna, SOL: sol }),
  });
}
