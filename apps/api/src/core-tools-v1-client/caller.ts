import { createHash, createPublicKey, randomUUID, type KeyObject } from 'node:crypto';
import {
  buildRequest,
  signRequest,
  verifyResponse,
  PATH,
  MAX_WIRE_BYTES,
  MAX_DEADLINE_MS,
  type CoreToolBinding,
  type CoreToolRequest,
  type CoreToolResponse,
  type CoreToolData,
  type Key,
  type Wire,
} from '@qf-jarvis/core-tools-v1';
import type { TurnBinding } from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import { z } from 'zod';
import { createCoreLoopScope, type CoreLoopConfig, type LoopToolId } from './bounded-scope.js';

export type RuntimeEnvironment = 'local' | 'staging' | 'production';
export type CoreToolsMode = 'OFF' | RuntimeEnvironment;
export const topics = Object.freeze([
  'PAYMENT_CREDITS',
  'BAD_LEAD',
  'PROFILE_VERIFICATION',
  'TECHNICAL_PROBLEM',
  'OTHER',
] as const);
const clientStatus = z.strictObject({
  toolId: z.literal('READ_CLIENT_ENQUIRY_STATUS'),
  parameters: z.strictObject({}),
});
const clientWindow = z.strictObject({
  toolId: z.literal('READ_CLIENT_CALL_WINDOW'),
  parameters: z.strictObject({}),
});
const vendorProposal = z.strictObject({
  toolId: z.literal('OPEN_SUPPORT_TICKET'),
  parameters: z.strictObject({ topic: z.enum(topics) }),
});
const selectionSchema = z.discriminatedUnion('toolId', [
  clientStatus,
  clientWindow,
  vendorProposal,
]);
export type Selection = z.infer<typeof selectionSchema>;
export type SelectionId = Selection['toolId'];
export type CoreToolsFlags = Readonly<Partial<Record<SelectionId, boolean>>>;
export interface RoleIdentity {
  readonly keyId: string;
  readonly spkiSha256: string;
}
const fixtureFingerprints = new Set([
  '733fd76bb671a3af781fdb872cd800dc36d3131aaf1c8a7b01b862894908c385',
  'cace2230c440dadacc74ac2e508fdb20cc865a027730435451641dfb285bf2ea',
]);
const KEY_ID = /^[A-Za-z0-9._:-]{1,64}$/u;
const SHA = /^[0-9a-f]{64}$/u;
const refuseConfig = (): never => {
  throw new Error('core-tools-config-refused');
};
export function publicIdentity(keyId: string, key: KeyObject): RoleIdentity {
  if (!KEY_ID.test(keyId) || key.asymmetricKeyType !== 'ed25519') return refuseConfig();
  const publicKey = key.type === 'private' ? createPublicKey(key) : key;
  if (publicKey.type !== 'public') return refuseConfig();
  return Object.freeze({
    keyId,
    spkiSha256: createHash('sha256')
      .update(publicKey.export({ type: 'spki', format: 'der' }))
      .digest('hex'),
  });
}
export function assertCallerKeySeparation(
  request: Key,
  responses: readonly Key[],
  otherRoles: readonly RoleIdentity[],
): void {
  if (
    request.key.type !== 'private' ||
    responses.length < 1 ||
    responses.length > 4 ||
    responses.some((entry) => entry.key.type !== 'public') ||
    otherRoles.length < 1 ||
    otherRoles.some((entry) => !KEY_ID.test(entry.keyId) || !SHA.test(entry.spkiSha256))
  )
    refuseConfig();
  const identities = [request, ...responses].map((entry) => publicIdentity(entry.keyId, entry.key));
  for (const [i, identity] of identities.entries()) {
    if (
      identity.keyId.toUpperCase().startsWith('FIXTURE_CORE_TOOLS_') ||
      fixtureFingerprints.has(identity.spkiSha256) ||
      [...otherRoles, ...identities.slice(0, i)].some(
        (role) => role.keyId === identity.keyId || role.spkiSha256 === identity.spkiSha256,
      )
    )
      refuseConfig();
  }
}
export type CoreToolsPost = (
  url: string,
  init: Readonly<{
    method: 'POST';
    body: string;
    headers: Readonly<Record<string, string>>;
    signal: AbortSignal;
    redirect: 'error';
  }>,
) => Promise<Wire & { status: number }>;

