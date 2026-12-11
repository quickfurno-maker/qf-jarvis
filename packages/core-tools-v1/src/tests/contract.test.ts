import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  admitRequest,
  assertDistinctRoleKeys,
  bindingSchema,
  buildRequest,
  createCoreToolsClient,
  DEFAULT_ENABLED,
  generateSchemas,
  PROTOCOL,
  requestSchema,
  responseSchema,
  signRequest,
  signResponse,
  toolIds,
  verifyRequest,
  verifyResponse,
  type CoreToolBinding,
  type CoreToolRequest,
  type CoreToolResponse,
  type ReplayClaim,
} from '../index.js';

const wire = z.strictObject({ raw: z.string(), headers: z.record(z.string(), z.string()) });
const publicKey = z.strictObject({ keyId: z.string(), publicKeyPem: z.string() });
const fixtures = z
  .strictObject({
    fixtureOnly: z.literal(true),
    protocol: z.literal(PROTOCOL),
    path: z.string(),
    requestKeys: z.array(publicKey),
    responseKeys: z.array(publicKey),
    cases: z.array(
      z.strictObject({
        name: z.string(),
        binding: bindingSchema,
        verificationTime: z.string(),
        request: wire,
        response: wire.extend({ status: z.number() }),
        expected: z.enum(['VALID', 'REJECT_REQUEST', 'REJECT_RESPONSE']),
      }),
    ),
  })
  .parse(
    JSON.parse(
      readFileSync(new URL('../../fixtures/signed-fixtures.json', import.meta.url), 'utf8'),
    ) as unknown,
  );
const requestKeys = fixtures.requestKeys.map((k) => ({
  keyId: k.keyId,
  key: createPublicKey(k.publicKeyPem),
}));
const responseKeys = fixtures.responseKeys.map((k) => ({
  keyId: k.keyId,
  key: createPublicKey(k.publicKeyPem),
}));
const sample = fixtures.cases[0];
if (sample === undefined) throw new Error('missing fixture');
const date = '2026-12-10T12:00:00.000Z',
  now = Date.parse(date);
