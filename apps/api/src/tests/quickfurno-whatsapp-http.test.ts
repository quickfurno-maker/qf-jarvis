import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createQuickFurnoWhatsAppSpecialistRuntime } from '../quickfurno-whatsapp/specialist-runtime.js';
import { describe, expect, it, vi } from 'vitest';
import {
  createQuickFurnoClientMatchRequestWriter,
  createQuickFurnoWhatsAppAuthorityReader,
  createQuickFurnoWhatsAppConversationContextReader,
  createQuickFurnoWhatsAppMaterialReader,
  createQuickFurnoWhatsAppReplyWriter,
  type QuickFurnoWhatsAppHttpPost,
} from '../quickfurno-whatsapp/quickfurno-http.js';
import {
  QFJ_CLIENT_MATCH_REQUEST_PATH,
  QFJ_CLIENT_MATCH_REQUEST_SIGNING_DOMAIN,
  QFJ_WHATSAPP_CONVERSATION_CONTEXT_PATH,
  QFJ_WHATSAPP_CONVERSATION_CONTEXT_SIGNING_DOMAIN,
  QFJ_WHATSAPP_REPLY_PATH,
  QFJ_WHATSAPP_REPLY_QUALIFICATION_SIGNING_DOMAIN,
  QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN,
  QFJ_WHATSAPP_REPLY_SIGNING_DOMAIN,
  QFJ_WHATSAPP_TURN_MATERIAL_PATH,
  QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN,
  type QuickFurnoWhatsAppTurnMaterialV2,
  type QuickFurnoWhatsAppReplyProposal,
} from '../quickfurno-whatsapp/contracts.js';

const keys = generateKeyPairSync('ed25519');
const keyId = 'jarvis-test';
const privateKeyPem = keys.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const requestIds = ['11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555'];

function bodyDigest(body: string): string {
  return createHash('sha256').update(Buffer.from(body, 'utf8')).digest('base64url');
}
function signingInput(
  domain: string,
  pathName: string,
  requestId: string,
  issuedAt: string,
  body: string,
): string {
  return [
    domain,
    'POST',
    pathName,
    'qf-jarvis',
    'quickfurno-core',
    requestId,
    issuedAt,
    keyId,
    bodyDigest(body),
  ].join('\n');
}
function config(httpPost: QuickFurnoWhatsAppHttpPost) {
  let index = 0;
  return {
    baseUrl: 'https://quickfurno.example/',
    keyId,
    privateKeyPem,
    clock: () => '2026-09-18T12:00:00.000Z',
    requestId: () => requestIds[index++] ?? '99999999-9999-4999-8999-999999999999',
    httpPost,
  };
}
function authorityResponse(
  request: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
) {
  return {
    protocol: 'qfj.whatsapp.turn-material',
    version: 2,
    requestId: request['requestId'],
    tenantId: 'quickfurno',
    conversationId: request['conversationId'],
    revision: request['expectedRevision'] ?? 7,
    assignedActor: 'RIYA',
    subjectType: 'client',
    partyType: 'CLIENT',
    conversationState: 'OPEN',
    jarvisAllowed: true,
    dataClass: 'HOSTED_ALLOWED',
    humanTakeover: false,
    aiPaused: false,
    cancelled: false,
    subjectStatus: 'clear',
    subjectRef: '44444444-4444-4444-8444-444444444444',
    observedAt: '2026-09-18T12:00:00.000Z',
    ...overrides,
  };
}