export type CoreToolsOutcome =
  | { readonly kind: 'FACT' | 'PENDING'; readonly text: string }
  | { readonly kind: 'REFUSED'; readonly code: string };
const noData = (code: string): CoreToolsOutcome => Object.freeze({ kind: 'REFUSED', code });
const generic = 'I could not verify this information. Please contact the QuickFurno team for help.';
export const pendingSupportText = "I've passed this to the team for review.";
export function safeCoreToolsReply(result: CoreToolsOutcome): string {
  return result.kind === 'REFUSED' ? generic : result.text;
}

/** The common wire exchange. The production caller always builds and signs its own request.
 * The recorded signed fixtures can exercise the same transport/verifier without fixture private keys.
 */
export async function exchangeCoreToolsResponse(input: {
  readonly endpoint: string;
  readonly request: CoreToolRequest;
  readonly signed: Wire;
  readonly responseKeys: readonly Key[];
  readonly clock: () => number;
  readonly post: CoreToolsPost;
}): Promise<CoreToolResponse | null> {
  try {
    const deadline = Date.parse(input.request.deadlineAt);
    const timeout = deadline - input.clock();
    if (
      !Number.isInteger(timeout) ||
      timeout <= 0 ||
      timeout > MAX_DEADLINE_MS ||
      Buffer.byteLength(input.signed.raw, 'utf8') > MAX_WIRE_BYTES
    )
      return null;
    const wire = await input.post(input.endpoint, {
      method: 'POST',
      body: input.signed.raw,
      headers: input.signed.headers,
      signal: AbortSignal.timeout(timeout),
      redirect: 'error',
    });
    if (
      (wire.status >= 300 && wire.status < 400) ||
      Buffer.byteLength(wire.raw, 'utf8') > MAX_WIRE_BYTES
    )
      return null;
    // An unsigned refusal (including 400/401/404/503) is never interpreted as business data.
    return verifyResponse(
      input.request,
      input.signed.raw,
      wire.status,
      wire.raw,
      wire.headers,
      input.responseKeys,
      input.clock(),
    );
  } catch {
    return null;
  }
}

function render(response: CoreToolResponse): CoreToolsOutcome {
  if (response.outcome === 'ERROR') return noData(response.error.code);
  if (response.toolId === 'READ_CLIENT_ENQUIRY_STATUS' && response.outcome === 'OK') {
    const data = response.data as CoreToolData<'READ_CLIENT_ENQUIRY_STATUS'>;
    const text = {
      RECEIVED: 'Your enquiry has been received.',
      ASSIGNED: 'Your enquiry has been assigned to professionals.',
      CLOSED: 'Your enquiry is closed.',
      UNKNOWN: null,
    }[data.status];
    return text === null ? noData('UNKNOWN_STATUS') : Object.freeze({ kind: 'FACT', text });
  }
  if (response.toolId === 'READ_CLIENT_CALL_WINDOW' && response.outcome === 'OK') {
    const data = response.data as CoreToolData<'READ_CLIENT_CALL_WINDOW'>;
    if (data.window === null) return noData('NO_WINDOW');
    const local = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString();
    const start = local(data.window.startAt);
    const end = local(data.window.endAt);
    return Object.freeze({
      kind: 'FACT',
      text:
        'The recorded call window is ' +
        start.slice(0, 10) +
        ', ' +
        start.slice(11, 16) +
        ' to ' +
        end.slice(11, 16) +
        ' IST. This does not guarantee a call.',
    });
  }
  if (response.toolId === 'OPEN_SUPPORT_TICKET' && response.outcome === 'PENDING')
    return Object.freeze({ kind: 'PENDING', text: pendingSupportText });
  return noData('INVALID_RESPONSE');
}

export interface RiyaCoreTurn {
  readonly assignedActor: string;
  readonly subjectType: string;
  readonly clientLeadId?: string;
  readonly conversationId: string;
  readonly conversationRevision: number;
  readonly inboundMessageId: string;
  readonly turnPurpose?: string;
}
/** A per-turn capability: the only untrusted input to invoke is the closed selection.
 * No binding, credential, raw result, receipt or identifier is returned to the selector.
 */
