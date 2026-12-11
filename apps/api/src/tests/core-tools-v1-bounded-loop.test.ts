import { describe, expect, it, vi } from 'vitest';
import {
  buildRequest,
  responseSchema,
  type CoreToolBinding,
  type CoreToolResponse,
} from '@qf-jarvis/core-tools-v1';
import {
  createCoreLoopScope,
  CORE_TOOL_LOOP_DEFAULT_ENABLED,
  MAX_CORE_TOOL_STEPS,
  type CoreLoopConfig,
} from '../core-tools-v1-client/bounded-scope.js';
import { createMastraCoreRequest } from '../core-tools-v1-client/mastra-core-loop.js';

const now = Date.parse('2026-12-11T09:00:00.000Z');
const vendor: CoreToolBinding = {
  tenantId: 'quickfurno',
  actor: 'ANISHA',
  subject: { kind: 'VENDOR', vendorId: '11111111-1111-4111-8111-111111111111' },
  conversationId: '22222222-2222-4222-8222-222222222222',
  inboundMessageId: '33333333-3333-4333-8333-333333333333',
  channel: 'WHATSAPP',
  expectedRevision: 4,
};
const prospect: CoreToolBinding = {
  ...vendor,
  subject: { kind: 'PROSPECT', prospectRef: 'prospect-fixture' },
};
const riya: CoreToolBinding = {
  ...vendor,
  actor: 'RIYA',
  subject: { kind: 'CLIENT', leadId: '55555555-5555-4555-8555-555555555555' },
  channel: 'WHATSAPP',
};
const read = { toolId: 'READ_VENDOR_JOURNEY', parameters: {} };
const pack = { toolId: 'REQUEST_PACK_CARDS', parameters: {} };
const callback = { toolId: 'REQUEST_TEAM_CALLBACK', parameters: { reason: 'OTHER' } };
const claim = {
  toolId: 'OPEN_LEAD_CLAIM',
  parameters: { assignmentRef: 'claim_1', reason: 'NOT_NEEDED' },
};
const flags = {
  READ_VENDOR_JOURNEY: true,
  REQUEST_PACK_CARDS: true,
  OPEN_SUPPORT_TICKET: true,
  REQUEST_TEAM_CALLBACK: true,
  OPEN_LEAD_CLAIM: true,
  READ_CLIENT_ENQUIRY_STATUS: true,
  READ_CLIENT_CALL_WINDOW: true,
};
function receipt(binding: CoreToolBinding, selection: unknown, deadline: number): CoreToolResponse {
  const req = buildRequest(binding, selection, now, deadline);
  const isProspect = binding.subject.kind === 'PROSPECT';
  const journey = {
    schema: 'qfj.vendor-journey.v1',
    revision: 4,
    observed_at: new Date(now).toISOString(),
    whatsapp_verified: true,
    stage: isProspect ? 'UNREGISTERED' : 'ACTIVE',
    registration: {
      current_step: null,
      missing_items: [],
      hold_reason: null,
      profile_complete: !isProspect,
    },
    credits: isProspect ? null : { available: 7, intro5_used: true },
    recent_leads: null,
    open_claims: [],
    open_tickets: [],
    packs: [
      {
        pack_id: 'pack-private-ref',
        name: 'Intro 5',
        credits: 5,
        price_paise: 50000,
        eligible: false,
        once_per_vendor: true,
      },
    ],
    purchase_allowed: !isProspect,
    next_best_action: isProspect ? 'REGISTER' : 'RENEW_PACK',
  };
  return responseSchema.parse({
    protocol: req.protocol,
    version: req.version,
    requestId: req.requestId,
    issuedAt: req.issuedAt,
    caller: 'quickfurno-core',
    audience: 'qf-jarvis',
    binding,
    toolId: req.toolId,
    kind: req.kind,
    outcome: req.kind === 'READ' ? 'OK' : 'PENDING',
    revision: binding.expectedRevision,
    receiptId: '44444444-4444-4444-8444-444444444444',
    observedAt: req.issuedAt,
    ...(req.kind === 'PROPOSE' ? { idempotencyKey: req.idempotencyKey } : {}),
    data:
      req.kind === 'PROPOSE'
        ? { readType: req.toolId, state: 'PENDING', proposalRef: 'proposal-private-ref' }
        : req.toolId === 'READ_VENDOR_JOURNEY'
          ? { readType: req.toolId, journey }
          : { readType: req.toolId, status: 'RECEIVED' },
  });
}
function fixture(patch: Partial<CoreLoopConfig> = {}) {
  const invoke = vi.fn(async (binding: CoreToolBinding, selection: unknown, deadline: number) =>
    Promise.resolve(receipt(binding, selection, deadline)),
  );
  const scope = createCoreLoopScope({
    enabled: true,
    flags,
    verifiedBinding: vendor,
    verifiedNumber: true,
    eligibleAssignments: [{ assignmentRef: 'signed-assignment-ref', reasons: ['NOT_NEEDED'] }],
    deadlineMs: now + 10_000,
    clock: () => now,
    client: { invoke },
    ...patch,
  });
  return { scope, invoke };
}
describe('WO-2B bound tool scope and Mastra adapter', () => {
  it('defaults OFF and never invokes Core without an explicit flag', () => {
    expect(CORE_TOOL_LOOP_DEFAULT_ENABLED).toBe(false);
    expect(fixture({ enabled: false }).scope).toBeUndefined();
    expect(fixture({ flags: {} }).scope).toBeUndefined();
  });
  it('limits the whole turn to three attempts and returns pending-only proposals', async () => {
    const f = fixture();
    expect(MAX_CORE_TOOL_STEPS).toBe(3);
    expect(await f.scope?.invoke(read)).toMatchObject({ outcome: 'FACT' });
    expect(await f.scope?.invoke(pack)).toEqual({
      outcome: 'PENDING',
      toolId: 'REQUEST_PACK_CARDS',
    });
    expect(await f.scope?.invoke(callback)).toEqual({
      outcome: 'PENDING',
      toolId: 'REQUEST_TEAM_CALLBACK',
    });
    expect(await f.scope?.invoke(claim)).toEqual({ outcome: 'REFUSED', code: 'BUDGET' });
    expect(f.invoke).toHaveBeenCalledTimes(3);
  });
  it('counts malformed and duplicate selections toward the cap', async () => {
    const f = fixture();
    expect(await f.scope?.invoke({ ...read, vendorId: 'forged' })).toEqual({
      outcome: 'REFUSED',
      code: 'INVALID',
    });
    await f.scope?.invoke(pack);
    expect(await f.scope?.invoke(pack)).toEqual({ outcome: 'REFUSED', code: 'DUPLICATE' });
    expect(await f.scope?.invoke(callback)).toEqual({ outcome: 'REFUSED', code: 'BUDGET' });
    expect(f.invoke).toHaveBeenCalledTimes(1);
  });
  it('isolates verified prospects and clients from private vendor actions', async () => {
    const p = fixture({ verifiedBinding: prospect });
    expect(p.scope?.available).toEqual(['READ_VENDOR_JOURNEY', 'REQUEST_PACK_CARDS']);
    expect(await p.scope?.invoke(callback)).toEqual({ outcome: 'REFUSED', code: 'SCOPE' });
    expect(await p.scope?.invoke(read)).toMatchObject({ outcome: 'FACT' });
    expect(await p.scope?.invoke(pack)).toMatchObject({ outcome: 'PENDING' });
    const c = fixture({ verifiedBinding: riya });
    expect(c.scope?.available).toEqual(['READ_CLIENT_ENQUIRY_STATUS', 'READ_CLIENT_CALL_WINDOW']);
    expect(await c.scope?.invoke(read)).toEqual({ outcome: 'REFUSED', code: 'SCOPE' });
    expect(
      await c.scope?.invoke({ toolId: 'READ_CLIENT_ENQUIRY_STATUS', parameters: {} }),
    ).toMatchObject({ outcome: 'FACT' });
  });
  it('requires a verified number for cards and maps only signed own-assignment aliases', async () => {
    expect(fixture({ verifiedNumber: false }).scope?.available).not.toContain('REQUEST_PACK_CARDS');
    const f = fixture();
    expect(f.scope?.claimOptions).toEqual([{ alias: 'claim_1', reasons: ['NOT_NEEDED'] }]);
    expect(
      await f.scope?.invoke({
        ...claim,
        parameters: { ...claim.parameters, assignmentRef: 'signed-assignment-ref' },
      }),
    ).toEqual({ outcome: 'REFUSED', code: 'SCOPE' });
    expect(await f.scope?.invoke(claim)).toEqual({ outcome: 'PENDING', toolId: 'OPEN_LEAD_CLAIM' });
    expect(f.invoke).toHaveBeenCalledWith(
      vendor,
      { ...claim, parameters: { assignmentRef: 'signed-assignment-ref', reason: 'NOT_NEEDED' } },
      now + 10_000,
    );
  });
  it('redacts raw receipt data and closes after the turn', async () => {
    const f = fixture();
    const response = JSON.stringify(await f.scope?.invoke(read));
    for (const secret of ['pack-private-ref', '50000', '44444444', 'vendorId'])
      expect(response).not.toContain(secret);
    f.scope?.close();
    expect(await f.scope?.invoke(pack)).toEqual({ outcome: 'REFUSED', code: 'CLOSED' });
    expect(f.invoke).toHaveBeenCalledTimes(1);
  });
  it('stops on indeterminate transport and never retries', async () => {
    const f = fixture();
    f.invoke.mockRejectedValueOnce(new Error('unavailable'));
    expect(await f.scope?.invoke(pack)).toEqual({ outcome: 'REFUSED', code: 'UNAVAILABLE' });
    expect(await f.scope?.invoke(callback)).toEqual({ outcome: 'REFUSED', code: 'CLOSED' });
    expect(f.invoke).toHaveBeenCalledTimes(1);
  });
  it('exposes only the bounded scope through the Mastra request adapter', () => {
    const f = fixture();
    if (f.scope === undefined) throw new Error('scope missing');
    const adapter = createMastraCoreRequest(f.scope);
    expect(adapter.id).toBe('qfj_core_request');
    expect(adapter.description).not.toContain('signed-assignment-ref');
    expect(adapter.inputSchema).toBeDefined();
  });
});
