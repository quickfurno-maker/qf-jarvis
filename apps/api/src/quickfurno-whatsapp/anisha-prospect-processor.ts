import { hasAnishaLeadDeliveryTiming } from '@qf-jarvis/quickfurno-gateway/anisha-lead-policy';
import type { AnishaV2Serving } from '../anisha-release/conversation-v2-serving.js';
import {
  anishaProspectTurnKey,
  supportStableId,
  type AnishaProspectCore,
} from './vendor-support-core.js';
import type {
  ProspectTurnBinding,
  ProspectResponse,
  NoReplyCode,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import type { SupportTurnOutcome } from './vendor-support-processor.js';

type Material = Extract<ProspectResponse<'material'>, { outcome: 'OK' }>;
type Result = Extract<ProspectResponse<'result'>, { outcome: 'COMMITTED' }>['result'];
function refusal(material: Material): NoReplyCode | null {
  const a = material.authority;
  if (a.humanTakeover || a.conversationState === 'HUMAN') return 'HUMAN_TAKEOVER';
  if (a.aiPaused || a.conversationState === 'PAUSED') return 'AI_PAUSED';
  if (a.subjectStatus !== 'clear') return 'SUBJECT_BLOCKED';
  if (!a.prospectEligible) return 'VENDOR_INELIGIBLE';
  if (!a.channelDeliveryEligible) return 'DELIVERY_INELIGIBLE';
  if (!a.jarvisAllowed || a.conversationState !== 'OPEN') return 'CHANNEL_DISABLED';
  if (a.dataClass !== 'HOSTED_ALLOWED') return 'DATA_CLASS_REFUSED';
  return null;
}
/** Queued canary only. A declined/mismatched prospect never falls through to
 * generic specialist routing (Aarohi) or the old synchronous handover lane.
 * Core owns the durable idempotent slot and rechecks authority at commit. */
export function createAnishaProspectProcessor(config: {
  core: AnishaProspectCore;
  serving: AnishaV2Serving;
  clock: () => number;
}) {
  return Object.freeze({
    async process(binding: ProspectTurnBinding, receivedAt: string): Promise<SupportTurnOutcome> {
      const received = Date.parse(receivedAt),
        now = config.clock();
      if (!Number.isFinite(received) || received > now + 1000) return 'failed-indeterminate';
      const deadline = received + 20000;
      const key = anishaProspectTurnKey(binding);
      const reconcile = async () =>
        config.core.call('result', binding, config.clock() + 2500, { idempotencyKey: key });
      const complete = (result: Result): SupportTurnOutcome => {
        if (result.idempotencyKey !== key || result.resultingRevision < binding.expectedRevision)
          return 'failed-indeterminate';
        return result.delivery.kind === 'QUEUED' ? 'completed-queued' : 'completed-no-reply';
      };
      let prior: Awaited<ReturnType<typeof reconcile>>;
      try {
        prior = await reconcile();
      } catch {
        return 'retryable';
      }
      if (prior.outcome === 'COMMITTED') return complete(prior.result);
      if (prior.outcome === 'ERROR' || prior.idempotencyKey !== key || prior.outcome === 'REJECTED')
        return 'failed-indeterminate';
      if (prior.outcome === 'PENDING') return 'retryable';
      if (config.clock() >= deadline - 3500) return 'failed-indeterminate';
      let material: Material;
      try {
        const result = await config.core.call('material', binding, deadline - 3500);
        if (
          result.outcome !== 'OK' ||
          result.revision !== binding.expectedRevision ||
          result.inbound.receivedAt !== receivedAt
        )
          return 'failed-indeterminate';
        material = result;
      } catch {
        return 'retryable';
      }
      const subject = material.anishaV2.binding.subject;
      if (subject.kind !== 'PROSPECT') return 'failed-indeterminate';
      const reason = refusal(material);
      const decision =
        reason === null
          ? await config.serving.plan({
              binding: {
                tenantId: binding.tenantId,
                actor: binding.actor,
                channel: binding.channel,
                subject: { kind: 'PROSPECT', prospectRef: subject.prospectRef },
                conversationId: binding.conversationId,
                inboundMessageId: binding.inboundMessageId,
                expectedRevision: binding.expectedRevision,
              },
              context: material.anishaV2,
              message: material.inbound.normalizedText,
              adEntry: material.inbound.ad_entry === true,
              deadlineMs: deadline,
              commitKey: key,
            })
          : { kind: 'REFUSED' as const };
      if (decision.kind === 'LEGACY') return 'failed-indeterminate';
      const prepared =
        decision.kind === 'V2' &&
        !(decision.reply.kind === 'TEXT' && hasAnishaLeadDeliveryTiming(decision.reply.text))
          ? { actions: decision.actions, reply: decision.reply }
          : {
              actions: [],
              reply: { kind: 'NONE' as const, reasonCode: reason ?? 'INVALID_RESPONSE' },
            };
      if (config.clock() >= deadline - 250) return 'failed-indeterminate';
      try {
        const response = await config.core.call('commit', binding, deadline, {
          prospectRef: subject.prospectRef,
          proposalId: supportStableId(key, 'proposal'),
          idempotencyKey: key,
          ...prepared,
        });
        if (
          response.outcome === 'ERROR' ||
          response.prospectRef !== subject.prospectRef ||
          response.result.actionReceipts.length !== prepared.actions.length ||
          prepared.actions.some(
            (a) =>
              !response.result.actionReceipts.some(
                (r) => r.kind === a.kind && r.actionId === a.actionId,
              ),
          ) ||
          (prepared.reply.kind === 'NONE'
            ? response.result.delivery.kind !== 'NO_REPLY' ||
              response.result.delivery.reasonCode !== prepared.reply.reasonCode
            : response.result.delivery.kind !== 'QUEUED')
        )
          return 'failed-indeterminate';
        return complete(response.result);
      } catch {
        try {
          const after = await reconcile();
          if (after.outcome === 'COMMITTED') return complete(after.result);
        } catch {
          /* no success claim */
        }
        return 'failed-indeterminate';
      }
    },
  });
}
export type AnishaProspectProcessor = ReturnType<typeof createAnishaProspectProcessor>;
