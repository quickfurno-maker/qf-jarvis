import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareKnowledgeBatch } from '@qf-jarvis/knowledge-ingestion';
import {
  AGENT_KNOWLEDGE_RELEASES_DEFAULT_ENABLED,
  inspectAgentKnowledgeCandidate,
  prepareAgentKnowledgeRelease,
} from '../knowledge-freshness/agent-release-candidates.js';
import { RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256 } from '../knowledge-freshness/riya-owner-knowledge-v1.js';
const now = '2026-12-11T10:00:00.000Z';
const head = 'a'.repeat(40);
const candidates = ['riya', 'anisha', 'aarohi'].map((lane) => {
  const raw: unknown = JSON.parse(
    readFileSync(
      new URL(
        '../../../../docs/operations/agent-knowledge/' + lane + '.REVIEW_REQUIRED.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  return raw;
});
function accepted(candidate: unknown) {
  const meta = inspectAgentKnowledgeCandidate(candidate);
  return {
    schemaVersion: 1,
    ownerRef: 'owner.quickfurno',
    decision: 'ACCEPT',
    agent: meta.agent,
    revision: meta.revision,
    corpusSha256: meta.corpusSha256,
    recordCount: meta.recordCount,
    sourceHeadSha: head,
    acceptedAt: now,
    reviewRef: 'synthetic-unit-test-only',
  };
}
describe('WO-4A separate candidate releases', () => {
  it('is default off and requires externally supplied exact owner acceptance', () => {
    expect(AGENT_KNOWLEDGE_RELEASES_DEFAULT_ENABLED).toBe(false);
    expect(
      prepareAgentKnowledgeRelease({
        candidate: null,
        verifiedAcceptance: null,
        expectedAgent: 'ANISHA',
        sourceHeadSha: head,
        now,
      }),
    ).toBeNull();
  });
  it('preserves the existing Riya corpus bytes and independent revision', () => {
    const riya = inspectAgentKnowledgeCandidate(candidates[0]);
    expect(riya.corpusSha256).toBe(RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256);
    expect(riya.recordCount).toBe(11);
    expect(riya.revision).toBe('knowledge.quickfurno.riya.owner.v1.20261207');
  });
  it('keeps the three owner-approved scopes disjoint', () => {
    const meta = candidates.map(inspectAgentKnowledgeCandidate);
    expect(meta.map((m) => m.allowedAgentScopes)).toEqual([['CLIENT'], ['VENDOR'], ['PROSPECT']]);
    expect(meta.map((m) => m.allowedPurposes)).toEqual([
      ['CLIENT_RESPONSE'],
      ['VENDOR_RESPONSE'],
      ['PROSPECT_RESPONSE'],
    ]);
    expect(new Set(meta.map((m) => m.corpusSha256)).size).toBe(3);
    for (const c of candidates) {
      const a = accepted(c);
      const prepared = prepareAgentKnowledgeRelease({
        enabled: true,
        candidate: c,
        verifiedAcceptance: a,
        expectedAgent: a.agent,
        sourceHeadSha: head,
        now,
      });
      expect(prepared?.sources).toHaveLength(a.recordCount);
      expect(
        prepared?.sources.every(
          (s) =>
            s.permissions.allowedAgentScopes.length === 1 &&
            s.permissions.allowedPurposes.length === 1,
        ),
      ).toBe(true);
    }
  });
  it('rejects cross-agent acceptance, wrong source and digest', () => {
    const c = candidates[1];
    const a = accepted(c);
    for (const patch of [
      { agent: 'AAROHI' },
      { sourceHeadSha: 'b'.repeat(40) },
      { corpusSha256: 'b'.repeat(64) },
      { acceptedAt: '2026-12-12T00:00:00.000Z' },
    ]) {
      expect(() =>
        prepareAgentKnowledgeRelease({
          enabled: true,
          candidate: c,
          verifiedAcceptance: { ...a, ...patch },
          expectedAgent: 'ANISHA',
          sourceHeadSha: head,
          now,
        }),
      ).toThrow();
    }
  });
  it('has every requested Anisha policy in the review-only seed', () => {
    const a = accepted(candidates[1]);
    const result = prepareAgentKnowledgeRelease({
      enabled: true,
      candidate: candidates[1],
      verifiedAcceptance: a,
      expectedAgent: 'ANISHA',
      sourceHeadSha: head,
      now,
    });
    expect(result?.sources).toHaveLength(12);
    const content =
      result?.sources.map((s) => (s.payload.kind === 'TEXT' ? s.payload.text : '')).join('\n') ??
      '';
    for (const phrase of [
      'Packs never expire',
      'Intro 5',
      'Only the owner approves',
      'missing items',
      'Google suggestions',
      'one-time code',
      'Not reachable yet',
      '4 working hours',
      'Riya checks',
      '3 credits and at 0',
      'Android app is coming soon',
    ])
      expect(content).toContain(phrase);
    expect(content).not.toMatch(/₹|Rs\.\s*\d/u);
  });
  it('uses the existing ingestion contract without an active release', () => {
    const a = accepted(candidates[2]);
    const result = prepareAgentKnowledgeRelease({
      enabled: true,
      candidate: candidates[2],
      verifiedAcceptance: a,
      expectedAgent: 'AAROHI',
      sourceHeadSha: head,
      now,
    });
    if (result === null) throw new Error('candidate missing');
    expect(result.sources.every((s) => s.permissions.allowedAgentScopes[0] === 'PROSPECT')).toBe(
      true,
    );
    const batch = prepareKnowledgeBatch(result.sources);
    expect(batch.documents).toHaveLength(a.recordCount);
    expect(batch.chunks.length).toBeGreaterThan(0);
    expect(
      batch.chunks.every((chunk) => chunk.record.permissions.allowedAgentScopes[0] === 'PROSPECT'),
    ).toBe(true);
  });
});
