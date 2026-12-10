import { createHash, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { decideLeadRescue } from './riya-lead-rescue.js';
import type { GatewayConfig } from './config.js';
import type { ReplayGuard } from './replay-cache.js';
import type { ServiceKey, SignedHeaders } from './vendor-support-contract.js';

export const RIYA_LEAD_RESCUE_PATH = '/v1/riya/lead-rescue/turn';
export const RIYA_LEAD_RESCUE_MAX_BYTES = 8192;
const protocol = 'qfj.riya-lead-rescue';
const instant = z
  .string()
  .refine(
    (s) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString() === s,
  );
const requestId = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu);
const text = (limit: number) =>
  z
    .string()
    .min(1)
    .max(limit)
    .refine((s) => s.trim().length > 0);
// Canonical IST clock, never a device locale or a user-supplied free-text date.
const istInstant = z.string().refine((s) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+05:30$/u.test(s)) return false;
  const ms = Date.parse(s);
  return (
    Number.isFinite(ms) && new Date(ms + 330 * 60000).toISOString().replace('Z', '+05:30') === s
  );
});
const screened = (limit: number) =>
  text(limit).refine(
    (s) =>
      !/[\p{Cc}\p{Cf}]/u.test(s) &&
      !/(?:\+?\d[\d ()-]{7,}\d|\p{Nd}{10,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/)/iu.test(
        s.normalize('NFKC'),
      ),
  );
const common = {
  protocol: z.literal(protocol),
  version: z.literal(1),
  requestId,
  issuedAt: instant,
  tenantId: z.literal('quickfurno'),
  actor: z.literal('RIYA'),
  channel: z.literal('WHATSAPP'),
  leadRef: z.string().regex(/^[a-f0-9]{64}$/u),
};
export const leadRescueRequest = z.strictObject({
  ...common,
  caller: z.literal('quickfurno-core'),
  audience: z.literal('qf-jarvis'),
  deadlineAt: instant,
  message: screened(600),
  languageHint: z.enum(['EN', 'HI', 'HINGLISH']),
  service: screened(100),
  areaName: screened(100),
  lastRiyaMessage: z.enum(['checkin', 'keep_open', 'slot_offer']),
  nowIst: istInstant,
});
const responseBase = {
  ...common,
  caller: z.literal('qf-jarvis'),
  audience: z.literal('quickfurno-core'),
};
const decisionBase = {
  ...responseBase,
  outcome: z.literal('DECISION'),
  replyText: text(300),
  handover: z.boolean(),
};
export const leadRescueResponse = z.union([
  z.strictObject({
    ...decisionBase,
    intent: z.literal('book_call'),
    slot: z.enum(['within_2h', 'this_evening', 'tomorrow_morning', 'tomorrow_evening']),
    handover: z.literal(false),
  }),
  z
    .strictObject({
      ...decisionBase,
      intent: z.enum([
        'spoke',
        'message_first',
        'remind_tomorrow',
        'not_needed',
        'stop',
        'question',
        'unclear',
      ]),
    })
    .refine((value) => value.intent !== 'unclear' || value.handover),
  z.strictObject({
    ...responseBase,
    outcome: z.literal('ERROR'),
    error: z.strictObject({
      code: z.enum(['REQUEST_EXPIRED', 'CHANNEL_DISABLED', 'REPLAY']),
      retryable: z.literal(false),
    }),
  }),
]);
export type LeadRescueRequest = z.infer<typeof leadRescueRequest>;
export type LeadRescueResponse = z.infer<typeof leadRescueResponse>;
type ErrorCode = Extract<LeadRescueResponse, { outcome: 'ERROR' }>['error']['code'];
interface SignedResult {
  status: number;
  raw: string;
  headers: SignedHeaders;
}
const keyPattern = /^[A-Za-z0-9._:-]{1,64}$/u;

function digest(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('base64url');
}
export function leadRescueRequestSigningInput(
  body: LeadRescueRequest,
  keyId: string,
  raw: string,
): string {
  return [
    'qfj.riya-lead-rescue.request.http.sig.v1',
    'POST',
    RIYA_LEAD_RESCUE_PATH,
    body.caller,
    body.audience,
    body.requestId,
    body.issuedAt,
    keyId,
    digest(raw),
  ].join('\n');
}
export function leadRescueResponseSigningInput(
  request: LeadRescueRequest,
  requestRaw: string,
  status: number,
  responseIssuedAt: string,
  keyId: string,
  responseRaw: string,
): string {
  return [
    'qfj.riya-lead-rescue.response.http.sig.v1',
    'POST',
    RIYA_LEAD_RESCUE_PATH,
    request.audience,
    request.caller,
    request.requestId,
    digest(requestRaw),
    String(status),
    responseIssuedAt,
    keyId,
    digest(responseRaw),
  ].join('\n');
}
function signature(key: ServiceKey, value: string): string {
  if (
    !keyPattern.test(key.keyId) ||
    key.key.type !== 'private' ||
    key.key.asymmetricKeyType !== 'ed25519'
  )
    throw new Error('lead-rescue-signing-key-invalid');
  return sign(null, Buffer.from(value, 'utf8'), key.key).toString('base64url');
}
function validSignature(
  key: KeyObject | undefined,
  sig: string | undefined,
  value: string,
): boolean {
  if (
    key?.type !== 'public' ||
    key.asymmetricKeyType !== 'ed25519' ||
    !sig ||
    !/^[A-Za-z0-9_-]{86}$/u.test(sig)
  )
    return false;
  try {
    const bytes = Buffer.from(sig, 'base64url');
    return (
      bytes.toString('base64url') === sig && verify(null, Buffer.from(value, 'utf8'), key, bytes)
    );
  } catch {
    return false;
  }
}
function parseRaw(raw: string): unknown {
  if (Buffer.byteLength(raw, 'utf8') > RIYA_LEAD_RESCUE_MAX_BYTES)
    throw new Error('lead-rescue-body-limit');
  const parsed: unknown = JSON.parse(raw);
  // Core serializes with JSON.stringify. Reject duplicates and alternate byte
  // representations instead of accepting ambiguous cross-parser contracts.
  if (JSON.stringify(parsed) !== raw) throw new Error('lead-rescue-noncanonical-body');
  return parsed;
}
export function signLeadRescueRequest(body: LeadRescueRequest, key: ServiceKey) {
  const raw = JSON.stringify(leadRescueRequest.parse(body));
  return {
    raw,
    headers: {
      'content-type': 'application/json',
      'x-qfj-key-id': key.keyId,
      'x-qfj-signature': signature(key, leadRescueRequestSigningInput(body, key.keyId, raw)),
    },
  };
}
function signResponse(
  request: LeadRescueRequest,
  requestRaw: string,
  status: number,
  body: LeadRescueResponse,
  key: ServiceKey,
): SignedResult {
  const raw = JSON.stringify(leadRescueResponse.parse(body));
  return {
    status,
    raw,
    headers: {
      'content-type': 'application/json',
      'x-qfj-key-id': key.keyId,
      'x-qfj-response-issued-at': body.issuedAt,
      'x-qfj-response-signature': signature(
        key,
        leadRescueResponseSigningInput(request, requestRaw, status, body.issuedAt, key.keyId, raw),
      ),
    },
  };
}
export function verifyLeadRescueResponse(input: {
  request: LeadRescueRequest;
  requestRaw: string;
  status: number;
  raw: string;
  headers: SignedHeaders;
  keys: readonly ServiceKey[];
  nowMs: number;
}): LeadRescueResponse {
  const body = leadRescueResponse.parse(parseRaw(input.raw));
  const keyId = input.headers['x-qfj-key-id'] ?? '';
  const key = input.keys.find((item) => item.keyId === keyId)?.key;
  const issued = Date.parse(body.issuedAt);
  const expectedStatus =
    body.outcome === 'ERROR'
      ? { REQUEST_EXPIRED: 408, CHANNEL_DISABLED: 403, REPLAY: 409 }[body.error.code]
      : 200;
  if (
    input.status !== expectedStatus ||
    body.requestId !== input.request.requestId ||
    body.leadRef !== input.request.leadRef ||
    body.issuedAt !== input.headers['x-qfj-response-issued-at'] ||
    Math.abs(issued - input.nowMs) > 30000 ||
    issued < Date.parse(input.request.issuedAt) - 1000 ||
    (body.outcome !== 'ERROR' &&
      (issued >= Date.parse(input.request.deadlineAt) ||
        input.nowMs >= Date.parse(input.request.deadlineAt))) ||
    !keyPattern.test(keyId) ||
    !validSignature(
      key,
      input.headers['x-qfj-response-signature'],
      leadRescueResponseSigningInput(
        input.request,
        input.requestRaw,
        input.status,
        body.issuedAt,
        keyId,
        input.raw,
      ),
    )
  )
    throw new Error('lead-rescue-response-refused');
  return body;
}

/** Authenticated deterministic classification; no identity, writes, providers or catalog reads. */
export function admitLeadRescue(input: {
  raw: string;
  headers: SignedHeaders;
  config: GatewayConfig;
  replayGuard: ReplayGuard;
  now: Date;
  clock?: () => Date;
}): SignedResult {
  const unbound = (status: number): SignedResult => ({
    status,
    raw: JSON.stringify({ error: 'invalid_request' }),
    headers: {},
  });
  let request: LeadRescueRequest;
  try {
    request = leadRescueRequest.parse(parseRaw(input.raw));
  } catch {
    return unbound(400);
  }
  const keyId = input.headers['x-qfj-key-id'] ?? '';
  const key = input.config.verificationKeys.find((item) => item.keyId === keyId)?.publicKey;
  if (
    !keyPattern.test(keyId) ||
    !validSignature(
      key,
      input.headers['x-qfj-signature'],
      leadRescueRequestSigningInput(request, keyId, input.raw),
    )
  )
    return unbound(401);
  const clock = input.clock ?? (() => input.now);
  const response = {
    protocol: request.protocol,
    version: request.version,
    requestId: request.requestId,
    issuedAt: input.now.toISOString(),
    tenantId: request.tenantId,
    actor: request.actor,
    channel: request.channel,
    leadRef: request.leadRef,
    caller: 'qf-jarvis',
    audience: 'quickfurno-core',
  } as const;
  const respond = (status: number, body: LeadRescueResponse) =>
    signResponse(
      request,
      input.raw,
      status,
      { ...body, issuedAt: clock().toISOString() },
      {
        keyId: input.config.signingKey.keyId,
        key: input.config.signingKey.privateKey,
      },
    );
  const error = (status: number, code: ErrorCode) =>
    respond(status, {
      ...response,
      outcome: 'ERROR',
      error: { code, retryable: false },
    });
  const now = input.now.getTime();
  const issued = Date.parse(request.issuedAt);
  const deadline = Date.parse(request.deadlineAt);
  if (
    Math.abs(issued - now) > Math.min(30000, input.config.maxClockSkewMs) ||
    deadline <= now ||
    deadline <= issued ||
    deadline - issued > 15000 ||
    Math.abs(Date.parse(request.nowIst) - issued) > 1000
  )
    return error(408, 'REQUEST_EXPIRED');
  if (input.config.riyaLeadRescueEnabled !== true) return error(403, 'CHANNEL_DISABLED');
  if (!input.replayGuard.claim('riya-lead-rescue:' + request.requestId, now))
    return error(409, 'REPLAY');
  const decision = decideLeadRescue({
    ...request,
    nowIst: new Date(clock().getTime() + 330 * 60000).toISOString().replace('Z', '+05:30'),
  });
  if (clock().getTime() >= deadline) return error(408, 'REQUEST_EXPIRED');
  return respond(200, { ...response, outcome: 'DECISION', ...decision });
}
