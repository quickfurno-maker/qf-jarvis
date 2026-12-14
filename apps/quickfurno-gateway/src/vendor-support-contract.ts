import { createHash, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { adEntryFields } from './anisha-ad-entry.js';
export { adEntryLanguage, adEntrySignupWelcome } from './anisha-ad-entry.js';

export const VENDOR_SUPPORT_PROTOCOL = 'qfj.vendor-support' as const;
export const VENDOR_SUPPORT_PATHS = {
  turns: '/v1/vendor-support/turns',
  material: '/api/internal/jarvis/vendor-support/turn-material',
  read: '/api/internal/jarvis/vendor-support/read',
  commit: '/api/internal/jarvis/vendor-support/commit',
  result: '/api/internal/jarvis/vendor-support/result',
} as const;
export type SupportEndpoint = keyof typeof VENDOR_SUPPORT_PATHS;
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
const channel = z.enum(['WHATSAPP', 'VENDOR_DASHBOARD']);
export const bindingSchema = z.strictObject({
  tenantId: z.literal('quickfurno'),
  actor: z.literal('ANISHA'),
  vendorId: uuid,
  conversationId: uuid,
  inboundMessageId: uuid,
  channel,
  expectedRevision: revision,
});
export type TurnBinding = z.infer<typeof bindingSchema>;
// Additive field, covered by the existing full-body signature. The worker also
// parses the entire journey using qfj.vendor-journey.v1 before model access.
export const anishaV2TurnContextSchema = z
  .strictObject({
    schema: z.literal('qfj.anisha-v2-turn.v1'),
    binding: z.strictObject({
      tenantId: z.literal('quickfurno'),
      actor: z.literal('ANISHA'),
      subject: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('VENDOR'), vendorId: uuid }),
        z.strictObject({ kind: z.literal('PROSPECT'), prospectRef: opaque }),
      ]),
      channel: z.literal('WHATSAPP'),
      conversationId: uuid,
      inboundMessageId: uuid,
      expectedRevision: revision,
    }),
    senderNumberSha256: digest,
    journey: z.record(z.string(), z.unknown()),
    eligibleAssignments: z
      .array(
        z.strictObject({
          assignmentRef: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u),
          reasons: z
            .array(z.enum(['NOT_REACHABLE', 'NOT_NEEDED']))
            .min(1)
            .max(2)
            .refine((reasons) => new Set(reasons).size === reasons.length),
        }),
      )
      .max(25)
      .refine((rows) => new Set(rows.map((r) => r.assignmentRef)).size === rows.length)
      .optional(),
  })
  .refine(
    (value) =>
      value.binding.subject.kind !== 'PROSPECT' || (value.eligibleAssignments?.length ?? 0) === 0,
  );
