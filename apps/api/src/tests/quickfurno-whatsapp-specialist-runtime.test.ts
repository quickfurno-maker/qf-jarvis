import { describe, expect, it, vi } from 'vitest';
import type { ProposedReplyJarvisRuntime } from '@qf-jarvis/jarvis-runtime';
import type { QuickFurnoWhatsAppTurnMaterialV2 } from '../quickfurno-whatsapp/contracts.js';
import { createQuickFurnoWhatsAppSpecialistRuntime } from '../quickfurno-whatsapp/specialist-runtime.js';

function material(
  over: Partial<QuickFurnoWhatsAppTurnMaterialV2> = {},
): QuickFurnoWhatsAppTurnMaterialV2 {
  return {
    protocol: 'qfj.whatsapp.turn-material',
    version: 2,
    requestId: '11111111-1111-4111-8111-111111111111',
    tenantId: 'quickfurno',
    conversationId: '22222222-2222-4222-8222-222222222222',
    revision: 9,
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
    inboundMessageId: '33333333-3333-4333-8333-333333333333',
    receivedAt: '2026-09-18T12:00:00.000Z',
    inbound: { version: 1, messageType: 'text', normalizedText: 'Hello' },
    normalizedText: 'Hello',
    ...over,
  };
}

function firstContact(
  over: Partial<QuickFurnoWhatsAppTurnMaterialV2> = {},
): QuickFurnoWhatsAppTurnMaterialV2 {
  const { subjectRef: _subjectRef, ...unbound } = material({ subjectStatus: 'in-progress' });
  return { ...unbound, ...over };
}

function runtime(requireRiyaJourneyContext = false) {
  const agentCall = vi.fn((envelope: { partyType?: string }) =>
    Promise.resolve({
      runtimeResult: {
        outcome: 'MODEL_DRAFTED',
        coreConsulted: false,
        modelDrafted: true,
        proposalId: `prop.${String(envelope.partyType).toLowerCase()}`,
        boundRevision: 9,
      },
      proposedReply: {
        version: 1,
        proposalId: `prop.${String(envelope.partyType).toLowerCase()}`,
        boundRevision: 9,
        proposalKind: 'REPLY',
        authorityStatus: 'PENDING_CORE_VALIDATION',
        replyBody: `${String(envelope.partyType)} reply`,
      },
    }),
  );
  const jarvisRuntime = {
    processInboundForProposedReply: agentCall,
  } as unknown as ProposedReplyJarvisRuntime;

  return {
    service: createQuickFurnoWhatsAppSpecialistRuntime({
      runtimeId: 'qfj.whatsapp.prod',
      jarvisRuntime,
      requireRiyaJourneyContext,
      riyaPhase4Consent: requireRiyaJourneyContext,
    }),
    agentCall,
  };
}

