import { describe, expect, it } from 'vitest';
import {
  OWNER_RAG_DEFAULT_ENABLED,
  approvedRagCorpusSha,
  diffOwnerRag,
  ownerRagRowSha,
  prepareOwnerRagInput,
  prepareOwnerRagRollback,
} from '../knowledge-freshness/owner-rag-input.js';

const now = '2026-12-14T10:00:00.000Z';
const head = 'a'.repeat(40);
function fixture(agent: 'ANISHA' | 'AAROHI' = 'ANISHA') {
  const lane = agent.toLowerCase();
  const records = [
    {
      id: lane + '.quickfurno.rag.faq.expiry',
      text: 'Credits never expire.',
      sourceRef: 'fixture://owner-review-not-real-approval',
    },
  ];
  const artifact = {
    schemaVersion: 1,
    agent,
    revision: 'knowledge.quickfurno.' + lane + '.rag.owner.v1.20261214',
    reviewStatus: 'OWNER_APPROVED',
    records,
    corpusSha256: approvedRagCorpusSha(records),
  };
  const acceptance = {
    schemaVersion: 1,
    decision: 'ACCEPT',
    ownerRef: 'owner.quickfurno',
    agent,
    revision: artifact.revision,
    sourceHeadSha: head,
    corpusSha256: artifact.corpusSha256,
    acceptedAt: now,
    reviewRef: 'fixture://owner-release-not-real-approval',
    approvedRows: records.map((row) => ({
      id: row.id,
      rowSha256: ownerRagRowSha(row),
      decision: 'APPROVE',
      reviewRef: 'fixture://owner-row-not-real-approval',
    })),
  };
  return { agent, sourceHeadSha: head, artifact, acceptance, now };
}
describe('owner-controlled agent corpus input', () => {
  it('is off and isolates each approved answer to one agent and purpose', () => {
    expect(OWNER_RAG_DEFAULT_ENABLED).toBe(false);
    for (const agent of ['ANISHA', 'AAROHI'] as const) {
      const input = fixture(agent);
      const prepared = prepareOwnerRagInput(input);
      expect(prepared.binding.recordCount).toBe(1);
      expect(prepared.documents[0]?.permissions).toEqual({
        tenantScope: 'quickfurno',
        allowedAgentScopes: [agent === 'ANISHA' ? 'VENDOR' : 'PROSPECT'],
        allowedPurposes: [agent === 'ANISHA' ? 'VENDOR_RESPONSE' : 'PROSPECT_RESPONSE'],
      });
      expect(prepared.documents[0]?.payload).toEqual({
        kind: 'TEXT',
        text: input.artifact.records[0]?.text,
      });
    }
  });
  it('refuses draft, missing approval, cross-agent, edited and stale source inputs', () => {
    const input = fixture();
    for (const change of [
      { artifact: { ...input.artifact, reviewStatus: 'REVIEW_REQUIRED' } },
      { acceptance: { ...input.acceptance, decision: 'REVIEW_REQUIRED' } },
      { acceptance: { ...input.acceptance, approvedRows: [] } },
      { acceptance: { ...input.acceptance, acceptedAt: '2026-12-15T00:00:00.000Z' } },
      { acceptance: { ...input.acceptance, agent: 'AAROHI' } },
      { sourceHeadSha: 'b'.repeat(40) },
      {
        artifact: {
          ...input.artifact,
          records: input.artifact.records.map((row) => ({ ...row, text: 'Changed.' })),
        },
      },
    ])
      expect(() => prepareOwnerRagInput({ ...input, ...change })).toThrow();
    const row = input.artifact.records[0];
    if (row === undefined) throw new Error('missing fixture');
    const rows = [{ ...row, text: 'Your leads will arrive in 3 days.' }];
    expect(() =>
      prepareOwnerRagInput({
        ...input,
        artifact: { ...input.artifact, records: rows, corpusSha256: approvedRagCorpusSha(rows) },
        acceptance: {
          ...input.acceptance,
          corpusSha256: approvedRagCorpusSha(rows),
          approvedRows: rows.map((r) => ({
            id: r.id,
            rowSha256: ownerRagRowSha(r),
            decision: 'CHANGE',
            reviewRef: 'fixture',
          })),
        },
      }),
    ).toThrow();
  });
  it('returns a deterministic digest-only diff, without copying answer text', () => {
    const row = fixture().artifact.records[0];
    if (row === undefined) throw new Error('missing fixture');
    const removed = { ...row, id: 'anisha.quickfurno.rag.faq.removed' };
    const added = { ...row, id: 'anisha.quickfurno.rag.faq.added' };
    const diff = diffOwnerRag([row, removed], [{ ...row, text: 'Changed.' }, added]);
    expect(diff).toEqual({
      added: [added.id],
      changed: [row.id],
      removed: [removed.id],
      unchanged: [],
    });
    expect(JSON.stringify(diff)).not.toContain(row.text);
  });
  it('requires a separate actual rollback decision and matching lane/head', () => {
    const input = fixture();
    const proof = {
      schemaVersion: 1,
      decision: 'ROLLBACK',
      ownerRef: 'owner.quickfurno',
      agent: input.agent,
      sourceHeadSha: head,
      current: input.artifact.revision,
      previous: null,
      acceptedAt: now,
      reviewRef: 'fixture://rollback-not-real-approval',
    };
    expect(prepareOwnerRagRollback({ ...input, acceptance: proof })).toEqual(proof);
    expect(() => prepareOwnerRagRollback(input)).toThrow();
    expect(() =>
      prepareOwnerRagRollback({ ...input, acceptance: { ...proof, agent: 'AAROHI' } }),
    ).toThrow();
  });
});
