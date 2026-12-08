// Offline synthetic wire fixtures. Private keys are ephemeral in-memory only.
// The output contains ONLY public test verification keys, never deployment credentials.
import { generateKeyPairSync, createHash, randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  VENDOR_SUPPORT_PATHS,
  SUPPORT_ERROR_CODES,
  NO_REPLY_CODES,
  signSupportRequest,
  signSupportResponse,
  verifySupportRequest,
  verifySupportResponse,
} from '../../apps/quickfurno-gateway/dist/vendor-support-contract.js';

const root = resolve(process.argv[2] ?? 'docs/contracts/vendor-support-v1');
mkdirSync(root, { recursive: true });
const now = '2026-12-08T10:00:00.000Z';
const deadlineAt = '2026-12-08T10:00:20.000Z';
const vendorId = '11111111-1111-4111-8111-111111111111';
const conversationId = '22222222-2222-4222-8222-222222222222';
const inboundMessageId = '33333333-3333-4333-8333-333333333333';
const assignmentId = '44444444-4444-4444-8444-444444444444';
const orderId = '55555555-5555-4555-8555-555555555555';
const ticketId = '66666666-6666-4666-8666-666666666666';
const replyId = '77777777-7777-4777-8777-777777777777';
const receiptId = '88888888-8888-4888-8888-888888888888';
const ticketActionId = '99999999-9999-4999-8999-999999999999';
const handoverActionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const proposalId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const makeKey = (keyId) => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { signing: { keyId, key: privateKey }, verification: { keyId, key: publicKey } };
};
const keys = {
  coreRequest: makeKey('FIXTURE_CORE_REQUEST_ONLY'),
  coreResponse: makeKey('FIXTURE_CORE_RESPONSE_ONLY'),
  jarvisRequest: makeKey('FIXTURE_JARVIS_REQUEST_ONLY'),
  jarvisResponse: makeKey('FIXTURE_JARVIS_RESPONSE_ONLY'),
};
const exportedKeys = Object.values(keys).map(({ verification }) => ({
  keyId: verification.keyId,
  publicKeyPem: verification.key.export({ type: 'spki', format: 'pem' }).toString(),
}));
const statusOf = {
  INVALID_CONTRACT: 400,
  AUTHENTICATION_FAILED: 401,
  REQUEST_EXPIRED: 408,
  REPLAY: 409,
  IDENTITY_MISMATCH: 403,
  VENDOR_INELIGIBLE: 403,
  CHANNEL_DISABLED: 403,
  DELIVERY_INELIGIBLE: 403,
  UNOWNED_LINK: 403,
  HUMAN_TAKEOVER: 409,
  AI_PAUSED: 409,
  SUBJECT_BLOCKED: 403,
  STALE_REVISION: 409,
  RATE_LIMITED: 429,
  IDEMPOTENCY_CONFLICT: 409,
  DEADLINE_EXCEEDED: 408,
  CORE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};
