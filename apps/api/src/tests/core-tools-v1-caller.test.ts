import { createPublicKey, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  PATH,
  PROTOCOL,
  bindingSchema,
  buildRequest,
  verifyRequest,
  signResponse,
  responseSchema,
  responseSigningInput,
  type CoreToolRequest,
  type CoreToolResponse,
  type Wire,
} from '@qf-jarvis/core-tools-v1';
import type { TurnBinding } from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import {
  createCoreToolsCaller,
  exchangeCoreToolsResponse,
  publicIdentity,
  selectCoreFact,
  safeCoreToolsReply,
  pendingSupportText,
  type CoreToolsPost,
  type CoreToolsCallerConfig,
  type RiyaCoreTurn,
  type CoreToolsFlags,
} from '../core-tools-v1-client/caller.js';

const wireSchema = z.strictObject({ raw: z.string(), headers: z.record(z.string(), z.string()) });
const keySchema = z.strictObject({ keyId: z.string(), publicKeyPem: z.string() });
const fixtures = z
  .strictObject({
    fixtureOnly: z.literal(true),
    protocol: z.literal(PROTOCOL),
    path: z.literal(PATH),
    requestKeys: z.array(keySchema),
    responseKeys: z.array(keySchema),
    cases: z.array(
      z.strictObject({
        name: z.string(),
        binding: bindingSchema,
        verificationTime: z.string(),
        request: wireSchema,
        response: wireSchema.extend({ status: z.number() }),
        expected: z.enum(['VALID', 'REJECT_REQUEST', 'REJECT_RESPONSE']),
      }),
    ),
  })
  .parse(
    JSON.parse(
      readFileSync(
        new URL(
          '../../../../packages/core-tools-v1/fixtures/signed-fixtures.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as unknown,
  );
const fixtureRequestKeys = fixtures.requestKeys.map((k) => ({
  keyId: k.keyId,
  key: createPublicKey(k.publicKeyPem),
}));
const fixtureResponseKeys = fixtures.responseKeys.map((k) => ({
  keyId: k.keyId,
  key: createPublicKey(k.publicKeyPem),
}));
const endpoint = 'https://quickfurno.in' + PATH;
const NOW = Date.parse('2026-12-10T12:00:00.000Z');
const id = () => randomUUID();
const enabledFlags = {
  READ_CLIENT_ENQUIRY_STATUS: true,
  READ_CLIENT_CALL_WINDOW: true,
  OPEN_SUPPORT_TICKET: true,
} as const;
const statusSelection = { toolId: 'READ_CLIENT_ENQUIRY_STATUS', parameters: {} } as const;
const windowSelection = { toolId: 'READ_CLIENT_CALL_WINDOW', parameters: {} } as const;
const ticketSelection = {
  toolId: 'OPEN_SUPPORT_TICKET',
  parameters: { topic: 'BAD_LEAD' },
} as const;
function riyaTurn(over: Partial<RiyaCoreTurn> = {}): RiyaCoreTurn {
  return {
    assignedActor: 'RIYA',
    subjectType: 'client',
    clientLeadId: id(),
    conversationId: id(),
    inboundMessageId: id(),
    conversationRevision: 5,
    ...over,
  };
}
function vendorTurn(): TurnBinding {
  return {
    tenantId: 'quickfurno',
    actor: 'ANISHA',
    vendorId: id(),
    conversationId: id(),
    inboundMessageId: id(),
    channel: 'WHATSAPP',
    expectedRevision: 4,
  };
}
type Transform = (
  req: CoreToolRequest,
  raw: string,
  response: Wire & { status: number },
) => Wire & { status: number };
function harness(
  options: {
    flags?: CoreToolsFlags;
    mode?: CoreToolsCallerConfig['mode'];
    responseData?: unknown;
    errorCodes?: string[];
    transform?: Transform;
    late?: boolean;
    unsignedStatus?: number;
    requestId?: () => ReturnType<typeof randomUUID>;
  } = {},
) {
  const jarvis = generateKeyPairSync('ed25519');
  const core = generateKeyPairSync('ed25519');
  const other = generateKeyPairSync('ed25519');
  const requestKey = { keyId: 'request.synthetic', key: jarvis.privateKey };
  const responseKey = { keyId: 'response.synthetic', key: core.privateKey };
  const responseKeys = [{ keyId: responseKey.keyId, key: core.publicKey }];
  const requests: CoreToolRequest[] = [];
  let now = NOW;
  const post = vi.fn<CoreToolsPost>((url, init) => {
    expect(url).toBe(endpoint);
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    expect(init.headers['content-type']).toBe('application/json');
    expect(init.signal.aborted).toBe(false);
    const req = verifyRequest(
      init.body,
      init.headers,
      [{ keyId: requestKey.keyId, key: jarvis.publicKey }],
      now,
    );
    expect(Date.parse(req.deadlineAt) - Date.parse(req.issuedAt)).toBeLessThanOrEqual(15_000);
    requests.push(req);
    if (options.unsignedStatus !== undefined)
      return Promise.resolve({ status: options.unsignedStatus, raw: '{}', headers: {} });
    const code = options.errorCodes?.[requests.length - 1];
    const issuedAt = new Date(now).toISOString();
    const common = {
      protocol: PROTOCOL,
      version: 1,
      requestId: req.requestId,
      issuedAt,
      binding: req.binding,
      toolId: req.toolId,
      kind: req.kind,
      caller: 'quickfurno-core',
      audience: 'qf-jarvis',
    };
    let result: CoreToolResponse;
    if (code !== undefined) {
      result = responseSchema.parse({
        ...common,
        outcome: 'ERROR',
        error: { code, retryable: false },
      });
    } else {
      const data =
        options.responseData ??
        (req.toolId === 'OPEN_SUPPORT_TICKET'
          ? { readType: req.toolId, state: 'PENDING', proposalRef: 'synthetic.pending' }
          : req.toolId === 'READ_CLIENT_CALL_WINDOW'
            ? {
                readType: req.toolId,
                timeZone: 'Asia/Kolkata',
                window: {
                  startAt: '2026-12-11T04:00:00.000Z',
                  endAt: '2026-12-11T06:00:00.000Z',
                },
              }
            : { readType: req.toolId, status: 'ASSIGNED' });
      result = responseSchema.parse({
        ...common,
        outcome: req.kind === 'READ' ? 'OK' : 'PENDING',
        revision: req.binding.expectedRevision,
        receiptId: id(),
        observedAt: issuedAt,
        ...(req.kind === 'PROPOSE' ? { idempotencyKey: req.idempotencyKey } : {}),
        data,
      });
    }
    const status = result.outcome === 'ERROR' ? 503 : result.outcome === 'PENDING' ? 202 : 200;
    const signed = { status, ...signResponse(req, init.body, status, result, responseKey, now) };
    const transformed = options.transform?.(req, init.body, signed) ?? signed;
    if (options.late) now += 15_000;
    return Promise.resolve(transformed);
  });
  const config: CoreToolsCallerConfig = {
    mode: options.mode ?? 'production',
    environment: 'production',
    baseUrl: 'https://quickfurno.in',
    flags: options.flags ?? enabledFlags,
    post,
    clock: () => now,
    credentials: {
      requestKey,
      responseKeys,
      otherRoles: [publicIdentity('other.synthetic', other.publicKey)],
    },
    ...(options.requestId === undefined ? {} : { requestId: options.requestId }),
  };
  return { caller: createCoreToolsCaller(config), config, requests, post, responseKey };
}

describe('recorded portable signed fixtures through the common caller exchange', () => {
  it.each(fixtures.cases)('$name', async (c) => {
    const clock = () => Date.parse(c.verificationTime);
    const post = vi.fn<CoreToolsPost>((url, init) => {
      expect(url).toBe(endpoint);
      expect(init.body).toBe(c.request.raw);
      expect(init.headers).toEqual(c.request.headers);
      expect(init.redirect).toBe('error');
      return Promise.resolve(c.response);
    });
    // The fixture contains public keys only. Invalid recorded requests are rejected before transport;
    // verified recorded requests exercise the same exchange and verifier as the real caller.
    if (c.expected === 'REJECT_REQUEST') {
      expect(() =>
        verifyRequest(c.request.raw, c.request.headers, fixtureRequestKeys, clock()),
      ).toThrow();
      expect(post).not.toHaveBeenCalled();
      return;
    }
    const request = verifyRequest(c.request.raw, c.request.headers, fixtureRequestKeys, clock());
    const response = await exchangeCoreToolsResponse({
      endpoint,
      request,
      signed: c.request,
      responseKeys: fixtureResponseKeys,
      clock,
      post,
    });
    expect(post).toHaveBeenCalledOnce();
    if (c.expected === 'REJECT_RESPONSE') expect(response).toBeNull();
    else expect(response).not.toBeNull();
  });
});

describe('closed per-turn selection and signed caller', () => {
  it('binds two vendor subjects and two client subjects only from trusted turn references', async () => {
    const h = harness();
    const leads = [riyaTurn(), riyaTurn()];
    const vendors = [vendorTurn(), vendorTurn()];
    for (const turn of leads) {
      expect(await h.caller.forRiyaTurn(turn)?.invoke(statusSelection, NOW + 15_000)).toEqual({
        kind: 'FACT',
        text: 'Your enquiry has been assigned to professionals.',
      });
    }
    for (const binding of vendors) {
      const outcome = await h.caller.forVendorTurn(binding)?.invoke(ticketSelection, NOW + 15_000);
      expect(outcome).toEqual({ kind: 'PENDING', text: pendingSupportText });
      expect(JSON.stringify(outcome)).not.toMatch(/ticket created|synthetic\.pending/i);
    }
    expect(h.requests.map((r) => r.binding.subject)).toEqual([
      ...leads.map((t) => ({ kind: 'CLIENT', leadId: t.clientLeadId })),
      ...vendors.map((t) => ({ kind: 'VENDOR', vendorId: t.vendorId })),
    ]);
    expect(h.requests[2]?.binding).toMatchObject({
      conversationId: vendors[0]?.conversationId,
      inboundMessageId: vendors[0]?.inboundMessageId,
      expectedRevision: vendors[0]?.expectedRevision,
    });
    expect(h.requests[2]?.idempotencyKey).toMatch(/^[0-9a-f]{64}$/u);
    expect(h.requests[2]?.idempotencyKey).not.toBe(h.requests[3]?.idempotencyKey);
    const bad = [
      { ...statusSelection, leadId: leads[1]?.clientLeadId },
      { ...statusSelection, parameters: { leadId: leads[1]?.clientLeadId } },
      { ...ticketSelection, parameters: { topic: 'BAD_LEAD', vendorId: vendors[1]?.vendorId } },
      { toolId: 'READ_VENDOR_CREDITS', parameters: {} },
    ];
    for (const [i, selection] of bad.entries()) {
      const scope = i < 2 ? h.caller.forRiyaTurn(riyaTurn()) : h.caller.forVendorTurn(vendorTurn());
      expect(await scope?.invoke(selection, NOW + 15_000)).toMatchObject({ kind: 'REFUSED' });
    }
    expect(h.post).toHaveBeenCalledTimes(4);
  });
  it('selector sees only text, names and permitted topic choices, never binding or results', async () => {
    const h = harness();
    const t = riyaTurn();
    const select = vi.fn(() => Promise.resolve(statusSelection));
    const result = await selectCoreFact(
      h.caller.forRiyaTurn(t),
      select,
      'RIYA',
      'What is my enquiry status?',
      NOW + 15_000,
    );
    expect(result).toMatchObject({ kind: 'FACT' });
    expect(select).toHaveBeenCalledWith({
      actor: 'RIYA',
      message: 'What is my enquiry status?',
      available: ['READ_CLIENT_ENQUIRY_STATUS', 'READ_CLIENT_CALL_WINDOW'],
    });
    expect(JSON.stringify(select.mock.calls)).not.toContain(t.conversationId);
    if (t.clientLeadId === undefined) throw Error('fixture');
    const unsafe = vi.fn(() => Promise.resolve(statusSelection));
    expect(
      await selectCoreFact(
        h.caller.forRiyaTurn(t),
        unsafe,
        'RIYA',
        'Status ' + t.clientLeadId,
        NOW + 15_000,
      ),
    ).toBeUndefined();
    expect(unsafe).not.toHaveBeenCalled();
  });
  it('no lead ID, wrong actor, wrong subject or qualification => no client scope', () => {
    const h = harness();
    const { clientLeadId: _ignored, ...without } = riyaTurn();
    for (const turn of [
      without,
      riyaTurn({ clientLeadId: 'invalid' }),
      riyaTurn({ assignedActor: 'AAROHI' }),
      riyaTurn({ subjectType: 'vendor' }),
      riyaTurn({ turnPurpose: 'lead_qualification' }),
    ])
      expect(h.caller.forRiyaTurn(turn)).toBeUndefined();
    expect(h.post).not.toHaveBeenCalled();
  });
  it.each([
    { mode: 'OFF' as const, flags: enabledFlags },
    { mode: 'staging' as const, flags: enabledFlags },
    { mode: 'production' as const, flags: {} },
  ])('defaults/refuses disabled or mismatched mode %j with zero calls', (options) => {
    const h = harness(options);
    expect(h.caller.forRiyaTurn(riyaTurn())).toBeUndefined();
    expect(h.caller.forVendorTurn(vendorTurn())).toBeUndefined();
    expect(h.post).not.toHaveBeenCalled();
  });
  it('enables each flag independently and consumes a scope at most once', async () => {
    const h = harness({ flags: { READ_CLIENT_CALL_WINDOW: true } });
    expect(h.caller.forVendorTurn(vendorTurn())).toBeUndefined();
    const scope = h.caller.forRiyaTurn(riyaTurn());
    expect(scope?.available).toEqual(['READ_CLIENT_CALL_WINDOW']);
    expect(await scope?.invoke(windowSelection, NOW + 15_000)).toMatchObject({
      kind: 'FACT',
      text: 'The recorded call window is 2026-12-11, 09:30 to 11:30 IST. This does not guarantee a call.',
    });
    expect(await scope?.invoke(windowSelection, NOW + 15_000)).toMatchObject({
      kind: 'REFUSED',
      code: 'ALREADY_SELECTED',
    });
    expect(h.post).toHaveBeenCalledOnce();
  });
  it('UNKNOWN and null window cannot generate a factual assertion', async () => {
    const a = harness({ responseData: { readType: statusSelection.toolId, status: 'UNKNOWN' } });
    const b = harness({
      responseData: { readType: windowSelection.toolId, timeZone: 'Asia/Kolkata', window: null },
    });
    const x = await a.caller.forRiyaTurn(riyaTurn())?.invoke(statusSelection, NOW + 15_000);
    const y = await b.caller.forRiyaTurn(riyaTurn())?.invoke(windowSelection, NOW + 15_000);
    expect(x).toMatchObject({ kind: 'REFUSED', code: 'UNKNOWN_STATUS' });
    expect(y).toMatchObject({ kind: 'REFUSED', code: 'NO_WINDOW' });
    if (x !== undefined && y !== undefined) {
      expect(safeCoreToolsReply(x)).not.toContain('assigned');
      expect(safeCoreToolsReply(y)).not.toContain('will call');
    }
  });
  it.each([400, 401, 404, 503])(
    'unsigned %s is a single closed refusal',
    async (unsignedStatus) => {
      const h = harness({ unsignedStatus });
      expect(
        await h.caller.forRiyaTurn(riyaTurn())?.invoke(statusSelection, NOW + 15_000),
      ).toMatchObject({ kind: 'REFUSED' });
      expect(h.post).toHaveBeenCalledOnce();
    },
  );
  it.each([
    'STALE_REVISION',
    'IDENTITY_MISMATCH',
    'SUBJECT_BLOCKED',
    'POLICY_REFUSED',
    'CHANNEL_DISABLED',
    'REPLAY',
  ])('signed %s never retries', async (code) => {
    const h = harness({ errorCodes: [code] });
    expect(
      await h.caller.forVendorTurn(vendorTurn())?.invoke(ticketSelection, NOW + 15_000),
    ).toEqual({ kind: 'REFUSED', code });
    expect(h.post).toHaveBeenCalledOnce();
  });
  it.each(['UNAVAILABLE', 'RATE_LIMITED'])(
    'signed %s gets at most one fresh request with unchanged binding and proposal identity',
    async (code) => {
      const h = harness({ errorCodes: [code, code] });
      expect(
        await h.caller.forVendorTurn(vendorTurn())?.invoke(ticketSelection, NOW + 15_000),
      ).toMatchObject({ kind: 'REFUSED', code });
      expect(h.post).toHaveBeenCalledTimes(2);
      expect(h.requests[0]?.requestId).not.toBe(h.requests[1]?.requestId);
      expect(h.requests[0]?.binding).toEqual(h.requests[1]?.binding);
      expect(h.requests[0]?.idempotencyKey).toBe(h.requests[1]?.idempotencyKey);
      expect(h.requests[0]?.deadlineAt).toBe(h.requests[1]?.deadlineAt);
    },
  );
  it('does not retry a reused request identifier even on transient error', async () => {
    const same = id();
    const h = harness({ errorCodes: ['UNAVAILABLE'], requestId: () => same });
    expect(
      await h.caller.forVendorTurn(vendorTurn())?.invoke(ticketSelection, NOW + 15_000),
    ).toMatchObject({ kind: 'REFUSED', code: 'REPLAY' });
    expect(h.post).toHaveBeenCalledOnce();
  });
  it.each([
    ['status', (_r, _raw, s) => ({ ...s, status: 201 })],
    ['raw body', (_r, _raw, s) => ({ ...s, raw: s.raw.replace('ASSIGNED', 'CLOSED') })],
    ['key ID', (_r, _raw, s) => ({ ...s, headers: { ...s.headers, 'x-qfj-key-id': 'wrong' } })],
    [
      'signature',
      (_r, _raw, s) => ({ ...s, headers: { ...s.headers, 'x-qfj-response-signature': 'invalid' } }),
    ],
    ['oversize', (_r, _raw, s) => ({ ...s, raw: 'x'.repeat(524_289) })],
  ] satisfies [string, Transform][])('rejects tampered %s', async (_name, transform) => {
    const h = harness({ transform });
    expect(
      await h.caller.forRiyaTurn(riyaTurn())?.invoke(statusSelection, NOW + 15_000),
    ).toMatchObject({ kind: 'REFUSED' });
    expect(h.post).toHaveBeenCalledOnce();
  });
  it.each(['binding', 'revision'])('refuses even a correctly signed wrong %s', async (field) => {
    const h = harness({
      transform(req, raw, response) {
        const body = responseSchema.parse(JSON.parse(response.raw) as unknown);
        if (body.outcome !== 'OK') throw Error('fixture');
        const next =
          field === 'revision'
            ? { ...body, revision: body.revision + 1 }
            : { ...body, binding: { ...body.binding, conversationId: id() } };
        const changed = JSON.stringify(next);
        const signature = sign(
          null,
          Buffer.from(
            responseSigningInput(
              req,
              raw,
              response.status,
              body.issuedAt,
              h.responseKey.keyId,
              changed,
            ),
          ),
          h.responseKey.key,
        ).toString('base64url');
        return {
          ...response,
          raw: changed,
          headers: { ...response.headers, 'x-qfj-response-signature': signature },
        };
      },
    });
    expect(
      await h.caller.forRiyaTurn(riyaTurn())?.invoke(statusSelection, NOW + 15_000),
    ).toMatchObject({ kind: 'REFUSED' });
  });
  it('rejects a valid response arriving at the deadline', async () => {
    const h = harness({ late: true });
    expect(
      await h.caller.forRiyaTurn(riyaTurn())?.invoke(statusSelection, NOW + 15_000),
    ).toMatchObject({ kind: 'REFUSED' });
  });
  it('refuses fixture IDs, renamed fixture SPKI, and same-role key IDs or SPKI', () => {
    const h = harness();
    const creds = h.config.credentials;
    if (
      creds === undefined ||
      fixtureResponseKeys[0] === undefined ||
      creds.responseKeys[0] === undefined
    )
      throw Error('fixture');
    for (const credentials of [
      { ...creds, requestKey: { ...creds.requestKey, keyId: 'FIXTURE_CORE_TOOLS_REQUEST' } },
      { ...creds, responseKeys: [{ ...fixtureResponseKeys[0], keyId: 'renamed.synthetic' }] },
      { ...creds, otherRoles: [{ keyId: creds.requestKey.keyId, spkiSha256: 'a'.repeat(64) }] },
      { ...creds, otherRoles: [publicIdentity('different.synthetic', creds.requestKey.key)] },
      { ...creds, otherRoles: [publicIdentity('different.synthetic', creds.responseKeys[0].key)] },
      {
        ...creds,
        responseKeys: [
          { keyId: 'different.synthetic', key: createPublicKey(creds.requestKey.key) },
        ],
      },
    ])
      expect(() => createCoreToolsCaller({ ...h.config, credentials })).toThrow(
        'core-tools-config-refused',
      );
    expect(h.post).not.toHaveBeenCalled();
  });
  it('shared buildRequest produces the same proposal identity for a repeated selection', () => {
    const vendor = vendorTurn();
    const binding = {
      tenantId: vendor.tenantId,
      actor: vendor.actor,
      subject: { kind: 'VENDOR' as const, vendorId: vendor.vendorId },
      conversationId: vendor.conversationId,
      inboundMessageId: vendor.inboundMessageId,
      channel: vendor.channel,
      expectedRevision: vendor.expectedRevision,
    };
    const a = buildRequest(binding, ticketSelection, NOW, NOW + 15_000);
    const b = buildRequest(binding, ticketSelection, NOW, NOW + 15_000);
    expect(a.idempotencyKey).toBe(b.idempotencyKey);
  });
});