export type AnishaV2TurnContext = z.infer<typeof anishaV2TurnContextSchema>;
export const supportAdmissionSchema = z.strictObject({
  vendorId: uuid,
  channel,
  deadlineAt: instant,
});
export type SupportAdmission = z.infer<typeof supportAdmissionSchema>;
const service = z.enum(['quickfurno-core', 'qf-jarvis']);
const common = {
  protocol: z.literal(VENDOR_SUPPORT_PROTOCOL),
  version: z.literal(1),
  requestId: uuid,
  issuedAt: instant,
  caller: service,
  audience: service,
  ...bindingSchema.shape,
};
const requestBase = { ...common, deadlineAt: instant };
export const SUPPORT_TOPICS = [
  'PAYMENT_CREDITS',
  'BAD_LEAD',
  'PROFILE_VERIFICATION',
  'TECHNICAL_PROBLEM',
  'OTHER',
] as const;
export const NO_REPLY_CODES = [
  'HUMAN_TAKEOVER',
  'AI_PAUSED',
  'VENDOR_INELIGIBLE',
  'CHANNEL_DISABLED',
  'DELIVERY_INELIGIBLE',
  'SUBJECT_BLOCKED',
  'DATA_CLASS_REFUSED',
  'STALE_REVISION',
  'RATE_LIMITED',
  'INVALID_INPUT',
  'INVALID_RESPONSE',
  'RUNTIME_REFUSED',
  'DEADLINE_EXCEEDED',
  'CORE_UNAVAILABLE',
  'EXECUTION_UNRESOLVED',
] as const;
export type NoReplyCode = (typeof NO_REPLY_CODES)[number];
export const SUPPORT_ERROR_CODES = [
  'INVALID_CONTRACT',
  'AUTHENTICATION_FAILED',
  'REQUEST_EXPIRED',
  'REPLAY',
  'IDENTITY_MISMATCH',
  'VENDOR_INELIGIBLE',
  'CHANNEL_DISABLED',
  'DELIVERY_INELIGIBLE',
  'UNOWNED_LINK',
  'HUMAN_TAKEOVER',
  'AI_PAUSED',
  'SUBJECT_BLOCKED',
  'STALE_REVISION',
  'RATE_LIMITED',
  'IDEMPOTENCY_CONFLICT',
  'DEADLINE_EXCEEDED',
  'CORE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export const actionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('REQUEST_TEAM_GUIDANCE'),
    actionId: uuid,
    reason: z.literal('UNRESOLVED'),
    note: z.literal('Team guidance required.'),
  }),
  z.strictObject({
    kind: z.literal('OPEN_SUPPORT_TICKET'),
    actionId: uuid,
    topic: z.enum(SUPPORT_TOPICS),
    summary: text(1000),
    link: z.strictObject({ kind: z.enum(['LEAD', 'PAYMENT']), id: uuid }).optional(),
  }),
  z.strictObject({
    kind: z.literal('HANDOVER_TO_HUMAN'),
    actionId: uuid,
    reason: z.enum(['VENDOR_REQUEST', 'ESCALATION_REQUIRED', 'UNRESOLVED']),
  }),
]);
export type SupportAction = z.infer<typeof actionSchema>;
/** Owner-approved fixed suffix. The marker is conditional, not permission to send a template. */
export const ANISHA_WORK_PHOTO_REMINDER_POLICY = 'qfj.anisha-work-photo-reminder.v1' as const;
export const ANISHA_WORK_PHOTO_TIP = Object.freeze({
  EN: 'Tip: add at least 3 photos of your work in Dashboard > Profile. Clients choose vendors with real work photos.',
  HINGLISH:
    'Tip: Dashboard > Profile mein apne kaam ki kam se kam 3 photos add karein. Clients asli work photos wale vendors ko choose karte hain.',
});
const workPhotoReminderMarker = z.strictObject({
  policy: z.literal(ANISHA_WORK_PHOTO_REMINDER_POLICY),
  language: z.enum(['EN', 'HINGLISH']),
});
/** Only present when Core implements the atomic conditional commit and delivery contract.
 * Full-body signature and existing vendor/turn binding cover every field. */
