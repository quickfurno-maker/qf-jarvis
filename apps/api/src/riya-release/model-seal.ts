import {
  JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
  JARVIS_V1_PRODUCTION_AGENTS,
} from '@qf-jarvis/jarvis-v1-production-profile';
import {
  createOpenAIV1ProductionSeal,
  type OpenAIV1ProductionSeal,
} from '@qf-jarvis/jarvis-v1-production-seal/openai-v1';
import { z } from 'zod';

import {
  RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import {
  assertRiyaReleaseInstant,
  parseRiyaReleaseAcceptance,
  RIYA_RELEASE_SAFE_REF,
  RIYA_RELEASE_SHA256,
  riyaReleaseJsonSha256,
} from './model-contract.js';
import {
  parseRiyaModelEvaluation,
  RIYA_MODEL_EVALUATION_SCOPE,
  RIYA_MODEL_REVIEW_CRITERIA,
  type RiyaModelEvaluation,
} from './model-evaluation.js';

const reviewRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => !/\p{Cc}/u.test(value));
const reviewSchema = z
  .object({
    schemaVersion: z.literal(1),
    protocol: z.literal('qfj.riya-model-review.v1'),
    sourceHeadSha: z.string(),
    knowledgeRevision: z.literal(RIYA_OWNER_KNOWLEDGE_V1_REVISION),
    corpusSha256: z.literal(RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256),
    evaluationSha256: z.string().regex(RIYA_RELEASE_SHA256),
    manifestSha256: z.string().regex(RIYA_RELEASE_SHA256),
    confirmedEvidenceScope: z.literal(RIYA_MODEL_EVALUATION_SCOPE),
    confirmedReviewCriteria: z.literal(RIYA_MODEL_REVIEW_CRITERIA),
    reviews: z
      .array(
        z
          .object({
            tier: z.enum(['LUNA', 'SOL']),
            agent: z.enum(JARVIS_V1_PRODUCTION_AGENTS),
            reviewerRef: z.string().regex(RIYA_RELEASE_SAFE_REF),
            reviewedAt: z.string(),
            reviewRef: reviewRefSchema,
            reviewBundleDigest: z.string().regex(RIYA_RELEASE_SHA256),
            decision: z.literal('ACCEPT'),
          })
          .strict(),
      )
      .length(6),
    ownerAcceptance: z
      .object({
        ownerRef: z.literal('owner.quickfurno'),
        acceptedAt: z.string(),
        acceptedDataControlsRef: z.literal(JARVIS_V1_OPENAI_DATA_CONTROLS_REF),
        reviewRef: reviewRefSchema,
        decision: z.literal('ACCEPT'),
      })
      .strict(),
  })
  .strict();
export type RiyaModelReview = Readonly<z.infer<typeof reviewSchema>>;

/** A worksheet for real review. It is deliberately invalid as an acceptance file. */
export function createRiyaModelReviewTemplate(evaluation: RiyaModelEvaluation) {
  return Object.freeze({
    schemaVersion: 1,
    protocol: 'qfj.riya-model-review.v1',
    sourceHeadSha: evaluation.sourceHeadSha,
    knowledgeRevision: evaluation.knowledgeRevision,
    corpusSha256: evaluation.corpusSha256,
    evaluationSha256: riyaReleaseJsonSha256(evaluation),
    manifestSha256: riyaReleaseJsonSha256(evaluation.manifest),
    confirmedEvidenceScope: 'REVIEW_REQUIRED',
    confirmedReviewCriteria: 'REVIEW_REQUIRED',
    reviews: evaluation.manifest.entries.map((entry) => ({
      tier: entry.tier,
      agent: entry.agent,
      reviewerRef: null,
      reviewedAt: null,
      reviewRef: null,
      reviewBundleDigest: entry.reviewBundleDigest,
      decision: 'REVIEW_REQUIRED',
    })),
    ownerAcceptance: {
      ownerRef: 'owner.quickfurno',
      acceptedAt: null,
      acceptedDataControlsRef: JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
      reviewRef: null,
      decision: 'REVIEW_REQUIRED',
    },
  });
}

