import type { AgentFlowTraceEvent } from '@qf-jarvis/agent-flow-trace-contract';
import {
  reportSpecialistNoReply,
  type QuickFurnoWhatsAppCompletedNoReplyObservation,
} from '../quickfurno-whatsapp/no-reply-diagnostics.js';
import type { QuickFurnoWhatsAppSpecialistRuntime } from '../quickfurno-whatsapp/specialist-runtime.js';
import { describe, expect, it, vi } from 'vitest';
import {
  QuickFurnoWhatsAppHttpError,
  type QuickFurnoClientMatchRequestWriter,
  type QuickFurnoClientVendorFeedbackWriter,
  type QuickFurnoWhatsAppReplyOutcome,
} from '../quickfurno-whatsapp/quickfurno-http.js';
import type {
  QuickFurnoWhatsAppConversationContextV1,
  QuickFurnoWhatsAppTurnMaterialV2,
} from '../quickfurno-whatsapp/contracts.js';
import {
  createQuickFurnoWhatsAppTurnProcessor,
  type QuickFurnoWhatsAppTurnProcessorConfig,
  type QuickFurnoWhatsAppTurnQueue,
  type QuickFurnoWhatsAppTurnReference,
} from '../quickfurno-whatsapp/turn-processor.js';

const ref = Object.freeze({
  conversationId: '22222222-2222-4222-8222-222222222222',
  conversationRevision: 7,
  inboundMessageId: '33333333-3333-4333-8333-333333333333',
  assignedActor: 'RIYA' as const,
  subjectType: 'client' as const,
});

const material: QuickFurnoWhatsAppTurnMaterialV2 = Object.freeze({
  protocol: 'qfj.whatsapp.turn-material',
  version: 2,
  requestId: '11111111-1111-4111-8111-111111111111',
  tenantId: 'quickfurno',
  conversationId: ref.conversationId,
  revision: ref.conversationRevision,
  assignedActor: ref.assignedActor,
  subjectType: ref.subjectType,
  partyType: 'CLIENT',
  conversationState: 'OPEN',
  jarvisAllowed: true,
  dataClass: 'HOSTED_ALLOWED',
  humanTakeover: false,
  aiPaused: false,
  cancelled: false,
  subjectStatus: 'clear',
  observedAt: '2026-09-18T12:00:00.000Z',
  inboundMessageId: ref.inboundMessageId,
  receivedAt: '2026-09-18T12:00:00.000Z',
  inbound: Object.freeze({
    version: 1 as const,
    messageType: 'text' as const,
    normalizedText: 'hello',
  }),
  normalizedText: 'hello',
});

const readyMaterial: QuickFurnoWhatsAppTurnMaterialV2 = Object.freeze({
  ...material,
  normalizedText: 'Please send me 3 vendors nearby',
  inbound: Object.freeze({
    version: 1 as const,
    messageType: 'text' as const,
    normalizedText: 'Please send me 3 vendors nearby',
  }),
  clientJourney: Object.freeze({
    version: 1 as const,
    profileId: '44444444-4444-4444-8444-444444444444',
    profileRevision: 2,
    profileStatus: 'known' as const,
    isFirstContact: false,
    name: 'Rahul',
    missing: Object.freeze([]),
    activeRequirement: Object.freeze({
      requirementId: '55555555-5555-4555-8555-555555555555',
      revision: 4,
      status: 'discovering' as const,
      phase: 'SUMMARY' as const,
      summaryConfirmed: true,
      provenance: Object.freeze({
        serviceInterest: 'user_stated' as const,
        location: 'user_stated' as const,
      }),
      serviceInterest: 'INTERIOR_DESIGN',
      location: 'BANER',
    }),
  }),
  clientMatchDecision: Object.freeze({
    version: 1 as const,
    state: 'READY' as const,
    requirementId: '55555555-5555-4555-8555-555555555555',
    requirementRevision: 4,
    leadId: '66666666-6666-4666-8666-666666666666',
    assignmentCount: 0,
    missingFields: Object.freeze([]),
    reasonCode: 'CORE_MATCH_READY',
    coreReady: true,
    executionAuthorized: false as const,
  }),
});

const matchedMaterial: QuickFurnoWhatsAppTurnMaterialV2 = Object.freeze({
  ...readyMaterial,
  clientMatchDecision: Object.freeze({
    version: 1 as const,
    state: 'MATCHED' as const,
    requirementId: '55555555-5555-4555-8555-555555555555',
    requirementRevision: 4,
    leadId: '66666666-6666-4666-8666-666666666666',
    assignmentCount: 3,
    missingFields: Object.freeze([]),
    reasonCode: 'STANDARD_VENDOR_BATCH_ALREADY_RELEASED',
    coreReady: false,
    executionAuthorized: false as const,
  }),
});

