import { ORCHESTRATION_REASONS, type OrchestrationReason } from '@qf-jarvis/agent-runtime';
import {
  JARVIS_RUNTIME_OUTCOMES,
  type JarvisRuntimeOutcome,
  type JarvisRuntimeResult,
} from '@qf-jarvis/jarvis-runtime';

import type { QuickFurnoWhatsAppAgent } from './contracts.js';

export const SPECIALIST_NO_REPLY_REASONS = [
  'SPECIALIST_NO_REPLY_UNSPECIFIED',
  'ADAPTIVE_SIGNALS_INVALID',
  'RIYA_LEGACY_QUALIFICATION_DISABLED',
  'ANISHA_PREFLIGHT_REFUSED',
  'ACTOR_SUBJECT_MISMATCH',
  'DATA_CLASS_REFUSED',
  'RIYA_CONVERSATION_NOT_OPEN',
  'RIYA_JARVIS_NOT_ALLOWED',
  'RIYA_HUMAN_TAKEOVER',
  'RIYA_AI_PAUSED',
  'RIYA_CANCELLED',
  'RIYA_SUBJECT_BLOCKED',
  'RIYA_PHASE4_CONTEXT_MISSING',
  'RIYA_PHASE4_CONTEXT_VERSION_UNSUPPORTED',
  'RIYA_MATCH_DECISION_MISSING',
  'RIYA_MATCH_DECISION_MISMATCH',
  'RIYA_CONVERTED_PHASE_INVALID',
  'RIYA_CONVERTED_STATE_UNRENDERABLE',
  'RIYA_REQUIREMENT_STATUS_REFUSED',
  'RIYA_CONSENT_SUMMARY_INVALID',
  'RIYA_MATCHING_OWNED_BY_CORE',
  'NORMALIZED_TEXT_MISSING',
  'RIYA_EVOLUTION_UNAVAILABLE',
  'RIYA_CONTINUITY_INVALID',
  'RUNTIME_NO_PROPOSAL',
  'PROPOSAL_REVISION_MISMATCH',
  'PROPOSAL_BODY_INVALID',
  'RIYA_JOURNEY_EVOLUTION_INVALID',
  'RIYA_JOURNEY_CONTEXT_MISSING',
  'RIYA_MODEL_JOURNEY_AUTHORITY_REFUSED',
] as const;

export type SpecialistNoReplyReason = (typeof SPECIALIST_NO_REPLY_REASONS)[number];

export interface SpecialistNoReplyObservation {
  readonly kind: 'NO_REPLY';
  readonly reasonCode: SpecialistNoReplyReason;
  readonly runtimeOutcome?: JarvisRuntimeOutcome;
  readonly refusalReason?: OrchestrationReason;
}

export interface QuickFurnoWhatsAppCompletedNoReplyObservation {
  readonly actor: QuickFurnoWhatsAppAgent;
  readonly reasonCode: SpecialistNoReplyReason;
  readonly runtimeOutcome?: JarvisRuntimeOutcome;
  readonly refusalReason?: OrchestrationReason;
}

type RuntimeDiagnostic = Pick<JarvisRuntimeResult, 'outcome' | 'refusalReason'>;

export type NoReplyReporter = (
  reasonCode: SpecialistNoReplyReason,
  runtimeResult?: RuntimeDiagnostic,
) => null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Only closed vocabularies cross the diagnostic boundary; arbitrary metadata is discarded. */
export function normalizeSpecialistNoReplyObservation(
  value: unknown,
): SpecialistNoReplyObservation | undefined {
  try {
    if (!isRecord(value) || value['kind'] !== 'NO_REPLY') return undefined;
    const suppliedReason = value['reasonCode'];
    const reasonCode = SPECIALIST_NO_REPLY_REASONS.find((reason) => reason === suppliedReason);
    if (reasonCode === undefined) return undefined;
    const suppliedOutcome = value['runtimeOutcome'];
    const runtimeOutcome = JARVIS_RUNTIME_OUTCOMES.find((outcome) => outcome === suppliedOutcome);
    const suppliedRefusal = runtimeOutcome === 'REFUSED' ? value['refusalReason'] : undefined;
    const refusalReason = ORCHESTRATION_REASONS.find((reason) => reason === suppliedRefusal);
    return Object.freeze({
      kind: 'NO_REPLY',
      reasonCode,
      ...(runtimeOutcome === undefined ? {} : { runtimeOutcome }),
      ...(refusalReason === undefined ? {} : { refusalReason }),
    });
  } catch {
    // A custom runtime can supply malformed observations, but cannot influence turn execution.
    return undefined;
  }
}

/** A diagnostic cannot alter the null result or turn an observation failure into a retry. */
export function reportSpecialistNoReply(
  observer: ((observation: SpecialistNoReplyObservation) => void) | undefined,
  reasonCode: SpecialistNoReplyReason,
  runtimeResult?: RuntimeDiagnostic,
): null {
  try {
    const observation = normalizeSpecialistNoReplyObservation({
      kind: 'NO_REPLY',
      reasonCode,
      runtimeOutcome: runtimeResult?.outcome,
      refusalReason: runtimeResult?.refusalReason,
    });
    if (observation !== undefined) observer?.(observation);
  } catch {
    // Diagnostic sinks are powerless and cannot affect customer turn execution.
  }
  return null;
}
