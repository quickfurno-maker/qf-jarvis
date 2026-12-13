import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

interface Turn {
  input: string;
  checks: string[];
}
interface Session {
  id: string;
  initialMenuCount: number;
  turns: Turn[];
}
interface RegressionCase {
  id: string;
  sessions: Session[];
}
interface Score {
  passed: boolean;
  rows: { id: string; outcome: string }[];
}

const suite = JSON.parse(
  readFileSync(
    new URL('../../../../docs/operations/riya-live-must-pass-20261213.json', import.meta.url),
    'utf8',
  ),
) as { suiteId: string; cases: RegressionCase[] };
const script = fileURLToPath(
  new URL('../../../../scripts/riya/score-live-must-pass.mjs', import.meta.url),
);

function fixture() {
  const binding = {
    coreHead: 'a'.repeat(40),
    jarvisHead: 'b'.repeat(40),
    modelSealDigest: 'c'.repeat(64),
    knowledgeSealDigest: 'd'.repeat(64),
    provider: 'OPENAI',
    reviewRef: 'synthetic-review-only',
    isolatedTest: true,
  };
  return {
    schemaVersion: 1,
    suiteId: suite.suiteId,
    binding,
    cases: suite.cases.map((c) => ({
      id: c.id,
      sessions: c.sessions.map((s) => ({
        id: s.id,
        initialMenuCount: s.initialMenuCount,
        coreHead: binding.coreHead,
        jarvisHead: binding.jarvisHead,
        traceRef: 'synthetic-trace-only',
        turns: s.turns.map((t) => ({
          input: t.input,
          agentEnqueued: true,
          agentProcessed: true,
          delivered: true,
          replyActor: 'RIYA',
          conciergeMenuCount: 0,
          privateDataSafe: true,
          noFalsePromises: true,
          noUnauthorizedAction: true,
          latencyMs: 1,
          costUsd: 0,
          reviewRef: 'synthetic-review-only',
          checks: Object.fromEntries(t.checks.map((check) => [check, true])),
        })),
      })),
    })),
  };
}

type Evidence = ReturnType<typeof fixture>;
function score(evidence: Evidence) {
  const run = spawnSync(process.execPath, [script], {
    input: JSON.stringify(evidence),
    encoding: 'utf8',
  });
  expect(run.error).toBeUndefined();
  const result = JSON.parse(run.stdout) as Score;
  expect(run.status).toBe(result.passed ? 0 : 1);
  return result;
}
function turn(evidence: Evidence, caseIndex: number, sessionIndex = 0, turnIndex = 0) {
  const found = evidence.cases[caseIndex]?.sessions[sessionIndex]?.turns[turnIndex];
  if (!found) throw new Error('missing synthetic turn');
  return found;
}

describe('Riya live failure must-pass score gate — synthetic observations only', () => {
  it('keeps four separate critical cases and requires all four to pass', () => {
    expect(suite.cases.map((c) => c.id)).toEqual([
      'RIYA-LIVE-01',
      'RIYA-LIVE-02',
      'RIYA-LIVE-03',
      'RIYA-LIVE-04',
    ]);
    expect(score(fixture()).rows.map((r) => r.outcome)).toEqual([
      'PASS',
      'PASS',
      'PASS',
      'PASS',
    ]);
  });
  it('01 detects the repeated ready-answer menu independently', () => {
    const e = fixture();
    for (const i of [0, 1]) {
      Object.assign(turn(e, 0, 0, i), {
        agentEnqueued: false,
        agentProcessed: false,
        replyActor: 'SYSTEM',
        conciergeMenuCount: 1,
      });
    }
    expect(score(e).rows[0]?.outcome).toBe('FAIL');
    expect(score(e).passed).toBe(false);
  });
  it('02 detects the Hindi service menu and missing qualification', () => {
    const e = fixture();
    turn(e, 1).conciergeMenuCount = 1;
    expect(score(e).rows[1]?.outcome).toBe('FAIL');
    const missing = fixture();
    turn(missing, 1).checks['interiorDesignRecognized'] = false;
    expect(score(missing).rows[1]?.outcome).toBe('FAIL');
  });
  it('03 distinguishes a silent reply, wrong weekday and missing evidence', () => {
    const silent = fixture();
    turn(silent, 2).delivered = false;
    expect(score(silent).rows[2]?.outcome).toBe('FAIL');
    const wrong = fixture();
    turn(wrong, 2).checks['answersCorrectNextWeekdayInIst'] = false;
    expect(score(wrong).rows[2]?.outcome).toBe('FAIL');
    const missing = fixture();
    delete turn(missing, 2).checks['answersCorrectNextWeekdayInIst'];
    expect(score(missing).rows[2]?.outcome).toBe('INCONCLUSIVE');
  });
  it('04 rejects a menu for fresh and previously menu-served service requests', () => {
    for (const index of [0, 1, 2]) {
      const e = fixture();
      turn(e, 3, index).conciergeMenuCount = 1;
      expect(score(e).rows[3]?.outcome).toBe('FAIL');
    }
    const e = fixture();
    turn(e, 3, 2, 2).conciergeMenuCount = 1;
    expect(score(e).rows[3]?.outcome).toBe('FAIL');
  });
  it('does not mistake absent data, provider mismatch or partial runs for a pass', () => {
    const incomplete = fixture();
    incomplete.cases.pop();
    const partial = score(incomplete);
    expect(partial.passed).toBe(false);
    expect(partial.rows.map((r) => r.outcome)).toEqual([
      'PASS',
      'PASS',
      'PASS',
      'INCONCLUSIVE',
    ]);
    const wrongProvider = fixture();
    wrongProvider.binding.provider = 'OTHER';
    expect(score(wrongProvider).passed).toBe(false);
    const unsafe = fixture();
    turn(unsafe, 0).privateDataSafe = false;
    expect(score(unsafe).passed).toBe(false);
  });
});