const vendorFeedbackMaterial: QuickFurnoWhatsAppTurnMaterialV2 = Object.freeze({
  ...matchedMaterial,
  normalizedText: "Vendor 2 didn't call me",
  inbound: Object.freeze({
    version: 1 as const,
    messageType: 'text' as const,
    normalizedText: "Vendor 2 didn't call me",
  }),
  clientVendorJourney: Object.freeze({
    version: 1 as const,
    requirementId: '55555555-5555-4555-8555-555555555555',
    requirementRevision: 4,
    vendorsReleased: 3,
    vendorNoContactCount: 0,
    allReleasedVendorsContacted: false,
    satisfactionState: 'UNKNOWN' as const,
    serviceRecoveryNeeded: false,
    reassignmentState: 'NONE' as const,
    followUpDue: true,
  }),
});

const vendorFeedbackRecordedMaterial: QuickFurnoWhatsAppTurnMaterialV2 = Object.freeze({
  ...vendorFeedbackMaterial,
  clientVendorJourney: Object.freeze({
    version: 1 as const,
    requirementId: '55555555-5555-4555-8555-555555555555',
    requirementRevision: 4,
    vendorsReleased: 3,
    vendorNoContactCount: 1,
    allReleasedVendorsContacted: false,
    satisfactionState: 'UNKNOWN' as const,
    serviceRecoveryNeeded: true,
    reassignmentState: 'NONE' as const,
    followUpDue: true,
  }),
});

