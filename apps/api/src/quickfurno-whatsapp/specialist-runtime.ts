import {
  isProjectMapsLink,
  RIYA_EXACT_LOCATION_QUESTION,
  RIYA_AREA_LIST_QUESTION,
  RIYA_MAP_LINK_ACK,
} from './riya-location-ask.js';
import { createInboundEnvelope } from '@qf-jarvis/agent-runtime';
import type {
  ProposedReplyJarvisRuntime,
  RiyaConversationEvolutionJarvisRuntime,
} from '@qf-jarvis/jarvis-runtime';
import { createRiyaConversationContinuityState } from '@qf-jarvis/riya-conversation-continuity';
import { evolveRiyaConversation } from '@qf-jarvis/riya-conversation-evolution';
import { composeConversationAwareInput } from '@qf-jarvis/semantic-context-engine';
import { runCustomerTurnWorkflow } from '../riya-customer-orchestration/mastra-customer-turn-runner.js';
import { QFJ_RIYA_CONSENT_SUMMARY_MAX_CHARS } from './contracts.js';
import type {
  QuickFurnoLeadQualificationMaterialV1,
  QuickFurnoQualificationProposal,
  QuickFurnoRiyaLocationProposalV1,
  QuickFurnoWhatsAppAgent,
  QuickFurnoWhatsAppConversationContextV1,
  QuickFurnoWhatsAppReplyProposal,
  QuickFurnoWhatsAppTurnMaterialV2,
  QuickFurnoWhatsAppWorkerMaterial,
  QuickFurnoWhatsAppWorkerProposal,
} from './contracts.js';
import type { ServiceBlueprintRegistry } from '@qf-jarvis/client-intelligence';
import { buildWhatsAppClientIntelligence } from './client-intelligence-adapter.js';
import {
  composeAnishaCoreVendorFacts,
  needsAnishaCoreVendorContext,
  type AnishaCoreVendorContextReader,
} from './anisha-core-context.js';
import { assessAnishaWhatsAppPreflight } from './anisha-vendor-preflight.js';
import { parseExplicitAnishaPreference } from './anisha-explicit-preference.js';
import type { AnishaVendorMemoryLifecycle } from './anisha-memory-lifecycle.js';
import {
  composeAnishaVendorMemoryHint,
  type AnishaVendorMemoryReader,
} from './anisha-vendor-memory.js';

import {
  reportSpecialistNoReply,
  type NoReplyReporter,
  type SpecialistNoReplyObservation,
} from './no-reply-diagnostics.js';

export type QuickFurnoWhatsAppSpecialistObservation =
  | {
      readonly kind: 'MODEL_ROUTE_SELECTED';
      readonly complexity: 'SIMPLE' | 'STANDARD' | 'COMPLEX';
      readonly releaseId: string;
    }
  | SpecialistNoReplyObservation;

export type QuickFurnoWhatsAppSpecialistObserver = (
  observation: QuickFurnoWhatsAppSpecialistObservation,
) => void;

export interface QuickFurnoWhatsAppSpecialistRuntime {
  process(
    material: QuickFurnoWhatsAppWorkerMaterial,
    conversationContext?: QuickFurnoWhatsAppConversationContextV1,
    observer?: QuickFurnoWhatsAppSpecialistObserver,
  ): Promise<QuickFurnoWhatsAppWorkerProposal | null>;
}

type WhatsAppJarvisRuntime = ProposedReplyJarvisRuntime &
  Partial<
    Pick<RiyaConversationEvolutionJarvisRuntime, 'processInboundForRiyaConversationEvolution'>
  >;

export interface QuickFurnoWhatsAppSpecialistRuntimeConfig {
  readonly runtimeId: string;
  readonly jarvisRuntime: WhatsAppJarvisRuntime;
  /** Require Core context for journey actions; ordinary governed replies may proceed without it. */
  readonly requireRiyaJourneyContext?: boolean;
  /** Phase 4 is bound only to the owner-approved knowledge revision. */
  readonly riyaPhase4Consent?: boolean;
  readonly RIYA_LOCATION_ASK?: boolean;
  /** Optional CI-05 registry. Absence preserves the current no-opportunity production behavior. */
  readonly serviceBlueprintRegistry?: ServiceBlueprintRegistry;
  /**
   * AN-A2 optional, owner-governed derived vendor preference reader.
   * No binding is supplied by production, so durable reads remain OFF.
   * The reader must be subject-scoped and backed by the existing governed store.
   */
  readonly anishaMemoryReader?: AnishaVendorMemoryReader;
  /** Optional staging-only allowlisted explicit vendor preference writer. */
  readonly anishaPreferenceRecorder?: Pick<AnishaVendorMemoryLifecycle, 'recordExplicitPreference'>;
  /** AN-A3 optional signed Core vendor facts reader (unbound in production). */
  readonly anishaCoreContextReader?: AnishaCoreVendorContextReader;
}

function isQualificationMaterial(
  material: QuickFurnoWhatsAppWorkerMaterial,
): material is QuickFurnoLeadQualificationMaterialV1 {
  return 'purpose' in material;
}

const expectedSubjectByActor: Readonly<
  Record<QuickFurnoWhatsAppAgent, QuickFurnoWhatsAppTurnMaterialV2['subjectType']>
> = Object.freeze({ RIYA: 'client', ANISHA: 'vendor', AAROHI: 'prospect' });

function riyaContinuityFromMaterial(material: QuickFurnoWhatsAppTurnMaterialV2) {
  const journey = material.clientJourney;
  if (journey === undefined || material.coreAvailability === undefined) return null;
  const requirement = journey.activeRequirement;
  const requiredMissing = [
    ...(requirement.serviceInterest === undefined ? (['serviceInterest'] as const) : []),
    ...(requirement.location === undefined ? (['location'] as const) : []),
    ...(requirement.budget === undefined ? (['budget'] as const) : []),
    ...(requirement.timeline === undefined ? (['timeline'] as const) : []),
  ];
  try {
    return createRiyaConversationContinuityState({
      version: 1,
      tenantId: material.tenantId,
      conversationId: material.conversationId,
      continuityRevision: requirement.revision,
      phase: requirement.phase,
      discovery: {
        ...(requirement.serviceInterest === undefined
          ? {}
          : { serviceInterestRef: requirement.serviceInterest }),
        ...(requirement.location === undefined ? {} : { locationRef: requirement.location }),
        ...(requirement.propertyType === undefined
          ? {}
          : { propertyTypeRef: requirement.propertyType }),
        ...(requirement.scope === undefined ? {} : { scopeSummary: requirement.scope }),
        ...(requirement.budget === undefined ? {} : { budgetNote: requirement.budget }),
        ...(requirement.timeline === undefined ? {} : { timelineNote: requirement.timeline }),
        ...(requirement.consultationPreference === undefined
          ? {}
          : { consultationPreferenceRef: requirement.consultationPreference }),
        completeness:
          requiredMissing.length === 0 ? 'SUFFICIENT_FOR_CORE_REVIEW' : 'MORE_DISCOVERY_REQUIRED',
        ...(requiredMissing.length === 0 ? {} : { missingFields: requiredMissing }),
      },
      fieldProvenance: requirement.provenance,
      summaryConfirmed: requirement.summaryConfirmed,
    });
  } catch {
    return null;
  }
}

