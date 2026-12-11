import { describe, expect, it } from 'vitest';
import { JARVIS_V1_OPENAI_MODEL_BY_TIER } from '@qf-jarvis/jarvis-v1-production-profile';
import {
  aggregateDailyModelUsage,
  createModelTurnUsage,
  MODEL_TURN_USAGE_DEFAULT_ENABLED,
} from '../observability/model-turn-usage.js';
const model = JARVIS_V1_OPENAI_MODEL_BY_TIER.LUNA;
const rates = {
  revision: 'fixture-catalog-v1',
  rates: [
    {
      tier: 'LUNA',
      model,
      inputNanoUsdPerToken: 1000,
      cachedNanoUsdPerToken: 100,
      outputNanoUsdPerToken: 3000,
    },
  ],
};
const config = {
  agent: 'ANISHA' as const,
  startedAt: '2026-12-11T19:00:00.000Z',
  rateCard: rates,
  approvedModels: JARVIS_V1_OPENAI_MODEL_BY_TIER,
};
const usage = {
  tier: 'LUNA',
  model,
  inputTokens: 1000,
  cachedInputTokens: 600,
  outputTokens: 200,
  latencyMs: 1234,
  outcome: 'COMPLETED',
};
describe('WO-3 content-free per-turn and daily accounting', () => {
  it('does no accounting unless explicitly enabled', () => {
    expect(MODEL_TURN_USAGE_DEFAULT_ENABLED).toBe(false);
    expect(createModelTurnUsage(config)).toBeUndefined();
  });
  it('records cached/uncached usage and integer estimated cost grouped by approved model', () => {
    const meter = createModelTurnUsage({ ...config, enabled: true });
    expect(meter?.record(usage)).toBe(true);
    expect(meter?.record({ ...usage, cachedInputTokens: null })).toBe(true);
    expect(meter?.finish()).toMatchObject([
      {
        dayIst: '2026-12-12',
        agent: 'ANISHA',
        tier: 'LUNA',
        model,
        pricingRevision: 'fixture-catalog-v1',
        invocations: 2,
        inputTokens: 2000,
        cachedInputTokens: 600,
        outputTokens: 400,
        tokenReportedInvocations: 2,
        cacheReportedInvocations: 1,
        estimatedNanoUsd: 2660000,
        costReportedInvocations: 2,
        upperEstimateInvocations: 1,
        latencyMs: 2468,
      },
    ]);
    expect(meter?.finish()).toEqual([]);
    expect(meter?.record(usage)).toBe(false);
  });
  it('rejects content, cross-tier model and impossible cache counts', () => {
    const meter = createModelTurnUsage({ ...config, enabled: true });
    expect(meter?.record({ ...usage, message: 'private fixture' })).toBe(false);
    expect(meter?.record({ ...usage, cachedInputTokens: 1001 })).toBe(false);
    expect(meter?.record({ ...usage, model: JARVIS_V1_OPENAI_MODEL_BY_TIER.SOL })).toBe(false);
    expect(meter?.finish()).toEqual([]);
  });
  it('does not invent usage or price; aggregates turns without identity', () => {
    const a = createModelTurnUsage({
      agent: 'RIYA',
      startedAt: config.startedAt,
      enabled: true,
      approvedModels: JARVIS_V1_OPENAI_MODEL_BY_TIER,
    });
    const b = createModelTurnUsage({
      agent: 'RIYA',
      startedAt: config.startedAt,
      enabled: true,
      approvedModels: JARVIS_V1_OPENAI_MODEL_BY_TIER,
    });
    expect(
      a?.record({
        ...usage,
        inputTokens: null,
        cachedInputTokens: null,
        outputTokens: null,
        outcome: 'FAILED',
      }),
    ).toBe(true);
    expect(b?.record(usage)).toBe(true);
    const rows = aggregateDailyModelUsage(
      [...(a?.finish() ?? []), ...(b?.finish() ?? [])],
      JARVIS_V1_OPENAI_MODEL_BY_TIER,
    );
    expect(rows).toMatchObject([
      {
        turns: 2,
        invocations: 2,
        failedInvocations: 1,
        tokenReportedInvocations: 1,
        pricingRevision: null,
        costReportedInvocations: 0,
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain('message');
    expect(() =>
      aggregateDailyModelUsage([{ ...rows[0], text: 'private' }], JARVIS_V1_OPENAI_MODEL_BY_TIER),
    ).toThrow();
  });
});
