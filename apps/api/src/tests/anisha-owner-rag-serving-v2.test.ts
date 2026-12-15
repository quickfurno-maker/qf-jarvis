import { describe, expect, it, vi } from 'vitest';
import {
  ownerRagCorpusSha,
  ownerRagSha,
  type OwnerRagSnapshot,
} from '@qf-jarvis/postgres-knowledge-index';
import {
  type HybridKnowledgeHit,
  type HybridKnowledgeRetrievalResult,
} from '@qf-jarvis/knowledge-index';
import {
  createAnishaOwnerRagReader,
  type AnishaOwnerRagPin,
} from '../anisha-release/owner-rag-serving-v2.js';

const head = 'a'.repeat(40);
const now = Date.parse('2026-12-15T00:00:00Z');
const record = {
  id: 'anisha.quickfurno.rag.faq.expiry',
  text: 'Approved record.',
  sourceRef: 'fixture-only',
};
const policyId = 'anisha.quickfurno.v2.faq.expiry';
const pin: AnishaOwnerRagPin = {
  revision: 'knowledge.quickfurno.anisha.rag.owner.v1.20261215',
  corpusSha256: ownerRagCorpusSha([record]),
  acceptanceSha256: 'b'.repeat(64),
  qualitySha256: 'c'.repeat(64),
  topK: 1,
  mapping: [{ recordId: record.id, policyIds: [policyId] }],
};
const snapshot = {
  pointer: {
    current: pin.revision,
    previous: null,
    qualitySha256: pin.qualitySha256,
    previousQualitySha256: null,
  },
  binding: {
    agent: 'ANISHA',
    revision: pin.revision,
    sourceHeadSha: head,
    corpusSha256: pin.corpusSha256,
    acceptanceSha256: pin.acceptanceSha256,
    approvedAt: new Date(now).toISOString(),
    recordCount: 1,
  },
  records: [record],
  releaseState: 'SEALED',
} satisfies OwnerRagSnapshot;
const binding = snapshot.binding;
const hit = {
  chunkId: 'fixture-chunk',
  parentKnowledgeId: record.id,
  parentVersion: 1,
  content: record.text,
  citation: {
    knowledgeId: 'fixture-chunk',
    version: 1,
    sourceRevision: pin.revision,
    sourceRef: record.sourceRef,
    contentDigest: ownerRagSha(record.text),
  },
} as HybridKnowledgeHit;
const hitResult: HybridKnowledgeRetrievalResult = {
  ok: true,
  reason: 'hybrid-served',
  hits: [hit],
};
function fixture(
  before: OwnerRagSnapshot = snapshot,
  result: HybridKnowledgeRetrievalResult = hitResult,
  after: OwnerRagSnapshot = before,
) {
  const read = vi
    .fn<() => Promise<OwnerRagSnapshot>>()
    .mockResolvedValueOnce(before)
    .mockResolvedValueOnce(after);
  const retrieve = vi.fn((_binding: unknown, _request: unknown) => Promise.resolve(result));
  const run = createAnishaOwnerRagReader({
    pin,
    sourceHeadSha: head,
    clock: () => now,
    snapshot: read,
    retrieve,
  });
  return { run, read, retrieve };
}
describe('sealed owner RAG read side (no production credentials)', () => {
  const signal = new AbortController().signal;
  it('returns only reviewed policy ids under the exact active vendor scope', async () => {
    const f = fixture();
    expect(await f.run('Do credits expire?', signal)).toEqual([policyId]);
    expect(f.retrieve).toHaveBeenCalledOnce();
    expect(f.retrieve).toHaveBeenCalledWith(
      snapshot.binding,
      expect.objectContaining({
        tenantId: 'quickfurno',
        agentScope: 'VENDOR',
        purpose: 'VENDOR_RESPONSE',
        dataClass: 'HOSTED_ALLOWED',
        maxResults: 1,
      }),
    );
    expect(f.read).toHaveBeenCalledTimes(2);
  });
  it.each([
    { ...snapshot, pointer: { ...snapshot.pointer, current: null } },
    { ...snapshot, pointer: { ...snapshot.pointer, qualitySha256: 'd'.repeat(64) } },
    { ...snapshot, releaseState: 'STAGING' as const },
    { ...snapshot, binding: null },
    { ...snapshot, binding: { ...binding, sourceHeadSha: 'f'.repeat(40) } },
    { ...snapshot, binding: { ...binding, acceptanceSha256: 'f'.repeat(64) } },
    { ...snapshot, binding: { ...binding, agent: 'AAROHI' as const } },
    { ...snapshot, records: [{ ...record, text: 'changed' }] },
  ])('refuses invalid pointer, approval, head, agent or document before embedding', async (bad) => {
    const f = fixture(bad);
    expect(await f.run('Do credits expire?', signal)).toBeNull();
    expect(f.retrieve).not.toHaveBeenCalled();
  });
  it.each([
    { ...hit, content: 'altered' },
    { ...hit, parentKnowledgeId: 'aarohi.quickfurno.rag.faq.expiry' },
    { ...hit, parentVersion: 2 },
    { ...hit, citation: { ...hit.citation, sourceRevision: 'other' } },
    { ...hit, citation: { ...hit.citation, contentDigest: 'f'.repeat(64) } },
  ])('refuses any hit not bound to the reviewed record', async (bad) => {
    const f = fixture(snapshot, { ok: true, reason: 'hybrid-served', hits: [bad] });
    expect(await f.run('Do credits expire?', signal)).toBeNull();
  });
  it('refuses a miss, pointer change, cancellation and malformed mapping', async () => {
    expect(
      await fixture(snapshot, { ok: false, reason: 'hybrid-no-candidates' }).run(
        'Question',
        signal,
      ),
    ).toBeNull();
    expect(
      await fixture(snapshot, hitResult, {
        ...snapshot,
        pointer: { ...snapshot.pointer, current: null },
      }).run('Question', signal),
    ).toBeNull();
    const controller = new AbortController();
    controller.abort();
    const f = fixture();
    expect(await f.run('Question', controller.signal)).toBeNull();
    expect(f.read).not.toHaveBeenCalled();
    expect(() =>
      createAnishaOwnerRagReader({
        pin: { ...pin, mapping: [...pin.mapping, ...pin.mapping] },
        sourceHeadSha: head,
        clock: () => now,
        snapshot: f.read,
        retrieve: f.retrieve,
      }),
    ).toThrow();
  });
});
