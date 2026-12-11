import { createHash, createPublicKey, randomUUID, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { verifyJourneyProjection } from './vendor-journey.js';
import {
  bindingSchema,
  registry,
  toolIds,
  toolId,
  uuid,
  instant,
  digest,
  revision,
  type CoreToolBinding,
  type CoreToolId,
  type CoreToolParameters,
  type CoreToolData,
} from './projections.js';

export { bindingSchema, registry, toolIds };
export {
  ANISHA_JOURNEY_STAGES,
  ANISHA_NEXT_STEPS,
  VENDOR_JOURNEY_SCHEMA,
  vendorJourneySchema,
  verifyJourneyProjection,
} from './vendor-journey.js';
export type { VendorJourneyCard } from './vendor-journey.js';
export type { CoreToolBinding, CoreToolId, CoreToolParameters, CoreToolData };
export const PROTOCOL = 'qfj.core-tools.v1' as const;
export const PATH = '/api/internal/jarvis/core-tools/v1/invoke' as const;
export const DEFAULT_ENABLED = false;
export const MAX_WIRE_BYTES = 524288;
export const MAX_DEADLINE_MS = 15000;
const CLOCK_SKEW_MS = 30000;
const KEY_ID = /^[A-Za-z0-9._:-]{1,64}$/u;
const fail = (): never => {
  throw new Error('core-tools-v1-refused');
};
const kind = z.enum(['READ', 'PROPOSE']);
const errorCode = z.enum([
  'INVALID_CONTRACT',
  'AUTHENTICATION_FAILED',
  'CHANNEL_DISABLED',
  'IDENTITY_MISMATCH',
  'SUBJECT_BLOCKED',
  'STALE_REVISION',
  'REQUEST_EXPIRED',
  'REPLAY',
  'RATE_LIMITED',
  'UNAVAILABLE',
  'POLICY_REFUSED',
]);
const header = z.strictObject({
  protocol: z.literal(PROTOCOL),
  version: z.literal(1),
  requestId: uuid,
  issuedAt: instant,
  binding: bindingSchema,
  toolId,
});
export const selectionSchema = z
  .strictObject({ toolId, parameters: z.unknown() })
  .superRefine((x, ctx) => {
    if (!registry[x.toolId].parameters.safeParse(x.parameters).success)
      ctx.addIssue({ code: 'custom', message: 'parameters-refused' });
  });
export type CoreToolSelection<T extends CoreToolId = CoreToolId> = {
  [K in T]: { toolId: K; parameters: CoreToolParameters<K> };
}[T];
export const requestSchema = z
  .strictObject({
    ...header.shape,
    caller: z.literal('qf-jarvis'),
    audience: z.literal('quickfurno-core'),
    deadlineAt: instant,
    kind,
    parameters: z.unknown(),
    idempotencyKey: digest.optional(),
  })
  .superRefine((x, ctx) => {
    const t = registry[x.toolId];
    if (
      x.kind !== t.kind ||
      x.binding.actor !== t.actor ||
      (x.binding.subject.kind === 'PROSPECT' &&
        !['READ_VENDOR_JOURNEY', 'REQUEST_PACK_CARDS'].includes(x.toolId)) ||
      ([
        'READ_VENDOR_PROFILE',
        'READ_LEAD_CLAIMS',
        'READ_VENDOR_JOURNEY',
        'REQUEST_PACK_CARDS',
        'REQUEST_TEAM_CALLBACK',
        'OPEN_LEAD_CLAIM',
      ].includes(x.toolId) &&
        x.binding.channel !== 'WHATSAPP') ||
      !t.parameters.safeParse(x.parameters).success ||
      (x.kind === 'PROPOSE') !== (x.idempotencyKey !== undefined)
    )
      ctx.addIssue({ code: 'custom', message: 'tool-scope-refused' });
  });
export type CoreToolRequest = z.infer<typeof requestSchema>;
const responseCommon = {
  ...header.shape,
  caller: z.literal('quickfurno-core'),
  audience: z.literal('qf-jarvis'),
};
export const responseSchema = z
  .discriminatedUnion('outcome', [
    z.strictObject({
      ...responseCommon,
      outcome: z.literal('OK'),
      kind: z.literal('READ'),
      revision,
      receiptId: uuid,
      observedAt: instant,
      data: z.unknown(),
    }),
    z.strictObject({
      ...responseCommon,
      outcome: z.literal('PENDING'),
      kind: z.literal('PROPOSE'),
      revision,
      receiptId: uuid,
      observedAt: instant,
      idempotencyKey: digest,
      data: z.unknown(),
    }),
    z.strictObject({
      ...responseCommon,
      outcome: z.literal('ERROR'),
      kind,
      error: z.strictObject({ code: errorCode, retryable: z.literal(false) }),
    }),
  ])
  .superRefine((x, ctx) => {
    const t = registry[x.toolId];
    if (
      x.kind !== t.kind ||
      x.binding.actor !== t.actor ||
      (x.binding.subject.kind === 'PROSPECT' &&
        !['READ_VENDOR_JOURNEY', 'REQUEST_PACK_CARDS'].includes(x.toolId)) ||
      (x.outcome !== 'ERROR' && !t.data.safeParse(x.data).success)
    )
      ctx.addIssue({ code: 'custom', message: 'result-refused' });
  });
export type CoreToolResponse = z.infer<typeof responseSchema>;
export type CoreToolResult<T extends CoreToolId> = CoreToolData<T>;
export interface Key {
  readonly keyId: string;
  readonly key: KeyObject;
}
export type SignedHeaders = Readonly<Record<string, string>>;
export interface Wire {
  readonly raw: string;
  readonly headers: SignedHeaders;
}
const hash = (x: string | Uint8Array) => createHash('sha256').update(x).digest('base64url');
function parseRaw(raw: string): unknown {
  if (Buffer.byteLength(raw, 'utf8') > MAX_WIRE_BYTES) fail();
  const value: unknown = JSON.parse(raw);
  // Canonical compact UTF-8 JSON. Reject duplicate keys, alternate escapes and whitespace.
  if (JSON.stringify(value) !== raw) fail();
  return value;
}
function fingerprint(k: Key): string {
  if (!KEY_ID.test(k.keyId) || k.key.asymmetricKeyType !== 'ed25519') return fail();
  const pub = k.key.type === 'private' ? createPublicKey(k.key) : k.key;
  if (pub.type !== 'public') return fail();
  return hash(pub.export({ type: 'spki', format: 'der' }));
}
export function assertDistinctRoleKeys(
  requestKeys: readonly Key[],
  responseKeys: readonly Key[],
): void {
  if (
    requestKeys.length < 1 ||
    requestKeys.length > 4 ||
    responseKeys.length < 1 ||
    responseKeys.length > 4
  )
    fail();
  const keys = [...requestKeys, ...responseKeys];
  if (
    new Set(keys.map((k) => k.keyId)).size !== keys.length ||
    new Set(keys.map(fingerprint)).size !== keys.length
  )
    fail();
}
export function requestSigningInput(body: CoreToolRequest, keyId: string, raw: string): string {
  return [
    PROTOCOL + '.request.http.sig.v1',
    'POST',
    PATH,
    body.caller,
    body.audience,
    body.requestId,
    body.issuedAt,
    keyId,
    hash(raw),
  ].join('\n');
}
export function responseSigningInput(
  request: CoreToolRequest,
  requestRaw: string,
  status: number,
  issuedAt: string,
  keyId: string,
  raw: string,
): string {
  return [
    PROTOCOL + '.response.http.sig.v1',
    'POST',
    PATH,
    request.audience,
    request.caller,
    request.requestId,
    hash(requestRaw),
    String(status),
    issuedAt,
    keyId,
    hash(raw),
  ].join('\n');
}
function signed(key: Key, content: string): string {
  fingerprint(key);
  if (key.key.type !== 'private') return fail();
  return sign(null, Buffer.from(content, 'utf8'), key.key).toString('base64url');
}
function verified(
  keys: readonly Key[],
  id: string | undefined,
  sig: string | undefined,
  content: string,
): boolean {
  if (!id || !KEY_ID.test(id) || !sig || !/^[A-Za-z0-9_-]{86}$/u.test(sig)) return false;
  const signature = Buffer.from(sig, 'base64url');
  if (signature.length !== 64 || signature.toString('base64url') !== sig) return false;
  const matches = keys.filter((k) => k.keyId === id);
  const k = matches[0];
  if (matches.length !== 1 || k?.key.type !== 'public' || k.key.asymmetricKeyType !== 'ed25519')
    return false;
  return verify(null, Buffer.from(content, 'utf8'), k.key, signature);
}
function sameBinding(a: CoreToolBinding, b: CoreToolBinding): boolean {
  // Parsing canonicalizes property order. No subject comes from tool parameters.
  return JSON.stringify(bindingSchema.parse(a)) === JSON.stringify(bindingSchema.parse(b));
}
function assertRequestTime(body: CoreToolRequest, now: number): void {
  const issued = Date.parse(body.issuedAt),
    deadline = Date.parse(body.deadlineAt);
  if (
    !Number.isFinite(now) ||
    Math.abs(now - issued) > CLOCK_SKEW_MS ||
    deadline <= now ||
    deadline <= issued ||
    deadline - issued > MAX_DEADLINE_MS
  )
    fail();
}
function proposalKey(binding: CoreToolBinding, tool: CoreToolId, parameters: unknown): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        PROTOCOL,
        binding.tenantId,
        binding.actor,
        binding.subject,
        binding.conversationId,
        binding.inboundMessageId,
        tool,
        parameters,
      ]),
    )
    .digest('hex');
}
export function buildRequest(
  binding: CoreToolBinding,
  selection: unknown,
  now: number,
  deadline: number,
  requestId = randomUUID(),
): CoreToolRequest {
  const b = bindingSchema.parse(binding);
  const c = selectionSchema.parse(selection);
  const k = registry[c.toolId].kind;
  const parameters = registry[c.toolId].parameters.parse(c.parameters);
  const body = requestSchema.parse({
    protocol: PROTOCOL,
    version: 1,
    requestId,
    issuedAt: new Date(now).toISOString(),
    caller: 'qf-jarvis',
    audience: 'quickfurno-core',
    binding: b,
    toolId: c.toolId,
    kind: k,
    parameters,
    deadlineAt: new Date(deadline).toISOString(),
    ...(k === 'PROPOSE' ? { idempotencyKey: proposalKey(b, c.toolId, parameters) } : {}),
  });
  assertRequestTime(body, now);
  return body;
}
export function signRequest(body: CoreToolRequest, key: Key): Wire {
  const parsed = requestSchema.parse(body);
  const raw = JSON.stringify(parsed);
  parseRaw(raw);
  return {
    raw,
    headers: {
      'content-type': 'application/json',
      'x-qfj-key-id': key.keyId,
      'x-qfj-signature': signed(key, requestSigningInput(parsed, key.keyId, raw)),
    },
  };
}
export function verifyRequest(
  raw: string,
  headers: SignedHeaders,
  keys: readonly Key[],
  now: number,
): CoreToolRequest {
  const b = requestSchema.parse(parseRaw(raw));
  assertRequestTime(b, now);
  if (
    !verified(
      keys,
      headers['x-qfj-key-id'],
      headers['x-qfj-signature'],
      requestSigningInput(b, headers['x-qfj-key-id'] ?? '', raw),
    )
  )
    fail();
  if (
    b.kind === 'PROPOSE' &&
    b.idempotencyKey !==
      proposalKey(b.binding, b.toolId, registry[b.toolId].parameters.parse(b.parameters))
  )
    fail();
  return b;
}
/** The Core receiver MUST supply an atomic durable replay port shared across processes.
 * No in-memory production default. Claim is tenant/request, not key ID, so rotation cannot replay.
 */
