import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { createJarvisRuntime, type ConversationControlState } from '@qf-jarvis/jarvis-runtime';
import {
  clearControlState,
  scriptedAuthoritativeState,
  syntheticRuntimeConfig,
} from '@qf-jarvis/jarvis-runtime/testing';
import {
  JARVIS_V1_PRODUCTION_CAPABILITY_PROFILE_REF,
  JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT,
} from '@qf-jarvis/jarvis-v1-production-profile';
import { createOpenAIV1Binding } from '@qf-jarvis/jarvis-v1-provider-certification-live/openai-v1';
import type { HybridKnowledgeHit, HybridKnowledgeSearchRequest } from '@qf-jarvis/knowledge-index';
import type { ModelGatewayInvoker } from '@qf-jarvis/model-reply-adapter';
import {
  rawStructuredGatewayInvoker,
  structuredReply,
} from '@qf-jarvis/model-reply-adapter/testing';
import { createPromptRegistry } from '@qf-jarvis/prompt-registry';
import { createRiyaConversationContinuityState } from '@qf-jarvis/riya-conversation-continuity';
import { evolveRiyaConversation } from '@qf-jarvis/riya-conversation-evolution';
import {
  RIYA_CLIENT_SALES_EVOLUTION_PROMPT_V1,
  RIYA_PRODUCTION_PROMPTS,
} from '@qf-jarvis/riya-prompts';
import { describe, expect, it, vi } from 'vitest';

