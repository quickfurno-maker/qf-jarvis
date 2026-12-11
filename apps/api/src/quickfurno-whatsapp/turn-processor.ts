import {
  AGENT_FLOW_TRACE_PROTOCOL,
  parseAgentFlowTraceEvent,
  type AgentFlowTraceEventKind,
  type AgentFlowTraceSink,
  type AgentFlowTraceStatus,
} from '@qf-jarvis/agent-flow-trace-contract';

import type { AnishaProspectProcessor } from './anisha-prospect-processor.js';
import type { SupportAdmission } from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import { randomUUID } from 'node:crypto';
import {
  selectCoreFact,
  safeCoreToolsReply,
  type CoreToolsCaller,
  type CoreToolsSelector,
} from '../core-tools-v1-client/caller.js';
import type {
  createVendorSupportProcessor,
  SupportNoReplyDiagnostic,
} from './vendor-support-processor.js';
import type { QuickFurnoWhatsAppWorkerMaterial } from './contracts.js';
import type {
  QuickFurnoClientMatchRequestWriter,
  QuickFurnoClientVendorFeedbackWriter,
  QuickFurnoAarohiProjectionWriter,
  QuickFurnoWhatsAppConversationContextReader,
  QuickFurnoWhatsAppMaterialReader,
  QuickFurnoWhatsAppReplyWriter,
} from './quickfurno-http.js';
import { QuickFurnoWhatsAppHttpError } from './quickfurno-http.js';
import type { QuickFurnoWhatsAppSpecialistRuntime } from './specialist-runtime.js';
import {
  normalizeSpecialistNoReplyObservation,
  type QuickFurnoWhatsAppCompletedNoReplyObservation,
  type SpecialistNoReplyObservation,
} from './no-reply-diagnostics.js';
import { shouldRequestCoreMatch } from './client-intelligence-adapter.js';
import { feedbackForMaterial } from './client-vendor-feedback-adapter.js';
import { extractRemoteContext, SpanKind, withSpan } from '@qf-jarvis/observability';

export interface QuickFurnoWhatsAppTurnReference {
  readonly traceparent?: string;
  readonly tracestate?: string;
  readonly conversationId: string;
  readonly conversationRevision: number;
  readonly inboundMessageId: string;
  readonly receivedAt?: string;
  readonly assignedActor: 'AAROHI' | 'ANISHA' | 'RIYA';
  readonly subjectType: 'unknown' | 'prospect' | 'client' | 'vendor';
  readonly turnPurpose?: 'lead_qualification';
  readonly qualificationRequestId?: string;
  readonly clientLeadId?: string;
  readonly vendorSupport?: SupportAdmission;
}

export interface QuickFurnoWhatsAppTurnClaimSelection {
  readonly allowedActors?: readonly QuickFurnoWhatsAppTurnReference['assignedActor'][];
  readonly excludedConversationIds?: readonly string[];
}

export interface QuickFurnoWhatsAppTurnQueue {
  claimNext(
    selection?: QuickFurnoWhatsAppTurnClaimSelection,
  ): Promise<QuickFurnoWhatsAppTurnReference | null>;
  complete(inboundMessageId: string): Promise<void>;
  fail(inboundMessageId: string): Promise<void>;
  release(inboundMessageId: string): Promise<void>;
}

export type QuickFurnoWhatsAppProcessorOutcome =
  | 'idle'
  | 'completed-no-reply'
  | 'completed-queued'
  | 'completed-stale'
  | 'released-pre-agent'
  | 'failed-indeterminate';

export interface QuickFurnoWhatsAppTurnProcessor {
  processClaimed(ref: QuickFurnoWhatsAppTurnReference): Promise<QuickFurnoWhatsAppProcessorOutcome>;
  processOne(
    selection?: QuickFurnoWhatsAppTurnClaimSelection,
  ): Promise<QuickFurnoWhatsAppProcessorOutcome>;
}

