import { readFileSync } from 'node:fs';

import { createJarvisRuntime } from '@qf-jarvis/jarvis-runtime';
import {
  clearControlState,
  scriptedAuthoritativeState,
  syntheticInboundEnvelope,
  syntheticPromptDefinition,
  syntheticRuntimeConfig,
} from '@qf-jarvis/jarvis-runtime/testing';
import { JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT } from '@qf-jarvis/jarvis-v1-production-profile';
import type { HybridKnowledgeSearchRequest } from '@qf-jarvis/knowledge-index';
import { scriptedGatewayInvoker, structuredReply } from '@qf-jarvis/model-reply-adapter/testing';
import { createPromptRegistry } from '@qf-jarvis/prompt-registry';
import { describe, expect, it, vi } from 'vitest';

import { RIYA_OWNER_KNOWLEDGE_V1_REVISION } from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import type { QuickFurnoWhatsAppTurnMaterialV2 } from '../quickfurno-whatsapp/contracts.js';
import { selectQuickFurnoReferenceKnowledgePolicies } from '../quickfurno-whatsapp/reference-knowledge-policy.js';
import { createQuickFurnoWhatsAppSpecialistRuntime } from '../quickfurno-whatsapp/specialist-runtime.js';
import { createRiyaHybridWorkerPatch } from '../riya-release/worker-config.js';

const corpus: unknown = JSON.parse(
  readFileSync(
    new URL('../../../../docs/operations/riya-owner-knowledge-v1.json', import.meta.url),
    'utf8',
  ),
);
const patch = createRiyaHybridWorkerPatch('a'.repeat(40), corpus);
const conversationId = '22222222-2222-4222-8222-222222222222';
const vendorId = '44444444-4444-4444-8444-444444444444';
const timestamp = '2026-12-08T08:30:00.000Z';

function fixture(
  actor: 'RIYA' | 'ANISHA',
  revision = RIYA_OWNER_KNOWLEDGE_V1_REVISION as string,
  reason: 'hybrid-no-candidates' | 'hybrid-governance-refused' = 'hybrid-no-candidates',
  paused = false,
) {
  const partyType = actor === 'RIYA' ? ('CLIENT' as const) : ('VENDOR' as const);
  const state = clearControlState({
    tenantId: 'quickfurno',
    conversationId,
    revision: 9,
    partyType,
    subjectRef: vendorId,
    observedAt: timestamp,
    aiPaused: paused,
  });
  const prompts = {
    CLIENT: syntheticPromptDefinition('reply.client', 'CLIENT'),
    VENDOR: JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT.ANISHA,
    PROSPECT: JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT.AAROHI,
  };
  const inner = scriptedGatewayInvoker(
    structuredReply({ replyBody: 'Synthetic generic vendor reply.', citations: [] }),
  );
  const invoke = vi.fn((request: Parameters<typeof inner.invoke>[0]) => inner.invoke(request));
  const retrieve = vi.fn((_request: HybridKnowledgeSearchRequest) =>
    Promise.resolve({ ok: false as const, reason }),
  );
  const {
    promptFamily: _family,
    promptVersion: _version,
    evaluationRef: _evaluation,
    evaluationPromptDigest: _digest,
    coreTransport: _transport,
    ...base
  } = syntheticRuntimeConfig({
    authoritativeState: scriptedAuthoritativeState(state),
    clock: () => timestamp,
    gatewayInvoker: { invoke },
  });
  const runtime = createJarvisRuntime({
    ...base,
    promptRegistry: createPromptRegistry(Object.values(prompts)),
    promptBindings: {
      CLIENT: {
        promptFamily: prompts.CLIENT.promptId,
        promptVersion: prompts.CLIENT.promptVersion,
        evaluationRef: 'eval.reference.riya',
        evaluationPromptDigest: prompts.CLIENT.contentDigest,
      },
      VENDOR: {
        promptFamily: prompts.VENDOR.promptId,
        promptVersion: prompts.VENDOR.promptVersion,
        evaluationRef: 'eval.reference.anisha',
        evaluationPromptDigest: prompts.VENDOR.contentDigest,
      },
      PROSPECT: {
        promptFamily: prompts.PROSPECT.promptId,
        promptVersion: prompts.PROSPECT.promptVersion,
        evaluationRef: 'eval.reference.aarohi',
        evaluationPromptDigest: prompts.PROSPECT.contentDigest,
      },
    },
    agentHybridKnowledge: {
      knowledgeRevision: revision,
      retrieval: { knowledgeRevision: revision, retrieve },
      agents: selectQuickFurnoReferenceKnowledgePolicies(revision, patch.knowledge.agents),
    },
  });
  const envelope = syntheticInboundEnvelope({
    tenantId: 'quickfurno',
    conversationId,
    partyType,
    subjectRef: vendorId,
    receivedAt: timestamp,
    normalizedText: 'Mera package status kya hai?',
  });
  return { runtime, invoke, retrieve, envelope };
}