import {
  createRiyaOwnerKnowledgeV1,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import {
  QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN,
  QFJ_WHATSAPP_REPLY_PATH,
  QFJ_WHATSAPP_REPLY_SIGNING_DOMAIN,
  QFJ_WHATSAPP_TURN_MATERIAL_PATH,
  QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN,
  type QuickFurnoClientJourneySnapshotV1,
  type QuickFurnoClientJourneySnapshotV2,
  type QuickFurnoClientMatchDecisionV1,
  type QuickFurnoWhatsAppTurnMaterialV2,
} from '../quickfurno-whatsapp/contracts.js';
import {
  createQuickFurnoWhatsAppMaterialReader,
  createQuickFurnoWhatsAppReplyWriter,
  type QuickFurnoWhatsAppHttpPost,
} from '../quickfurno-whatsapp/quickfurno-http.js';
import type { QuickFurnoWhatsAppCompletedNoReplyObservation } from '../quickfurno-whatsapp/no-reply-diagnostics.js';
import { selectQuickFurnoReferenceKnowledgePolicies } from '../quickfurno-whatsapp/reference-knowledge-policy.js';
import { createQuickFurnoWhatsAppSpecialistRuntime } from '../quickfurno-whatsapp/specialist-runtime.js';
import {
  createQuickFurnoWhatsAppTurnProcessor,
  type QuickFurnoWhatsAppTurnQueue,
} from '../quickfurno-whatsapp/turn-processor.js';
import { createRiyaHybridWorkerPatch } from '../riya-release/worker-config.js';

const now = '2026-12-08T08:30:00.000Z';
const conversationId = '22222222-2222-4222-8222-222222222222';
const inboundMessageId = '33333333-3333-4333-8333-333333333333';
const subjectRef = '44444444-4444-4444-8444-444444444444';
const profileId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const requirementId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const materialRequestId = '55555555-5555-4555-8555-555555555555';
const replyRequestId = '66666666-6666-4666-8666-666666666666';
const revision = 9;
const question = 'What is QuickFurno? Do you manufacture kitchens?';
const keyPair = generateKeyPairSync('ed25519');
const keyId = 'synthetic-riya-hybrid-regression';
const privateKeyPem = keyPair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const corpus: unknown = JSON.parse(
  readFileSync(
    new URL('../../../../docs/operations/riya-owner-knowledge-v1.json', import.meta.url),
    'utf8',
  ),
);
const workerPatch = createRiyaHybridWorkerPatch('a'.repeat(40), corpus);
const about = createRiyaOwnerKnowledgeV1(now, corpus).find(
  (record) => record.knowledgeId === 'riya.quickfurno.v1.about',
);
if (about?.payload.kind !== 'TEXT') {
  throw new Error('accepted-owner-about-record-missing');
}
const aboutContent = about.payload.text;
const hit: HybridKnowledgeHit = {
  chunkId: about.knowledgeId,
  parentKnowledgeId: about.knowledgeId,
  parentVersion: about.version,
  topic: about.topic,
  content: aboutContent,
  contentFormat: 'PLAIN_TEXT',
  headingPath: [],
  citation: {
    knowledgeId: about.knowledgeId,
    version: about.version,
    sourceRef: about.sourceRef,
    sourceRevision: about.sourceRevision,
    authorityTier: about.authorityTier,
    effectiveFrom: now,
    expiresAt: undefined,
    contentDigest: createHash('sha256').update(aboutContent).digest('hex'),
  },
  fusedScore: 0.02,
  rerankScore: 0.9,
};
const availability: NonNullable<QuickFurnoWhatsAppTurnMaterialV2['coreAvailability']> = {
  version: 1,
  snapshotRef: 'synthetic.core.availability',
  taxonomyVersion: 1,
  cities: [],
  services: [],
  availability: [],
};

function journeyV1(): QuickFurnoClientJourneySnapshotV1 {
  return {
    version: 1,
    profileId,
    profileRevision: 0,
    profileStatus: 'discovering',
    isFirstContact: false,
    missing: ['name', 'serviceInterest', 'location'],
    activeRequirement: {
      requirementId,
      revision: 0,
      status: 'discovering',
      phase: 'INTRO',
      summaryConfirmed: false,
      provenance: {},
    },
  };
}

function journeyV2(): QuickFurnoClientJourneySnapshotV2 {
  return {
    ...journeyV1(),
    version: 2,
    isReturningClient: false,
    createdAt: now,
    lastSeenAt: now,
    properties: [],
    pastRequirements: [],
  };
}

function matchDecision(): QuickFurnoClientMatchDecisionV1 {
  return {
    version: 1,
    state: 'REQUIREMENT_INCOMPLETE',
    requirementId,
    requirementRevision: 0,
    assignmentCount: 0,
    missingFields: [
      'name',
      'serviceInterest',
      'location',
      'area',
      'propertyType',
      'budget',
      'timeline',
    ],
    reasonCode: 'requirement-incomplete',
    coreReady: false,
    executionAuthorized: false,
  };
}

const continuity = createRiyaConversationContinuityState({
  version: 1,
  tenantId: 'quickfurno',
  conversationId,
  continuityRevision: 0,
  phase: 'INTRO',
  discovery: {
    completeness: 'MORE_DISCOVERY_REQUIRED',
    missingFields: ['serviceInterest', 'location', 'budget', 'timeline'],
  },
  fieldProvenance: {},
  summaryConfirmed: false,
});
const emptyEvolution = evolveRiyaConversation({
  current: continuity,
  batch: { version: 1, observations: [], skipProjectDetails: false },
});

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('expected-test-object');
  }
  return Object.fromEntries(Object.entries(value));
}

function signedRequest(
  body: string,
  headers: Readonly<Record<string, string>>,
  path: string,
  domain: string,
): Record<string, unknown> {
  const request = object(JSON.parse(body));
  expect(headers['x-qfj-key-id']).toBe(keyId);
  const canonical = [
    domain,
    'POST',
    path,
    'qf-jarvis',
    'quickfurno-core',
    request['requestId'],
    request['issuedAt'],
    keyId,
    createHash('sha256').update(Buffer.from(body, 'utf8')).digest('base64url'),
  ].join('\n');
  expect(
    verify(
      null,
      Buffer.from(canonical, 'utf8'),
      keyPair.publicKey,
      Buffer.from(headers['x-qfj-signature'] ?? '', 'base64url'),
    ),
  ).toBe(true);
  return request;
}

