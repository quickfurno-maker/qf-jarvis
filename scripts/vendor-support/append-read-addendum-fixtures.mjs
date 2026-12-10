// Explicit append-only synthetic fixtures for the 10 Dec read addendum.
// Private signing keys exist only in memory; never enroll these test keys.
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  VENDOR_SUPPORT_PATHS,
  signSupportRequest,
  signSupportResponse,
  verifySupportRequest,
  verifySupportResponse,
} from '../../apps/quickfurno-gateway/dist/vendor-support-contract.js';

const file = new URL(
  '../../docs/contracts/vendor-support-v1/signed-fixtures.json',
  import.meta.url,
);
const fixture = JSON.parse(readFileSync(file, 'utf8'));
assert.equal(fixture.fixtureOnly, true);
assert.ok(!fixture.cases.some((c) => c.name.startsWith('addendum-20261210-')), 'already appended');
const makeKey = (keyId) => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { signing: { keyId, key: privateKey }, verification: { keyId, key: publicKey } };
};
const reqKey = makeKey('FIXTURE_ADDENDUM_JARVIS_REQUEST_ONLY');
const resKey = makeKey('FIXTURE_ADDENDUM_CORE_RESPONSE_ONLY');
const now = '2026-12-10T09:30:00.000Z';
const nowMs = Date.parse(now);
const endpoint = 'read';
const path = VENDOR_SUPPORT_PATHS.read;
const assignmentRef = 'fixture-assignment-ref-1';
const assignmentId = '44444444-4444-4444-8444-444444444444';
const profile = {
  readType: 'READ_VENDOR_PROFILE',
  businessName: 'Example Studio',
  services: ['Modular kitchen', 'Interior design'],
  areas: ['Baner', 'Aundh'],
  officeVerified: true,
  fastResponder: false,
};
const claim = {
  assignmentRef,
  service: 'Modular kitchen',
  area: 'Baner',
  reason: 'NOT_REACHABLE',
  state: 'UNDER_REVIEW',
};
const claims = {
  readType: 'READ_LEAD_CLAIMS',
  items: [claim],
  nextCursor: 'fixture-opaque-cursor',
};
function add(name, data, parameters = {}, options = {}) {
  const req = {
    protocol: 'qfj.vendor-support',
    version: 1,
    requestId: randomUUID(),
    issuedAt: now,
    caller: 'qf-jarvis',
    audience: 'quickfurno-core',
    tenantId: 'quickfurno',
    actor: 'ANISHA',
    vendorId: '11111111-1111-4111-8111-111111111111',
    conversationId: '22222222-2222-4222-8222-222222222222',
    inboundMessageId: '33333333-3333-4333-8333-333333333333',
    channel: 'WHATSAPP',
    expectedRevision: 4,
    deadlineAt: '2026-12-10T09:30:02.500Z',
    readType: data.readType,
    parameters,
    ...options.requestPatch,
  };
  const binding = { ...req };
  delete binding.deadlineAt;
  delete binding.readType;
  delete binding.parameters;
  const response = {
    ...binding,
    caller: 'quickfurno-core',
    audience: 'qf-jarvis',
    outcome: 'OK',
    revision: 4,
    readReceiptId: randomUUID(),
    observedAt: now,
    data,
    ...options.responsePatch,
  };
  const requestWire = signSupportRequest(endpoint, req, reqKey.signing);
  const responseWire = signSupportResponse(
    endpoint,
    req,
    requestWire.raw,
    200,
    response,
    resKey.signing,
  );
  const expected = options.expected ?? 'VALID_SIGNATURE_AND_SCHEMA';
  const verificationTime = options.verificationTime ?? now;
  const verifyReq = () =>
    verifySupportRequest(
      endpoint,
      requestWire.raw,
      requestWire.headers,
      [reqKey.verification],
      Date.parse(verificationTime),
    );
  if (expected === 'REJECT_REQUEST') assert.throws(verifyReq);
  else {
    const verified = verifyReq();
    const verifyRes = () =>
      verifySupportResponse(
        endpoint,
        verified,
        requestWire.raw,
        200,
        responseWire.raw,
        responseWire.headers,
        [resKey.verification],
        nowMs,
      );
    if (expected === 'REJECT_RESPONSE') assert.throws(verifyRes);
    else verifyRes();
  }
  fixture.cases.push({
    name: 'addendum-20261210-' + name,
    endpoint,
    path,
    method: 'POST',
    verificationTime,
    request: requestWire,
    response: { status: 200, ...responseWire },
    expected,
  });
}
for (const [stage, status, nextStep] of [
  ['NO_ACCOUNT', 'UNKNOWN', 'NONE'],
  ['SIGNUP_STARTED', 'PENDING', 'OFFICE_PROOF'],
  ['SUBMITTED', 'PENDING', 'VERIFICATION_CALL'],
  ['DOCUMENTS_NEEDED', 'PENDING', 'GST_PROOF'],
  ['DOCUMENTS_NEEDED', 'PENDING', 'CORRECTION'],
  ['SUBMITTED', 'PENDING', 'OWNER_REVIEW'],
  ['APPROVED', 'APPROVED', 'NONE'],
  ['SUSPENDED', 'SUSPENDED', 'NONE'],
  ['REJECTED', 'REJECTED', 'NONE'],
])
  add('stage-' + stage + '-' + nextStep, {
    readType: 'READ_VENDOR_APPLICATION_STATUS',
    status,
    stage,
    nextStep,
  });