export interface ReplayClaim {
  claim(input: {
    tenantId: 'quickfurno';
    requestId: string;
    expiresAtMs: number;
  }): Promise<boolean>;
}
export async function admitRequest(input: {
  enabled?: boolean;
  raw: string;
  headers: SignedHeaders;
  requestKeys: readonly Key[];
  responseKeys: readonly Key[];
  verifiedBinding: CoreToolBinding;
  now: number;
  replay: ReplayClaim;
}): Promise<CoreToolRequest> {
  if (input.enabled !== true) fail();
  assertDistinctRoleKeys(input.requestKeys, input.responseKeys);
  const b = verifyRequest(input.raw, input.headers, input.requestKeys, input.now);
  // This independent binding must be resolved by Core from authenticated conversation state.
  if (!sameBinding(b.binding, input.verifiedBinding)) fail();
  if (
    !(await input.replay.claim({
      tenantId: 'quickfurno',
      requestId: b.requestId,
      expiresAtMs: Math.max(Date.parse(b.deadlineAt), Date.parse(b.issuedAt) + CLOCK_SKEW_MS) + 1,
    }))
  )
    fail();
  return b;
}
function assertResponse(
  request: CoreToolRequest,
  status: number,
  b: CoreToolResponse,
  now: number,
): void {
  assertRequestTime(request, now);
  const issued = Date.parse(b.issuedAt);
  if (
    b.requestId !== request.requestId ||
    b.toolId !== request.toolId ||
    b.kind !== request.kind ||
    !sameBinding(b.binding, request.binding) ||
    Math.abs(issued - now) > CLOCK_SKEW_MS ||
    issued < Date.parse(request.issuedAt) - 1000 ||
    issued > now + 1000
  )
    fail();
  if (b.outcome === 'ERROR') {
    if (!Number.isInteger(status) || status < 400 || status >= 600) fail();
    return;
  }
  if (
    status !== (b.outcome === 'OK' ? 200 : 202) ||
    b.revision !== request.binding.expectedRevision
  )
    fail();
  const seen = Date.parse(b.observedAt);
  if (seen > now + 1000 || now - seen > 30000 || seen > issued + 1000) fail();
  if (b.outcome === 'PENDING' && b.idempotencyKey !== request.idempotencyKey) fail();
  const data = registry[b.toolId].data.parse(b.data);
  const params = registry[request.toolId].parameters.parse(request.parameters);
  if ('items' in data && 'limit' in params && data.items.length > (params.limit ?? 10)) fail();
  if (data.readType === 'READ_VENDOR_JOURNEY') {
    const card = verifyJourneyProjection(data.journey, request.binding.expectedRevision, now);
    if (card === null) return fail();
    if (request.binding.subject.kind === 'PROSPECT') {
      if (
        !card.whatsapp_verified ||
        !['UNREGISTERED', 'DRAFT'].includes(card.stage) ||
        card.credits !== null ||
        card.recent_leads !== null ||
        card.open_claims.length !== 0 ||
        card.open_tickets.length !== 0 ||
        card.purchase_allowed
      )
        fail();
    } else if (card.stage === 'UNREGISTERED') fail();
  }
  if (data.readType === 'READ_VENDOR_CATALOG') {
    const generated = Date.parse(data.catalog.generatedAt);
    if (generated > now + 1000 || now - generated >= 60000) fail();
  }
  if (data.readType === 'READ_CLIENT_CALL_WINDOW' && data.window !== null) {
    const start = Date.parse(data.window.startAt),
      end = Date.parse(data.window.endAt);
    const localStart = new Date(start + 330 * 60000).toISOString(),
      localEnd = new Date(end + 330 * 60000).toISOString();
    if (
      end <= start ||
      end <= now ||
      localStart.slice(0, 10) !== localEnd.slice(0, 10) ||
      localStart.slice(11, 23) < '09:00:00.000' ||
      localEnd.slice(11, 23) > '21:00:00.000'
    )
      fail();
  }
}
export function signResponse(
  request: CoreToolRequest,
  requestRaw: string,
  status: number,
  body: CoreToolResponse,
  key: Key,
  now: number,
): Wire {
  const b = responseSchema.parse(body);
  if (
    !sameBinding(requestSchema.parse(parseRaw(requestRaw)).binding, request.binding) ||
    JSON.stringify(requestSchema.parse(parseRaw(requestRaw))) !== JSON.stringify(request)
  )
    fail();
  assertResponse(request, status, b, now);
  const raw = JSON.stringify(b);
  parseRaw(raw);
  return {
    raw,
    headers: {
      'content-type': 'application/json',
      'x-qfj-key-id': key.keyId,
      'x-qfj-response-issued-at': b.issuedAt,
      'x-qfj-response-signature': signed(
        key,
        responseSigningInput(request, requestRaw, status, b.issuedAt, key.keyId, raw),
      ),
    },
  };
}
export function verifyResponse(
  request: CoreToolRequest,
  requestRaw: string,
  status: number,
  raw: string,
  headers: SignedHeaders,
  keys: readonly Key[],
  now: number,
): CoreToolResponse {
  const b = responseSchema.parse(parseRaw(raw));
  assertResponse(request, status, b, now);
  if (
    b.issuedAt !== headers['x-qfj-response-issued-at'] ||
    !verified(
      keys,
      headers['x-qfj-key-id'],
      headers['x-qfj-response-signature'],
      responseSigningInput(
        request,
        requestRaw,
        status,
        b.issuedAt,
        headers['x-qfj-key-id'] ?? '',
        raw,
      ),
    )
  )
    fail();
  return b;
}
/** Draft client only. Not registered in a worker/model tool list; explicit OFF by default.
 * Callers inject an authenticated, bounded HTTPS POST adapter and a verified Core binding.
 * No provider, secret, DB or messaging API is accessible here.
 */