type ContextCase = 'absent' | 'v1' | 'v2-without-match' | 'v2-with-match';
interface FixtureOptions {
  readonly tier?: 'LUNA' | 'SOL';
  readonly refuseKnowledge?: boolean;
  readonly malformedModel?: boolean;
  readonly failCallback?: boolean;
  readonly failAuthorityRead?: boolean;
  readonly material?: Partial<QuickFurnoWhatsAppTurnMaterialV2>;
  readonly authority?: Partial<ConversationControlState>;
}

function fixture(context: ContextCase, options: FixtureOptions = {}) {
  const material: QuickFurnoWhatsAppTurnMaterialV2 = {
    protocol: 'qfj.whatsapp.turn-material',
    version: 2,
    requestId: materialRequestId,
    tenantId: 'quickfurno',
    conversationId,
    revision,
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
    subjectRef,
    observedAt: now,
    inboundMessageId,
    receivedAt: now,
    inbound: { version: 1, messageType: 'text', normalizedText: question },
    normalizedText: question,
    ...(context === 'absent'
      ? {}
      : {
          clientJourney: context === 'v1' ? journeyV1() : journeyV2(),
          coreAvailability: availability,
        }),
    ...(context === 'v2-with-match' ? { clientMatchDecision: matchDecision() } : {}),
    ...options.material,
  };
  const reply = structuredReply({
    replyBody: aboutContent,
    citations: [{ knowledgeId: hit.chunkId, version: hit.citation.version }],
  });
  const modelOutput =
    context === 'absent'
      ? reply
      : {
          reply,
          evolution: {
            observations: { sets: [], clears: [] },
            skipProjectDetails: 'KEEP',
            questionPhase: emptyEvolution.questionPlan.phase,
            questionFields: [...emptyEvolution.questionPlan.questionFields],
          },
          profile: { name: null, provenance: null },
        };
  const fakeProvider = rawStructuredGatewayInvoker(options.malformedModel ? {} : modelOutput);
  const invoke = vi.fn((request: Parameters<ModelGatewayInvoker['invoke']>[0]) =>
    fakeProvider.invoke(request),
  );
  const retrieve = vi.fn((_request: HybridKnowledgeSearchRequest) =>
    Promise.resolve(
      options.refuseKnowledge
        ? { ok: false as const, reason: 'hybrid-governance-refused' as const }
        : { ok: true as const, reason: 'hybrid-served' as const, hits: [hit] },
    ),
  );
  const evaluation = createOpenAIV1Binding(
    options.tier ?? 'LUNA',
    'RIYA',
    RIYA_OWNER_KNOWLEDGE_V1_REVISION,
  );
  const promptBinding = {
    promptFamily: evaluation.promptFamily,
    promptVersion: evaluation.promptVersion,
    evaluationRef: 'synthetic.riya.runtime.evaluation',
    evaluationPromptDigest: evaluation.promptDigest,
  };
  const authority = scriptedAuthoritativeState(
    clearControlState({
      tenantId: 'quickfurno',
      conversationId,
      revision,
      partyType: 'CLIENT',
      subjectRef,
      observedAt: now,
      ...options.authority,
    }),
  );
  const readAuthority = vi.fn((key: Parameters<typeof authority.read>[0]) =>
    options.failAuthorityRead
      ? Promise.reject(new Error('synthetic-authority-read-failed'))
      : authority.read(key),
  );
  const {
    promptFamily: _family,
    promptVersion: _version,
    evaluationRef: _evaluationRef,
    evaluationPromptDigest: _digest,
    coreTransport: _coreTransport,
    ...base
  } = syntheticRuntimeConfig({
    authoritativeState: { read: readAuthority },
    clock: () => now,
    gatewayInvoker: { invoke },
  });
  const runtime = createJarvisRuntime({
    ...base,
    release: evaluation.release,
    capabilityProfileRef: JARVIS_V1_PRODUCTION_CAPABILITY_PROFILE_REF,
    taskClass: RIYA_CLIENT_SALES_EVOLUTION_PROMPT_V1.taskClass,
    promptRegistry: createPromptRegistry([
      ...RIYA_PRODUCTION_PROMPTS,
      JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT.ANISHA,
      JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT.AAROHI,
    ]),
    promptBindings: { CLIENT: promptBinding },
    riyaConversationEvolutionPromptBinding: promptBinding,
    riyaGroundedConversationEvolutionPromptBinding: promptBinding,
    riyaGroundedReplyPromptBinding: promptBinding,
    requireEvaluationRef: true,
    agentHybridKnowledge: {
      knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      retrieval: { knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION, retrieve },
      agents: selectQuickFurnoReferenceKnowledgePolicies(
        RIYA_OWNER_KNOWLEDGE_V1_REVISION,
        workerPatch.knowledge.agents,
      ),
    },
  });
  const processReply = vi.fn(runtime.processInboundForProposedReply.bind(runtime));
  const processEvolution = vi.fn(runtime.processInboundForRiyaConversationEvolution.bind(runtime));
  const specialistRuntime = createQuickFurnoWhatsAppSpecialistRuntime({
    runtimeId: 'synthetic.riya.hybrid.regression',
    jarvisRuntime: {
      ...runtime,
      processInboundForProposedReply: processReply,
      processInboundForRiyaConversationEvolution: processEvolution,
    },
    // Both production owner-v1 flags must be present: either one alone missed the original silence.
    requireRiyaJourneyContext: true,
    riyaPhase4Consent: true,
  });
  const callbacks: Record<string, unknown>[] = [];
  const httpPost: QuickFurnoWhatsAppHttpPost = (url, init) => {
    const path = new URL(url).pathname;
    if (path === QFJ_WHATSAPP_TURN_MATERIAL_PATH) {
      const request = signedRequest(
        init.body,
        init.headers,
        path,
        QFJ_WHATSAPP_TURN_MATERIAL_SIGNING_DOMAIN,
      );
      expect(request).toMatchObject({
        requestId: materialRequestId,
        tenantId: 'quickfurno',
        conversationId,
        inboundMessageId,
        expectedRevision: revision,
      });
      return Promise.resolve({
        status: 200,
        text: () => Promise.resolve(JSON.stringify(material)),
      });
    }
    if (path !== QFJ_WHATSAPP_REPLY_PATH) throw new Error('unexpected-synthetic-endpoint');
    const unsigned = object(JSON.parse(init.body));
    const request = signedRequest(
      init.body,
      init.headers,
      path,
      unsigned['version'] === 4
        ? QFJ_WHATSAPP_REPLY_JOURNEY_SIGNING_DOMAIN
        : QFJ_WHATSAPP_REPLY_SIGNING_DOMAIN,
    );
    callbacks.push(request);
    if (options.failCallback) throw new Error('synthetic-callback-response-lost');
    return Promise.resolve({
      status: 202,
      text: () =>
        Promise.resolve(
          JSON.stringify({
            protocol: 'qfj.whatsapp.reply',
            version: request['version'],
            requestId: request['requestId'],
            status: 'queued',
            ...(request['version'] === 4
              ? { clientJourney: { profileRevision: 1, requirementRevision: 1 } }
              : {}),
          }),
        ),
    });
  };
  const requestIds = [materialRequestId, replyRequestId];
  const httpConfig = {
    baseUrl: 'http://127.0.0.1/',
    keyId,
    privateKeyPem,
    clock: () => now,
    requestId: () => {
      const value = requestIds.shift();
      if (value === undefined) throw new Error('synthetic-request-budget-exhausted');
      return value;
    },
    httpPost,
  };
  let claimed = false;
  const complete = vi.fn((_id: string) => Promise.resolve());
  const fail = vi.fn((_id: string) => Promise.resolve());
  const release = vi.fn((_id: string) => Promise.resolve());
  const queue: QuickFurnoWhatsAppTurnQueue = {
    claimNext: () => {
      if (claimed) return Promise.resolve(null);
      claimed = true;
      return Promise.resolve({
        conversationId,
        conversationRevision: revision,
        inboundMessageId,
        assignedActor: 'RIYA' as const,
        subjectType: 'client' as const,
      });
    },
    complete,
    fail,
    release,
  };
  const onCompletedNoReply = vi.fn(
    (_observation: QuickFurnoWhatsAppCompletedNoReplyObservation): void => undefined,
  );
  const processor = createQuickFurnoWhatsAppTurnProcessor({
    queue,
    onCompletedNoReply,
    materialReader: createQuickFurnoWhatsAppMaterialReader(httpConfig),
    specialistRuntime,
    replyWriter: createQuickFurnoWhatsAppReplyWriter(httpConfig),
  });
  return {
    processor,
    retrieve,
    invoke,
    processReply,
    processEvolution,
    callbacks,
    readAuthority,
    onCompletedNoReply,
    complete,
    fail,
    release,
  };
}

