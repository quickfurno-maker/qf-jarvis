import type {
  JarvisRuntimeResult,
  ProposedReplyJarvisRuntime,
  RiyaConversationEvolutionJarvisRuntime,
} from '@qf-jarvis/jarvis-runtime';
import { describe, expect, it, vi } from 'vitest';

import type {
  QuickFurnoClientJourneySnapshotV2,
  QuickFurnoWhatsAppTurnMaterialV2,
} from '../quickfurno-whatsapp/contracts.js';
import type {
  SpecialistNoReplyObservation,
  SpecialistNoReplyReason,
} from '../quickfurno-whatsapp/no-reply-diagnostics.js';
import {
  createQuickFurnoWhatsAppSpecialistRuntime,
  type QuickFurnoWhatsAppSpecialistObserver,
  type QuickFurnoWhatsAppSpecialistRuntimeConfig,
} from '../quickfurno-whatsapp/specialist-runtime.js';

type ReplyResult = Awaited<
  ReturnType<ProposedReplyJarvisRuntime['processInboundForProposedReply']>
>;
const revision = 9;
const question = 'What is QuickFurno? Do you manufacture kitchens?';

function material(
  patch: Partial<QuickFurnoWhatsAppTurnMaterialV2> = {},
  includeText = true,
): QuickFurnoWhatsAppTurnMaterialV2 {
  return {
    protocol: 'qfj.whatsapp.turn-material',
    version: 2,
    requestId: '11111111-1111-4111-8111-111111111111',
    tenantId: 'quickfurno',
    conversationId: '22222222-2222-4222-8222-222222222222',
    revision,
    assignedActor: 'RIYA',
    subjectType: 'client',
    partyType: 'CLIENT',
    conversationState: 'OPEN',
    jarvisAllowed: true,
    dataClass: 'HOSTED_ALLOWED',
    humanTakeover: false,
    aiPaused: false,
    cancelled: false,
    subjectStatus: 'clear',
    subjectRef: '44444444-4444-4444-8444-444444444444',
    observedAt: '2026-12-08T08:30:00.000Z',
    inboundMessageId: '33333333-3333-4333-8333-333333333333',
    receivedAt: '2026-12-08T08:30:00.000Z',
    inbound: {
      version: 1,
      messageType: 'text',
      ...(includeText ? { normalizedText: question } : {}),
    },
    ...(includeText ? { normalizedText: question } : {}),
    ...patch,
  };
}

function journey(): QuickFurnoClientJourneySnapshotV2 {
  return {
    version: 2,
    profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    profileRevision: 0,
    profileStatus: 'discovering',
    isFirstContact: false,
    isReturningClient: false,
    createdAt: '2026-12-08T08:30:00.000Z',
    lastSeenAt: '2026-12-08T08:30:00.000Z',
    missing: ['name', 'serviceInterest', 'location'],
    activeRequirement: {
      requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      revision: 0,
      status: 'discovering',
      phase: 'INTRO',
      summaryConfirmed: false,
      provenance: {},
    },
    properties: [],
    pastRequirements: [],
  };
}

function journeyMaterial(
  clientJourney: QuickFurnoClientJourneySnapshotV2 = journey(),
): QuickFurnoWhatsAppTurnMaterialV2 {
  return material({
    clientJourney,
    coreAvailability: {
      version: 1,
      snapshotRef: 'synthetic.no-reply.availability',
      taxonomyVersion: 1,
      cities: [],
      services: [],
      availability: [],
    },
  });
}

function runtimeResult(patch: Partial<JarvisRuntimeResult> = {}): JarvisRuntimeResult {
  return {
    outcome: 'MODEL_DRAFTED',
    runId: 'synthetic.no-reply.run',
    conversationId: material().conversationId,
    boundRevision: revision,
    assignedActor: 'RIYA',
    proposalId: 'synthetic.no-reply.proposal',
    modelDrafted: true,
    coreConsulted: false,
    refusalReason: undefined,
    provenance: undefined,
    ...patch,
  };
}

function drafted(patch: Partial<NonNullable<ReplyResult['proposedReply']>> = {}): ReplyResult {
  return {
    runtimeResult: runtimeResult(),
    proposedReply: {
      version: 1,
      proposalId: 'synthetic.no-reply.proposal',
      boundRevision: revision,
      proposalKind: 'REPLY',
      authorityStatus: 'PENDING_CORE_VALIDATION',
      replyBody: 'QuickFurno helps clients find service professionals.',
      ...patch,
    },
  };
}

