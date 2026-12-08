import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { prepareKnowledgeBatch } from '@qf-jarvis/knowledge-ingestion';
import { describe, expect, it } from 'vitest';

import {
  createRiyaOwnerKnowledgeV1,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';

const approvedAt = '2026-12-07T13:41:00.000Z'; // synthetic fixture, not release acceptance

const artifact: unknown = JSON.parse(
  readFileSync(
    new URL('../../../../docs/operations/riya-owner-knowledge-v1.json', import.meta.url),
    'utf8',
  ),
);

describe('Riya owner-approved knowledge v1, offline only', () => {
  it('contains exactly five owner records and six exact website FAQs', () => {
    const inputs = createRiyaOwnerKnowledgeV1(approvedAt, artifact);
    expect(inputs).toHaveLength(11);
    expect(inputs.filter((record) => record.sourceType === 'FAQ')).toHaveLength(6);
    expect(inputs.filter((record) => record.sourceType === 'POLICY')).toHaveLength(5);
    expect(new Set(inputs.map((record) => record.knowledgeId)).size).toBe(11);
    const text = inputs.map((record) =>
      record.payload.kind === 'TEXT' ? record.payload.text : '',
    );
    expect(text.every(Boolean)).toBe(true);
    expect(text.join('\n')).not.toMatch(/\bverified\b/i);
    expect(RIYA_OWNER_KNOWLEDGE_V1_REVISION).toBe('knowledge.quickfurno.riya.owner.v1.20261207');
    expect(text[0]).toBe(
      'QuickFurno is a marketplace in Pune that connects homeowners with reviewed interior designers and home-service professionals. QuickFurno does not design, manufacture or carry out the work itself. Matched professionals contact you directly with their quotes, and any agreement, pricing and work scope is between you and the professional.',
    );
    expect(text[1]).toBe(
      'Sending an enquiry is free for homeowners. QuickFurno does not set or quote prices for the work. Each professional gives you their own quote after understanding your requirement, and you decide whether to go ahead.',
    );
    expect(text[2]).toBe(
      'Interior Designers, Premium Interiors, Modular Factory, Carpenters, Sofa, Painter, Civil Work, False Ceiling ("availability depends on who is active at the time").',
    );
    expect(text[3]).toBe(
      '1. Tell us what you need. 2. Get matched with up to 3 relevant reviewed professionals in Pune. 3. Compare, pick and deal with them directly.',
    );
    expect(text[4]).toBe(
      'Professionals are responsible for their business details, work quality and conduct. QuickFurno reviews professionals before their profiles go live, but is not a party to your contract and is not liable for the outcome of work arranged through the platform.',
    );
    expect(text[5]).toBe(
      'Is it free to send an enquiry?\nYes. QuickFurno does not charge a homeowner fee to submit an enquiry.',
    );
    expect(text[6]).toBe(
      'How does the matching work?\nQuickFurno can assign up to 3 active pros at a time. Category eligibility comes first; approved ranking signals such as geography and fairness determine order when authoritative data is available.',
    );
    expect(text[7]).toBe(
      "Which vendors appear publicly?\nOnly approved, active vendors that pass QuickFurno's public-listing controls appear as active listings. Pending, rejected, suspended or hidden profiles are not shown as active public vendors.",
    );
    expect(text[8]).toBe(
      'Which Pune localities can I select?\nThe launch surface lists common Pune-area localities for enquiry context. A listed locality is not a guarantee of matching supply.',
    );
    expect(text[9]).toBe(
      'Am I obligated to hire someone after enquiring?\nNo. You can review any profiles or quotes you receive and decide whether to proceed. Submitting an enquiry does not obligate you to hire.',
    );
    expect(text[10]).toBe(
      "What kind of work can I enquire about?\nQuickFurno's launch categories include interiors, modular work, carpentry, sofas and upholstery, painting, civil work and false ceilings. Availability varies by marketplace supply and eligibility.",
    );
  });

  it('uses the real ingestion pipeline with one intact chunk per record', () => {
    const inputs = createRiyaOwnerKnowledgeV1(approvedAt, artifact);
    const batch = prepareKnowledgeBatch(inputs);
    expect(batch.documents).toHaveLength(11);
    expect(batch.chunks).toHaveLength(11);
    expect(batch.duplicateSourceVersions).toBe(0);
    expect(prepareKnowledgeBatch(inputs)).toEqual(batch);
    for (const document of batch.documents) {
      const source = inputs.find((input) => input.knowledgeId === document.governance.knowledgeId);
      expect(source?.payload.kind).toBe('TEXT');
      if (source?.payload.kind !== 'TEXT') throw new Error('expected text');
      expect(document.content).toBe(source.payload.text);
      expect(document.contentDigest).toBe(
        createHash('sha256').update(document.content).digest('hex'),
      );
    }
    for (const chunk of batch.chunks) {
      expect(chunk.record.permissions).toEqual({
        tenantScope: 'quickfurno',
        allowedAgentScopes: ['CLIENT'],
        allowedPurposes: ['CLIENT_RESPONSE'],
      });
      expect(chunk.record.subjectRef).toBeUndefined();
      expect(chunk.record.lifecycleState).toBe('ACTIVE');
    }
  });

  it('rejects a changed or missing approved source record', () => {
    const changed = createRiyaOwnerKnowledgeV1(approvedAt, artifact).map((record) => ({
      id: record.knowledgeId,
      text: record.payload.kind === 'TEXT' ? record.payload.text : '',
    }));
    const first = changed[0];
    if (first === undefined) throw new Error('missing record');
    changed[0] = { id: first.id, text: 'changed' };
    expect(() => createRiyaOwnerKnowledgeV1(approvedAt, changed)).toThrow(
      'riya-owner-knowledge-v1-content-invalid',
    );
    expect(() => createRiyaOwnerKnowledgeV1(approvedAt, [])).toThrow(
      'riya-owner-knowledge-v1-content-invalid',
    );
  });

  it('permits a genuine later approval without backdating the source revision', () => {
    const later = '2026-12-08T08:00:00.000Z';
    const inputs = createRiyaOwnerKnowledgeV1(later, artifact);
    expect(inputs).toHaveLength(11);
    expect(inputs.every((input) => input.effectiveFrom === later)).toBe(true);
    expect(inputs.every((input) => input.sourceRevision === 'owner-approved-2026-12-07.v1')).toBe(
      true,
    );
  });

  it('refuses missing, malformed or pre-source approval timestamps', () => {
    for (const invalid of [
      '',
      '2026-12-07',
      '2026-12-07T13:41:00Z',
      '2026-12-06T18:29:59.999Z',
      'not a date',
    ]) {
      expect(() => createRiyaOwnerKnowledgeV1(invalid, artifact)).toThrow(
        'riya-owner-knowledge-v1-approval-time-invalid',
      );
    }
  });
});