describe('owner-v1 Riya runtime HYBRID replies through signed Core boundaries', () => {
  for (const tier of ['LUNA', 'SOL'] as const) {
    for (const context of ['absent', 'v1', 'v2-without-match', 'v2-with-match'] as const) {
      it(tier + ' answers the owner about FAQ with ' + context + ' context', async () => {
        const f = fixture(context, { tier });
        expect(await f.processor.processOne()).toBe('completed-queued');
        expect(await f.processor.processOne()).toBe('idle');
        expect(f.retrieve).toHaveBeenCalledOnce();
        expect(f.retrieve).toHaveBeenCalledWith(
          expect.objectContaining({
            tenantId: 'quickfurno',
            queryText: question,
            agentScope: 'CLIENT',
            purpose: 'CLIENT_RESPONSE',
          }),
        );
        expect(f.invoke).toHaveBeenCalledOnce();
        const request = f.invoke.mock.calls[0]?.[0];
        if (request === undefined) throw new Error('model-call-missing');
        const userContent = request.messages.find((message) => message.role === 'user')?.content;
        if (userContent === undefined) throw new Error('model-user-message-missing');
        const input = object(JSON.parse(userContent));
        expect(input['message']).toBe(question);
        expect(input['groundedKnowledge']).toEqual({
          version: 1,
          records: [
            {
              knowledgeId: hit.chunkId,
              version: hit.citation.version,
              topic: hit.topic,
              contentFormat: 'PLAIN_TEXT',
              content: aboutContent,
            },
          ],
        });
        for (const forbidden of [
          'approvedBy',
          'permissions',
          'sourceRef',
          'authorityTier',
          subjectRef,
          profileId,
          requirementId,
        ]) {
          expect(userContent).not.toContain(forbidden);
        }
        expect(f.callbacks).toHaveLength(1);
        const callback = f.callbacks[0];
        expect(callback).toMatchObject({
          actor: 'RIYA',
          expectedRevision: revision,
          experience: { body: aboutContent },
        });
        if (context === 'absent') {
          expect(f.processReply).toHaveBeenCalledOnce();
          expect(f.processEvolution).not.toHaveBeenCalled();
          expect(Object.keys(input).sort()).toEqual(['groundedKnowledge', 'message']);
          expect(callback).toMatchObject({ version: 2 });
          expect(callback).not.toHaveProperty('clientJourneyProposal');
        } else {
          expect(f.processReply).not.toHaveBeenCalled();
          expect(f.processEvolution).toHaveBeenCalledOnce();
          expect(input).toMatchObject({
            phase: 'INTRO',
            known: {},
            summaryConfirmed: false,
            clientProfile: { version: 1, isFirstContact: false },
          });
          expect(input['known']).toEqual({});
          expect(input['clientProfile']).not.toHaveProperty('name');
          if (context === 'v1') {
            expect(input).not.toHaveProperty('clientLifetime');
          } else {
            expect(input['clientLifetime']).toEqual({
              version: 1,
              authority: 'QUICKFURNO_CORE_CONTEXT',
              isReturningClient: false,
              lastSeenAt: now,
              properties: [],
              pastServices: [],
            });
          }
          expect(callback).toMatchObject({
            version: 4,
            clientJourneyProposal: {
              profileId,
              profileRevision: 0,
              requirementId,
              requirementRevision: 0,
              nextPhase: emptyEvolution.state.phase,
              summaryConfirmed: false,
              sets: [],
              clears: [],
            },
          });
          expect(object(callback)['clientJourneyProposal']).not.toHaveProperty('name');
        }
        expect(f.complete).toHaveBeenCalledExactlyOnceWith(inboundMessageId);
        expect(f.onCompletedNoReply).not.toHaveBeenCalled();
        expect(f.fail).not.toHaveBeenCalled();
        expect(f.release).not.toHaveBeenCalled();
      });
    }
  }

  for (const context of ['absent', 'v2-with-match'] as const) {
    it(
      context + ' refuses governed retrieval without any provider or ungrounded retry',
      async () => {
        const f = fixture(context, { refuseKnowledge: true });
        expect(await f.processor.processOne()).toBe('completed-no-reply');
        expect(f.retrieve).toHaveBeenCalledOnce();
        expect(f.invoke).not.toHaveBeenCalled();
        expect(f.callbacks).toHaveLength(0);
        expect(f.processReply).toHaveBeenCalledTimes(context === 'absent' ? 1 : 0);
        expect(f.processEvolution).toHaveBeenCalledTimes(context === 'absent' ? 0 : 1);
        expect(f.complete).toHaveBeenCalledOnce();
        expect(f.onCompletedNoReply).toHaveBeenCalledExactlyOnceWith({
          actor: 'RIYA',
          reasonCode: 'RUNTIME_NO_PROPOSAL',
          runtimeOutcome: 'REFUSED',
          refusalReason: 'orchestration-knowledge-refused',
        });
      },
    );

    it(context + ' does not retry after an invalid provider result', async () => {
      const f = fixture(context, { malformedModel: true });
      expect(await f.processor.processOne()).toBe('completed-no-reply');
      expect(f.retrieve).toHaveBeenCalledOnce();
      expect(f.invoke).toHaveBeenCalledOnce();
      expect(f.callbacks).toHaveLength(0);
      expect(f.processReply).toHaveBeenCalledTimes(context === 'absent' ? 1 : 0);
      expect(f.processEvolution).toHaveBeenCalledTimes(context === 'absent' ? 0 : 1);
      expect(f.release).not.toHaveBeenCalled();
    });

    it(
      context + ' preserves an authoritative AI pause with zero retrieval or model calls',
      async () => {
        const f = fixture(context, { authority: { aiPaused: true } });
        expect(await f.processor.processOne()).toBe('completed-no-reply');
        expect(f.retrieve).not.toHaveBeenCalled();
        expect(f.invoke).not.toHaveBeenCalled();
        expect(f.callbacks).toHaveLength(0);
        expect(f.onCompletedNoReply).toHaveBeenCalledExactlyOnceWith({
          actor: 'RIYA',
          reasonCode: 'RUNTIME_NO_PROPOSAL',
          runtimeOutcome: 'REFUSED',
          refusalReason: 'orchestration-ai-paused',
        });
      },
    );
  }

  it('reports a failed fresh authority read as a refused no-proposal without retrieval or retry', async () => {
    const f = fixture('v2-with-match', { failAuthorityRead: true });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(await f.processor.processOne()).toBe('idle');
    expect(f.readAuthority).toHaveBeenCalledOnce();
    expect(f.retrieve).not.toHaveBeenCalled();
    expect(f.invoke).not.toHaveBeenCalled();
    expect(f.processReply).not.toHaveBeenCalled();
    expect(f.processEvolution).toHaveBeenCalledOnce();
    expect(f.callbacks).toHaveLength(0);
    expect(f.onCompletedNoReply).toHaveBeenCalledExactlyOnceWith({
      actor: 'RIYA',
      reasonCode: 'RUNTIME_NO_PROPOSAL',
      runtimeOutcome: 'REFUSED',
      refusalReason: 'orchestration-invariant',
    });
    expect(f.complete).toHaveBeenCalledExactlyOnceWith(inboundMessageId);
    expect(f.onCompletedNoReply.mock.invocationCallOrder[0]).toBeGreaterThan(
      f.complete.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(f.fail).not.toHaveBeenCalled();
    expect(f.release).not.toHaveBeenCalled();
  });

  it('does not repeat retrieval, generation or submission after an uncertain signed callback', async () => {
    const f = fixture('v2-with-match', { failCallback: true });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(await f.processor.processOne()).toBe('idle');
    expect(f.retrieve).toHaveBeenCalledOnce();
    expect(f.invoke).toHaveBeenCalledOnce();
    expect(f.callbacks).toHaveLength(1);
    expect(f.processReply).not.toHaveBeenCalled();
    expect(f.processEvolution).toHaveBeenCalledOnce();
    expect(f.fail).toHaveBeenCalledExactlyOnceWith(inboundMessageId);
    expect(f.complete).not.toHaveBeenCalled();
    expect(f.release).not.toHaveBeenCalled();
  });

  it('keeps signed material validation strict for a partial snapshot pair', async () => {
    const f = fixture('absent', { material: { clientJourney: journeyV2() } });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(f.retrieve).not.toHaveBeenCalled();
    expect(f.invoke).not.toHaveBeenCalled();
    expect(f.processReply).not.toHaveBeenCalled();
    expect(f.processEvolution).not.toHaveBeenCalled();
  });

  it('keeps signed material validation strict for a stale match decision', async () => {
    const f = fixture('v2-with-match', {
      material: { clientMatchDecision: { ...matchDecision(), requirementRevision: 1 } },
    });
    expect(await f.processor.processOne()).toBe('failed-indeterminate');
    expect(f.retrieve).not.toHaveBeenCalled();
    expect(f.invoke).not.toHaveBeenCalled();
  });

  it('does not turn explicit consent without snapshots into an ordinary FAQ fallback', async () => {
    const text = 'Yes, I agree';
    const f = fixture('absent', {
      material: {
        normalizedText: text,
        inbound: { version: 1, messageType: 'text', normalizedText: text },
      },
    });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(f.retrieve).not.toHaveBeenCalled();
    expect(f.invoke).not.toHaveBeenCalled();
    expect(f.callbacks).toHaveLength(0);
  });

  for (const phase of ['SUMMARY', 'CONTACT', 'CONSENT', 'COMPLETE'] as const) {
    it(
      'retains strict ' + phase + ' authority when optional match context is missing',
      async () => {
        const base = journeyV2();
        const text = phase === 'SUMMARY' ? 'Yes' : question;
        const f = fixture('v2-without-match', {
          material: {
            clientJourney: {
              ...base,
              activeRequirement: { ...base.activeRequirement, phase },
            },
            normalizedText: text,
            inbound: { version: 1, messageType: 'text', normalizedText: text },
          },
        });
        expect(await f.processor.processOne()).toBe('completed-no-reply');
        expect(f.retrieve).not.toHaveBeenCalled();
        expect(f.invoke).not.toHaveBeenCalled();
        expect(f.callbacks).toHaveLength(0);
      },
    );
  }

  it('does not draft an FAQ around Core-owned READY matching', async () => {
    const f = fixture('v2-with-match', {
      material: {
        clientMatchDecision: {
          ...matchDecision(),
          state: 'READY',
          coreReady: true,
          leadId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          missingFields: [],
        },
      },
    });
    expect(await f.processor.processOne()).toBe('completed-no-reply');
    expect(f.retrieve).not.toHaveBeenCalled();
    expect(f.invoke).not.toHaveBeenCalled();
    expect(f.callbacks).toHaveLength(0);
  });
});