export interface QuickFurnoWhatsAppTurnProcessorConfig {
  readonly queue: QuickFurnoWhatsAppTurnQueue;
  readonly vendorSupportProcessor?: ReturnType<typeof createVendorSupportProcessor>;
  readonly anishaProspectProcessor?: AnishaProspectProcessor;
  readonly coreSelection?: Readonly<{
    caller: CoreToolsCaller;
    select: CoreToolsSelector;
    clock: () => number;
  }>;
  readonly onVendorSupportNoReply?: (
    diagnostic: SupportNoReplyDiagnostic,
    queueOutcome: 'COMPLETED' | 'FAILED',
  ) => void;
  readonly materialReader: QuickFurnoWhatsAppMaterialReader;
  readonly conversationContextReader?: QuickFurnoWhatsAppConversationContextReader;
  readonly specialistRuntime: QuickFurnoWhatsAppSpecialistRuntime;
  readonly clientVendorFeedbackWriter?: QuickFurnoClientVendorFeedbackWriter;
  readonly clientMatchRequestWriter?: QuickFurnoClientMatchRequestWriter;
  readonly aarohiProjectionWriter?: QuickFurnoAarohiProjectionWriter;
  readonly replyWriter: QuickFurnoWhatsAppReplyWriter;
  /** Candidate-only: Core owns any authorized fallback via the same durable response slot. */
  readonly coreOwnsRiyaFallback?: boolean;
  readonly riyaPhase4Consent?: boolean;
  /** Optional content-free observer. It grants no action authority and must never affect a turn. */
  readonly traceSink?: AgentFlowTraceSink;
  readonly traceClock?: () => string;
  /** One bounded terminal diagnostic, independent of optional flow tracing. */
  readonly onCompletedNoReply?: (
    observation: QuickFurnoWhatsAppCompletedNoReplyObservation,
  ) => void;
}

