import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  approvedRagCorpusSha,
  ownerRagRowSha,
  prepareOwnerRagInput,
  type OwnerApprovedRagRecord,
} from '../knowledge-freshness/owner-rag-input.js';

const root = new URL('../../../../docs/operations/agent-knowledge/', import.meta.url);
const load = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, root), 'utf8')) as unknown;
const artifact = load('anisha.rag.20261215.REVIEW_REQUIRED.json') as {
  schemaVersion: 1;
  agent: 'ANISHA';
  revision: string;
  reviewStatus: string;
  corpusSha256: string;
  records: OwnerApprovedRagRecord[];
};
const head = 'a'.repeat(40);
const now = '2026-12-15T10:00:00.000Z';

describe('launch-day review-only RAG worksheet', () => {
  it('has the exact 20 Anisha topics and three prereg boundaries, never other-agent approvals', () => {
    const source = load('anisha.v2.REVIEW_REQUIRED.json') as {
      records: { id: string }[];
    };
    expect(artifact.records).toHaveLength(23);
    const ids = new Set(artifact.records.map((row) => row.id));
    expect(ids.size).toBe(23);
    for (const row of source.records) {
      expect(ids.has(row.id.replace('.v2.', '.rag.'))).toBe(true);
    }
    for (const row of artifact.records) {
      expect(row.id).toMatch(/^anisha\.quickfurno\.rag\./u);
      expect(row.text).not.toMatch(/[\p{Sc}]|\b(?:rs|inr)\s*\d|\bpros?\b/iu);
    }
    expect(artifact.reviewStatus).toBe('REVIEW_REQUIRED');
    expect(approvedRagCorpusSha(artifact.records)).toBe(artifact.corpusSha256);
  });

  it('refuses the checked-in worksheet and verifies shape only with test-only synthetic decisions', () => {
    const input = { agent: 'ANISHA' as const, sourceHeadSha: head, artifact, now };
    expect(() => prepareOwnerRagInput({ ...input, acceptance: null })).toThrow();
    const syntheticAcceptance = {
      schemaVersion: 1,
      decision: 'ACCEPT',
      ownerRef: 'owner.quickfurno',
      agent: 'ANISHA',
      revision: artifact.revision,
      sourceHeadSha: head,
      corpusSha256: artifact.corpusSha256,
      acceptedAt: now,
      reviewRef: 'fixture://not-owner-approval',
      approvedRows: artifact.records.map((row) => ({
        id: row.id,
        rowSha256: ownerRagRowSha(row),
        decision: 'APPROVE',
        reviewRef: 'fixture://not-owner-approval',
      })),
    };
    expect(() => prepareOwnerRagInput({ ...input, acceptance: syntheticAcceptance })).toThrow();
    const prepared = prepareOwnerRagInput({
      ...input,
      artifact: { ...artifact, reviewStatus: 'OWNER_APPROVED' },
      acceptance: syntheticAcceptance,
    });
    expect(prepared.binding.recordCount).toBe(23);
    expect(
      prepared.documents.every((doc) => doc.permissions.allowedAgentScopes.join() === 'VENDOR'),
    ).toBe(true);
  });

  it('restored #412 Anisha snapshot equals the current #402 golden question set', () => {
    const snapshot: unknown = JSON.parse(
      readFileSync(
        new URL('./fixtures/anisha-v2-20261213/anisha.v1.json', import.meta.url),
        'utf8',
      ),
    );
    expect(snapshot).toEqual(load('golden/anisha.v1.json'));
  });
});