const cases = [];
function add(endpoint, name, channel, fields, result, status = 200) {
  const caller = endpoint === 'turns' ? 'quickfurno-core' : 'qf-jarvis';
  const audience = endpoint === 'turns' ? 'qf-jarvis' : 'quickfurno-core';
  const base = {
    protocol: 'qfj.vendor-support',
    version: 1,
    requestId: randomUUID(),
    issuedAt: now,
    caller,
    audience,
    tenantId: 'quickfurno',
    actor: 'ANISHA',
    vendorId,
    conversationId,
    inboundMessageId,
    channel,
    expectedRevision: 4,
  };
  const request = { ...base, deadlineAt, ...fields };
  const response = { ...base, caller: audience, audience: caller, ...result };
  const reqKey = endpoint === 'turns' ? keys.coreRequest : keys.jarvisRequest;
  const resKey = endpoint === 'turns' ? keys.jarvisResponse : keys.coreResponse;
  const requestWire = signSupportRequest(endpoint, request, reqKey.signing);
  const responseWire = signSupportResponse(
    endpoint,
    request,
    requestWire.raw,
    status,
    response,
    resKey.signing,
  );
  const verifiedRequest = verifySupportRequest(
    endpoint,
    requestWire.raw,
    requestWire.headers,
    [reqKey.verification],
    Date.parse(now),
  );
  verifySupportResponse(
    endpoint,
    verifiedRequest,
    requestWire.raw,
    status,
    responseWire.raw,
    responseWire.headers,
    [resKey.verification],
    Date.parse(now),
  );
  cases.push({
    name,
    endpoint,
    path: VENDOR_SUPPORT_PATHS[endpoint],
    method: 'POST',
    verificationTime: now,
    request: requestWire,
    response: { status, ...responseWire },
    expected: 'VALID_SIGNATURE_AND_SCHEMA',
  });
}
for (const channel of ['VENDOR_DASHBOARD', 'WHATSAPP']) {
  const idempotencyKey = createHash('sha256')
    .update([vendorId, conversationId, inboundMessageId, channel].join('\n'))
    .digest('hex');
  const ticket = {
    kind: 'OPEN_SUPPORT_TICKET',
    actionId: ticketActionId,
    topic: 'BAD_LEAD',
    summary: 'You reported a problem with this assigned lead. Our support team will review it.',
    link: { kind: 'LEAD', id: assignmentId },
  };
  const handover = {
    kind: 'HANDOVER_TO_HUMAN',
    actionId: handoverActionId,
    reason: 'VENDOR_REQUEST',
  };
  const receipt = {
    kind: 'OPEN_SUPPORT_TICKET',
    actionId: ticketActionId,
    outcome: 'CREATED',
    ticketId,
    ticketNumber: 'T-1001',
    responsePromise: 'within 24 hours, Monday to Saturday',
    responseDueAt: '2026-12-09T10:00:00.000Z',
    timeZone: 'Asia/Kolkata',
  };
  const queued = { kind: 'QUEUED', channel, replyId };
  const commit = {
    proposalId,
    idempotencyKey,
    actions: [ticket],
    reply: { kind: 'SUPPORT_TICKET_RECEIPT' },
  };
  const committed = {
    idempotencyKey,
    resultingRevision: 5,
    actionReceipts: [receipt],
    delivery: queued,
  };
  const basic = {
    turns: { receivedAt: now },
    material: {},
    read: { readType: 'READ_VENDOR_CREDITS', parameters: {} },
    commit,
    result: { idempotencyKey },
  };
  add('turns', channel + '-accepted', channel, basic.turns, { outcome: 'ACCEPTED' }, 202);
  add('turns', channel + '-duplicate', channel, basic.turns, { outcome: 'ALREADY_ACCEPTED' }, 200);
  add(
    'material',
    channel + '-material',
    channel,
    {},
    {
      outcome: 'OK',
      revision: 4,
      authority: {
        humanTakeover: false,
        jarvisAllowed: true,
        aiPaused: false,
        conversationState: 'OPEN',
        subjectStatus: 'clear',
        dataClass: 'HOSTED_ALLOWED',
        channelDeliveryEligible: true,
        vendorEligible: true,
      },
      inbound: { messageType: 'TEXT', normalizedText: 'Please check this lead.', receivedAt: now },
      history: [
        {
          role: 'VENDOR',
          channel: channel === 'WHATSAPP' ? 'VENDOR_DASHBOARD' : 'WHATSAPP',
          text: 'I need help with leads.',
          occurredAt: '2026-12-08T09:58:00.000Z',
        },
      ],
    },
  );
  add('read', channel + '-credits', channel, basic.read, {
    outcome: 'OK',
    revision: 4,
    readReceiptId: receiptId,
    observedAt: now,
    data: { readType: 'READ_VENDOR_CREDITS', balance: 6 },
  });
  add(
    'read',
    channel + '-leads',
    channel,
    { readType: 'READ_RECENT_LEADS', parameters: { limit: 10 } },
    {
      outcome: 'OK',
      revision: 4,
      readReceiptId: receiptId,
      observedAt: now,
      data: {
        readType: 'READ_RECENT_LEADS',
        items: [
          {
            assignmentId,
            service: 'Modular kitchen',
            area: 'Baner',
            assignedAt: now,
            vendorStage: 'assigned',
            reported: false,
          },
        ],
        nextCursor: null,
      },
    },
  );
  add(
    'read',
    channel + '-payments',
    channel,
    { readType: 'READ_RECENT_PAYMENTS', parameters: { limit: 25 } },
    {
      outcome: 'OK',
      revision: 4,
      readReceiptId: receiptId,
      observedAt: now,
      data: {
        readType: 'READ_RECENT_PAYMENTS',
        items: [
          {
            orderId,
            packName: 'Example pack',
            amount: 499,
            currency: 'INR',
            status: 'paid',
            date: now,
          },
        ],
        nextCursor: null,
      },
    },
  );
  add('commit', channel + '-ticket-created', channel, commit, {
    outcome: 'COMMITTED',
    result: committed,
  });
  add('commit', channel + '-ticket-existing', channel, commit, {
    outcome: 'COMMITTED',
    result: { ...committed, actionReceipts: [{ ...receipt, outcome: 'EXISTING' }] },
  });
  add('commit', channel + '-ticket-replay', channel, commit, {
    outcome: 'REPLAYED',
    result: committed,
  });
  add(
    'commit',
    channel + '-ticket-handover',
    channel,
    { ...commit, actions: [ticket, handover] },
    {
      outcome: 'COMMITTED',
      result: {
        ...committed,
        actionReceipts: [
          receipt,
          { kind: 'HANDOVER_TO_HUMAN', actionId: handoverActionId, outcome: 'ACCEPTED' },
        ],
      },
    },
  );
  add(
    'commit',
    channel + '-payment-link',
    channel,
    {
      ...commit,
      actions: [{ ...ticket, topic: 'PAYMENT_CREDITS', link: { kind: 'PAYMENT', id: orderId } }],
    },
    { outcome: 'COMMITTED', result: committed },
  );
  add(
    'commit',
    channel + '-text',
    channel,
    {
      ...commit,
      actions: [],
      reply: {
        kind: 'TEXT',
        text: 'Core reports 6 available credits.',
        citations: [],
        readReceiptIds: [receiptId],
      },
    },
    { outcome: 'COMMITTED', result: { ...committed, actionReceipts: [] } },
  );
  for (const reasonCode of NO_REPLY_CODES) {
    add(
      'commit',
      channel + '-no-reply-' + reasonCode,
      channel,
      { ...commit, actions: [], reply: { kind: 'NONE', reasonCode } },
      {
        outcome: 'COMMITTED',
        result: { ...committed, actionReceipts: [], delivery: { kind: 'NO_REPLY', reasonCode } },
      },
    );
  }
  add('result', channel + '-result-committed', channel, basic.result, {
    outcome: 'COMMITTED',
    result: committed,
  });
  for (const outcome of ['PENDING', 'NOT_FOUND', 'REJECTED'])
    add('result', channel + '-result-' + outcome, channel, basic.result, {
      outcome,
      idempotencyKey,
    });
  for (const [endpoint, fields] of Object.entries(basic)) {
    for (const code of SUPPORT_ERROR_CODES) {
      const retryable = ['CORE_UNAVAILABLE', 'INTERNAL_ERROR', 'RATE_LIMITED'].includes(code);
      add(
        endpoint,
        channel + '-' + endpoint + '-error-' + code,
        channel,
        fields,
        {
          outcome: 'ERROR',
          error: { code, retryable, ...(code === 'RATE_LIMITED' ? { retryAfterMs: 60000 } : {}) },
        },
        statusOf[code],
      );
    }
  }
}
const baseCase = cases.find((entry) => entry.name === 'VENDOR_DASHBOARD-material');
const negative = [
  {
    ...baseCase,
    name: 'tampered-response-body',
    response: {
      ...baseCase.response,
      raw: baseCase.response.raw.replace('Please check', 'Please ignore'),
    },
    expected: 'REJECT_RESPONSE',
  },
  {
    ...baseCase,
    name: 'tampered-response-status',
    response: { ...baseCase.response, status: 503 },
    expected: 'REJECT_RESPONSE',
  },
  {
    ...baseCase,
    name: 'missing-response-signature',
    response: {
      ...baseCase.response,
      headers: { 'x-qfj-key-id': keys.coreResponse.verification.keyId },
    },
    expected: 'REJECT_RESPONSE',
  },
  {
    ...baseCase,
    name: 'tampered-request-body',
    request: {
      ...baseCase.request,
      raw: baseCase.request.raw.replace('VENDOR_DASHBOARD', 'WHATSAPP'),
    },
    expected: 'REJECT_REQUEST',
  },
  {
    ...baseCase,
    name: 'expired-request',
    verificationTime: '2026-12-08T10:00:21.000Z',
    expected: 'REJECT_REQUEST',
  },
];
writeFileSync(
  resolve(root, 'signed-fixtures.json'),
  JSON.stringify(
    {
      protocol: 'qfj.vendor-support',
      version: 1,
      fixtureOnly: true,
      publicVerificationKeys: exportedKeys,
      cases: [...cases, ...negative],
    },
    null,
    2,
  ) + '\n',
);
console.log('Signed fixtures:', cases.length, 'negative wire fixtures:', negative.length);
