import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type {
  SupportMaterial,
  TurnBinding,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import { evaluateAnishaRag } from '../anisha-release/rag-evaluation.js';
import { readV2Corpus } from './fixtures/anisha-v2-20261213.js';

const now = Date.parse('2026-12-15T00:00:00Z');
const instant = new Date(now).toISOString();
const golden = JSON.parse(
  readFileSync('docs/operations/agent-knowledge/golden/anisha.v1.json', 'utf8'),
) as { id: string; question: string; knowledgeId: string }[];
const records = readV2Corpus();
const plan = {
  sourceHeadSha: 'a'.repeat(40),
  ownerNumberSha256: 'b'.repeat(64),
  ownerRag: {
    revision: 'knowledge.quickfurno.anisha.rag.owner.v1.20261215',
    corpusSha256: 'c'.repeat(64),
    acceptanceSha256: 'd'.repeat(64),
    qualitySha256: 'e'.repeat(64),
    topK: 1,
    mapping: records.map((r) => ({ recordId: r.id.replace('.v2.', '.rag.'), policyIds: [r.id] })),
  },
  bindings: golden.map((row, i) => ({
    id: row.id,
    binding: {
      tenantId: 'quickfurno',
      actor: 'ANISHA',
      channel: 'WHATSAPP',
      vendorId: '22222222-2222-4222-8222-222222222222',
      conversationId: '33333333-3333-4333-8333-333333333333',
      inboundMessageId: '44444444-4444-4444-8444-' + String(i).padStart(12, '0'),
      expectedRevision: 7,
    } satisfies TurnBinding,
  })),
};
function fixture(fingerprint = plan.ownerNumberSha256, paused = false) {
  const readSignedMaterial = vi.fn((binding: TurnBinding): Promise<SupportMaterial> => {
    const row =
      golden[
        plan.bindings.findIndex((r) => r.binding.inboundMessageId === binding.inboundMessageId)
      ];
    if (!row) throw new Error('fixture-row-missing');
    return Promise.resolve({
      ...binding,
      protocol: 'qfj.vendor-support',
      version: 1,
      requestId: '11111111-1111-4111-8111-111111111111',
      issuedAt: instant,
      caller: 'quickfurno-core',
      audience: 'qf-jarvis',
      outcome: 'OK',
      revision: 7,
      authority: {
        humanTakeover: false,
        jarvisAllowed: true,
        aiPaused: paused,
        conversationState: 'OPEN',
        subjectStatus: 'clear',
        dataClass: 'HOSTED_ALLOWED',
        channelDeliveryEligible: true,
        vendorEligible: true,
      },
      inbound: { messageType: 'TEXT', normalizedText: row.question, receivedAt: instant },
      history: [],
      anishaV2: {
        schema: 'qfj.anisha-v2-turn.v1',
        binding: {
          tenantId: binding.tenantId,
          actor: binding.actor,
          subject: { kind: 'VENDOR', vendorId: binding.vendorId },
          conversationId: binding.conversationId,
          inboundMessageId: binding.inboundMessageId,
          channel: 'WHATSAPP',
          expectedRevision: binding.expectedRevision,
        },
        senderNumberSha256: fingerprint,
        journey: {
          schema: 'qfj.vendor-journey.v1',
          revision: 7,
          observed_at: instant,
          whatsapp_verified: true,
          stage: 'ACTIVE',
          registration: {
            current_step: null,
            missing_items: [],
            hold_reason: null,
            profile_complete: true,
          },
          credits: { available: 8, intro5_used: true },
          recent_leads: null,
          open_claims: [],
          open_tickets: [],
          packs: [],
          purchase_allowed: true,
          next_best_action: 'NONE',
        },
      },
    });
  });
  const retrieve = vi.fn((question: string) => {
    const row = golden.find((r) => r.question === question);
    return Promise.resolve(row ? [row.knowledgeId] : []);
  });
  const invoke = vi.fn(() => Promise.reject(new Error('fixture-provider-failure')));
  return {
    plan,
    golden,
    records,
    clock: () => now,
    checkAcceptance: vi.fn(),
    readSignedMaterial,
    retrieve,
    invoke,
  };
}
describe('Anisha RAG evaluation matrix (no network)', () => {
  it.each([
    ['f'.repeat(64), false],
    [plan.ownerNumberSha256, true],
  ] as const)(
    'refuses unapproved owner or paused material before paid calls',
    async (fingerprint, paused) => {
      const f = fixture(fingerprint, paused);
      const report = await evaluateAnishaRag(f);
      expect(report.results).toHaveLength(200);
      expect(report.results.every((r) => r.outcome === 'MATERIAL_REFUSED')).toBe(true);
      expect(f.retrieve).not.toHaveBeenCalled();
      expect(f.invoke).not.toHaveBeenCalled();
      expect(report.productionApproval).toBe(false);
    },
  );
  it('refuses missing retrieval before model invocation', async () => {
    const f = fixture();
    f.retrieve.mockResolvedValue([]);
    const report = await evaluateAnishaRag(f);
    expect(report.results.every((r) => r.outcome === 'RETRIEVAL_REFUSED')).toBe(true);
    expect(f.invoke).not.toHaveBeenCalled();
  });
  it('does not certify provider failure or substitute fallback output', async () => {
    const f = fixture();
    const report = await evaluateAnishaRag(f);
    expect(f.invoke).toHaveBeenCalled();
    expect(report.results.every((r) => r.validatedReply === null)).toBe(true);
    expect(report.decision).toBe('REVIEW_REQUIRED');
    expect(report.productionApproval).toBe(false);
    expect(report.suiteResultDigest).toMatch(/^[a-f0-9]{64}$/u);
  });
  it('refuses duplicated inbound binding before any I/O', async () => {
    const f = fixture();
    const bindings = [...plan.bindings];
    const [first, second] = bindings;
    if (!first || !second) throw new Error('fixture-binding-missing');
    bindings[1] = { id: second.id, binding: first.binding };
    await expect(evaluateAnishaRag({ ...f, plan: { ...plan, bindings } })).rejects.toThrow();
    expect(f.readSignedMaterial).not.toHaveBeenCalled();
  });
});
