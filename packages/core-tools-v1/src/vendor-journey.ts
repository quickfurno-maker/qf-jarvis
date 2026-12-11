import { z } from 'zod';

export const VENDOR_JOURNEY_SCHEMA = 'qfj.vendor-journey.v1' as const;
export const ANISHA_JOURNEY_STAGES = [
  'UNREGISTERED',
  'DRAFT',
  'SUBMITTED',
  'HELD',
  'APPROVED_NO_PACK',
  'ACTIVE',
  'LOW_CREDIT',
  'SUSPENDED',
] as const;
export const ANISHA_NEXT_STEPS = [
  'NONE',
  'REGISTER',
  'COMPLETE_PROFILE',
  'WAIT_FOR_REVIEW',
  'VIEW_PACKS',
  'OPEN_DASHBOARD',
  'UPDATE_LEAD',
  'REPORT_BAD_LEAD',
  'RENEW_PACK',
  'TEAM_GUIDANCE',
] as const;
export const ANISHA_REGISTRATION_STEPS = [
  'WHATSAPP_VERIFIED',
  'BUSINESS_SERVICES',
  'OFFICE_COVERAGE',
  'BUSINESS_DETAILS',
  'REVIEW_SUBMIT',
] as const;
const count = z.number().int().min(0).max(1_000_000);
const code = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/u);
const ref = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u);
const packName = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} -]*$/u)
  .refine((s) => !/\p{N}{6,}|\b(?:password|otp|ignore|instructions)\b/iu.test(s));
const instant = z.string().refine((s) => {
  const time = Date.parse(s);
  return Number.isFinite(time) && new Date(time).toISOString() === s;
});
const pack = z.strictObject({
  pack_id: ref,
  name: packName,
  credits: count.min(1),
  price_paise: z.number().int().min(1).max(999_999_999),
  eligible: z.boolean(),
  once_per_vendor: z.boolean(),
});
/** A projection only. Parse after the existing signed turn or tool receipt is authenticated.
 * Core independently establishes identity, revision, eligibility, and freshness.
 */
export const vendorJourneySchema = z
  .strictObject({
    schema: z.literal(VENDOR_JOURNEY_SCHEMA),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    observed_at: instant,
    whatsapp_verified: z.boolean(),
    stage: z.enum(ANISHA_JOURNEY_STAGES),
    registration: z.strictObject({
      current_step: z.enum(ANISHA_REGISTRATION_STEPS).nullable(),
      missing_items: z.array(code).max(20),
      hold_reason: code.nullable(),
      profile_complete: z.boolean(),
    }),
    credits: z.strictObject({ available: count, intro5_used: z.boolean() }).nullable(),
    recent_leads: z
      .strictObject({
        assigned: count,
        connected: count,
        not_reachable: count,
        not_needed: count,
        no_update: count,
      })
      .nullable(),
    open_claims: z
      .array(
        z.strictObject({
          reference: ref,
          state: z.literal('UNDER_REVIEW'),
        }),
      )
      .max(25),
    open_tickets: z
      .array(
        z.strictObject({
          reference: ref,
          state: z.enum(['OPEN', 'ADMIN_REPLIED', 'VENDOR_REPLIED']),
        }),
      )
      .max(25),
    packs: z.array(pack).max(12),
    purchase_allowed: z.boolean(),
    next_best_action: z.enum(ANISHA_NEXT_STEPS),
  })
  .superRefine((card, ctx) => {
    const invalid = () => {
      ctx.addIssue({ code: 'custom', message: 'journey-consistency-refused' });
    };
    const approved = ['APPROVED_NO_PACK', 'ACTIVE', 'LOW_CREDIT'].includes(card.stage);
    if (
      (card.stage === 'DRAFT') !== (card.registration.current_step !== null) ||
      (card.stage === 'HELD') !== (card.registration.hold_reason !== null) ||
      (card.purchase_allowed &&
        (!approved || !card.whatsapp_verified || !card.registration.profile_complete)) ||
      (!card.purchase_allowed && card.packs.some((p) => p.eligible)) ||
      (!card.whatsapp_verified && card.packs.length > 0) ||
      (card.stage === 'UNREGISTERED' &&
        (card.credits !== null ||
          card.recent_leads !== null ||
          card.open_claims.length > 0 ||
          card.open_tickets.length > 0 ||
          card.registration.profile_complete)) ||
      (card.stage === 'LOW_CREDIT' && (card.credits === null || card.credits.available > 3)) ||
      (card.stage === 'ACTIVE' && (card.credits === null || card.credits.available <= 3)) ||
      new Set(card.packs.map((p) => p.pack_id)).size !== card.packs.length ||
      new Set(card.open_claims.map((p) => p.reference)).size !== card.open_claims.length ||
      new Set(card.open_tickets.map((p) => p.reference)).size !== card.open_tickets.length
    )
      invalid();
  });
export type VendorJourneyCard = z.infer<typeof vendorJourneySchema>;

export function verifyJourneyProjection(
  input: unknown,
  expectedRevision: number,
  now: number,
): VendorJourneyCard | null {
  const parsed = vendorJourneySchema.safeParse(input);
  if (!parsed.success || !Number.isFinite(now)) return null;
  const card = parsed.data;
  const observed = Date.parse(card.observed_at);
  if (card.revision !== expectedRevision || observed > now + 1000 || now - observed > 30_000)
    return null;
  return card;
}
