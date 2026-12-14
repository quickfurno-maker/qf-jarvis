import { hasAnishaLeadDeliveryTiming } from '@qf-jarvis/quickfurno-gateway/anisha-lead-policy';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  normalizeSourceDocument,
  type KnowledgeSourceDocumentInput,
} from '@qf-jarvis/knowledge-ingestion';
import {
  inspectAgentKnowledgeCandidate,
  prepareAgentKnowledgeRelease,
} from './agent-release-candidates.js';
import type { KnowledgeCandidateBuildPort } from './create-knowledge-freshness-coordinator.js';
import type {
  createCoreKnowledgeExportConsumer,
  KnowledgeExportAgent,
  VerifiedCoreKnowledgeExport,
} from './core-knowledge-export.js';

const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const head = z.string().regex(/^[0-9a-f]{40}$/u);
const ref = z.string().regex(/^[A-Za-z0-9._:/-]{1,200}$/u);
const agentSchema = z.enum(['RIYA', 'ANISHA', 'AAROHI']);
const approvalSchema = z.strictObject({
  agent: agentSchema,
  decision: z.literal('ACCEPT'),
  ownerRef: z.literal('owner.quickfurno'),
  sourceHeadSha: head,
  candidateDigest: sha,
  releaseRevision: ref,
  acceptedAt: z.iso.datetime({ precision: 3 }),
  reviewRef: ref,
});
const evaluationSchema = z.strictObject({
  agent: agentSchema,
  decision: z.literal('PASS'),
  sourceHeadSha: head,
  candidateDigest: sha,
  releaseRevision: ref,
  evaluatedAt: z.iso.datetime({ precision: 3 }),
  evidenceRef: ref,
});
const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');
const scope = {
  RIYA: { agentScope: 'CLIENT', purpose: 'CLIENT_RESPONSE' },
  ANISHA: { agentScope: 'VENDOR', purpose: 'VENDOR_RESPONSE' },
  AAROHI: { agentScope: 'PROSPECT', purpose: 'PROSPECT_RESPONSE' },
} as const;
type ExportConsumer = Pick<ReturnType<typeof createCoreKnowledgeExportConsumer>, 'readCurrent'>;
export interface CoreAgentReleaseReview {
  readonly agent: KnowledgeExportAgent;
  readonly sourceHeadSha: string;
  readonly ownerRevision: string;
  readonly ownerCorpusDigest: string;
  readonly exportRevision: number;
  readonly exportContentDigest: string;
  readonly releaseRevision: string;
  readonly candidateDigest: string;
  readonly policyRecords: readonly Readonly<{ policyId: string; text: string }>[];
  readonly defaultEnabled: false;
}
function reviewFor(input: {
  agent: KnowledgeExportAgent;
  sourceHeadSha: string;
  ownerCandidate: unknown;
  current: VerifiedCoreKnowledgeExport;
}): CoreAgentReleaseReview {
  head.parse(input.sourceHeadSha);
  const base = inspectAgentKnowledgeCandidate(input.ownerCandidate);
  if (base.agent !== input.agent) throw new Error('core-release-agent-mismatch');
  // A signed export is authoritative for catalogue facts, not a new owner policy decision.
  // The current Core registry has older blanket refund wording; do not seal it into
  // a vendor or prospect release while the newer owner team-review rule applies.
  if (
    input.agent !== 'RIYA' &&
    input.current.content.policies.some(
      (p) =>
        p.agent === input.agent &&
        /\b(?:non[- ]?refundable|no (?:cash )?refunds?|payments? (?:are|is) not refunded)\b/iu.test(
          p.text,
        ),
    )
  )
    throw new Error('core-release-owner-policy-conflict');
  const policies = Object.freeze(
    input.current.content.policies
      .filter(
        (p) =>
          p.agent === input.agent &&
          (input.agent !== 'ANISHA' || !hasAnishaLeadDeliveryTiming(p.text)),
      )
      .map((p) => Object.freeze({ policyId: p.policyId, text: p.text })),
  );
  const core = {
    agent: input.agent,
    sourceHeadSha: input.sourceHeadSha,
    ownerRevision: base.revision,
    ownerCorpusDigest: base.corpusSha256,
    exportRevision: input.current.revision,
    exportContentDigest: input.current.contentDigest,
    policyRecords: policies,
  };
  const candidateDigest = digest(core);
  const releaseRevision =
    'knowledge.quickfurno.' +
    input.agent.toLowerCase() +
    '.core.r' +
    String(input.current.revision) +
    '.' +
    candidateDigest.slice(0, 24);
  return Object.freeze({ ...core, releaseRevision, candidateDigest, defaultEnabled: false });
}
/** Explicit one-shot inactive build. Authenticity of owner and evaluation
 * evidence is the existing reviewed external governance boundary, not a boolean
 * in the Core export. The consumer must be a verified monotonic checkpoint reader. */
