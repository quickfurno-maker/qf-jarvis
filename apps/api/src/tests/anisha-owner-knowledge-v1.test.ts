import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prepareKnowledgeBatch } from '@qf-jarvis/knowledge-ingestion';
import { prepareAnishaOwnerCorpus } from '../knowledge-freshness/anisha-owner-knowledge-v1.js';

const records = [
  {
    id: 'anisha.quickfurno.v1.faq.synthetic',
    text: 'Synthetic question?\nSynthetic answer for the test only.',
  },
];
const head = 'a'.repeat(40);
const now = '2026-12-08T12:00:00.000Z';
const accept = {
  decision: 'ACCEPT',
  sourceHeadSha: head,
  knowledgeRevision: 'knowledge.quickfurno.anisha.owner.v1.20261208',
  corpusSha256: createHash('sha256').update(JSON.stringify(records), 'utf8').digest('hex'),
  recordCount: 1,
  acceptedAt: now,
};
describe('Anisha owner corpus preparation (synthetic only)', () => {
  it('creates only vendor-response documents in a separate revision', () => {
    const prepared = prepareAnishaOwnerCorpus(records, accept, head, now);
    expect(prepared.revision).not.toContain('.riya.');
    const batch = prepareKnowledgeBatch(prepared.sources);
    expect(batch.documents).toHaveLength(1);
    expect(batch.chunks[0]?.record.permissions).toEqual({
      tenantScope: 'quickfurno',
      allowedAgentScopes: ['VENDOR'],
      allowedPurposes: ['VENDOR_RESPONSE'],
    });
    expect(batch.chunks[0]?.record.subjectRef).toBeUndefined();
  });
  it.each([
    { ...accept, decision: 'REVIEW_REQUIRED' },
    { ...accept, sourceHeadSha: 'b'.repeat(40) },
    { ...accept, knowledgeRevision: 'knowledge.quickfurno.riya.owner.v1.20261207' },
    { ...accept, corpusSha256: '0'.repeat(64) },
    { ...accept, recordCount: 2 },
    { ...accept, acceptedAt: '2026-12-09T12:00:00.000Z' },
    { ...accept, extra: true },
  ])('rejects unapproved or mismatched acceptance', (invalid) => {
    expect(() => prepareAnishaOwnerCorpus(records, invalid, head, now)).toThrow();
  });
  it('rejects changed, empty or cross-lane corpus', () => {
    expect(() => prepareAnishaOwnerCorpus([], accept, head, now)).toThrow();
    expect(() =>
      prepareAnishaOwnerCorpus([{ ...records[0], text: 'changed' }], accept, head, now),
    ).toThrow();
    expect(() =>
      prepareAnishaOwnerCorpus(
        [{ ...records[0], id: 'riya.quickfurno.v1.faq.synthetic' }],
        accept,
        head,
        now,
      ),
    ).toThrow();
  });
});
