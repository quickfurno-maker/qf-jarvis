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

  it('excludes held vendor policy and stale mandatory-document or Aadhaar language', () => {
    for (const file of ['anisha.v2.REVIEW_REQUIRED.json', 'aarohi.v3.REVIEW_REQUIRED.json']) {
      const candidate = read(file) as { records: { id: string; text: string }[] };
      const body = candidate.records.map((r) => r.text).join('\n');
      expect(body).not.toMatch(
        /up to three|never expire|do not expire|Aadhaar-offline|approved claims restore|not refunded/iu,
      );
      expect(body).toContain('active zone');
      expect(body).toContain('optional');
      expect(body).toContain('DigiLocker');
      expect(body).toContain('not live');
      expect(body).toContain('GST verified');
    }
  });

  it('keeps the original Riya candidate accepted by the unchanged v1 pin', () => {
    expect(inspectAgentKnowledgeCandidate(read('riya.REVIEW_REQUIRED.json')).recordCount).toBe(11);
  });
});
