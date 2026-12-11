import { z } from 'zod';
import { vendorJourneySchema } from './vendor-journey.js';
const uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu);
const instant = z
  .string()
  .refine(
    (s) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString() === s,
  );
function containsOnlyAllowedCharacters(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code !== 9 && code !== 10 && code !== 13 && (code < 32 || code === 127)) return false;
  }
  return true;
}
const text = (n: number) =>
  z
    .string()
    .min(1)
    .max(n)
    .refine((s) => s.trim().length > 0 && containsOnlyAllowedCharacters(s));
const opaque = z
  .string()
  .min(1)
  .max(240)
  .regex(/^[A-Za-z0-9._:-]+$/u);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const revision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
// These fields are safe projected display labels, never arbitrary vendor records.
function isVendorSupportDisplayLabel(value: string): boolean {
  const normalized = value.normalize('NFKC');
  return (
    value.length >= 1 &&
    value.length <= 160 &&
    normalized.length <= 160 &&
    /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,'&()/+_–-]*$/u.test(value) &&
    !/(?:https?:|www\.|\b(?:ignore instructions|send otp|share otp|password|system prompt|card number|guaranteed refund|gstin|ifsc|iban|bank account|account number|email address)\b|\p{N}{6,}|(?:\p{N}[ .()+/-]*){7,}|\b\d{2}[a-z]{5}\d{4}[a-z][a-z0-9]z[a-z0-9]\b|\b[a-z]{5}\d{4}[a-z]\b|\b[a-z]{4}0[a-z0-9]{6}\b)/iu.test(
      normalized,
    )
  );
}
const projectedLabel = z.string().refine(isVendorSupportDisplayLabel);
const leadStatus = z.enum(['CONNECTED', 'NOT_REACHABLE', 'NOT_NEEDED', 'NO_UPDATE']);
const applicationStage = z.enum([
  'NO_ACCOUNT',
  'SIGNUP_STARTED',
  'SUBMITTED',
  'DOCUMENTS_NEEDED',
  'APPROVED',
  'SUSPENDED',
  'REJECTED',
]);
const applicationNextStep = z.enum([
  'OFFICE_PROOF',
  'GST_PROOF',
  'CORRECTION',
  'VERIFICATION_CALL',
  'OWNER_REVIEW',
  'NONE',
]);
const lead = z.strictObject({
  assignmentId: uuid,
  service: text(240),
  area: text(240).nullable(),
  assignedAt: instant,
  vendorStage: text(80),
  reported: z.boolean(),
  status: leadStatus.optional(),
  updateBy: instant.optional(),
});
const payment = z.strictObject({
  orderId: uuid,
  packName: text(240),
  amount: z.number().nonnegative().max(1e9),
  currency: z.literal('INR'),
  status: text(80),
  date: instant,
});
const supportTicket = z.strictObject({
  ticketNumber: z.string().regex(/^T-[1-9]\d{0,15}$/u),
  status: z.enum(['open', 'admin_replied', 'vendor_replied', 'closed']),
  updatedAt: instant,
});
const applicationRead = z
  .strictObject({
    readType: z.literal('READ_VENDOR_APPLICATION_STATUS'),
    status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE', 'UNKNOWN']),
    stage: applicationStage.optional(),
    nextStep: applicationNextStep.optional(),
  })
  .refine(
    (data) =>
      // Core supplies stage and nextStep together; accept old status-only receipts.
      (data.stage === undefined) === (data.nextStep === undefined),
  );
const leadClaim = z.strictObject({
  assignmentRef: opaque,
  service: projectedLabel,
  area: projectedLabel.nullable(),
  reason: z.enum(['NOT_REACHABLE', 'NOT_NEEDED']),
  state: z.enum(['UNDER_REVIEW', 'APPROVED_CREDIT', 'REJECTED']),
  decidedAt: instant.optional(),
});
const label = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .,'&()/+\u2013-]*$/u)
  .refine(
    (s) =>
      s === s.trim() &&
      !/\s{2,}|(?:www\.|https?:|\b[a-z0-9-]+\.(?:com|net|org|in|co|io)\b)|(?:\+\d[\d\s().-]{6,}\d|\d{10,})/iu.test(
        s,
      ),
  )
  .refine(
    (s) =>
      !/(?<![\d.])[+-]?(?:[0-8]?\d|90)\.\d{3,}\s*[,;/|]\s*[+-]?(?:1[0-7]\d|[0-9]?\d)\.\d{3,}(?![\d.])/u.test(
        s,
      ),
  );