export const workPhotoReminderContextSchema = z.strictObject({
  policy: z.literal(ANISHA_WORK_PHOTO_REMINDER_POLICY),
  approvalStatus: z.enum(['APPROVED', 'NOT_APPROVED']),
  workPhotoCount: z.number().int().min(0).max(12),
  observedAt: instant,
  serviceWindowExpiresAt: instant.nullable(),
  lastReminderAt: instant.nullable(),
  pendingReservation: z.boolean(),
});
export const replySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('TEXT'),
    text: text(3072),
    citations: z.array(opaque).max(8),
    readReceiptIds: z.array(uuid).max(8),
    workPhotoReminder: workPhotoReminderMarker.optional(),
  }),
  z.strictObject({ kind: z.literal('SUPPORT_TICKET_RECEIPT') }),
  z.strictObject({ kind: z.literal('NONE'), reasonCode: z.enum(NO_REPLY_CODES) }),
]);
export type SupportReply = z.infer<typeof replySchema>;
export const readTypes = [
  'READ_VENDOR_CREDITS',
  'READ_RECENT_LEADS',
  'READ_RECENT_PAYMENTS',
  'READ_VENDOR_APPLICATION_STATUS',
  'READ_RECENT_SUPPORT_TICKETS',
  'READ_VENDOR_PROFILE',
  'READ_LEAD_CLAIMS',
] as const;
export type ReadType = (typeof readTypes)[number];
const listParams = z.strictObject({
  limit: z.number().int().min(1).max(25).optional(),
  cursor: text(512).optional(),
});
const readRequest = z.discriminatedUnion('readType', [
  z.strictObject({
    ...requestBase,
    readType: z.literal('READ_VENDOR_CREDITS'),
    parameters: z.strictObject({}),
  }),
  z.strictObject({
    ...requestBase,
    readType: z.literal('READ_RECENT_LEADS'),
    parameters: listParams,
  }),
  z.strictObject({
    ...requestBase,
    readType: z.literal('READ_RECENT_PAYMENTS'),
    parameters: listParams,
  }),
  z.strictObject({
    ...requestBase,
    readType: z.literal('READ_VENDOR_APPLICATION_STATUS'),
    parameters: z.strictObject({}),
  }),
  z.strictObject({
    ...requestBase,
    readType: z.literal('READ_RECENT_SUPPORT_TICKETS'),
    parameters: listParams,
  }),
  z.strictObject({
    ...requestBase,
    channel: z.literal('WHATSAPP'),
    readType: z.literal('READ_VENDOR_PROFILE'),
    parameters: z.strictObject({}),
  }),
  z.strictObject({
    ...requestBase,
    channel: z.literal('WHATSAPP'),
    readType: z.literal('READ_LEAD_CLAIMS'),
    parameters: z.strictObject({
      limit: z.number().int().min(1).max(25),
      cursor: text(512).optional(),
    }),
  }),
]);
const commitRequest = z
  .strictObject({
    ...requestBase,
    proposalId: uuid,
    idempotencyKey: digest,
    actions: z.array(actionSchema).max(2),
    reply: replySchema,
  })
  .superRefine((value, ctx) => {
    const ticket = value.actions.filter((a) => a.kind === 'OPEN_SUPPORT_TICKET');
    const handover = value.actions.filter((a) => a.kind === 'HANDOVER_TO_HUMAN');
    const guidance = value.actions.filter((a) => a.kind === 'REQUEST_TEAM_GUIDANCE');
    if (value.reply.kind === 'TEXT' && value.reply.workPhotoReminder !== undefined) {
      const tip = ANISHA_WORK_PHOTO_TIP[value.reply.workPhotoReminder.language];
      const suffix = '\n' + tip;
      const base = value.reply.text.slice(0, -suffix.length);
      if (
        value.channel !== 'WHATSAPP' ||
        value.actions.length !== 0 ||
        value.reply.text.length > 670 ||
        !value.reply.text.endsWith(suffix) ||
        base.trim().length === 0 ||
        Object.values(ANISHA_WORK_PHOTO_TIP).some((copy) => base.includes(copy))
      )
        ctx.addIssue({ code: 'custom', message: 'invalid-work-photo-reminder' });
    }
    if (
      ticket.length > 1 ||
      handover.length > 1 ||
      guidance.length > 1 ||
      (guidance.length !== 0 &&
        (value.channel !== 'WHATSAPP' ||
          value.reply.kind !== 'TEXT' ||
          value.actions.length !== 1)) ||
      new Set(value.actions.map((a) => a.actionId)).size !== value.actions.length ||
      (value.reply.kind === 'NONE' && value.actions.length !== 0) ||
      (value.reply.kind === 'SUPPORT_TICKET_RECEIPT' && ticket.length !== 1) ||
      (ticket.length !== 0 && value.reply.kind !== 'SUPPORT_TICKET_RECEIPT')
    ) {
      ctx.addIssue({ code: 'custom', message: 'invalid-action-reply-combination' });
    }
  });
export const supportRequests = {
  turns: z.strictObject({ ...requestBase, receivedAt: instant }),
  material: z.strictObject(requestBase),
  read: readRequest,
  commit: commitRequest,
  result: z.strictObject({ ...requestBase, idempotencyKey: digest }),
};
const inbound = z.strictObject({
  messageType: z.literal('TEXT'),
  normalizedText: text(4096),
  receivedAt: instant,
  ...adEntryFields,
});
const history = z
  .array(
    z.strictObject({
      role: z.enum(['VENDOR', 'ANISHA', 'STAFF']),
      channel,
      text: text(6000),
      occurredAt: instant,
    }),
  )
  .max(12)
  .refine(
    (items) =>
      items.reduce((total, item) => total + item.text.length, 0) <= 6000 &&
      items.every(
        (item, i) =>
          i === 0 || Date.parse(items[i - 1]?.occurredAt ?? '') <= Date.parse(item.occurredAt),
      ),
  );
