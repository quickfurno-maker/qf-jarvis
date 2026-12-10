import { createHash } from 'node:crypto';
import { z } from 'zod';

import {
  RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';

const HEAD_SHA = /^[0-9a-f]{40}$/u;
export const RIYA_RELEASE_SHA256 = /^[0-9a-f]{64}$/u;
export const RIYA_RELEASE_SAFE_REF = /^[A-Za-z0-9._:/-]{1,200}$/u;
const CANONICAL_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
export const RIYA_RELEASE_APPROVAL_NOT_BEFORE = '2026-12-06T18:30:00.000Z';

export function assertRiyaReleaseHeadSha(value: string): void {
  if (!HEAD_SHA.test(value)) throw new TypeError('invalid-riya-release-head-sha');
}

/** Genuine UTC review time, never a fabricated date or a future approval. */
export function assertRiyaReleaseInstant(value: string, notBefore: string, now: string): void {
  const milliseconds = Date.parse(value);
  if (
    !CANONICAL_INSTANT.test(value) ||
    !Number.isFinite(milliseconds) ||
    new Date(milliseconds).toISOString() !== value ||
    !Number.isFinite(Date.parse(notBefore)) ||
    !Number.isFinite(Date.parse(now)) ||
    milliseconds < Date.parse(notBefore) ||
    milliseconds > Date.parse(now)
  ) {
    throw new TypeError('invalid-riya-release-review-time');
  }
}

const acceptanceSchema = z
  .object({
    schemaVersion: z.literal(1),
    decision: z.literal('ACCEPT'),
    ownerRef: z.literal('owner.quickfurno'),
    acceptedAt: z.string(),
    knowledgeRevision: z.literal(RIYA_OWNER_KNOWLEDGE_V1_REVISION),
    corpusSha256: z.literal(RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256),
    sourceHeadSha: z.string().regex(HEAD_SHA),
    reviewRef: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .refine((value) => !/\p{Cc}/u.test(value)),
  })
  .strict();

export type RiyaReleaseAcceptance = Readonly<z.infer<typeof acceptanceSchema>>;

export function parseRiyaReleaseAcceptance(
  value: unknown,
  expectedHeadSha?: string,
  now = new Date().toISOString(),
): RiyaReleaseAcceptance {
  const parsed = acceptanceSchema.safeParse(value);
  if (!parsed.success) throw new TypeError('invalid-riya-release-acceptance');
  if (expectedHeadSha !== undefined) {
    assertRiyaReleaseHeadSha(expectedHeadSha);
    if (parsed.data.sourceHeadSha !== expectedHeadSha) {
      throw new TypeError('riya-release-acceptance-head-mismatch');
    }
  }
  assertRiyaReleaseInstant(parsed.data.acceptedAt, RIYA_RELEASE_APPROVAL_NOT_BEFORE, now);
  return Object.freeze(parsed.data);
}

export const EVALUATION_CREDENTIAL_REFERENCE = 'openai.qfj.evaluation.v1' as const;
export const PRODUCTION_CREDENTIAL_REFERENCE = 'openai.qfj.production.v1' as const;
const MAX_EVALUATION_ACCEPTANCE_MS = 24 * 60 * 60 * 1000;
const evaluationDataControlsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  decision: z.literal('ACCEPT'),
  ownerRef: z.literal('owner.quickfurno'),
  scope: z.literal('EVALUATION_ONLY'),
  sourceHeadSha: z.string().regex(HEAD_SHA),
  acceptedAt: z.string(),
  expiresAt: z.string(),
  credentialReference: z.literal(EVALUATION_CREDENTIAL_REFERENCE),
  credentialFile: z.string().min(1).max(4096),
  dataControlsAttested: z.literal(true),
  dataControlsRef: z.string().regex(RIYA_RELEASE_SAFE_REF),
  reviewRef: z.string().regex(RIYA_RELEASE_SAFE_REF),
});

export type EvaluationDataControlsAcceptance = Readonly<
  z.infer<typeof evaluationDataControlsSchema>
>;

/** Separate owner decision for this exact evaluation, never a production seal or an inferred attestation. */
export function parseEvaluationDataControlsAcceptance(
  value: unknown,
  expectedHeadSha: string,
  now: string,
): EvaluationDataControlsAcceptance {
  const parsed = evaluationDataControlsSchema.safeParse(value);
  if (!parsed.success || parsed.data.sourceHeadSha !== expectedHeadSha)
    throw new TypeError('invalid-evaluation-data-controls-acceptance');
  assertRiyaReleaseHeadSha(expectedHeadSha);
  const current = Date.parse(now);
  const accepted = Date.parse(parsed.data.acceptedAt);
  const expires = Date.parse(parsed.data.expiresAt);
  if (
    !Number.isFinite(current) ||
    !Number.isFinite(accepted) ||
    !Number.isFinite(expires) ||
    accepted > current ||
    current >= expires ||
    expires - accepted > MAX_EVALUATION_ACCEPTANCE_MS ||
    new Date(accepted).toISOString() !== parsed.data.acceptedAt ||
    new Date(expires).toISOString() !== parsed.data.expiresAt
  )
    throw new TypeError('invalid-evaluation-data-controls-time');
  return Object.freeze(parsed.data);
}

// Both names designate the same owner decision; neither creates an ACCEPT record.
export type RiyaKnowledgeAcceptance = RiyaReleaseAcceptance;
export function parseRiyaKnowledgeAcceptance(
  value: unknown,
  sourceHeadSha: string,
  now = new Date().toISOString(),
): RiyaKnowledgeAcceptance {
  return parseRiyaReleaseAcceptance(value, sourceHeadSha, now);
}

/**
 * SHA256 of JSON.stringify on an already validated, ordered contract object.
 * Corpus SHA256 is separately checked by the exact eleven-record corpus builder.
 */
export function riyaReleaseJsonSha256(value: unknown): string {
  const json = JSON.stringify(value);
  return createHash('sha256').update(json, 'utf8').digest('hex');
}
