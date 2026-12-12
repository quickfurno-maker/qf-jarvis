import { describe, expect, it } from 'vitest';
import { JARVIS_V1_OPENAI_MODEL_BY_TIER as pins } from '@qf-jarvis/jarvis-v1-production-profile';
import {
  aggregateDailyModelUsage,
  createModelTurnUsage,
} from '../observability/model-turn-usage.js';
import {
  buildWeeklyQualityReport,
  weeklyIstWindow,
} from '../observability/weekly-quality-report.js';

const start = '2026-12-07';
const rates = {
  revision: 'fixture-rates',
  rates: [
    {
      tier: 'LUNA',
      model: pins.LUNA,
      inputNanoUsdPerToken: 1000,
      cachedNanoUsdPerToken: 100,
      outputNanoUsdPerToken: 3000,
    },
    {
      tier: 'SOL',
      model: pins.SOL,
      inputNanoUsdPerToken: 2000,
      cachedNanoUsdPerToken: 200,
      outputNanoUsdPerToken: 6000,
    },
  ],
};
function fixture() {
  const meter = createModelTurnUsage({
    enabled: true,
    agent: 'ANISHA',
    startedAt: '2026-12-06T18:30:00.000Z',
    rateCard: rates,
    approvedModels: pins,
  });
  for (const tier of ['LUNA', 'SOL'] as const) {
    expect(
      meter?.record({
        tier,
        model: pins[tier],
        inputTokens: 1000,
        cachedInputTokens: 600,
        outputTokens: 200,
        latencyMs: 100,
        outcome: 'COMPLETED',
      }),
    ).toBe(true);
  }
  const usageRows = aggregateDailyModelUsage(meter?.finish() ?? [], pins);
  const window = weeklyIstWindow(start);
  const dailyCoverage = window.days.map((dayIst, i) => ({
    dayIst,
    agent: 'ANISHA',
    observedTurns: i === 0 ? 1 : 0,
    usageCoveredTurns: i === 0 ? 1 : 0,
    fallbackKnownTurns: i === 0 ? 1 : 0,
    fallbackTurns: 0,
    needsTeamKnownTurns: i === 0 ? 1 : 0,
    needsTeamTurns: i === 0 ? 1 : 0,
  }));
  const evaluations = [
    {
      agent: 'ANISHA',
      sourceHeadSha: 'a'.repeat(40),
      suiteId: 'fixture-eval',
      caseSetDigest: 'b'.repeat(64),
      evidenceRef: 'fixture-evidence',
      completedAt: window.startUtc,
      synthetic: true,
      passed: 4,
      failed: 1,
    },
  ];
  return {
    protocol: 'qfj.weekly-quality-input.v1',
    weekStartIst: start,
    usageRows,
    dailyCoverage,
    evaluations,
  };
}
function anisha(raw: unknown) {
  const row = buildWeeklyQualityReport(raw, pins).agents.find((r) => r.agent === 'ANISHA');
  if (!row) throw new Error('fixture-agent-missing');
  return row;
}
describe('WO-9 content-free weekly quality report', () => {
  it('uses the precise Monday IST inclusive and next Monday exclusive boundary', () => {
    expect(weeklyIstWindow(start)).toMatchObject({
      startIst: '2026-12-07T00:00:00+05:30',
      endIst: '2026-12-14T00:00:00+05:30',
      startUtc: '2026-12-06T18:30:00.000Z',
      endUtc: '2026-12-13T18:30:00.000Z',
    });
    expect(() => weeklyIstWindow('2026-12-08')).toThrow();
    expect(() => weeklyIstWindow('2026-02-30')).toThrow();
  });
  it('counts unique turns separately from the two model invocations', () => {
    const row = anisha(fixture());
    expect(row).toMatchObject({
      turns: 1,
      usageComplete: true,
      recordedInvocations: 2,
      modelInvocationShare: { LUNA: 0.5, SOL: 0.5 },
      cachedInputTokenShare: 0.6,
      estimatedCost: { status: 'COMPLETE_ESTIMATE', knownNanoUsd: 3180000, knownUsd: 0.00318 },
      fallback: { count: 0, rate: 0 },
      needsTeam: { count: 1, rate: 1 },
      evaluationRuns: [{ synthetic: true, passRate: 0.8 }],
    });
    expect(
      buildWeeklyQualityReport(fixture(), pins).agents.find((r) => r.agent === 'AAROHI'),
    ).toMatchObject({
      turns: null,
      observedTurnsOnReportedDays: null,
      usageComplete: false,
      estimatedCost: { status: 'MISSING', knownUsd: null },
      fallback: { rate: null },
      needsTeam: { rate: null },
    });
  });
  it('does not invent unique turns from group rows and shows missing coverage', () => {
    const f = fixture();
    const row = anisha({ ...f, dailyCoverage: [] });
    expect(row).toMatchObject({
      turns: null,
      observedTurnsOnReportedDays: null,
      usageComplete: false,
      recordedInvocations: 2,
      cachedInputTokenShare: null,
      estimatedCost: { status: 'PARTIAL', knownUsd: 0.00318 },
      fallback: { rate: null },
      needsTeam: { rate: null },
    });
    const partial = anisha({
      ...f,
      dailyCoverage: f.dailyCoverage.map((r, i) => (i === 0 ? { ...r, observedTurns: 2 } : r)),
    });
    expect(partial).toMatchObject({
      turns: 2,
      missingUsageTurnsOnReportedDays: 1,
      usageComplete: false,
      fallback: { rate: null, missingOnReportedDays: 1 },
      needsTeam: { rate: null, missingOnReportedDays: 1 },
    });
  });
  it('reports unpriced or missing tokens, never a fabricated estimate', () => {
    const f = fixture();
    const usageRows = f.usageRows.map((r) => ({
      ...r,
      pricingRevision: null,
      costReportedInvocations: 0,
      estimatedNanoUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      tokenReportedInvocations: 0,
      cacheReportedInvocations: 0,
    }));
    const row = anisha({ ...f, usageRows });
    expect(row).toMatchObject({
      estimatedCost: { status: 'MISSING', knownUsd: null, unpricedInvocations: 2 },
      cachedInputTokenShare: null,
      missingTokenUsageInvocations: 2,
      missingCacheUsageInvocations: 2,
    });
  });
  it('marks upper estimates without pretending they are exact', () => {
    const f = fixture();
    const row = anisha({
      ...f,
      usageRows: f.usageRows.map((r) => ({ ...r, upperEstimateInvocations: 1 })),
    });
    expect(row.estimatedCost).toMatchObject({
      status: 'UPPER_ESTIMATE',
      upperEstimateInvocations: 2,
    });
  });
  it('rejects duplicate groups, mismatched model, out-of-week evidence, and private content', () => {
    const f = fixture();
    const first = f.usageRows[0],
      ev = f.evaluations[0],
      day = f.dailyCoverage[0];
    if (!first || !ev || !day) throw new Error('fixture missing');
    for (const input of [
      { ...f, usageRows: [...f.usageRows, first] },
      { ...f, usageRows: [{ ...first, model: pins.SOL }] },
      { ...f, usageRows: [{ ...first, dayIst: '2026-12-14' }] },
      { ...f, usageRows: [{ ...first, message: 'private fixture' }] },
      { ...f, dailyCoverage: [...f.dailyCoverage, day] },
      { ...f, dailyCoverage: f.dailyCoverage.map((r) => ({ ...r, usageCoveredTurns: 0 })) },
      { ...f, evaluations: [{ ...ev, completedAt: '2026-12-13T18:30:00.000Z' }] },
      { ...f, evaluations: [{ ...ev, text: 'private fixture' }] },
      { ...f, evaluations: [ev, ev] },
      { ...f, phone: 'private fixture' },
    ])
      expect(() => buildWeeklyQualityReport(input, pins)).toThrow();
  });
});