const authority = z.strictObject({
  humanTakeover: z.boolean(),
  jarvisAllowed: z.boolean(),
  aiPaused: z.boolean(),
  conversationState: z.enum(['OPEN', 'PAUSED', 'HUMAN', 'CLOSED']),
  subjectStatus: z.enum(['clear', 'erased', 'anonymised', 'tombstoned', 'in-progress']),
  dataClass: z.enum(['HOSTED_ALLOWED', 'LOCAL_ONLY', 'HUMAN_ONLY']),
  channelDeliveryEligible: z.boolean(),
  vendorEligible: z.boolean(),
});
// These fields are safe projected display labels, never arbitrary vendor records.
export function isVendorSupportDisplayLabel(value: string): boolean {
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
export const leadStatus = z.enum(['CONNECTED', 'NOT_REACHABLE', 'NOT_NEEDED', 'NO_UPDATE']);
export const applicationStage = z.enum([
  'NO_ACCOUNT',
  'SIGNUP_STARTED',
  'SUBMITTED',
  'DOCUMENTS_NEEDED',
  'APPROVED',
  'SUSPENDED',
  'REJECTED',
]);
export const applicationNextStep = z.enum([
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
const readData = z.discriminatedUnion('readType', [
  z.strictObject({ readType: z.literal('READ_VENDOR_CREDITS'), balance: revision }),
  z.strictObject({
    readType: z.literal('READ_RECENT_LEADS'),
    items: z.array(lead).max(25),
    nextCursor: text(512).nullable(),
  }),
  z.strictObject({
    readType: z.literal('READ_RECENT_PAYMENTS'),
    items: z.array(payment).max(25),
    nextCursor: text(512).nullable(),
  }),
  applicationRead,
  z.strictObject({
    readType: z.literal('READ_VENDOR_PROFILE'),
    businessName: projectedLabel,
    services: z.array(projectedLabel).max(64),
    areas: z.array(projectedLabel).max(200),
    officeVerified: z.boolean(),
    fastResponder: z.boolean(),
  }),
  z.strictObject({
    readType: z.literal('READ_LEAD_CLAIMS'),
    items: z.array(leadClaim).max(25),
    nextCursor: text(512).nullable(),
  }),
  z.strictObject({
    readType: z.literal('READ_RECENT_SUPPORT_TICKETS'),
    items: z.array(supportTicket).max(25),
    nextCursor: text(512).nullable(),
  }),
]);
const receipt = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('REQUEST_TEAM_GUIDANCE'),
    actionId: uuid,
    outcome: z.literal('PENDING'),
  }),
  z.strictObject({
    kind: z.literal('OPEN_SUPPORT_TICKET'),
    actionId: uuid,
    outcome: z.enum(['CREATED', 'EXISTING']),
    ticketId: uuid,
    ticketNumber: z.string().regex(/^T-[1-9]\d{0,15}$/u),
    responsePromise: z.literal('within 24 hours, Monday to Saturday'),
    responseDueAt: instant,
    timeZone: z.literal('Asia/Kolkata'),
  }),
  z.strictObject({
    kind: z.literal('HANDOVER_TO_HUMAN'),
    actionId: uuid,
    outcome: z.literal('ACCEPTED'),
  }),
]);
const delivery = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('QUEUED'),
    channel,
    replyId: uuid,
    workPhotoReminderOutcome: z.enum(['INCLUDED', 'SUPPRESSED']).optional(),
  }),
  z.strictObject({ kind: z.literal('NO_REPLY'), reasonCode: z.enum(NO_REPLY_CODES) }),
]);
const commitResult = z.strictObject({
  idempotencyKey: digest,
  resultingRevision: revision,
  actionReceipts: z.array(receipt).max(2),
  delivery,
});
export const supportResponses = {
  turns: z.strictObject({ ...common, outcome: z.enum(['ACCEPTED', 'ALREADY_ACCEPTED']) }),
  material: z.strictObject({
    ...common,
    outcome: z.literal('OK'),
    revision,
    authority,
    inbound,
    history,
    anishaV2: anishaV2TurnContextSchema.optional(),
    workPhotoReminder: workPhotoReminderContextSchema.optional(),
  }),
  read: z.strictObject({
    ...common,
    outcome: z.literal('OK'),
    revision,
    readReceiptId: uuid,
    observedAt: instant,
    data: readData,
  }),
  commit: z.strictObject({
    ...common,
    outcome: z.enum(['COMMITTED', 'REPLAYED']),
    result: commitResult,
  }),
  result: z.discriminatedUnion('outcome', [
    z.strictObject({ ...common, outcome: z.literal('COMMITTED'), result: commitResult }),
    z.strictObject({
      ...common,
      outcome: z.enum(['PENDING', 'NOT_FOUND', 'REJECTED']),
      idempotencyKey: digest,
    }),
  ]),
};
export const supportError = z.strictObject({
  ...common,
  outcome: z.literal('ERROR'),
  error: z.strictObject({
    code: z.enum(SUPPORT_ERROR_CODES),
    retryable: z.boolean(),
    retryAfterMs: z.number().int().min(1).max(600_000).optional(),
  }),
});
export type SupportMaterial = z.infer<typeof supportResponses.material>;
export type SupportRead = z.infer<typeof supportResponses.read>;
export type SupportCommit = z.infer<typeof supportRequests.commit>;
export type SupportCommitResult = z.infer<typeof commitResult>;
export type SupportNotification = z.infer<typeof supportRequests.turns>;
export type SupportRequest<K extends SupportEndpoint> = z.infer<(typeof supportRequests)[K]>;
export type SupportResponse<K extends SupportEndpoint> =
  z.infer<(typeof supportResponses)[K]> | z.infer<typeof supportError>;
