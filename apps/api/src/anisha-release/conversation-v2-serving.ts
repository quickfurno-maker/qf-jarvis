import {
  anishaLeadWaitAnswer,
  hasAnishaLeadDeliveryTiming,
} from '@qf-jarvis/quickfurno-gateway/anisha-lead-policy';
import {
  adEntryLanguage,
  adEntrySignupWelcome,
  anishaV2TurnContextSchema,
  type AnishaV2TurnContext,
  type SupportAction,
  type SupportReply,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import { verifyJourneyProjection } from '@qf-jarvis/core-tools-v1';
import type { AdaptiveComplexitySignals } from '@qf-jarvis/model-intelligence-control';
import { languageForAnisha } from './ai-support.js';
import { anishaPaymentGuidance } from './payment-guidance-v2.js';
import { teamGuidance, type AnishaReplyV2 } from './conversation-v2.js';
import { createAnishaV2Runtime, type AnishaV2RuntimeConfig } from './conversation-v2-runtime.js';
import type { CoreToolsCaller } from '../core-tools-v1-client/caller.js';
import { renderAnishaLivePackAnswer } from '../quickfurno-whatsapp/anisha-core-context.js';
import { supportStableId } from '../quickfurno-whatsapp/vendor-support-core.js';

export type AnishaV2Binding = AnishaV2TurnContext['binding'];
export type AnishaV2ServingDecision =
  | { readonly kind: 'LEGACY' }
  | { readonly kind: 'REFUSED' }
  | { readonly kind: 'V2'; readonly actions: SupportAction[]; readonly reply: SupportReply };
function sameBinding(a: AnishaV2Binding, b: AnishaV2Binding): boolean {
  if (
    a.conversationId !== b.conversationId ||
    a.inboundMessageId !== b.inboundMessageId ||
    a.expectedRevision !== b.expectedRevision
  )
    return false;
  return a.subject.kind === 'VENDOR'
    ? b.subject.kind === 'VENDOR' && a.subject.vendorId === b.subject.vendorId
    : b.subject.kind === 'PROSPECT' && a.subject.prospectRef === b.subject.prospectRef;
}

/** Only called AFTER the authenticated transport, Core authority gate, and result reconciliation.
 * No persisted sender number, model-selected identity, direct send or business mutation.
 * The prospective ingress adapter must apply the same gates before using this shared planner. */
export function createAnishaV2Serving(config: {
  readonly enabled: boolean;
  readonly adEntryWelcomeEnabled?: boolean;
  readonly testNumberAllowlistEnabled: boolean;
  readonly testNumberSha256: readonly string[];
  readonly runtime: AnishaV2RuntimeConfig;
  readonly coreScopeCaller?: CoreToolsCaller;
  readonly clock: () => number;
  readonly signals: (message: string) => AdaptiveComplexitySignals;
}) {
  if (
    config.enabled &&
    (!config.testNumberAllowlistEnabled ||
      config.testNumberSha256.length < 1 ||
      config.testNumberSha256.length > 20 ||
      new Set(config.testNumberSha256).size !== config.testNumberSha256.length ||
      config.testNumberSha256.some((n) => !/^[0-9a-f]{64}$/u.test(n)))
  )
    throw new Error('anisha-v2-allowlist-refused');
  const numbers = new Set(config.testNumberSha256);
  const runtime = createAnishaV2Runtime({ ...config.runtime, enabled: config.enabled });
  return Object.freeze({
    async plan(input: {
      readonly binding: AnishaV2Binding;
      readonly context?: unknown;
      readonly message: string;
      // Derived only from authenticated inbound material by the processor.
      readonly adEntry?: boolean;
      readonly deadlineMs: number;
      readonly commitKey: string;
    }): Promise<AnishaV2ServingDecision> {
      if (!config.enabled || input.context === undefined) return { kind: 'LEGACY' };
      const parsed = anishaV2TurnContextSchema.safeParse(input.context);
      if (!parsed.success || !sameBinding(parsed.data.binding, input.binding))
        return { kind: 'REFUSED' };
      if (!numbers.has(parsed.data.senderNumberSha256)) return { kind: 'LEGACY' };
      const now = config.clock();
      const card = verifyJourneyProjection(
        parsed.data.journey,
        input.binding.expectedRevision,
        now,
      );
      const lane = input.binding.subject.kind;
      if (
        card === null ||
        !card.whatsapp_verified ||
        (lane === 'VENDOR' && card.stage === 'UNREGISTERED') ||
        (lane === 'PROSPECT' &&
          (!['UNREGISTERED', 'DRAFT'].includes(card.stage) ||
            card.credits !== null ||
            card.recent_leads !== null ||
            card.open_claims.length !== 0 ||
            card.open_tickets.length !== 0 ||
            card.purchase_allowed))
      )
        return { kind: 'REFUSED' };
      // Reserve the existing commit window; this planner must never switch to the old handover lane.
      const deadline = input.deadlineMs - 3500;
      if (!Number.isSafeInteger(deadline) || deadline <= now) return { kind: 'REFUSED' };
      if (config.adEntryWelcomeEnabled === true && input.adEntry === true && lane === 'PROSPECT') {
        const welcome = adEntrySignupWelcome(input.message, adEntryLanguage(input.message));
        if (welcome !== null && !hasAnishaLeadDeliveryTiming(welcome.text))
          return {
            kind: 'V2',
            actions: [],
            reply: { kind: 'TEXT', ...welcome, readReceiptIds: [] },
          };
      }
      // Only the admitted registered lane may request payment/invoice team attention.
      // Generic directions never assert this vendor's payment or invoice exists.
      const payment = lane === 'VENDOR' ? anishaPaymentGuidance(input.message) : null;
      if (payment !== null) {
        const actions: SupportAction[] = payment.needsTeam
          ? [
              {
                kind: 'REQUEST_TEAM_GUIDANCE',
                actionId: supportStableId(input.commitKey, 'needs-team-v2'),
                reason: 'UNRESOLVED',
                note: 'Team guidance required.',
              },
            ]
          : [];
        return {
          kind: 'V2',
          actions,
          reply: { kind: 'TEXT', text: payment.text, citations: [], readReceiptIds: [] },
        };
      }
      const wait = anishaLeadWaitAnswer(input.message);
      if (wait !== null)
        return {
          kind: 'V2',
          actions: [],
          reply: { kind: 'TEXT', text: wait.text, citations: wait.citations, readReceiptIds: [] },
        };
      // Public, exact prices may be shown at any verified journey stage.
      // This deterministic path never relaxes the model reply validator.
      const pricing = renderAnishaLivePackAnswer({
        packs: card.packs,
        message: input.message,
      });
      if (pricing !== null) {
        if (hasAnishaLeadDeliveryTiming(pricing.text)) return { kind: 'REFUSED' };
        const actions: SupportAction[] = pricing.needsTeam
          ? [
              {
                kind: 'REQUEST_TEAM_GUIDANCE',
                actionId: supportStableId(input.commitKey, 'needs-team-v2'),
                reason: 'UNRESOLVED',
                note: 'Team guidance required.',
              },
            ]
          : [];
        return {
          kind: 'V2',
          actions,
          reply: { kind: 'TEXT', text: pricing.text, citations: [], readReceiptIds: [] },
        };
      }
      let answer: AnishaReplyV2 | null = null;
      const scope =
        config.runtime.toolLoopFlags === undefined
          ? undefined
          : config.coreScopeCaller?.forAnishaLoop?.({
              verifiedBinding: parsed.data.binding,
              verifiedNumber: card.whatsapp_verified,
              eligibleAssignments: parsed.data.eligibleAssignments,
              deadlineMs: Math.min(deadline, config.clock() + 8000),
            });
      try {
        answer = await runtime.run({
          lane,
          revision: input.binding.expectedRevision,
          journey: card,
          message: input.message,
          deadlineMs: deadline,
          signals: config.signals(input.message),
          ...(scope === undefined ? {} : { coreScope: scope }),
        });
      } catch {
        /* no legacy escalation on an admitted V2 turn */
      } finally {
        scope?.close();
      }
      if (config.clock() >= deadline) return { kind: 'REFUSED' };
      const safe = answer ?? teamGuidance(languageForAnisha(input.message));
      // WO-2C will attach tool execution; until then do not claim any tool has run.
      const final =
        safe.tool_requests.length === 0 && !hasAnishaLeadDeliveryTiming(safe.reply)
          ? safe
          : teamGuidance(safe.language);
      const actions: SupportAction[] = final.needs_team
        ? [
            {
              kind: 'REQUEST_TEAM_GUIDANCE',
              actionId: supportStableId(input.commitKey, 'needs-team-v2'),
              reason: 'UNRESOLVED',
              note: 'Team guidance required.',
            },
          ]
        : [];
      return {
        kind: 'V2',
        actions,
        reply: { kind: 'TEXT', text: final.reply, citations: [], readReceiptIds: [] },
      };
    },
  });
}
export type AnishaV2Serving = ReturnType<typeof createAnishaV2Serving>;