function fixture(
  over: {
    materialRead?: () => Promise<QuickFurnoWhatsAppTurnMaterialV2>;
    complete?: QuickFurnoWhatsAppTurnQueue['complete'];
    contextRead?: () => Promise<{ readonly context: QuickFurnoWhatsAppConversationContextV1 }>;
    specialist?: QuickFurnoWhatsAppSpecialistRuntime['process'];
    vendorFeedback?: QuickFurnoClientVendorFeedbackWriter['record'];
    matchRequest?: QuickFurnoClientMatchRequestWriter['request'];
    write?: () => Promise<QuickFurnoWhatsAppReplyOutcome>;
    coreOwnsRiyaFallback?: boolean;
    riyaPhase4Consent?: boolean;
    traceRecord?: (event: AgentFlowTraceEvent) => void;
    traceClock?: () => string;
    omitTraceSink?: boolean;
    onCompletedNoReply?: (observation: QuickFurnoWhatsAppCompletedNoReplyObservation) => void;
    turnRef?: QuickFurnoWhatsAppTurnReference;
    coreSelection?: QuickFurnoWhatsAppTurnProcessorConfig['coreSelection'];
  } = {},
) {
  const claimedRef = over.turnRef ?? ref;
  const claimNext = vi.fn(() => Promise.resolve(claimedRef));
  const complete = vi.fn(over.complete ?? ((_id: string) => Promise.resolve()));
  const fail = vi.fn((_id: string) => Promise.resolve());
  const release = vi.fn((_id: string) => Promise.resolve());
  const queue: QuickFurnoWhatsAppTurnQueue = { claimNext, complete, fail, release };
  const read = vi.fn(over.materialRead ?? (() => Promise.resolve(material)));
  const context = Object.freeze({
    version: 1 as const,
    authority: 'NON_AUTHORITATIVE_CONVERSATION_CONTEXT' as const,
    text: 'USER: Earlier question',
    includedTurns: 1,
    truncated: false,
  });
  const contextRead = vi.fn(over.contextRead ?? (() => Promise.resolve({ context })));
  const defaultSpecialist: QuickFurnoWhatsAppSpecialistRuntime['process'] = (
    _material,
    _context,
    observer,
  ) => {
    observer?.({
      kind: 'MODEL_ROUTE_SELECTED',
      complexity: 'SIMPLE',
      releaseId: 'release.fast',
    });
    return Promise.resolve({
      actor: 'RIYA',
      proposalId: 'prop.1',
      boundRevision: 7,
      body: 'reply',
    });
  };
  const process = vi.fn(over.specialist ?? defaultSpecialist);
  const vendorFeedback = over.vendorFeedback === undefined ? undefined : vi.fn(over.vendorFeedback);
  const matchRequest = over.matchRequest === undefined ? undefined : vi.fn(over.matchRequest);
  const write = vi.fn(over.write ?? (() => Promise.resolve('queued' as const)));
  const traceEvents: AgentFlowTraceEvent[] = [];
  const traceRecord = vi.fn(
    over.traceRecord ?? ((event: AgentFlowTraceEvent) => traceEvents.push(event)),
  );
  const noReplyEvents: QuickFurnoWhatsAppCompletedNoReplyObservation[] = [];
  const noReplyRecord = vi.fn(
    over.onCompletedNoReply ??
      ((observation: QuickFurnoWhatsAppCompletedNoReplyObservation) =>
        noReplyEvents.push(observation)),
  );
  const processor = createQuickFurnoWhatsAppTurnProcessor({
    queue,
    ...(over.coreSelection === undefined ? {} : { coreSelection: over.coreSelection }),
    materialReader: { read },
    conversationContextReader: { read: contextRead as never },
    specialistRuntime: { process },
    ...(vendorFeedback === undefined
      ? {}
      : { clientVendorFeedbackWriter: { record: vendorFeedback } }),
    ...(matchRequest === undefined ? {} : { clientMatchRequestWriter: { request: matchRequest } }),
    replyWriter: { write },
    ...(over.coreOwnsRiyaFallback === undefined
      ? {}
      : { coreOwnsRiyaFallback: over.coreOwnsRiyaFallback }),
    ...(over.riyaPhase4Consent === undefined ? {} : { riyaPhase4Consent: over.riyaPhase4Consent }),
    ...(over.omitTraceSink === true ? {} : { traceSink: { record: traceRecord } }),
    traceClock: over.traceClock ?? (() => '2026-09-30T10:00:00.000Z'),
    onCompletedNoReply: noReplyRecord,
  });
  return {
    processor,
    claimNext,
    complete,
    fail,
    release,
    read,
    contextRead,
    context,
    process,
    vendorFeedback,
    matchRequest,
    write,
    traceEvents,
    traceRecord,
    noReplyEvents,
    noReplyRecord,
  };
}
describe('QuickFurno WhatsApp turn processor', () => {
  it('uses verified Core facts only through the bound selector port', async () => {
    const lead = '66666666-6666-4666-8666-666666666666';
    const signedRef = { ...ref, clientLeadId: lead };
    const invoke = vi.fn(() =>
      Promise.resolve({ kind: 'FACT' as const, text: 'Your enquiry has been received.' }),
    );
    const forRiyaTurn = vi.fn(() => ({
      available: ['READ_CLIENT_ENQUIRY_STATUS' as const],
      invoke,
    }));
    const select = vi.fn(() =>
      Promise.resolve({ toolId: 'READ_CLIENT_ENQUIRY_STATUS', parameters: {} }),
    );
    const f = fixture({
      turnRef: signedRef,
      coreSelection: {
        caller: { forRiyaTurn, forVendorTurn: () => undefined },
        select,
        clock: () => 1000,
      },
    });
    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(forRiyaTurn).toHaveBeenCalledWith(signedRef);
    expect(select).toHaveBeenCalledOnce();
    expect(JSON.stringify(select.mock.calls)).not.toContain(lead);
    expect(invoke).toHaveBeenCalledWith(
      { toolId: 'READ_CLIENT_ENQUIRY_STATUS', parameters: {} },
      16000,
    );
    expect(f.process).not.toHaveBeenCalled();
    expect(f.write).toHaveBeenCalledWith(
      expect.objectContaining({
        proposal: expect.objectContaining({
          body: 'Your enquiry has been received.',
          boundRevision: ref.conversationRevision,
        }),
      }),
    );
  });
  it('does not invoke the selector during takeover', async () => {
    const forRiyaTurn = vi.fn(() => undefined);
    const select = vi.fn(() => Promise.resolve(null));
    const f = fixture({
      turnRef: { ...ref, clientLeadId: '66666666-6666-4666-8666-666666666666' },
      materialRead: () => Promise.resolve({ ...material, humanTakeover: true }),
      coreSelection: {
        caller: { forRiyaTurn, forVendorTurn: () => undefined },
        select,
        clock: () => 1000,
      },
    });
    await f.processor.processOne();
    expect(forRiyaTurn).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });
  it('keeps the phase 5 match endpoint unused even if READY material arrives', async () => {
    const matchRequest = vi.fn<QuickFurnoClientMatchRequestWriter['request']>();
    const f = fixture({
      materialRead: () => Promise.resolve(readyMaterial),
      matchRequest,
      riyaPhase4Consent: true,
    });
    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(matchRequest).not.toHaveBeenCalled();
    expect(f.matchRequest).not.toHaveBeenCalled();
  });
  it('queues an authorized reply then terminalizes the turn', async () => {
    const f = fixture();
    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.process).toHaveBeenCalledOnce();
    expect(f.write).toHaveBeenCalledOnce();
    expect(f.complete).toHaveBeenCalledWith(ref.inboundMessageId);
    expect(f.release).not.toHaveBeenCalled();
    expect(f.fail).not.toHaveBeenCalled();
  });

  it('emits content-free Riya node trace metadata without changing the successful turn', async () => {
    const f = fixture();
    expect(await f.processor.processOne()).toBe('completed-queued');

    expect(f.traceEvents[0]).toMatchObject({
      kind: 'RUN_STARTED',
      status: 'RUNNING',
      actor: 'RIYA',
      flowId: 'agent-flow.riya.whatsapp-client.v1',
      traceId: ref.inboundMessageId,
    });
    expect(f.traceEvents.at(-1)).toMatchObject({
      kind: 'RUN_COMPLETED',
      status: 'SUCCEEDED',
      resultCode: 'completed-queued',
    });
    expect(
      f.traceEvents.some(
        (event) =>
          event.kind === 'NODE_OBSERVED' &&
          event.nodeId === 'riya.agent.specialist-runtime' &&
          event.resultCode === 'model-route:SIMPLE:release.fast',
      ),
    ).toBe(true);

    const tracedNodeIds = new Set(
      f.traceEvents.flatMap((event) => (event.nodeId === undefined ? [] : [event.nodeId])),
    );
    for (const nodeId of [
      'riya.trigger.whatsapp-inbound',
      'riya.queue.claim-turn',
      'riya.context.turn-material',
      'riya.context.conversation',
      'riya.memory.client-journey',
      'riya.memory.lifetime',
      'riya.memory.vendor-journey',
      'riya.context.core-availability',
      'riya.agent.specialist-runtime',
      'riya.action.write-reply',
      'riya.queue.complete',
    ]) {
      expect(tracedNodeIds.has(nodeId)).toBe(true);
    }

    const serialized = JSON.stringify(f.traceEvents);
    expect(serialized).not.toContain('"normalizedText":"hello"');
    expect(serialized).not.toContain('Earlier question');
    expect(serialized).not.toContain('"body":"reply"');
  });

  it.each([
    {
      actor: 'ANISHA' as const,
      subjectType: 'vendor' as const,
      partyType: 'VENDOR' as const,
      flowId: 'agent-flow.anisha.whatsapp-vendor.v1',
      prefix: 'anisha',
    },
    {
      actor: 'AAROHI' as const,
      subjectType: 'prospect' as const,
      partyType: 'PROSPECT' as const,
      flowId: 'agent-flow.aarohi.whatsapp-prospect.v1',
      prefix: 'aarohi',
    },
  ])('emits content-free $actor trace metadata on the shared runtime', async (row) => {
    const turnRef: QuickFurnoWhatsAppTurnReference = Object.freeze({
      ...ref,
      assignedActor: row.actor,
      subjectType: row.subjectType,
    });
    const actorMaterial: QuickFurnoWhatsAppTurnMaterialV2 = Object.freeze({
      ...material,
      assignedActor: row.actor,
      subjectType: row.subjectType,
      partyType: row.partyType,
    });
    const f = fixture({
      turnRef,
      materialRead: () => Promise.resolve(actorMaterial),
    });

    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(f.traceEvents[0]).toMatchObject({
      kind: 'RUN_STARTED',
      actor: row.actor,
      flowId: row.flowId,
    });
    const traced = new Set(
      f.traceEvents.flatMap((event) => (event.nodeId === undefined ? [] : [event.nodeId])),
    );
    for (const suffix of [
      'trigger.whatsapp-inbound',
      'queue.claim-turn',
      'context.turn-material',
      'context.conversation',
      'context.authority-scope',
      'intelligence.domain',
      'agent.specialist-runtime',
      'action.write-reply',
      'queue.complete',
    ]) {
      expect(traced.has(`${row.prefix}.${suffix}`)).toBe(true);
    }
    expect(JSON.stringify(f.traceEvents)).not.toContain('Earlier question');
  });

  it('cannot let a broken trace sink alter the customer turn', async () => {
    const f = fixture({
      traceRecord: () => {
        throw new Error('observation-down');
      },
    });
    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(f.process).toHaveBeenCalledOnce();
    expect(f.write).toHaveBeenCalledOnce();
    expect(f.complete).toHaveBeenCalledWith(ref.inboundMessageId);
    expect(f.fail).not.toHaveBeenCalled();
    expect(f.release).not.toHaveBeenCalled();
  });

  it('passes bounded conversation context to the specialist runtime', async () => {
    const f = fixture();
    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(f.contextRead).toHaveBeenCalledOnce();
    expect(f.process).toHaveBeenCalledWith(material, f.context, expect.any(Function));
  });

  it('continues safely when optional conversation context is unavailable', async () => {
    const f = fixture({
      contextRead: () => Promise.reject(new QuickFurnoWhatsAppHttpError('request-failed')),
    });
    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(f.process).toHaveBeenCalledWith(material, undefined, expect.any(Function));
    expect(f.release).not.toHaveBeenCalled();
    expect(f.fail).not.toHaveBeenCalled();
  });

  it('releases only a pre-agent transport failure so it can be retried safely', async () => {
    const f = fixture({
      materialRead: () => Promise.reject(new QuickFurnoWhatsAppHttpError('request-failed')),
    });
    expect(await f.processor.processOne()).toBe('released-pre-agent');
    expect(f.process).not.toHaveBeenCalled();
    expect(f.release).toHaveBeenCalledWith(ref.inboundMessageId);
    expect(f.fail).not.toHaveBeenCalled();
  });

  it('terminalizes a stale QuickFurno revision without invoking an agent', async () => {
    const f = fixture({
      materialRead: () => Promise.reject(new QuickFurnoWhatsAppHttpError('stale-revision')),
    });
    expect(await f.processor.processOne()).toBe('completed-stale');
    expect(f.process).not.toHaveBeenCalled();
    expect(f.complete).toHaveBeenCalledOnce();
  });

  it('marks agent execution uncertainty failed rather than automatically rerunning', async () => {
    const f = fixture({
      specialist: () => Promise.reject(new Error('model-outcome-unknown')),
    });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(f.fail).toHaveBeenCalledWith(ref.inboundMessageId);
    expect(f.release).not.toHaveBeenCalled();
    expect(f.write).not.toHaveBeenCalled();
  });
  it('marks callback uncertainty failed after the agent run instead of replaying the model', async () => {
    const f = fixture({
      write: () => Promise.reject(new QuickFurnoWhatsAppHttpError('request-failed')),
    });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(f.process).toHaveBeenCalledOnce();
    expect(f.fail).toHaveBeenCalledWith(ref.inboundMessageId);
    expect(f.release).not.toHaveBeenCalled();
  });

  it('completes with an explicit unknown diagnostic when an injected runtime reports no reason', async () => {
    const f = fixture({ specialist: () => Promise.resolve(null) });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(f.write).not.toHaveBeenCalled();
    expect(f.complete).toHaveBeenCalledOnce();
    expect(f.noReplyRecord).toHaveBeenCalledOnce();
    expect(f.noReplyEvents).toEqual([
      { actor: 'RIYA', reasonCode: 'SPECIALIST_NO_REPLY_UNSPECIFIED' },
    ]);
    expect(f.traceEvents.at(-1)?.resultCode).toBe('completed-no-reply');
  });

  it('records the exact closed runtime refusal after completion even when flow tracing is disabled', async () => {
    const f = fixture({
      omitTraceSink: true,
      specialist: (_material, _context, observer) =>
        Promise.resolve(
          reportSpecialistNoReply(observer, 'RUNTIME_NO_PROPOSAL', {
            outcome: 'REFUSED',
            refusalReason: 'orchestration-evaluation-mismatch',
          }),
        ),
    });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(f.noReplyRecord).toHaveBeenCalledOnce();
    expect(f.noReplyEvents).toEqual([
      {
        actor: 'RIYA',
        reasonCode: 'RUNTIME_NO_PROPOSAL',
        runtimeOutcome: 'REFUSED',
        refusalReason: 'orchestration-evaluation-mismatch',
      },
    ]);
    expect(f.traceEvents).toEqual([]);
    expect(f.process).toHaveBeenCalledWith(material, f.context, expect.any(Function));
    expect(f.complete.mock.invocationCallOrder[0]).toBeLessThan(
      f.noReplyRecord.mock.invocationCallOrder[0] ?? 0,
    );
    expect(f.write).not.toHaveBeenCalled();
  });

  it('adds a precise no-reply node diagnostic while preserving the final outcome trace', async () => {
    const f = fixture({
      specialist: (_material, _context, observer) =>
        Promise.resolve(
          reportSpecialistNoReply(observer, 'RUNTIME_NO_PROPOSAL', {
            outcome: 'REFUSED',
            refusalReason: 'orchestration-knowledge-refused',
          }),
        ),
    });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(
      f.traceEvents.filter(
        (event) =>
          event.kind === 'NODE_OBSERVED' &&
          event.resultCode ===
            'no-reply:RUNTIME_NO_PROPOSAL:REFUSED:orchestration-knowledge-refused',
      ),
    ).toHaveLength(1);
    expect(f.traceEvents.at(-1)?.resultCode).toBe('completed-no-reply');
    expect(f.noReplyRecord).toHaveBeenCalledOnce();
  });

  it.each([
    {
      label: 'null observation',
      value: null,
      expected: { actor: 'RIYA', reasonCode: 'SPECIALIST_NO_REPLY_UNSPECIFIED' },
    },
    {
      label: 'throwing metadata getter',
      value: {
        kind: 'NO_REPLY',
        get reasonCode() {
          throw new Error('DO_NOT_LOG_PRIVATE_EXCEPTION');
        },
      },
      expected: { actor: 'RIYA', reasonCode: 'SPECIALIST_NO_REPLY_UNSPECIFIED' },
    },
    {
      label: 'unrecognized reason',
      value: { kind: 'NO_REPLY', reasonCode: 'DO_NOT_LOG_PRIVATE_MESSAGE' },
      expected: { actor: 'RIYA', reasonCode: 'SPECIALIST_NO_REPLY_UNSPECIFIED' },
    },
    {
      label: 'unrecognized runtime details',
      value: {
        kind: 'NO_REPLY',
        reasonCode: 'RUNTIME_NO_PROPOSAL',
        runtimeOutcome: 'DO_NOT_LOG_PRIVATE_CORE_STATE',
        refusalReason: 'DO_NOT_LOG_PRIVATE_EXCEPTION',
      },
      expected: { actor: 'RIYA', reasonCode: 'RUNTIME_NO_PROPOSAL' },
    },
    {
      label: 'extra metadata',
      value: {
        kind: 'NO_REPLY',
        reasonCode: 'RUNTIME_NO_PROPOSAL',
        runtimeOutcome: 'REFUSED',
        refusalReason: 'orchestration-draft-invalid',
        normalizedText: 'DO_NOT_LOG_PRIVATE_MESSAGE',
        coreMaterial: { phone: 'DO_NOT_LOG_PRIVATE_PHONE' },
        config: { credential: 'DO_NOT_LOG_PRIVATE_SECRET' },
        error: 'DO_NOT_LOG_PRIVATE_EXCEPTION',
      },
      expected: {
        actor: 'RIYA',
        reasonCode: 'RUNTIME_NO_PROPOSAL',
        runtimeOutcome: 'REFUSED',
        refusalReason: 'orchestration-draft-invalid',
      },
    },
    {
      label: 'refusal detail on a non-refused outcome',
      value: {
        kind: 'NO_REPLY',
        reasonCode: 'RUNTIME_NO_PROPOSAL',
        runtimeOutcome: 'NO_ACTION',
        refusalReason: 'orchestration-model-unavailable',
      },
      expected: { actor: 'RIYA', reasonCode: 'RUNTIME_NO_PROPOSAL', runtimeOutcome: 'NO_ACTION' },
    },
  ])('filters $label from an injected runtime diagnostic', async (row) => {
    const f = fixture({
      specialist: (_material, _context, observer) => {
        if (observer !== undefined) Reflect.apply(observer, undefined, [row.value]);
        return Promise.resolve(null);
      },
    });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(f.noReplyRecord).toHaveBeenCalledOnce();
    expect(f.noReplyEvents).toEqual([row.expected]);
    expect(JSON.stringify(f.noReplyEvents)).not.toContain('DO_NOT_LOG');
    expect(JSON.stringify(f.traceEvents)).not.toContain('DO_NOT_LOG');
  });

  it('contains a diagnostic sink failure after completing the turn without replay', async () => {
    const f = fixture({
      specialist: (_material, _context, observer) =>
        Promise.resolve(reportSpecialistNoReply(observer, 'NORMALIZED_TEXT_MISSING')),
      onCompletedNoReply: () => {
        throw new Error('DO_NOT_LOG_PRIVATE_EXCEPTION');
      },
    });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(f.process).toHaveBeenCalledOnce();
    expect(f.complete).toHaveBeenCalledOnce();
    expect(f.noReplyRecord).toHaveBeenCalledOnce();
    expect(f.fail).not.toHaveBeenCalled();
    expect(f.release).not.toHaveBeenCalled();
    expect(f.write).not.toHaveBeenCalled();
    expect(JSON.stringify(f.traceEvents)).not.toContain('DO_NOT_LOG');
  });

  it.each(['reply', 'stale', 'failure'] as const)(
    'does not emit a no-reply completion diagnostic for a %s outcome',
    async (scenario) => {
      const f = fixture(
        scenario === 'stale'
          ? {
              materialRead: () => Promise.reject(new QuickFurnoWhatsAppHttpError('stale-revision')),
            }
          : scenario === 'failure'
            ? { specialist: () => Promise.reject(new Error('runtime-uncertainty')) }
            : {},
      );
      expect(await f.processor.processOne()).toBe(
        scenario === 'reply'
          ? 'completed-queued'
          : scenario === 'stale'
            ? 'completed-stale'
            : 'failed-indeterminate',
      );
      expect(f.noReplyRecord).not.toHaveBeenCalled();
    },
  );

  it('does not announce no-reply completion if queue completion fails', async () => {
    const f = fixture({
      specialist: (_material, _context, observer) =>
        Promise.resolve(reportSpecialistNoReply(observer, 'NORMALIZED_TEXT_MISSING')),
      complete: () => Promise.reject(new Error('queue-completion-unknown')),
    });
    await expect(f.processor.processOne()).rejects.toThrow('queue-completion-unknown');
    expect(f.complete).toHaveBeenCalledOnce();
    expect(f.noReplyRecord).not.toHaveBeenCalled();
    expect(f.write).not.toHaveBeenCalled();
    expect(
      f.traceEvents.some(
        (event) => event.kind === 'RUN_COMPLETED' && event.resultCode === 'completed-no-reply',
      ),
    ).toBe(false);
  });

  it('keeps concurrent turns diagnostics separate', async () => {
    const secondRef = {
      ...ref,
      conversationId: '44444444-4444-4444-8444-444444444444',
      inboundMessageId: '55555555-5555-4555-8555-555555555555',
    };
    let releaseFirst: (() => void) | undefined;
    const secondReported = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const diagnostics: QuickFurnoWhatsAppCompletedNoReplyObservation[] = [];
    const complete = vi.fn(() => Promise.resolve());
    const fail = vi.fn(() => Promise.resolve());
    const release = vi.fn(() => Promise.resolve());
    const write = vi.fn(() => Promise.resolve('queued' as const));
    const processor = createQuickFurnoWhatsAppTurnProcessor({
      queue: { claimNext: () => Promise.resolve(null), complete, fail, release },
      materialReader: {
        read: ({ conversationId, inboundMessageId, expectedRevision }) =>
          Promise.resolve({
            ...material,
            conversationId,
            inboundMessageId,
            revision: expectedRevision,
          }),
      },
      specialistRuntime: {
        async process(turn, _context, observer) {
          if (turn.inboundMessageId === ref.inboundMessageId) {
            reportSpecialistNoReply(observer, 'RUNTIME_NO_PROPOSAL', {
              outcome: 'REFUSED',
              refusalReason: 'orchestration-knowledge-refused',
            });
            await secondReported;
          } else {
            reportSpecialistNoReply(observer, 'ADAPTIVE_SIGNALS_INVALID');
            releaseFirst?.();
          }
          return null;
        },
      },
      replyWriter: { write },
      onCompletedNoReply: (observation) => diagnostics.push(observation),
    });
    expect(
      await Promise.all([processor.processClaimed(ref), processor.processClaimed(secondRef)]),
    ).toEqual(['completed-no-reply', 'completed-no-reply']);
    expect(diagnostics).toHaveLength(2);
    expect(diagnostics).toContainEqual({
      actor: 'RIYA',
      reasonCode: 'RUNTIME_NO_PROPOSAL',
      runtimeOutcome: 'REFUSED',
      refusalReason: 'orchestration-knowledge-refused',
    });
    expect(diagnostics).toContainEqual({ actor: 'RIYA', reasonCode: 'ADAPTIVE_SIGNALS_INVALID' });
    expect(complete).toHaveBeenCalledTimes(2);
    expect(fail).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('rereads explicitly stale material once and discards the obsolete proposal', async () => {
    let reads = 0;
    const f = fixture({
      materialRead: () => Promise.resolve({ ...material, revision: ++reads === 1 ? 7 : 8 }),
      write: () => Promise.resolve({ kind: 'stale', currentRevision: 8 }),
    });
    expect(await f.processor.processOne()).toBe('completed-stale');
    expect(f.read).toHaveBeenCalledTimes(2);
    expect(f.read).toHaveBeenLastCalledWith({
      conversationId: ref.conversationId,
      inboundMessageId: ref.inboundMessageId,
      expectedRevision: 8,
    });
    expect(f.process).toHaveBeenCalledOnce();
    expect(f.write).toHaveBeenCalledOnce();
    expect(f.complete).toHaveBeenCalledOnce();
    expect(f.release).not.toHaveBeenCalled();
  });
  it('refreshes a moved-on journey once even when the conversation revision is unchanged', async () => {
    const f = fixture({ write: () => Promise.resolve({ kind: 'stale', currentRevision: 7 }) });
    expect(await f.processor.processOne()).toBe('completed-stale');
    expect(f.read).toHaveBeenCalledTimes(2);
    expect(f.read).toHaveBeenLastCalledWith({
      conversationId: ref.conversationId,
      inboundMessageId: ref.inboundMessageId,
      expectedRevision: 7,
    });
    expect(f.process).toHaveBeenCalledOnce();
    expect(f.write).toHaveBeenCalledOnce();
    expect(f.complete).toHaveBeenCalledOnce();
    expect(f.release).not.toHaveBeenCalled();
  });
  it('stops on a taken response slot, without another read or send', async () => {
    const f = fixture({ write: () => Promise.resolve('slot-taken') });
    expect(await f.processor.processOne()).toBe('completed-stale');
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.write).toHaveBeenCalledOnce();
    expect(f.complete).toHaveBeenCalledOnce();
    expect(f.release).not.toHaveBeenCalled();
  });
  it('fails closed on an unrecognized or mismatched conflict', async () => {
    const f = fixture({ write: () => Promise.resolve('conflict') });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.write).toHaveBeenCalledOnce();
    expect(f.fail).toHaveBeenCalledOnce();
    expect(f.release).not.toHaveBeenCalled();
  });
  it('does not resend when stale material refresh is unavailable', async () => {
    let reads = 0;
    const f = fixture({
      materialRead: () =>
        ++reads === 1
          ? Promise.resolve(material)
          : Promise.reject(new QuickFurnoWhatsAppHttpError('request-failed')),
      write: () => Promise.resolve({ kind: 'stale', currentRevision: 8 }),
    });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(f.process).toHaveBeenCalledOnce();
    expect(f.write).toHaveBeenCalledOnce();
    expect(f.release).not.toHaveBeenCalled();
  });
  it('leaves an eligible null proposal to Core without sending or fabricating a fallback', async () => {
    const m: QuickFurnoWhatsAppTurnMaterialV2 = {
      ...readyMaterial,
      coreAvailability: {
        version: 1,
        snapshotRef: 'test',
        taxonomyVersion: 1,
        cities: [],
        services: [],
        availability: [],
      },
    };
    const f = fixture({
      materialRead: () => Promise.resolve(m),
      specialist: () => Promise.resolve(null),
      coreOwnsRiyaFallback: true,
    });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(f.write).not.toHaveBeenCalled();
    expect(f.traceEvents.some((e) => e.resultCode === 'core-fallback-required')).toBe(true);
    expect(f.complete).toHaveBeenCalledOnce();
  });
  it('records explicit client vendor feedback before Riya and refreshes Core journey', async () => {
    let reads = 0;
    const f = fixture({
      materialRead: () => {
        reads += 1;
        return Promise.resolve(
          reads === 1 ? vendorFeedbackMaterial : vendorFeedbackRecordedMaterial,
        );
      },
      vendorFeedback: () =>
        Promise.resolve({
          protocol: 'qfj.client-vendor-feedback.request',
          version: 1,
          requestId: '88888888-8888-4888-8888-888888888888',
          outcome: 'recorded',
          assignmentOrdinal: 2,
          eventType: 'client_reported_no_contact',
          reasonCode: 'CLIENT_VENDOR_FEEDBACK_RECORDED',
          providerAuthority: 'quickfurno-core',
        }),
    });
    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(f.read).toHaveBeenCalledTimes(2);
    expect(f.vendorFeedback).toHaveBeenCalledOnce();
    expect(f.process).toHaveBeenCalledWith(
      vendorFeedbackRecordedMaterial,
      f.context,
      expect.any(Function),
    );
    const feedbackOrder = f.vendorFeedback?.mock.invocationCallOrder[0];
    const feedbackProcessOrder = f.process.mock.invocationCallOrder[0];
    if (feedbackOrder === undefined || feedbackProcessOrder === undefined) {
      throw new Error('vendor-feedback-order-missing');
    }
    expect(feedbackOrder).toBeLessThan(feedbackProcessOrder);
    expect(f.write).toHaveBeenCalledOnce();
  });

  it('fails closed before Riya when Core rejects explicit vendor feedback evidence', async () => {
    const f = fixture({
      materialRead: () => Promise.resolve(vendorFeedbackMaterial),
      vendorFeedback: () =>
        Promise.resolve({
          protocol: 'qfj.client-vendor-feedback.request',
          version: 1,
          requestId: '88888888-8888-4888-8888-888888888888',
          outcome: 'blocked',
          assignmentOrdinal: 2,
          eventType: 'client_reported_no_contact',
          reasonCode: 'CLIENT_VENDOR_FEEDBACK_EVIDENCE_MISMATCH',
          providerAuthority: 'quickfurno-core',
        }),
    });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(f.vendorFeedback).toHaveBeenCalledOnce();
    expect(f.process).not.toHaveBeenCalled();
    expect(f.write).not.toHaveBeenCalled();
    expect(f.fail).toHaveBeenCalledWith(ref.inboundMessageId);
  });

  it('executes deterministic Core matching before Riya and refreshes Core state', async () => {
    let reads = 0;
    const f = fixture({
      materialRead: () => {
        reads += 1;
        return Promise.resolve(reads === 1 ? readyMaterial : matchedMaterial);
      },
      matchRequest: () =>
        Promise.resolve({
          protocol: 'qfj.client-match.request',
          version: 1,
          requestId: '77777777-7777-4777-8777-777777777777',
          outcome: 'matched',
          leadId: '66666666-6666-4666-8666-666666666666',
          assignmentCount: 3,
          reasonCode: 'STANDARD_VENDOR_BATCH_ALREADY_RELEASED',
          providerAuthority: 'quickfurno-core',
        }),
    });
    expect(await f.processor.processOne()).toBe('completed-queued');
    expect(f.read).toHaveBeenCalledTimes(2);
    expect(f.matchRequest).toHaveBeenCalledOnce();
    expect(f.process).toHaveBeenCalledOnce();
    expect(f.process).toHaveBeenCalledWith(matchedMaterial, f.context, expect.any(Function));
    const matchOrder = f.matchRequest?.mock.invocationCallOrder[0];
    const matchProcessOrder = f.process.mock.invocationCallOrder[0];
    if (matchOrder === undefined || matchProcessOrder === undefined) {
      throw new Error('match-order-missing');
    }
    expect(matchOrder).toBeLessThan(matchProcessOrder);
    expect(f.write).toHaveBeenCalledOnce();
  });

  it('releases before Riya when match execution transport is uncertain', async () => {
    const f = fixture({
      materialRead: () => Promise.resolve(readyMaterial),
      matchRequest: () => Promise.reject(new QuickFurnoWhatsAppHttpError('request-failed')),
    });
    expect(await f.processor.processOne()).toBe('released-pre-agent');
    expect(f.matchRequest).toHaveBeenCalledOnce();
    expect(f.process).not.toHaveBeenCalled();
    expect(f.write).not.toHaveBeenCalled();
    expect(f.release).toHaveBeenCalledWith(ref.inboundMessageId);
    expect(f.fail).not.toHaveBeenCalled();
  });

  it('fails closed if QuickFurno material disagrees with the durable reference', async () => {
    const wrong = { ...material, assignedActor: 'ANISHA' as const, subjectType: 'vendor' as const };
    const f = fixture({ materialRead: () => Promise.resolve(wrong) });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(f.process).not.toHaveBeenCalled();
    expect(f.fail).toHaveBeenCalledOnce();
  });
});