export type SignedHeaders = Readonly<Record<string, string>>;
export interface ServiceKey {
  readonly keyId: string;
  readonly key: KeyObject;
}
const keyIdPattern = /^[A-Za-z0-9._:-]{1,64}$/u;
function sha(raw: string | Uint8Array): string {
  return createHash('sha256').update(raw).digest('base64url');
}
export function requestSigningInput(
  path: string,
  request: { caller: string; audience: string; requestId: string; issuedAt: string },
  keyId: string,
  raw: string | Uint8Array,
): string {
  return [
    'qfj.vendor-support.request.http.sig.v1',
    'POST',
    path,
    request.caller,
    request.audience,
    request.requestId,
    request.issuedAt,
    keyId,
    sha(raw),
  ].join('\n');
}
export function responseSigningInput(
  path: string,
  request: { caller: string; audience: string; requestId: string },
  requestRaw: string | Uint8Array,
  status: number,
  issuedAt: string,
  keyId: string,
  responseRaw: string | Uint8Array,
): string {
  return [
    'qfj.vendor-support.response.http.sig.v1',
    'POST',
    path,
    request.audience,
    request.caller,
    request.requestId,
    sha(requestRaw),
    String(status),
    issuedAt,
    keyId,
    sha(responseRaw),
  ].join('\n');
}
function signature(key: ServiceKey, value: string): string {
  if (
    !keyIdPattern.test(key.keyId) ||
    key.key.asymmetricKeyType !== 'ed25519' ||
    key.key.type !== 'private'
  )
    throw new Error('vendor-support-signing-key-invalid');
  return sign(null, Buffer.from(value), key.key).toString('base64url');
}
function verifySignature(
  keys: readonly ServiceKey[],
  keyId: string | undefined,
  sig: string | undefined,
  value: string,
): boolean {
  if (!keyId || !keyIdPattern.test(keyId) || !sig || !/^[A-Za-z0-9_-]{86}$/u.test(sig))
    return false;
  const key = keys.find((entry) => entry.keyId === keyId);
  if (key?.key.asymmetricKeyType !== 'ed25519' || key.key.type !== 'public') return false;
  try {
    return verify(null, Buffer.from(value), key.key, Buffer.from(sig, 'base64url'));
  } catch {
    return false;
  }
}
export function signSupportRequest<K extends SupportEndpoint>(
  endpoint: K,
  body: SupportRequest<K>,
  key: ServiceKey,
) {
  const raw = JSON.stringify(body);
  const headers = {
    'content-type': 'application/json',
    'x-qfj-key-id': key.keyId,
    'x-qfj-signature': signature(
      key,
      requestSigningInput(VENDOR_SUPPORT_PATHS[endpoint], body, key.keyId, raw),
    ),
  };
  return { raw, headers };
}
export function signSupportResponse<K extends SupportEndpoint>(
  endpoint: K,
  request: SupportRequest<K>,
  requestRaw: string,
  status: number,
  body: SupportResponse<K>,
  key: ServiceKey,
) {
  const raw = JSON.stringify(body);
  const headers = {
    'content-type': 'application/json',
    'x-qfj-key-id': key.keyId,
    'x-qfj-response-issued-at': body.issuedAt,
    'x-qfj-response-signature': signature(
      key,
      responseSigningInput(
        VENDOR_SUPPORT_PATHS[endpoint],
        request,
        requestRaw,
        status,
        body.issuedAt,
        key.keyId,
        raw,
      ),
    ),
  };
  return { raw, headers };
}
function parseRaw(raw: string): unknown {
  if (Buffer.byteLength(raw, 'utf8') > 65_536) throw new Error('vendor-support-body-limit');
  return JSON.parse(raw) as unknown;
}
export function verifySupportRequest<K extends SupportEndpoint>(
  endpoint: K,
  raw: string,
  headers: SignedHeaders,
  keys: readonly ServiceKey[],
  nowMs: number,
): SupportRequest<K> {
  const body = supportRequests[endpoint].parse(parseRaw(raw)) as SupportRequest<K>;
  const coreInitiated = endpoint === 'turns';
  if (
    body.caller !== (coreInitiated ? 'quickfurno-core' : 'qf-jarvis') ||
    body.audience !== (coreInitiated ? 'qf-jarvis' : 'quickfurno-core') ||
    Math.abs(Date.parse(body.issuedAt) - nowMs) > 30_000 ||
    Date.parse(body.deadlineAt) <= nowMs ||
    Date.parse(body.deadlineAt) <= Date.parse(body.issuedAt) ||
    Date.parse(body.deadlineAt) - Date.parse(body.issuedAt) > 120_000 ||
    !verifySignature(
      keys,
      headers['x-qfj-key-id'],
      headers['x-qfj-signature'],
      requestSigningInput(VENDOR_SUPPORT_PATHS[endpoint], body, headers['x-qfj-key-id'] ?? '', raw),
    )
  ) {
    throw new Error('vendor-support-request-refused');
  }
  return body;
}
export function verifySupportResponse<K extends SupportEndpoint>(
  endpoint: K,
  request: SupportRequest<K>,
  requestRaw: string,
  status: number,
  raw: string,
  headers: SignedHeaders,
  keys: readonly ServiceKey[],
  nowMs: number,
): SupportResponse<K> {
  const body = (status >= 200 && status < 300 ? supportResponses[endpoint] : supportError).parse(
    parseRaw(raw),
  ) as SupportResponse<K>;
  if (
    body.requestId !== request.requestId ||
    body.caller !== request.audience ||
    body.audience !== request.caller ||
    body.issuedAt !== headers['x-qfj-response-issued-at'] ||
    Math.abs(Date.parse(body.issuedAt) - nowMs) > 30_000 ||
    Date.parse(body.issuedAt) < Date.parse(request.issuedAt) - 1000 ||
    Object.keys(bindingSchema.shape).some(
      (field) => body[field as keyof TurnBinding] !== request[field as keyof TurnBinding],
    ) ||
    !verifySignature(
      keys,
      headers['x-qfj-key-id'],
      headers['x-qfj-response-signature'],
      responseSigningInput(
        VENDOR_SUPPORT_PATHS[endpoint],
        request,
        requestRaw,
        status,
        body.issuedAt,
        headers['x-qfj-key-id'] ?? '',
        raw,
      ),
    )
  ) {
    throw new Error('vendor-support-response-refused');
  }
  return body;
}