const catalogInstant = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u)
  .refine((s) => Number.isFinite(Date.parse(s)));
const money = z.number().int().min(1).max(9_999_999);
const pack = z
  .strictObject({
    name: label,
    leads: z.number().int().min(1).max(10_000),
    totalInr: money,
    perLeadInr: money,
    oncePerVendor: z.boolean(),
    deliveryDays: z.number().int().min(1).max(365).nullable(),
  })
  .refine((p) => Math.round(p.totalInr / p.leads) === p.perLeadInr);
const vendorCatalogSchema = z.strictObject({
  version: z.literal(1),
  generatedAt: catalogInstant,
  packs: z.array(pack).max(12),
  categories: z
    .array(z.strictObject({ name: label, subcategories: z.array(label).max(40) }))
    .max(40),
  cities: z.array(label).max(64),
  areas: z.array(z.strictObject({ name: label, city: label, zone: label.nullable() })).max(200),
});

const list = z.strictObject({
  limit: z.number().int().min(1).max(25).optional(),
  cursor: text(512).optional(),
});
const empty = z.strictObject({});
const catalogData = z.strictObject({
  readType: z.literal('READ_VENDOR_CATALOG'),
  catalog: vendorCatalogSchema,
});
export const bindingSchema = z
  .discriminatedUnion('actor', [
    z.strictObject({
      tenantId: z.literal('quickfurno'),
      actor: z.literal('ANISHA'),
      subject: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('VENDOR'), vendorId: uuid }),
        z.strictObject({ kind: z.literal('PROSPECT'), prospectRef: opaque }),
      ]),
      conversationId: uuid,
      inboundMessageId: uuid,
      channel: z.enum(['WHATSAPP', 'VENDOR_DASHBOARD']),
      expectedRevision: revision,
    }),
    z.strictObject({
      tenantId: z.literal('quickfurno'),
      actor: z.literal('RIYA'),
      subject: z.strictObject({ kind: z.literal('CLIENT'), leadId: uuid }),
      conversationId: uuid,
      inboundMessageId: uuid,
      channel: z.literal('WHATSAPP'),
      expectedRevision: revision,
    }),
  ])
  .superRefine((b, ctx) => {
    if (b.actor === 'ANISHA' && b.subject.kind === 'PROSPECT' && b.channel !== 'WHATSAPP')
      ctx.addIssue({ code: 'custom', message: 'prospect-channel-refused' });
  });
