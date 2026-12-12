import { z } from 'zod';
import { JARVIS_V1_PRODUCTION_AGENTS } from '@qf-jarvis/jarvis-v1-production-profile';

export const MODEL_TURN_USAGE_DEFAULT_ENABLED = false;
const tokens = z.number().int().min(0).max(10_000_000);
const count = z.number().int().min(0).max(1_000_000);
const nanos = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const agent = z.enum(JARVIS_V1_PRODUCTION_AGENTS);
const tier = z.enum(['LUNA', 'SOL']);
const model = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u);
// The reviewed composition must inject the model pins from its existing certified release.
// The meter owns no provider selection or provider dependency.
const approvedModelsSchema = z
  .strictObject({ LUNA: model, SOL: model })
  .refine((pins) => pins.LUNA !== pins.SOL);
const priceRevision = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,100}$/u)
  .refine((s) => s !== 'UNPRICED');
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine((s) => {
    const value = Date.parse(s + 'T00:00:00.000Z');
    return Number.isFinite(value) && new Date(value).toISOString().slice(0, 10) === s;
  });
const usageSchema = z
  .strictObject({
    tier,
    model,
    inputTokens: tokens.nullable(),
    cachedInputTokens: tokens.nullable(),
    outputTokens: tokens.nullable(),
    latencyMs: z.number().int().min(0).max(300_000),
    outcome: z.enum(['COMPLETED', 'FAILED']),
  })
  .refine(
    (x) =>
      x.cachedInputTokens === null ||
      (x.inputTokens !== null && x.cachedInputTokens <= x.inputTokens),
  );

const rate = z
  .strictObject({
    tier,
    model,
    inputNanoUsdPerToken: nanos.max(1_000_000),
    cachedNanoUsdPerToken: nanos.max(1_000_000),
    outputNanoUsdPerToken: nanos.max(1_000_000),
  })
  .refine((x) => x.cachedNanoUsdPerToken <= x.inputNanoUsdPerToken);
const rateCardSchema = z.strictObject({
  revision: priceRevision,
  rates: z
    .array(rate)
    .min(1)
    .max(2)
    .refine((x) => new Set(x.map((r) => r.tier)).size === x.length),
});
const turnRow = z
  .strictObject({
    dayIst: day,
    agent,
    tier,
    model,
    pricingRevision: priceRevision.nullable(),
    invocations: count,
    failedInvocations: count,
    inputTokens: nanos,
    cachedInputTokens: nanos,
    outputTokens: nanos,
    tokenReportedInvocations: count,
    cacheReportedInvocations: count,
    estimatedNanoUsd: nanos,
    costReportedInvocations: count,
    upperEstimateInvocations: count,
    latencyMs: nanos,
  })
  .refine(
    (r) =>
      r.failedInvocations <= r.invocations &&
      r.tokenReportedInvocations <= r.invocations &&
      r.cacheReportedInvocations <= r.tokenReportedInvocations &&
      r.cachedInputTokens <= r.inputTokens &&
      r.costReportedInvocations <= r.tokenReportedInvocations &&
      r.upperEstimateInvocations <= r.costReportedInvocations &&
      (r.pricingRevision !== null || r.costReportedInvocations === 0),
  );
export type ModelTurnUsageRow = z.infer<typeof turnRow>;
const add = (a: number, b: number) => Math.min(Number.MAX_SAFE_INTEGER, a + b);
const group = (r: ModelTurnUsageRow) =>
  JSON.stringify([r.dayIst, r.agent, r.tier, r.model, r.pricingRevision]);

function combine(a: ModelTurnUsageRow, b: ModelTurnUsageRow): ModelTurnUsageRow {
  return {
    dayIst: a.dayIst,
    agent: a.agent,
    tier: a.tier,
    model: a.model,
    pricingRevision: a.pricingRevision,
    invocations: add(a.invocations, b.invocations),
    failedInvocations: add(a.failedInvocations, b.failedInvocations),
    inputTokens: add(a.inputTokens, b.inputTokens),
    cachedInputTokens: add(a.cachedInputTokens, b.cachedInputTokens),
    outputTokens: add(a.outputTokens, b.outputTokens),
    tokenReportedInvocations: add(a.tokenReportedInvocations, b.tokenReportedInvocations),
    cacheReportedInvocations: add(a.cacheReportedInvocations, b.cacheReportedInvocations),
    estimatedNanoUsd: add(a.estimatedNanoUsd, b.estimatedNanoUsd),
    costReportedInvocations: add(a.costReportedInvocations, b.costReportedInvocations),
    upperEstimateInvocations: add(a.upperEstimateInvocations, b.upperEstimateInvocations),
    latencyMs: add(a.latencyMs, b.latencyMs),
  };
}

/** Closed parser for persisted WO-3 daily aggregates; row group membership
 * is not a unique turn count across tiers or pricing revisions. */