const vendor = sample.binding;
if (vendor.actor !== 'ANISHA') throw new Error('expected vendor fixture');
const client: CoreToolBinding = {
  tenantId: 'quickfurno',
  actor: 'RIYA',
  subject: { kind: 'CLIENT', leadId: '55555555-5555-4555-8555-555555555555' },
  conversationId: vendor.conversationId,
  inboundMessageId: vendor.inboundMessageId,
  channel: 'WHATSAPP',
  expectedRevision: 4,
};
const receiptId = '44444444-4444-4444-8444-444444444444';
const keys = () => {
  const a = generateKeyPairSync('ed25519'),
    b = generateKeyPairSync('ed25519');
  return {
    requestKey: { keyId: 'fixture-request', key: a.privateKey },
    responseKey: { keyId: 'fixture-response', key: b.privateKey },
    requestKeys: [{ keyId: 'fixture-request', key: a.publicKey }],
    responseKeys: [{ keyId: 'fixture-response', key: b.publicKey }],
  };
};
function reply(
  request: CoreToolRequest,
  data: unknown,
  patch: Record<string, unknown> = {},
): CoreToolResponse {
  return responseSchema.parse({
    protocol: PROTOCOL,
    version: 1,
    requestId: request.requestId,
    issuedAt: date,
    binding: request.binding,
    toolId: request.toolId,
    kind: request.kind,
    caller: 'quickfurno-core',
    audience: 'qf-jarvis',
    outcome: request.kind === 'READ' ? 'OK' : 'PENDING',
    revision: request.binding.expectedRevision,
    receiptId,
    observedAt: date,
    ...(request.kind === 'PROPOSE' ? { idempotencyKey: request.idempotencyKey } : {}),
    data,
    ...patch,
  });
}
const newTools = [
  'READ_VENDOR_JOURNEY',
  'REQUEST_PACK_CARDS',
  'REQUEST_TEAM_CALLBACK',
  'OPEN_LEAD_CLAIM',
] as const;
const journey = {
  schema: 'qfj.vendor-journey.v1',
  revision: vendor.expectedRevision,
  observed_at: date,
  whatsapp_verified: true,
  stage: 'LOW_CREDIT',
  registration: {
    current_step: null,
    missing_items: [],
    hold_reason: null,
    profile_complete: true,
  },
  credits: { available: 3, intro5_used: true },
  recent_leads: null,
  open_claims: [],
  open_tickets: [],
  packs: [],
  purchase_allowed: true,
  next_best_action: 'RENEW_PACK',
};
const newCases = [
  [
    { toolId: 'READ_VENDOR_JOURNEY', parameters: {} },
    { readType: 'READ_VENDOR_JOURNEY', journey },
  ],
  [
    { toolId: 'REQUEST_PACK_CARDS', parameters: {} },
    { readType: 'REQUEST_PACK_CARDS', state: 'PENDING', proposalRef: 'fixture' },
  ],
  [
    { toolId: 'REQUEST_TEAM_CALLBACK', parameters: { reason: 'OTHER' } },
    { readType: 'REQUEST_TEAM_CALLBACK', state: 'PENDING', proposalRef: 'fixture' },
  ],
  [
    {
      toolId: 'OPEN_LEAD_CLAIM',
      parameters: { assignmentRef: 'assignment-fixture', reason: 'NOT_NEEDED' },
    },
    { readType: 'OPEN_LEAD_CLAIM', state: 'PENDING', proposalRef: 'fixture' },
  ],
] as const;
describe('WO-2A additive registered-vendor-only registry contract', () => {
  it('covers every new tool without rotating or changing the recorded signed fixtures', () => {
    expect(newCases.map(([selection]) => selection.toolId).sort()).toEqual([...newTools].sort());
    expect(
      [
        ...new Set([
          ...fixtures.cases.slice(0, toolIds.length - newTools.length).map((c) => c.name),
          ...newTools,
        ]),
      ].sort(),
    ).toEqual([...toolIds].sort());
  });
  it.each(newCases)(
    'signs and verifies the exact turn-bound request and receipt: %j',
    (selection, data) => {
      const k = keys();
      const request = buildRequest(vendor, selection, now, now + 15000);
      const wire = signRequest(request, k.requestKey);
      expect(verifyRequest(wire.raw, wire.headers, k.requestKeys, now)).toEqual(request);
      const status = request.kind === 'READ' ? 200 : 202;
      const receipt = reply(request, data);
      const signed = signResponse(request, wire.raw, status, receipt, k.responseKey, now);
      expect(
        verifyResponse(request, wire.raw, status, signed.raw, signed.headers, k.responseKeys, now),
      ).toEqual(receipt);
      expect(() => buildRequest(client, selection, now, now + 15000)).toThrow();
      expect(() =>
        buildRequest({ ...vendor, channel: 'VENDOR_DASHBOARD' }, selection, now, now + 15000),
      ).toThrow();
      expect(() =>
        buildRequest(
          vendor,
          { ...selection, parameters: { ...selection.parameters, vendorId: receiptId } },
          now,
          now + 15000,
        ),
      ).toThrow();
      if (request.kind === 'PROPOSE') {
        expect(request.idempotencyKey).toBe(
          buildRequest(vendor, selection, now + 100, now + 15000).idempotencyKey,
        );
        expect(
          responseSchema.safeParse({ ...receipt, data: { ...data, state: 'EXECUTED' } }).success,
        ).toBe(false);
      }
    },
  );
  it('rejects nested stale, future and wrong-revision journey cards', () => {
    const k = keys();
    const request = buildRequest(
      vendor,
      { toolId: 'READ_VENDOR_JOURNEY', parameters: {} },
      now,
      now + 15000,
    );
    const wire = signRequest(request, k.requestKey);
    for (const patch of [
      { revision: vendor.expectedRevision + 1 },
      { observed_at: new Date(now - 30_001).toISOString() },
      { observed_at: new Date(now + 1001).toISOString() },
      { stage: 'UNREGISTERED' },
      // A structurally valid prospect card still cannot be carried by a vendor binding.
      {
        stage: 'UNREGISTERED',
        registration: { ...journey.registration, profile_complete: false },
        credits: null,
        recent_leads: null,
        purchase_allowed: false,
        next_best_action: 'REGISTER',
      },
    ]) {
      expect(() =>
        signResponse(
          request,
          wire.raw,
          200,
          reply(request, { readType: 'READ_VENDOR_JOURNEY', journey: { ...journey, ...patch } }),
          k.responseKey,
          now,
        ),
      ).toThrow();
    }
  });
});

