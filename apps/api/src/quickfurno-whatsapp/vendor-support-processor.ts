import {
  anishaLeadWaitAnswer,
  hasAnishaLeadDeliveryTiming,
} from '@qf-jarvis/quickfurno-gateway/anisha-lead-policy';
import {
  ANISHA_WORK_PHOTO_REMINDER_POLICY,
  ANISHA_WORK_PHOTO_TIP,
  NO_REPLY_CODES,
  bindingSchema,
  workPhotoReminderContextSchema,
  type SUPPORT_TOPICS,
  type NoReplyCode,
  type SupportAction,
  type SupportMaterial,
  type SupportRead,
  type SupportReply,
  type TurnBinding,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import {
  closedCoreNoReply,
  supportStableId,
  vendorSupportTurnKey,
  type VendorSupportCore,
} from './vendor-support-core.js';

import {
  selectCoreFact,
  safeCoreToolsReply,
  type CoreToolsCaller,
  type CoreToolsSelector,
} from '../core-tools-v1-client/caller.js';
import { vendorPolicyKeys, vendorPolicyNotice } from './vendor-support-owner-policy.js';
import { launchGuidanceAnswer } from './vendor-support-launch-guidance.js';
import { planRegisteredWhatsAppReadOnly } from './vendor-support-readonly.js';
import {
  anishaSupportSelection,
  anishaReadQuestion,
  groundedKnowledgeReply,
  requiresAnishaHandover,
  repeatedUnresolvedAnisha,
  languageForAnisha,
  ANISHA_SUPPORT_MAX_REPLY,
  type AnishaSupportModel,
  type AnishaKnowledgeChunk,
} from '../anisha-release/ai-support.js';

import type { AnishaV2Serving } from '../anisha-release/conversation-v2-serving.js';

type Topic = (typeof SUPPORT_TOPICS)[number];
type TicketAction = Extract<SupportAction, { kind: 'OPEN_SUPPORT_TICKET' }>;
interface ApprovedAnswer {
  readonly text: string;
  readonly citations: readonly string[];
}
/** Must serve only verified VENDOR/VENDOR_RESPONSE records for this exact sealed revision.
 * A miss or uncertain relevance is null, not an ungrounded model answer.
 */
export interface ExactApprovedFaq extends ApprovedAnswer {
  readonly ticketTopic?: Topic;
}
export interface VendorSupportKnowledge {
  answer(material: SupportMaterial, signal: AbortSignal): Promise<ApprovedAnswer | null>;
  lookupExactFaq?(material: SupportMaterial, signal: AbortSignal): Promise<ExactApprovedFaq | null>;
}
export interface SupportTurnRef {
  readonly binding: TurnBinding;
  readonly deadlineAt: string;
}
export interface SupportNoReplyDiagnostic {
  readonly actor: 'ANISHA';
  readonly channel: TurnBinding['channel'];
  readonly reasonCode: NoReplyCode;
}
export type SupportTurnOutcome =
  'completed-queued' | 'completed-no-reply' | 'failed-indeterminate' | 'retryable';
export interface SupportProcessorConfig {
  readonly core: VendorSupportCore;
  readonly coreSelection?: Readonly<{ caller: CoreToolsCaller; select: CoreToolsSelector }>;
  readonly clock: () => number;
  readonly knowledge?: VendorSupportKnowledge;
  readonly anishaV2?: AnishaV2Serving;
  readonly photoReminderEnabled?: boolean;
  readonly launchGuidance?: 'OWNER_20261209';
  /** Production composition always sets this: dashboard legacy routing stays separate. */
  readonly registeredWhatsAppReadOnly?: true;
  readonly aiAssisted?: {
    readonly choose: AnishaSupportModel;
    readonly readKnowledge: () => Promise<readonly AnishaKnowledgeChunk[] | null>;
  };
  readonly onCompletedNoReply?: (diagnostic: SupportNoReplyDiagnostic) => void;
}
function report(config: SupportProcessorConfig, binding: TurnBinding, reason: NoReplyCode): void {
  if (!NO_REPLY_CODES.includes(reason)) return;
  try {
    config.onCompletedNoReply?.({ actor: 'ANISHA', channel: binding.channel, reasonCode: reason });
  } catch {
    /* powerless */
  }
}
export function authorityRefusal(material: SupportMaterial): NoReplyCode | null {
  const a = material.authority;
  if (a.humanTakeover || a.conversationState === 'HUMAN') return 'HUMAN_TAKEOVER';
  if (a.aiPaused || a.conversationState === 'PAUSED') return 'AI_PAUSED';
  if (a.subjectStatus !== 'clear') return 'SUBJECT_BLOCKED';
  if (!a.vendorEligible) return 'VENDOR_INELIGIBLE';
  if (!a.channelDeliveryEligible) return 'DELIVERY_INELIGIBLE';
  if (!a.jarvisAllowed || a.conversationState !== 'OPEN') return 'CHANNEL_DISABLED';
  if (a.dataClass !== 'HOSTED_ALLOWED') return 'DATA_CLASS_REFUSED';
  return null;
}
const topicSignals: readonly [Topic, RegExp][] = [
  [
    'PAYMENT_CREDITS',
    /\b(?:pay(?:ment|ments|ing|id)?|paid|credit(?:s)?|refund(?:s|ed)?|recharge|wallet|balance|money|package|pack|paisa|paise|rupay[ae]?)\b|पेमेंट|क्रेडिट|रिफंड|पैसे|पैसा|रिचार्ज|बैलेंस/iu,
  ],
  [
    'BAD_LEAD',
    /\b(?:lead(?:s)?|assignment(?:s)?|fake|wrong number|not responding|bad lead|bekar lead|farzi)\b|लीड|गलत नंबर|फर्जी/iu,
  ],
  [
    'PROFILE_VERIFICATION',
    /\b(?:profile|verify|verification|verified|kyc|aadhaar|aadhar|document(?:s)?|approval|approved|registration|register|pending|location verification)\b|प्रोफाइल|वेरिफिकेशन|आधार|दस्तावेज|रजिस्ट्रेशन/iu,
  ],
  [
    'TECHNICAL_PROBLEM',
    /\b(?:error|bug|technical|not working|login|crash|loading|otp|password|dashboard|app|website)\b|लॉगिन|तकनीकी|ओटीपी|पासवर्ड/iu,
  ],
];
const complaint =
  /\b(?:complaint|complain|unhappy|fraud|scam|cheat(?:ed)?|issue|problem|angry|unfair|help me|shikayat)\b|शिकायत|परेशानी|धोखा/iu;
const human =
  /\b(?:human|real person|staff|agent|manager|talk to someone|call me|insaan|aadmi)\b|इंसान|व्यक्ति|स्टाफ/iu;
function topicFor(text: string): Topic | null {
  return (
    topicSignals.find(([, re]) => re.test(text))?.[0] ?? (complaint.test(text) ? 'OTHER' : null)
  );
}
const topicDescription: Readonly<Record<Topic, string>> = {
  PAYMENT_CREDITS: 'payments or credits',
  BAD_LEAD: 'a lead assignment',
  PROFILE_VERIFICATION: 'profile or verification',
  TECHNICAL_PROBLEM: 'a technical problem',
  OTHER: 'a support question',
};
function vendorReadableSummary(topic: Topic, text: string): string {
  // This is displayed to the vendor, not an internal agent note. Redact likely contact/credential
  // strings. Never include history, raw Core data, prompt, or account identifiers from another party.
  const rules = vendorPolicyKeys(text);
  const notice = vendorPolicyNotice(text);
  // Do not echo a message containing credentials, even if the vendor typed them voluntarily.
  const safe = (rules.includes('NO_SECRETS') || hasAnishaLeadDeliveryTiming(text) ? '' : text)
    .replace(/\b(?:https?:\/\/|www\.)\S+/giu, '[link removed]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, '[email removed]')
    .replace(
      /\b(?:password|passcode|otp|token|secret|api.?key)\s*[:=]?\s*\S+/giu,
      '[credential removed]',
    )
    .replace(/(?:\+?\d[\d .()-]{7,}\d)/gu, '[number removed]')
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, Math.max(0, 850 - notice.length));
  const prefix = 'You asked for help with ' + topicDescription[topic] + '.';
  return [prefix, notice, safe ? 'Your message (redacted): ' + safe : '']
    .filter(Boolean)
    .join(' ')
    .slice(0, 1000);
}
function exactLinkedRecord(text: string, read: SupportRead | null): TicketAction['link'] {
  if (read === null) return undefined;
  if (read.data.readType === 'READ_RECENT_LEADS') {
    const found = read.data.items.filter((item) =>
      text.toLowerCase().includes(item.assignmentId.toLowerCase()),
    );
    return found.length === 1 && found[0] !== undefined
      ? { kind: 'LEAD', id: found[0].assignmentId }
      : undefined;
  }
  if (read.data.readType === 'READ_RECENT_PAYMENTS') {
    const found = read.data.items.filter((item) =>
      text.toLowerCase().includes(item.orderId.toLowerCase()),
    );
    return found.length === 1 && found[0] !== undefined
      ? { kind: 'PAYMENT', id: found[0].orderId }
      : undefined;
  }
  return undefined;
}
/** The existing v1 ticket/receipt path; no raw message, external write or money decision. */
function aiHandover(text: string, key: string): { actions: SupportAction[]; reply: SupportReply } {
  const topic = topicFor(text) ?? 'OTHER';
  return {
    actions: [
      {
        kind: 'OPEN_SUPPORT_TICKET',
        actionId: supportStableId(key, 'ticket'),
        topic,
        summary:
          'You asked for help with ' +
          topicDescription[topic] +
          '. The owner can review this request.',
      },
      {
        kind: 'HANDOVER_TO_HUMAN',
        actionId: supportStableId(key, 'handover'),
        reason: 'UNRESOLVED',
      },
    ],
    reply: { kind: 'SUPPORT_TICKET_RECEIPT' },
  };
}
async function planAiAssisted(
  config: SupportProcessorConfig,
  material: SupportMaterial,
  binding: TurnBinding,
  deadline: number,
  key: string,
): Promise<{ actions: SupportAction[]; reply: SupportReply } | null> {
  const ai = config.aiAssisted;
  if (ai === undefined) return null;
  const text = material.inbound.normalizedText;
  // Explicit escalation only after the existing authority gate, no call or read.
  if (requiresAnishaHandover(text) || repeatedUnresolvedAnisha(material))
    return aiHandover(text, key);
  try {
    if (deadline - config.clock() < 7000) return null;
    const chunks = await ai.readKnowledge();
    if (chunks === null) return null;
    const remaining = Math.min(8000, deadline - config.clock() - 6000);
    if (remaining < 100) return null;
    const chosen = anishaSupportSelection.safeParse(await ai.choose(text, remaining));
    if (
      !chosen.success ||
      chosen.data.language !== languageForAnisha(text) ||
      config.clock() >= deadline - 6000
    )
      return null;
    if (chosen.data.choice === 'HANDOVER') return aiHandover(text, key);
    const question = anishaReadQuestion(chosen.data);
    if (question !== undefined) {
      // Only a fixed question token may reach the existing own-vendor renderer.
      // The model never supplies an identity, cursor, record value or action.
      const result = await planRegisteredWhatsAppReadOnly({
        core: config.core,
        material: { ...material, inbound: { ...material.inbound, normalizedText: question } },
        binding,
        deadline,
        key,
        clock: config.clock,
      });
      if (
        result.actions.length !== 0 ||
        result.reply.kind !== 'TEXT' ||
        result.reply.readReceiptIds.length !== 1 ||
        result.reply.text.length > ANISHA_SUPPORT_MAX_REPLY
      )
        return null;
      return result;
    }
    const reply = groundedKnowledgeReply(chunks, chosen.data);
    return reply === null ? aiHandover(text, key) : { actions: [], reply };
  } catch {
    return null;
  }
}

async function plan(
  config: SupportProcessorConfig,
  material: SupportMaterial,
  binding: TurnBinding,
  deadline: number,
  key: string,
): Promise<{ actions: SupportAction[]; reply: SupportReply }> {
  if (binding.channel === 'WHATSAPP' && config.anishaV2 !== undefined) {
    const decision = await config.anishaV2.plan({
      binding: {
        tenantId: binding.tenantId,
        actor: binding.actor,
        subject: { kind: 'VENDOR', vendorId: binding.vendorId },
        channel: binding.channel,
        conversationId: binding.conversationId,
        inboundMessageId: binding.inboundMessageId,
        expectedRevision: binding.expectedRevision,
      },
      context: material.anishaV2,
      message: material.inbound.normalizedText,
      deadlineMs: deadline,
      commitKey: key,
    });
    if (decision.kind === 'V2') return { actions: decision.actions, reply: decision.reply };
    if (decision.kind === 'REFUSED')
      return { actions: [], reply: { kind: 'NONE', reasonCode: 'INVALID_RESPONSE' } };
  }
  if (binding.channel === 'WHATSAPP' && config.launchGuidance === 'OWNER_20261209') {
    const wait = anishaLeadWaitAnswer(material.inbound.normalizedText);
    if (wait !== null)
      return {
        actions: [],
        reply: { kind: 'TEXT', text: wait.text, citations: wait.citations, readReceiptIds: [] },
      };
  }
  const scoped = config.coreSelection;
  if (scoped !== undefined) {
    const result = await selectCoreFact(
      scoped.caller.forVendorTurn(binding),
      scoped.select,
      'ANISHA',
      material.inbound.normalizedText,
      deadline - 2500,
    );
    if (result !== undefined) {
      // A pending proposal is not a ticket receipt. Use the existing delivery slot with no actions.
      // Never fall through to the legacy ticket commit after a refused new-channel attempt.
      return {
        actions: [],
        reply: {
          kind: 'TEXT',
          text: safeCoreToolsReply(result),
          citations: [],
          readReceiptIds: [],
        },
      };
    }
  }
  if (binding.channel === 'WHATSAPP' && config.registeredWhatsAppReadOnly === true) {
    if (config.aiAssisted !== undefined) {
      const assisted = await planAiAssisted(config, material, binding, deadline, key);
      if (assisted !== null) return assisted;
    }
    return planRegisteredWhatsAppReadOnly({
      core: config.core,
      material,
      binding,
      deadline,
      key,
      clock: config.clock,
    });
  }
  const text = material.inbound.normalizedText;
  const rules = vendorPolicyKeys(text);
  let selectedTopic: Topic | null = rules.includes('BAD_LEAD')
    ? 'BAD_LEAD'
    : rules.includes('NO_REFUNDS') || rules.includes('NO_PAUSE') || rules.includes('NO_EXPIRY')
      ? 'PAYMENT_CREDITS'
      : rules.includes('NO_SECRETS')
        ? 'TECHNICAL_PROBLEM'
        : topicFor(text);
  const asksHuman = human.test(text);
  // Explicit launch opt-in: exact public guidance; not a new sealed corpus.
  if (config.launchGuidance === 'OWNER_20261209' && !asksHuman) {
    const guidance = launchGuidanceAnswer(text);
    if (guidance !== null)
      return {
        actions: [],
        reply: {
          kind: 'TEXT',
          text: guidance.text,
          citations: [...guidance.citations],
          readReceiptIds: [],
        },
      };
  }
  // An exact approved informational FAQ is not a request for an account or payment action.
  // The local sealed lookup classifies the four approved dispute questions as tickets instead.
  // No fuzzy match, model call, or financial operation is added by this branch.
  if (
    !asksHuman &&
    !complaint.test(text) &&
    !rules.includes('NO_SECRETS') &&
    config.knowledge?.lookupExactFaq !== undefined
  ) {
    const remaining = deadline - config.clock() - 3500;
    if (remaining > 0) {
      try {
        const match = await config.knowledge.lookupExactFaq(
          material,
          AbortSignal.timeout(remaining),
        );
        if (match !== null) {
          if (match.ticketTopic !== undefined) selectedTopic = match.ticketTopic;
          else if (
            match.text.trim().length > 0 &&
            match.text.length <= 3072 &&
            match.citations.length === 1
          ) {
            return {
              actions: [],
              reply: {
                kind: 'TEXT',
                text: match.text,
                citations: [...match.citations],
                readReceiptIds: [],
              },
            };
          }
        }
      } catch {
        /* Unverified knowledge remains a ticket. */
      }
    }
  }
  // An unambiguous informational lookup uses a fresh, signed vendor-specific Core receipt.
  if (
    !asksHuman &&
    rules.length === 0 &&
    !complaint.test(text) &&
    /^(?:please )?(?:(?:show|list|view|check)(?: me)? (?:my )?(?:recent|latest|assigned) leads|(?:my )?(?:recent|latest|assigned) leads)[.!?]?$/iu.test(
      text.trim(),
    )
  ) {
    try {
      const read = await config.core.read(binding, deadline - 3500, 'READ_RECENT_LEADS');
      if (read.data.readType === 'READ_RECENT_LEADS') {
        const lines = read.data.items
          .slice(0, 10)
          .map((item) =>
            [
              item.service,
              item.area,
              item.assignedAt.slice(0, 10),
              item.vendorStage,
              item.reported ? 'reported' : undefined,
            ]
              .filter((v) => v !== null && v !== undefined)
              .join(' | '),
          );
        const answer =
          lines.length === 0
            ? 'No recent lead assignments were returned by QuickFurno.'
            : 'Your recent lead assignments:\n' + lines.join('\n');
        if (answer.length <= 3072)
          return {
            actions: [],
            reply: {
              kind: 'TEXT',
              text: answer,
              citations: [],
              readReceiptIds: [read.readReceiptId],
            },
          };
      }
    } catch {
      /* No unsupported claim; continue to support ticket. */
    }
  }
  if (
    selectedTopic === null &&
    rules.length === 0 &&
    !asksHuman &&
    config.knowledge !== undefined &&
    config.knowledge.lookupExactFaq === undefined
  ) {
    const remaining = deadline - config.clock() - 3500;
    if (remaining > 0) {
      let answer: ApprovedAnswer | null = null;
      try {
        answer = await config.knowledge.answer(material, AbortSignal.timeout(remaining));
      } catch {
        /* no unverified answer */
      }
      if (
        answer !== null &&
        answer.text.trim().length > 0 &&
        answer.text.length <= 3072 &&
        answer.citations.length > 0 &&
        answer.citations.length <= 8
      ) {
        return {
          actions: [],
          reply: {
            kind: 'TEXT',
            text: answer.text,
            citations: [...answer.citations],
            readReceiptIds: [],
          },
        };
      }
    }
  }
  // Money, leads, verification, complaints and uncertainty take the ticket path, never model speculation.
  const topic = selectedTopic ?? 'OTHER';
  let read: SupportRead | null = null;
  const linkCandidate = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu.test(text);
  const readDeadline = deadline - 3500;
  if (!rules.includes('NO_SECRETS') && config.clock() < readDeadline) {
    try {
      if (topic === 'BAD_LEAD' && linkCandidate)
        read = await config.core.read(binding, readDeadline, 'READ_RECENT_LEADS', { limit: 25 });
      else if (topic === 'PAYMENT_CREDITS' && linkCandidate)
        read = await config.core.read(binding, readDeadline, 'READ_RECENT_PAYMENTS', { limit: 25 });
      else if (
        topic === 'PAYMENT_CREDITS' &&
        /\b(?:credit|credits|balance|wallet)\b|क्रेडिट|बैलेंस/iu.test(text)
      )
        read = await config.core.read(binding, readDeadline, 'READ_VENDOR_CREDITS');
    } catch {
      /* ticket without unverified link or facts */
    }
  }
  const link = exactLinkedRecord(text, read);
  const balanceNotice =
    read?.data.readType === 'READ_VENDOR_CREDITS'
      ? ' QuickFurno reports ' +
        String(read.data.balance) +
        ' available credits as of ' +
        read.observedAt +
        '.'
      : '';
  // Launch summaries do not copy raw vendor text into the ticket.
  const summary =
    config.launchGuidance === 'OWNER_20261209'
      ? [
          'You asked for help with ' + topicDescription[topic] + '.',
          vendorPolicyNotice(text),
          rules.includes('NO_SECRETS') &&
          /\b(?:otp|one[- ]time code|verification code|login code)\b|\u0913\u091f\u0940\u092a\u0940/u.test(
            text.toLowerCase(),
          ) &&
          /\b(?:not|missing|nahi|nahin|nhi)\b|\u0928\u0939\u0940\u0902/u.test(text.toLowerCase())
            ? 'Check the WhatsApp number you entered and retry from the sign-up or login screen. Do not share the code.'
            : '',
          'The owner can review this request.',
        ]
          .filter(Boolean)
          .join(' ')
      : vendorReadableSummary(topic, text);
  const actions: SupportAction[] = [
    {
      kind: 'OPEN_SUPPORT_TICKET',
      actionId: supportStableId(key, 'ticket'),
      topic,
      summary: summary.slice(0, 1000 - balanceNotice.length) + balanceNotice,
      ...(link === undefined ? {} : { link }),
    },
  ];
  if (asksHuman || config.launchGuidance === 'OWNER_20261209')
    actions.push({
      kind: 'HANDOVER_TO_HUMAN',
      actionId: supportStableId(key, 'handover'),
      reason: asksHuman ? 'VENDOR_REQUEST' : 'UNRESOLVED',
    });
  return { actions, reply: { kind: 'SUPPORT_TICKET_RECEIPT' } };
}
const PHOTO_REMINDER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
const PHOTO_CONTEXT_MAX_AGE_MS = 30_000;
const stopContact =
  /\b(?:stop|unsubscribe|opt[- ]?out|do not (?:contact|message|remind|send)|don't (?:contact|message|remind|send)|no (?:more )?(?:messages|reminders)|mat bhej(?:o|na|iye)|band (?:kar|karo|karein)|nahi chahiye|nahin chahiye)\b|मत भेज|बंद कर|नहीं चाहिए/iu;

/** Deterministic post-plan decoration only. Core rechecks the signed facts in
 * the same commit that queues the ordinary reply and reserves the cooldown. */
function withWorkPhotoReminder(
  prepared: { actions: SupportAction[]; reply: SupportReply },
  material: SupportMaterial,
  binding: TurnBinding,
  now: number,
): { actions: SupportAction[]; reply: SupportReply } {
  const { reply } = prepared;
  if (
    binding.channel !== 'WHATSAPP' ||
    Object.keys(bindingSchema.shape).some(
      (field) => material[field as keyof TurnBinding] !== binding[field as keyof TurnBinding],
    ) ||
    material.revision !== binding.expectedRevision ||
    authorityRefusal(material) !== null ||
    reply.kind !== 'TEXT' ||
    prepared.actions.length !== 0 ||
    reply.workPhotoReminder !== undefined ||
    reply.text.trim().length === 0 ||
    !Number.isFinite(now)
  )
    return prepared;

  const message = material.inbound.normalizedText;
  if (
    requiresAnishaHandover(message) ||
    stopContact.test(message) ||
    human.test(message) ||
    complaint.test(message) ||
    hasAnishaLeadDeliveryTiming(reply.text) ||
    /\b(?:team (?:for review|will guide|needs to check)|could not verify|cannot verify)\b/iu.test(
      reply.text,
    )
  )
    return prepared;

  const parsed = workPhotoReminderContextSchema.safeParse(material.workPhotoReminder);
  if (!parsed.success) return prepared;
  const facts = parsed.data;
  const observed = Date.parse(facts.observedAt);
  const received = Date.parse(material.inbound.receivedAt);
  const expires =
    facts.serviceWindowExpiresAt === null ? NaN : Date.parse(facts.serviceWindowExpiresAt);
  const last = facts.lastReminderAt === null ? null : Date.parse(facts.lastReminderAt);
  if (
    facts.approvalStatus !== 'APPROVED' ||
    facts.workPhotoCount >= 3 ||
    facts.pendingReservation ||
    !Number.isFinite(received) ||
    received > now + 1000 ||
    observed < received ||
    observed > now + 1000 ||
    now - observed > PHOTO_CONTEXT_MAX_AGE_MS ||
    !Number.isFinite(expires) ||
    expires <= now + 250 ||
    expires > received + SERVICE_WINDOW_MS ||
    (last !== null &&
      (!Number.isFinite(last) || last > observed || now - last < PHOTO_REMINDER_COOLDOWN_MS))
  )
    return prepared;

  const language = languageForAnisha(message);
  if (language === 'HI') return prepared;
  const tip = ANISHA_WORK_PHOTO_TIP[language];
  if (Object.values(ANISHA_WORK_PHOTO_TIP).some((copy) => reply.text.includes(copy)))
    return prepared;
  const text = reply.text + '\n' + tip;
  if (text.length > ANISHA_SUPPORT_MAX_REPLY) return prepared;
  return {
    actions: [],
    reply: {
      ...reply,
      text,
      workPhotoReminder: { policy: ANISHA_WORK_PHOTO_REMINDER_POLICY, language },
    },
  };
}

export function createVendorSupportProcessor(config: SupportProcessorConfig) {
  return Object.freeze({
    async process(
      ref: SupportTurnRef,
      observe?: (diagnostic: SupportNoReplyDiagnostic) => void,
    ): Promise<SupportTurnOutcome> {
      const { binding } = ref;
      const deadline = Date.parse(ref.deadlineAt);
      const key = vendorSupportTurnKey(binding);
      // First reconcile Core's durable slot on every claim, including crash recovery. A PENDING
      // result never causes another inference or action proposal.
      let previous: Awaited<ReturnType<VendorSupportCore['result']>>;
      try {
        previous = await config.core.result(binding, config.clock() + 2500, key);
      } catch {
        return 'retryable';
      }
      const complete = (
        delivery: Awaited<ReturnType<VendorSupportCore['commit']>>['delivery'],
      ): SupportTurnOutcome => {
        if (delivery.kind === 'NO_REPLY') {
          report(config, binding, delivery.reasonCode);
          try {
            observe?.({
              actor: 'ANISHA',
              channel: binding.channel,
              reasonCode: delivery.reasonCode,
            });
          } catch {
            /* diagnostics are non-authoritative */
          }
          return 'completed-no-reply';
        }
        return 'completed-queued';
      };
      if (previous.outcome === 'COMMITTED') return complete(previous.result.delivery);
      if (previous.outcome === 'PENDING') return 'retryable';
      if (previous.outcome === 'REJECTED') return 'failed-indeterminate';
      let prepared: { actions: SupportAction[]; reply: SupportReply };
      if (!Number.isFinite(deadline) || config.clock() >= deadline - 2500) {
        prepared = { actions: [], reply: { kind: 'NONE', reasonCode: 'DEADLINE_EXCEEDED' } };
      } else {
        try {
          const material = await config.core.material(binding, deadline - 2500);
          const refused = authorityRefusal(material);
          prepared =
            refused === null
              ? await plan(config, material, binding, deadline, key)
              : { actions: [], reply: { kind: 'NONE', reasonCode: refused } };
          if (refused === null && config.photoReminderEnabled === true)
            prepared = withWorkPhotoReminder(prepared, material, binding, config.clock());
        } catch (error) {
          prepared = { actions: [], reply: { kind: 'NONE', reasonCode: closedCoreNoReply(error) } };
        }
      }
      if (
        (prepared.reply.kind === 'TEXT' && hasAnishaLeadDeliveryTiming(prepared.reply.text)) ||
        prepared.actions.some(
          (action) =>
            action.kind === 'OPEN_SUPPORT_TICKET' && hasAnishaLeadDeliveryTiming(action.summary),
        )
      ) {
        prepared = { actions: [], reply: { kind: 'NONE', reasonCode: 'INVALID_RESPONSE' } };
      }
      if (config.clock() >= deadline - 250 && prepared.reply.kind !== 'NONE') {
        prepared = { actions: [], reply: { kind: 'NONE', reasonCode: 'DEADLINE_EXCEEDED' } };
      }
      const proposal = {
        proposalId: supportStableId(key, 'proposal'),
        idempotencyKey: key,
        ...prepared,
      };
      const commitDeadline = prepared.reply.kind === 'NONE' ? config.clock() + 2500 : deadline;
      try {
        return complete((await config.core.commit(binding, commitDeadline, proposal)).delivery);
      } catch {
        // A commit might have succeeded despite the lost/invalid response. Do not regenerate or
        // resubmit different content. Reconcile once; the scheduler can explicitly fail unresolved.
        try {
          const resolved = await config.core.result(binding, config.clock() + 2500, key);
          if (resolved.outcome === 'COMMITTED') return complete(resolved.result.delivery);
        } catch {
          /* no success claim */
        }
        return 'failed-indeterminate';
      }
    },
  });
}