export function createCoreToolsClient(config: {
  enabled?: boolean;
  requestKey: Key;
  responseKeys: readonly Key[];
  clock: () => number;
  post: (wire: Wire, deadlineMs: number) => Promise<Wire & { status: number }>;
}) {
  return Object.freeze({
    async invoke(
      binding: CoreToolBinding,
      selection: unknown,
      deadlineMs: number,
    ): Promise<CoreToolResponse> {
      if (config.enabled !== true) fail();
      assertDistinctRoleKeys([config.requestKey], config.responseKeys);
      const request = buildRequest(binding, selection, config.clock(), deadlineMs);
      const wire = signRequest(request, config.requestKey);
      const response = await config.post(wire, deadlineMs);
      return verifyResponse(
        request,
        wire.raw,
        response.status,
        response.raw,
        response.headers,
        config.responseKeys,
        config.clock(),
      );
    },
  });
}
/** Machine-readable contract export. Refinements, role and signature/time checks remain mandatory;
 * JSON Schema alone cannot express authenticated binding, replay or freshness.
 */
export function generateSchemas() {
  return {
    protocol: PROTOCOL,
    path: PATH,
    defaultEnabled: DEFAULT_ENABLED,
    binding: z.toJSONSchema(bindingSchema),
    selection: z.toJSONSchema(selectionSchema),
    request: z.toJSONSchema(requestSchema),
    response: z.toJSONSchema(responseSchema),
    tools: Object.fromEntries(
      toolIds.map((id) => [
        id,
        {
          kind: registry[id].kind,
          actor: registry[id].actor,
          parameters: z.toJSONSchema(registry[id].parameters),
          data: z.toJSONSchema(registry[id].data),
        },
      ]),
    ),
  };
}