// WO-1C: prospect-only signed worker material/commit. The legacy preregistration
// gateway never invokes a model. Queue references carry only the inbound IDs;
// Core resolves and signs the opaque prospect subject at material read time.
export const ANISHA_PROSPECT_PATHS = {
  material: '/api/internal/jarvis/anisha-prospect/turn-material',
  result: '/api/internal/jarvis/anisha-prospect/result',
  commit: '/api/internal/jarvis/anisha-prospect/commit',
} as const;
type ProspectEndpoint = keyof typeof ANISHA_PROSPECT_PATHS;
export const prospectTurnBindingSchema = z.strictObject({
  tenantId: z.literal('quickfurno'),
  actor: z.literal('ANISHA'),
  channel: z.literal('WHATSAPP'),
  subjectKind: z.literal('PROSPECT'),
  conversationId: uuid,
  inboundMessageId: uuid,
  expectedRevision: revision,
});
export type ProspectTurnBinding = z.infer<typeof prospectTurnBindingSchema>;
const prospectCommon = {
  protocol: z.literal('qfj.anisha-prospect-support'),
  version: z.literal(1),
  requestId: uuid,
  issuedAt: instant,
  ...prospectTurnBindingSchema.shape,
};
const prospectRequestBase = {
  ...prospectCommon,
  caller: z.literal('qf-jarvis'),
  audience: z.literal('quickfurno-core'),
  deadlineAt: instant,
};
const prospectResponseBase = {
  ...prospectCommon,
  caller: z.literal('quickfurno-core'),
  audience: z.literal('qf-jarvis'),
};
const guidanceAction = z.strictObject({
  kind: z.literal('REQUEST_TEAM_GUIDANCE'),
  actionId: uuid,
  reason: z.literal('UNRESOLVED'),
  note: z.literal('Team guidance required.'),
});
const prospectReply = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('TEXT'),
    text: text(670),
    citations: z.array(opaque).max(8),
    readReceiptIds: z.array(uuid).max(0),
  }),
  z.strictObject({ kind: z.literal('NONE'), reasonCode: z.enum(NO_REPLY_CODES) }),
]);
const prospectResult = z.strictObject({
  idempotencyKey: digest,
  resultingRevision: revision,
  actionReceipts: z
    .array(
      z.strictObject({
        kind: z.literal('REQUEST_TEAM_GUIDANCE'),
        actionId: uuid,
        outcome: z.literal('PENDING'),
      }),
    )
    .max(1),
  delivery: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('QUEUED'), channel: z.literal('WHATSAPP'), replyId: uuid }),
    z.strictObject({ kind: z.literal('NO_REPLY'), reasonCode: z.enum(NO_REPLY_CODES) }),
  ]),
});
export const prospectRequests = {
  material: z.strictObject(prospectRequestBase),
  result: z.strictObject({ ...prospectRequestBase, idempotencyKey: digest }),
  commit: z
    .strictObject({
      ...prospectRequestBase,
      prospectRef: opaque,
      proposalId: uuid,
      idempotencyKey: digest,
      actions: z.array(guidanceAction).max(1),
      reply: prospectReply,
    })
    .refine((p) => p.reply.kind === 'TEXT' || p.actions.length === 0),
};
export const prospectResponses = {
  material: z
    .strictObject({
      ...prospectResponseBase,
      outcome: z.literal('OK'),
      revision,
      authority: authority.omit({ vendorEligible: true }).extend({ prospectEligible: z.boolean() }),
      inbound,
      anishaV2: anishaV2TurnContextSchema,
    })
    .refine((p) => {
      const b = p.anishaV2.binding;
      return (
        b.subject.kind === 'PROSPECT' &&
        b.conversationId === p.conversationId &&
        b.inboundMessageId === p.inboundMessageId &&
        b.expectedRevision === p.expectedRevision &&
        p.revision === p.expectedRevision
      );
    }),
  result: z.discriminatedUnion('outcome', [
    z.strictObject({
      ...prospectResponseBase,
      outcome: z.literal('COMMITTED'),
      result: prospectResult,
    }),
    z.strictObject({
      ...prospectResponseBase,
      outcome: z.enum(['PENDING', 'NOT_FOUND', 'REJECTED']),
      idempotencyKey: digest,
    }),
  ]),
  commit: z.strictObject({
    ...prospectResponseBase,
    prospectRef: opaque,
    outcome: z.enum(['COMMITTED', 'REPLAYED']),
    result: prospectResult,
  }),
};
const prospectError = z.strictObject({
  ...prospectResponseBase,
  outcome: z.literal('ERROR'),
  error: z.strictObject({ code: z.enum(SUPPORT_ERROR_CODES), retryable: z.boolean() }),
});
export type ProspectRequest<K extends ProspectEndpoint> = z.infer<(typeof prospectRequests)[K]>;
export type ProspectResponse<K extends ProspectEndpoint> =
  z.infer<(typeof prospectResponses)[K]> | z.infer<typeof prospectError>;
