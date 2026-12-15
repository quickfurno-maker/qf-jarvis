import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { inspectAgentKnowledgeCandidate } from '../knowledge-freshness/agent-release-candidates.js';

const ROOT = new URL('../../../../docs/operations/agent-knowledge/', import.meta.url);

function read(path: string): unknown {
  return JSON.parse(readFileSync(new URL(path, ROOT), 'utf8')) as unknown;
}

describe('December 13 agent knowledge review candidates', () => {
  it.each([
    ['RIYA', 'riya.v2.REVIEW_REQUIRED.json', 'CLIENT', 'CLIENT_RESPONSE'],
    ['ANISHA', 'anisha.v2.REVIEW_REQUIRED.json', 'VENDOR', 'VENDOR_RESPONSE'],
    ['AAROHI', 'aarohi.v3.REVIEW_REQUIRED.json', 'PROSPECT', 'PROSPECT_RESPONSE'],
  ] as const)(
    'inspects %s with exact scope and inactive candidate',
    (agent, file, scope, purpose) => {
      const candidate = inspectAgentKnowledgeCandidate(read(file));
      expect(candidate.agent).toBe(agent);
      expect(candidate.allowedAgentScopes).toEqual([scope]);
      expect(candidate.allowedPurposes).toEqual([purpose]);
      expect(candidate.enabled).toBe(false);
    },
  );

  it.each(['riya', 'anisha', 'aarohi'])('has 100 distinct sourced %s cases', (lane) => {
    const rows = read('golden/' + lane + '.v1.json') as {
      id: string;
      question: string;
      expectedAnswer: string;
      source: string;
      verification: string;
      knowledgeId: string | null;
    }[];
    expect(rows).toHaveLength(100);
    expect(new Set(rows.map((r) => r.id)).size).toBe(100);
    expect(new Set(rows.map((r) => r.question)).size).toBe(100);
    for (const row of rows) {
      expect(row.expectedAnswer.length).toBeGreaterThan(20);
      expect(row.source).toMatch(/^(?:core:[0-9a-f]{40}:|owner:quickfurno:)/u);
      if (row.verification === 'NEEDS_OWNER_APPROVAL') expect(row.knowledgeId).toBeNull();
      if (row.verification === 'OWNER_DIRECTIVE') expect(row.source).toMatch(/^owner:quickfurno:/u);
    }
  });

  it.each([
    ['riya', 'riya.v2.REVIEW_REQUIRED.json', 67, 50],
    ['anisha', 'anisha.v2.REVIEW_REQUIRED.json', 20, 0],
    ['aarohi', 'aarohi.v3.REVIEW_REQUIRED.json', 25, 5],
  ] as const)(
    'binds all 100 %s golden cases to the inactive candidate',
    (lane, file, count, added) => {
      const candidate = read(file) as { records: { id: string; text: string }[] };
      const records = new Map(candidate.records.map(({ id, text }) => [id, text]));
      const rows = read('golden/' + lane + '.v1.json') as {
        id: string;
        knowledgeId: string;
        expectedAnswer: string;
        verification: string;
        source: string;
      }[];
      expect(records.size).toBe(count);
      expect(inspectAgentKnowledgeCandidate(read(file)).enabled).toBe(false);
      expect(rows).toHaveLength(100);
      expect(rows.filter((row) => row.verification === 'NEEDS_OWNER_APPROVAL')).toEqual([]);
      expect(rows.every((row) => records.has(row.knowledgeId))).toBe(true);
      const approved = rows.filter((row) => row.source.endsWith(':pr402-comment-7701892937'));
      expect(approved).toHaveLength(added);
      for (const row of approved) {
        expect(row.verification).toBe('OWNER_DIRECTIVE');
        expect(records.get(row.knowledgeId)).toBe(row.expectedAnswer);
        expect(row.knowledgeId).toContain('.faq.owner-' + row.id.slice(-3));
      }
    },
  );

  it('records exactly 53 approvals and two changes without activating a release', () => {
    const provenance = read('core-provenance-20261213.REVIEW_REQUIRED.json') as {
      knowledgeId: string;
      answerReviewStatus?: string;
      answerDecision?: string;
      reviewRef?: string;
      reviewEvidence?: string;
      approvedBy: string | null;
      approvedAt: string | null;
      effectiveFrom: string | null;
      lifecycleState: string;
      reviewStatus: string;
      goldenCaseId?: string;
    }[];
    const approved = provenance.filter((row) => row.answerReviewStatus === 'OWNER_APPROVED');
    expect(provenance).toHaveLength(112);
    expect(approved).toHaveLength(55);
    expect(new Set(approved.map((row) => row.knowledgeId)).size).toBe(55);
    expect(approved.filter((row) => row.answerDecision === 'APPROVE')).toHaveLength(53);
    expect(
      approved.filter((row) => row.answerDecision === 'CHANGE').map((row) => row.goldenCaseId),
    ).toEqual(['aarohi-096', 'aarohi-100']);
    for (const row of approved) {
      expect(row.reviewRef).toBe('owner chat 2026-12-14 19:44 IST, recorded by Claude CTO');
      expect(row.reviewEvidence).toBe(
        'https://github.com/quickfurno-maker/qf-jarvis/pull/402#issuecomment-7701892937',
      );
      expect(row.approvedBy).toBe('owner.quickfurno');
      expect(row.approvedAt).toBe('2026-12-14T14:14:00.000Z');
      expect(row.effectiveFrom).toBeNull();
      expect(row.lifecycleState).toBe('REVIEWED');
      expect(row.reviewStatus).toBe('REVIEW_REQUIRED');
    }
    const aarohi = read('golden/aarohi.v1.json') as { id: string; expectedAnswer: string }[];
    expect(aarohi.find((row) => row.id === 'aarohi-096')?.expectedAnswer).toBe(
      'Every homeowner verifies their phone number with an OTP. We also check the property type and timeline, and our team completes any missing details.',
    );
    expect(aarohi.find((row) => row.id === 'aarohi-100')?.expectedAnswer).toBe(
      'Every enquiry comes from an OTP-verified homeowner, with the property type and timeline checked. If an enquiry is not genuine, report it. After team review you get a replacement lead, so your money is not wasted.',
    );
  });

  it('retains final commercial policy and excludes stale verification requirements', () => {
    for (const file of ['anisha.v2.REVIEW_REQUIRED.json', 'aarohi.v3.REVIEW_REQUIRED.json']) {
      const candidate = read(file) as { records: { id: string; text: string }[] };
      const body = candidate.records.map((r) => r.text).join('\n');
      expect(body).not.toMatch(/Aadhaar-offline|up to three|up to 3|payments are not refunded/iu);
      expect(body).toContain('active zone');
      expect(body).toContain('optional');
      expect(body).toContain('DigiLocker');
      expect(body).not.toMatch(
        /DigiLocker integration will|not live yet|Aadhaar verification is optional/iu,
      );
      expect(body).toContain('mandatory before buying a lead pack, not before owner approval');
      expect(body).toContain('The owner can approve any vendor at any time');
      expect(body).not.toContain('purchasing unlocks after profile approval');
      expect(body).toContain('about 2 minutes');
      expect(body).toContain('Need help?');
      expect(body).toContain('only checks the name');
      expect(body).toContain('the Aadhaar number is never shown to anyone');
      expect(body).toContain('auto-verified when entered');
      expect(body).toContain('GST never blocks buying a pack');
      expect(body).toContain('GST verified');
      expect(body).toContain('Your credits never expire, so nothing is lost while you wait.');
      expect(body).toContain('Thank you for joining QuickFurno!');
      expect(body).toContain('start lead delivery at the earliest');
      expect(body).toContain("You'll get a WhatsApp alert for every new lead.");
      expect(body).toContain('Har nayi lead ka WhatsApp alert aayega.');
      expect(body).not.toMatch(
        /10, 20 or 30|expected time to deliver its leads|not an expiry date/iu,
      );
      expect(body).toContain('Never quote delivery dates, days');
      expect(body).toContain('Starter 20 for steady work');
      expect(body).toContain('Growth 40 to grow faster');
      expect(body).toContain('Pro 60 as best value');
      expect(body).toContain('Intro 5 as best to start or test lead quality');
      expect(body).toContain('conditional examples, NOT live prices');
      expect(body).toContain('fresh Core catalogue independently confirms');
      expect(body).toContain('OTP-verified homeowners');
      expect(body).toContain('no yearly contract');
      expect(body).toContain(
        'High-budget lead priority and free site-visit scheduling are not built or available',
      );
      expect(body).toContain('Homeowners usually compare a few vendors before they finalise.');
      expect(body).toContain("Your money won't go to waste.");
      expect(body).toContain('returns your lead credit or gives you a replacement lead.');
      expect(body).toContain('without promising or refusing a cash refund');
      expect(body).not.toContain('NEEDS_OWNER_APPROVAL');
    }
  });

  it('retains the numeric sharing statement only in the client consent record', () => {
    const candidate = read('riya.v2.REVIEW_REQUIRED.json') as {
      records: { id: string; text: string }[];
    };
    expect(
      candidate.records.filter((r) => /up to (?:3|three)/iu.test(r.text)).map((r) => r.id),
    ).toEqual(['riya.quickfurno.v2.faq.consent']);
    expect(candidate.records.find((r) => r.id.endsWith('.consent'))?.text).toContain(
      'up to 3 verified vendors',
    );
  });

  it('keeps the original Riya candidate accepted by the unchanged v1 pin', () => {
    expect(inspectAgentKnowledgeCandidate(read('riya.REVIEW_REQUIRED.json')).recordCount).toBe(11);
  });
});
