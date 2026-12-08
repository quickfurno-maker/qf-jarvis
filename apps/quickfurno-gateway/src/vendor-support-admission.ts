import type { GatewayConfig } from './config.js';
import type { DurableTurnSpool } from './durable-turn-spool.js';
import {
  signSupportResponse,
  supportRequests,
  verifySupportRequest,
  type SignedHeaders,
  type SupportNotification,
  type SupportResponse,
} from './vendor-support-contract.js';

export interface VendorSupportAdmissionResponse {
  readonly status: number;
  readonly raw: string;
  readonly headers: SignedHeaders;
}
export async function admitVendorSupportTurn(input: {
  raw: string;
  headers: SignedHeaders;
  config: GatewayConfig;
  spool?: DurableTurnSpool;
  now: Date;
}): Promise<VendorSupportAdmissionResponse> {
  const unboundError = (status: number): VendorSupportAdmissionResponse => ({
    status,
    raw: JSON.stringify({ error: 'invalid_request' }),
    headers: {},
  });
  let parsed: SupportNotification;
  try {
    parsed = supportRequests.turns.parse(JSON.parse(input.raw) as unknown);
  } catch {
    return unboundError(400);
  }
  const respond = (
    status: number,
    result:
      | { outcome: 'ACCEPTED' | 'ALREADY_ACCEPTED' }
      | {
          outcome: 'ERROR';
          error: Extract<SupportResponse<'turns'>, { outcome: 'ERROR' }>['error'];
        },
  ): VendorSupportAdmissionResponse => {
    const body: SupportResponse<'turns'> = {
      protocol: 'qfj.vendor-support',
      version: 1,
      requestId: parsed.requestId,
      issuedAt: input.now.toISOString(),
      caller: 'qf-jarvis',
      audience: 'quickfurno-core',
      tenantId: parsed.tenantId,
      actor: parsed.actor,
      vendorId: parsed.vendorId,
      conversationId: parsed.conversationId,
      inboundMessageId: parsed.inboundMessageId,
      expectedRevision: parsed.expectedRevision,
      channel: parsed.channel,
      ...result,
    };
    const signed = signSupportResponse('turns', parsed, input.raw, status, body, {
      keyId: input.config.signingKey.keyId,
      key: input.config.signingKey.privateKey,
    });
    return { status, ...signed };
  };
  const keys = input.config.verificationKeys.map((key) => ({
    keyId: key.keyId,
    key: key.publicKey,
  }));
  try {
    // First authenticate without granting freshness; malformed/unsigned bodies never enter the spool.
    verifySupportRequest('turns', input.raw, input.headers, keys, Date.parse(parsed.issuedAt));
  } catch {
    return respond(401, {
      outcome: 'ERROR',
      error: { code: 'AUTHENTICATION_FAILED', retryable: false },
    });
  }
  const now = input.now.getTime();
  const received = Date.parse(parsed.receivedAt);
  const deadline = Date.parse(parsed.deadlineAt);
  if (
    Math.abs(Date.parse(parsed.issuedAt) - now) > Math.min(30_000, input.config.maxClockSkewMs) ||
    deadline <= now ||
    received > now + 1000
  ) {
    return respond(408, { outcome: 'ERROR', error: { code: 'REQUEST_EXPIRED', retryable: false } });
  }
  if (
    deadline <= received ||
    (parsed.channel === 'VENDOR_DASHBOARD' && deadline > received + 20_000)
  )
    return respond(400, {
      outcome: 'ERROR',
      error: { code: 'INVALID_CONTRACT', retryable: false },
    });
  if (input.config.vendorSupportEnabled !== true)
    return respond(403, {
      outcome: 'ERROR',
      error: { code: 'CHANNEL_DISABLED', retryable: false },
    });
  if (input.spool === undefined)
    return respond(503, { outcome: 'ERROR', error: { code: 'CORE_UNAVAILABLE', retryable: true } });
  try {
    const accepted = await input.spool.accept(
      {
        protocol: 'qfj.whatsapp.turn',
        version: 1,
        caller: 'quickfurno-core',
        audience: 'qf-jarvis',
        requestId: parsed.requestId,
        issuedAt: parsed.issuedAt,
        conversationId: parsed.conversationId,
        conversationRevision: parsed.expectedRevision,
        inboundMessageId: parsed.inboundMessageId,
        receivedAt: parsed.receivedAt,
        assignedActor: 'ANISHA',
        subjectType: 'vendor',
        vendorSupport: {
          vendorId: parsed.vendorId,
          channel: parsed.channel,
          deadlineAt: parsed.deadlineAt,
        },
      },
      input.now.toISOString(),
    );
    if (accepted.outcome === 'conflict')
      return respond(409, {
        outcome: 'ERROR',
        error: { code: 'IDEMPOTENCY_CONFLICT', retryable: false },
      });
    if (accepted.outcome === 'accepted') return respond(202, { outcome: 'ACCEPTED' });
    return respond(200, { outcome: 'ALREADY_ACCEPTED' });
  } catch {
    return respond(503, { outcome: 'ERROR', error: { code: 'CORE_UNAVAILABLE', retryable: true } });
  }
}
