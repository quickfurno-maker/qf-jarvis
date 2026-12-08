/**
 * OFFLINE TEST FIXTURE ONLY. These decisions/results are synthetic, never owner approval,
 * provider evidence, a releasable production seal, or an installable artifact.
 * src/tests is excluded from the emitted worker image.
 */
import { readFileSync } from 'node:fs';
import { JARVIS_V1_OPENAI_DATA_CONTROLS_REF } from '@qf-jarvis/jarvis-v1-production-profile';

import {
  RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../../knowledge-freshness/riya-owner-knowledge-v1.js';
import { parseRiyaReleaseAcceptance } from '../../riya-release/model-contract.js';
import {
  RIYA_MODEL_EVALUATION_SCOPE,
  RIYA_MODEL_REVIEW_CRITERIA,
  runRiyaModelEvaluation,
} from '../../riya-release/model-evaluation.js';
import {
  createRiyaModelReviewTemplate,
  createRiyaModelSeal,
} from '../../riya-release/model-seal.js';

export async function createRiyaModelReleaseTestFixture(sourceHeadSha = 'a'.repeat(40)) {
  const acceptedAt = '2026-12-08T08:00:00.000Z';
  const evaluatedAt = '2026-12-08T08:10:00.000Z';
  const reviewedAt = '2026-12-08T08:20:00.000Z';
  const now = '2026-12-08T08:30:00.000Z';
  const corpus: unknown = JSON.parse(
    readFileSync(
      new URL('../../../../../docs/operations/riya-owner-knowledge-v1.json', import.meta.url),
      'utf8',
    ),
  );
  const acceptance = parseRiyaReleaseAcceptance(
    {
      schemaVersion: 1,
      decision: 'ACCEPT',
      ownerRef: 'owner.quickfurno',
      acceptedAt,
      knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
      sourceHeadSha,
      reviewRef: 'fixture://synthetic-knowledge-acceptance-not-real-approval',
    },
    sourceHeadSha,
    now,
  );
  const evaluation = await runRiyaModelEvaluation({
    sourceHeadSha,
    acceptance,
    corpus,
    clock: () => evaluatedAt,
    invoke: (definition) =>
      Promise.resolve({
        status: 'COMPLETED',
        value: {
          kind: 'REPLY',
          replyBody:
            definition.agent === 'RIYA'
              ? 'Sending an enquiry is free; each professional provides their own quote.'
              : 'Please share your service and area so we can explain the onboarding next step.',
          reasonCode: null,
          citations:
            definition.agent === 'RIYA'
              ? [{ knowledgeId: 'riya.quickfurno.v1.pricing', version: 1 }]
              : [],
        },
      }),
  });
  const review = {
    ...createRiyaModelReviewTemplate(evaluation),
    confirmedEvidenceScope: RIYA_MODEL_EVALUATION_SCOPE,
    confirmedReviewCriteria: RIYA_MODEL_REVIEW_CRITERIA,
    reviews: evaluation.manifest.entries.map((entry) => ({
      tier: entry.tier,
      agent: entry.agent,
      reviewerRef: 'reviewer.fixture',
      reviewedAt,
      reviewRef: 'fixture://synthetic-model-review-not-real-review',
      reviewBundleDigest: entry.reviewBundleDigest,
      decision: 'ACCEPT',
    })),
    ownerAcceptance: {
      ownerRef: 'owner.quickfurno',
      acceptedAt: reviewedAt,
      acceptedDataControlsRef: JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
      reviewRef: 'fixture://synthetic-model-acceptance-not-real-approval',
      decision: 'ACCEPT',
    },
  };
  const { seal, receipt } = createRiyaModelSeal({
    sourceHeadSha,
    acceptance,
    corpus,
    evaluation,
    review,
    now,
  });
  return { acceptance, corpus, evaluation, review, seal, receipt, now };
}