export interface ScopedCoreSelection {
  readonly available: readonly SelectionId[];
  invoke(selection: unknown, deadlineMs: number): Promise<CoreToolsOutcome>;
}
export interface CoreToolsCaller {
  forAnishaLoop?(
    input: Pick<
      CoreLoopConfig,
      'verifiedBinding' | 'verifiedNumber' | 'eligibleAssignments' | 'deadlineMs'
    >,
  ): ReturnType<typeof createCoreLoopScope>;
  forRiyaTurn(turn: RiyaCoreTurn): ScopedCoreSelection | undefined;
  forVendorTurn(binding: TurnBinding): ScopedCoreSelection | undefined;
}
export interface CoreToolsCallerConfig {
  readonly mode: CoreToolsMode;
  readonly environment: RuntimeEnvironment;
  readonly flags: CoreToolsFlags;
  readonly anishaLoopFlags?: Readonly<Partial<Record<LoopToolId, boolean>>>;
  readonly baseUrl: string;
  readonly clock: () => number;
  readonly post: CoreToolsPost;
  readonly credentials?: {
    readonly requestKey: Key;
    readonly responseKeys: readonly Key[];
    readonly otherRoles: readonly RoleIdentity[];
  };
  readonly requestId?: () => ReturnType<typeof randomUUID>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
export function createCoreToolsCaller(config: CoreToolsCallerConfig): CoreToolsCaller {
  const enabled =
    config.mode !== 'OFF' &&
    config.mode === config.environment &&
    (Object.values(config.flags).some(Boolean) ||
      Object.values(config.anishaLoopFlags ?? {}).some(Boolean));
  const credentials = config.credentials;
  let endpoint = '';
  if (enabled) {
    if (credentials === undefined) return refuseConfig();
    assertCallerKeySeparation(
      credentials.requestKey,
      credentials.responseKeys,
      credentials.otherRoles,
    );
    const base = new URL(config.baseUrl);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
    if (
      !(
        base.protocol === 'https:' ||
        (config.environment === 'local' && local && base.protocol === 'http:')
      ) ||
      base.pathname !== '/' ||
      base.username ||
      base.password ||
      base.search ||
      base.hash
    )
      return refuseConfig();
    if (config.environment === 'production' && base.origin !== 'https://quickfurno.in')
      return refuseConfig();
    endpoint = new URL(PATH, base).toString();
  }
  const scope = (
    binding: CoreToolBinding,
    ids: readonly SelectionId[],
  ): ScopedCoreSelection | undefined => {
    if (!enabled || credentials === undefined) return undefined;
    const available = Object.freeze(ids.filter((id) => config.flags[id] === true));
    if (available.length === 0) return undefined;
    // Freeze a fresh copy, never hold an object controlled by a selector.
    const bound = Object.freeze({
      ...binding,
      subject: Object.freeze({ ...binding.subject }),
    }) as CoreToolBinding;
    let used = false;
    return Object.freeze({
      available,
      async invoke(selection: unknown, deadlineMs: number): Promise<CoreToolsOutcome> {
        if (used) return noData('ALREADY_SELECTED');
        used = true;
        const parsed = selectionSchema.safeParse(selection);
        if (!parsed.success || !available.includes(parsed.data.toolId))
          return noData('INVALID_SELECTION');
        const deadline = Math.min(deadlineMs, config.clock() + MAX_DEADLINE_MS);
        let previous: string | undefined;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const now = config.clock();
            if (!Number.isSafeInteger(deadline) || deadline <= now)
              return noData('DEADLINE_EXCEEDED');
            const requestId = (config.requestId ?? randomUUID)();
            if (requestId === previous) return noData('REPLAY');
            previous = requestId;
            const request = buildRequest(bound, parsed.data, now, deadline, requestId);
            const signed = signRequest(request, credentials.requestKey);
            const response = await exchangeCoreToolsResponse({
              endpoint,
              request,
              signed,
              responseKeys: credentials.responseKeys,
              clock: config.clock,
              post: config.post,
            });
            if (response === null) return noData('CORE_REFUSED_OR_UNAVAILABLE');
            if (
              response.outcome === 'ERROR' &&
              attempt === 0 &&
              (response.error.code === 'UNAVAILABLE' || response.error.code === 'RATE_LIMITED')
            )
              continue;
            return render(response);
          } catch {
            return noData('INVALID_RESPONSE');
          }
        }
        return noData('CORE_REFUSED_OR_UNAVAILABLE');
      },
    });
  };
  return Object.freeze({
    forAnishaLoop(
      input: Pick<
        CoreLoopConfig,
        'verifiedBinding' | 'verifiedNumber' | 'eligibleAssignments' | 'deadlineMs'
      >,
    ) {
      if (
        !enabled ||
        credentials === undefined ||
        config.anishaLoopFlags === undefined ||
        input.verifiedBinding.actor !== 'ANISHA'
      )
        return undefined;
      return createCoreLoopScope({
        ...input,
        enabled: true,
        flags: config.anishaLoopFlags,
        clock: config.clock,
        client: {
          async invoke(binding, selection, deadlineMs) {
            const request = buildRequest(
              binding,
              selection,
              config.clock(),
              deadlineMs,
              (config.requestId ?? randomUUID)(),
            );
            const signed = signRequest(request, credentials.requestKey);
            const response = await exchangeCoreToolsResponse({
              endpoint,
              request,
              signed,
              responseKeys: credentials.responseKeys,
              clock: config.clock,
              post: config.post,
            });
            if (response === null) throw new Error('core-loop-unavailable');
            return response;
          },
        },
      });
    },
    forRiyaTurn(turn: RiyaCoreTurn) {
      if (
        turn.assignedActor !== 'RIYA' ||
        turn.subjectType !== 'client' ||
        turn.turnPurpose !== undefined ||
        turn.clientLeadId === undefined ||
        !UUID.test(turn.clientLeadId)
      )
        return undefined;
      return scope(
        {
          tenantId: 'quickfurno',
          actor: 'RIYA',
          subject: { kind: 'CLIENT', leadId: turn.clientLeadId },
          conversationId: turn.conversationId,
          inboundMessageId: turn.inboundMessageId,
          channel: 'WHATSAPP',
          expectedRevision: turn.conversationRevision,
        },
        ['READ_CLIENT_ENQUIRY_STATUS', 'READ_CLIENT_CALL_WINDOW'],
      );
    },
    forVendorTurn(binding: TurnBinding) {
      return scope(
        {
          tenantId: binding.tenantId,
          actor: binding.actor,
          subject: { kind: 'VENDOR', vendorId: binding.vendorId },
          conversationId: binding.conversationId,
          inboundMessageId: binding.inboundMessageId,
          channel: binding.channel,
          expectedRevision: binding.expectedRevision,
        },
        ['OPEN_SUPPORT_TICKET'],
      );
    },
  });
}

