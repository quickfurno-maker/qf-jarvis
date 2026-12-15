import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { KnowledgeSourceDocumentInput } from '@qf-jarvis/knowledge-ingestion';
import {
  createRiyaOwnerKnowledgeV1,
  readRiyaOwnerKnowledgeV1Artifact,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from './riya-owner-knowledge-v1.js';

export const AGENT_KNOWLEDGE_RELEASES_DEFAULT_ENABLED = false;
const agent = z.enum(['RIYA', 'ANISHA', 'AAROHI']);
type Agent = z.infer<typeof agent>;
const hash = z.string().regex(/^[0-9a-f]{64}$/u);
const head = z.string().regex(/^[0-9a-f]{40}$/u);
const record = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9.-]{1,239}$/u),
  text: z
    .string()
    .min(1)
    .max(4096)
    .refine((s) => s.trim() === s && !/[\p{Cf}\p{Cc}]/u.test(s.replaceAll('\n', ''))),
});
const revision = z
  .string()
  .regex(/^knowledge\.quickfurno\.(?:riya|anisha|aarohi)\.owner\.v[1-9][0-9]*\.[0-9]{8}$/u);
const candidateSchema = z.strictObject({
  schemaVersion: z.literal(1),
  agent,
  revision,
  reviewStatus: z.literal('REVIEW_REQUIRED'),
  defaultEnabled: z.literal(false),
  recordCount: z.number().int().min(1).max(100),
  corpusSha256: hash,
  records: z.array(record).min(1).max(100),
});
type Candidate = z.infer<typeof candidateSchema>;
const acceptanceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  ownerRef: z.literal('owner.quickfurno'),
  decision: z.literal('ACCEPT'),
  agent,
  revision,
  sourceHeadSha: head,
  corpusSha256: hash,
  recordCount: z.number().int().min(1).max(100),
  acceptedAt: z.iso.datetime({ precision: 3 }),
  reviewRef: z
    .string()
    .min(1)
    .max(500)
    .refine((s) => s.trim() === s && !/[\p{Cc}\p{Cf}]/u.test(s)),
});
const scopeByAgent = {
  RIYA: { scope: 'CLIENT', purpose: 'CLIENT_RESPONSE' },
  ANISHA: { scope: 'VENDOR', purpose: 'VENDOR_RESPONSE' },
  AAROHI: { scope: 'PROSPECT', purpose: 'PROSPECT_RESPONSE' },
} as const;
function corpusDigest(records: Candidate['records']): string {
  return createHash('sha256')
    .update(JSON.stringify(records.map(({ id, text }) => ({ id, text }))), 'utf8')
    .digest('hex');
}
function assertCandidate(input: unknown): Candidate {
  const c = candidateSchema.parse(input);
  const lane = c.agent.toLowerCase();
  if (
    !c.revision.startsWith('knowledge.quickfurno.' + lane + '.owner.') ||
    c.records.some((r) => !r.id.startsWith(lane + '.quickfurno.')) ||
    new Set(c.records.map((r) => r.id)).size !== c.records.length ||
    c.recordCount !== c.records.length ||
    c.corpusSha256 !== corpusDigest(c.records)
  )
    throw new Error('agent-knowledge-candidate-refused');
  if (c.agent === 'RIYA') {
    if (c.revision === RIYA_OWNER_KNOWLEDGE_V1_REVISION) {
      readRiyaOwnerKnowledgeV1Artifact(c.records);
    } else if (
      c.revision !== 'knowledge.quickfurno.riya.owner.v2.20261213' ||
      c.corpusSha256 !== '249c37c28da0f0de6f009c5e579ffbd49be50df425cda40ed84ba4ddcb529424'
    ) {
      throw new Error('riya-existing-release-pin-required');
    }
  }
  return c;
}
export function inspectAgentKnowledgeCandidate(input: unknown) {
  const c = assertCandidate(input);
  const rule = scopeByAgent[c.agent];
  return Object.freeze({
    agent: c.agent,
    revision: c.revision,
    corpusSha256: c.corpusSha256,
    recordCount: c.recordCount,
    allowedAgentScopes: Object.freeze([rule.scope]),
    allowedPurposes: Object.freeze([rule.purpose]),
    enabled: false,
  });
}
/** Offline release preparation only. A verified owner acceptance must be supplied by
 * the existing governance boundary. This function checks binding, not authenticity.
 * It does not sign, publish, activate, read a database, or configure a running agent.
 */
export function prepareAgentKnowledgeRelease(input: {
  readonly enabled?: boolean;
  readonly candidate: unknown;
  readonly verifiedAcceptance: unknown;
  readonly expectedAgent: Agent;
  readonly sourceHeadSha: string;
  readonly now: string;
}): Readonly<{
  revision: string;
  corpusSha256: string;
  sources: readonly KnowledgeSourceDocumentInput[];
}> | null {
  if (input.enabled !== true) return null;
  const c = assertCandidate(input.candidate);
  const a = acceptanceSchema.parse(input.verifiedAcceptance);
  const now = Date.parse(input.now);
  if (
    c.agent !== input.expectedAgent ||
    a.agent !== c.agent ||
    a.revision !== c.revision ||
    a.corpusSha256 !== c.corpusSha256 ||
    a.recordCount !== c.recordCount ||
    a.sourceHeadSha !== input.sourceHeadSha ||
    !Number.isFinite(now) ||
    Date.parse(a.acceptedAt) > now
  )
    throw new Error('agent-knowledge-acceptance-refused');
  if (c.agent === 'RIYA' && c.revision === RIYA_OWNER_KNOWLEDGE_V1_REVISION) {
    return Object.freeze({
      revision: c.revision,
      corpusSha256: c.corpusSha256,
      sources: createRiyaOwnerKnowledgeV1(a.acceptedAt, c.records),
    });
  }
  const version = Number(c.revision.split('.').at(-2)?.slice(1));
  if (!Number.isSafeInteger(version) || version < 1 || version > 1000000)
    throw new Error('agent-knowledge-version-refused');
  const rule = scopeByAgent[c.agent];
  const sources: readonly KnowledgeSourceDocumentInput[] = Object.freeze(
    c.records.map(({ id, text }) =>
      Object.freeze({
        version,
        sourceLayer: 'POLICY_FAQ' as const,
        contentFormat: 'PLAIN_TEXT' as const,
        sourceRevision: c.revision,
        owner: 'quickfurno',
        effectiveFrom: a.acceptedAt,
        classification: 'HOSTED_ALLOWED' as const,
        lifecycleState: 'ACTIVE' as const,
        permissions: Object.freeze({
          tenantScope: 'quickfurno',
          allowedAgentScopes: Object.freeze([rule.scope]),
          allowedPurposes: Object.freeze([rule.purpose]),
        }),
        approvedBy: 'owner.quickfurno',
        approvedAt: a.acceptedAt,
        knowledgeId: id,
        topic: c.agent.toLowerCase() + '.quickfurno.release',
        sourceType: 'FAQ' as const,
        authorityTier: 'APPROVED_BUSINESS_RULE' as const,
        sourceRef: 'owner.quickfurno.' + c.revision,
        payload: Object.freeze({ kind: 'TEXT' as const, text }),
      }),
    ),
  );
  return Object.freeze({ revision: c.revision, corpusSha256: c.corpusSha256, sources });
}
