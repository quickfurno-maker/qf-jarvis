import { describe, expect, it, vi } from 'vitest';

import type { QuickFurnoWhatsAppTurnMaterialV2 } from '../quickfurno-whatsapp/contracts.js';
import { createAdaptiveQuickFurnoWhatsAppSpecialistRuntime } from '../quickfurno-whatsapp/adaptive-specialist-runtime.js';
import { reportSpecialistNoReply } from '../quickfurno-whatsapp/no-reply-diagnostics.js';
import type {
  QuickFurnoWhatsAppSpecialistObservation,
  QuickFurnoWhatsAppSpecialistRuntime,
} from '../quickfurno-whatsapp/specialist-runtime.js';

function material(text = 'Hello'): QuickFurnoWhatsAppTurnMaterialV2 {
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
    observedAt: '2026-09-29T12:00:00.000Z',
    inboundMessageId: '33333333-3333-4333-8333-333333333333',
    receivedAt: '2026-09-29T12:00:00.000Z',
    inbound: { version: 1, messageType: 'text', normalizedText: text },
    normalizedText: text,
  };
}

function service(label: string) {
  const process = vi.fn(() =>
    Promise.resolve({
      actor: 'RIYA' as const,
      proposalId: `proposal.${label}`,
      boundRevision: 9,
      body: label,
    }),
  );
  return { runtime: { process }, process };
}

