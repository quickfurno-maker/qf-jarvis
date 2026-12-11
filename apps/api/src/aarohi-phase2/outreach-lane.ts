import { createHash } from 'node:crypto';
import { z } from 'zod';

export const AAROHI_OUTREACH_DEFAULT_ENABLED = false;
export const AAROHI_OUTREACH_ACCOUNT_ALIAS = 'aarohi_outreach';
const ref = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u);
const providerId = z.string().regex(/^[0-9]{6,32}$/u);
const hash = z.string().regex(/^[0-9a-f]{64}$/u);
const utc = z.iso.datetime({ precision: 3 });
const sender = z.strictObject({ wabaId: providerId, phoneNumberId: providerId });
const dedicated = sender.extend({
  accountAlias: z.literal(AAROHI_OUTREACH_ACCOUNT_ALIAS),
  actor: z.literal('AAROHI'),
  registered: z.literal(true),
});
const knowledge = z.strictObject({
  agent: z.literal('AAROHI'),
  revision: z.string().regex(/^knowledge\.quickfurno\.aarohi\.owner\.v[1-9][0-9]*\.[0-9]{8}$/u),
  corpusSha256: hash,
  sealSha256: hash,
  sourceHeadSha: z.string().regex(/^[0-9a-f]{40}$/u),
});
const activeConfig = z
  .strictObject({
    enabled: z.literal(true),
    identity: dedicated,
    anishaIdentity: sender,
    riyaIdentity: sender,
    knowledge,
  })
  .refine(
    (c) =>
      c.identity.wabaId !== c.anishaIdentity.wabaId &&
      c.identity.wabaId !== c.riyaIdentity.wabaId &&
      c.identity.phoneNumberId !== c.anishaIdentity.phoneNumberId &&
      c.identity.phoneNumberId !== c.riyaIdentity.phoneNumberId,
  );
export const aarohiOutreachLaneConfigSchema = z.union([
  z.strictObject({ enabled: z.literal(false).default(false) }),
  activeConfig,
]);
const cap = z.strictObject({
  limit: z.number().int().min(0).max(1000000),
  used: z.number().int().min(0).max(1000000),
});
const template = z.strictObject({
  templateRef: ref,
  approval: z.literal('APPROVED'),
  category: z.literal('MARKETING'),
  language: z.enum(['EN', 'HI', 'HINGLISH']),
  wabaId: providerId,
  phoneNumberId: providerId,
});
export const aarohiOutreachTurnProjectionSchema = z.strictObject({
  schema: z.literal('qfj.aarohi-outreach-turn.v1'),
  tenant: z.literal('quickfurno'),
  actor: z.literal('AAROHI'),
  channel: z.literal('WHATSAPP'),
  prospectRef: ref,
  conversationRef: ref,
  turnRef: ref,
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  observedAt: utc,
  expiresAt: utc,
  sender: dedicated,
  eligibility: z.strictObject({
    prospectRef: ref,
    coreLookupRef: ref,
    status: z.string().regex(/^[A-Z_]{1,40}$/u),
  }),
  consent: z.strictObject({
    status: z.enum(['OPTED_IN', 'NOT_OPTED_IN', 'REVOKED', 'UNKNOWN']),
    consentRef: ref.nullable(),
  }),
  suppressed: z.boolean(),
  manualTakeover: z.boolean(),
  coreAuthorized: z.boolean(),
  firstContact: z.boolean(),
  customerWindowOpen: z.boolean(),
  frequency: z.strictObject({ allowed: z.boolean(), daily: cap, rolling: cap }),
  intent: z.enum(['FIRST_CONTACT', 'FOLLOWUP', 'INTERESTED', 'STOP']),
  inboundText: z.string().min(1).max(600).nullable(),
  template: template.nullable(),
});
export type AarohiOutreachTurnProjection = z.infer<typeof aarohiOutreachTurnProjectionSchema>;
type Refusal =
  | 'OFF'
  | 'INVALID'
  | 'IDENTITY'
  | 'STALE'
  | 'KNOWLEDGE'
  | 'SUPPRESSED'
  | 'INELIGIBLE'
  | 'CONSENT'
  | 'TAKEOVER'
  | 'CORE_NOT_AUTHORIZED'
  | 'OUTSIDE_WINDOW'
  | 'FREQUENCY_CAP'
  | 'TEMPLATE'
  | 'TURN_KIND'
  | 'CUSTOMER_WINDOW';
