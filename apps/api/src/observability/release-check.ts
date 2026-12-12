import { z } from 'zod';
import { JARVIS_V1_OPENAI_DATA_CONTROLS_REF } from '@qf-jarvis/jarvis-v1-production-profile';
import { bindOpenAIV1SealForProduction } from '../quickfurno-whatsapp/openai-production-seal-binding.js';
import { verifyAarohiInboundSeal } from '../aarohi-phase2/inbound-v2-seal.js';
import { verifyAnishaV2ServingSeal } from '../anisha-release/conversation-v2-seal.js';
import {
  anishaToolLoopFlagsSchema,
  anishaToolLoopPolicyDigest,
} from '../anisha-release/conversation-v2-runtime.js';

const head = z.string().regex(/^[0-9a-f]{40}$/u);
const ref = z.string().regex(/^[A-Za-z0-9._:/-]{1,240}$/u);
const instant = z.iso
  .datetime({ precision: 3 })
  .refine((s) => new Date(Date.parse(s)).toISOString() === s);
const packetSchema = z.strictObject({
  protocol: z.literal('qfj.release-check.v1'),
  sourceHeadSha: head,
  expectedKnowledgeRevision: ref.nullable(),
  policyRevision: ref,
  baseSeal: z.unknown(),
  anishaV2: z.discriminatedUnion('enabled', [
    z.strictObject({ enabled: z.literal(false) }),
    z.strictObject({
      enabled: z.literal(true),
      seal: z.unknown(),
      toolLoop: anishaToolLoopFlagsSchema.optional(),
    }),
  ]),
  aarohiInbound: z.discriminatedUnion('enabled', [
    z.strictObject({ enabled: z.literal(false) }),
    z.strictObject({ enabled: z.literal(true), seal: z.unknown() }),
  ]),
  // The independent integration gate is externally reviewed by the CTO.
  // No database connection or production settings are read by this check.
  ciEvidence: z.strictObject({
    repository: z.literal('quickfurno-maker/qf-jarvis'),
    sourceHeadSha: head,
    runId: z.string().regex(/^[1-9]\d{0,19}$/u),
    qualityGate: z.literal('PASS'),
    integration: z.literal('PASS'),
    reviewedAt: instant,
  }),
});
export type ReleasePacketCheck = Readonly<{
  status: 'PASS' | 'HOLD';
  reason:
    | 'VERIFIED'
    | 'PACKET_INVALID'
    | 'HEAD_MISMATCH'
    | 'CI_EVIDENCE_INVALID'
    | 'BASE_SEAL_REFUSED'
    | 'V2_SEAL_REFUSED'
    | 'AAROHI_SEAL_REFUSED'
    | 'AAROHI_COMPOSITION_HOLD';
}>;
/** Structural/digest verification at the existing operator trust boundary.
 * This verifier cannot create approvals, perform inference or install a release. */
export function verifyDryRunReleasePacket(
  raw: unknown,
  expectedHead: string,
  now: string,
): ReleasePacketCheck {
  const parsed = packetSchema.safeParse(raw);
  const current = Date.parse(now);
  if (!parsed.success || !head.safeParse(expectedHead).success || !Number.isFinite(current))
    return { status: 'HOLD', reason: 'PACKET_INVALID' };
  const value = parsed.data;
  if (value.sourceHeadSha !== expectedHead || value.ciEvidence.sourceHeadSha !== expectedHead)
    return { status: 'HOLD', reason: 'HEAD_MISMATCH' };
  if (Date.parse(value.ciEvidence.reviewedAt) > current)
    return { status: 'HOLD', reason: 'CI_EVIDENCE_INVALID' };
  try {
    const base = bindOpenAIV1SealForProduction(
      value.baseSeal,
      expectedHead,
      value.expectedKnowledgeRevision,
    );
    if (!base.ok) return { status: 'HOLD', reason: 'BASE_SEAL_REFUSED' };
    if (value.anishaV2.enabled) {
      try {
        verifyAnishaV2ServingSeal(value.anishaV2.seal, {
          sourceHeadSha: expectedHead,
          baseSeal: value.baseSeal,
          dataControlsRef: JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
          policyRevision: value.policyRevision,
          tiers: base.binding,
          now,
          ...(value.anishaV2.toolLoop === undefined
            ? {}
            : { toolLoopPolicyDigest: anishaToolLoopPolicyDigest(value.anishaV2.toolLoop) }),
        });
      } catch {
        return { status: 'HOLD', reason: 'V2_SEAL_REFUSED' };
      }
    }
    if (value.aarohiInbound.enabled) {
      try {
        verifyAarohiInboundSeal(value.aarohiInbound.seal, {
          sourceHeadSha: expectedHead,
          baseSeal: value.baseSeal,
          dataControlsRef: JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
          policyRevision: value.policyRevision,
          tiers: base.binding,
          now,
        });
      } catch {
        return { status: 'HOLD', reason: 'AAROHI_SEAL_REFUSED' };
      }
      // A4 is a planner only. Until the actual serving composition is certified,
      // a reviewed artifact does not make activation safe.
      return { status: 'HOLD', reason: 'AAROHI_COMPOSITION_HOLD' };
    }
    return { status: 'PASS', reason: 'VERIFIED' };
  } catch {
    return { status: 'HOLD', reason: 'BASE_SEAL_REFUSED' };
  }
}