function refused(): ReplyResult {
  return {
    runtimeResult: runtimeResult({
      outcome: 'REFUSED',
      modelDrafted: false,
      boundRevision: undefined,
      proposalId: undefined,
      refusalReason: 'orchestration-evaluation-mismatch',
    }),
    proposedReply: undefined,
  };
}

function fixture(result: ReplyResult = drafted(), enableEvolution = true) {
  const processReply = vi.fn<ProposedReplyJarvisRuntime['processInboundForProposedReply']>(() =>
    Promise.resolve(result),
  );
  const processEvolution = vi.fn<
    RiyaConversationEvolutionJarvisRuntime['processInboundForRiyaConversationEvolution']
  >(() => Promise.resolve({ ...result, authorizedReply: undefined, observationBatch: undefined }));
  const unexpected = vi.fn(() => Promise.reject(new Error('unexpected-runtime-entry-point')));
  const jarvisRuntime: QuickFurnoWhatsAppSpecialistRuntimeConfig['jarvisRuntime'] = {
    processInbound: unexpected,
    applyConversationControlCommand: unexpected,
    readConversationOperationsSnapshot: unexpected,
    processInboundForCoreAuthorizedReply: unexpected,
    processInboundForProposedReply: processReply,
    ...(enableEvolution ? { processInboundForRiyaConversationEvolution: processEvolution } : {}),
  };
  const service = createQuickFurnoWhatsAppSpecialistRuntime({
    runtimeId: 'synthetic.no-reply',
    jarvisRuntime,
    requireRiyaJourneyContext: true,
    riyaPhase4Consent: true,
  });
  const observer = vi.fn<QuickFurnoWhatsAppSpecialistObserver>();
  return { service, processReply, processEvolution, unexpected, observer };
}

const eligibilityCases: readonly {
  readonly label: string;
  readonly patch: Partial<QuickFurnoWhatsAppTurnMaterialV2>;
  readonly reasonCode: SpecialistNoReplyReason;
}[] = [
  {
    label: 'closed conversation',
    patch: { conversationState: 'CLOSED' },
    reasonCode: 'RIYA_CONVERSATION_NOT_OPEN',
  },
  {
    label: 'Core disabled',
    patch: { jarvisAllowed: false },
    reasonCode: 'RIYA_JARVIS_NOT_ALLOWED',
  },
  { label: 'human takeover', patch: { humanTakeover: true }, reasonCode: 'RIYA_HUMAN_TAKEOVER' },
  { label: 'AI paused', patch: { aiPaused: true }, reasonCode: 'RIYA_AI_PAUSED' },
  { label: 'cancelled', patch: { cancelled: true }, reasonCode: 'RIYA_CANCELLED' },
  {
    label: 'erased subject',
    patch: { subjectStatus: 'erased' },
    reasonCode: 'RIYA_SUBJECT_BLOCKED',
  },
  {
    label: 'local-only data',
    patch: { dataClass: 'LOCAL_ONLY' },
    reasonCode: 'DATA_CLASS_REFUSED',
  },
  {
    label: 'actor/subject mismatch',
    patch: { subjectType: 'vendor' },
    reasonCode: 'ACTOR_SUBJECT_MISMATCH',
  },
];

const proposalFailures: readonly {
  readonly label: string;
  readonly result: ReplyResult;
  readonly observation: SpecialistNoReplyObservation;
}[] = [
  {
    label: 'stale proposal revision',
    result: drafted({ boundRevision: revision - 1 }),
    observation: { kind: 'NO_REPLY', reasonCode: 'PROPOSAL_REVISION_MISMATCH' },
  },
  {
    label: 'empty proposal body',
    result: drafted({ replyBody: '' }),
    observation: { kind: 'NO_REPLY', reasonCode: 'PROPOSAL_BODY_INVALID' },
  },
  {
    label: 'oversized proposal body',
    result: drafted({ replyBody: 'x'.repeat(4097) }),
    observation: { kind: 'NO_REPLY', reasonCode: 'PROPOSAL_BODY_INVALID' },
  },
  {
    label: 'runtime refusal before a proposal',
    result: refused(),
    observation: {
      kind: 'NO_REPLY',
      reasonCode: 'RUNTIME_NO_PROPOSAL',
      runtimeOutcome: 'REFUSED',
      refusalReason: 'orchestration-evaluation-mismatch',
    },
  },
];