export function createCoreAgentKnowledgeReleasePipeline(input: {
  readonly enabled?: boolean;
  readonly consumer: ExportConsumer;
  readonly clock: () => number;
  readonly builder: KnowledgeCandidateBuildPort;
}) {
  return Object.freeze({
    async prepare(args: {
      agent: KnowledgeExportAgent;
      sourceHeadSha: string;
      ownerCandidate: unknown;
    }): Promise<CoreAgentReleaseReview | null> {
      if (input.enabled !== true) return null;
      const current = await input.consumer.readCurrent();
      if (current === null || input.clock() >= Date.parse(current.expiresAt)) return null;
      return reviewFor({ ...args, current });
    },
    async build(args: {
      agent: KnowledgeExportAgent;
      sourceHeadSha: string;
      ownerCandidate: unknown;
      verifiedOwnerAcceptance: unknown;
      verifiedCombinedAcceptance: unknown;
      verifiedEvaluation: unknown;
    }) {
      if (input.enabled !== true) return Object.freeze({ outcome: 'OFF' as const });
      const current = await input.consumer.readCurrent();
      const now = input.clock();
      if (current === null || now >= Date.parse(current.expiresAt))
        return Object.freeze({ outcome: 'HOLD' as const });
      const candidate = reviewFor({ ...args, current });
      const accepted = approvalSchema.parse(args.verifiedCombinedAcceptance);
      const evaluated = evaluationSchema.parse(args.verifiedEvaluation);
      for (const proof of [accepted, evaluated]) {
        if (
          proof.agent !== args.agent ||
          proof.sourceHeadSha !== args.sourceHeadSha ||
          proof.candidateDigest !== candidate.candidateDigest ||
          proof.releaseRevision !== candidate.releaseRevision
        )
          throw new Error('core-release-proof-mismatch');
      }
      if (
        Date.parse(accepted.acceptedAt) < Date.parse(current.issuedAt) ||
        Date.parse(evaluated.evaluatedAt) < Date.parse(accepted.acceptedAt) ||
        Date.parse(evaluated.evaluatedAt) > now
      )
        throw new Error('core-release-proof-time');
      const base = prepareAgentKnowledgeRelease({
        enabled: true,
        candidate: args.ownerCandidate,
        verifiedAcceptance: args.verifiedOwnerAcceptance,
        expectedAgent: args.agent,
        sourceHeadSha: args.sourceHeadSha,
        now: new Date(now).toISOString(),
      });
      if (base === null) throw new Error('core-release-base-missing');
      const rule = scope[args.agent];
      const policies: readonly KnowledgeSourceDocumentInput[] = candidate.policyRecords.map(
        (p) => ({
          knowledgeId:
            args.agent.toLowerCase() + '.quickfurno.core.policy.' + digest(p.policyId).slice(0, 32),
          version: current.revision,
          topic: args.agent.toLowerCase() + '.core.policy',
          sourceLayer: 'POLICY_FAQ',
          sourceType: 'POLICY',
          authorityTier: 'APPROVED_BUSINESS_RULE',
          contentFormat: 'PLAIN_TEXT',
          payload: { kind: 'TEXT', text: p.text },
          sourceRef:
            'core.knowledge.export.' +
            args.agent.toLowerCase() +
            '.' +
            digest(p.policyId).slice(0, 32),
          sourceRevision: 'core.export.r' + String(current.revision),
          owner: 'quickfurno',
          approvedBy: 'owner.quickfurno',
          approvedAt: accepted.acceptedAt,
          effectiveFrom: accepted.acceptedAt,
          classification: 'HOSTED_ALLOWED',
          lifecycleState: 'ACTIVE',
          permissions: {
            tenantScope: 'quickfurno',
            allowedAgentScopes: [rule.agentScope],
            allowedPurposes: [rule.purpose],
          },
        }),
      );
      // No mutable catalogue, prices, account eligibility or other-agent policies become corpus documents.
      const documents = Object.freeze([...base.sources, ...policies]);
      if (new Set(documents.map((d) => d.knowledgeId)).size !== documents.length)
        throw new Error('core-release-duplicate');
      for (const doc of documents) {
        normalizeSourceDocument(doc);
        if (
          doc.permissions.tenantScope !== 'quickfurno' ||
          doc.permissions.allowedAgentScopes.length !== 1 ||
          doc.permissions.allowedAgentScopes[0] !== rule.agentScope ||
          doc.permissions.allowedPurposes.length !== 1 ||
          doc.permissions.allowedPurposes[0] !== rule.purpose
        )
          throw new Error('core-release-scope-mismatch');
      }
      // Recheck latest checkpoint immediately before staging to refuse superseded or expired source.
      const latest = await input.consumer.readCurrent();
      if (
        latest?.revision !== current.revision ||
        latest.contentDigest !== current.contentDigest ||
        input.clock() >= Date.parse(latest.expiresAt)
      )
        return Object.freeze({ outcome: 'HOLD' as const });
      const built = await input.builder.build({ revision: candidate.releaseRevision, documents });
      if (
        built.activated ||
        built.revision !== candidate.releaseRevision ||
        built.sourceDocumentsRead !== documents.length
      )
        throw new Error('core-release-builder-violation');
      return Object.freeze({
        outcome: 'CANDIDATE_SEALED_INACTIVE' as const,
        agent: args.agent,
        releaseRevision: candidate.releaseRevision,
        candidateDigest: candidate.candidateDigest,
        evaluationEvidenceRef: evaluated.evidenceRef,
        sourceCount: documents.length,
        chunksStaged: built.chunksStaged,
      });
    },
  });
}
