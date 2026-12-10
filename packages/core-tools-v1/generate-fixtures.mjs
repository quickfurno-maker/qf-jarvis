import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  buildRequest,
  signRequest,
  signResponse,
  requestSigningInput,
  generateSchemas,
  verifyRequest,
  verifyResponse,
  PROTOCOL,
  PATH,
} from './dist/index.js';
// Fixture keys exist only in memory; never enroll or print the private keys.
const req = generateKeyPairSync('ed25519'),
  res = generateKeyPairSync('ed25519');
const requestKey = { keyId: 'FIXTURE_CORE_TOOLS_JARVIS_REQUEST', key: req.privateKey };
const responseKey = { keyId: 'FIXTURE_CORE_TOOLS_CORE_RESPONSE', key: res.privateKey };
const requestKeys = [{ keyId: requestKey.keyId, key: req.publicKey }];
const responseKeys = [{ keyId: responseKey.keyId, key: res.publicKey }];
const date = '2026-12-10T12:00:00.000Z',
  now = Date.parse(date);
const binding = {
  tenantId: 'quickfurno',
  actor: 'ANISHA',
  subject: { kind: 'VENDOR', vendorId: '11111111-1111-4111-8111-111111111111' },
  conversationId: '22222222-2222-4222-8222-222222222222',
  inboundMessageId: '33333333-3333-4333-8333-333333333333',
  channel: 'WHATSAPP',
  expectedRevision: 4,
};
const client = {
  ...binding,
  actor: 'RIYA',
  subject: { kind: 'CLIENT', leadId: '55555555-5555-4555-8555-555555555555' },
};
const itemId = '44444444-4444-4444-8444-444444444444';
const cases = [];
const data = [
  [
    'READ_VENDOR_APPLICATION_STATUS',
    {},
    { status: 'PENDING', stage: 'DOCUMENTS_NEEDED', nextStep: 'GST_PROOF' },
  ],
  [
    'READ_VENDOR_PROFILE',
    {},
    {
      businessName: 'Example Studio',
      services: ['Modular kitchen'],
      areas: ['Baner'],
      officeVerified: true,
      fastResponder: false,
    },
  ],
  ['READ_VENDOR_CREDITS', {}, { balance: 7 }],
  [
    'READ_RECENT_LEADS',
    { limit: 10 },
    {
      items: [
        {
          assignmentId: itemId,
          service: 'Modular kitchen',
          area: 'Baner',
          assignedAt: date,
          vendorStage: 'assigned',
          reported: false,
          status: 'NOT_REACHABLE',
          updateBy: '2026-12-10T13:30:00.000Z',
        },
      ],
      nextCursor: null,
    },
  ],
  [
    'READ_LEAD_CLAIMS',
    { limit: 1, cursor: 'fixture-cursor' },
    {
      items: [
        {
          assignmentRef: 'fixture-ref',
          service: 'Modular kitchen',
          area: 'Baner',
          reason: 'NOT_REACHABLE',
          state: 'UNDER_REVIEW',
        },
      ],
      nextCursor: null,
    },
  ],
  [
    'READ_RECENT_SUPPORT_TICKETS',
    { limit: 10 },
    { items: [{ ticketNumber: 'T-1', status: 'open', updatedAt: date }], nextCursor: null },
  ],
  [
    'READ_RECENT_PAYMENTS',
    { limit: 10 },
    {
      items: [
        {
          orderId: itemId,
          packName: 'Example pack',
          amount: 100,
          currency: 'INR',
          status: 'paid',
          date,
        },
      ],
      nextCursor: null,
    },
  ],
  [
    'READ_VENDOR_CATALOG',
    {},
    {
      catalog: {
        version: 1,
        generatedAt: date,
        packs: [
          {
            name: 'Fixture pack',
            leads: 5,
            totalInr: 100,
            perLeadInr: 20,
            oncePerVendor: true,
            deliveryDays: null,
          },
        ],
        categories: [],
        cities: [],
        areas: [],
      },
    },
  ],
  ['READ_CLIENT_ENQUIRY_STATUS', {}, { status: 'ASSIGNED' }],
  [
    'READ_CLIENT_CALL_WINDOW',
    {},
    { timeZone: 'Asia/Kolkata', window: { startAt: date, endAt: '2026-12-10T13:00:00.000Z' } },
  ],
  [
    'OPEN_SUPPORT_TICKET',
    { topic: 'OTHER' },
    { state: 'PENDING', proposalRef: 'fixture-proposal' },
  ],
];
for (const [toolId, parameters, projection] of data) {
  const b = toolId.startsWith('READ_CLIENT_') ? client : binding;
  const request = buildRequest(b, { toolId, parameters }, now, now + 15000);
  const wire = signRequest(request, requestKey);
  const proposal = request.kind === 'PROPOSE';
  const body = {
    protocol: PROTOCOL,
    version: 1,
    requestId: request.requestId,
    issuedAt: date,
    binding: b,
    toolId,
    kind: request.kind,
    caller: 'quickfurno-core',
    audience: 'qf-jarvis',
    outcome: proposal ? 'PENDING' : 'OK',
    revision: 4,
    receiptId: itemId,
    observedAt: date,
    ...(proposal ? { idempotencyKey: request.idempotencyKey } : {}),
    data: { readType: toolId, ...projection },
  };
  const status = proposal ? 202 : 200;
  const response = signResponse(request, wire.raw, status, body, responseKey, now);
  assert.deepEqual(verifyRequest(wire.raw, wire.headers, requestKeys, now), request);
  verifyResponse(request, wire.raw, status, response.raw, response.headers, responseKeys, now);
  cases.push({
    name: toolId,
    binding: b,
    verificationTime: date,
    request: wire,
    response: { status, ...response },
    expected: 'VALID',
  });
}
const first = cases[0];
const original = verifyRequest(first.request.raw, first.request.headers, requestKeys, now);
const raw = JSON.stringify({ ...original, parameters: { vendorId: itemId } });
const invalidWire = {
  raw,
  headers: {
    ...first.request.headers,
    'x-qfj-signature': sign(
      null,
      Buffer.from(requestSigningInput(original, requestKey.keyId, raw)),
      requestKey.key,
    ).toString('base64url'),
  },
};
cases.push({
  ...first,
  name: 'foreign-parameter-signed',
  request: invalidWire,
  expected: 'REJECT_REQUEST',
});
cases.push({
  ...first,
  name: 'tampered-request',
  request: {
    ...first.request,
    raw: first.request.raw
      .replace('DOCUMENTS_NEEDED', 'SUBMITTED')
      .replace('READ_VENDOR_APPLICATION_STATUS', 'READ_VENDOR_CREDITS'),
  },
  expected: 'REJECT_REQUEST',
});
cases.push({
  ...first,
  name: 'tampered-response',
  response: { ...first.response, raw: first.response.raw.replace('DOCUMENTS_NEEDED', 'SUBMITTED') },
  expected: 'REJECT_RESPONSE',
});
cases.push({
  ...first,
  name: 'expired',
  verificationTime: '2026-12-10T12:00:15.000Z',
  expected: 'REJECT_REQUEST',
});
const signedError = {
  protocol: PROTOCOL,
  version: 1,
  requestId: original.requestId,
  issuedAt: date,
  binding,
  toolId: original.toolId,
  kind: original.kind,
  caller: 'quickfurno-core',
  audience: 'qf-jarvis',
  outcome: 'ERROR',
  error: { code: 'POLICY_REFUSED', retryable: false },
};
cases.push({
  ...first,
  name: 'signed-error',
  response: {
    status: 403,
    ...signResponse(original, first.request.raw, 403, signedError, responseKey, now),
  },
  expected: 'VALID',
});
const dest = new URL('./fixtures/', import.meta.url);
mkdirSync(dest, { recursive: true });
writeFileSync(new URL('schemas.json', dest), JSON.stringify(generateSchemas(), null, 2) + '\n', {
  flag: 'wx',
});
writeFileSync(
  new URL('signed-fixtures.json', dest),
  JSON.stringify(
    {
      fixtureOnly: true,
      protocol: PROTOCOL,
      path: PATH,
      requestKeys: requestKeys.map((k) => ({
        keyId: k.keyId,
        publicKeyPem: k.key.export({ type: 'spki', format: 'pem' }),
      })),
      responseKeys: responseKeys.map((k) => ({
        keyId: k.keyId,
        publicKeyPem: k.key.export({ type: 'spki', format: 'pem' }),
      })),
      cases,
    },
    null,
    2,
  ) + '\n',
  { flag: 'wx' },
);
console.log('Generated', cases.length, 'synthetic signed cases and schemas.');
