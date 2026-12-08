import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { GatewayConfig } from '../config.js';
import type { DurableTurnSpool, DurableTurnRecordV1 } from '../durable-turn-spool.js';
import { admitVendorSupportTurn } from '../vendor-support-admission.js';
import {
  signSupportRequest,
  verifySupportResponse,
  type SupportNotification,
} from '../vendor-support-contract.js';

const now = new Date('2026-12-08T12:00:00.000Z');
const core = generateKeyPairSync('ed25519');
const jarvis = generateKeyPairSync('ed25519');
const config: GatewayConfig = {
  schemaVersion: 1,
  environment: 'local',
  serviceId: 'qf-jarvis.quickfurno-gateway',
  verificationKeys: [{ keyId: 'core-test', publicKey: core.publicKey }],
  signingKey: { keyId: 'jarvis-test', privateKey: jarvis.privateKey },
  maxClockSkewMs: 30000,
  replayTtlMs: 120000,
  replayMaxEntries: 100,
  vendorSupportEnabled: true,
};
const notification: SupportNotification = {
  protocol: 'qfj.vendor-support',
  version: 1,
  caller: 'quickfurno-core',
  audience: 'qf-jarvis',
  requestId: '11111111-1111-4111-8111-111111111111',
  issuedAt: now.toISOString(),
  tenantId: 'quickfurno',
  actor: 'ANISHA',
  vendorId: '22222222-2222-4222-8222-222222222222',
  conversationId: '33333333-3333-4333-8333-333333333333',
  inboundMessageId: '44444444-4444-4444-8444-444444444444',
  expectedRevision: 4,
  channel: 'VENDOR_DASHBOARD',
  receivedAt: now.toISOString(),
  deadlineAt: '2026-12-08T12:00:20.000Z',
};
const makeSpool = () => {
  const accept = vi.fn<DurableTurnSpool['accept']>().mockImplementation((turn, acceptedAt) => {
    const record: DurableTurnRecordV1 = {
      version: 1,
      requestId: turn.requestId,
      conversationId: turn.conversationId,
      conversationRevision: turn.conversationRevision,
      inboundMessageId: turn.inboundMessageId,
      receivedAt: turn.receivedAt,
      assignedActor: turn.assignedActor,
      subjectType: turn.subjectType,
      acceptedAt,
      ...(turn.vendorSupport === undefined ? {} : { vendorSupport: turn.vendorSupport }),
    };
    return Promise.resolve({ outcome: 'accepted' as const, record });
  });
  const spool: DurableTurnSpool = {
    accept,
    claimNext: () => Promise.resolve(null),
    complete: () => Promise.resolve(),
    fail: () => Promise.resolve(),
    release: () => Promise.resolve(),
    recoverStale: () => Promise.resolve(0),
    snapshot: () =>
      Promise.resolve({
        pending: 0,
        processing: 0,
        completed: 0,
        failed: 0,
        oldestPendingAgeMs: null,
      }),
  };
  return { accept, spool };
};
async function admit(body: SupportNotification, cfg = config, corrupt = false) {
  const signed = signSupportRequest('turns', body, { keyId: 'core-test', key: core.privateKey });
  const { accept, spool } = makeSpool();
  const raw = corrupt
    ? signed.raw.replace('"expectedRevision":4', '"expectedRevision":5')
    : signed.raw;
  const result = await admitVendorSupportTurn({
    raw,
    headers: signed.headers,
    config: cfg,
    spool,
    now,
  });
  return { result, accept, raw };
}
describe('vendor support signed admission', () => {
  it.each(['VENDOR_DASHBOARD', 'WHATSAPP'] as const)(
    'admits %s with channel and vendor identity only',
    async (channel) => {
      const body = { ...notification, channel };
      const { result, accept, raw } = await admit(body);
      expect(result.status).toBe(202);
      expect(accept).toHaveBeenCalledOnce();
      expect(accept.mock.calls[0]?.[0]).toMatchObject({
        assignedActor: 'ANISHA',
        subjectType: 'vendor',
        vendorSupport: { vendorId: body.vendorId, channel, deadlineAt: body.deadlineAt },
      });
      expect(accept.mock.calls[0]?.[0]).not.toHaveProperty('normalizedText');
      expect(
        verifySupportResponse(
          'turns',
          body,
          raw,
          result.status,
          result.raw,
          result.headers,
          [{ keyId: 'jarvis-test', key: jarvis.publicKey }],
          now.getTime(),
        ).outcome,
      ).toBe('ACCEPTED');
    },
  );
  it('fails closed with a signed error if the dashboard lane is off', async () => {
    const { result, accept } = await admit(notification, {
      ...config,
      vendorSupportEnabled: false,
    });
    expect(result.status).toBe(403);
    expect(accept).not.toHaveBeenCalled();
    expect(JSON.parse(result.raw)).toMatchObject({
      outcome: 'ERROR',
      error: { code: 'CHANNEL_DISABLED' },
    });
  });
  it('rejects body tampering before spool write', async () => {
    const { result, accept } = await admit(notification, config, true);
    expect(result.status).toBe(401);
    expect(accept).not.toHaveBeenCalled();
  });
  it('enforces the dashboard 20 second deadline', async () => {
    const { result, accept } = await admit({
      ...notification,
      deadlineAt: '2026-12-08T12:00:21.000Z',
    });
    expect(result.status).toBe(400);
    expect(accept).not.toHaveBeenCalled();
  });
});