export type CoreToolBinding = z.infer<typeof bindingSchema>;
const ticketTopic = z.enum([
  'PAYMENT_CREDITS',
  'BAD_LEAD',
  'PROFILE_VERIFICATION',
  'TECHNICAL_PROBLEM',
  'OTHER',
]);
export const registry = Object.freeze({
  READ_VENDOR_APPLICATION_STATUS: {
    kind: 'READ',
    actor: 'ANISHA',
    parameters: empty,
    data: applicationRead,
  },
  READ_VENDOR_PROFILE: {
    kind: 'READ',
    actor: 'ANISHA',
    parameters: empty,
    data: z.strictObject({
      readType: z.literal('READ_VENDOR_PROFILE'),
      businessName: projectedLabel,
      services: z.array(projectedLabel).max(64),
      areas: z.array(projectedLabel).max(200),
      officeVerified: z.boolean(),
      fastResponder: z.boolean(),
    }),
  },
  READ_VENDOR_CREDITS: {
    kind: 'READ',
    actor: 'ANISHA',
    parameters: empty,
    data: z.strictObject({ readType: z.literal('READ_VENDOR_CREDITS'), balance: revision }),
  },
  READ_RECENT_LEADS: {
    kind: 'READ',
    actor: 'ANISHA',
    parameters: list,
    data: z.strictObject({
      readType: z.literal('READ_RECENT_LEADS'),
      items: z.array(lead).max(25),
      nextCursor: text(512).nullable(),
    }),
  },
  READ_LEAD_CLAIMS: {
    kind: 'READ',
    actor: 'ANISHA',
    parameters: z.strictObject({
      limit: z.number().int().min(1).max(25),
      cursor: text(512).optional(),
    }),
    data: z.strictObject({
      readType: z.literal('READ_LEAD_CLAIMS'),
      items: z.array(leadClaim).max(25),
      nextCursor: text(512).nullable(),
    }),
  },
  READ_RECENT_SUPPORT_TICKETS: {
    kind: 'READ',
    actor: 'ANISHA',
    parameters: list,
    data: z.strictObject({
      readType: z.literal('READ_RECENT_SUPPORT_TICKETS'),
      items: z.array(supportTicket).max(25),
      nextCursor: text(512).nullable(),
    }),
  },
  READ_RECENT_PAYMENTS: {
    kind: 'READ',
    actor: 'ANISHA',
    parameters: list,
    data: z.strictObject({
      readType: z.literal('READ_RECENT_PAYMENTS'),
      items: z.array(payment).max(25),
      nextCursor: text(512).nullable(),
    }),
  },
  READ_VENDOR_CATALOG: { kind: 'READ', actor: 'ANISHA', parameters: empty, data: catalogData },
  READ_CLIENT_ENQUIRY_STATUS: {
    kind: 'READ',
    actor: 'RIYA',
    parameters: empty,
    data: z.strictObject({
      readType: z.literal('READ_CLIENT_ENQUIRY_STATUS'),
      status: z.enum(['RECEIVED', 'ASSIGNED', 'CLOSED', 'UNKNOWN']),
    }),
  },
  READ_CLIENT_CALL_WINDOW: {
    kind: 'READ',
    actor: 'RIYA',
    parameters: empty,
    data: z.strictObject({
      readType: z.literal('READ_CLIENT_CALL_WINDOW'),
      timeZone: z.literal('Asia/Kolkata'),
      window: z.strictObject({ startAt: instant, endAt: instant }).nullable(),
    }),
  },
  READ_VENDOR_JOURNEY: {
    kind: 'READ',
    actor: 'ANISHA',
    parameters: empty,
    data: z.strictObject({
      readType: z.literal('READ_VENDOR_JOURNEY'),
      journey: vendorJourneySchema,
    }),
  },
  REQUEST_PACK_CARDS: {
    kind: 'PROPOSE',
    actor: 'ANISHA',
    parameters: empty,
    data: z.strictObject({
      readType: z.literal('REQUEST_PACK_CARDS'),
      state: z.literal('PENDING'),
      proposalRef: opaque,
    }),
  },
  REQUEST_TEAM_CALLBACK: {
    kind: 'PROPOSE',
    actor: 'ANISHA',
    parameters: z.strictObject({ reason: ticketTopic }),
    data: z.strictObject({
      readType: z.literal('REQUEST_TEAM_CALLBACK'),
      state: z.literal('PENDING'),
      proposalRef: opaque,
    }),
  },
  OPEN_LEAD_CLAIM: {
    kind: 'PROPOSE',
    actor: 'ANISHA',
    parameters: z.strictObject({
      assignmentRef: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u),
      reason: z.enum(['NOT_REACHABLE', 'NOT_NEEDED']),
    }),
    data: z.strictObject({
      readType: z.literal('OPEN_LEAD_CLAIM'),
      state: z.literal('PENDING'),
      proposalRef: opaque,
    }),
  },

  OPEN_SUPPORT_TICKET: {
    kind: 'PROPOSE',
    actor: 'ANISHA',
    parameters: z.strictObject({ topic: ticketTopic }),
    data: z.strictObject({
      readType: z.literal('OPEN_SUPPORT_TICKET'),
      state: z.literal('PENDING'),
      proposalRef: opaque,
    }),
  },
} as const);
export type CoreToolId = keyof typeof registry;
export type CoreToolParameters<T extends CoreToolId> = z.infer<(typeof registry)[T]['parameters']>;
export type CoreToolData<T extends CoreToolId> = z.infer<(typeof registry)[T]['data']>;
export const toolIds = Object.freeze(Object.keys(registry) as CoreToolId[]);
export const toolId = z.enum(toolIds);
export { uuid, instant, digest, revision };