describe('QuickFurno WhatsApp signed HTTP clients', () => {
  describe('Core PR #702 phase 4', () => {
    const dir = new URL(
      '../../../../docs/operations/riya-core-phase4-golden-20261208/',
      import.meta.url,
    );
    const now = '2026-12-08T00:00:00.000Z';
    const conversationId = '22222222-2222-4222-8222-222222222222';
    function materialFixture(name: string): QuickFurnoWhatsAppTurnMaterialV2 {
      return JSON.parse(
        readFileSync(new URL(name + '.material-v2.response.json.txt', dir), 'utf8'),
      ) as QuickFurnoWhatsAppTurnMaterialV2;
    }
    function runtime() {
      const model = vi.fn(() => Promise.reject(new Error('unexpected model call')));
      const specialist = createQuickFurnoWhatsAppSpecialistRuntime({
        runtimeId: 'qfj.fixture.phase4',
        jarvisRuntime: {
          processInboundForProposedReply: model,
          processInboundForRiyaConversationEvolution: model,
          processInboundForCoreAuthorizedReply: model,
          processInbound: model,
          applyConversationControlCommand: model,
          readConversationOperationsSnapshot: model,
        },
        requireRiyaJourneyContext: true,
        riyaPhase4Consent: true,
      });
      return { model, specialist };
    }
    it.each([
      {
        name: 'consent',
        phase: 'CONSENT',
        materialHash: '59a3ea6001400fcd2aaa64c4aee8ce56d0b95f232fb0127029044c71244ff05c',
        replyHash: '0672f89c174ff198aef9a69097d2416634eb4cd7e5e715b3b686bdfaaae3b978',
      },
      {
        name: 'post-lead',
        phase: 'COMPLETE',
        materialHash: '7ac80ccfa596d5abe67d08405ca7a93d29f88ac1355e0be1b057cdf982996eed',
        replyHash: '43a1e367fb327fec16917a035aaea4729549766daed6671ebc7868f2c7f47818',
      },
      {
        name: 'decline',
        phase: 'SUMMARY',
        materialHash: '0854fd0204b081109d3c5fa5494617814e20602e1e190dce66c1a2a3ca31e453',
        replyHash: '9ebba93d0c52b47190fe06a0d9ddf73bb50660364492365826e2c7cbd16b54c2',
      },
      {
        name: 'locality',
        phase: 'LOCATION',
        materialHash: '6ee7cf03312237d38ed6e1a568ea594c1912332059ab891fc48f5a848c90bf5b',
        replyHash: '73b6d1f5ade137da2900835bb922df92b18ac06e67900c5ff114e8d47ff34dd9',
      },
    ])(
      'round trips exact signed $name fixtures without model or matching',
      async ({ name, phase, materialHash, replyHash }) => {
        const materialBody = readFileSync(
          new URL(name + '.material-v2.response.json.txt', dir),
          'utf8',
        );
        const replyBody = readFileSync(new URL(name + '.reply-v4.request.json.txt', dir), 'utf8');
        expect(createHash('sha256').update(materialBody).digest('hex')).toBe(materialHash);
        expect(createHash('sha256').update(replyBody).digest('hex')).toBe(replyHash);
        const m = materialFixture(name);
        const post = vi.fn<QuickFurnoWhatsAppHttpPost>((url, init) => {
          const path = new URL(url).pathname;
          const request = JSON.parse(init.body) as Record<string, unknown>;
          const material = path === QFJ_WHATSAPP_TURN_MATERIAL_PATH;
          expect(path).toBe(material ? QFJ_WHATSAPP_TURN_MATERIAL_PATH : QFJ_WHATSAPP_REPLY_PATH);
          expect(request['conversationId']).toBe(conversationId);
          expect(request['expectedRevision']).toBe(m.revision);
          const signature = init.headers['x-qfj-signature'];
          if (signature === undefined) throw new Error('signature missing');
          expect(
            verify(
              null,
              Buffer.from(
                signingInput(
                  material
                    ? QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN
                    : QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN,
                  path,
                  String(request['requestId']),
                  now,
                  init.body,
                ),
                'utf8',
              ),
              keys.publicKey,
              Buffer.from(signature, 'base64url'),
            ),
          ).toBe(true);
          if (material) {
            expect(request['inboundMessageId']).toBe(m.inboundMessageId);
            return Promise.resolve({ status: 200, text: () => Promise.resolve(materialBody) });
          }
          expect(init.body).toBe(replyBody);
          return Promise.resolve({
            status: 202,
            text: () =>
              Promise.resolve(
                JSON.stringify({
                  protocol: 'qfj.whatsapp.reply',
                  version: 4,
                  requestId: request['requestId'],
                  status: 'queued',
                  clientJourney: { profileRevision: 12, requirementRevision: 7 },
                }),
              ),
          });
        });
        const cfg = { ...config(post), clock: () => now };
        const parsed = await createQuickFurnoWhatsAppMaterialReader(cfg).read({
          conversationId,
          inboundMessageId: m.inboundMessageId,
          expectedRevision: m.revision,
        });
        const { model, specialist } = runtime();
        const proposal = await specialist.process(parsed);
        if (
          proposal === null ||
          'qualificationRequestId' in proposal ||
          proposal.clientJourneyProposal === undefined
        )
          throw new Error('phase4 proposal missing');
        expect(proposal.clientJourneyProposal.nextPhase).toBe(phase);
        expect(proposal.clientJourneyProposal.name).toBeUndefined();
        expect(proposal.clientJourneyProposal.clears).toEqual([]);
        expect(proposal.clientJourneyProposal.sets).toEqual(
          name === 'locality' ? [{ field: 'area', value: 'Baner', provenance: 'user_stated' }] : [],
        );
        if (name === 'consent') {
          expect(proposal.body.length).toBeLessThanOrEqual(670);
          expect(proposal.clientJourneyProposal.summaryConfirmed).toBe(true);
          expect(proposal.body).not.toMatch(/\b(?:consent|agree|reply yes)\b/iu);
        }
        if (name === 'post-lead')
          expect(proposal.body).toContain('no professionals have been assigned');
        expect(model).not.toHaveBeenCalled();
        expect(
          await createQuickFurnoWhatsAppReplyWriter(cfg, {
            distinguishRiyaV4Conflicts: true,
          }).write({ conversationId, expectedRevision: m.revision, proposal }),
        ).toBe('queued');
        expect(post).toHaveBeenCalledTimes(2);
      },
    );
    describe('Core PR #704 converted matching outcomes', () => {
      const phase5Dir = new URL(
        '../../../../docs/operations/riya-core-phase5-golden-20261208/',
        import.meta.url,
      );
      const phase5Now = '2026-12-08T02:00:00.000Z';
      function matchingFixture(name: string): QuickFurnoWhatsAppTurnMaterialV2 {
        return JSON.parse(
          readFileSync(new URL(name + '.material-v2.response.json.txt', phase5Dir), 'utf8'),
        ) as QuickFurnoWhatsAppTurnMaterialV2;
      }
      it.each([
        {
          name: 'held',
          count: 0,
          materialHash: '462bbf46f13e8b25cde40f9705f44181b76b3d74f891c9747b05a24a3121e075',
          replyHash: 'd339149f1de5e5937f1f3e4d65f4c8aa11e2c3c3822bb34fe1ca8febfd69ab03',
          body: 'Your registered request is on hold for testing. No professionals have been assigned.',
        },
        {
          name: 'not-started',
          count: 0,
          materialHash: '4cb30352b42a6cbd4e159a872f252a7418346a9c8acf253a59fbea4e25b39e4f',
          replyHash: '467fe74fdf823fe8d8ec5acf7c9bc9fd2e0a7acfb5cc12558124459f68e884d9',
          body: 'Your request is registered. Matching has not started.',
        },
        {
          name: 'in-progress',
          count: 0,
          materialHash: '33fc0c5ce0f7ccf69d25433fe0494bbd0e2040f1d5615a34559e736a865cbba3',
          replyHash: '1a11d3dc87f164647183cd9756e8fc07f7aaaf7b5e42e37a16d5e69d0a96c146',
          body: 'Your request is registered. We are checking for eligible professionals. No professionals have been assigned yet.',
        },
        {
          name: 'duplicate',
          count: 0,
          materialHash: 'b266d9943b1db7ee0ffb708c2c1f70f41ea74ecf693bebb40fcf387f2b849e6c',
          replyHash: '02b9dd982f4c8f3d1657405d0189f6d108d6b3f15e6f2c3136aabe1f3d652bb0',
          body: 'Your request is registered. A duplicate request was identified, so no new matching attempt has been started for it.',
        },
        {
          name: 'paused',
          count: 0,
          materialHash: '3fabd1ba81ea05566e024c7b31aee3400f672d7b9a00a54b482100f3a0c4a732',
          replyHash: '44b1777158fc32bd99e19a58bea3a5ae4915a377607505a4829d98f0099df3fa',
          body: 'Your request is registered. Automatic matching is currently paused.',
        },
        {
          name: 'manual-review',
          count: 0,
          materialHash: '0e31a9b6770282468ebc0bfe09c9fb133cd3d59543d648a2c1c06e51e918c28c',
          replyHash: '1061e406f149bae2e189a3ec4f87c6929b81becad9fb98378257e4a12a99f49a',
          body: 'Your request is registered. It needs manual review before matching can proceed.',
        },
        {
          name: 'waiting',
          count: 0,
          materialHash: 'aca7556ce98f2cce334341d936416c63f6feb91844789a98c952df11c203bcf8',
          replyHash: 'ab3b99e076af0a2ef60b97803a1da72843e0a46036f4eb4b3106e9a8960aaf44',
          body: 'Your request is registered. There are no eligible professionals available for this request at the moment.',
        },
        {
          name: 'partial-one',
          count: 1,
          materialHash: 'c94d79e2f3753e7572b1c399e674e805e1277b3ad79c4807e68e9a65f47a3a17',
          replyHash: '603bba99196b8799d2a24bd3914ef345dd25cf78e4b39ab15be50f93c0ae3ed3',
          body: 'Your request is registered. One professional assignment is recorded so far. You choose whether to proceed with any quote you receive.',
        },
        {
          name: 'partial-two',
          count: 2,
          materialHash: 'b6fb53a2a5e632b66b2e5d7097a38d3fc6175ebf015e1483bb13281831fa0411',
          replyHash: '87dafa52726335cda5624797d77e4847c3d7f9039ad46b8c942ffffad69bd4f7',
          body: 'Your request is registered. Two professional assignments are recorded so far. You choose whether to proceed with any quote you receive.',
        },
        {
          name: 'matched-three',
          count: 3,
          materialHash: 'a0601c6c6327c057437f0119b70d6f79722f9fa826084f1d27aee6ee59334e88',
          replyHash: 'e442b6c4fdf5582db3a05ea4107837664005d4eb1c4c557b25edbde268bb97d0',
          body: 'Your request is registered and matched. There are 3 professional assignments recorded for it. You choose whether to proceed with any quote you receive.',
        },
        {
          name: 'matched-six',
          count: 6,
          materialHash: '458b1b828f03ce5e37c12e441bb3e10e7efd626607a8d6b8c5cab717bd4ccd65',
          replyHash: 'ef58926673b3aca194fa22eaf0d3ab0f0e3c1efa6ce6b9a0300cc67574468c19',
          body: 'Your request is registered and matched. There are 6 professional assignments recorded for it. You choose whether to proceed with any quote you receive.',
        },
      ])(
        'round trips exact signed $name status without executing matching',
        async ({ name, count, materialHash, replyHash, body }) => {
          const materialBody = readFileSync(
            new URL(name + '.material-v2.response.json.txt', phase5Dir),
            'utf8',
          );
          const replyBody = readFileSync(
            new URL(name + '.reply-v4.request.json.txt', phase5Dir),
            'utf8',
          );
          expect(createHash('sha256').update(materialBody).digest('hex')).toBe(materialHash);
          expect(createHash('sha256').update(replyBody).digest('hex')).toBe(replyHash);
          const m = matchingFixture(name);
          const paths: string[] = [];
          const post = vi.fn<QuickFurnoWhatsAppHttpPost>((url, init) => {
            const path = new URL(url).pathname;
            paths.push(path);
            const request = JSON.parse(init.body) as Record<string, unknown>;
            const isMaterial = path === QFJ_WHATSAPP_TURN_MATERIAL_PATH;
            expect(path).toBe(
              isMaterial ? QFJ_WHATSAPP_TURN_MATERIAL_PATH : QFJ_WHATSAPP_REPLY_PATH,
            );
            expect(request['conversationId']).toBe(conversationId);
            expect(request['expectedRevision']).toBe(m.revision);
            const signature = init.headers['x-qfj-signature'];
            if (signature === undefined) throw new Error('signature missing');
            expect(
              verify(
                null,
                Buffer.from(
                  signingInput(
                    isMaterial
                      ? QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN
                      : QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN,
                    path,
                    String(request['requestId']),
                    phase5Now,
                    init.body,
                  ),
                  'utf8',
                ),
                keys.publicKey,
                Buffer.from(signature, 'base64url'),
              ),
            ).toBe(true);
            if (isMaterial) {
              expect(request['inboundMessageId']).toBe(m.inboundMessageId);
              return Promise.resolve({ status: 200, text: () => Promise.resolve(materialBody) });
            }
            expect(init.body).toBe(replyBody);
            return Promise.resolve({
              status: 202,
              text: () =>
                Promise.resolve(
                  JSON.stringify({
                    protocol: 'qfj.whatsapp.reply',
                    version: 4,
                    requestId: request['requestId'],
                    status: 'queued',
                    clientJourney: { profileRevision: 12, requirementRevision: 6 },
                  }),
                ),
            });
          });
          const cfg = { ...config(post), clock: () => phase5Now };
          const parsed = await createQuickFurnoWhatsAppMaterialReader(cfg).read({
            conversationId,
            inboundMessageId: m.inboundMessageId,
            expectedRevision: m.revision,
          });
          if ('purpose' in parsed) throw new Error('unexpected qualification material');
          expect(parsed.clientMatchDecision?.assignmentCount).toBe(count);
          expect(parsed.clientMatchDecision?.coreReady).toBe(false);
          expect(parsed.clientMatchDecision?.executionAuthorized).toBe(false);
          const { model, specialist } = runtime();
          const proposal = await specialist.process(parsed);
          if (
            proposal === null ||
            'qualificationRequestId' in proposal ||
            proposal.clientJourneyProposal === undefined
          )
            throw new Error('missing matching status proposal');
          expect(proposal.body).toBe(body);
          expect(proposal.clientJourneyProposal).toMatchObject({
            nextPhase: 'COMPLETE',
            summaryConfirmed: true,
            sets: [],
            clears: [],
          });
          expect(proposal.clientJourneyProposal.name).toBeUndefined();
          expect(model).not.toHaveBeenCalled();
          expect(
            await createQuickFurnoWhatsAppReplyWriter(cfg, {
              distinguishRiyaV4Conflicts: true,
            }).write({ conversationId, expectedRevision: m.revision, proposal }),
          ).toBe('queued');
          expect(paths).toEqual([QFJ_WHATSAPP_TURN_MATERIAL_PATH, QFJ_WHATSAPP_REPLY_PATH]);
        },
      );
      it('uses actual recorded counts without assuming a reason code for matched states', async () => {
        const m = matchingFixture('matched-three');
        const decision = m.clientMatchDecision;
        if (decision === undefined) throw new Error('fixture decision');
        const { model, specialist } = runtime();
        for (const count of [4, 5]) {
          const result = await specialist.process({
            ...m,
            clientMatchDecision: {
              ...decision,
              assignmentCount: count,
              reasonCode: 'SYNTHETIC_CORE_REASON',
            },
          });
          if (result === null || 'qualificationRequestId' in result)
            throw new Error('missing status');
          expect(result.body).toContain(String(count) + ' professional assignments recorded');
          expect(result.clientJourneyProposal).toMatchObject({
            nextPhase: 'COMPLETE',
            sets: [],
            clears: [],
          });
        }
        expect(model).not.toHaveBeenCalled();
      });
      it('fails closed on unknown, missing, stale, invalid, or unauthorized converted matching facts', async () => {
        const m = matchingFixture('held');
        const d = m.clientMatchDecision;
        if (d === undefined) throw new Error('fixture decision');
        const { model, specialist } = runtime();
        const { leadId: omittedLead, ...missingLead } = d;
        expect(omittedLead).toBeDefined();
        const invalid: NonNullable<QuickFurnoWhatsAppTurnMaterialV2['clientMatchDecision']>[] = [
          { ...d, reasonCode: 'UNKNOWN_BLOCK' },
          { ...d, state: 'WAITING_FOR_SUPPLY', reasonCode: 'UNKNOWN_WAIT' },
          { ...d, assignmentCount: 1 },
          { ...d, state: 'PARTIALLY_MATCHED', assignmentCount: 0 },
          { ...d, state: 'PARTIALLY_MATCHED', assignmentCount: 3 },
          { ...d, state: 'MATCHED', assignmentCount: 2 },
          { ...d, state: 'MATCHED', assignmentCount: 7 },
          { ...d, state: 'MATCHED', assignmentCount: 3.5 },
          { ...d, state: 'READY', coreReady: true },
          { ...d, missingFields: ['area'] },
          { ...d, requirementRevision: d.requirementRevision + 1 },
          missingLead,
        ];
        for (const clientMatchDecision of invalid)
          expect(await specialist.process({ ...m, clientMatchDecision })).toBeNull();
        expect(await specialist.process({ ...m, jarvisAllowed: false })).toBeNull();
        expect(await specialist.process({ ...m, aiPaused: true })).toBeNull();
        expect(await specialist.process({ ...m, humanTakeover: true })).toBeNull();
        expect(model).not.toHaveBeenCalled();
      });
    });
    it('enforces the exact 670/671 consent-summary boundary in the builder and signed writer', async () => {
      const m = materialFixture('consent');
      const j = m.clientJourney;
      if (j?.version !== 2) throw new Error('fixture journey');
      const { specialist, model } = runtime();
      const original = await specialist.process(m);
      if (original === null || 'qualificationRequestId' in original)
        throw new Error('fixture proposal');
      const padding = 670 - original.body.length - '\nScope: '.length;
      const withScope = (length: number) => ({
        ...m,
        clientJourney: {
          ...j,
          activeRequirement: { ...j.activeRequirement, scope: 'x'.repeat(length) },
        },
      });
      const boundary = await specialist.process(withScope(padding));
      if (boundary === null || 'qualificationRequestId' in boundary)
        throw new Error('boundary proposal');
      expect(boundary.body.length).toBe(670);
      expect(boundary.clientJourneyProposal?.nextPhase).toBe('CONSENT');
      expect(await specialist.process(withScope(padding + 1))).toBeNull();
      const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
        const req = JSON.parse(init.body) as Record<string, unknown>;
        return Promise.resolve({
          status: 202,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                protocol: 'qfj.whatsapp.reply',
                version: 4,
                requestId: req['requestId'],
                status: 'queued',
                clientJourney: { profileRevision: 12, requirementRevision: 7 },
              }),
            ),
        });
      });
      const writer = createQuickFurnoWhatsAppReplyWriter({ ...config(post), clock: () => now });
      expect(
        await writer.write({ conversationId, expectedRevision: m.revision, proposal: boundary }),
      ).toBe('queued');
      await expect(
        writer.write({
          conversationId,
          expectedRevision: m.revision,
          proposal: { ...boundary, body: boundary.body + 'x' },
        }),
      ).rejects.toMatchObject({ code: 'invalid-input' });
      expect(post).toHaveBeenCalledOnce();
      expect(model).not.toHaveBeenCalled();
    });
    it('accepts explicit locality without a catalogue and preserves the stated value', async () => {
      const m = materialFixture('locality');
      const { specialist, model } = runtime();
      for (const area of ['North Test Enclave', 'AB', 'A'.repeat(128)]) {
        const text = 'My locality is ' + area + '.';
        const result = await specialist.process({
          ...m,
          normalizedText: text,
          inbound: { version: 1, messageType: 'text', normalizedText: text },
        });
        expect(result).toMatchObject({
          clientJourneyProposal: {
            sets: [{ field: 'area', value: area, provenance: 'user_stated' }],
          },
        });
      }
      const text = 'West Test Enclave';
      const result = await specialist.process(
        {
          ...m,
          normalizedText: text,
          inbound: { version: 1, messageType: 'text', normalizedText: text },
        },
        {
          version: 1,
          authority: 'NON_AUTHORITATIVE_CONVERSATION_CONTEXT',
          text: 'ASSISTANT: Which locality is the property in? You can reply with just the locality.',
          includedTurns: 1,
          truncated: false,
        },
      );
      expect(result).toMatchObject({
        clientJourneyProposal: {
          sets: [{ field: 'area', value: text, provenance: 'user_stated' }],
        },
      });
      expect(model).not.toHaveBeenCalled();
    });
    it.each([
      'My locality is maybe Baner.',
      'My area is Baner or Wakad.',
      'My area is A.',
      'My area is ' + 'A'.repeat(129),
      'My area is Baner. I need painting.',
      'My area island',
      'Unknown',
      'Budget is 2 lakh',
    ])('does not manufacture a locality from ambiguous current text: %s', async (text) => {
      const m = materialFixture('locality');
      const { specialist, model } = runtime();
      // The ordinary governed draft is intentionally unavailable in this harness; the locality
      // shortcut must not create an area proposal before that draft is reached.
      await expect(
        specialist.process({
          ...m,
          normalizedText: text,
          inbound: { version: 1, messageType: 'text', normalizedText: text },
        }),
      ).rejects.toThrow('Riya customer orchestration did not complete');
      expect(model).toHaveBeenCalledOnce();
    });
    it('does not take an area from forwarded text or an old locality question', async () => {
      const m = materialFixture('locality');
      const text = 'North Test Enclave';
      const first = runtime();
      const labelled = 'My area is ' + text;
      await expect(
        first.specialist.process({
          ...m,
          normalizedText: labelled,
          inbound: { version: 1, messageType: 'text', normalizedText: labelled, forwarded: true },
        }),
      ).rejects.toThrow('Riya customer orchestration did not complete');
      expect(first.model).toHaveBeenCalledOnce();
      const second = runtime();
      await expect(
        second.specialist.process(
          {
            ...m,
            normalizedText: text,
            inbound: { version: 1, messageType: 'text', normalizedText: text },
          },
          {
            version: 1,
            authority: 'NON_AUTHORITATIVE_CONVERSATION_CONTEXT',
            text:
              'ASSISTANT: Which locality is the property in? You can reply with just the locality.\nUSER: I do not know.\nUSER: ' +
              text,
            includedTurns: 3,
            truncated: false,
          },
        ),
      ).rejects.toThrow('Riya customer orchestration did not complete');
      expect(second.model).toHaveBeenCalledOnce();
    });
    it('does not advance when a summary is too long or its locality is absent', async () => {
      const m = materialFixture('consent');
      const j = m.clientJourney;
      if (j?.version !== 2) throw new Error('fixture journey');
      const { specialist, model } = runtime();
      expect(
        await specialist.process({
          ...m,
          clientJourney: {
            ...j,
            activeRequirement: { ...j.activeRequirement, scope: 'x'.repeat(670) },
          },
        }),
      ).toBeNull();
      expect(
        await specialist.process({ ...m, clientJourney: { ...j, properties: [] } }),
      ).toBeNull();
      expect(
        await specialist.process({
          ...m,
          coreAvailability: {
            version: 1,
            snapshotRef: 'empty',
            taxonomyVersion: 1,
            cities: [],
            services: [],
            availability: [],
          },
        }),
      ).toBeNull();
      expect(model).not.toHaveBeenCalled();
    });
    it('never interprets typed agreement as consent; waits for Core state', async () => {
      const m = materialFixture('consent');
      const j = m.clientJourney;
      if (j?.version !== 2) throw new Error('fixture journey');
      const { specialist, model } = runtime();
      const text = 'Yes, I agree';
      const result = await specialist.process({
        ...m,
        normalizedText: text,
        inbound: { version: 1, messageType: 'text', normalizedText: text },
        clientJourney: { ...j, activeRequirement: { ...j.activeRequirement, phase: 'CONSENT' } },
      });
      expect(result).toMatchObject({
        body: 'The choice is yours. Please use the consent buttons when you are ready.',
      });
      expect(result).not.toHaveProperty('clientJourneyProposal');
      expect(result !== null && 'body' in result ? result.body : '').not.toContain('registered');
      expect(model).not.toHaveBeenCalled();
    });
    it('acknowledges a Core-confirmed held lead without permitting later edits', async () => {
      const m = materialFixture('post-lead');
      const { specialist, model } = runtime();
      const text = 'Change my budget to 3 lakh';
      const result = await specialist.process({
        ...m,
        normalizedText: text,
        inbound: { version: 1, messageType: 'text', normalizedText: text },
      });
      expect(result).toMatchObject({
        clientJourneyProposal: { nextPhase: 'COMPLETE', sets: [], clears: [] },
      });
      expect(result).not.toHaveProperty('clientJourneyProposal.name');
      expect(await specialist.process({ ...m, jarvisAllowed: false })).toBeNull();
      expect(model).not.toHaveBeenCalled();
    });
    it('refuses inferred or out-of-bounds locality and edits on consent or completed proposals before HTTP', async () => {
      const { specialist } = runtime();
      const area = await specialist.process(materialFixture('locality'));
      const consent = await specialist.process(materialFixture('consent'));
      const complete = await specialist.process(materialFixture('post-lead'));
      if (
        area === null ||
        consent === null ||
        complete === null ||
        'qualificationRequestId' in area ||
        'qualificationRequestId' in consent ||
        'qualificationRequestId' in complete ||
        area.clientJourneyProposal === undefined ||
        consent.clientJourneyProposal === undefined ||
        complete.clientJourneyProposal === undefined
      )
        throw new Error('fixture proposal');
      const edit = area.clientJourneyProposal.sets[0];
      if (edit === undefined) throw new Error('area edit missing');
      const post = vi.fn<QuickFurnoWhatsAppHttpPost>();
      const writer = createQuickFurnoWhatsAppReplyWriter({ ...config(post), clock: () => now });
      const invalid: QuickFurnoWhatsAppReplyProposal[] = [
        {
          ...area,
          clientJourneyProposal: {
            ...area.clientJourneyProposal,
            sets: [{ ...edit, provenance: 'model_inferred' }],
          },
        },
        {
          ...area,
          clientJourneyProposal: { ...area.clientJourneyProposal, sets: [{ ...edit, value: 'A' }] },
        },
        {
          ...area,
          clientJourneyProposal: {
            ...area.clientJourneyProposal,
            sets: [{ ...edit, value: 'A'.repeat(129) }],
          },
        },
        { ...consent, body: 'x'.repeat(671) },
        {
          ...consent,
          clientJourneyProposal: { ...consent.clientJourneyProposal, summaryConfirmed: false },
        },
        { ...consent, clientJourneyProposal: { ...consent.clientJourneyProposal, sets: [edit] } },
        {
          ...consent,
          clientJourneyProposal: {
            ...consent.clientJourneyProposal,
            name: { value: 'Test', provenance: 'user_stated' },
          },
        },
        {
          ...complete,
          clientJourneyProposal: {
            ...complete.clientJourneyProposal,
            clears: [{ field: 'budget', provenance: 'user_stated' }],
          },
        },
        { ...complete, clientJourneyProposal: { ...complete.clientJourneyProposal, sets: [edit] } },
        {
          ...complete,
          clientJourneyProposal: {
            ...complete.clientJourneyProposal,
            name: { value: 'Test', provenance: 'user_stated' },
          },
        },
      ];
      for (const proposal of invalid)
        await expect(
          writer.write({ conversationId, expectedRevision: proposal.boundRevision, proposal }),
        ).rejects.toMatchObject({ code: 'invalid-input' });
      expect(post).not.toHaveBeenCalled();
    });
  });
  it('accepts and emits the exact Riya Core golden wire fixtures', async () => {
    const dir = new URL('../../../../docs/operations/riya-core-golden-20261207/', import.meta.url);
    const material = readFileSync(new URL('turn-material-v2.response.json.txt', dir), 'utf8');
    const reply = readFileSync(new URL('whatsapp-reply-v4.request.json.txt', dir), 'utf8');
    expect(createHash('sha256').update(material, 'utf8').digest('hex')).toBe(
      'ba89a82fda9d527a569edfd47d119f9978ac25fa7d5a0fe30a69f0ca90feb920',
    );
    expect(createHash('sha256').update(reply, 'utf8').digest('hex')).toBe(
      '61cbd5d5acc2ffc630a8fe0cf682d5d3ff269969a5cd8f298fe2fff67ebbf986',
    );
    const conversationId = '22222222-2222-4222-8222-222222222222';
    const inboundMessageId = '33333333-3333-4333-8333-333333333333';
    const profileId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const requirementId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const now = '2026-12-07T16:00:00.000Z';
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((url, init) => {
      const path = new URL(url).pathname;
      const request = JSON.parse(init.body) as Record<string, unknown>;
      const isMaterial = path === QFJ_WHATSAPP_TURN_MATERIAL_PATH;
      expect(path).toBe(isMaterial ? QFJ_WHATSAPP_TURN_MATERIAL_PATH : QFJ_WHATSAPP_REPLY_PATH);
      expect(request['conversationId']).toBe(conversationId);
      expect(request['expectedRevision']).toBe(7);
      expect(request['issuedAt']).toBe(now);
      const signature = init.headers['x-qfj-signature'];
      if (signature === undefined) throw new Error('signature missing in fixture request');
      expect(
        verify(
          null,
          Buffer.from(
            signingInput(
              isMaterial
                ? QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN
                : QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN,
              path,
              String(request['requestId']),
              now,
              init.body,
            ),
            'utf8',
          ),
          keys.publicKey,
          Buffer.from(signature, 'base64url'),
        ),
      ).toBe(true);
      if (isMaterial) {
        expect(request['requestId']).toBe(requestIds[0]);
        expect(request['inboundMessageId']).toBe(inboundMessageId);
        return Promise.resolve({ status: 200, text: () => Promise.resolve(material) });
      }
      expect(request['requestId']).toBe(requestIds[1]);
      expect(init.body).toBe(reply);
      return Promise.resolve({
        status: 202,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              protocol: 'qfj.whatsapp.reply',
              version: 4,
              requestId: request['requestId'],
              status: 'queued',
              clientJourney: { profileRevision: 12, requirementRevision: 5 },
            }),
          ),
      });
    });
    const c = { ...config(post), clock: () => now };
    const result = await createQuickFurnoWhatsAppMaterialReader(c).read({
      conversationId,
      inboundMessageId,
      expectedRevision: 7,
    });
    expect(result).toMatchObject({
      clientJourney: {
        version: 2,
        profileId,
        profileRevision: 12,
        activeRequirement: {
          requirementId,
          revision: 4,
          location: 'PUNE',
          phase: 'BUDGET_TIMELINE',
          summaryConfirmed: false,
        },
        properties: [{ area: 'Baner' }],
      },
      clientMatchDecision: {
        state: 'REQUIREMENT_INCOMPLETE',
        assignmentCount: 0,
        coreReady: false,
        executionAuthorized: false,
      },
      clientVendorJourney: { vendorsReleased: 0 },
      coreAvailability: { availability: [{ serviceRef: 'PAINTING', cityRefs: ['PUNE'] }] },
    });
    const outcome = await createQuickFurnoWhatsAppReplyWriter(c).write({
      conversationId,
      expectedRevision: 7,
      proposal: {
        actor: 'RIYA',
        proposalId: 'fixture.riya.budget-timeline.1',
        boundRevision: 7,
        body: 'Thanks! That is painting for your 2BHK apartment in Baner, with a budget of 2 lakh and a preferred start next month. Is that right?',
        clientJourneyProposal: {
          version: 1,
          profileId,
          profileRevision: 12,
          requirementId,
          requirementRevision: 4,
          nextPhase: 'SUMMARY',
          summaryConfirmed: false,
          sets: [
            { field: 'budget', value: '2 lakh', provenance: 'user_stated' },
            { field: 'timeline', value: 'next month', provenance: 'user_stated' },
          ],
          clears: [],
        },
      },
    });
    expect(outcome).toBe('queued');
    expect(post).toHaveBeenCalledTimes(2);
  });
  it.each([
    { file: 'reply-v4-queued.response.json.txt', status: 202, expected: 'queued' },
    { file: 'reply-v4-replay.response.json.txt', status: 202, expected: 'queued' },
    {
      file: 'reply-v4-stale.response.json.txt',
      status: 409,
      expected: { kind: 'stale', currentRevision: 8 },
    },
    { file: 'reply-v4-slot-taken.response.json.txt', status: 409, expected: 'slot-taken' },
    {
      file: 'reply-v4-journey-mismatch.response.json.txt',
      status: 409,
      expected: { kind: 'stale', currentRevision: 7 },
    },
    {
      file: 'reply-v4-stale-missing-revision.response.json.txt',
      status: 409,
      expected: 'conflict',
    },
    {
      file: 'reply-v4-stale-backwards-revision.response.json.txt',
      status: 409,
      expected: 'conflict',
    },
    { file: 'reply-v4-stale-unsafe-revision.response.json.txt', status: 409, expected: 'conflict' },
    { file: 'reply-v4-slot-with-revision.response.json.txt', status: 409, expected: 'conflict' },
    { file: 'reply-v4-unknown-conflict.response.json.txt', status: 409, expected: 'conflict' },
    {
      file: 'reply-v4-legacy-lowercase-conflict.response.json.txt',
      status: 409,
      expected: 'conflict',
    },
    { file: 'reply-v4-unbound-conflict.response.json.txt', status: 409, expected: 'conflict' },
    { file: 'reply-v4-invalid.response.json.txt', status: 422, expected: 'rejected' },
    { file: 'reply-v4-forbidden.response.json.txt', status: 403, expected: 'rejected' },
  ])(
    'handles the confirmed v4 outcome $file without retransmission',
    async ({ file, status, expected }) => {
      const dir = new URL(
        '../../../../docs/operations/riya-core-golden-20261207/',
        import.meta.url,
      );
      const reply = readFileSync(new URL('whatsapp-reply-v4.request.json.txt', dir), 'utf8');
      const response = readFileSync(new URL(file, dir), 'utf8');
      const post = vi.fn<QuickFurnoWhatsAppHttpPost>((url, init) => {
        expect(new URL(url).pathname).toBe(QFJ_WHATSAPP_REPLY_PATH);
        expect(init.body).toBe(reply);
        return Promise.resolve({ status, text: () => Promise.resolve(response) });
      });
      const writer = createQuickFurnoWhatsAppReplyWriter(
        {
          ...config(post),
          clock: () => '2026-12-07T16:00:00.000Z',
          requestId: () => '55555555-5555-4555-8555-555555555555',
        },
        { distinguishRiyaV4Conflicts: true },
      );
      const call = writer.write({
        conversationId: '22222222-2222-4222-8222-222222222222',
        expectedRevision: 7,
        proposal: {
          actor: 'RIYA',
          proposalId: 'fixture.riya.budget-timeline.1',
          boundRevision: 7,
          body: 'Thanks! That is painting for your 2BHK apartment in Baner, with a budget of 2 lakh and a preferred start next month. Is that right?',
          clientJourneyProposal: {
            version: 1,
            profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            profileRevision: 12,
            requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            requirementRevision: 4,
            nextPhase: 'SUMMARY',
            summaryConfirmed: false,
            sets: [
              { field: 'budget', value: '2 lakh', provenance: 'user_stated' },
              { field: 'timeline', value: 'next month', provenance: 'user_stated' },
            ],
            clears: [],
          },
        },
      });
      if (expected === 'rejected')
        await expect(call).rejects.toMatchObject({ code: 'request-failed' });
      else expect(await call).toEqual(expected);
      expect(post).toHaveBeenCalledOnce();
    },
  );
  it('material reader signs the exact bytes and accepts only the bound response identity', async () => {
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      const signature = init.headers['x-qfj-signature'];
      if (signature === undefined) throw new Error('signature missing in test request');
      expect(
        verify(
          null,
          Buffer.from(
            signingInput(
              QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN,
              QFJ_WHATSAPP_TURN_MATERIAL_PATH,
              String(request['requestId']),
              String(request['issuedAt']),
              init.body,
            ),
            'utf8',
          ),
          keys.publicKey,
          Buffer.from(signature, 'base64url'),
        ),
      ).toBe(true);
      const responseBody = {
        ...authorityResponse(request, { dataClass: 'LOCAL_ONLY' }),
        inboundMessageId: request['inboundMessageId'],
        receivedAt: '2026-09-18T12:00:00.000Z',
        inbound: {
          version: 1,
          messageType: 'image',
          normalizedText: '[Attachment: image; content not inspected] Caption: Need this style',
          attachment: {
            kind: 'image',
            mediaId: 'media-123',
            mimeType: 'image/jpeg',
            caption: 'Need this style',
          },
          replyContext: { providerMessageId: 'wamid.parent' },
          referral: { sourceType: 'ad', sourceId: 'ad-123' },
        },
        normalizedText: '[Attachment: image; content not inspected] Caption: Need this style',
      };
      return Promise.resolve({
        status: 200,
        text: () => Promise.resolve(JSON.stringify(responseBody)),
      });
    });
    const reader = createQuickFurnoWhatsAppMaterialReader(config(post));
    const result = await reader.read({
      conversationId: '22222222-2222-4222-8222-222222222222',
      inboundMessageId: '33333333-3333-4333-8333-333333333333',
      expectedRevision: 7,
    });
    expect(result).toMatchObject({
      assignedActor: 'RIYA',
      subjectType: 'client',
      tenantId: 'quickfurno',
    });
    expect('purpose' in result).toBe(false);
    if ('purpose' in result) throw new Error('expected-conversation-material');
    expect(result.inbound).toMatchObject({
      messageType: 'image',
      attachment: { mediaId: 'media-123' },
      replyContext: { providerMessageId: 'wamid.parent' },
    });
    expect(post).toHaveBeenCalledOnce();
  });

  it('accepts a bounded returning-client V2 journey without weakening the V1 authority checks', async () => {
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              ...authorityResponse(request),
              inboundMessageId: request['inboundMessageId'],
              receivedAt: '2026-09-30T04:00:00.000Z',
              inbound: { version: 1, messageType: 'text', normalizedText: 'Need painting now' },
              normalizedText: 'Need painting now',
              clientJourney: {
                version: 2,
                profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                profileRevision: 12,
                profileStatus: 'known',
                isFirstContact: false,
                isReturningClient: true,
                createdAt: '2025-09-10T05:00:00.000Z',
                lastSeenAt: '2026-09-30T04:00:00.000Z',
                name: 'Rahul',
                preferredLanguage: 'hinglish',
                missing: [],
                activeRequirement: {
                  requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                  revision: 4,
                  status: 'discovering',
                  phase: 'PROJECT_DETAILS',
                  summaryConfirmed: false,
                  provenance: {
                    serviceInterest: 'user_stated',
                    location: 'user_stated',
                    budget: 'user_stated',
                    timeline: 'user_stated',
                  },
                  serviceInterest: 'PAINTING',
                  location: 'BANER',
                  budget: 'OPEN',
                  timeline: 'NOW',
                },
                properties: [
                  {
                    propertyId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
                    relation: 'current',
                    area: 'Baner',
                    propertyType: 'Apartment',
                    bhk: '3BHK',
                    projectStage: 'occupied',
                  },
                ],
                pastRequirements: [
                  {
                    requirementId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
                    categoryRef: 'INTERIOR_DESIGN',
                    propertyId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
                    status: 'converted',
                    closedAt: '2025-12-01T10:00:00.000Z',
                  },
                ],
              },
              coreAvailability: {
                version: 1,
                snapshotRef: 'availability.1',
                taxonomyVersion: 1,
                cities: [{ ref: 'PUNE', displayName: 'Pune' }],
                services: [{ ref: 'PAINTING', displayName: 'Painting' }],
                availability: [{ serviceRef: 'PAINTING', cityRefs: ['PUNE'] }],
              },
            }),
          ),
      });
    });
    const result = await createQuickFurnoWhatsAppMaterialReader(config(post)).read({
      conversationId: '22222222-2222-4222-8222-222222222222',
      inboundMessageId: '33333333-3333-4333-8333-333333333333',
      expectedRevision: 7,
    });
    if ('purpose' in result) throw new Error('expected-conversation-material');
    expect(result.clientJourney).toMatchObject({
      version: 2,
      isReturningClient: true,
      name: 'Rahul',
      properties: [{ area: 'Baner', bhk: '3BHK' }],
      pastRequirements: [{ categoryRef: 'INTERIOR_DESIGN', status: 'converted' }],
    });
  });

  it('accepts a Core match-readiness decision bound to the active requirement revision', async () => {
    const post: QuickFurnoWhatsAppHttpPost = (_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              ...authorityResponse(request),
              inboundMessageId: request['inboundMessageId'],
              receivedAt: '2026-09-30T04:00:00.000Z',
              inbound: {
                version: 1,
                messageType: 'text',
                normalizedText: 'Please send me 3 vendors nearby',
              },
              normalizedText: 'Please send me 3 vendors nearby',
              clientJourney: {
                version: 1,
                profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                profileRevision: 5,
                profileStatus: 'known',
                isFirstContact: false,
                name: 'Rahul',
                missing: [],
                activeRequirement: {
                  requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                  revision: 7,
                  status: 'ready_for_lead',
                  phase: 'SUMMARY',
                  summaryConfirmed: true,
                  provenance: {
                    serviceInterest: 'user_stated',
                    location: 'user_stated',
                  },
                  serviceInterest: 'INTERIOR_DESIGN',
                  location: 'BANER',
                },
              },
              clientMatchDecision: {
                version: 1,
                state: 'READY',
                requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                requirementRevision: 7,
                leadId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
                assignmentCount: 0,
                missingFields: [],
                reasonCode: 'MATCH_READY',
                coreReady: true,
                executionAuthorized: false,
              },
              coreAvailability: {
                version: 1,
                snapshotRef: 'availability.1',
                taxonomyVersion: 1,
                cities: [{ ref: 'BANER', displayName: 'Baner' }],
                services: [{ ref: 'INTERIOR_DESIGN', displayName: 'Interior Design' }],
                availability: [{ serviceRef: 'INTERIOR_DESIGN', cityRefs: ['BANER'] }],
              },
            }),
          ),
      });
    };

    const result = await createQuickFurnoWhatsAppMaterialReader(config(post)).read({
      conversationId: '22222222-2222-4222-8222-222222222222',
      inboundMessageId: '33333333-3333-4333-8333-333333333333',
      expectedRevision: 7,
    });
    if ('purpose' in result) throw new Error('expected-conversation-material');
    expect(result.clientMatchDecision).toMatchObject({
      state: 'READY',
      requirementRevision: 7,
      coreReady: true,
      assignmentCount: 0,
    });
  });

  it('signs a bounded client match request with no vendor selection or count', async () => {
    let captured: Record<string, unknown> | undefined;
    const post: QuickFurnoWhatsAppHttpPost = (url, init) => {
      expect(url).toBe('https://quickfurno.example/api/internal/jarvis/client-match-request');
      const request = JSON.parse(init.body) as Record<string, unknown>;
      captured = request;
      const signature = init.headers['x-qfj-signature'];
      if (signature === undefined) throw new Error('signature missing');
      expect(
        verify(
          null,
          Buffer.from(
            signingInput(
              QFJ_CLIENT_MATCH_REQUEST_SIGNING_DOMAIN,
              QFJ_CLIENT_MATCH_REQUEST_PATH,
              String(request['requestId']),
              String(request['issuedAt']),
              init.body,
            ),
            'utf8',
          ),
          keys.publicKey,
          Buffer.from(signature, 'base64url'),
        ),
      ).toBe(true);
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              protocol: 'qfj.client-match.request',
              version: 1,
              requestId: request['requestId'],
              outcome: 'matched',
              leadId: request['leadId'],
              assignmentCount: 3,
              reasonCode: 'STANDARD_VENDOR_BATCH_ALREADY_RELEASED',
              providerAuthority: 'quickfurno-core',
            }),
          ),
      });
    };

    const material: QuickFurnoWhatsAppTurnMaterialV2 = {
      protocol: 'qfj.whatsapp.turn-material',
      version: 2,
      requestId: '77777777-7777-4777-8777-777777777777',
      tenantId: 'quickfurno',
      conversationId: '22222222-2222-4222-8222-222222222222',
      revision: 7,
      assignedActor: 'RIYA',
      subjectType: 'client',
      partyType: 'CLIENT',
      conversationState: 'OPEN',
      jarvisAllowed: true,
      dataClass: 'HOSTED_ALLOWED',
      humanTakeover: false,
      aiPaused: false,
      cancelled: false,
      subjectStatus: 'clear',
      observedAt: '2026-09-18T12:00:00.000Z',
      inboundMessageId: '33333333-3333-4333-8333-333333333333',
      receivedAt: '2026-09-18T12:00:00.000Z',
      inbound: {
        version: 1,
        messageType: 'text',
        normalizedText: 'Please send me 3 vendors nearby',
      },
      normalizedText: 'Please send me 3 vendors nearby',
      clientJourney: {
        version: 1,
        profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        profileRevision: 5,
        profileStatus: 'known',
        isFirstContact: false,
        name: 'Rahul',
        missing: [],
        activeRequirement: {
          requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          revision: 7,
          status: 'ready_for_lead',
          phase: 'SUMMARY',
          summaryConfirmed: true,
          provenance: {
            serviceInterest: 'user_stated',
            location: 'user_stated',
          },
          serviceInterest: 'INTERIOR_DESIGN',
          location: 'BANER',
        },
      },
      clientMatchDecision: {
        version: 1,
        state: 'READY',
        requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        requirementRevision: 7,
        leadId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        assignmentCount: 0,
        missingFields: [],
        reasonCode: 'CORE_MATCH_READY',
        coreReady: true,
        executionAuthorized: false,
      },
    };

    const result = await createQuickFurnoClientMatchRequestWriter(config(post)).request({
      material,
    });
    const journey = material.clientJourney;
    const matchDecision = material.clientMatchDecision;
    if (journey === undefined || matchDecision === undefined) {
      throw new Error('test-match-material-missing');
    }
    expect(result).toMatchObject({ outcome: 'matched', assignmentCount: 3 });
    expect(captured).toMatchObject({
      protocol: 'qfj.client-match.request',
      version: 1,
      conversationId: material.conversationId,
      inboundMessageId: material.inboundMessageId,
      expectedConversationRevision: 7,
      profileId: journey.profileId,
      expectedProfileRevision: 5,
      requirementId: journey.activeRequirement.requirementId,
      expectedRequirementRevision: 7,
      leadId: matchDecision.leadId,
      reasonCode: 'CLIENT_MATCH_REQUEST_READY',
    });
    const serialized = JSON.stringify(captured).toLowerCase();
    expect(serialized).not.toContain('vendorid');
    expect(serialized).not.toContain('vendorcount');
    expect(serialized).not.toContain('requestedvendor');
  });

  it('accepts a coherent Core vendor-journey summary bound to matching state', async () => {
    const post: QuickFurnoWhatsAppHttpPost = (_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              ...authorityResponse(request),
              inboundMessageId: request['inboundMessageId'],
              receivedAt: '2026-09-30T04:00:00.000Z',
              inbound: {
                version: 1,
                messageType: 'text',
                normalizedText: 'One vendor has not contacted me',
              },
              normalizedText: 'One vendor has not contacted me',
              clientJourney: {
                version: 1,
                profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                profileRevision: 5,
                profileStatus: 'known',
                isFirstContact: false,
                name: 'Rahul',
                missing: [],
                activeRequirement: {
                  requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                  revision: 7,
                  status: 'ready_for_lead',
                  phase: 'SUMMARY',
                  summaryConfirmed: true,
                  provenance: {
                    serviceInterest: 'user_stated',
                    location: 'user_stated',
                  },
                  serviceInterest: 'INTERIOR_DESIGN',
                  location: 'BANER',
                },
              },
              clientMatchDecision: {
                version: 1,
                state: 'MATCHED',
                requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                requirementRevision: 7,
                leadId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
                assignmentCount: 3,
                missingFields: [],
                reasonCode: 'MATCH_BATCH_RELEASED',
                coreReady: false,
                executionAuthorized: false,
              },
              clientVendorJourney: {
                version: 1,
                requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                requirementRevision: 7,
                vendorsReleased: 3,
                vendorNoContactCount: 1,
                allReleasedVendorsContacted: false,
                satisfactionState: 'UNKNOWN',
                serviceRecoveryNeeded: true,
                reassignmentState: 'NONE',
                followUpDue: false,
              },
              coreAvailability: {
                version: 1,
                snapshotRef: 'availability.1',
                taxonomyVersion: 1,
                cities: [{ ref: 'BANER', displayName: 'Baner' }],
                services: [{ ref: 'INTERIOR_DESIGN', displayName: 'Interior Design' }],
                availability: [{ serviceRef: 'INTERIOR_DESIGN', cityRefs: ['BANER'] }],
              },
            }),
          ),
      });
    };

    const result = await createQuickFurnoWhatsAppMaterialReader(config(post)).read({
      conversationId: '22222222-2222-4222-8222-222222222222',
      inboundMessageId: '33333333-3333-4333-8333-333333333333',
      expectedRevision: 7,
    });
    if ('purpose' in result) throw new Error('expected-conversation-material');
    expect(result.clientVendorJourney).toMatchObject({
      vendorsReleased: 3,
      vendorNoContactCount: 1,
      allReleasedVendorsContacted: false,
      satisfactionState: 'UNKNOWN',
    });
  });

  it('rejects a Core match decision bound to a stale requirement revision', async () => {
    const post: QuickFurnoWhatsAppHttpPost = (_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              ...authorityResponse(request),
              inboundMessageId: request['inboundMessageId'],
              receivedAt: '2026-09-30T04:00:00.000Z',
              inbound: { version: 1, messageType: 'text', normalizedText: 'Need vendors' },
              normalizedText: 'Need vendors',
              clientJourney: {
                version: 1,
                profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                profileRevision: 5,
                profileStatus: 'known',
                isFirstContact: false,
                name: 'Rahul',
                missing: [],
                activeRequirement: {
                  requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                  revision: 7,
                  status: 'ready_for_lead',
                  phase: 'SUMMARY',
                  summaryConfirmed: true,
                  provenance: {
                    serviceInterest: 'user_stated',
                    location: 'user_stated',
                  },
                  serviceInterest: 'INTERIOR_DESIGN',
                  location: 'BANER',
                },
              },
              clientMatchDecision: {
                version: 1,
                state: 'READY',
                requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                requirementRevision: 6,
                leadId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
                assignmentCount: 0,
                missingFields: [],
                reasonCode: 'MATCH_READY',
                coreReady: true,
                executionAuthorized: false,
              },
              coreAvailability: {
                version: 1,
                snapshotRef: 'availability.1',
                taxonomyVersion: 1,
                cities: [{ ref: 'BANER', displayName: 'Baner' }],
                services: [{ ref: 'INTERIOR_DESIGN', displayName: 'Interior Design' }],
                availability: [{ serviceRef: 'INTERIOR_DESIGN', cityRefs: ['BANER'] }],
              },
            }),
          ),
      });
    };

    await expect(
      createQuickFurnoWhatsAppMaterialReader(config(post)).read({
        conversationId: '22222222-2222-4222-8222-222222222222',
        inboundMessageId: '33333333-3333-4333-8333-333333333333',
        expectedRevision: 7,
      }),
    ).rejects.toMatchObject({ code: 'response-invalid' });
  });

  it('rejects contradictory V2 returning-client state before it reaches Riya', async () => {
    const post: QuickFurnoWhatsAppHttpPost = (_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              ...authorityResponse(request),
              inboundMessageId: request['inboundMessageId'],
              receivedAt: '2026-09-30T04:00:00.000Z',
              inbound: { version: 1, messageType: 'text', normalizedText: 'Hi' },
              normalizedText: 'Hi',
              clientJourney: {
                version: 2,
                profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                profileRevision: 1,
                profileStatus: 'known',
                isFirstContact: true,
                isReturningClient: true,
                createdAt: '2025-09-10T05:00:00.000Z',
                lastSeenAt: '2026-09-30T04:00:00.000Z',
                missing: ['name', 'serviceInterest', 'location', 'budget', 'timeline'],
                activeRequirement: {
                  requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                  revision: 0,
                  status: 'discovering',
                  phase: 'INTRO',
                  summaryConfirmed: false,
                  provenance: {},
                },
                properties: [],
                pastRequirements: [],
              },
              coreAvailability: {
                version: 1,
                snapshotRef: 'availability.1',
                taxonomyVersion: 1,
                cities: [],
                services: [],
                availability: [],
              },
            }),
          ),
      });
    };
    await expect(
      createQuickFurnoWhatsAppMaterialReader(config(post)).read({
        conversationId: '22222222-2222-4222-8222-222222222222',
        inboundMessageId: '33333333-3333-4333-8333-333333333333',
        expectedRevision: 7,
      }),
    ).rejects.toMatchObject({ code: 'response-invalid' });
  });

  it('conversation context reader signs the exact request and accepts only bounded non-authoritative context', async () => {
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      const signature = init.headers['x-qfj-signature'];
      if (signature === undefined) throw new Error('signature missing in test request');
      expect(
        verify(
          null,
          Buffer.from(
            signingInput(
              QFJ_WHATSAPP_CONVERSATION_CONTEXT_SIGNING_DOMAIN,
              QFJ_WHATSAPP_CONVERSATION_CONTEXT_PATH,
              String(request['requestId']),
              String(request['issuedAt']),
              init.body,
            ),
            'utf8',
          ),
          keys.publicKey,
          Buffer.from(signature, 'base64url'),
        ),
      ).toBe(true);
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              protocol: 'qfj.whatsapp.conversation-context',
              version: 1,
              requestId: request['requestId'],
              tenantId: 'quickfurno',
              conversationId: request['conversationId'],
              revision: request['expectedRevision'],
              inboundMessageId: request['inboundMessageId'],
              context: {
                version: 1,
                authority: 'NON_AUTHORITATIVE_CONVERSATION_CONTEXT',
                text: 'USER: Earlier message',
                includedTurns: 1,
                truncated: false,
              },
            }),
          ),
      });
    });
    const reader = createQuickFurnoWhatsAppConversationContextReader(config(post));
    const result = await reader.read({
      conversationId: '22222222-2222-4222-8222-222222222222',
      inboundMessageId: '33333333-3333-4333-8333-333333333333',
      expectedRevision: 7,
    });
    expect(result.context).toEqual({
      version: 1,
      authority: 'NON_AUTHORITATIVE_CONVERSATION_CONTEXT',
      text: 'USER: Earlier message',
      includedTurns: 1,
      truncated: false,
    });
  });

  it('authority reader performs a signed content-free v2 read', async () => {
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      expect(request).not.toHaveProperty('inboundMessageId');
      expect(request).not.toHaveProperty('expectedRevision');
      return Promise.resolve({
        status: 200,
        text: () => Promise.resolve(JSON.stringify(authorityResponse(request))),
      });
    });
    const reader = createQuickFurnoWhatsAppAuthorityReader(config(post));
    const authority = await reader.read({
      tenantId: 'quickfurno',
      conversationId: '22222222-2222-4222-8222-222222222222',
    });
    expect(authority).toMatchObject({
      tenantId: 'quickfurno',
      revision: 7,
      partyType: 'CLIENT',
      jarvisAllowed: true,
      subjectStatus: 'clear',
    });
    expect(post).toHaveBeenCalledOnce();
  });

  it('accepts only the bounded Riya first-contact authority state', async () => {
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify(
              authorityResponse(request, {
                assignedActor: 'RIYA',
                subjectType: 'client',
                partyType: 'CLIENT',
                dataClass: 'HOSTED_ALLOWED',
                subjectStatus: 'in-progress',
                subjectRef: undefined,
              }),
            ),
          ),
      });
    });
    const reader = createQuickFurnoWhatsAppAuthorityReader(config(post));
    const authority = await reader.read({
      tenantId: 'quickfurno',
      conversationId: '22222222-2222-4222-8222-222222222222',
    });
    expect(authority).toMatchObject({
      assignedActor: 'RIYA',
      subjectType: 'client',
      partyType: 'CLIENT',
      jarvisAllowed: true,
      dataClass: 'HOSTED_ALLOWED',
      subjectStatus: 'in-progress',
    });
    expect(authority).not.toHaveProperty('subjectRef');
  });

  it.each([
    ['vendor', 'ANISHA', 'VENDOR'],
    ['prospect', 'AAROHI', 'PROSPECT'],
  ])(
    'rejects first-contact authority without a durable subject for %s/%s',
    async (subjectType, assignedActor, partyType) => {
      const post: QuickFurnoWhatsAppHttpPost = (_url, init) => {
        const request = JSON.parse(init.body) as Record<string, unknown>;
        return Promise.resolve({
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify(
                authorityResponse(request, {
                  subjectType,
                  assignedActor,
                  partyType,
                  subjectStatus: 'in-progress',
                  subjectRef: undefined,
                }),
              ),
            ),
        });
      };
      const reader = createQuickFurnoWhatsAppAuthorityReader(config(post));
      await expect(
        reader.read({
          tenantId: 'quickfurno',
          conversationId: '22222222-2222-4222-8222-222222222222',
        }),
      ).rejects.toMatchObject({ code: 'response-invalid' });
    },
  );

  it.each([
    ['client', 'ANISHA', 'CLIENT'],
    ['client', 'AAROHI', 'CLIENT'],
    ['vendor', 'RIYA', 'VENDOR'],
    ['vendor', 'AAROHI', 'VENDOR'],
    ['prospect', 'RIYA', 'PROSPECT'],
    ['prospect', 'ANISHA', 'PROSPECT'],
    ['client', 'HUMAN', 'CLIENT'],
    ['client', 'SYSTEM', 'CLIENT'],
    ['client', 'RIYA', 'VENDOR'],
  ])(
    'rejects jarvisAllowed authority drift for subject=%s actor=%s party=%s',
    async (subjectType, assignedActor, partyType) => {
      const post: QuickFurnoWhatsAppHttpPost = (_url, init) => {
        const request = JSON.parse(init.body) as Record<string, unknown>;
        return Promise.resolve({
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify(authorityResponse(request, { subjectType, assignedActor, partyType })),
            ),
        });
      };
      const reader = createQuickFurnoWhatsAppAuthorityReader(config(post));
      await expect(
        reader.read({
          tenantId: 'quickfurno',
          conversationId: '22222222-2222-4222-8222-222222222222',
        }),
      ).rejects.toMatchObject({ code: 'response-invalid' });
    },
  );

  it('material reader rejects conflicting parallel text and structured material', async () => {
    const post: QuickFurnoWhatsAppHttpPost = (_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      return Promise.resolve({
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              ...authorityResponse(request),
              inboundMessageId: request['inboundMessageId'],
              receivedAt: '2026-09-18T12:00:00.000Z',
              inbound: { version: 1, messageType: 'text', normalizedText: 'trusted text' },
              normalizedText: 'different text',
            }),
          ),
      });
    };
    const reader = createQuickFurnoWhatsAppMaterialReader(config(post));
    await expect(
      reader.read({
        conversationId: '22222222-2222-4222-8222-222222222222',
        inboundMessageId: '33333333-3333-4333-8333-333333333333',
        expectedRevision: 7,
      }),
    ).rejects.toMatchObject({ code: 'response-invalid' });
  });

  it('reply writer signs V2 structured Concierge output with deterministic idempotency', async () => {
    let captured: Record<string, unknown> | undefined;
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      captured = request;
      const signature = init.headers['x-qfj-signature'];
      if (signature === undefined) throw new Error('signature missing in test request');
      expect(
        verify(
          null,
          Buffer.from(
            signingInput(
              QFJ_WHATSAPP_REPLY_SIGNING_DOMAIN,
              QFJ_WHATSAPP_REPLY_PATH,
              String(request['requestId']),
              String(request['issuedAt']),
              init.body,
            ),
            'utf8',
          ),
          keys.publicKey,
          Buffer.from(signature, 'base64url'),
        ),
      ).toBe(true);
      return Promise.resolve({
        status: 202,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              protocol: 'qfj.whatsapp.reply',
              version: 2,
              requestId: request['requestId'],
              status: 'queued',
            }),
          ),
      });
    });
    const writer = createQuickFurnoWhatsAppReplyWriter(config(post));
    const outcome = await writer.write({
      conversationId: '22222222-2222-4222-8222-222222222222',
      expectedRevision: 7,
      proposal: {
        actor: 'ANISHA',
        proposalId: 'prop.vendor.1',
        boundRevision: 7,
        body: 'Vendor assistance reply',
      },
    });
    expect(outcome).toBe('queued');
    expect(captured?.['actor']).toBe('ANISHA');
    expect(String(captured?.['idempotencyKey'])).toMatch(/^[0-9a-f]{64}$/u);
    expect(captured?.['experience']).toMatchObject({
      actor: 'ANISHA',
      kind: 'text',
      heading: 'Anisha · Partner Concierge',
    });
  });

  it('reply writer signs V3 qualification callback without conversational reply authority', async () => {
    let captured: Record<string, unknown> | undefined;
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      captured = request;
      const signature = init.headers['x-qfj-signature'];
      if (signature === undefined) throw new Error('signature missing in test request');
      expect(
        verify(
          null,
          Buffer.from(
            signingInput(
              QFJ_WHATSAPP_REPLY_QUALIFICATION_SIGNING_DOMAIN,
              QFJ_WHATSAPP_REPLY_PATH,
              String(request['requestId']),
              String(request['issuedAt']),
              init.body,
            ),
            'utf8',
          ),
          keys.publicKey,
          Buffer.from(signature, 'base64url'),
        ),
      ).toBe(true);
      return Promise.resolve({
        status: 202,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              protocol: 'qfj.whatsapp.reply',
              version: 3,
              requestId: request['requestId'],
              status: 'applied',
              qualificationRequestId: request['qualificationRequestId'],
            }),
          ),
      });
    });
    const writer = createQuickFurnoWhatsAppReplyWriter(config(post));
    const outcome = await writer.write({
      conversationId: '22222222-2222-4222-8222-222222222222',
      expectedRevision: 7,
      proposal: {
        actor: 'RIYA',
        proposalId: 'riya-qualification:request:message',
        boundRevision: 7,
        qualificationRequestId: '66666666-6666-4666-8666-666666666666',
        inboundMessageId: '33333333-3333-4333-8333-333333333333',
        target: 'budget',
        outcome: 'matched',
        value: '₹3–7 lakh',
      },
    });
    expect(outcome).toBe('queued');
    expect(captured).toMatchObject({
      version: 3,
      actor: 'RIYA',
      target: 'budget',
      outcome: 'matched',
      value: '₹3–7 lakh',
      qualificationRequestId: '66666666-6666-4666-8666-666666666666',
    });
    expect(captured).not.toHaveProperty('experience');
    expect(captured).not.toHaveProperty('body');
  });

  it('reply writer signs V4 when Riya carries a client journey proposal', async () => {
    let captured: Record<string, unknown> | undefined;
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((_url, init) => {
      const request = JSON.parse(init.body) as Record<string, unknown>;
      captured = request;
      const signature = init.headers['x-qfj-signature'];
      if (signature === undefined) throw new Error('signature missing in test request');
      expect(
        verify(
          null,
          Buffer.from(
            signingInput(
              QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN,
              QFJ_WHATSAPP_REPLY_PATH,
              String(request['requestId']),
              String(request['issuedAt']),
              init.body,
            ),
            'utf8',
          ),
          keys.publicKey,
          Buffer.from(signature, 'base64url'),
        ),
      ).toBe(true);
      return Promise.resolve({
        status: 202,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              protocol: 'qfj.whatsapp.reply',
              version: 4,
              requestId: request['requestId'],
              status: 'queued',
              outboxId: 'outbox.1',
              clientJourney: { profileRevision: 3, requirementRevision: 6 },
            }),
          ),
      });
    });
    const writer = createQuickFurnoWhatsAppReplyWriter(config(post));
    const outcome = await writer.write({
      conversationId: '22222222-2222-4222-8222-222222222222',
      expectedRevision: 7,
      proposal: {
        actor: 'RIYA',
        proposalId: 'prop.riya.memory.1',
        boundRevision: 7,
        body: 'Which area is the property in?',
        clientJourneyProposal: {
          version: 1,
          profileId: '66666666-6666-4666-8666-666666666666',
          profileRevision: 2,
          requirementId: '77777777-7777-4777-8777-777777777777',
          requirementRevision: 5,
          nextPhase: 'LOCATION',
          summaryConfirmed: false,
          name: { value: 'Rahul', provenance: 'user_stated' },
          sets: [{ field: 'serviceInterest', value: 'INTERIOR_DESIGN', provenance: 'user_stated' }],
          clears: [],
        },
      },
    });
    expect(outcome).toBe('queued');
    expect(captured).toMatchObject({
      version: 4,
      actor: 'RIYA',
      clientJourneyProposal: {
        profileRevision: 2,
        requirementRevision: 5,
        nextPhase: 'LOCATION',
      },
    });
    expect(String(captured?.['idempotencyKey'])).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('reply writer rejects a journey proposal from a non-Riya actor before network I/O', async () => {
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>();
    const writer = createQuickFurnoWhatsAppReplyWriter(config(post));
    await expect(
      writer.write({
        conversationId: '22222222-2222-4222-8222-222222222222',
        expectedRevision: 7,
        proposal: {
          actor: 'ANISHA',
          proposalId: 'prop.invalid.memory',
          boundRevision: 7,
          body: 'Invalid',
          clientJourneyProposal: {
            version: 1,
            profileId: '66666666-6666-4666-8666-666666666666',
            profileRevision: 2,
            requirementId: '77777777-7777-4777-8777-777777777777',
            requirementRevision: 5,
            nextPhase: 'LOCATION',
            summaryConfirmed: false,
            sets: [],
            clears: [],
          },
        },
      }),
    ).rejects.toMatchObject({ code: 'invalid-input' });
    expect(post).not.toHaveBeenCalled();
  });

  it('maps a QuickFurno revision conflict to a terminal stale result', async () => {
    const post: QuickFurnoWhatsAppHttpPost = () =>
      Promise.resolve({
        status: 409,
        text: () => Promise.resolve('{}'),
      });
    const writer = createQuickFurnoWhatsAppReplyWriter(config(post));
    await expect(
      writer.write({
        conversationId: '22222222-2222-4222-8222-222222222222',
        expectedRevision: 7,
        proposal: { actor: 'RIYA', proposalId: 'prop.1', boundRevision: 7, body: 'hello' },
      }),
    ).resolves.toBe('stale');
  });
});