export const dailyModelUsageRowSchema = turnRow
  .safeExtend({
    turns: count,
  })
  .refine(
    (r) =>
      r.turns > 0 &&
      r.turns <= r.invocations &&
      r.invocations <= r.turns * 32 &&
      (r.costReportedInvocations !== 0 || r.estimatedNanoUsd === 0) &&
      (r.tokenReportedInvocations !== 0 || (r.inputTokens === 0 && r.outputTokens === 0)) &&
      (r.cacheReportedInvocations !== 0 || r.cachedInputTokens === 0),
  );

export interface DailyModelUsageRow extends ModelTurnUsageRow {
  readonly turns: number;
}

/** Pure aggregation. No raw request, reply, subject, run identifier, or provider object is accepted. */
export function aggregateDailyModelUsage(
  input: readonly unknown[],
  approvedModels: unknown,
): readonly DailyModelUsageRow[] {
  const pins = approvedModelsSchema.parse(approvedModels);
  if (input.length > 100_000) throw new Error('daily-usage-limit');
  const grouped = new Map<string, DailyModelUsageRow>();
  for (const value of input) {
    const row = turnRow.parse(value);
    if (row.model !== pins[row.tier]) throw new Error('usage-model-pin-refused');
    const key = group(row);
    const old = grouped.get(key);
    grouped.set(
      key,
      old === undefined ? { ...row, turns: 1 } : { ...combine(old, row), turns: add(old.turns, 1) },
    );
  }
  return Object.freeze([...grouped.values()].map((row) => Object.freeze(row)));
}

/** Create one counter per authenticated turn; record only normalized provider counters.
 * No storage or live worker registration. Pricing is an explicitly injected approved catalog
 * revision, never guessed or obtained from a user message. Unknown usage stays unknown via counts.
 */
export function createModelTurnUsage(config: {
  readonly enabled?: boolean;
  readonly agent: z.infer<typeof agent>;
  readonly startedAt: string;
  readonly rateCard?: unknown;
  readonly approvedModels: unknown;
}) {
  if (config.enabled !== true) return undefined;
  const owner = agent.parse(config.agent);
  const pins = approvedModelsSchema.parse(config.approvedModels);
  const ms = Date.parse(config.startedAt);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== config.startedAt)
    throw new Error('usage-start-invalid');
  const dayIst = day.parse(new Date(ms + 330 * 60000).toISOString().slice(0, 10));
  const pricing = config.rateCard === undefined ? undefined : rateCardSchema.parse(config.rateCard);
  if (pricing?.rates.some((r) => r.model !== pins[r.tier]))
    throw new Error('usage-rate-model-pin-refused');
  const rows = new Map<string, ModelTurnUsageRow>();
  let recorded = 0;
  let finished = false;
  return Object.freeze({
    record(input: unknown): boolean {
      if (finished || recorded >= 32) return false;
      const parsed = usageSchema.safeParse(input);
      if (!parsed.success) return false;
      const u = parsed.data;
      if (u.model !== pins[u.tier]) return false;
      const rate = pricing?.rates.find((r) => r.tier === u.tier && r.model === u.model);
      const tokenReported = u.inputTokens !== null && u.outputTokens !== null;
      const cached = u.cachedInputTokens ?? 0;
      const costReported = rate !== undefined && u.inputTokens !== null && u.outputTokens !== null;
      const cost =
        rate !== undefined && u.inputTokens !== null && u.outputTokens !== null
          ? (u.inputTokens - cached) * rate.inputNanoUsdPerToken +
            cached * rate.cachedNanoUsdPerToken +
            u.outputTokens * rate.outputNanoUsdPerToken
          : 0;
      const row = turnRow.parse({
        dayIst,
        agent: owner,
        tier: u.tier,
        model: u.model,
        pricingRevision: rate === undefined ? null : pricing?.revision,
        invocations: 1,
        failedInvocations: u.outcome === 'FAILED' ? 1 : 0,
        inputTokens: u.inputTokens ?? 0,
        cachedInputTokens: cached,
        outputTokens: u.outputTokens ?? 0,
        tokenReportedInvocations: tokenReported ? 1 : 0,
        cacheReportedInvocations: tokenReported && u.cachedInputTokens !== null ? 1 : 0,
        estimatedNanoUsd: cost,
        costReportedInvocations: costReported ? 1 : 0,
        upperEstimateInvocations: costReported && u.cachedInputTokens === null ? 1 : 0,
        latencyMs: u.latencyMs,
      });
      const key = group(row);
      const old = rows.get(key);
      rows.set(key, old === undefined ? row : combine(old, row));
      recorded++;
      return true;
    },
    finish(): readonly ModelTurnUsageRow[] {
      if (finished) return [];
      finished = true;
      return Object.freeze([...rows.values()].map((r) => Object.freeze(r)));
    },
  });
}
