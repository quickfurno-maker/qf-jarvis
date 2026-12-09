// Offline synthetic contract fixture generation. Keys exist only in memory.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  createQuickFurnoWhatsAppMaterialReader,
  createQuickFurnoWhatsAppReplyWriter,
} from '../../apps/api/dist/quickfurno-whatsapp/quickfurno-http.js';
import { createQuickFurnoWhatsAppSpecialistRuntime } from '../../apps/api/dist/quickfurno-whatsapp/specialist-runtime.js';

const now = '2026-12-09T01:30:00.000Z';
const requestIds = ['11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555'];
const base = JSON.parse(
  readFileSync(
    new URL(
      '../../docs/operations/riya-core-phase4-golden-20261208/consent.material-v2.response.json.txt',
      import.meta.url,
    ),
    'utf8',
  ),
);
const requestKey = generateKeyPairSync('ed25519'),
  responseKey = generateKeyPairSync('ed25519');
const requestKeyId = 'FIXTURE_RIYA_REQUEST_ONLY',
  responseKeyId = 'FIXTURE_CORE_LOCATION_RESPONSE_ONLY';
const publicPem = (k) => k.export({ type: 'spki', format: 'pem' }).toString();
const sha = (x) => createHash('sha256').update(x, 'utf8').digest('base64url');
const responseHeaders = (path, requestRaw, status, responseRaw, key = responseKey.privateKey) => {
  const req = JSON.parse(requestRaw);
  const input = [
    'qfj.riya-location.response.http.sig.v1',
    'POST',
    path,
    'quickfurno-core',
    'qf-jarvis',
    req.requestId,
    sha(requestRaw),
    String(status),
    now,
    responseKeyId,
    sha(responseRaw),
  ].join('\n');
  return {
    'content-type': 'application/json',
    'x-qfj-key-id': responseKeyId,
    'x-qfj-response-issued-at': now,
    'x-qfj-response-signature': sign(null, Buffer.from(input, 'utf8'), key).toString('base64url'),
  };
};
const defs = [
  {
    id: 'request-en',
    state: 'NOT_ASKED',
    text: "Yes, that's correct.",
    language: 'en',
    action: 'REQUEST',
    phase: 'SUMMARY',
  },
  {
    id: 'request-hi',
    state: 'NOT_ASKED',
    text: 'सही है',
    language: 'hi',
    action: 'REQUEST',
    phase: 'SUMMARY',
  },
  {
    id: 'request-hinglish',
    state: 'NOT_ASKED',
    text: 'haan',
    language: 'hinglish',
    action: 'REQUEST',
    phase: 'SUMMARY',
  },
  {
    id: 'share-valid',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    action: 'ACCEPT_PIN',
    phase: 'CONSENT',
  },
  { id: 'decline-en', state: 'ASKED', text: 'No thanks', action: 'SKIP', phase: 'CONSENT' },
  {
    id: 'decline-hi',
    state: 'ASKED',
    text: 'अभी नहीं',
    language: 'hi',
    action: 'SKIP',
    phase: 'CONSENT',
  },
  {
    id: 'decline-hinglish',
    state: 'ASKED',
    text: 'location nahi bhejna',
    language: 'hinglish',
    action: 'SKIP',
    phase: 'CONSENT',
  },
  { id: 'decline-button', state: 'ASKED', button: true, action: 'SKIP', phase: 'CONSENT' },
  { id: 'ignore-then-confirm', state: 'ASKED', text: 'correct', action: 'SKIP', phase: 'CONSENT' },
  {
    id: 'outside-pune',
    state: 'ASKED',
    pin: true,
    outcome: 'OUTSIDE_SERVICE_AREA',
    action: 'SKIP',
    phase: 'SUMMARY',
  },
  {
    id: 'typed-area-conflict',
    state: 'ASKED',
    pin: true,
    outcome: 'AREA_MISMATCH',
    language: 'hinglish',
    action: 'SKIP',
    phase: 'SUMMARY',
  },
  {
    id: 'unverified-pin',
    state: 'ASKED',
    pin: true,
    outcome: 'UNVERIFIED',
    language: 'hi',
    action: 'SKIP',
    phase: 'SUMMARY',
  },
  {
    id: 'forwarded-pin',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    forwarded: true,
    action: 'SKIP',
    phase: 'SUMMARY',
  },
  { id: 'repeat-after-skip', state: 'SKIPPED', text: 'correct', action: null, phase: 'CONSENT' },
  { id: 'reuse-shared', state: 'SHARED', text: 'correct', action: 'USE_PIN', phase: 'CONSENT' },
  {
    id: 'outside-numeric-range',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    invalid: 'range',
    error: 'response-invalid',
  },
  {
    id: 'wrong-validation-inbound',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    invalid: 'source',
    error: 'response-invalid',
  },
  {
    id: 'wrong-property',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    invalid: 'property',
    error: 'response-invalid',
  },
  {
    id: 'hosted-coordinate-refused',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    invalid: 'hosted',
    error: 'response-invalid',
  },
  {
    id: 'unknown-location-key',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    invalid: 'extra',
    error: 'response-invalid',
  },
  {
    id: 'wrong-response-signer',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    invalid: 'signature',
    error: 'response-invalid',
  },
  {
    id: 'missing-response-signature',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    invalid: 'unsigned',
    error: 'response-invalid',
  },
  {
    id: 'missing-reply-receipt',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    action: 'ACCEPT_PIN',
    phase: 'CONSENT',
    replyError: 'response-invalid',
    receiptInvalid: true,
  },
  {
    id: 'stale-reply',
    state: 'ASKED',
    pin: true,
    outcome: 'MATCH',
    action: 'ACCEPT_PIN',
    phase: 'CONSENT',
    stale: true,
  },
];
const model = () => {
  throw new Error('unexpected model invocation in deterministic location fixture');
};
const specialist = createQuickFurnoWhatsAppSpecialistRuntime({
  runtimeId: 'qfj.fixture.location',
  jarvisRuntime: {
    processInboundForProposedReply: model,
    processInboundForRiyaConversationEvolution: model,
    processInboundForCoreAuthorizedReply: model,
    processInbound: model,
    applyConversationControlCommand: model,
    readConversationOperationsSnapshot: model,
  },
  riyaPhase4Consent: true,
  requireRiyaJourneyContext: true,
});
const cases = [];
for (let i = 0; i < defs.length; i++) {
  const def = defs[i],
    m = structuredClone(base);
  console.log('fixture ' + def.id);
  const inboundMessageId = '33333333-3333-4333-8333-' + String(100 + i).padStart(12, '0');
  m.inboundMessageId = inboundMessageId;
  m.observedAt = now;
  m.receivedAt = now;
  m.clientJourney.preferredLanguage = def.language ?? 'en';
  m.clientJourney.lastSeenAt = now;
  m.clientLocation = {
    version: 1,
    requirementId: m.clientJourney.activeRequirement.requirementId,
    requirementRevision: m.clientJourney.activeRequirement.revision,
    propertyId: m.clientJourney.properties[0].propertyId,
    area: m.clientJourney.properties[0].area,
    state: def.state,
  };
  if (def.state === 'SHARED')
    m.clientLocation.acceptedPinInboundMessageId = '77777777-7777-4777-8777-777777777777';
  if (def.pin) {
    delete m.normalizedText;
    m.dataClass = 'LOCAL_ONLY';
    m.inbound = {
      version: 1,
      messageType: 'location',
      location: {
        latitude: def.outcome === 'OUTSIDE_SERVICE_AREA' ? 19.07 : 18.56,
        longitude: def.outcome === 'OUTSIDE_SERVICE_AREA' ? 72.87 : 73.78,
        name: 'Synthetic pin label',
        address: 'Synthetic fixture address',
      },
    };
    if (def.forwarded) m.inbound.forwarded = true;
    m.clientLocation.validation = {
      sourceInboundMessageId: inboundMessageId,
      boundaryRevision: 'fixture.pune.boundary.v1',
      outcome: def.outcome,
    };
  } else if (def.button) {
    delete m.normalizedText;
    m.inbound = {
      version: 1,
      messageType: 'button_reply',
      selection: { id: 'riya.location.skip.v1', title: 'Skip location' },
    };
  } else {
    m.normalizedText = def.text;
    m.inbound = { version: 1, messageType: 'text', normalizedText: def.text };
  }
  if (def.invalid === 'range') m.inbound.location.latitude = 91;
  if (def.invalid === 'source')
    m.clientLocation.validation.sourceInboundMessageId = '77777777-7777-4777-8777-777777777777';
  if (def.invalid === 'property')
    m.clientLocation.propertyId = '77777777-7777-4777-8777-777777777777';
  if (def.invalid === 'hosted') m.dataClass = 'HOSTED_ALLOWED';
  if (def.invalid === 'extra') m.inbound.location.privateField = 'forbidden';
  let idx = 0;
  const exchange = {
    id: def.id,
    expectedAction: def.action ?? null,
    expectedPhase: def.phase ?? null,
    expectedError: def.error ?? null,
    expectedReplyError: def.replyError ?? null,
    expectedReplyOutcome: def.stale ? { kind: 'stale', currentRevision: m.revision + 1 } : 'queued',
  };
  const cfg = {
    baseUrl: 'https://core.example.invalid/',
    keyId: requestKeyId,
    privateKeyPem: requestKey.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    riyaLocationResponseKeys: [
      { keyId: responseKeyId, publicKeyPem: publicPem(responseKey.publicKey) },
    ],
    clock: () => now,
    requestId: () => requestIds[idx++],
    httpPost: async (url, init) => {
      const path = new URL(url).pathname,
        req = JSON.parse(init.body);
      let status = 200,
        raw,
        headers;
      if (path.endsWith('/whatsapp-turn-material')) {
        m.requestId = req.requestId;
        raw = JSON.stringify(m);
        headers =
          def.invalid === 'unsigned'
            ? {}
            : responseHeaders(
                path,
                init.body,
                status,
                raw,
                def.invalid === 'signature' ? requestKey.privateKey : responseKey.privateKey,
              );
        exchange.material = {
          path,
          request: { raw: init.body, headers: init.headers },
          response: { status, raw, headers },
        };
      } else {
        const location = req.clientJourneyProposal?.locationProposal;
        if (def.stale) {
          status = 409;
          raw = JSON.stringify({
            protocol: 'qfj.whatsapp.reply',
            version: 4,
            requestId: req.requestId,
            status: 'conflict',
            code: 'STALE_REVISION',
            currentRevision: m.revision + 1,
          });
        } else {
          status = 202;
          const state =
            location?.action === 'REQUEST'
              ? 'ASKED'
              : location?.action === 'SKIP'
                ? 'SKIPPED'
                : 'SHARED';
          raw = JSON.stringify({
            protocol: 'qfj.whatsapp.reply',
            version: 4,
            requestId: req.requestId,
            status: 'queued',
            clientJourney: {
              profileRevision: m.clientJourney.profileRevision,
              requirementRevision: m.clientJourney.activeRequirement.revision + 1,
            },
            ...(!location || def.receiptInvalid
              ? {}
              : {
                  locationReceipt: {
                    version: 1,
                    action: location.action,
                    sourceInboundMessageId: location.sourceInboundMessageId,
                    state,
                  },
                }),
          });
        }
        headers = location ? responseHeaders(path, init.body, status, raw) : {};
        exchange.reply = {
          path,
          request: { raw: init.body, headers: init.headers },
          response: { status, raw, headers },
        };
      }
      return { status, headers, text: async () => raw };
    },
  };
  if (def.error) {
    await assert.rejects(
      createQuickFurnoWhatsAppMaterialReader(cfg).read({
        conversationId: m.conversationId,
        inboundMessageId,
        expectedRevision: m.revision,
      }),
      { code: def.error },
    );
    cases.push(exchange);
    continue;
  }
  const material = await createQuickFurnoWhatsAppMaterialReader(cfg).read({
    conversationId: m.conversationId,
    inboundMessageId,
    expectedRevision: m.revision,
  });
  const proposal = await specialist.process(material);
  assert.ok(proposal && !('qualificationRequestId' in proposal), def.id);
  assert.equal(proposal.clientJourneyProposal?.nextPhase, def.phase, def.id);
  assert.equal(
    proposal.clientJourneyProposal?.locationProposal?.action ?? null,
    def.action ?? null,
    def.id,
  );
  assert.ok(
    !/18\.56|73\.78|19\.07|72\.87|Synthetic pin label|Synthetic fixture address/.test(
      JSON.stringify(proposal),
    ),
    def.id,
  );
  if (def.action === 'ACCEPT_PIN' || def.action === 'USE_PIN')
    assert.ok(proposal.body.includes('location shared'), def.id);
  const write = () =>
    createQuickFurnoWhatsAppReplyWriter(cfg, { distinguishRiyaV4Conflicts: true }).write({
      conversationId: m.conversationId,
      expectedRevision: m.revision,
      proposal,
    });
  if (def.replyError) await assert.rejects(write(), { code: def.replyError });
  else assert.deepEqual(await write(), exchange.expectedReplyOutcome);
  cases.push(exchange);
}
const result = {
  schemaVersion: 1,
  protocol: 'qfj.riya-location.fixtures.v1',
  purpose:
    'Synthetic public contract evaluation only; not a real pin, owner approval, service boundary, or deployment key.',
  now,
  keys: [
    { keyId: requestKeyId, publicKeyPem: publicPem(requestKey.publicKey) },
    { keyId: responseKeyId, publicKeyPem: publicPem(responseKey.publicKey) },
  ],
  cases,
};
const root = new URL('../../docs/contracts/riya-location-v1/', import.meta.url);
mkdirSync(root, { recursive: true });
writeFileSync(new URL('signed-fixtures.json', root), JSON.stringify(result, null, 2) + '\n');
console.log('RIYA_LOCATION_FIXTURES_PASS ' + cases.length);
