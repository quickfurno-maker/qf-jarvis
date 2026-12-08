import { createHash } from 'node:crypto';
import type { KnowledgeSourceDocumentInput } from '@qf-jarvis/knowledge-ingestion';

// The approved content is an offline release input, never a runtime catalogue or fallback.
// The publisher must supply the separately reviewed artifact; serving imports only the revision.
export const RIYA_OWNER_KNOWLEDGE_V1_REVISION = 'knowledge.quickfurno.riya.owner.v1.20261207';
export const RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256 =
  'f70e9d53ade433fe9e656dbb0377f19dcb809c8bed819812d7caa6152f03d4d9';

export function readRiyaOwnerKnowledgeV1Artifact(
  artifact: unknown,
): readonly { readonly id: string; readonly text: string }[] {
  if (!Array.isArray(artifact) || artifact.length !== 11) {
    throw new Error('riya-owner-knowledge-v1-content-invalid');
  }
  const values: unknown[] = artifact;
  const records = values.map((value) => {
    if (
      typeof value !== 'object' ||
      value === null ||
      !('id' in value) ||
      !('text' in value) ||
      typeof value.id !== 'string' ||
      typeof value.text !== 'string' ||
      Object.keys(value).length !== 2
    ) {
      throw new Error('riya-owner-knowledge-v1-content-invalid');
    }
    return { id: value.id, text: value.text };
  });
  if (
    createHash('sha256').update(JSON.stringify(records)).digest('hex') !==
    RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256
  ) {
    throw new Error('riya-owner-knowledge-v1-content-invalid');
  }
  return records;
}

/** Pure offline publisher input builder. No DB, network, credentials, file reads or seal operation. */
export function createRiyaOwnerKnowledgeV1(
  approvedAt: string,
  artifact: unknown,
): readonly KnowledgeSourceDocumentInput[] {
  const instant = new Date(approvedAt);
  if (
    !Number.isFinite(instant.getTime()) ||
    instant.toISOString() !== approvedAt ||
    instant.getTime() < Date.parse('2026-12-06T18:30:00.000Z')
  ) {
    throw new Error('riya-owner-knowledge-v1-approval-time-invalid');
  }
  const records = readRiyaOwnerKnowledgeV1Artifact(artifact);

  const common = {
    version: 1,
    sourceLayer: 'POLICY_FAQ',
    contentFormat: 'PLAIN_TEXT',
    sourceRevision: 'owner-approved-2026-12-07.v1',
    owner: 'quickfurno',
    effectiveFrom: approvedAt,
    classification: 'HOSTED_ALLOWED',
    lifecycleState: 'ACTIVE',
    permissions: Object.freeze({
      tenantScope: 'quickfurno',
      allowedAgentScopes: Object.freeze(['CLIENT'] as const),
      allowedPurposes: Object.freeze(['CLIENT_RESPONSE'] as const),
    }),
    approvedBy: 'owner.quickfurno',
    approvedAt,
  } as const;

  return Object.freeze(
    records.map(({ id, text }) => {
      const faq = id.startsWith('riya.quickfurno.v1.faq.');
      return Object.freeze({
        ...common,
        knowledgeId: id,
        topic: 'riya.quickfurno.' + id.slice('riya.quickfurno.v1.'.length),
        sourceType: faq ? ('FAQ' as const) : ('POLICY' as const),
        authorityTier: faq
          ? ('APPROVED_WEBSITE_CONTENT' as const)
          : ('APPROVED_BUSINESS_RULE' as const),
        sourceRef: faq ? 'https://quickfurno.in/' : 'owner.quickfurno.20261207.riya-content-v1',
        payload: Object.freeze({ kind: 'TEXT' as const, text }),
      });
    }),
  );
}