function materialMatches(
  ref: QuickFurnoWhatsAppTurnReference,
  material: {
    readonly conversationId: string;
    readonly revision: number;
    readonly inboundMessageId: string;
    readonly assignedActor: string;
    readonly subjectType?: string;
    readonly purpose?: string;
    readonly qualification?: { readonly requestId: string };
  },
): boolean {
  if (
    material.conversationId !== ref.conversationId ||
    material.revision !== ref.conversationRevision ||
    material.inboundMessageId !== ref.inboundMessageId ||
    material.assignedActor !== ref.assignedActor
  )
    return false;
  if (ref.turnPurpose === 'lead_qualification') {
    return (
      material.purpose === 'lead_qualification' &&
      material.qualification?.requestId === ref.qualificationRequestId
    );
  }
  return material.purpose === undefined && material.subjectType === ref.subjectType;
}
export function createQuickFurnoWhatsAppTurnProcessor(
  config: QuickFurnoWhatsAppTurnProcessorConfig,
): QuickFurnoWhatsAppTurnProcessor {
  const traceClock = config.traceClock ?? (() => new Date().toISOString());

  const processClaimedInner = async (
    ref: QuickFurnoWhatsAppTurnReference,
  ): Promise<QuickFurnoWhatsAppProcessorOutcome> => {
    let traceSequence = 0;
    let noReplyObservation: SpecialistNoReplyObservation = Object.freeze({
      kind: 'NO_REPLY',
      reasonCode: 'SPECIALIST_NO_REPLY_UNSPECIFIED',
    });
    const traceActor = ref.assignedActor;
    const tracePrefix =
      traceActor === 'RIYA' ? 'riya' : traceActor === 'ANISHA' ? 'anisha' : 'aarohi';
    const traceFlow =
      traceActor === 'RIYA'
        ? { flowId: 'agent-flow.riya.whatsapp-client.v1', flowVersion: 1 }
        : traceActor === 'ANISHA'
          ? { flowId: 'agent-flow.anisha.whatsapp-vendor.v1', flowVersion: 1 }
          : { flowId: 'agent-flow.aarohi.whatsapp-prospect.v1', flowVersion: 1 };
    const traceNodeId = (suffix: string): string => `${tracePrefix}.${suffix}`;
    const emitTrace = (
      kind: AgentFlowTraceEventKind,
      status: AgentFlowTraceStatus,
      nodeId?: string,
      resultCode?: string,
    ): void => {
      if (config.traceSink === undefined) return;
      const sequence = traceSequence;
      traceSequence += 1;
      try {
        config.traceSink.record(
          parseAgentFlowTraceEvent({
            protocol: AGENT_FLOW_TRACE_PROTOCOL,
            traceId: ref.inboundMessageId,
            flowId: traceFlow.flowId,
            flowVersion: traceFlow.flowVersion,
            actor: traceActor,
            conversationId: ref.conversationId,
            inboundMessageId: ref.inboundMessageId,
            sequence,
            kind,
            ...(nodeId === undefined ? {} : { nodeId }),
            status,
            at: traceClock(),
            ...(resultCode === undefined ? {} : { resultCode }),
          }),
        );
      } catch {
        // Observation is powerless by design. A malformed clock or broken sink cannot affect a turn.
      }
    };

    const traceNode = async <T>(
      nodeId: string,
      operation: () => Promise<T>,
      successCode: (value: T) => string = () => 'ok',
    ): Promise<T> => {
      emitTrace('NODE_ENTERED', 'RUNNING', nodeId);
      try {
        const value = await operation();
        emitTrace('NODE_EXITED', 'SUCCEEDED', nodeId, successCode(value));
        return value;
      } catch (error) {
        emitTrace('NODE_EXITED', 'FAILED', nodeId, 'error');
        throw error;
      }
    };

    const traceSync = <T>(
      nodeId: string,
      operation: () => T,
      successCode: (value: T) => string = () => 'ok',
    ): T => {
      emitTrace('NODE_ENTERED', 'RUNNING', nodeId);
      try {
        const value = operation();
        emitTrace('NODE_EXITED', 'SUCCEEDED', nodeId, successCode(value));
        return value;
      } catch (error) {
        emitTrace('NODE_EXITED', 'FAILED', nodeId, 'error');
        throw error;
      }
    };

    const observeNode = (nodeId: string, resultCode: string): void => {
      emitTrace('NODE_OBSERVED', 'OBSERVED', nodeId, resultCode);
    };
    const finish = (outcome: Exclude<QuickFurnoWhatsAppProcessorOutcome, 'idle'>) => {
      emitTrace(
        'RUN_COMPLETED',
        outcome === 'failed-indeterminate' ? 'FAILED' : 'SUCCEEDED',
        undefined,
        outcome,
      );
      return outcome;
    };
    const completeTurn = () =>
      traceNode(
        traceNodeId('queue.complete'),
        () => config.queue.complete(ref.inboundMessageId),
        () => 'completed',
      );

    emitTrace('RUN_STARTED', 'RUNNING');
    observeNode(traceNodeId('trigger.whatsapp-inbound'), 'admitted-before-worker');
    observeNode(traceNodeId('queue.claim-turn'), 'claimed');

    let material: QuickFurnoWhatsAppWorkerMaterial;
    let conversationContext;
    try {
      const contextReader = config.conversationContextReader;
      const contextPromise =
        ref.turnPurpose === 'lead_qualification' || contextReader === undefined
          ? Promise.resolve(undefined)
          : traceNode(
              traceNodeId('context.conversation'),
              () =>
                contextReader
                  .read({
                    conversationId: ref.conversationId,
                    inboundMessageId: ref.inboundMessageId,
                    expectedRevision: ref.conversationRevision,
                  })
                  .then((envelope) => envelope.context),
              () => 'loaded',
            ).catch(() => undefined);
      [material, conversationContext] = await Promise.all([
        traceNode(
          traceNodeId('context.turn-material'),
          () =>
            config.materialReader.read({
              conversationId: ref.conversationId,
              inboundMessageId: ref.inboundMessageId,
              expectedRevision: ref.conversationRevision,
              ...(ref.turnPurpose === 'lead_qualification'
                ? {
                    turnPurpose: 'lead_qualification' as const,
                    qualificationRequestId: ref.qualificationRequestId,
                  }
                : {}),
            }),
          () => 'loaded',
        ),
        contextPromise,
      ]);
    } catch (error) {
      if (error instanceof QuickFurnoWhatsAppHttpError && error.code === 'request-failed') {
        await config.queue.release(ref.inboundMessageId);
        return finish('released-pre-agent');
      }
      if (error instanceof QuickFurnoWhatsAppHttpError && error.code === 'stale-revision') {
        await completeTurn();
        return finish('completed-stale');
      }
      await config.queue.fail(ref.inboundMessageId);
      return finish('failed-indeterminate');
    }

    if (!materialMatches(ref, material)) {
      await config.queue.fail(ref.inboundMessageId);
      return finish('failed-indeterminate');
    }
    if (traceActor === 'RIYA') {
      observeNode('riya.memory.client-journey', 'material-projection');
      observeNode('riya.memory.lifetime', 'material-projection');
      observeNode('riya.memory.vendor-journey', 'material-projection');
      observeNode('riya.context.core-availability', 'material-projection');
    } else {
      observeNode(traceNodeId('context.authority-scope'), 'core-authority-projection');
      observeNode(traceNodeId('intelligence.domain'), 'domain-input-ready');
    }

    const vendorFeedbackWriter = config.clientVendorFeedbackWriter;
    if (
      ref.turnPurpose !== 'lead_qualification' &&
      vendorFeedbackWriter !== undefined &&
      'subjectType' in material
    ) {
      const feedbackMaterial = material;
      const feedback = traceSync(
        'riya.detect.vendor-feedback',
        () => feedbackForMaterial(feedbackMaterial),
        (value) => (value === null ? 'none' : 'detected'),
      );
      if (feedback !== null) {
        let feedbackResult;
        try {
          feedbackResult = await traceNode(
            'riya.action.record-vendor-feedback',
            () => vendorFeedbackWriter.record({ material: feedbackMaterial, feedback }),
            (value) => value.outcome,
          );
        } catch (error) {
          if (error instanceof QuickFurnoWhatsAppHttpError && error.code === 'request-failed') {
            await config.queue.release(ref.inboundMessageId);
            return finish('released-pre-agent');
          }
          await config.queue.fail(ref.inboundMessageId);
          return finish('failed-indeterminate');
        }

        if (feedbackResult.outcome === 'stale') {
          await completeTurn();
          return finish('completed-stale');
        }
        if (feedbackResult.outcome === 'retry_later') {
          await config.queue.release(ref.inboundMessageId);
          return finish('released-pre-agent');
        }
        if (feedbackResult.outcome === 'blocked') {
          await config.queue.fail(ref.inboundMessageId);
          return finish('failed-indeterminate');
        }

        try {
          material = await traceNode(
            'riya.context.refresh-after-feedback',
            () =>
              config.materialReader.read({
                conversationId: ref.conversationId,
                inboundMessageId: ref.inboundMessageId,
                expectedRevision: ref.conversationRevision,
              }),
            () => 'loaded',
          );
        } catch (error) {
          if (error instanceof QuickFurnoWhatsAppHttpError && error.code === 'request-failed') {
            await config.queue.release(ref.inboundMessageId);
            return finish('released-pre-agent');
          }
          if (error instanceof QuickFurnoWhatsAppHttpError && error.code === 'stale-revision') {
            await completeTurn();
            return finish('completed-stale');
          }
          await config.queue.fail(ref.inboundMessageId);
          return finish('failed-indeterminate');
        }
        if (!materialMatches(ref, material)) {
          await config.queue.fail(ref.inboundMessageId);
          return finish('failed-indeterminate');
        }
      }
    }

    const matchRequestWriter = config.clientMatchRequestWriter;
    if (
      ref.turnPurpose !== 'lead_qualification' &&
      matchRequestWriter !== undefined &&
      config.riyaPhase4Consent !== true &&
      'subjectType' in material &&
      material.assignedActor === 'RIYA' &&
      material.subjectType === 'client'
    ) {
      const matchMaterial = material;
      const shouldMatch = traceSync(
        'riya.intelligence.client-os',
        () =>
          traceSync(
            'riya.condition.request-match',
            () => shouldRequestCoreMatch(matchMaterial),
            (value) => (value ? 'request-match' : 'no-match'),
          ),
        (value) => (value ? 'request-match' : 'no-match'),
      );

      if (shouldMatch) {
        let actionResult;
        try {
          actionResult = await traceNode(
            'riya.action.request-match',
            () => matchRequestWriter.request({ material: matchMaterial }),
            (value) => value.outcome,
          );
        } catch (error) {
          if (error instanceof QuickFurnoWhatsAppHttpError && error.code === 'request-failed') {
            await config.queue.release(ref.inboundMessageId);
            return finish('released-pre-agent');
          }
          await config.queue.fail(ref.inboundMessageId);
          return finish('failed-indeterminate');
        }

        if (actionResult.outcome === 'stale') {
          await completeTurn();
          return finish('completed-stale');
        }
        if (actionResult.outcome === 'retry_later') {
          await config.queue.release(ref.inboundMessageId);
          return finish('released-pre-agent');
        }

        try {
          material = await traceNode(
            'riya.context.refresh-after-match',
            () =>
              config.materialReader.read({
                conversationId: ref.conversationId,
                inboundMessageId: ref.inboundMessageId,
                expectedRevision: ref.conversationRevision,
              }),
            () => 'loaded',
          );
        } catch (error) {
          if (error instanceof QuickFurnoWhatsAppHttpError && error.code === 'request-failed') {
            await config.queue.release(ref.inboundMessageId);
            return finish('released-pre-agent');
          }
          if (error instanceof QuickFurnoWhatsAppHttpError && error.code === 'stale-revision') {
            await completeTurn();
            return finish('completed-stale');
          }
          await config.queue.fail(ref.inboundMessageId);
          return finish('failed-indeterminate');
        }
        if (!materialMatches(ref, material)) {
          await config.queue.fail(ref.inboundMessageId);
          return finish('failed-indeterminate');
        }
        if (
          actionResult.outcome === 'blocked' &&
          'clientMatchDecision' in material &&
          material.clientMatchDecision.state === 'READY'
        ) {
          await config.queue.fail(ref.inboundMessageId);
          return finish('failed-indeterminate');
        }
      }
    }

    let proposal;
    try {
      const selection = config.coreSelection;
      const factualReply =
        selection !== undefined &&
        ref.assignedActor === 'RIYA' &&
        ref.subjectType === 'client' &&
        ref.turnPurpose === undefined &&
        !('purpose' in material) &&
        material.subjectType === 'client' &&
        material.conversationState === 'OPEN' &&
        material.jarvisAllowed &&
        material.dataClass === 'HOSTED_ALLOWED' &&
        material.subjectStatus === 'clear' &&
        !material.humanTakeover &&
        !material.aiPaused &&
        !material.cancelled
          ? await selectCoreFact(
              selection.caller.forRiyaTurn(ref),
              selection.select,
              'RIYA',
              material.inbound.normalizedText,
              selection.clock() + 15_000,
            )
          : undefined;
      proposal =
        factualReply === undefined
          ? await traceNode(
              traceNodeId('agent.specialist-runtime'),
              () =>
                config.specialistRuntime.process(material, conversationContext, (observation) => {
                  const normalized = normalizeSpecialistNoReplyObservation(observation);
                  if (normalized !== undefined) {
                    noReplyObservation = normalized;
                    return;
                  }
                  try {
                    if (observation.kind === 'MODEL_ROUTE_SELECTED') {
                      emitTrace(
                        'NODE_OBSERVED',
                        'OBSERVED',
                        traceNodeId('agent.specialist-runtime'),
                        `model-route:${observation.complexity}:${observation.releaseId}`,
                      );
                    }
                  } catch {
                    // Malformed observations from an injected runtime cannot affect a customer turn.
                  }
                }),
              (value) => (value === null ? 'no-reply' : 'proposal'),
            )
          : {
              actor: 'RIYA' as const,
              proposalId: randomUUID(),
              boundRevision: ref.conversationRevision,
              body: safeCoreToolsReply(factualReply),
            };
    } catch {
      await config.queue.fail(ref.inboundMessageId);
      return finish('failed-indeterminate');
    }
    if (proposal === null) {
      if (
        config.coreOwnsRiyaFallback === true &&
        ref.assignedActor === 'RIYA' &&
        !('purpose' in material) &&
        material.subjectType === 'client' &&
        material.conversationState === 'OPEN' &&
        material.jarvisAllowed &&
        material.dataClass === 'HOSTED_ALLOWED' &&
        material.subjectStatus === 'clear' &&
        !material.humanTakeover &&
        !material.aiPaused &&
        !material.cancelled &&
        material.clientJourney !== undefined &&
        material.coreAvailability !== undefined
      ) {
        // Observation only, NOT a request to send. Core independently owns timeout fallback.
        observeNode('riya.action.write-reply', 'core-fallback-required');
      }
      if (
        config.aarohiProjectionWriter !== undefined &&
        !('purpose' in material) &&
        material.assignedActor === 'AAROHI'
      ) {
        await config.aarohiProjectionWriter
          .projectTurn({ material, outcome: 'NO_REPLY' })
          .catch(() => undefined);
      }
      await completeTurn();
      const observation: QuickFurnoWhatsAppCompletedNoReplyObservation = Object.freeze({
        actor: ref.assignedActor,
        reasonCode: noReplyObservation.reasonCode,
        ...(noReplyObservation.runtimeOutcome === undefined
          ? {}
          : { runtimeOutcome: noReplyObservation.runtimeOutcome }),
        ...(noReplyObservation.refusalReason === undefined
          ? {}
          : { refusalReason: noReplyObservation.refusalReason }),
      });
      observeNode(
        traceNodeId('agent.specialist-runtime'),
        [
          'no-reply',
          observation.reasonCode,
          ...(observation.runtimeOutcome === undefined ? [] : [observation.runtimeOutcome]),
          ...(observation.refusalReason === undefined ? [] : [observation.refusalReason]),
        ].join(':'),
      );
      try {
        config.onCompletedNoReply?.(observation);
      } catch {
        // Completion diagnostics cannot change queue state or replay a customer turn.
      }
      return finish('completed-no-reply');
    }

    if (
      config.aarohiProjectionWriter !== undefined &&
      !('purpose' in material) &&
      material.assignedActor === 'AAROHI'
    ) {
      await config.aarohiProjectionWriter
        .projectTurn({ material, outcome: 'PROPOSAL_CREATED' })
        .catch(() => undefined);
    }

    try {
      const outcome = await traceNode(
        traceNodeId('action.write-reply'),
        () =>
          config.replyWriter.write({
            conversationId: ref.conversationId,
            expectedRevision: ref.conversationRevision,
            proposal,
          }),
        (value) => (typeof value === 'string' ? value : 'stale-revision'),
      );
      if (outcome === 'conflict') {
        await config.queue.fail(ref.inboundMessageId);
        return finish('failed-indeterminate');
      }
      if (typeof outcome === 'object') {
        // Confirm current material once; never reuse the old draft or invent a new reservation.
        // Core may arrange a new eligible turn, or atomically claim the fallback slot.
        const refreshedRef = { ...ref, conversationRevision: outcome.currentRevision };
        try {
          const refreshed = await traceNode(
            traceNodeId('context.turn-material'),
            () =>
              config.materialReader.read({
                conversationId: ref.conversationId,
                inboundMessageId: ref.inboundMessageId,
                expectedRevision: outcome.currentRevision,
              }),
            () => 'stale-refresh',
          );
          if (!materialMatches(refreshedRef, refreshed)) {
            await config.queue.fail(ref.inboundMessageId);
            return finish('failed-indeterminate');
          }
        } catch (error) {
          if (!(error instanceof QuickFurnoWhatsAppHttpError && error.code === 'stale-revision')) {
            await config.queue.fail(ref.inboundMessageId);
            return finish('failed-indeterminate');
          }
        }
        await completeTurn();
        return finish('completed-stale');
      }
      await completeTurn();
      return finish(outcome === 'queued' ? 'completed-queued' : 'completed-stale');
    } catch {
      // An agent/Core run has already occurred. Do not auto-rerun it after callback uncertainty.
      await config.queue.fail(ref.inboundMessageId);
      return finish('failed-indeterminate');
    }
  };

  const processClaimed = async (
    ref: QuickFurnoWhatsAppTurnReference,
  ): Promise<QuickFurnoWhatsAppProcessorOutcome> => {
    if (ref.vendorSupport !== undefined) {
      const channel = ref.vendorSupport.channel;
      const observe = (
        reasonCode: SupportNoReplyDiagnostic['reasonCode'],
        queueOutcome: 'COMPLETED' | 'FAILED',
      ) => {
        try {
          config.onVendorSupportNoReply?.({ actor: 'ANISHA', channel, reasonCode }, queueOutcome);
        } catch {
          /* diagnostics are non-authoritative */
        }
      };
      if (
        config.vendorSupportProcessor === undefined ||
        ref.assignedActor !== 'ANISHA' ||
        ref.subjectType !== 'vendor'
      ) {
        await config.queue.fail(ref.inboundMessageId);
        observe('CHANNEL_DISABLED', 'FAILED');
        return 'failed-indeterminate';
      }
      let noReply: SupportNoReplyDiagnostic | undefined;
      const outcome = await config.vendorSupportProcessor.process(
        {
          binding: {
            tenantId: 'quickfurno',
            actor: 'ANISHA',
            vendorId: ref.vendorSupport.vendorId,
            conversationId: ref.conversationId,
            inboundMessageId: ref.inboundMessageId,
            channel: ref.vendorSupport.channel,
            expectedRevision: ref.conversationRevision,
          },
          deadlineAt: ref.vendorSupport.deadlineAt,
        },
        (diagnostic) => {
          noReply = diagnostic;
        },
      );
      if (outcome === 'retryable' && Date.now() < Date.parse(ref.vendorSupport.deadlineAt)) {
        await config.queue.release(ref.inboundMessageId);
        return 'released-pre-agent';
      }
      if (outcome === 'failed-indeterminate' || outcome === 'retryable') {
        await config.queue.fail(ref.inboundMessageId);
        observe(outcome === 'retryable' ? 'DEADLINE_EXCEEDED' : 'EXECUTION_UNRESOLVED', 'FAILED');
        return 'failed-indeterminate';
      }
      await config.queue.complete(ref.inboundMessageId);
      if (outcome === 'completed-no-reply')
        observe(noReply?.reasonCode ?? 'INVALID_RESPONSE', 'COMPLETED');
      return outcome;
    }
    if (ref.assignedActor === 'ANISHA' && ref.subjectType === 'prospect') {
      const prospect = config.anishaProspectProcessor;
      if (prospect === undefined || ref.receivedAt === undefined || ref.turnPurpose !== undefined) {
        await config.queue.fail(ref.inboundMessageId);
        return 'failed-indeterminate';
      }
      const outcome = await prospect.process(
        {
          tenantId: 'quickfurno',
          actor: 'ANISHA',
          channel: 'WHATSAPP',
          subjectKind: 'PROSPECT',
          conversationId: ref.conversationId,
          inboundMessageId: ref.inboundMessageId,
          expectedRevision: ref.conversationRevision,
        },
        ref.receivedAt,
      );
      if (outcome === 'retryable' && Date.now() < Date.parse(ref.receivedAt) + 20000) {
        await config.queue.release(ref.inboundMessageId);
        return 'released-pre-agent';
      }
      if (outcome === 'retryable' || outcome === 'failed-indeterminate') {
        await config.queue.fail(ref.inboundMessageId);
        return 'failed-indeterminate';
      }
      await config.queue.complete(ref.inboundMessageId);
      return outcome;
    }
    const parent = extractRemoteContext({
      ...(ref.traceparent === undefined ? {} : { traceparent: ref.traceparent }),
      ...(ref.tracestate === undefined ? {} : { tracestate: ref.tracestate }),
    });
    return withSpan(
      'jarvis.whatsapp.turn',
      SpanKind.CONSUMER,
      { stage: 'jarvis.provider', worker_role: 'whatsapp-worker' },
      () => processClaimedInner(ref),
      parent,
    );
  };

  return Object.freeze({
    processClaimed,
    async processOne(selection: QuickFurnoWhatsAppTurnClaimSelection = {}) {
      const ref = await config.queue.claimNext(selection);
      return ref === null ? 'idle' : processClaimed(ref);
    },
  });
}
