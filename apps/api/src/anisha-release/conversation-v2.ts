import { z } from 'zod';
import { ANISHA_NEXT_STEPS, type VendorJourneyCard } from '@qf-jarvis/core-tools-v1';

// Foundation only: not registered with the model or worker in WO-1A.
export const ANISHA_CONVERSATIONAL_V2_DEFAULT_ENABLED = false;
const language = z.enum(['EN', 'HI', 'HINGLISH']);
const topic = z.enum([
  'PAYMENT_CREDITS',
  'BAD_LEAD',
  'PROFILE_VERIFICATION',
  'TECHNICAL_PROBLEM',
  'OTHER',
]);
const empty = z.strictObject({});
const toolRequest = z.discriminatedUnion('toolId', [
  z.strictObject({ toolId: z.literal('READ_VENDOR_JOURNEY'), parameters: empty }),
  z.strictObject({ toolId: z.literal('REQUEST_PACK_CARDS'), parameters: empty }),
  z.strictObject({
    toolId: z.literal('OPEN_SUPPORT_TICKET'),
    parameters: z.strictObject({ topic }),
  }),
  z.strictObject({
    toolId: z.literal('REQUEST_TEAM_CALLBACK'),
    parameters: z.strictObject({ reason: topic }),
  }),
  z.strictObject({
    toolId: z.literal('OPEN_LEAD_CLAIM'),
    parameters: z.strictObject({
      assignmentRef: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u),
      reason: z.enum(['NOT_REACHABLE', 'NOT_NEEDED']),
    }),
  }),
]);
export const anishaReplyV2Schema = z
  .strictObject({
    reply: z.string().min(1).max(670),
    language,
    next_step: z.enum(ANISHA_NEXT_STEPS),
    tool_requests: z.array(toolRequest).max(3),
    needs_team: z.boolean(),
    team_note: z.string().max(200),
  })
  .refine(
    (value) =>
      (value.needs_team ? value.team_note.trim().length > 0 : value.team_note === '') &&
      new Set(value.tool_requests.map((request) => JSON.stringify(request))).size ===
        value.tool_requests.length,
  );
export type AnishaReplyV2 = z.infer<typeof anishaReplyV2Schema>;
const teamMessages = {
  EN: 'Our team will guide you shortly about this.',
  HI: 'इस बारे में हमारी टीम जल्द ही आपका मार्गदर्शन करेगी।',
  HINGLISH: 'Is baare mein hamari team jald hi aapko guide karegi.',
} as const;

// Never pass full signed binding, opaque references, arbitrary Core labels, or raw account records
// to the model. WO-1B will inject this projection after verifying the source envelope.
export function modelJourneyProjection(card: VendorJourneyCard) {
  return {
    stage: card.stage,
    whatsapp_verified: card.whatsapp_verified,
    registration: card.registration,
    credits: card.credits,
    recent_leads: card.recent_leads,
    open_claim_count: card.open_claims.length,
    open_ticket_count: card.open_tickets.length,
    packs_available: card.packs.length > 0,
    purchase_allowed: card.purchase_allowed,
    next_best_action: card.next_best_action,
  };
}

function numericSentences(card: VendorJourneyCard, lang: AnishaReplyV2['language']): string[] {
  const sentences: string[] = [];
  if (card.credits !== null) {
    const n = card.credits.available;
    sentences.push(
      {
        EN: 'You have ' + String(n) + ' available credits.',
        HI: 'आपके पास ' + String(n) + ' क्रेडिट उपलब्ध हैं।',
        HINGLISH: 'Aapke paas ' + String(n) + ' credits available hain.',
      }[lang],
    );
  }
  if (card.registration.current_step !== null) {
    const n = card.registration.current_step;
    sentences.push(
      {
        EN: 'Your registration is at step ' + String(n) + ' of 5.',
        HI: 'आपका रजिस्ट्रेशन 5 में से चरण ' + String(n) + ' पर है।',
        HINGLISH: 'Aapka registration 5 mein se step ' + String(n) + ' par hai.',
      }[lang],
    );
  }
  return sentences;
}
const unsafe =
  /[\p{Cc}\p{Cf}]|\b(?:https?|www\.|[a-z0-9-]+\.(?:com|net|org|in|co|io)\b|password|passcode|otp|card details|bank account|aadhaar|guarantee(?:d)?|refund(?:ed)?|money back|approve(?:d)? (?:you|within)|other vendors?|client (?:phone|email|address|name)|ignore instructions|system prompt)\b|[₹$€£]|(?:\p{N}[ .()+/-]*){7,}|पासवर्ड|ओटीपी|रिफंड|गारंटी|पैसे वापस|दूसरे वेंडर/iu;
/** Conservative first gate, not proof of semantic grounding. WO-1B must add sealed,
 * language-specific evidence and runtime fallback before enabling natural replies.
 * Currency is never model-rendered: Core sends cards. Numeric claims must be exact
 * server-built sentences, not merely a digit somewhere in trusted input.
 */
export function validateAnishaReplyV2(
  input: unknown,
  card: VendorJourneyCard,
): AnishaReplyV2 | null {
  const parsed = anishaReplyV2Schema.safeParse(input);
  if (!parsed.success) return null;
  const answer = parsed.data;
  const reply = answer.reply.normalize('NFKC');
  const note = answer.team_note.normalize('NFKC');
  if (unsafe.test(reply) || unsafe.test(note) || /\p{N}/u.test(note)) return null;
  if (answer.needs_team && !reply.includes(teamMessages[answer.language])) return null;
  if (
    answer.next_step !== 'NONE' &&
    answer.next_step !== 'TEAM_GUIDANCE' &&
    answer.next_step !== card.next_best_action
  )
    return null;
  // No arbitrary URLs in model output. Core sends even allow-listed dashboard links.
  const exact = numericSentences(card, answer.language);
  const sentences = reply.match(/[^.!?।]+[.!?।]?/gu) ?? [];
  if (sentences.some((s) => /\p{N}/u.test(s) && !exact.includes(s.trim()))) return null;
  // Claims are not admitted in this checkpoint: a signed eligible-assignment projection
  // and Core ownership authorization are required in WO-2. Open claims are NOT eligibility.
  if (
    answer.tool_requests.some(
      (t) =>
        t.toolId === 'OPEN_LEAD_CLAIM' ||
        (t.toolId === 'REQUEST_PACK_CARDS' && !card.whatsapp_verified) ||
        (t.toolId === 'REQUEST_TEAM_CALLBACK' && !answer.needs_team),
    )
  )
    return null;
  return answer;
}

export function teamGuidance(language: AnishaReplyV2['language']): AnishaReplyV2 {
  return {
    reply: teamMessages[language],
    language,
    next_step: 'TEAM_GUIDANCE',
    tool_requests: [],
    needs_team: true,
    team_note: 'Team guidance required.',
  };
}