describe('QuickFurno adaptive specialist runtime', () => {
  it('routes simple and complex turns through different pre-composed active releases', async () => {
    const fast = service('fast');
    const strong = service('strong');
    const runtime = createAdaptiveQuickFurnoWhatsAppSpecialistRuntime({
      activeReleaseIds: ['release.fast', 'release.strong'],
      routes: {
        SIMPLE: { releaseId: 'release.fast', runtime: fast.runtime },
        STANDARD: { releaseId: 'release.fast', runtime: fast.runtime },
        COMPLEX: { releaseId: 'release.strong', runtime: strong.runtime },
      },
      signals: (turn) => ({
        normalizedTextChars: 'normalizedText' in turn ? turn.normalizedText.length : 0,
        conversationContextChars: 0,
        knowledgeHitCount: 0,
        ambiguitySignals: 0,
        requiresCoreVerification: false,
        multiStepReasoning: 'normalizedText' in turn && turn.normalizedText === 'complex',
        highRisk: false,
      }),
    });

    await expect(runtime.process(material('hello'))).resolves.toMatchObject({ body: 'fast' });
    await expect(runtime.process(material('complex'))).resolves.toMatchObject({ body: 'strong' });
    expect(fast.process).toHaveBeenCalledOnce();
    expect(strong.process).toHaveBeenCalledOnce();
  });

  it('emits content-free model route observation without changing execution', async () => {
    const fast = service('fast');
    const runtime = createAdaptiveQuickFurnoWhatsAppSpecialistRuntime({
      activeReleaseIds: ['release.fast'],
      routes: {
        SIMPLE: { releaseId: 'release.fast', runtime: fast.runtime },
        STANDARD: { releaseId: 'release.fast', runtime: fast.runtime },
        COMPLEX: { releaseId: 'release.fast', runtime: fast.runtime },
      },
      signals: () => ({
        normalizedTextChars: 5,
        conversationContextChars: 0,
        knowledgeHitCount: 0,
        ambiguitySignals: 0,
        requiresCoreVerification: false,
        multiStepReasoning: false,
        highRisk: false,
      }),
    });
    const observer = vi.fn();
    await expect(runtime.process(material(), undefined, observer)).resolves.toMatchObject({
      body: 'fast',
    });
    expect(observer).toHaveBeenCalledWith({
      kind: 'MODEL_ROUTE_SELECTED',
      complexity: 'SIMPLE',
      releaseId: 'release.fast',
    });
  });

  it('refuses construction when a route names a release not in the active certified set', () => {
    const fast = service('fast');
    expect(() =>
      createAdaptiveQuickFurnoWhatsAppSpecialistRuntime({
        activeReleaseIds: ['release.fast'],
        routes: {
          SIMPLE: { releaseId: 'release.fast', runtime: fast.runtime },
          STANDARD: { releaseId: 'release.fast', runtime: fast.runtime },
          COMPLEX: { releaseId: 'release.uncertified', runtime: fast.runtime },
        },
        signals: () => ({
          normalizedTextChars: 0,
          conversationContextChars: 0,
          knowledgeHitCount: 0,
          ambiguitySignals: 0,
          requiresCoreVerification: false,
          multiStepReasoning: false,
          highRisk: false,
        }),
      }),
    ).toThrow('adaptive-specialist-route-invalid');
  });

  it.each([false, true])(
    'reports invalid signals with observer failure=%s',
    async (observerFails) => {
      const fast = service('fast');
      const runtime = createAdaptiveQuickFurnoWhatsAppSpecialistRuntime({
        activeReleaseIds: ['release.fast'],
        routes: {
          SIMPLE: { releaseId: 'release.fast', runtime: fast.runtime },
          STANDARD: { releaseId: 'release.fast', runtime: fast.runtime },
          COMPLEX: { releaseId: 'release.fast', runtime: fast.runtime },
        },
        signals: () => ({
          normalizedTextChars: 5000,
          conversationContextChars: 0,
          knowledgeHitCount: 0,
          ambiguitySignals: 0,
          requiresCoreVerification: false,
          multiStepReasoning: false,
          highRisk: false,
        }),
      });
      const observations: QuickFurnoWhatsAppSpecialistObservation[] = [];
      const observer = vi.fn((observation: QuickFurnoWhatsAppSpecialistObservation) => {
        observations.push(observation);
        if (observerFails) throw new Error('DO_NOT_LOG_PRIVATE_EXCEPTION');
      });
      await expect(runtime.process(material(), undefined, observer)).resolves.toBeNull();
      expect(fast.process).not.toHaveBeenCalled();
      expect(observer).toHaveBeenCalledOnce();
      expect(observations).toEqual([{ kind: 'NO_REPLY', reasonCode: 'ADAPTIVE_SIGNALS_INVALID' }]);
    },
  );

  it('forwards the selected runtime no-reply outcome and refusal without changing its result', async () => {
    const process = vi.fn<QuickFurnoWhatsAppSpecialistRuntime['process']>(
      (_material, _context, observer) =>
        Promise.resolve(
          reportSpecialistNoReply(observer, 'RUNTIME_NO_PROPOSAL', {
            outcome: 'REFUSED',
            refusalReason: 'orchestration-evaluation-mismatch',
          }),
        ),
    );
    const selected = { process };
    const runtime = createAdaptiveQuickFurnoWhatsAppSpecialistRuntime({
      activeReleaseIds: ['release.fast'],
      routes: {
        SIMPLE: { releaseId: 'release.fast', runtime: selected },
        STANDARD: { releaseId: 'release.fast', runtime: selected },
        COMPLEX: { releaseId: 'release.fast', runtime: selected },
      },
      signals: () => ({
        normalizedTextChars: 5,
        conversationContextChars: 0,
        knowledgeHitCount: 0,
        ambiguitySignals: 0,
        requiresCoreVerification: false,
        multiStepReasoning: false,
        highRisk: false,
      }),
    });
    const observer = vi.fn();
    const turn = material();
    await expect(runtime.process(turn, undefined, observer)).resolves.toBeNull();
    expect(process).toHaveBeenCalledWith(turn, undefined, observer);
    expect(observer.mock.calls).toEqual([
      [{ kind: 'MODEL_ROUTE_SELECTED', complexity: 'SIMPLE', releaseId: 'release.fast' }],
      [
        {
          kind: 'NO_REPLY',
          reasonCode: 'RUNTIME_NO_PROPOSAL',
          runtimeOutcome: 'REFUSED',
          refusalReason: 'orchestration-evaluation-mismatch',
        },
      ],
    ]);
  });
});