export type CoreToolsSelector = (
  input: Readonly<{
    actor: 'RIYA' | 'ANISHA';
    message: string;
    available: readonly SelectionId[];
    topicOptions?: typeof topics;
  }>,
) => Promise<unknown>;
/** Model adapter seam only. Existing sealed serving prompts are not changed or reused as a
 * new selection capability. Unsafe message text is not passed to a selector.
 */
export async function selectCoreFact(
  scope: ScopedCoreSelection | undefined,
  selector: CoreToolsSelector | undefined,
  actor: 'RIYA' | 'ANISHA',
  message: string | undefined,
  deadline: number,
): Promise<CoreToolsOutcome | undefined> {
  if (scope === undefined || selector === undefined || message === undefined) return undefined;
  const screened = message.normalize('NFKC');
  if (
    !screened.trim() ||
    screened.length > 600 ||
    /[\p{Cc}\p{Cf}@:#=<>{}[\]\\]|(?:\p{N}[ .()+/-]*){7,}|https?:\/\/|www\.|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/iu.test(
      screened,
    )
  )
    return undefined;
  try {
    const selection = await selector(
      Object.freeze({
        actor,
        message: screened,
        available: scope.available,
        ...(actor === 'ANISHA' ? { topicOptions: topics } : {}),
      }),
    );
    if (selection === null || selection === undefined) return undefined;
    return await scope.invoke(selection, deadline);
  } catch {
    return noData('SELECTION_REFUSED');
  }
}
