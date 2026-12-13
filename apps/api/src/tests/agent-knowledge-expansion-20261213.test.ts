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