function riyaLifetimeContextFromMaterial(material: QuickFurnoWhatsAppTurnMaterialV2) {
  const journey = material.clientJourney;
  if (journey?.version !== 2) return undefined;

  const properties = [...journey.properties]
    .sort((left, right) => {
      if (left.relation === right.relation) return 0;
      return left.relation === 'current' ? -1 : 1;
    })
    .slice(0, 3)
    .map((property) =>
      Object.freeze({
        relation: property.relation,
        ...(property.area === undefined ? {} : { area: property.area }),
        ...(property.propertyType === undefined ? {} : { propertyType: property.propertyType }),
        ...(property.bhk === undefined ? {} : { bhk: property.bhk }),
        ...(property.projectStage === undefined ? {} : { projectStage: property.projectStage }),
      }),
    );

  const seenServices = new Set<string>();
  const pastServices = [];
  for (const requirement of journey.pastRequirements) {
    if (seenServices.has(requirement.categoryRef)) continue;
    seenServices.add(requirement.categoryRef);
    pastServices.push(
      Object.freeze({
        serviceRef: requirement.categoryRef,
        status: requirement.status,
      }),
    );
    if (pastServices.length >= 6) break;
  }

  return Object.freeze({
    version: 1 as const,
    authority: 'QUICKFURNO_CORE_CONTEXT' as const,
    isReturningClient: journey.isReturningClient,
    lastSeenAt: journey.lastSeenAt,
    properties: Object.freeze(properties),
    pastServices: Object.freeze(pastServices),
  });
}

function riyaConversationProposal(
  material: QuickFurnoWhatsAppTurnMaterialV2,
  current: NonNullable<ReturnType<typeof riyaContinuityFromMaterial>>,
  result: Awaited<
    ReturnType<
      NonNullable<
        RiyaConversationEvolutionJarvisRuntime['processInboundForRiyaConversationEvolution']
      >
    >
  >,
  noReply: NoReplyReporter,
): QuickFurnoWhatsAppReplyProposal | null {
  const proposal = result.proposedReply;
  if (proposal === undefined) return noReply('RUNTIME_NO_PROPOSAL', result.runtimeResult);
  if (proposal.boundRevision !== material.revision) return noReply('PROPOSAL_REVISION_MISMATCH');
  if (proposal.replyBody.length < 1 || proposal.replyBody.length > 4096)
    return noReply('PROPOSAL_BODY_INVALID');

  let journeyProposal: QuickFurnoWhatsAppReplyProposal['clientJourneyProposal'];
  if (result.observationBatch !== undefined || result.clientProfileObservation !== undefined) {
    let next;
    try {
      next =
        result.observationBatch === undefined
          ? { state: current }
          : evolveRiyaConversation({ current, batch: result.observationBatch });
    } catch {
      return noReply('RIYA_JOURNEY_EVOLUTION_INVALID');
    }
    const batch = result.observationBatch;
    const clientJourney = material.clientJourney;
    if (clientJourney === undefined) return noReply('RIYA_JOURNEY_CONTEXT_MISSING');
    journeyProposal = Object.freeze({
      version: 1 as const,
      profileId: clientJourney.profileId,
      profileRevision: clientJourney.profileRevision,
      requirementId: clientJourney.activeRequirement.requirementId,
      requirementRevision: clientJourney.activeRequirement.revision,
      nextPhase: next.state.phase,
      summaryConfirmed: next.state.summaryConfirmed,
      ...(result.clientProfileObservation === undefined
        ? {}
        : {
            name: Object.freeze({
              value: result.clientProfileObservation.name,
              provenance: 'user_stated' as const,
            }),
          }),
      sets: Object.freeze(
        (batch?.observations ?? []).flatMap((observation) =>
          observation.operation === 'SET' && observation.value !== undefined
            ? [
                Object.freeze({
                  field: observation.field,
                  value: observation.value,
                  provenance: observation.provenance as 'user_stated' | 'model_inferred',
                }),
              ]
            : [],
        ),
      ),
      clears: Object.freeze(
        (batch?.observations ?? [])
          .filter((observation) => observation.operation === 'CLEAR')
          .map((observation) =>
            Object.freeze({
              field: observation.field,
              provenance: 'user_stated' as const,
            }),
          ),
      ),
    });
  }

  return Object.freeze({
    actor: 'RIYA' as const,
    proposalId: proposal.proposalId,
    boundRevision: proposal.boundRevision,
    body: proposal.replyBody,
    ...(journeyProposal === undefined ? {} : { clientJourneyProposal: journeyProposal }),
  });
}

