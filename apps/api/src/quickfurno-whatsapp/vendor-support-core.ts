import { createHash, randomUUID } from 'node:crypto';
import {
  VENDOR_SUPPORT_PATHS,
  ANISHA_PROSPECT_PATHS,
  prospectRequests,
  signProspectRequest,
  verifyProspectResponse,
  type ProspectTurnBinding,
  type ProspectRequest,
  type ProspectResponse,
  supportRequests,
  signSupportRequest,
  verifySupportResponse,
  type NoReplyCode,
  type ReadType,
  type ServiceKey,
  type SignedHeaders,
  type SupportAction,
  type SupportCommit,
  type SupportCommitResult,
  type SupportEndpoint,
  type SupportMaterial,
  type SupportRead,
  type SupportReply,
  type SupportRequest,
  type SupportResponse,
  type TurnBinding,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';

type CoreEndpoint = Exclude<SupportEndpoint, 'turns'>;
export type CoreWirePost = (
  url: string,
  request: Readonly<{
    method: 'POST';
    body: string;
    headers: SignedHeaders;
    signal: AbortSignal;
    redirect: 'error';
  }>,
) => Promise<Readonly<{ status: number; raw: string; headers: SignedHeaders }>>;
export interface VendorSupportCoreConfig {
  readonly baseUrl: string;
  readonly requestKey: ServiceKey;
  readonly responseKeys: readonly ServiceKey[];
  readonly post: CoreWirePost;
  readonly clock: () => number;
  readonly requestId?: () => string;
  readonly timeoutMs?: number;
}
export class VendorSupportCoreError extends Error {
  public constructor(
    public readonly code: string,
    public readonly retryable = false,
  ) {
    super(code);
    this.name = 'VendorSupportCoreError';
  }
}
export interface VendorSupportCore {
  material(binding: TurnBinding, deadlineMs: number): Promise<SupportMaterial>;
  read(
    binding: TurnBinding,
    deadlineMs: number,
    readType: ReadType,
    parameters?: { limit?: number; cursor?: string },
  ): Promise<SupportRead>;
  commit(
    binding: TurnBinding,
    deadlineMs: number,
    proposal: {
      proposalId: string;
      idempotencyKey: string;
      actions: SupportAction[];
      reply: SupportReply;
    },
  ): Promise<SupportCommitResult>;
  result(
    binding: TurnBinding,
    deadlineMs: number,
    idempotencyKey: string,
  ): Promise<
    | { outcome: 'COMMITTED'; result: SupportCommitResult }
    | { outcome: 'PENDING' | 'NOT_FOUND' | 'REJECTED' }
  >;
}
export function vendorSupportTurnKey(binding: TurnBinding): string {
  // One durable commit identity per inbound, independent of retries or model tier.
  return createHash('sha256')
    .update(
      [
        'qfj.vendor-support.commit.v1',
        binding.tenantId,
        binding.vendorId,
        binding.conversationId,
        binding.inboundMessageId,
        binding.channel,
      ].join('\n'),
    )
    .digest('hex');
}
export function supportStableId(key: string, purpose: string): string {
  const value = createHash('sha256')
    .update('qfj.vendor-support.id.v1\n' + key + '\n' + purpose)
    .digest()
    .subarray(0, 16);
  value[6] = ((value[6] ?? 0) & 0x0f) | 0x50;
  value[8] = ((value[8] ?? 0) & 0x3f) | 0x80;
  const hex = value.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
function requireResultMatches(
  binding: TurnBinding,
  key: string,
  result: SupportCommitResult,
  proposal?: Pick<SupportCommit, 'actions' | 'reply'>,
): void {
  if (
    result.idempotencyKey !== key ||
    result.resultingRevision < binding.expectedRevision ||
    (result.delivery.kind === 'QUEUED' && result.delivery.channel !== binding.channel)
  ) {
    throw new VendorSupportCoreError('INVALID_RESPONSE');
  }
  if (proposal === undefined) return;
  const requestedTip =
    proposal.reply.kind === 'TEXT' && proposal.reply.workPhotoReminder !== undefined;
  const tipOutcome =
    result.delivery.kind === 'QUEUED' && result.delivery.workPhotoReminderOutcome !== undefined;
  if (requestedTip !== tipOutcome) throw new VendorSupportCoreError('INVALID_RESPONSE');
  if (
    result.actionReceipts.length !== proposal.actions.length ||
    proposal.actions.some(
      (action) =>
        !result.actionReceipts.some(
          (receipt) => receipt.actionId === action.actionId && receipt.kind === action.kind,
        ),
    ) ||
    (proposal.reply.kind === 'NONE' &&
      (result.delivery.kind !== 'NO_REPLY' ||
        result.delivery.reasonCode !== proposal.reply.reasonCode)) ||
    (proposal.reply.kind !== 'NONE' && result.delivery.kind !== 'QUEUED')
  ) {
    throw new VendorSupportCoreError('INVALID_RESPONSE');
  }
}
function validateSupportConfig(config: VendorSupportCoreConfig) {
  const base = new URL(config.baseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (
    !(base.protocol === 'https:' || (local && base.protocol === 'http:')) ||
    base.pathname !== '/' ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    config.requestKey.key.type !== 'private' ||
    config.requestKey.key.asymmetricKeyType !== 'ed25519' ||
    config.responseKeys.length < 1 ||
    config.responseKeys.length > 4 ||
    config.responseKeys.some(
      (key) =>
        key.key.type !== 'public' ||
        key.key.asymmetricKeyType !== 'ed25519' ||
        key.keyId === config.requestKey.keyId,
    ) ||
    new Set(config.responseKeys.map((key) => key.keyId)).size !== config.responseKeys.length
  ) {
    throw new VendorSupportCoreError('INVALID_CONFIG');
  }
  const limit = config.timeoutMs ?? 2500;
  if (!Number.isInteger(limit) || limit < 100 || limit > 5000)
    throw new VendorSupportCoreError('INVALID_CONFIG');
  return { base, limit };
}
export function createVendorSupportCore(config: VendorSupportCoreConfig): VendorSupportCore {
  const { base, limit } = validateSupportConfig(config);
  const call = async <K extends CoreEndpoint>(
    endpoint: K,
    binding: TurnBinding,
    deadlineMs: number,
    extra: Readonly<Record<string, unknown>>,
  ): Promise<SupportResponse<K>> => {
    const now = config.clock();
    const timeout = Math.min(limit, deadlineMs - now);
    if (timeout <= 0) throw new VendorSupportCoreError('DEADLINE_EXCEEDED');
    const body = supportRequests[endpoint].parse({
      protocol: 'qfj.vendor-support',
      version: 1,
      requestId: (config.requestId ?? randomUUID)(),
      caller: 'qf-jarvis',
      audience: 'quickfurno-core',
      issuedAt: new Date(now).toISOString(),
      deadlineAt: new Date(now + timeout).toISOString(),
      ...binding,
      ...extra,
    }) as SupportRequest<K>;
    const signed = signSupportRequest(endpoint, body, config.requestKey);
    let wire: Awaited<ReturnType<CoreWirePost>>;
    try {
      wire = await config.post(new URL(VENDOR_SUPPORT_PATHS[endpoint], base).toString(), {
        method: 'POST',
        body: signed.raw,
        headers: signed.headers,
        signal: AbortSignal.timeout(timeout),
        redirect: 'error',
      });
    } catch {
      throw new VendorSupportCoreError('CORE_UNAVAILABLE', true);
    }
    let result: SupportResponse<K>;
    try {
      result = verifySupportResponse(
        endpoint,
        body,
        signed.raw,
        wire.status,
        wire.raw,
        wire.headers,
        config.responseKeys,
        config.clock(),
      );
    } catch {
      throw new VendorSupportCoreError('INVALID_RESPONSE');
    }
    if (result.outcome === 'ERROR')
      throw new VendorSupportCoreError(result.error.code, result.error.retryable);
    return result;
  };
  return Object.freeze({
    async material(binding: TurnBinding, deadlineMs: number): Promise<SupportMaterial> {
      const result = await call('material', binding, deadlineMs, {});
      if (result.outcome !== 'OK' || result.revision !== binding.expectedRevision)
        throw new VendorSupportCoreError('STALE_REVISION');
      return result;
    },
    async read(
      binding: TurnBinding,
      deadlineMs: number,
      readType: ReadType,
      parameters: { limit?: number; cursor?: string } = {},
    ): Promise<SupportRead> {
      const result = await call('read', binding, deadlineMs, { readType, parameters });
      if (
        result.outcome !== 'OK' ||
        result.revision !== binding.expectedRevision ||
        result.data.readType !== readType ||
        ('items' in result.data && result.data.items.length > (parameters.limit ?? 10)) ||
        Date.parse(result.observedAt) > config.clock() + 1000 ||
        Date.parse(result.observedAt) < config.clock() - 30_000
      )
        throw new VendorSupportCoreError('INVALID_RESPONSE');
      return result;
    },
    async commit(
      binding: TurnBinding,
      deadlineMs: number,
      proposal: {
        proposalId: string;
        idempotencyKey: string;
        actions: SupportAction[];
        reply: SupportReply;
      },
    ): Promise<SupportCommitResult> {
      if (proposal.idempotencyKey !== vendorSupportTurnKey(binding))
        throw new VendorSupportCoreError('INVALID_INPUT');
      const result = await call('commit', binding, deadlineMs, proposal);
      if (result.outcome !== 'COMMITTED' && result.outcome !== 'REPLAYED')
        throw new VendorSupportCoreError('INVALID_RESPONSE');
      requireResultMatches(binding, proposal.idempotencyKey, result.result, proposal);
      return result.result;
    },
    async result(binding: TurnBinding, deadlineMs: number, idempotencyKey: string) {
      if (idempotencyKey !== vendorSupportTurnKey(binding))
        throw new VendorSupportCoreError('INVALID_INPUT');
      const result = await call('result', binding, deadlineMs, { idempotencyKey });
      if (result.outcome === 'COMMITTED') {
        requireResultMatches(binding, idempotencyKey, result.result);
        return { outcome: 'COMMITTED' as const, result: result.result };
      }
      if (result.outcome === 'ERROR' || result.idempotencyKey !== idempotencyKey)
        throw new VendorSupportCoreError('INVALID_RESPONSE');
      return { outcome: result.outcome };
    },
  });
}
export function closedCoreNoReply(error: unknown): NoReplyCode {
  if (!(error instanceof VendorSupportCoreError)) return 'RUNTIME_REFUSED';
  switch (error.code) {
    case 'HUMAN_TAKEOVER':
    case 'AI_PAUSED':
    case 'VENDOR_INELIGIBLE':
    case 'CHANNEL_DISABLED':
    case 'DELIVERY_INELIGIBLE':
    case 'SUBJECT_BLOCKED':
    case 'STALE_REVISION':
    case 'RATE_LIMITED':
    case 'DEADLINE_EXCEEDED':
    case 'INVALID_RESPONSE':
    case 'CORE_UNAVAILABLE':
      return error.code;
    default:
      return 'INVALID_INPUT';
  }
}

/** Same dedicated worker signer, bounded transport and response trust root as
 * registered support. The subject is resolved by Core, not a fake vendor UUID. */
export function createAnishaProspectCore(config: VendorSupportCoreConfig) {
  const { base, limit } = validateSupportConfig(config);
  return Object.freeze({
    async call<K extends keyof typeof ANISHA_PROSPECT_PATHS>(
      endpoint: K,
      binding: ProspectTurnBinding,
      deadlineMs: number,
      extra: Readonly<Record<string, unknown>> = {},
    ): Promise<ProspectResponse<K>> {
      const now = config.clock();
      const timeout = Math.min(limit, deadlineMs - now);
      if (!Number.isSafeInteger(timeout) || timeout <= 0)
        throw new VendorSupportCoreError('DEADLINE_EXCEEDED');
      const body = prospectRequests[endpoint].parse({
        ...extra,
        ...binding,
        protocol: 'qfj.anisha-prospect-support',
        version: 1,
        requestId: (config.requestId ?? randomUUID)(),
        caller: 'qf-jarvis',
        audience: 'quickfurno-core',
        issuedAt: new Date(now).toISOString(),
        deadlineAt: new Date(now + timeout).toISOString(),
      }) as ProspectRequest<K>;
      const signed = signProspectRequest(endpoint, body, config.requestKey);
      const wire = await config.post(new URL(ANISHA_PROSPECT_PATHS[endpoint], base).toString(), {
        method: 'POST',
        body: signed.raw,
        headers: signed.headers,
        signal: AbortSignal.timeout(timeout),
        redirect: 'error',
      });
      const result = verifyProspectResponse(
        endpoint,
        body,
        signed.raw,
        wire.status,
        wire.raw,
        wire.headers,
        config.responseKeys,
        config.clock(),
      );
      if (result.outcome === 'ERROR')
        throw new VendorSupportCoreError(result.error.code, result.error.retryable);
      return result;
    },
  });
}
export type AnishaProspectCore = ReturnType<typeof createAnishaProspectCore>;
export function anishaProspectTurnKey(binding: ProspectTurnBinding): string {
  return createHash('sha256')
    .update(
      [
        'qfj.anisha-prospect-support.commit.v1',
        binding.tenantId,
        binding.conversationId,
        binding.inboundMessageId,
        binding.channel,
      ].join('\n'),
    )
    .digest('hex');
}