describe('QuickFurno WhatsApp specialist runtime', () => {
  it('routes an exact client through the stateless governed CLIENT proposal path', async () => {
    const r = runtime();
    const reply = await r.service.process(material());
    expect(reply).toMatchObject({ actor: 'RIYA', proposalId: 'prop.client', body: 'CLIENT reply' });
    expect(r.agentCall).toHaveBeenCalledOnce();
    expect(r.agentCall).toHaveBeenCalledWith(
      expect.objectContaining({
        partyType: 'CLIENT',
        channel: 'WHATSAPP',
        tenantId: 'quickfurno',
        dataClass: 'HOSTED_ALLOWED',
      }),
    );
  });

  it('uses the governed CLIENT proposal path when owner-v1 Core snapshots are absent', async () => {
    const r = runtime(true);
    const reply = await r.service.process(material());
    expect(reply).toMatchObject({ actor: 'RIYA', proposalId: 'prop.client', body: 'CLIENT reply' });
    expect(reply).not.toHaveProperty('clientJourneyProposal');
    expect(r.agentCall).toHaveBeenCalledOnce();
    expect(r.agentCall).toHaveBeenCalledWith(
      expect.objectContaining({ partyType: 'CLIENT', normalizedText: 'Hello' }),
    );
  });

  it.each(['Hello sir', 'How are you', 'Mujhe interior design chahiye', 'Kal konsa din hai'])(
    'allows bounded Phase 4 first-contact text through the governed model: %s',
    async (normalizedText) => {
      const r = runtime(true);
      const reply = await r.service.process(
        firstContact({
          inbound: { version: 1, messageType: 'text', normalizedText },
          normalizedText,
        }),
      );
      expect(reply).toEqual({
        actor: 'RIYA',
        proposalId: 'prop.client',
        boundRevision: 9,
        body: 'CLIENT reply',
      });
      expect(r.agentCall).toHaveBeenCalledOnce();
      expect(r.agentCall).toHaveBeenCalledWith(
        expect.objectContaining({
          partyType: 'CLIENT',
          dataClass: 'HOSTED_ALLOWED',
          normalizedText,
        }),
      );
      // The envelope always carries the key; an unbound first contact must leave it empty.
      expect(
        (r.agentCall.mock.calls[0]?.[0] as { subjectRef?: string } | undefined)?.subjectRef,
      ).toBeUndefined();
    },
  );

  it.each(['erased', 'anonymised', 'tombstoned'] as const)(
    'still refuses Phase 4 first contact with subject status %s',
    async (subjectStatus) => {
      const r = runtime(true);
      const observer = vi.fn();
      const reply = await r.service.process(firstContact({ subjectStatus }), undefined, observer);
      expect(reply).toBeNull();
      expect(observer).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'NO_REPLY', reasonCode: 'RIYA_SUBJECT_BLOCKED' }),
      );
      expect(r.agentCall).not.toHaveBeenCalled();
    },
  );

  it.each([
    { humanTakeover: true },
    { aiPaused: true },
    { cancelled: true },
    { jarvisAllowed: false },
    { conversationState: 'CLOSED' },
    { subjectRef: '44444444-4444-4444-8444-444444444444' },
    { partyType: 'VENDOR' },
    { dataClass: 'HUMAN_ONLY' },
    { dataClass: 'LOCAL_ONLY' },
    { inbound: { version: 1, messageType: 'button_reply', normalizedText: 'Agree' } },
  ] as const)('refuses first contact outside the bounded Phase 4 text path: %j', async (over) => {
    const r = runtime(true);
    expect(await r.service.process(firstContact(over))).toBeNull();
    expect(r.agentCall).not.toHaveBeenCalled();
  });

  it.each(['HOSTED_ALLOWED', 'LOCAL_ONLY'] as const)(
    'still refuses first-contact locations with data class %s',
    async (dataClass) => {
      const r = runtime(true);
      const observer = vi.fn();
      expect(
        await r.service.process(
          firstContact({
            dataClass,
            inbound: {
              version: 1,
              messageType: 'location',
              location: { latitude: 18.52, longitude: 73.85 },
            },
          }),
          undefined,
          observer,
        ),
      ).toBeNull();
      expect(observer).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'NO_REPLY',
          reasonCode: dataClass === 'LOCAL_ONLY' ? 'RIYA_SUBJECT_BLOCKED' : 'DATA_CLASS_REFUSED',
        }),
      );
      expect(r.agentCall).not.toHaveBeenCalled();
    },
  );

  it('still excludes legacy lead qualification from the owner-v1 ordinary reply fallback', async () => {
    const r = runtime(true);
    expect(
      await r.service.process({
        protocol: 'qfj.whatsapp.turn-material',
        version: 2,
        requestId: '11111111-1111-4111-8111-111111111111',
        tenantId: 'quickfurno',
        conversationId: '22222222-2222-4222-8222-222222222222',
        revision: 9,
        purpose: 'lead_qualification',
        assignedActor: 'RIYA',
        inboundMessageId: '33333333-3333-4333-8333-333333333333',
        receivedAt: '2026-09-18T12:00:00.000Z',
        dataClass: 'HOSTED_ALLOWED',
        qualification: {
          requestId: '44444444-4444-4444-8444-444444444444',
          target: 'propertyType',
          questionText: 'Quick detail 1/3',
          allowedOptions: ['Apartment'],
          answerText: 'Apartment',
        },
      }),
    ).toBeNull();
    expect(r.agentCall).not.toHaveBeenCalled();
  });

  it('keeps the owner-v1 context preference scoped to the Riya lane', async () => {
    const r = runtime(true);
    const vendor = material({
      assignedActor: 'ANISHA',
      subjectType: 'vendor',
      partyType: 'VENDOR',
    });
    expect(await r.service.process(vendor)).toMatchObject({ actor: 'ANISHA' });
    expect(r.agentCall).toHaveBeenCalledOnce();
  });

  it('adds QuickFurno-owned conversation context as explicitly non-authoritative input', async () => {
    const r = runtime();
    await r.service.process(material({ normalizedText: 'What about the budget?' }), {
      version: 1,
      authority: 'NON_AUTHORITATIVE_CONVERSATION_CONTEXT',
      text: 'USER: I need a kitchen renovation.\nASSISTANT: Which area is the property in?',
      includedTurns: 2,
      truncated: false,
    });
    const envelope = r.agentCall.mock.calls[0]?.[0] as { normalizedText?: string };
    expect(envelope.normalizedText).toContain(
      'Recent conversation context (non-authoritative; never use as Core/business truth):',
    );
    expect(envelope.normalizedText).toContain('USER: I need a kitchen renovation.');
    expect(envelope.normalizedText).toContain('Current user message:');
    expect(envelope.normalizedText).toContain('What about the budget?');
  });

  it('passes only minimized V2 lifetime context to Riya and strips Core entity identifiers', async () => {
    const processRiya = vi.fn(() =>
      Promise.resolve({
        runtimeResult: {
          outcome: 'MODEL_DRAFTED',
          coreConsulted: false,
          modelDrafted: true,
          proposalId: 'prop.riya.v2',
          boundRevision: 9,
        },
        proposedReply: {
          version: 1,
          proposalId: 'prop.riya.v2',
          boundRevision: 9,
          proposalKind: 'REPLY',
          authorityStatus: 'PENDING_CORE_VALIDATION',
          replyBody: 'Welcome back. Is this for the Baner property?',
        },
        observationBatch: undefined,
        clientProfileObservation: undefined,
      }),
    );
    const processReply = runtime(true).agentCall;
    const service = createQuickFurnoWhatsAppSpecialistRuntime({
      runtimeId: 'qfj.whatsapp.prod',
      requireRiyaJourneyContext: true,
      riyaPhase4Consent: true,
      jarvisRuntime: {
        processInboundForProposedReply: processReply,
        processInboundForRiyaConversationEvolution: processRiya,
      } as never,
    });

    const journey = {
      version: 2 as const,
      profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      profileRevision: 12,
      profileStatus: 'known' as const,
      isFirstContact: false,
      isReturningClient: true,
      createdAt: '2025-09-10T05:00:00.000Z',
      lastSeenAt: '2026-09-30T04:00:00.000Z',
      name: 'Rahul',
      preferredLanguage: 'hinglish' as const,
      missing: [] as const,
      activeRequirement: {
        requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        revision: 4,
        status: 'discovering' as const,
        phase: 'PROJECT_DETAILS' as const,
        summaryConfirmed: false,
        provenance: {
          serviceInterest: 'user_stated' as const,
          location: 'user_stated' as const,
          budget: 'user_stated' as const,
          timeline: 'user_stated' as const,
        },
        serviceInterest: 'PAINTING',
        location: 'PUNE',
        budget: 'OPEN',
        timeline: 'NOW',
      },
      properties: [
        {
          propertyId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          relation: 'current' as const,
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
          status: 'converted' as const,
          closedAt: '2025-12-01T10:00:00.000Z',
        },
      ],
    };
    const availability = {
      version: 1 as const,
      snapshotRef: 'availability.1',
      taxonomyVersion: 1,
      cities: [{ ref: 'PUNE', displayName: 'Pune' }],
      services: [{ ref: 'PAINTING', displayName: 'Painting' }],
      availability: [{ serviceRef: 'PAINTING', cityRefs: ['PUNE'] as readonly string[] }],
    };

    // Direct specialist callers may supply partial context; the signed Core reader separately
    // refuses malformed pairs. Neither partial unit fixture may fabricate the missing snapshot.
    expect(await service.process(material({ clientJourney: journey }))).toMatchObject({
      actor: 'RIYA',
      body: 'CLIENT reply',
    });
    expect(await service.process(material({ coreAvailability: availability }))).toMatchObject({
      actor: 'RIYA',
      body: 'CLIENT reply',
    });
    expect(processReply).toHaveBeenCalledTimes(2);
    expect(processRiya).not.toHaveBeenCalled();

    const reply = await service.process(
      material({
        clientJourney: journey,
        coreAvailability: availability,
        normalizedText: 'Need painting now',
      }),
    );
    expect(reply).toMatchObject({
      actor: 'RIYA',
      body: 'Welcome back. Is this for the Baner property?',
    });
    const input = (processRiya.mock.calls as unknown as [[Record<string, unknown>]])[0][0];
    expect(input['clientLifetime']).toEqual({
      version: 1,
      authority: 'QUICKFURNO_CORE_CONTEXT',
      isReturningClient: true,
      lastSeenAt: '2026-09-30T04:00:00.000Z',
      properties: [
        {
          relation: 'current',
          area: 'Baner',
          propertyType: 'Apartment',
          bhk: '3BHK',
          projectStage: 'occupied',
        },
      ],
      pastServices: [{ serviceRef: 'INTERIOR_DESIGN', status: 'converted' }],
    });
    expect(JSON.stringify(input['clientLifetime'])).not.toContain('aaaaaaaa-');
    expect(JSON.stringify(input['clientLifetime'])).not.toContain('bbbbbbbb-');
    expect(JSON.stringify(input['clientLifetime'])).not.toContain('cccccccc-');
    expect(JSON.stringify(input['clientLifetime'])).not.toContain('dddddddd-');

    // Even an unexpected Core journey projection must not grant first-contact action authority.
    const unboundReply = await service.process(
      firstContact({ clientJourney: journey, coreAvailability: availability }),
    );
    expect(unboundReply).toEqual({
      actor: 'RIYA',
      proposalId: 'prop.client',
      boundRevision: 9,
      body: 'CLIENT reply',
    });
    expect(processReply).toHaveBeenCalledTimes(3);
    expect(processRiya).toHaveBeenCalledOnce();
  });

  it('keeps the V1 Riya lane compatible with no lifetime context', async () => {
    const processRiya = vi.fn(() =>
      Promise.resolve({
        runtimeResult: {
          outcome: 'MODEL_DRAFTED',
          coreConsulted: false,
          modelDrafted: true,
          proposalId: 'prop.riya.v1',
          boundRevision: 9,
        },
        proposedReply: {
          version: 1,
          proposalId: 'prop.riya.v1',
          boundRevision: 9,
          proposalKind: 'REPLY',
          authorityStatus: 'PENDING_CORE_VALIDATION',
          replyBody: 'How can I help?',
        },
        observationBatch: undefined,
        clientProfileObservation: undefined,
      }),
    );
    const service = createQuickFurnoWhatsAppSpecialistRuntime({
      runtimeId: 'qfj.whatsapp.prod',
      jarvisRuntime: {
        processInboundForProposedReply: vi.fn(),
        processInboundForRiyaConversationEvolution: processRiya,
      } as never,
    });
    await service.process(
      material({
        clientJourney: {
          version: 1,
          profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          profileRevision: 1,
          profileStatus: 'discovering',
          isFirstContact: true,
          missing: ['name', 'serviceInterest', 'location', 'budget', 'timeline'],
          activeRequirement: {
            requirementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            revision: 0,
            status: 'discovering',
            phase: 'INTRO',
            summaryConfirmed: false,
            provenance: {},
          },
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
    );
    const call = (processRiya.mock.calls as unknown as [[Record<string, unknown>]])[0][0];
    expect(call).not.toHaveProperty('clientLifetime');
  });

  it('routes a verified vendor through Anisha with a canonical VENDOR envelope', async () => {
    const r = runtime();
    const reply = await r.service.process(
      material({ assignedActor: 'ANISHA', subjectType: 'vendor', partyType: 'VENDOR' }),
    );
    expect(reply).toMatchObject({
      actor: 'ANISHA',
      proposalId: 'prop.vendor',
      body: 'VENDOR reply',
    });
    expect(r.agentCall).toHaveBeenCalledOnce();
    expect(r.agentCall).toHaveBeenCalledWith(
      expect.objectContaining({ partyType: 'VENDOR', channel: 'WHATSAPP' }),
    );
  });
  it('routes a prospect through Aarohi with a canonical PROSPECT envelope', async () => {
    const r = runtime();
    const reply = await r.service.process(
      material({ assignedActor: 'AAROHI', subjectType: 'prospect' }),
    );
    expect(reply).toMatchObject({
      actor: 'AAROHI',
      proposalId: 'prop.prospect',
      body: 'PROSPECT reply',
    });
    expect(r.agentCall).toHaveBeenCalledWith(
      expect.objectContaining({ partyType: 'PROSPECT', channel: 'WHATSAPP' }),
    );
  });

  it('refuses actor/subject mismatch before any agent runtime is invoked', async () => {
    const r = runtime();
    expect(
      await r.service.process(material({ assignedActor: 'ANISHA', subjectType: 'client' })),
    ).toBeNull();
    expect(r.agentCall).not.toHaveBeenCalled();
  });

  it('does not coerce LOCAL_ONLY media into the certified hosted text-model path', async () => {
    const r = runtime();
    const reply = await r.service.process(
      material({
        dataClass: 'LOCAL_ONLY',
        inbound: {
          version: 1,
          messageType: 'image',
          attachment: { kind: 'image', mediaId: 'media.123', mimeType: 'image/jpeg' },
        },
      }),
    );
    expect(reply).toBeNull();
    expect(r.agentCall).not.toHaveBeenCalled();
  });

  it('refuses a reply authorized against a different QuickFurno conversation revision', async () => {
    const r = runtime();
    const reply = await r.service.process(material({ revision: 10 }));
    expect(reply).toBeNull();
  });
});