interface BoundProposal {
  readonly actor: 'AAROHI';
  readonly accountAlias: typeof AAROHI_OUTREACH_ACCOUNT_ALIAS;
  readonly conversationRef: string;
  readonly turnRef: string;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}
export type AarohiOutreachPlan =
  | { readonly outcome: 'REFUSED'; readonly reason: Refusal }
  | (BoundProposal & {
      readonly outcome: 'PROPOSAL';
      readonly kind: 'RECORD_OPTOUT' | 'REQUEST_REGISTRATION_HANDOFF';
    })
  | (BoundProposal & {
      readonly outcome: 'PROPOSAL';
      readonly kind: 'REQUEST_MARKETING_TEMPLATE';
      readonly templateRef: string;
      readonly language: 'EN' | 'HI' | 'HINGLISH';
    })
  | (BoundProposal & {
      readonly outcome: 'PROPOSAL';
      readonly kind: 'REQUEST_SEALED_REPLY';
      readonly route: 'EXISTING_SEALED_LUNA_SOL';
    });
const refusal = (reason: Refusal): AarohiOutreachPlan =>
  Object.freeze({ outcome: 'REFUSED', reason });
function sameSender(a: z.infer<typeof sender>, b: z.infer<typeof sender>): boolean {
  return a.wabaId === b.wabaId && a.phoneNumberId === b.phoneNumberId;
}
function sameKnowledge(a: z.infer<typeof knowledge>, b: z.infer<typeof knowledge>): boolean {
  return (
    a.revision === b.revision &&
    a.corpusSha256 === b.corpusSha256 &&
    a.sealSha256 === b.sealSha256 &&
    a.sourceHeadSha === b.sourceHeadSha
  );
}
function stopText(text: string | null): boolean {
  if (text === null) return false;
  const normalized = text
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/u, '')
    .trim();
  return /^(?:stop|unsubscribe|opt[ -]?out|cancel|stop sending(?: messages)?|do not contact me|don't contact me|band karo|message mat karo|मुझे संदेश मत भेजो|बंद करो)$/iu.test(
    normalized,
  );
}
function inOutreachWindow(now: number): boolean {
  const ist = new Date(now + 330 * 60000);
  return ist.getUTCHours() >= 9 && ist.getUTCHours() < 21;
}
function binding(turn: AarohiOutreachTurnProjection, kind: string): BoundProposal {
  return {
    actor: 'AAROHI',
    accountAlias: AAROHI_OUTREACH_ACCOUNT_ALIAS,
    conversationRef: turn.conversationRef,
    turnRef: turn.turnRef,
    expectedRevision: turn.revision,
    idempotencyKey: createHash('sha256')
      .update(
        JSON.stringify([
          'qfj.aarohi-outreach-proposal.v1',
          turn.sender.wabaId,
          turn.sender.phoneNumberId,
          turn.prospectRef,
          turn.conversationRef,
          turn.turnRef,
          turn.revision,
          kind,
        ]),
      )
      .digest('hex'),
  };
}

/** Inactive pure planner. The caller must supply an already authenticated, replay-admitted
 * Core turn and independently verified knowledge seal. This module never verifies transport
 * by trusting model/user input, creates a provider, sends, stores, schedules or executes.
 * Core rechecks identity, consent, suppression, cap, time, approval and idempotency at execution.
 */