export function signProspectRequest<K extends ProspectEndpoint>(
  endpoint: K,
  body: ProspectRequest<K>,
  key: ServiceKey,
) {
  const raw = JSON.stringify(prospectRequests[endpoint].parse(body));
  return {
    raw,
    headers: {
      'content-type': 'application/json',
      'x-qfj-key-id': key.keyId,
      'x-qfj-signature': signature(
        key,
        requestSigningInput(ANISHA_PROSPECT_PATHS[endpoint], body, key.keyId, raw),
      ),
    },
  };
}
function canonicalProspectRaw(raw: string): unknown {
  const parsed = parseRaw(raw);
  if (JSON.stringify(parsed) !== raw) throw new Error('prospect-noncanonical-body');
  return parsed;
}
export function verifyProspectRequest<K extends ProspectEndpoint>(
  endpoint: K,
  raw: string,
  headers: SignedHeaders,
  keys: readonly ServiceKey[],
  nowMs: number,
): ProspectRequest<K> {
  const body = prospectRequests[endpoint].parse(canonicalProspectRaw(raw)) as ProspectRequest<K>;
  const issued = Date.parse(body.issuedAt),
    deadline = Date.parse(body.deadlineAt);
  if (
    !Number.isFinite(nowMs) ||
    Math.abs(issued - nowMs) > 30000 ||
    deadline <= nowMs ||
    deadline <= issued ||
    deadline - issued > 20000 ||
    !verifySignature(
      keys,
      headers['x-qfj-key-id'],
      headers['x-qfj-signature'],
      requestSigningInput(
        ANISHA_PROSPECT_PATHS[endpoint],
        body,
        headers['x-qfj-key-id'] ?? '',
        raw,
      ),
    )
  )
    throw new Error('prospect-request-refused');
  return body;
}
export function signProspectResponse<K extends ProspectEndpoint>(
  endpoint: K,
  request: ProspectRequest<K>,
  requestRaw: string,
  status: number,
  body: ProspectResponse<K>,
  key: ServiceKey,
) {
  const raw = JSON.stringify(body);
  return {
    raw,
    headers: {
      'content-type': 'application/json',
      'x-qfj-key-id': key.keyId,
      'x-qfj-response-issued-at': body.issuedAt,
      'x-qfj-response-signature': signature(
        key,
        responseSigningInput(
          ANISHA_PROSPECT_PATHS[endpoint],
          request,
          requestRaw,
          status,
          body.issuedAt,
          key.keyId,
          raw,
        ),
      ),
    },
  };
}
export function verifyProspectResponse<K extends ProspectEndpoint>(
  endpoint: K,
  request: ProspectRequest<K>,
  requestRaw: string,
  status: number,
  raw: string,
  headers: SignedHeaders,
  keys: readonly ServiceKey[],
  nowMs: number,
): ProspectResponse<K> {
  const body = (status >= 200 && status < 300 ? prospectResponses[endpoint] : prospectError).parse(
    canonicalProspectRaw(raw),
  ) as ProspectResponse<K>;
  if (
    !Number.isFinite(nowMs) ||
    body.requestId !== request.requestId ||
    body.conversationId !== request.conversationId ||
    body.inboundMessageId !== request.inboundMessageId ||
    body.expectedRevision !== request.expectedRevision ||
    body.issuedAt !== headers['x-qfj-response-issued-at'] ||
    Math.abs(Date.parse(body.issuedAt) - nowMs) > 30000 ||
    Date.parse(body.issuedAt) < Date.parse(request.issuedAt) - 1000 ||
    nowMs >= Date.parse(request.deadlineAt) ||
    !verifySignature(
      keys,
      headers['x-qfj-key-id'],
      headers['x-qfj-response-signature'],
      responseSigningInput(
        ANISHA_PROSPECT_PATHS[endpoint],
        request,
        requestRaw,
        status,
        body.issuedAt,
        headers['x-qfj-key-id'] ?? '',
        raw,
      ),
    )
  )
    throw new Error('prospect-response-refused');
  return body;
}
