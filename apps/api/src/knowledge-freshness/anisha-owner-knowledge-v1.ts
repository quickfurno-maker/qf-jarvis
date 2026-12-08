import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { KnowledgeSourceDocumentInput } from '@qf-jarvis/knowledge-ingestion';

const revisionSchema = z.string().regex(/^knowledge\.quickfurno\.anisha\.owner\.v1\.[0-9]{8}$/u);
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const recordSchema = z.strictObject({
  id: z.string().regex(/^anisha\.quickfurno\.v1\.faq\.[a-z0-9][a-z0-9.-]{0,95}$/u),
  text: z
    .string()
    .min(1)
    .max(4000)
    .refine((value) => value.trim() === value),
});
const acceptanceSchema = z.strictObject({
  decision: z.literal('ACCEPT'),
  sourceHeadSha: z.string().regex(/^[0-9a-f]{40}$/u),
  knowledgeRevision: revisionSchema,
  corpusSha256: sha,
  recordCount: z.number().int().min(1).max(100),
  acceptedAt: z.string().datetime({ precision: 3 }),
});
export const ANISHA_VENDOR_TOPIC = 'anisha.vendor.support';

/** Offline input only: no production content or approval is synthesized here. */
export function prepareAnishaOwnerCorpus(
  artifact: unknown,
  acceptance: unknown,
  sourceHeadSha: string,
  now: string,
): Readonly<{
  revision: string;
  corpusSha256: string;
  sources: readonly KnowledgeSourceDocumentInput[];
}> {
  const records = z.array(recordSchema).min(1).max(100).parse(artifact);
  const decision = acceptanceSchema.parse(acceptance);
  const acceptedTime = Date.parse(decision.acceptedAt);
  if (
    decision.sourceHeadSha !== sourceHeadSha ||
    !Number.isFinite(Date.parse(now)) ||
    acceptedTime > Date.parse(now) ||
    new Set(records.map((row) => row.id)).size !== records.length
  ) {
    throw new Error('anisha-owner-acceptance-invalid');
  }
  const canonical = records.map(({ id, text }) => ({ id, text }));
  const digest = createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
  if (decision.corpusSha256 !== digest || decision.recordCount !== records.length)
    throw new Error('anisha-owner-corpus-mismatch');
  const sources: readonly KnowledgeSourceDocumentInput[] = Object.freeze(
    records.map(({ id, text }) =>
      Object.freeze({
        version: 1,
        sourceLayer: 'POLICY_FAQ' as const,
        contentFormat: 'PLAIN_TEXT' as const,
        sourceRevision: decision.knowledgeRevision,
        owner: 'quickfurno',
        effectiveFrom: decision.acceptedAt,
        classification: 'HOSTED_ALLOWED' as const,
        lifecycleState: 'ACTIVE' as const,
        permissions: Object.freeze({
          tenantScope: 'quickfurno',
          allowedAgentScopes: Object.freeze(['VENDOR'] as const),
          allowedPurposes: Object.freeze(['VENDOR_RESPONSE'] as const),
        }),
        approvedBy: 'owner.quickfurno',
        approvedAt: decision.acceptedAt,
        knowledgeId: id,
        topic: ANISHA_VENDOR_TOPIC,
        sourceType: 'FAQ' as const,
        authorityTier: 'APPROVED_BUSINESS_RULE' as const,
        sourceRef: 'owner.quickfurno.' + decision.knowledgeRevision,
        payload: Object.freeze({ kind: 'TEXT' as const, text }),
      }),
    ),
  );
  return Object.freeze({ revision: decision.knowledgeRevision, corpusSha256: digest, sources });
}