describe('Riya optional location v1 signed boundary evaluation', () => {
  interface Wire {
    path: string;
    request: { raw: string; headers: Record<string, string> };
    response: { status: number; raw: string; headers: Record<string, string> };
  }
  interface Case {
    id: string;
    expectedAction: string | null;
    expectedPhase: string | null;
    expectedError: string | null;
    expectedReplyError: string | null;
    expectedReplyOutcome: unknown;
    material: Wire;
    reply?: Wire;
  }
  const fixtures = JSON.parse(
    readFileSync(
      new URL('../../../../docs/contracts/riya-location-v1/signed-fixtures.json', import.meta.url),
      'utf8',
    ),
  ) as { now: string; keys: { keyId: string; publicKeyPem: string }[]; cases: Case[] };
  const responseKey = fixtures.keys.find((k) => k.keyId === 'FIXTURE_CORE_LOCATION_RESPONSE_ONLY');
  const requestKey = fixtures.keys.find((k) => k.keyId === 'FIXTURE_RIYA_REQUEST_ONLY');
  if (responseKey === undefined || requestKey === undefined)
    throw new Error('missing synthetic fixture keys');
  function assertStoredRequest(w: Wire) {
    const request = JSON.parse(w.request.raw) as { requestId: string; issuedAt: string };
    const domain =
      w.path === QFJ_WHATSAPP_TURN_MATERIAL_PATH
        ? QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN
        : QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN;
    const input = [
      domain,
      'POST',
      w.path,
      'qf-jarvis',
      'quickfurno-core',
      request.requestId,
      request.issuedAt,
      requestKey?.keyId,
      bodyDigest(w.request.raw),
    ].join('\n');
    expect(w.request.headers['x-qfj-key-id']).toBe(requestKey?.keyId);
    expect(
      verify(
        null,
        Buffer.from(input, 'utf8'),
        requestKey?.publicKeyPem ?? '',
        Buffer.from(w.request.headers['x-qfj-signature'] ?? '', 'base64url'),
      ),
    ).toBe(true);
  }
  function setup(item: Case, enabled = true) {
    const model = vi.fn(() => Promise.reject(new Error('unexpected hosted model call')));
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
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((url, init) => {
      const path = new URL(url).pathname;
      const w = path === QFJ_WHATSAPP_TURN_MATERIAL_PATH ? item.material : item.reply;
      if (w === undefined) throw new Error('unexpected signed reply');
      expect(init.body).toBe(w.request.raw);
      assertStoredRequest(w);
      const req = JSON.parse(init.body) as { requestId: string; issuedAt: string };
      expect(
        verify(
          null,
          Buffer.from(
            signingInput(
              path === QFJ_WHATSAPP_TURN_MATERIAL_PATH
                ? QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN
                : QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN,
              path,
              req.requestId,
              req.issuedAt,
              init.body,
            ),
          ),
          keys.publicKey,
          Buffer.from(init.headers['x-qfj-signature'] ?? '', 'base64url'),
        ),
      ).toBe(true);
      return Promise.resolve({
        status: w.response.status,
        headers: w.response.headers,
        text: () => Promise.resolve(w.response.raw),
      });
    });
    const cfg = {
      ...config(post),
      clock: () => fixtures.now,
      ...(enabled
        ? {
            riyaLocationResponseKeys: [
              { keyId: responseKey?.keyId ?? '', publicKeyPem: responseKey?.publicKeyPem ?? '' },
            ],
          }
        : {}),
    };
    const req = JSON.parse(item.material.request.raw) as {
      conversationId: string;
      inboundMessageId: string;
      expectedRevision: number;
    };
    return {
      cfg,
      req,
      post,
      model,
      specialist,
      read: () => createQuickFurnoWhatsAppMaterialReader(cfg).read(req),
    };
  }
  it.each(fixtures.cases)(
    'replays signed $id without a model or raw pin in proposals',
    async (item) => {
      const { cfg, req, post, model, specialist, read } = setup(item);
      if (item.expectedError !== null) {
        await expect(read()).rejects.toMatchObject({ code: item.expectedError });
        expect(post).toHaveBeenCalledOnce();
        expect(model).not.toHaveBeenCalled();
        return;
      }
      const material = await read();
      const proposal = await specialist.process(material);
      if (
        proposal === null ||
        'qualificationRequestId' in proposal ||
        proposal.clientJourneyProposal === undefined
      )
        throw new Error('expected location proposal');
      expect(proposal.clientJourneyProposal.nextPhase).toBe(item.expectedPhase);
      expect(proposal.clientJourneyProposal.locationProposal?.action ?? null).toBe(
        item.expectedAction,
      );
      expect(JSON.stringify(proposal)).not.toMatch(
        /18\.56|73\.78|19\.07|72\.87|Synthetic pin label|Synthetic fixture address|latitude|longitude/,
      );
      if (item.expectedAction === 'ACCEPT_PIN' || item.expectedAction === 'USE_PIN')
        expect(proposal.body).toContain('location shared');
      else expect(proposal.body).not.toContain('location shared');
      expect(model).not.toHaveBeenCalled();
      const write = () =>
        createQuickFurnoWhatsAppReplyWriter(cfg, { distinguishRiyaV4Conflicts: true }).write({
          conversationId: req.conversationId,
          expectedRevision: req.expectedRevision,
          proposal,
        });
      if (item.expectedReplyError !== null)
        await expect(write()).rejects.toMatchObject({ code: item.expectedReplyError });
      else expect(await write()).toEqual(item.expectedReplyOutcome);
      expect(post).toHaveBeenCalledTimes(2);
    },
  );
  it('does not accept a location capability without an enrolled response key', async () => {
    const item = fixtures.cases.find((c) => c.id === 'share-valid');
    if (item === undefined) throw new Error('missing fixture');
    const f = setup(item, false);
    await expect(f.read()).rejects.toMatchObject({ code: 'response-invalid' });
    expect(f.model).not.toHaveBeenCalled();
  });
  it('refuses a location proposal containing raw coordinate fields before signing', async () => {
    const item = fixtures.cases.find((c) => c.id === 'share-valid');
    if (item === undefined) throw new Error('missing fixture');
    const f = setup(item);
    const material = await f.read(),
      proposal = await f.specialist.process(material);
    if (
      proposal === null ||
      'qualificationRequestId' in proposal ||
      proposal.clientJourneyProposal?.locationProposal === undefined
    )
      throw new Error('expected fixture proposal');
    const altered = {
      ...proposal,
      clientJourneyProposal: {
        ...proposal.clientJourneyProposal,
        locationProposal: { ...proposal.clientJourneyProposal.locationProposal, latitude: 18.56 },
      },
    };
    await expect(
      createQuickFurnoWhatsAppReplyWriter(f.cfg).write({
        conversationId: f.req.conversationId,
        expectedRevision: f.req.expectedRevision,
        proposal: altered,
      }),
    ).rejects.toMatchObject({ code: 'invalid-input' });
    expect(f.post).toHaveBeenCalledOnce();
  });
  it('never invokes the model for a location turn even if the phase-4 capability is disabled', async () => {
    const item = fixtures.cases.find((c) => c.id === 'share-valid');
    if (item === undefined) throw new Error('missing fixture');
    const f = setup(item),
      material = await f.read();
    const model = vi.fn(() => Promise.reject(new Error('unexpected model')));
    const specialist = createQuickFurnoWhatsAppSpecialistRuntime({
      runtimeId: 'qfj.fixture.location.off',
      jarvisRuntime: {
        processInboundForProposedReply: model,
        processInboundForRiyaConversationEvolution: model,
        processInboundForCoreAuthorizedReply: model,
        processInbound: model,
        applyConversationControlCommand: model,
        readConversationOperationsSnapshot: model,
      },
      riyaPhase4Consent: false,
    });
    expect(await specialist.process(material)).toBeNull();
    expect(model).not.toHaveBeenCalled();
  });
});
describe('WO-R1 negotiated exact location ask', () => {
  const responseKeys = generateKeyPairSync('ed25519');
  const time = '2026-12-09T01:30:00.000Z';
  const source = JSON.parse(
    readFileSync(
      new URL('../../../../docs/contracts/riya-location-v1/signed-fixtures.json', import.meta.url),
      'utf8',
    ),
  ) as { cases: { id: string; material: { response: { raw: string } } }[] };
  function sourceMaterial(id = 'request-en') {
    const row = source.cases.find((c) => c.id === id);
    if (!row) throw new Error('fixture absent');
    const value = JSON.parse(row.material.response.raw) as QuickFurnoWhatsAppTurnMaterialV2;
    if (!value.clientLocation || value.clientJourney?.version !== 2)
      throw new Error('location fixture absent');
    return { ...value, clientLocation: { ...value.clientLocation, mode: 'R1' as const } };
  }
  function textTurn(
    state: 'NOT_ASKED' | 'ASKED' | 'AREA_LIST' | 'LINK_PENDING',
    message: string,
    local = false,
  ) {
    const m = sourceMaterial();
    return {
      ...m,
      dataClass: local ? ('LOCAL_ONLY' as const) : ('HOSTED_ALLOWED' as const),
      normalizedText: message,
      inbound: { version: 1 as const, messageType: 'text' as const, normalizedText: message },
      clientLocation: { ...m.clientLocation, state },
    };
  }
  function harness(material: QuickFurnoWhatsAppTurnMaterialV2, enabled = true, badReceipt = false) {
    const model = vi.fn(() => Promise.reject(new Error('unexpected model call')));
    const actions: string[] = [];
    const post = vi.fn<QuickFurnoWhatsAppHttpPost>((url, init) => {
      const path = new URL(url).pathname;
      const req = JSON.parse(init.body) as {
        requestId: string;
        clientJourneyProposal?: {
          locationProposal?: { action: string; sourceInboundMessageId: string; mapLink?: string };
        };
      };
      const action = req.clientJourneyProposal?.locationProposal;
      if (action) actions.push(action.action);
      const status = path === QFJ_WHATSAPP_TURN_MATERIAL_PATH ? 200 : 202;
      const raw = JSON.stringify(
        status === 200
          ? { ...material, requestId: req.requestId }
          : {
              protocol: 'qfj.whatsapp.reply',
              version: 4,
              requestId: req.requestId,
              status: 'queued',
              clientJourney: { profileRevision: 12, requirementRevision: 6 },
              locationReceipt: {
                version: 1,
                action: action?.action,
                sourceInboundMessageId: action?.sourceInboundMessageId,
                state: badReceipt
                  ? 'SKIPPED'
                  : action?.action === 'REQUEST_EXACT'
                    ? 'ASKED'
                    : action?.action === 'REQUEST_AREA_LIST'
                      ? 'AREA_LIST'
                      : action?.action === 'SUBMIT_MAP_LINK'
                        ? 'LINK_PENDING'
                        : 'SHARED',
              },
            },
      );
      const signature = sign(
        null,
        Buffer.from(
          [
            'qfj.riya-location.response.http.sig.v1',
            'POST',
            path,
            'quickfurno-core',
            'qf-jarvis',
            req.requestId,
            bodyDigest(init.body),
            String(status),
            time,
            'r1-fixture-response',
            bodyDigest(raw),
          ].join('\n'),
        ),
        responseKeys.privateKey,
      ).toString('base64url');
      return Promise.resolve({
        status,
        headers: {
          'x-qfj-key-id': 'r1-fixture-response',
          'x-qfj-response-issued-at': time,
          'x-qfj-response-signature': signature,
        },
        text: () => Promise.resolve(raw),
      });
    });
    const cfg = {
      ...config(post),
      clock: () => time,
      RIYA_LOCATION_ASK: enabled,
      riyaLocationResponseKeys: [
        {
          keyId: 'r1-fixture-response',
          publicKeyPem: responseKeys.publicKey.export({ format: 'pem', type: 'spki' }).toString(),
        },
      ],
    };
    const req = {
      conversationId: material.conversationId,
      expectedRevision: material.revision,
      inboundMessageId: material.inboundMessageId,
    };
    const specialist = createQuickFurnoWhatsAppSpecialistRuntime({
      runtimeId: 'qfj.fixture.r1',
      riyaPhase4Consent: true,
      requireRiyaJourneyContext: true,
      RIYA_LOCATION_ASK: enabled,
      jarvisRuntime: {
        processInboundForProposedReply: model,
        processInboundForRiyaConversationEvolution: model,
        processInboundForCoreAuthorizedReply: model,
        processInbound: model,
        applyConversationControlCommand: model,
        readConversationOperationsSnapshot: model,
      },
    });
    return {
      model,
      post,
      actions,
      read: () => createQuickFurnoWhatsAppMaterialReader(cfg).read(req),
      specialist,
      async run() {
        const result = await specialist.process(
          await createQuickFurnoWhatsAppMaterialReader(cfg).read(req),
        );
        if (result !== null)
          expect(
            await createQuickFurnoWhatsAppReplyWriter(cfg).write({ ...req, proposal: result }),
          ).toBe('queued');
        return result;
      },
    };
  }
  it.each(['request-en', 'request-hi', 'request-hinglish'])(
    'asks once in English for %s',
    async (id) => {
      const f = harness(sourceMaterial(id));
      expect(await f.run()).toMatchObject({
        body: 'Please share your project location: tap + then Location, or send the Google Maps link of your building.',
        clientJourneyProposal: {
          nextPhase: 'LOCATION',
          summaryConfirmed: false,
          sets: [],
          locationProposal: { action: 'REQUEST_EXACT' },
        },
      });
      expect(f.actions).toEqual(['REQUEST_EXACT']);
      expect(f.model).not.toHaveBeenCalled();
    },
  );
  it('requests native interactive area list instead of asking again or for address text', async () => {
    const f = harness(textTurn('ASKED', 'I cannot share it'));
    expect(await f.run()).toMatchObject({
      body: 'No problem. Please choose your project area from the list.',
      clientJourneyProposal: { locationProposal: { action: 'REQUEST_AREA_LIST' } },
    });
    expect(f.actions).toEqual(['REQUEST_AREA_LIST']);
    expect(f.model).not.toHaveBeenCalled();
    for (const state of ['AREA_LIST', 'LINK_PENDING'] as const) {
      const held = harness(textTurn(state, 'Yes'));
      expect(await held.run()).toBeNull();
      expect(held.actions).toEqual([]);
      expect(held.model).not.toHaveBeenCalled();
    }
  });
  it.each([
    'https://maps.app.goo.gl/AbCdEf123',
    'https://www.google.com/maps/place/Example',
    'https://maps.google.com/?q=Example',
  ])('passes only the original signed map link to Core: %s', async (link) => {
    const f = harness(textTurn('ASKED', link, true));
    const proposal = await f.run();
    expect(proposal).toMatchObject({
      body: 'Thanks for sharing the map link. Our team will check the project location.',
      clientJourneyProposal: { locationProposal: { action: 'SUBMIT_MAP_LINK', mapLink: link } },
    });
    expect(f.post).toHaveBeenCalledTimes(2);
    expect(f.model).not.toHaveBeenCalled();
  });
  it('rejects unsigned/off capability, hosted map links and wrong receipts', async () => {
    const off = harness(sourceMaterial(), false);
    await expect(off.read()).rejects.toMatchObject({ code: 'response-invalid' });
    const hosted = harness(textTurn('ASKED', 'https://maps.app.goo.gl/AbCdEf123'));
    await expect(hosted.read()).rejects.toMatchObject({ code: 'response-invalid' });
    const bad = harness(sourceMaterial(), true, true);
    await expect(bad.run()).rejects.toMatchObject({ code: 'response-invalid' });
    expect(bad.model).not.toHaveBeenCalled();
  });
  it('accepts a validated original pin, never sends raw coordinates; bad pin requests area list', async () => {
    const valid = harness(sourceMaterial('share-valid'));
    expect(await valid.run()).toMatchObject({
      clientJourneyProposal: {
        nextPhase: 'LOCATION',
        summaryConfirmed: false,
        locationProposal: { action: 'ACCEPT_EXACT_PIN' },
      },
    });
    expect(valid.post.mock.calls[1]?.[1].body).not.toMatch(/latitude|longitude|18\.56|73\.78/u);
    const invalid = harness(sourceMaterial('typed-area-conflict'));
    expect(await invalid.run()).toMatchObject({
      clientJourneyProposal: { locationProposal: { action: 'REQUEST_AREA_LIST' } },
    });
    expect(valid.model).not.toHaveBeenCalled();
    expect(invalid.model).not.toHaveBeenCalled();
  });
  it('unknown or misleading links are not passed to Core as place links', async () => {
    for (const message of [
      'http://maps.app.goo.gl/Test',
      'https://maps.app.goo.gl.evil.test/Test',
      'https://google.com/url?q=https://example.test',
      'https://user@maps.app.goo.gl/Test',
    ]) {
      const f = harness(textTurn('ASKED', message));
      expect(await f.run()).toMatchObject({
        clientJourneyProposal: { locationProposal: { action: 'REQUEST_AREA_LIST' } },
      });
      expect(f.model).not.toHaveBeenCalled();
    }
  });
});