describe('QuickFurno specialist no-reply diagnostics', () => {
  it.each(eligibilityCases)('reports $label without calling either runtime lane', async (row) => {
    const f = fixture();
    await expect(f.service.process(material(row.patch), undefined, f.observer)).resolves.toBeNull();
    expect(f.observer.mock.calls).toEqual([[{ kind: 'NO_REPLY', reasonCode: row.reasonCode }]]);
    expect(f.processReply).not.toHaveBeenCalled();
    expect(f.processEvolution).not.toHaveBeenCalled();
    expect(f.unexpected).not.toHaveBeenCalled();
  });

  it('reports the missing evolution capability before invoking the ordinary runtime', async () => {
    const f = fixture(drafted(), false);
    await expect(f.service.process(journeyMaterial(), undefined, f.observer)).resolves.toBeNull();
    expect(f.observer.mock.calls).toEqual([
      [{ kind: 'NO_REPLY', reasonCode: 'RIYA_EVOLUTION_UNAVAILABLE' }],
    ]);
    expect(f.processReply).not.toHaveBeenCalled();
    expect(f.processEvolution).not.toHaveBeenCalled();
  });

  it('reports contradictory continuity before invoking either runtime lane', async () => {
    const f = fixture();
    const current = journey();
    const input = journeyMaterial({
      ...current,
      activeRequirement: { ...current.activeRequirement, summaryConfirmed: true },
    });
    await expect(f.service.process(input, undefined, f.observer)).resolves.toBeNull();
    expect(f.observer.mock.calls).toEqual([
      [{ kind: 'NO_REPLY', reasonCode: 'RIYA_CONTINUITY_INVALID' }],
    ]);
    expect(f.processReply).not.toHaveBeenCalled();
    expect(f.processEvolution).not.toHaveBeenCalled();
  });

  it('reports absent normalized text before constructing a runtime turn', async () => {
    const f = fixture();
    const input = material({ inbound: { version: 1, messageType: 'image' } }, false);
    await expect(f.service.process(input, undefined, f.observer)).resolves.toBeNull();
    expect(f.observer.mock.calls).toEqual([
      [{ kind: 'NO_REPLY', reasonCode: 'NORMALIZED_TEXT_MISSING' }],
    ]);
    expect(f.processReply).not.toHaveBeenCalled();
    expect(f.processEvolution).not.toHaveBeenCalled();
  });

  describe.each(['ordinary', 'journey'] as const)('%s reply path', (lane) => {
    it.each(proposalFailures)(
      'reports $label without retrying another runtime lane',
      async (row) => {
        const f = fixture(row.result);
        const input = lane === 'journey' ? journeyMaterial() : material();
        await expect(f.service.process(input, undefined, f.observer)).resolves.toBeNull();
        expect(f.observer.mock.calls).toEqual([[row.observation]]);
        expect(f.processReply).toHaveBeenCalledTimes(lane === 'ordinary' ? 1 : 0);
        expect(f.processEvolution).toHaveBeenCalledTimes(lane === 'journey' ? 1 : 0);
        expect(f.unexpected).not.toHaveBeenCalled();
      },
    );

    it('does not emit a no-reply observation for a valid proposal', async () => {
      const f = fixture();
      const input = lane === 'journey' ? journeyMaterial() : material();
      await expect(f.service.process(input, undefined, f.observer)).resolves.toMatchObject({
        actor: 'RIYA',
        boundRevision: revision,
      });
      expect(f.observer).not.toHaveBeenCalled();
    });
  });

  it.each(['before-runtime', 'after-runtime'] as const)(
    'contains an observer failure %s without changing null into a retry',
    async (stage) => {
      const f = fixture(stage === 'after-runtime' ? refused() : drafted());
      const observer = vi.fn<QuickFurnoWhatsAppSpecialistObserver>(() => {
        throw new Error('synthetic-private-observer-error');
      });
      const input = material(stage === 'before-runtime' ? { humanTakeover: true } : {});
      await expect(f.service.process(input, undefined, observer)).resolves.toBeNull();
      expect(observer).toHaveBeenCalledOnce();
      expect(f.processReply).toHaveBeenCalledTimes(stage === 'after-runtime' ? 1 : 0);
      expect(f.processEvolution).not.toHaveBeenCalled();
      expect(f.unexpected).not.toHaveBeenCalled();
    },
  );
});