describe('portable signed fixtures and generated schema', () => {
  it.each(fixtures.cases)('$name', (c) => {
    const when = Date.parse(c.verificationTime);
    const req = () => verifyRequest(c.request.raw, c.request.headers, requestKeys, when);
    if (c.expected === 'REJECT_REQUEST') {
      expect(req).toThrow();
      return;
    }
    const request = req();
    const res = () =>
      verifyResponse(
        request,
        c.request.raw,
        c.response.status,
        c.response.raw,
        c.response.headers,
        responseKeys,
        when,
      );
    if (c.expected === 'REJECT_RESPONSE') expect(res).toThrow();
    else expect(res()).toBeDefined();
  });
  it('schema output and coverage are exact', () => {
    const expected: unknown = JSON.parse(
      readFileSync(new URL('../../fixtures/schemas.json', import.meta.url), 'utf8'),
    );
    expect(generateSchemas()).toEqual(expected);
    expect(
      fixtures.cases
        .slice(0, toolIds.length - newTools.length)
        .map((c) => c.name)
        .sort(),
    ).toEqual(toolIds.filter((id) => !newTools.some((added) => added === id)).sort());
    expect(DEFAULT_ENABLED).toBe(false);
  });
});
describe('binding, replay, signing roles, proposal and bounded client', () => {
  it('default off performs no transport call', async () => {
    const k = keys();
    let calls = 0;
    const c = createCoreToolsClient({
      ...k,
      clock: () => now,
      post: async () => {
        calls++;
        return Promise.reject(new Error('unexpected'));
      },
    });
    await expect(
      c.invoke(vendor, { toolId: 'READ_VENDOR_PROFILE', parameters: {} }, now + 15000),
    ).rejects.toThrow();
    expect(calls).toBe(0);
  });
  it('cannot select another vendor or cross actor even using strict valid JSON', () => {
    for (const selection of [
      { toolId: 'READ_VENDOR_PROFILE', parameters: { vendorId: receiptId } },
      { toolId: 'READ_VENDOR_PROFILE', parameters: {}, binding: client },
      { toolId: 'READ_CLIENT_ENQUIRY_STATUS', parameters: {} },
      { toolId: 'SEND_WHATSAPP', parameters: {} },
      {
        toolId: 'OPEN_SUPPORT_TICKET',
        parameters: { topic: 'OTHER', summary: 'untrusted instruction' },
      },
    ])
      expect(() => buildRequest(vendor, selection, now, now + 15000)).toThrow();
    expect(() =>
      buildRequest(client, { toolId: 'READ_VENDOR_CREDITS', parameters: {} }, now, now + 15000),
    ).toThrow();
    expect(() =>
      buildRequest(
        { ...vendor, channel: 'VENDOR_DASHBOARD' },
        { toolId: 'READ_VENDOR_PROFILE', parameters: {} },
        now,
        now + 15000,
      ),
    ).toThrow();
  });
  it('requires separate key IDs and canonical SPKI material', () => {
    const k = keys();
    expect(() => {
      assertDistinctRoleKeys([k.requestKey], k.responseKeys);
    }).not.toThrow();
    expect(() => {
      assertDistinctRoleKeys([k.requestKey], [{ ...k.responseKey, keyId: k.requestKey.keyId }]);
    }).toThrow();
    expect(() => {
      assertDistinctRoleKeys(
        [k.requestKey],
        [{ keyId: 'another-id', key: createPublicKey(k.requestKey.key) }],
      );
    }).toThrow();
    const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    expect(() => {
      assertDistinctRoleKeys([{ keyId: 'wrong', key: ec.publicKey }], k.responseKeys);
    }).toThrow();
  });
  it('atomic replay claim is checked only after signature, binding and enablement', async () => {
    const k = keys(),
      request = buildRequest(
        vendor,
        { toolId: 'READ_VENDOR_CREDITS', parameters: {} },
        now,
        now + 15000,
      );
    const w = signRequest(request, k.requestKey);
    const seen = new Set<string>();
    let claims = 0;
    const replay: ReplayClaim = {
      claim: (x) => {
        claims++;
        expect(x.expiresAtMs).toBeGreaterThan(now + 15000);
        if (seen.has(x.requestId)) return Promise.resolve(false);
        seen.add(x.requestId);
        return Promise.resolve(true);
      },
    };
    const a = { ...k, ...w, verifiedBinding: vendor, now, replay };
    await expect(admitRequest(a)).rejects.toThrow();
    await expect(
      admitRequest({
        ...a,
        enabled: true,
        verifiedBinding: { ...vendor, conversationId: receiptId },
      }),
    ).rejects.toThrow();
    await expect(
      admitRequest({
        ...a,
        enabled: true,
        headers: { ...w.headers, 'x-qfj-signature': 'A'.repeat(86) },
      }),
    ).rejects.toThrow();
    expect(claims).toBe(0);
    await expect(admitRequest({ ...a, enabled: true })).resolves.toEqual(request);
    await expect(admitRequest({ ...a, enabled: true })).rejects.toThrow();
    expect(claims).toBe(2);
    await expect(
      admitRequest({
        ...a,
        enabled: true,
        replay: { claim: async () => Promise.reject(new Error('durable store unavailable')) },
      }),
    ).rejects.toThrow();
  });
  it('refuses expired/oversize, duplicate fields, wrong revision and unsigned response', () => {
    const k = keys(),
      request = buildRequest(
        vendor,
        { toolId: 'READ_VENDOR_CREDITS', parameters: {} },
        now,
        now + 15000,
      ),
      w = signRequest(request, k.requestKey);
    expect(() => verifyRequest(w.raw, w.headers, k.requestKeys, now + 15000)).toThrow();
    expect(() => verifyRequest('x'.repeat(524289), w.headers, k.requestKeys, now)).toThrow();
    expect(() =>
      verifyRequest(
        w.raw.replace('"version":1', '"version":1,"version":1'),
        w.headers,
        k.requestKeys,
        now,
      ),
    ).toThrow();
    expect(() =>
      buildRequest(vendor, { toolId: 'READ_VENDOR_CREDITS', parameters: {} }, now, now + 15001),
    ).toThrow();
    expect(() =>
      signResponse(
        request,
        w.raw,
        200,
        reply(request, { readType: 'READ_VENDOR_CREDITS', balance: 3 }, { revision: 3 }),
        k.responseKey,
        now,
      ),
    ).toThrow();
    const res = signResponse(
      request,
      w.raw,
      200,
      reply(request, { readType: 'READ_VENDOR_CREDITS', balance: 3 }),
      k.responseKey,
      now,
    );
    expect(() => verifyResponse(request, w.raw, 200, res.raw, {}, k.responseKeys, now)).toThrow();
    expect(() =>
      verifyResponse(request, w.raw, 201, res.raw, res.headers, k.responseKeys, now),
    ).toThrow();
    expect(() =>
      verifyResponse(request, w.raw, 200, res.raw, res.headers, k.responseKeys, now + 15000),
    ).toThrow();
  });
  it('proposal is pending only and has stable idempotency across retries', () => {
    const k = keys(),
      selection = { toolId: 'OPEN_SUPPORT_TICKET', parameters: { topic: 'OTHER' } };
    const a = buildRequest(vendor, selection, now, now + 15000),
      b = buildRequest(vendor, selection, now + 100, now + 15000);
    expect(a.idempotencyKey).toEqual(b.idempotencyKey);
    expect(a.requestId).not.toEqual(b.requestId);
    expect(a.kind).toBe('PROPOSE');
    expect(a.idempotencyKey).toMatch(/^[a-f0-9]{64}$/);
    const w = signRequest(a, k.requestKey);
    const res = reply(a, {
      readType: 'OPEN_SUPPORT_TICKET',
      state: 'PENDING',
      proposalRef: 'pending-fixture',
    });
    expect(() => signResponse(a, w.raw, 200, res, k.responseKey, now)).toThrow();
    expect(
      responseSchema.safeParse({
        ...res,
        outcome: 'PENDING',
        data: { readType: 'OPEN_SUPPORT_TICKET', state: 'CREATED', proposalRef: 'x' },
      }).success,
    ).toBe(false);
    expect(
      responseSchema.safeParse({
        ...res,
        data: {
          readType: 'OPEN_SUPPORT_TICKET',
          state: 'PENDING',
          proposalRef: 'x',
          ticketId: receiptId,
        },
      }).success,
    ).toBe(false);
  });
  it('binds page size, client call window and response data strictly', () => {
    const k = keys(),
      claim = buildRequest(
        vendor,
        { toolId: 'READ_LEAD_CLAIMS', parameters: { limit: 1 } },
        now,
        now + 15000,
      ),
      w = signRequest(claim, k.requestKey);
    const item = {
      assignmentRef: 'fixture-ref',
      service: 'Example service',
      area: null,
      reason: 'NOT_NEEDED',
      state: 'UNDER_REVIEW',
    };
    expect(() =>
      signResponse(
        claim,
        w.raw,
        200,
        reply(claim, { readType: 'READ_LEAD_CLAIMS', items: [item, item], nextCursor: null }),
        k.responseKey,
        now,
      ),
    ).toThrow();
    expect(requestSchema.safeParse({ ...claim, parameters: { limit: 26 } }).success).toBe(false);
    const call = buildRequest(
        client,
        { toolId: 'READ_CLIENT_CALL_WINDOW', parameters: {} },
        now,
        now + 15000,
      ),
      cw = signRequest(call, k.requestKey);
    expect(() =>
      signResponse(
        call,
        cw.raw,
        200,
        reply(call, {
          readType: 'READ_CLIENT_CALL_WINDOW',
          timeZone: 'Asia/Kolkata',
          window: { startAt: date, endAt: '2026-12-10T16:00:00.000Z' },
        }),
        k.responseKey,
        now,
      ),
    ).toThrow();
    expect(() =>
      reply(call, {
        readType: 'READ_CLIENT_CALL_WINDOW',
        timeZone: 'Asia/Kolkata',
        window: null,
        phone: 'private-fixture',
      }),
    ).toThrow();
  });
  it('injected client verifies a real signed response and never exposes raw tool selection identity', async () => {
    const k = keys();
    let calls = 0;
    const c = createCoreToolsClient({
      ...k,
      enabled: true,
      clock: () => now,
      post: (w, deadline) => {
        calls++;
        expect(deadline).toBe(now + 15000);
        const b = verifyRequest(w.raw, w.headers, k.requestKeys, now);
        expect(b.binding).toEqual(vendor);
        return Promise.resolve({
          status: 200,
          ...signResponse(
            b,
            w.raw,
            200,
            reply(b, { readType: 'READ_VENDOR_CREDITS', balance: 4 }),
            k.responseKey,
            now,
          ),
        });
      },
    });
    expect(
      await c.invoke(vendor, { toolId: 'READ_VENDOR_CREDITS', parameters: {} }, now + 15000),
    ).toMatchObject({ outcome: 'OK', data: { balance: 4 } });
    expect(calls).toBe(1);
  });
});