function vendorTurn(): QuickFurnoWhatsAppTurnMaterialV2 {
  return {
    protocol: 'qfj.whatsapp.turn-material',
    version: 2,
    requestId: '11111111-1111-4111-8111-111111111111',
    tenantId: 'quickfurno',
    conversationId,
    revision: 9,
    assignedActor: 'ANISHA',
    subjectType: 'vendor',
    partyType: 'VENDOR',
    conversationState: 'OPEN',
    jarvisAllowed: true,
    dataClass: 'HOSTED_ALLOWED',
    humanTakeover: false,
    aiPaused: false,
    cancelled: false,
    subjectStatus: 'clear',
    subjectRef: vendorId,
    observedAt: timestamp,
    inboundMessageId: '33333333-3333-4333-8333-333333333333',
    receivedAt: timestamp,
    normalizedText: 'Mera package status kya hai?',
    inbound: { version: 1, messageType: 'text', normalizedText: 'Mera package status kya hai?' },
  };
}

describe('owner-v1 reference policy in the real runtime composition', () => {
  it('selects only RIYA reference retrieval without changing configured policies or enabled lanes', () => {
    const selected = selectQuickFurnoReferenceKnowledgePolicies(
      RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      patch.knowledge.agents,
    );
    expect(Object.keys(selected)).toEqual(['RIYA']);
    expect(selected.RIYA).toBe(patch.knowledge.agents.RIYA);
    expect(Object.keys(patch.knowledge.agents)).toEqual(['RIYA', 'ANISHA', 'AAROHI']);
    expect(patch.agentLanes).toEqual(['RIYA', 'ANISHA']);
    expect(Object.isFrozen(selected)).toBe(true);
    expect(() =>
      selectQuickFurnoReferenceKnowledgePolicies(RIYA_OWNER_KNOWLEDGE_V1_REVISION, {
        ANISHA: patch.knowledge.agents.ANISHA,
      }),
    ).toThrow('riya-owner-reference-policy-required');
  });

  it('keeps every configured reference policy for other exact revisions', () => {
    for (const revision of [
      'knowledge.other.v1',
      RIYA_OWNER_KNOWLEDGE_V1_REVISION + '.successor',
    ]) {
      expect(selectQuickFurnoReferenceKnowledgePolicies(revision, patch.knowledge.agents)).toBe(
        patch.knowledge.agents,
      );
    }
  });

  it('preserves Anisha generic reply with zero reference retrieval and zero CLIENT corpus exposure', async () => {
    const f = fixture('ANISHA');
    const result = await f.runtime.processInboundForProposedReply(f.envelope);
    expect(result.proposedReply?.replyBody).toBe('Synthetic generic vendor reply.');
    expect(result.runtimeResult.modelDrafted).toBe(true);
    expect(f.invoke).toHaveBeenCalledOnce();
    expect(f.retrieve).not.toHaveBeenCalled();
    const request = f.invoke.mock.calls[0]?.[0];
    expect(request?.agentScope).toBe('VENDOR');
    expect(request?.messages.find((message) => message.role === 'user')?.content).toBe(
      'Mera package status kya hai?',
    );
    expect(JSON.stringify(request)).not.toContain('riya.quickfurno.v1.');
    expect(JSON.stringify(request)).not.toContain('groundedKnowledge');
  });

  it('still forwards bounded authoritative Core vendor facts through the specialist and real generic runtime', async () => {
    const f = fixture('ANISHA');
    const readForTurn = vi.fn(() =>
      Promise.resolve({
        kind: 'vendor_profile' as const,
        vendorId,
        packageReadinessBand: 'LOW_CREDITS' as const,
        packageExpiryBand: 'DUE_7D' as const,
        vendorStatus: 'approved',
        locationVerificationStatus: 'verified',
        isActive: true,
        activeLeadCount: 2,
        pendingBadLeadReportCount: 0,
        unreadNotificationCount: 3,
      }),
    );
    const specialist = createQuickFurnoWhatsAppSpecialistRuntime({
      runtimeId: 'riya-owner-reference-policy.test',
      jarvisRuntime: f.runtime,
      anishaCoreContextReader: { readForTurn },
    });
    expect(await specialist.process(vendorTurn())).toMatchObject({
      actor: 'ANISHA',
      boundRevision: 9,
      body: 'Synthetic generic vendor reply.',
    });
    expect(readForTurn).toHaveBeenCalledOnce();
    expect(f.retrieve).not.toHaveBeenCalled();
    expect(f.invoke).toHaveBeenCalledOnce();
    const input = f.invoke.mock.calls[0]?.[0].messages.find(
      (message) => message.role === 'user',
    )?.content;
    expect(input).toContain('Current Core vendor facts');
    expect(input).toContain('LOW_CREDITS');
    expect(input).toContain('Core-reported active lead count: 2');
  });

  it('retains Core authority gates when Anisha reference retrieval is absent', async () => {
    const f = fixture('ANISHA', RIYA_OWNER_KNOWLEDGE_V1_REVISION, 'hybrid-no-candidates', true);
    const result = await f.runtime.processInboundForProposedReply(f.envelope);
    expect(result.proposedReply).toBeUndefined();
    expect(f.invoke).not.toHaveBeenCalled();
    expect(f.retrieve).not.toHaveBeenCalled();
  });

  it.each(['hybrid-no-candidates', 'hybrid-governance-refused'] as const)(
    'keeps Riya %s fail-closed without a generic fallback',
    async (reason) => {
      const f = fixture('RIYA', RIYA_OWNER_KNOWLEDGE_V1_REVISION, reason);
      const result = await f.runtime.processInboundForProposedReply(f.envelope);
      expect(result.proposedReply).toBeUndefined();
      expect(f.retrieve).toHaveBeenCalledOnce();
      expect(f.retrieve.mock.calls[0]?.[0]).toMatchObject({
        agentScope: 'CLIENT',
        purpose: 'CLIENT_RESPONSE',
        topicFilters: patch.knowledge.agents.RIYA.topicFilters,
      });
      expect(f.invoke).not.toHaveBeenCalled();
    },
  );

  it('does not swallow Anisha retrieval refusals for another configured knowledge revision', async () => {
    const f = fixture('ANISHA', 'knowledge.other.v1');
    const result = await f.runtime.processInboundForProposedReply(f.envelope);
    expect(result.proposedReply).toBeUndefined();
    expect(f.retrieve).toHaveBeenCalledOnce();
    expect(f.retrieve.mock.calls[0]?.[0]).toMatchObject({
      agentScope: 'VENDOR',
      purpose: 'VENDOR_RESPONSE',
    });
    expect(f.invoke).not.toHaveBeenCalled();
  });
});
