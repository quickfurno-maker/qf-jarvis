import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type {
  HybridKnowledgeHit,
  HybridKnowledgeRetrievalResult,
} from '@qf-jarvis/knowledge-index';
import { sha256Hex } from '@qf-jarvis/knowledge-ingestion';
import {
  OWNER_RAG_GOLDEN_SHA256,
  evaluateOwnerRagQuality,
  prepareRagPromotion,
  prepareRagQualityPlan,
  readOwnerRagGolden,
  type RagQualityAgent,
  type RagQualityCorpus,
} from '../knowledge-freshness/owner-rag-quality.js';

const golden: unknown = JSON.parse(
  readFileSync(
    new URL(
      '../../../../docs/evaluation/fixtures/rag-golden-20261213.questions.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
const now = '2026-12-14T10:00:00.000Z';
const head = 'a'.repeat(40);
function fixture(agent: RagQualityAgent = 'ANISHA') {
  const lane = agent.toLowerCase();
  const record = {
    id: lane + '.quickfurno.rag.faq.fixture',
    text: 'Approved test-only answer.',
    sourceRef: 'fixture://not-real-owner-approval',
  };
  const corpus: RagQualityCorpus = {
    agent,
    revision: 'knowledge.fixture.' + lane,
    corpusSha256: 'b'.repeat(64),
    version: 1,
    sourceRevision: 'knowledge.fixture.' + lane,
    records: [record],
  };
  const cases = readOwnerRagGolden(golden)
    .filter(
      (row) =>
        row.agent === agent &&
        (row.verification === 'CORE_VERIFIED_POLICY' || row.verification === 'OWNER_DIRECTIVE'),
    )
    .map((row) => ({
      caseId: row.id,
      expectedKnowledgeIds: [record.id],
      reviewRef: 'fixture://case-not-real-owner-approval',
    }));
  const acceptance = {
    schemaVersion: 1,
    decision: 'ACCEPT_EVALUATION',
    ownerRef: 'owner.quickfurno',
    agent,
    revision: corpus.revision,
    corpusSha256: corpus.corpusSha256,
    sourceHeadSha: head,
    goldenSha256: OWNER_RAG_GOLDEN_SHA256,
    acceptedAt: now,
    reviewRef: 'fixture://evaluation-not-real-owner-approval',
    topK: 3,
    minHitRate: 1,
    cases,
  };
  const hit: HybridKnowledgeHit = {
    chunkId: 'fixture.chunk',
    parentKnowledgeId: record.id,
    parentVersion: 1,
    topic: 'fixture',
    content: record.text,
    contentFormat: 'PLAIN_TEXT',
    headingPath: [],
    citation: {
      knowledgeId: 'fixture.chunk',
      version: 1,
      sourceRef: record.sourceRef,
      sourceRevision: corpus.sourceRevision,
      authorityTier: 'APPROVED_BUSINESS_RULE',
      effectiveFrom: now,
      expiresAt: undefined,
      contentDigest: sha256Hex(record.text),
    },
    fusedScore: 1,
    rerankScore: 1,
  };
  const retrieve = vi.fn(() =>
    Promise.resolve<HybridKnowledgeRetrievalResult>({
      ok: true,
      reason: 'hybrid-served',
      hits: [hit],
    }),
  );
  return { golden, corpus, acceptance, sourceHeadSha: head, now, retrieve, hit };
}
describe('owner-gated retrieval quality', () => {
  it.each([
    ['RIYA', 35, 15, 50],
    ['ANISHA', 80, 20, 0],
    ['AAROHI', 72, 23, 5],
  ] as const)(
    'checks %s independently without counting live or held cases',
    async (agent, eligible, liveCoreExcluded, heldExcluded) => {
      const f = fixture(agent);
      const result = await evaluateOwnerRagQuality(f);
      expect(result).toMatchObject({
        agent,
        eligible,
        hits: eligible,
        liveCoreExcluded,
        heldExcluded,
        hitRate: 1,
        passed: true,
      });
      expect(f.retrieve).toHaveBeenCalledTimes(eligible);
    },
  );
  it('counts unmapped static cases as misses, never shrinks the denominator', async () => {
    const f = fixture();
    const report = await evaluateOwnerRagQuality({
      ...f,
      acceptance: { ...f.acceptance, cases: f.acceptance.cases.slice(0, 1) },
    });
    expect(report).toMatchObject({
      eligible: 80,
      mapped: 1,
      unmapped: 79,
      hits: 1,
      hitRate: 1 / 80,
      passed: false,
    });
    expect(f.retrieve).toHaveBeenCalledOnce();
  });
  it('refuses missing thresholds, tampered goldens, and invalid mappings before retrieval', async () => {
    const f = fixture();
    for (const change of [
      { golden: [] },
      { acceptance: { ...f.acceptance, minHitRate: 0 } },
      { acceptance: { ...f.acceptance, sourceHeadSha: 'b'.repeat(40) } },
      {
        acceptance: {
          ...f.acceptance,
          cases: [
            {
              caseId: 'riya-001',
              expectedKnowledgeIds: [f.hit.parentKnowledgeId],
              reviewRef: 'fixture',
            },
          ],
        },
      },
      {
        acceptance: {
          ...f.acceptance,
          cases: [
            {
              caseId: 'anisha-001',
              expectedKnowledgeIds: ['other.agent.record'],
              reviewRef: 'fixture',
            },
          ],
        },
      },
    ])
      await expect(evaluateOwnerRagQuality({ ...f, ...change })).rejects.toThrow();
    expect(f.retrieve).not.toHaveBeenCalled();
  });
  it('fails isolation or provider faults even if the owner threshold is otherwise met', async () => {
    const f = fixture();
    f.retrieve.mockResolvedValueOnce({
      ok: true,
      reason: 'hybrid-served',
      hits: [{ ...f.hit, parentKnowledgeId: 'aarohi.quickfurno.rag.fixture' }],
    });
    f.retrieve.mockResolvedValueOnce({ ok: false, reason: 'hybrid-embedding-failed' });
    const result = await evaluateOwnerRagQuality({
      ...f,
      acceptance: { ...f.acceptance, minHitRate: 0.5 },
    });
    expect(result).toMatchObject({ faults: 1, isolationFailures: 1, passed: false });
    expect(result.hitRate).toBeGreaterThan(0.5);
  });
  it('requires a separate promotion decision bound to the exact owner plan and corpus', () => {
    const f = fixture();
    const plan = prepareRagQualityPlan(f);
    const proof = {
      schemaVersion: 1,
      decision: 'PROMOTE',
      ownerRef: 'owner.quickfurno',
      agent: 'ANISHA',
      revision: f.corpus.revision,
      corpusSha256: f.corpus.corpusSha256,
      sourceHeadSha: head,
      planSha256: plan.planSha256,
      expectedCurrent: null,
      acceptedAt: now,
      reviewRef: 'fixture://promotion-not-real-owner-approval',
    };
    expect(prepareRagPromotion({ ...f, acceptance: proof, planSha256: plan.planSha256 })).toEqual(
      proof,
    );
    expect(() =>
      prepareRagPromotion({
        ...f,
        acceptance: { ...proof, planSha256: 'f'.repeat(64) },
        planSha256: plan.planSha256,
      }),
    ).toThrow();
  });
});