const AREA_QUESTION = 'Which locality is the property in? You can reply with just the locality.';
const SUMMARY_CONFIRMATION =
  /^(?:yes|yes,? (?:that(?:'|\u2019)s (?:right|correct)|correct)|correct|that(?:'|\u2019)s (?:right|correct)|all correct|confirmed|haan|ha|sahi hai|bilkul sahi|हाँ|हां|जी हाँ|सही है|बिल्कुल सही|ठीक है)[.!।]?$/iu;
const DECLINE_LABEL = 'no, not now';
const AGREE_LABEL = 'yes, i agree';

function phase4BoundProposal(
  noReply: NoReplyReporter,
  material: QuickFurnoWhatsAppTurnMaterialV2,
  body: string,
  nextPhase: NonNullable<QuickFurnoWhatsAppReplyProposal['clientJourneyProposal']>['nextPhase'],
  summaryConfirmed: boolean,
  area?: string,
  locationProposal?: QuickFurnoRiyaLocationProposalV1,
): QuickFurnoWhatsAppReplyProposal | null {
  const journey = material.clientJourney;
  if (journey === undefined) return noReply('RIYA_JOURNEY_CONTEXT_MISSING');
  return Object.freeze({
    actor: 'RIYA' as const,
    proposalId:
      'riya.phase4:' +
      material.inboundMessageId +
      ':' +
      String(material.revision) +
      ':' +
      nextPhase,
    boundRevision: material.revision,
    body,
    clientJourneyProposal: Object.freeze({
      version: 1 as const,
      profileId: journey.profileId,
      profileRevision: journey.profileRevision,
      requirementId: journey.activeRequirement.requirementId,
      requirementRevision: journey.activeRequirement.revision,
      nextPhase,
      summaryConfirmed,
      ...(locationProposal === undefined ? {} : { locationProposal }),
      sets: Object.freeze(
        area === undefined
          ? []
          : [{ field: 'area' as const, value: area, provenance: 'user_stated' as const }],
      ),
      clears: Object.freeze([]),
    }),
  });
}

function currentArea(material: QuickFurnoWhatsAppTurnMaterialV2): string | undefined {
  const journey = material.clientJourney;
  if (journey?.version !== 2) return undefined;
  const properties = journey.properties.filter((p) => p.relation === 'current');
  return properties.length === 1 ? properties[0]?.area : undefined;
}

// Do not introduce a locality catalogue or infer a locality from a sentence fragment.
// Core checks length and provenance, not locality names. Only an explicit current user statement
// can supply the proposal; the non-authoritative context can disambiguate a direct answer but
// must never supply the area value itself.
function statedArea(
  material: QuickFurnoWhatsAppTurnMaterialV2,
  context?: QuickFurnoWhatsAppConversationContextV1,
): string | undefined {
  if (
    material.inbound.messageType !== 'text' ||
    material.inbound.forwarded ||
    material.inbound.frequentlyForwarded
  )
    return undefined;
  const text = material.normalizedText?.trim() ?? '';
  if (material.inbound.normalizedText?.trim() !== text) return undefined;
  const withoutLabel = text.replace(
    /^(?:(?:my )?(?:area|locality)(?:\s*:\s*|\s+is\s+)|(?:my )?(?:property|home|flat|apartment) is in\s+)/iu,
    '',
  );
  const explicit = withoutLabel === text ? undefined : withoutLabel.replace(/[.]$/u, '');
  const lines = context?.text.trim().split('\n') ?? [];
  const previousQuestion = lines.at(-1) === 'USER: ' + text ? lines.at(-2) : lines.at(-1);
  const direct =
    material.clientJourney?.activeRequirement.phase === 'LOCATION' &&
    material.clientMatchDecision?.missingFields.includes('area') === true &&
    previousQuestion === 'ASSISTANT: ' + AREA_QUESTION
      ? text
      : undefined;
  const area = (explicit ?? direct)?.trim();
  if (
    area === undefined ||
    area.length < 2 ||
    area.length > 128 ||
    !/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .'-]*$/u.test(area) ||
    /\b(?:yes|no|not|now|later|thanks|thank you|hello|hi|help|what|why|how|and|or|but|budget|timeline|lakh|month|week|please|agree|correct|same|there|unknown|maybe|probably|think|unsure|either|need|want|change)\b/iu.test(
      area,
    )
  )
    return undefined;
  return area;
}

function hasSummaryControlCharacter(value: string): boolean {
  return Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

function phase4Summary(
  material: QuickFurnoWhatsAppTurnMaterialV2,
  locationShared = false,
): string | null {
  const j = material.clientJourney;
  const a = material.coreAvailability;
  if (j === undefined || a === undefined) return null;
  const r = j.activeRequirement;
  const area = currentArea(material);
  const service = a.services.find((s) => s.ref === r.serviceInterest);
  const city = a.cities.find((c) => c.ref === r.location);
  const mapping = a.availability.find((row) => row.serviceRef === service?.ref);
  if (
    j.name === undefined ||
    service === undefined ||
    city === undefined ||
    mapping === undefined ||
    !(mapping.cityRefs === 'ALL' || mapping.cityRefs.includes(city.ref)) ||
    area === undefined ||
    area.length < 2 ||
    r.propertyType === undefined ||
    r.budget === undefined ||
    r.timeline === undefined
  )
    return null;
  const bhk = j.version === 2 ? j.properties.find((p) => p.relation === 'current')?.bhk : undefined;
  const values = [
    j.name,
    service.displayName,
    city.displayName,
    area,
    r.propertyType,
    r.budget,
    r.timeline,
    ...(bhk === undefined ? [] : [bhk]),
  ];
  if (values.some((value) => value.trim().length === 0 || hasSummaryControlCharacter(value)))
    return null;
  const lines = [
    'Your requirement:',
    'Name: ' + j.name,
    'Service: ' + service.displayName,
    'Location: ' + area + ', ' + city.displayName + (locationShared ? ' (location shared)' : ''),
    'Property: ' +
      r.propertyType +
      (bhk === undefined || r.propertyType.includes(bhk) ? '' : ', ' + bhk),
    'Budget: ' + r.budget,
    'Preferred timeline: ' + r.timeline,
  ];
  if (r.scope !== undefined) {
    if (hasSummaryControlCharacter(r.scope)) return null;
    lines.push('Scope: ' + r.scope);
  }
  const body = lines.join('\n');
  return body.length <= QFJ_RIYA_CONSENT_SUMMARY_MAX_CHARS ? body : null;
}

// Core PR #704 owns matching. This boundary only renders bound, read-only status facts.
function convertedRiyaBody(
  decision: NonNullable<QuickFurnoWhatsAppTurnMaterialV2['clientMatchDecision']>,
  agreedButton: boolean,
): string | null {
  const count = decision.assignmentCount;
  if (
    decision.leadId === undefined ||
    decision.coreReady ||
    decision.missingFields.length !== 0 ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    count > 6
  )
    return null;
  if (decision.state === 'BLOCKED' && count === 0) {
    switch (decision.reasonCode) {
      case 'LEAD_HELD_FOR_TESTING':
        return agreedButton
          ? 'Your request is registered. It is on hold for testing, so no professionals have been assigned.'
          : 'Your registered request is on hold for testing. No professionals have been assigned.';
      case 'MATCHING_NOT_STARTED':
        return 'Your request is registered. Matching has not started.';
      case 'MATCHING_IN_PROGRESS':
        return 'Your request is registered. We are checking for eligible professionals. No professionals have been assigned yet.';
      case 'DUPLICATE_REQUEST':
        return 'Your request is registered. A duplicate request was identified, so no new matching attempt has been started for it.';
      case 'AUTO_ASSIGNMENT_PAUSED':
        return 'Your request is registered. Automatic matching is currently paused.';
      case 'MANUAL_REVIEW':
        return 'Your request is registered. It needs manual review before matching can proceed.';
      default:
        return null;
    }
  }
  if (
    decision.state === 'WAITING_FOR_SUPPLY' &&
    count === 0 &&
    decision.reasonCode === 'NO_ELIGIBLE_VENDORS'
  ) {
    return 'Your request is registered. There are no eligible professionals available for this request at the moment.';
  }
  if (decision.state === 'PARTIALLY_MATCHED' && count >= 1 && count <= 2) {
    return count === 1
      ? 'Your request is registered. One professional assignment is recorded so far. You choose whether to proceed with any quote you receive.'
      : 'Your request is registered. Two professional assignments are recorded so far. You choose whether to proceed with any quote you receive.';
  }
  if (decision.state === 'MATCHED' && count >= 3) {
    // This is the recorded assignment count, not a promise of concurrent active vendors or calls.
    return (
      'Your request is registered and matched. There are ' +
      String(count) +
      ' professional assignments recorded for it. You choose whether to proceed with any quote you receive.'
    );
  }
  return null;
}
/** R1 is explicitly negotiated in signed material, never inferred from an address.
 * Core owns list pagination, resolution, canonical area and the durable ask state. */
function exactLocationTurn(
  material: QuickFurnoWhatsAppTurnMaterialV2,
  noReply: NoReplyReporter,
  text: string,
): QuickFurnoWhatsAppReplyProposal | null | undefined {
  const l = material.clientLocation,
    j = material.clientJourney,
    m = material.clientMatchDecision,
    r = j?.activeRequirement;
  const props = j?.version === 2 ? j.properties.filter((p) => p.relation === 'current') : [];
  if (
    l?.mode !== 'R1' ||
    !r ||
    l.requirementId !== r.requirementId ||
    l.requirementRevision !== r.revision ||
    props.length !== 1 ||
    props[0]?.propertyId !== l.propertyId ||
    l.area !== (props[0].area ?? '') ||
    !material.coreAvailability?.cities.some((c) => c.ref === r.location)
  )
    return noReply('RIYA_MATCH_DECISION_MISMATCH');
  const pin = material.inbound.messageType === 'location';
  const map = material.inbound.messageType === 'text' && isProjectMapsLink(text);
  if (l.state === 'LINK_PENDING' || l.state === 'AREA_LIST')
    return noReply('RIYA_PHASE4_CONTEXT_MISSING');
  if (l.state === 'SHARED' || l.state === 'SKIPPED')
    return pin || map ? noReply('RIYA_PHASE4_CONTEXT_MISSING') : undefined;
  if (
    (r.phase !== 'LOCATION' && r.phase !== 'SUMMARY') ||
    r.status === 'converted' ||
    m?.coreReady !== false ||
    !['REQUIREMENT_INCOMPLETE', 'LEAD_REQUIRED'].includes(m.state) ||
    (r.phase === 'LOCATION' && !m.missingFields.includes('area')) ||
    (r.phase === 'SUMMARY' && (m.state !== 'LEAD_REQUIRED' || m.missingFields.length !== 0))
  )
    return noReply('RIYA_PHASE4_CONTEXT_MISSING');
  const clean = !material.inbound.forwarded && !material.inbound.frequentlyForwarded;
  if (
    /^(?:stop|unsubscribe|do not contact me|don't contact me|message mat karo|बंद करो)[.!?।]*$/iu.test(
      text,
    )
  )
    return noReply('RIYA_PHASE4_CONTEXT_MISSING');
  const emit = (
    action: QuickFurnoRiyaLocationProposalV1['action'],
    body: string,
    fields: Pick<QuickFurnoRiyaLocationProposalV1, 'pinInboundMessageId' | 'mapLink'> = {},
  ) =>
    phase4BoundProposal(noReply, material, body, 'LOCATION', false, undefined, {
      version: 1,
      action,
      propertyId: l.propertyId,
      sourceInboundMessageId: material.inboundMessageId,
      ...fields,
    });
  if (pin) {
    if (material.dataClass !== 'LOCAL_ONLY') return noReply('DATA_CLASS_REFUSED');
    const point = material.inbound.location;
    if (
      clean &&
      point &&
      Number.isFinite(point.latitude) &&
      Math.abs(point.latitude) <= 90 &&
      Number.isFinite(point.longitude) &&
      Math.abs(point.longitude) <= 180 &&
      l.validation?.sourceInboundMessageId === material.inboundMessageId &&
      l.validation.outcome === 'MATCH'
    )
      return emit('ACCEPT_EXACT_PIN', 'Thanks for sharing your project location.', {
        pinInboundMessageId: material.inboundMessageId,
      });
    return emit('REQUEST_AREA_LIST', RIYA_AREA_LIST_QUESTION);
  }
  if (map) {
    if (material.dataClass !== 'LOCAL_ONLY' || !clean || material.inbound.normalizedText !== text)
      return noReply('DATA_CLASS_REFUSED');
    return emit('SUBMIT_MAP_LINK', RIYA_MAP_LINK_ACK, { mapLink: text });
  }
  if (material.dataClass !== 'HOSTED_ALLOWED') return noReply('DATA_CLASS_REFUSED');
  if (l.state === 'ASKED') return emit('REQUEST_AREA_LIST', RIYA_AREA_LIST_QUESTION);
  if (!clean) return noReply('RIYA_PHASE4_CONTEXT_MISSING');
  if (r.phase === 'SUMMARY' && !SUMMARY_CONFIRMATION.test(text)) return undefined;
  return emit('REQUEST_EXACT', RIYA_EXACT_LOCATION_QUESTION);
}

function optionalLocationTurn(
  material: QuickFurnoWhatsAppTurnMaterialV2,
  noReply: NoReplyReporter,
  text: string,
): QuickFurnoWhatsAppReplyProposal | null | undefined {
  const l = material.clientLocation,
    j = material.clientJourney,
    m = material.clientMatchDecision;
  const pinTurn = material.inbound.messageType === 'location';
  if (l === undefined) return pinTurn ? noReply('RIYA_PHASE4_CONTEXT_MISSING') : undefined;
  const r = j?.activeRequirement;
  const p = j?.version === 2 ? j.properties.filter((x) => x.relation === 'current') : undefined;
  if (r === undefined) return noReply('RIYA_MATCH_DECISION_MISMATCH');
  if (
    l.requirementId !== r.requirementId ||
    l.requirementRevision !== r.revision ||
    p?.length !== 1 ||
    l.propertyId !== p[0]?.propertyId ||
    l.area !== p[0].area ||
    !material.coreAvailability?.cities.some((c) => c.ref === r.location)
  )
    return noReply('RIYA_MATCH_DECISION_MISMATCH');
  if (
    r.phase !== 'SUMMARY' ||
    m?.state !== 'LEAD_REQUIRED' ||
    m.missingFields.length !== 0 ||
    m.coreReady ||
    r.status === 'converted'
  ) {
    return pinTurn ? noReply('RIYA_PHASE4_CONTEXT_MISSING') : undefined;
  }
  const lang = j?.preferredLanguage ?? 'en';
  const localized = (en: string, hi: string, hinglish: string) =>
    lang === 'hi' ? hi : lang === 'hinglish' ? hinglish : en;
  const clean = !material.inbound.forwarded && !material.inbound.frequentlyForwarded;
  const confirmation =
    clean && material.inbound.messageType === 'text' && SUMMARY_CONFIRMATION.test(text);
  const skip =
    clean &&
    ((material.inbound.messageType === 'button_reply' &&
      material.inbound.selection?.id === 'riya.location.skip.v1') ||
      (material.inbound.messageType === 'text' &&
        /^(?:no|no,? not now|skip|skip location|not now|no thanks|continue without (?:the )?(?:pin|location)|nahi|nahin|nhi|abhi nahi|location nahi|location nahi bhejna|bina location ke|नहीं|नही|अभी नहीं|लोकेशन नहीं|बिना लोकेशन के)[.!।]?$/iu.test(
          text,
        )));
  const action = (
    kind: QuickFurnoRiyaLocationProposalV1['action'],
    pin?: string,
  ): QuickFurnoRiyaLocationProposalV1 =>
    Object.freeze({
      version: 1,
      action: kind,
      propertyId: l.propertyId,
      sourceInboundMessageId: material.inboundMessageId,
      ...(pin === undefined ? {} : { pinInboundMessageId: pin }),
    });
  const summary = (kind: 'SKIP' | 'ACCEPT_PIN' | 'USE_PIN', pin?: string) => {
    const body = phase4Summary(material, kind !== 'SKIP');
    return body === null
      ? noReply('RIYA_CONSENT_SUMMARY_INVALID')
      : phase4BoundProposal(noReply, material, body, 'CONSENT', true, undefined, action(kind, pin));
  };
  if (pinTurn) {
    // Only the negotiated local deterministic path sees the raw coordinates.
    // Core owns the actual service-area polygon and canonical locality mapping.
    if (material.dataClass !== 'LOCAL_ONLY' || l.state !== 'ASKED')
      return noReply('DATA_CLASS_REFUSED');
    const pin = material.inbound.location,
      v = l.validation;
    const valid =
      pin !== undefined &&
      Number.isFinite(pin.latitude) &&
      Math.abs(pin.latitude) <= 90 &&
      Number.isFinite(pin.longitude) &&
      Math.abs(pin.longitude) <= 180;
    if (
      clean &&
      valid &&
      v?.sourceInboundMessageId === material.inboundMessageId &&
      v.outcome === 'MATCH'
    )
      return summary('ACCEPT_PIN', material.inboundMessageId);
    const mismatch = v?.outcome === 'AREA_MISMATCH';
    const outside = v?.outcome === 'OUTSIDE_SERVICE_AREA';
    const body = mismatch
      ? localized(
          'That location does not match the locality you gave. We can continue with the typed locality. Please confirm it or correct it.',
          'यह लोकेशन बताए गए इलाके से मेल नहीं खाती। हम बताए गए इलाके से आगे बढ़ सकते हैं। कृपया उसे सही करें या पुष्टि करें।',
          'Yeh location aapke bataye area se match nahi karti. Typed area se aage badh sakte hain. Please area confirm ya correct karein.',
        )
      : outside
        ? localized(
            'That location is outside our service area. We can continue with your typed locality if that is correct. Please confirm it or correct it.',
            'यह लोकेशन हमारे सेवा क्षेत्र से बाहर है। अगर बताया गया इलाका सही है तो हम उससे आगे बढ़ सकते हैं। कृपया पुष्टि करें या सुधारें।',
            'Yeh pin service area ke bahar hai. Agar typed area sahi hai toh usse continue kar sakte hain. Please confirm ya correct karein.',
          )
        : localized(
            'I could not verify that location. No problem, we can use your typed locality. Please confirm it or correct it.',
            'मैं इस लोकेशन की पुष्टि नहीं कर पाई। कोई बात नहीं, बताए गए इलाके से आगे बढ़ सकते हैं। कृपया पुष्टि करें या सुधारें।',
            'Location verify nahi ho payi. Koi baat nahi, typed area se continue kar sakte hain. Please confirm ya correct karein.',
          );
    return phase4BoundProposal(
      noReply,
      material,
      body,
      'SUMMARY',
      false,
      undefined,
      action('SKIP'),
    );
  }
  if (l.state === 'NOT_ASKED' && confirmation) {
    return phase4BoundProposal(
      noReply,
      material,
      localized(
        'If you like, share the property location using the WhatsApp location button so we can find nearby professionals. It is optional; you can skip it and use your typed locality.',
        'अगर आप चाहें तो WhatsApp लोकेशन बटन से प्रॉपर्टी की लोकेशन भेजें, ताकि नज़दीकी पेशेवर मिल सकें। यह वैकल्पिक है; आप इसे छोड़कर बताए गए इलाके से आगे बढ़ सकते हैं।',
        'Aap chahein toh WhatsApp location button se property ki location bhej dein, taaki nearby professionals mil sakein. Yeh optional hai; skip karke typed area se continue kar sakte hain.',
      ),
      'SUMMARY',
      false,
      undefined,
      action('REQUEST'),
    );
  }
  if (l.state === 'ASKED' && (skip || confirmation)) return summary('SKIP');
  if (l.state === 'SHARED' && confirmation && l.acceptedPinInboundMessageId !== undefined)
    return summary('USE_PIN', l.acceptedPinInboundMessageId);
  // Ordinary questions/corrections keep the existing governed flow. Core marks ASKED
  // as skipped atomically on an ordinary reply; the request must never be repeated.
  return undefined;
}

// undefined means the existing governed model may draft an ordinary discovery/FAQ reply.
// null is an intentional refusal. Deterministic consent/converted-lead turns never call the model.
function phase4RiyaTurn(
  material: QuickFurnoWhatsAppTurnMaterialV2,
  context: QuickFurnoWhatsAppConversationContextV1 | undefined,
  noReply: NoReplyReporter,
  locationAsk = false,
): QuickFurnoWhatsAppReplyProposal | null | undefined {
  if (material.conversationState !== 'OPEN') return noReply('RIYA_CONVERSATION_NOT_OPEN');
  if (!material.jarvisAllowed) return noReply('RIYA_JARVIS_NOT_ALLOWED');
  if (material.humanTakeover) return noReply('RIYA_HUMAN_TAKEOVER');
  if (material.aiPaused) return noReply('RIYA_AI_PAUSED');
  if (material.cancelled) return noReply('RIYA_CANCELLED');
  if (material.subjectStatus !== 'clear') return noReply('RIYA_SUBJECT_BLOCKED');
  if (
    material.dataClass !== 'HOSTED_ALLOWED' &&
    !(
      material.dataClass === 'LOCAL_ONLY' &&
      (material.inbound.messageType === 'location' ||
        (locationAsk &&
          material.clientLocation?.mode === 'R1' &&
          typeof material.normalizedText === 'string' &&
          isProjectMapsLink(material.normalizedText))) &&
      material.clientLocation !== undefined
    )
  )
    return noReply('DATA_CLASS_REFUSED');

  const j = material.clientJourney;
  const m = material.clientMatchDecision;
  const selection =
    material.inbound.messageType === 'button_reply'
      ? material.inbound.selection?.title?.trim().toLowerCase()
      : undefined;
  const text = material.normalizedText?.trim() ?? '';
  const consentInput =
    selection === AGREE_LABEL || selection === DECLINE_LABEL || text.toLowerCase() === AGREE_LABEL;
  const requirement = j?.activeRequirement;
  if (
    m !== undefined &&
    (m.requirementId !== requirement?.requirementId ||
      m.requirementRevision !== requirement.revision)
  )
    return noReply('RIYA_MATCH_DECISION_MISMATCH');
  if (
    requirement !== undefined &&
    requirement.status !== 'converted' &&
    requirement.status !== 'discovering' &&
    requirement.status !== 'ready_for_lead'
  )
    return noReply('RIYA_REQUIREMENT_STATUS_REFUSED');
  const authorityRequired =
    material.inbound.messageType === 'location' ||
    consentInput ||
    m?.state === 'READY' ||
    requirement?.status === 'converted' ||
    requirement?.phase === 'CONTACT' ||
    requirement?.phase === 'CONSENT' ||
    requirement?.phase === 'COMPLETE' ||
    (requirement?.phase === 'SUMMARY' && SUMMARY_CONFIRMATION.test(text));

  // Journey projections are optional outside Core's approved rollout scope. Choose the ordinary
  // governed reply path before any runtime call; never retry a refused or executed journey turn.
  // Consent, summary confirmation and matching still require the complete bound Core context.
  if (j === undefined || material.coreAvailability === undefined)
    return authorityRequired ? noReply('RIYA_PHASE4_CONTEXT_MISSING') : undefined;
  if (j.version !== 2)
    return authorityRequired ? noReply('RIYA_PHASE4_CONTEXT_VERSION_UNSUPPORTED') : undefined;
  const r = j.activeRequirement;
  if (m === undefined)
    return authorityRequired ? noReply('RIYA_MATCH_DECISION_MISSING') : undefined;
  if (material.clientLocation?.mode === 'R1') {
    if (!locationAsk) return noReply('RIYA_PHASE4_CONTEXT_MISSING');
    const exact = exactLocationTurn(material, noReply, text);
    if (exact !== undefined) return exact;
  }
  const location = optionalLocationTurn(material, noReply, text);
  if (location !== undefined) return location;
  if (material.inbound.messageType === 'location') return noReply('DATA_CLASS_REFUSED');
  if (r.status === 'converted') {
    if (r.phase !== 'COMPLETE') return noReply('RIYA_CONVERTED_PHASE_INVALID');
    const body = convertedRiyaBody(m, selection === AGREE_LABEL);
    return body === null
      ? noReply('RIYA_CONVERTED_STATE_UNRENDERABLE')
      : phase4BoundProposal(noReply, material, body, 'COMPLETE', r.summaryConfirmed);
  }
  if (
    (selection === DECLINE_LABEL || text.toLowerCase() === DECLINE_LABEL) &&
    r.phase === 'SUMMARY' &&
    m.state === 'LEAD_REQUIRED'
  ) {
    return phase4BoundProposal(
      noReply,
      material,
      'No problem. We can leave it here for now.',
      'SUMMARY',
      r.summaryConfirmed,
    );
  }
  if (
    r.phase === 'CONSENT' ||
    selection === AGREE_LABEL ||
    selection === DECLINE_LABEL ||
    text.toLowerCase() === AGREE_LABEL
  ) {
    // Only Core can apply a consent button. Never treat its title, or typed agreement, as consent.
    return Object.freeze({
      actor: 'RIYA' as const,
      proposalId: 'riya.phase4.wait:' + material.inboundMessageId,
      boundRevision: material.revision,
      body:
        r.phase === 'CONSENT'
          ? 'The choice is yours. Please use the consent buttons when you are ready.'
          : 'I cannot confirm registration yet.',
    });
  }
  if (
    m.state === 'LEAD_REQUIRED' &&
    r.phase === 'SUMMARY' &&
    material.inbound.messageType === 'text' &&
    !material.inbound.forwarded &&
    !material.inbound.frequentlyForwarded &&
    SUMMARY_CONFIRMATION.test(text)
  ) {
    const summary = phase4Summary(material);
    return summary === null
      ? noReply('RIYA_CONSENT_SUMMARY_INVALID')
      : phase4BoundProposal(noReply, material, summary, 'CONSENT', true);
  }
  if (m.state === 'READY') return noReply('RIYA_MATCHING_OWNED_BY_CORE');
  if (m.state === 'REQUIREMENT_INCOMPLETE' || m.state === 'LEAD_REQUIRED') {
    const area = statedArea(material, context);
    if (area !== undefined && area !== currentArea(material)) {
      return phase4BoundProposal(
        noReply,
        material,
        m.missingFields.includes('propertyType')
          ? 'Thanks. What type of property is it?'
          : 'Thanks for sharing the locality.',
        'LOCATION',
        false,
        area,
      );
    }
    if (
      m.state === 'REQUIREMENT_INCOMPLETE' &&
      (r.phase === 'LOCATION' || r.phase === 'SUMMARY') &&
      material.inbound.messageType === 'text' &&
      !material.inbound.forwarded &&
      !material.inbound.frequentlyForwarded &&
      SUMMARY_CONFIRMATION.test(text)
    ) {
      const field = m.missingFields[0];
      if (field === 'area')
        return phase4BoundProposal(noReply, material, AREA_QUESTION, 'LOCATION', false);
      if (field === 'propertyType')
        return phase4BoundProposal(
          noReply,
          material,
          'What type of property is it?',
          'PROJECT_DETAILS',
          false,
        );
      if (field === 'name')
        return phase4BoundProposal(
          noReply,
          material,
          'May I have your name for the enquiry?',
          'INTRO',
          false,
        );
      if (field === 'serviceInterest')
        return phase4BoundProposal(
          noReply,
          material,
          'What kind of home service do you need?',
          'NEED',
          false,
        );
      if (field === 'location')
        return phase4BoundProposal(
          noReply,
          material,
          'Which city is the property in?',
          'LOCATION',
          false,
        );
      if (field === 'budget')
        return phase4BoundProposal(
          noReply,
          material,
          'What budget are you comfortable with?',
          'BUDGET_TIMELINE',
          false,
        );
      if (field === 'timeline')
        return phase4BoundProposal(
          noReply,
          material,
          'When would you like the work to start?',
          'BUDGET_TIMELINE',
          false,
        );
    }
  }
  return undefined;
}
function conversationProposal(
  material: QuickFurnoWhatsAppTurnMaterialV2,
  result: Awaited<ReturnType<ProposedReplyJarvisRuntime['processInboundForProposedReply']>>,
  noReply: NoReplyReporter,
): QuickFurnoWhatsAppReplyProposal | null {
  const proposal = result.proposedReply;
  if (proposal === undefined) return noReply('RUNTIME_NO_PROPOSAL', result.runtimeResult);
  if (proposal.boundRevision !== material.revision) return noReply('PROPOSAL_REVISION_MISMATCH');
  if (proposal.replyBody.length < 1 || proposal.replyBody.length > 4096)
    return noReply('PROPOSAL_BODY_INVALID');
  return Object.freeze({
    actor: material.assignedActor,
    proposalId: proposal.proposalId,
    boundRevision: proposal.boundRevision,
    body: proposal.replyBody,
  });
}

function qualificationResult(
  material: QuickFurnoLeadQualificationMaterialV1,
  proposal:
    | {
        readonly proposalId: string;
        readonly boundRevision: number;
        readonly replyBody: string;
      }
    | undefined,
): QuickFurnoQualificationProposal {
  const candidate =
    proposal?.boundRevision === material.revision ? proposal.replyBody.trim() : null;
  const exact =
    candidate !== null && material.qualification.allowedOptions.includes(candidate)
      ? candidate
      : null;
  return Object.freeze({
    actor: 'RIYA',
    proposalId:
      proposal?.proposalId ??
      `riya-qualification:${material.qualification.requestId}:${material.inboundMessageId}`,
    boundRevision: material.revision,
    qualificationRequestId: material.qualification.requestId,
    inboundMessageId: material.inboundMessageId,
    target: material.qualification.target,
    outcome: exact === null ? 'no_match' : 'matched',
    ...(exact === null ? {} : { value: exact }),
  });
}

function qualificationPrompt(material: QuickFurnoLeadQualificationMaterialV1): string {
  return [
    'QuickFurno qualification interpretation.',
    `Question: ${material.qualification.questionText}`,
    `Client answer: ${material.qualification.answerText}`,
    `Allowed options: ${material.qualification.allowedOptions.join(' | ')}`,
    'Return EXACTLY one allowed option only when the client explicitly supports it.',
    'Otherwise return exactly __NO_MATCH__.',
    'Do not explain, infer, recommend, or add punctuation.',
  ].join('\n');
}

export function createQuickFurnoWhatsAppSpecialistRuntime(
  config: QuickFurnoWhatsAppSpecialistRuntimeConfig,
): QuickFurnoWhatsAppSpecialistRuntime {
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(config.runtimeId)) {
    throw new TypeError('quickfurno-whatsapp-runtime-id-invalid');
  }

  return Object.freeze({
    async process(
      material: QuickFurnoWhatsAppWorkerMaterial,
      conversationContext?: QuickFurnoWhatsAppConversationContextV1,
      observer?: QuickFurnoWhatsAppSpecialistObserver,
    ) {
      const noReply: NoReplyReporter = (reasonCode, runtimeResult) =>
        reportSpecialistNoReply(observer, reasonCode, runtimeResult);
      if (isQualificationMaterial(material)) {
        // The natural Riya lane must never re-enter Core's legacy numbered qualification path.
        if (config.requireRiyaJourneyContext === true)
          return noReply('RIYA_LEGACY_QUALIFICATION_DISABLED');
        const envelope = createInboundEnvelope({
          runtimeId: config.runtimeId,
          conversationId: material.conversationId,
          messageId: material.inboundMessageId,
          tenantId: material.tenantId,
          channel: 'WHATSAPP',
          partyType: 'CLIENT',
          direction: 'INBOUND',
          receivedAt: material.receivedAt,
          providerMessageRef: `qf.qualification:${material.inboundMessageId}`,
          dataClass: material.dataClass,
          normalizedText: qualificationPrompt(material),
        });
        try {
          const result = await runCustomerTurnWorkflow(
            () => config.jarvisRuntime.processInboundForProposedReply(envelope),
            'WHATSAPP',
            {},
          );
          return qualificationResult(material, result.proposedReply);
        } catch {
          // Qualification never retries the model after execution uncertainty.
          // Core receives no_match and deterministically re-asks the exact question.
          return qualificationResult(material, undefined);
        }
      }

      // Anisha must never spend a model token on an unidentified, paused, erased,
      // cross-role or Core-disabled vendor. No fallback to Riya/Aarohi is permitted.
      // Core identity resolution and the later authoritative runtime gate remain
      // mandatory; this early check is not a replacement for either.
      if (
        material.assignedActor === 'ANISHA' &&
        assessAnishaWhatsAppPreflight(material) !== 'ANISHA_TURN_READY'
      )
        return noReply('ANISHA_PREFLIGHT_REFUSED');

      if (expectedSubjectByActor[material.assignedActor] !== material.subjectType)
        return noReply('ACTOR_SUBJECT_MISMATCH');
      if (
        material.inbound.messageType === 'location' ||
        (config.RIYA_LOCATION_ASK === true &&
          material.clientLocation?.mode === 'R1' &&
          material.dataClass === 'LOCAL_ONLY' &&
          typeof material.normalizedText === 'string' &&
          isProjectMapsLink(material.normalizedText))
      ) {
        if (
          config.riyaPhase4Consent !== true ||
          material.assignedActor !== 'RIYA' ||
          material.dataClass !== 'LOCAL_ONLY'
        )
          return noReply('DATA_CLASS_REFUSED');
        const phase4 = phase4RiyaTurn(
          material,
          conversationContext,
          noReply,
          config.RIYA_LOCATION_ASK === true,
        );
        return phase4 === undefined ? noReply('RIYA_PHASE4_CONTEXT_MISSING') : phase4;
      }
      if (material.dataClass !== 'HOSTED_ALLOWED') return noReply('DATA_CLASS_REFUSED');

      if (config.riyaPhase4Consent === true && material.assignedActor === 'RIYA') {
        const phase4 = phase4RiyaTurn(
          material,
          conversationContext,
          noReply,
          config.RIYA_LOCATION_ASK === true,
        );
        if (phase4 !== undefined) return phase4;
      }

      if (material.normalizedText === undefined) return noReply('NORMALIZED_TEXT_MISSING');
      const recentConversationInput =
        material.assignedActor === 'RIYA' && material.clientJourney !== undefined
          ? material.normalizedText
          : conversationContext === undefined
            ? material.normalizedText
            : composeConversationAwareInput({
                currentText: material.normalizedText,
                summary: conversationContext,
              });
      let modelInput = recentConversationInput;
      if (material.assignedActor === 'ANISHA' && config.anishaMemoryReader !== undefined) {
        // Only a role-correct Core-identified vendor can reach this branch.
        // An optional read failure must never turn into a model retry or a
        // second source of business truth; use no memory on uncertainty.
        const memory = await config.anishaMemoryReader
          .readForTurn(material)
          .catch(() => ({ status: 'unavailable' as const }));
        modelInput = composeAnishaVendorMemoryHint(modelInput, memory);
      }
      if (
        material.assignedActor === 'ANISHA' &&
        config.anishaCoreContextReader !== undefined &&
        needsAnishaCoreVendorContext(material.normalizedText)
      ) {
        // This reads a fresh Core-projected band/count, not historic memory,
        // wallet truth or a second data store. Unknown response -> no claims.
        const core = await config.anishaCoreContextReader.readForTurn(material).catch(() => null);
        modelInput = composeAnishaCoreVendorFacts(modelInput, core);
      }

      const envelope = createInboundEnvelope({
        runtimeId: config.runtimeId,
        conversationId: material.conversationId,
        messageId: material.inboundMessageId,
        tenantId: material.tenantId,
        channel: 'WHATSAPP',
        partyType:
          material.assignedActor === 'RIYA'
            ? 'CLIENT'
            : material.assignedActor === 'ANISHA'
              ? 'VENDOR'
              : 'PROSPECT',
        direction: 'INBOUND',
        receivedAt: material.receivedAt,
        providerMessageRef: `qf.inbound:${material.inboundMessageId}`,
        dataClass: material.dataClass,
        ...(material.subjectRef === undefined ? {} : { subjectRef: material.subjectRef }),
        normalizedText: modelInput,
      });

      if (
        material.assignedActor === 'RIYA' &&
        material.clientJourney !== undefined &&
        material.coreAvailability !== undefined
      ) {
        const processRiya = config.jarvisRuntime.processInboundForRiyaConversationEvolution;
        if (processRiya === undefined) return noReply('RIYA_EVOLUTION_UNAVAILABLE');
        const continuity = riyaContinuityFromMaterial(material);
        if (continuity === null) return noReply('RIYA_CONTINUITY_INVALID');
        const profile = material.clientJourney;
        const clientLifetime = riyaLifetimeContextFromMaterial(material);
        const availabilitySnapshot = material.coreAvailability;
        const clientIntelligence = buildWhatsAppClientIntelligence(material, {
          ...(config.serviceBlueprintRegistry === undefined
            ? {}
            : { serviceBlueprintRegistry: config.serviceBlueprintRegistry }),
        });
        const result = await runCustomerTurnWorkflow(
          () =>
            processRiya({
              envelope,
              continuity,
              clientProfile: {
                version: 1,
                isFirstContact: profile.isFirstContact,
                ...(profile.name === undefined ? {} : { name: profile.name }),
                ...(profile.preferredLanguage === undefined
                  ? {}
                  : { preferredLanguage: profile.preferredLanguage }),
              },
              ...(clientIntelligence === undefined ? {} : { clientIntelligence }),
              ...(clientLifetime === undefined ? {} : { clientLifetime }),
              availabilitySnapshot,
            }),
          'WHATSAPP',
          {},
        );
        const draft = riyaConversationProposal(material, continuity, result, noReply);
        if (config.riyaPhase4Consent !== true || draft === null) return draft;
        // Ordinary governed drafts cannot authorize the button or modify a converted requirement.
        const edit = draft.clientJourneyProposal;
        if (
          edit?.nextPhase === 'CONSENT' ||
          edit?.nextPhase === 'COMPLETE' ||
          edit?.sets.some((item) => item.field === 'area') === true ||
          edit?.clears.some((item) => item.field === 'area') === true ||
          (edit?.summaryConfirmed === true && !profile.activeRequirement.summaryConfirmed)
        )
          return noReply('RIYA_MODEL_JOURNEY_AUTHORITY_REFUSED');
        return draft;
      }

      const result = await runCustomerTurnWorkflow(
        () => config.jarvisRuntime.processInboundForProposedReply(envelope),
        'WHATSAPP',
        {},
      );
      const proposal = conversationProposal(material, result, noReply);
      if (
        material.assignedActor === 'ANISHA' &&
        proposal !== null &&
        config.anishaPreferenceRecorder !== undefined
      ) {
        const preference = parseExplicitAnishaPreference(material.normalizedText);
        if (preference) {
          // A best-effort separate derived-personal-memory write. Core purpose
          // consent is rechecked by the lifecycle, which uses a deterministic
          // source-event ID and a 30-day expiry. Never block a reply for memory.
          await config.anishaPreferenceRecorder
            .recordExplicitPreference(material, preference)
            .catch(() => 'unavailable');
        }
      }
      return proposal;
    },
  });
}