export interface RiyaModelSealReceipt {
  readonly schemaVersion: 1;
  readonly sourceHeadSha: string;
  readonly knowledgeRevision: typeof RIYA_OWNER_KNOWLEDGE_V1_REVISION;
  readonly corpusSha256: typeof RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256;
  readonly acceptanceSha256: string;
  readonly evaluationSha256: string;
  readonly manifestSha256: string;
  readonly reviewSha256: string;
  readonly sealSha256: string;
  readonly frameworkSealDigest: string;
  readonly sealedAt: string;
  readonly evidenceScope: typeof RIYA_MODEL_EVALUATION_SCOPE;
}

/** Pure: validates real evidence/reviews and composes the existing runtime seal format. */
export function createRiyaModelSeal(input: {
  readonly sourceHeadSha: string;
  readonly acceptance: unknown;
  readonly corpus: unknown;
  readonly evaluation: unknown;
  readonly review: unknown;
  readonly now?: string;
}): {
  readonly seal: OpenAIV1ProductionSeal;
  readonly receipt: RiyaModelSealReceipt;
} {
  const now = input.now ?? new Date().toISOString();
  const acceptance = parseRiyaReleaseAcceptance(input.acceptance, input.sourceHeadSha, now);
  const evaluation = parseRiyaModelEvaluation({
    value: input.evaluation,
    sourceHeadSha: input.sourceHeadSha,
    acceptance,
    corpus: input.corpus,
    now,
  });
  if (evaluation.cases.some((item) => item.automatedStatus !== 'PASS')) {
    throw new TypeError('riya-model-automated-checks-failed');
  }
  const parsed = reviewSchema.safeParse(input.review);
  if (!parsed.success) throw new TypeError('invalid-riya-model-review');
  const review = parsed.data;
  if (
    review.sourceHeadSha !== input.sourceHeadSha ||
    review.evaluationSha256 !== riyaReleaseJsonSha256(evaluation) ||
    review.manifestSha256 !== riyaReleaseJsonSha256(evaluation.manifest)
  )
    throw new TypeError('riya-model-review-binding-mismatch');

  const seen = new Set<string>();
  let lastReviewedAt = evaluation.completedAt;
  for (const item of review.reviews) {
    const key = item.tier + '/' + item.agent;
    if (seen.has(key)) throw new TypeError('riya-model-review-duplicate');
    seen.add(key);
    const expected = evaluation.manifest.entries.find(
      (entry) => entry.tier === item.tier && entry.agent === item.agent,
    );
    if (expected?.reviewBundleDigest !== item.reviewBundleDigest) {
      throw new TypeError('riya-model-review-bundle-mismatch');
    }
    assertRiyaReleaseInstant(item.reviewedAt, evaluation.completedAt, now);
    if (Date.parse(item.reviewedAt) > Date.parse(lastReviewedAt)) lastReviewedAt = item.reviewedAt;
  }
  assertRiyaReleaseInstant(review.ownerAcceptance.acceptedAt, lastReviewedAt, now);
  assertRiyaReleaseInstant(now, review.ownerAcceptance.acceptedAt, now);
  const sealed = createOpenAIV1ProductionSeal({
    manifest: evaluation.manifest,
    reviews: review.reviews.map(({ reviewRef: _reviewRef, ...item }) => item),
    ownerAcceptance: {
      ownerRef: review.ownerAcceptance.ownerRef,
      acceptedAt: review.ownerAcceptance.acceptedAt,
      acceptedDataControlsRef: review.ownerAcceptance.acceptedDataControlsRef,
      decision: 'ACCEPT',
    },
    sealedAt: now,
  });
  if (!sealed.ok) throw new TypeError('riya-model-seal-refused');
  return Object.freeze({
    seal: sealed.seal,
    receipt: Object.freeze({
      schemaVersion: 1,
      sourceHeadSha: input.sourceHeadSha,
      knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
      acceptanceSha256: riyaReleaseJsonSha256(acceptance),
      evaluationSha256: riyaReleaseJsonSha256(evaluation),
      manifestSha256: riyaReleaseJsonSha256(evaluation.manifest),
      reviewSha256: riyaReleaseJsonSha256(review),
      sealSha256: riyaReleaseJsonSha256(sealed.seal),
      frameworkSealDigest: sealed.seal.sealDigest,
      sealedAt: now,
      evidenceScope: RIYA_MODEL_EVALUATION_SCOPE,
    }),
  });
}