export function createAarohiOutreachLane(config: unknown = {}) {
  const parsed = aarohiOutreachLaneConfigSchema.parse(config);
  return Object.freeze({
    plan(input: {
      readonly verifiedCoreTurn: unknown;
      readonly verifiedKnowledgePin: unknown;
      readonly now: number;
    }): AarohiOutreachPlan {
      if (!parsed.enabled) return refusal('OFF');
      const result = aarohiOutreachTurnProjectionSchema.safeParse(input.verifiedCoreTurn);
      if (!result.success || !Number.isSafeInteger(input.now)) return refusal('INVALID');
      const turn = result.data;
      const now = input.now;
      if (!sameSender(turn.sender, parsed.identity)) return refusal('IDENTITY');
      const seen = Date.parse(turn.observedAt);
      const expires = Date.parse(turn.expiresAt);
      if (
        seen > now + 1000 ||
        now - seen > 30000 ||
        expires <= now ||
        expires <= seen ||
        expires - seen > 30000
      )
        return refusal('STALE');
      // Opt-out is a non-contact proposal, and precedes consent, cap, model and time checks.
      // It still must come from the fresh, authenticated dedicated sender binding.
      if (turn.intent === 'STOP' || stopText(turn.inboundText)) {
        if (turn.inboundText === null || turn.firstContact) return refusal('TURN_KIND');
        return Object.freeze({
          outcome: 'PROPOSAL',
          kind: 'RECORD_OPTOUT',
          ...binding(turn, 'RECORD_OPTOUT'),
        });
      }
      if (turn.suppressed || turn.consent.status === 'REVOKED') return refusal('SUPPRESSED');
      if (
        turn.eligibility.prospectRef !== turn.prospectRef ||
        turn.eligibility.status !== 'NOT_REGISTERED'
      )
        return refusal('INELIGIBLE');
      if (turn.consent.status !== 'OPTED_IN' || turn.consent.consentRef === null)
        return refusal('CONSENT');
      if (turn.manualTakeover) return refusal('TAKEOVER');
      if (!turn.coreAuthorized) return refusal('CORE_NOT_AUTHORIZED');
      const pin = knowledge.safeParse(input.verifiedKnowledgePin);
      if (!pin.success || !sameKnowledge(pin.data, parsed.knowledge)) return refusal('KNOWLEDGE');
      if (!inOutreachWindow(now)) return refusal('OUTSIDE_WINDOW');
      if (
        !turn.frequency.allowed ||
        turn.frequency.daily.used >= turn.frequency.daily.limit ||
        turn.frequency.rolling.used >= turn.frequency.rolling.limit
      )
        return refusal('FREQUENCY_CAP');
      if (turn.firstContact) {
        if (turn.intent !== 'FIRST_CONTACT' || turn.inboundText !== null)
          return refusal('TURN_KIND');
        if (turn.template === null || !sameSender(turn.template, turn.sender))
          return refusal('TEMPLATE');
        return Object.freeze({
          outcome: 'PROPOSAL',
          kind: 'REQUEST_MARKETING_TEMPLATE',
          templateRef: turn.template.templateRef,
          language: turn.template.language,
          ...binding(turn, 'REQUEST_MARKETING_TEMPLATE'),
        });
      }
      if (turn.intent === 'FIRST_CONTACT' || turn.inboundText === null) return refusal('TURN_KIND');
      if (turn.intent === 'INTERESTED')
        return Object.freeze({
          outcome: 'PROPOSAL',
          kind: 'REQUEST_REGISTRATION_HANDOFF',
          ...binding(turn, 'REQUEST_REGISTRATION_HANDOFF'),
        });
      if (!turn.customerWindowOpen) return refusal('CUSTOMER_WINDOW');
      return Object.freeze({
        outcome: 'PROPOSAL',
        kind: 'REQUEST_SEALED_REPLY',
        route: 'EXISTING_SEALED_LUNA_SOL',
        ...binding(turn, 'REQUEST_SEALED_REPLY'),
      });
    },
  });
}