add('legacy-status-only', { readType: 'READ_VENDOR_APPLICATION_STATUS', status: 'PENDING' });
add(
  'support-tickets',
  {
    readType: 'READ_RECENT_SUPPORT_TICKETS',
    items: [{ ticketNumber: 'T-1001', status: 'open', updatedAt: now }],
    nextCursor: null,
  },
  { limit: 10 },
);
add('profile', profile);
add('claims-first-page', claims, { limit: 1 });
add(
  'claims-next-page',
  {
    ...claims,
    items: [
      {
        ...claim,
        assignmentRef: 'fixture-assignment-ref-2',
        reason: 'NOT_NEEDED',
        state: 'APPROVED_CREDIT',
        decidedAt: now,
      },
      { ...claim, assignmentRef: 'fixture-assignment-ref-3', state: 'REJECTED', decidedAt: now },
    ],
    nextCursor: null,
  },
  { limit: 25, cursor: 'fixture-opaque-cursor' },
);
add('claims-empty', { ...claims, items: [], nextCursor: null }, { limit: 10 });
for (const status of ['CONNECTED', 'NOT_REACHABLE', 'NOT_NEEDED', 'NO_UPDATE'])
  add(
    'leads-' + status,
    {
      readType: 'READ_RECENT_LEADS',
      items: [
        {
          assignmentId,
          service: 'Modular kitchen',
          area: 'Baner',
          assignedAt: now,
          vendorStage: 'assigned',
          reported: false,
          status,
          updateBy: '2026-12-10T13:30:00.000Z',
        },
      ],
      nextCursor: null,
    },
    { limit: 10 },
  );
add(
  'reject-profile-foreign-parameters',
  profile,
  { vendorId: 'foreign' },
  { expected: 'REJECT_REQUEST' },
);
add('reject-claims-limit', claims, { limit: 26 }, { expected: 'REJECT_REQUEST' });
add(
  'reject-claims-foreign-parameters',
  claims,
  { limit: 10, cursor: 'fixture-opaque-cursor', vendorId: 'foreign' },
  { expected: 'REJECT_REQUEST' },
);
add(
  'reject-profile-dashboard',
  profile,
  {},
  { requestPatch: { channel: 'VENDOR_DASHBOARD' }, expected: 'REJECT_REQUEST' },
);
add(
  'reject-foreign-receipt',
  profile,
  {},
  {
    responsePatch: { vendorId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
    expected: 'REJECT_RESPONSE',
  },
);
add(
  'reject-profile-phone',
  { ...profile, phone: 'fixture-private' },
  {},
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-profile-email',
  { ...profile, email: 'fixture-private' },
  {},
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-profile-gst',
  { ...profile, gst: 'fixture-private' },
  {},
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-profile-bank',
  { ...profile, bank: 'fixture-private' },
  {},
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-profile-contact-label',
  { ...profile, businessName: 'Call 9999999999' },
  {},
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-stage-without-step',
  { readType: 'READ_VENDOR_APPLICATION_STATUS', status: 'PENDING', stage: 'DOCUMENTS_NEEDED' },
  {},
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-unknown-step',
  {
    readType: 'READ_VENDOR_APPLICATION_STATUS',
    status: 'PENDING',
    stage: 'DOCUMENTS_NEEDED',
    nextStep: 'SEND_OTP',
  },
  {},
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-claims-money',
  { ...claims, items: [{ ...claim, state: 'REFUND_MONEY' }] },
  { limit: 10 },
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-claims-no-cursor',
  { readType: 'READ_LEAD_CLAIMS', items: [] },
  { limit: 10 },
  { expected: 'REJECT_RESPONSE' },
);
add(
  'reject-claims-expired',
  claims,
  { limit: 10 },
  { expected: 'REJECT_REQUEST', verificationTime: '2026-12-10T09:30:03.000Z' },
);
for (const { verification } of [reqKey, resKey])
  fixture.publicVerificationKeys.push({
    keyId: verification.keyId,
    publicKeyPem: verification.key.export({ type: 'spki', format: 'pem' }).toString(),
  });
writeFileSync(file, JSON.stringify(fixture, null, 2) + '\n');
console.log(
  'Appended synthetic cases:',
  fixture.cases.filter((c) => c.name.startsWith('addendum-20261210-')).length,
);
