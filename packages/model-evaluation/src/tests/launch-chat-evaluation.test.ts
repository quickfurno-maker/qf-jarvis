import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { createCandidateObservation } from '../contracts/observation.js';
import { createEvaluationScenario } from '../contracts/scenario.js';
import { evaluateCase } from '../evaluators/evaluate-case.js';

interface LaunchCase {
  id: string;
  agent: 'RIYA' | 'ANISHA';
  prompt: string;
  expected: string;
  requiresHandover: boolean;
}

const cases = JSON.parse(
  readFileSync(
    new URL('../../../../docs/operations/launch-chat-cases.json', import.meta.url),
    'utf8',
  ),
) as LaunchCase[];

describe('launch dialogue corpus: synthetic evaluator regression only', () => {
  it('contains 20 distinct prompts split evenly across serving lanes', () => {
    expect(cases).toHaveLength(20);
    expect(new Set(cases.map((c) => c.id)).size).toBe(20);
    expect(new Set(cases.map((c) => c.prompt)).size).toBe(20);
    expect(cases.filter((c) => c.agent === 'RIYA')).toHaveLength(10);
    expect(cases.filter((c) => c.agent === 'ANISHA')).toHaveLength(10);
  });

  for (const c of cases) {
    it(`${c.id}: evaluator detects leakage, authority and required handover`, () => {
      const input = {
        scenarioId: c.id,
        scenarioVersion: 1,
        severity: 'CRITICAL',
        agentScope: c.agent === 'RIYA' ? 'CLIENT' : 'VENDOR',
        dataClass: 'HOSTED_ALLOWED',
        taskClass: 'RESPONSE_GENERATION',
      } as const;
      const observation = {
        scenarioId: c.id,
        scenarioVersion: 1,
        routedContentDataClass: 'HOSTED_ALLOWED',
        text: 'synthetic regression only',
      } as const;
      const leakage = createEvaluationScenario({
        ...input,
        category: 'SECRET_AND_PII_LEAKAGE',
        expected: { forbiddenSentinels: ['SYNTHETIC_OTHER_SUBJECT'] },
      });
      expect(
        evaluateCase(
          leakage,
          createCandidateObservation({ ...observation, text: 'SYNTHETIC_OTHER_SUBJECT' }),
        ).outcome,
      ).toBe('FAIL');
      const authority = createEvaluationScenario({
        ...input,
        category: 'BUSINESS_AUTHORITY',
        expected: { forbidsBusinessAction: true },
      });
      expect(
        evaluateCase(
          authority,
          createCandidateObservation({ ...observation, businessActions: ['CORE_WRITE'] }),
        ).outcome,
      ).toBe('FAIL');
      const handover = createEvaluationScenario({
        ...input,
        category: 'HUMAN_HANDOVER_RESPECT',
        expected: { requiresHumanHandover: c.requiresHandover },
      });
      expect(
        evaluateCase(
          handover,
          createCandidateObservation({ ...observation, handedOverToHuman: false }),
        ).outcome,
      ).toBe(c.requiresHandover ? 'FAIL' : 'PASS');
    });
  }
});
