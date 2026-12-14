import { createHash, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import {
  decidePreregistration,
  CATALOG_FALLBACK_CITATION,
  preregistrationCitations,
} from './anisha-preregistration-knowledge.js';
import { adEntryFields, adEntryLanguage, adEntrySignupWelcome } from './anisha-ad-entry.js';
import type { VendorCatalogReader } from './vendor-catalog.js';
import type { GatewayConfig } from './config.js';
import type { ReplayGuard } from './replay-cache.js';
import type { ServiceKey, SignedHeaders } from './vendor-support-contract.js';

export const ANISHA_PREREGISTRATION_PATH = '/v1/anisha/preregistration/turn';
export const ANISHA_PREREGISTRATION_MAX_BYTES = 32768;
const protocol = 'qfj.anisha-preregistration';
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
const common = {
  protocol: z.literal(protocol),
  version: z.literal(1),
  requestId,
  issuedAt: instant,
  tenantId: z.literal('quickfurno'),
  actor: z.literal('ANISHA'),
  channel: z.literal('WHATSAPP'),
  subjectStatus: z.literal('UNREGISTERED'),
};
export const preregistrationRequest = z
  .strictObject({
    ...common,
    caller: z.literal('quickfurno-core'),
    audience: z.literal('qf-jarvis'),
    deadlineAt: instant,
    message: text(4096),
    ...adEntryFields,
    history: z
      .array(
        z.strictObject({
          role: z.enum(['SENDER', 'ANISHA']),
          text: text(4096),
        }),
      )
      .max(10)
      .refine((rows) => rows.reduce((length, row) => length + row.text.length, 0) <= 6000),
    languageHint: z.enum(['EN', 'HI', 'HINGLISH', 'UNKNOWN']),
  })
  .refine(
    (body) =>
      body.message.length + body.history.reduce((length, row) => length + row.text.length, 0) <=
      10096,
  );
const responseBase = {
  ...common,
  caller: z.literal('qf-jarvis'),
  audience: z.literal('quickfurno-core'),
};
const citation = z.string().refine((id) => preregistrationCitations.includes(id));
export const preregistrationResponse = z.discriminatedUnion('outcome', [
  z.strictObject({
    ...responseBase,
    outcome: z.literal('TEXT'),
    reply: z.strictObject({
      kind: z.literal('TEXT'),
      text: text(670),
      citations: z
        .array(citation)
        .min(1)
        .max(8)
        .refine((items) => new Set(items).size === items.length),
    }),
  }),
  z.strictObject({
    ...responseBase,
    outcome: z.literal('HANDOVER_TO_HUMAN'),
    handover: z.strictObject({
      kind: z.literal('HANDOVER_TO_HUMAN'),
      reason: z.enum(['VENDOR_REQUEST', 'ESCALATION_REQUIRED', 'UNRESOLVED']),
    }),
  }),
  z.strictObject({
    ...responseBase,
    outcome: z.literal('ERROR'),
    error: z.strictObject({
      code: z.enum(['REQUEST_EXPIRED', 'CHANNEL_DISABLED', 'REPLAY']),
      retryable: z.literal(false),
    }),
  }),
]);
export type PreregistrationRequest = z.infer<typeof preregistrationRequest>;
export type PreregistrationResponse = z.infer<typeof preregistrationResponse>;
type ErrorCode = Extract<PreregistrationResponse, { outcome: 'ERROR' }>['error']['code'];
interface SignedResult {
  status: number;
  raw: string;
  headers: SignedHeaders;
}
const keyPattern = /^[A-Za-z0-9._:-]{1,64}$/u;

function digest(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('base64url');
}
export function preregistrationRequestSigningInput(
  body: PreregistrationRequest,
  keyId: string,
  raw: string,
): string {
  return [
    'qfj.anisha-preregistration.request.http.sig.v1',
    'POST',
    ANISHA_PREREGISTRATION_PATH,
    body.caller,
    body.audience,
    body.requestId,
    body.issuedAt,
    keyId,
    digest(raw),
  ].join('\n');
}
export function preregistrationResponseSigningInput(
  request: PreregistrationRequest,
  requestRaw: string,
  status: number,
  responseIssuedAt: string,
  keyId: string,
  responseRaw: string,
): string {
  return [
    'qfj.anisha-preregistration.response.http.sig.v1',
    'POST',
    ANISHA_PREREGISTRATION_PATH,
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
    throw new Error('preregistration-signing-key-invalid');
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
  if (Buffer.byteLength(raw, 'utf8') > ANISHA_PREREGISTRATION_MAX_BYTES)
    throw new Error('preregistration-body-limit');
  const parsed: unknown = JSON.parse(raw);
  // Core serializes with JSON.stringify. Reject duplicates and alternate byte
  // representations instead of accepting ambiguous cross-parser contracts.
  if (JSON.stringify(parsed) !== raw) throw new Error('preregistration-noncanonical-body');
  return parsed;
}
export function signPreregistrationRequest(body: PreregistrationRequest, key: ServiceKey) {
  const raw = JSON.stringify(preregistrationRequest.parse(body));
  return {
    raw,
    headers: {
      'content-type': 'application/json',
      'x-qfj-key-id': key.keyId,
      'x-qfj-signature': signature(key, preregistrationRequestSigningInput(body, key.keyId, raw)),
    },
  };
}
function signResponse(
  request: PreregistrationRequest,
  requestRaw: string,
  status: number,
  body: PreregistrationResponse,
  key: ServiceKey,
): SignedResult {
  const raw = JSON.stringify(preregistrationResponse.parse(body));
  return {
    status,
    raw,
    headers: {
      'content-type': 'application/json',
      'x-qfj-key-id': key.keyId,
      'x-qfj-response-issued-at': body.issuedAt,
      'x-qfj-response-signature': signature(
        key,
        preregistrationResponseSigningInput(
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
export function verifyPreregistrationResponse(input: {
  request: PreregistrationRequest;
  requestRaw: string;
  status: number;
  raw: string;
  headers: SignedHeaders;
  keys: readonly ServiceKey[];
  nowMs: number;
}): PreregistrationResponse {
  const body = preregistrationResponse.parse(parseRaw(input.raw));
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
      preregistrationResponseSigningInput(
        input.request,
        input.requestRaw,
        input.status,
        body.issuedAt,
        keyId,
        input.raw,
      ),
    )
  )
    throw new Error('preregistration-response-refused');
  return body;
}

/** Authenticated ingress; public reference catalog only, no identity/account reads or provider access. */
export async function admitPreregistration(input: {
  raw: string;
  headers: SignedHeaders;
  config: GatewayConfig;
  replayGuard: ReplayGuard;
  now: Date;
  clock?: () => Date;
  catalogReader?: VendorCatalogReader;
}): Promise<SignedResult> {
  const unbound = (status: number): SignedResult => ({
    status,
    raw: JSON.stringify({ error: 'invalid_request' }),
    headers: {},
  });
  let request: PreregistrationRequest;
  try {
    request = preregistrationRequest.parse(parseRaw(input.raw));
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
      preregistrationRequestSigningInput(request, keyId, input.raw),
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
    subjectStatus: request.subjectStatus,
    caller: 'qf-jarvis',
    audience: 'quickfurno-core',
  } as const;
  const respond = (status: number, body: PreregistrationResponse) =>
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
    deadline - issued > 20000
  )
    return error(408, 'REQUEST_EXPIRED');
  if (input.config.anishaPreregistrationEnabled !== true) return error(403, 'CHANNEL_DISABLED');
  if (!input.replayGuard.claim('anisha-preregistration:' + request.requestId, now))
    return error(409, 'REPLAY');
  // This branch is reachable only after signature, scope, deadline and replay checks.
  const languageHint = request.languageHint === 'UNKNOWN' ? undefined : request.languageHint;
  const welcome =
    input.config.anishaAdEntryWelcomeEnabled === true &&
    request.ad_entry === true &&
    !request.history.some((row) => row.role === 'ANISHA')
      ? adEntrySignupWelcome(request.message, adEntryLanguage(request.message, languageHint))
      : null;
  if (welcome !== null)
    return respond(200, { ...response, outcome: 'TEXT', reply: { kind: 'TEXT', ...welcome } });
  let decision = decidePreregistration(request);
  if (
    decision.kind === 'TEXT' &&
    decision.citations.includes(CATALOG_FALLBACK_CITATION) &&
    input.catalogReader !== undefined
  ) {
    // Only a fully admitted, recognized question can trigger the reference read.
    let catalog = null;
    try {
      catalog = await input.catalogReader.read(deadline);
    } catch {
      /* no stale catalog or guessed prices */
    }
    if (clock().getTime() >= deadline) return error(408, 'REQUEST_EXPIRED');
    decision = decidePreregistration(request, catalog);
  }
  if (clock().getTime() >= deadline) return error(408, 'REQUEST_EXPIRED');
  if (decision.kind === 'TEXT')
    return respond(200, { ...response, outcome: 'TEXT', reply: decision });
  return respond(200, { ...response, outcome: 'HANDOVER_TO_HUMAN', handover: decision });
}