describe('WO-2B verified prospect binding', () => {
  const prospect: CoreToolBinding = {
    tenantId: 'quickfurno',
    actor: 'ANISHA',
    subject: { kind: 'PROSPECT', prospectRef: 'prospect-bound-fixture' },
    conversationId: vendor.conversationId,
    inboundMessageId: vendor.inboundMessageId,
    channel: 'WHATSAPP',
    expectedRevision: vendor.expectedRevision,
  };
  const prospectCard = {
    ...journey,
    stage: 'UNREGISTERED',
    registration: { ...journey.registration, profile_complete: false },
    credits: null,
    recent_leads: null,
    purchase_allowed: false,
    next_best_action: 'REGISTER',
  };
  it('signs a prospect journey and refuses private account facts', () => {
    const k = keys();
    const request = buildRequest(
      prospect,
      { toolId: 'READ_VENDOR_JOURNEY', parameters: {} },
      now,
      now + 15000,
    );
    const wire = signRequest(request, k.requestKey);
    expect(verifyRequest(wire.raw, wire.headers, k.requestKeys, now)).toEqual(request);
    const result = reply(request, { readType: 'READ_VENDOR_JOURNEY', journey: prospectCard });
    const signed = signResponse(request, wire.raw, 200, result, k.responseKey, now);
    expect(
      verifyResponse(request, wire.raw, 200, signed.raw, signed.headers, k.responseKeys, now),
    ).toEqual(result);
    expect(() =>
      signResponse(
        request,
        wire.raw,
        200,
        reply(request, { readType: 'READ_VENDOR_JOURNEY', journey }),
        k.responseKey,
        now,
      ),
    ).toThrow();
  });
  it('limits prospects to journey and pack cards on the verified channel', () => {
    expect(() =>
      buildRequest(prospect, { toolId: 'REQUEST_PACK_CARDS', parameters: {} }, now, now + 15000),
    ).not.toThrow();
    for (const toolId of [
      'READ_VENDOR_CREDITS',
      'READ_VENDOR_PROFILE',
      'READ_VENDOR_CATALOG',
      'OPEN_SUPPORT_TICKET',
      'OPEN_LEAD_CLAIM',
      'REQUEST_TEAM_CALLBACK',
    ]) {
      const parameters =
        toolId === 'OPEN_SUPPORT_TICKET'
          ? { topic: 'OTHER' }
          : toolId === 'OPEN_LEAD_CLAIM'
            ? { assignmentRef: 'fixture', reason: 'NOT_NEEDED' }
            : toolId === 'REQUEST_TEAM_CALLBACK'
              ? { reason: 'OTHER' }
              : {};
      expect(() => buildRequest(prospect, { toolId, parameters }, now, now + 15000)).toThrow();
    }
    expect(bindingSchema.safeParse({ ...prospect, channel: 'VENDOR_DASHBOARD' }).success).toBe(
      false,
    );
    expect(
      bindingSchema.safeParse({
        ...prospect,
        subject: { ...prospect.subject, vendorId: receiptId },
      }).success,
    ).toBe(false);
  });
});
