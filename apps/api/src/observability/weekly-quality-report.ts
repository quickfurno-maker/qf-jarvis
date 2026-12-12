import { z } from 'zod';
import { JARVIS_V1_PRODUCTION_AGENTS } from '@qf-jarvis/jarvis-v1-production-profile';
import { dailyModelUsageRowSchema } from './model-turn-usage.js';

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine((value) => {
    const ms = Date.parse(value + 'T00:00:00.000Z');
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
  });
const agent = z.enum(JARVIS_V1_PRODUCTION_AGENTS);
const instant = z.iso
  .datetime({ precision: 3 })
  .refine((value) => new Date(Date.parse(value)).toISOString() === value);
const ref = z.string().regex(/^[A-Za-z0-9._:/-]{1,200}$/u);
const dailyCoverageSchema = z
  .strictObject({
    dayIst: day,
    agent,
    observedTurns: count,
    usageCoveredTurns: count,
    fallbackKnownTurns: count,
    fallbackTurns: count,
    needsTeamKnownTurns: count,
    needsTeamTurns: count,
  })
  .refine(
    (r) =>
      r.usageCoveredTurns <= r.observedTurns &&
      r.fallbackKnownTurns <= r.observedTurns &&
      r.fallbackTurns <= r.fallbackKnownTurns &&
      r.needsTeamKnownTurns <= r.observedTurns &&
      r.needsTeamTurns <= r.needsTeamKnownTurns,
  );
const evaluationSchema = z
  .strictObject({
    agent,
    sourceHeadSha: z.string().regex(/^[0-9a-f]{40}$/u),
    suiteId: ref,
    caseSetDigest: z.string().regex(/^[0-9a-f]{64}$/u),
    evidenceRef: ref,
    completedAt: instant,
    synthetic: z.boolean(),
    passed: count,
    failed: count,
  })
  .refine((r) => Number.isSafeInteger(r.passed + r.failed) && r.passed + r.failed > 0);
export const weeklyQualityInputSchema = z.strictObject({
  protocol: z.literal('qfj.weekly-quality-input.v1'),
  weekStartIst: day,
  usageRows: z.array(dailyModelUsageRowSchema).max(10_000),
  dailyCoverage: z.array(dailyCoverageSchema).max(21),
  evaluations: z.array(evaluationSchema).max(1_000),
});
const sum = (values: readonly number[]) => {
  let result = 0;
  for (const n of values) {
    result += n;
    if (!Number.isSafeInteger(result)) throw new Error('weekly-report-overflow');
  }
  return result;
};
const ratio = (part: number, total: number) => (total > 0 ? part / total : null);
const unique = (keys: readonly string[]) => new Set(keys).size === keys.length;
export function weeklyIstWindow(weekStartIst: string) {
  day.parse(weekStartIst);
  const start = Date.parse(weekStartIst + 'T00:00:00.000Z');
  if (new Date(start).getUTCDay() !== 1) throw new Error('week-must-start-monday-ist');
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(start + i * DAY_MS).toISOString().slice(0, 10),
  );
  return Object.freeze({
    startIst: weekStartIst + 'T00:00:00+05:30',
    endIst: new Date(start + 7 * DAY_MS).toISOString().slice(0, 10) + 'T00:00:00+05:30',
    startUtc: new Date(start - IST_OFFSET_MS).toISOString(),
    endUtc: new Date(start + 7 * DAY_MS - IST_OFFSET_MS).toISOString(),
    days: Object.freeze(days),
  });
}
/** Pure report from already-authorized aggregates. Never infer unique turns
 * by summing model/pricing groups; a turn may be counted in several groups. */
export function buildWeeklyQualityReport(raw: unknown, approvedModels: unknown) {
  const modelRef = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u);
  const pins = z
    .strictObject({ LUNA: modelRef, SOL: modelRef })
    .refine((p) => p.LUNA !== p.SOL)
    .parse(approvedModels);
  const input = weeklyQualityInputSchema.parse(raw);
  const window = weeklyIstWindow(input.weekStartIst);
  const days = new Set(window.days);
  if (
    input.usageRows.some((r) => !days.has(r.dayIst) || r.model !== pins[r.tier]) ||
    input.dailyCoverage.some((r) => !days.has(r.dayIst)) ||
    input.evaluations.some((r) => r.completedAt < window.startUtc || r.completedAt >= window.endUtc)
  )
    throw new Error('weekly-report-window-or-model-refused');
  if (
    !unique(
      input.usageRows.map((r) =>
        JSON.stringify([r.dayIst, r.agent, r.tier, r.model, r.pricingRevision]),
      ),
    ) ||
    !unique(input.dailyCoverage.map((r) => r.dayIst + ':' + r.agent)) ||
    !unique(
      input.evaluations.map((r) =>
        JSON.stringify([r.agent, r.suiteId, r.evidenceRef, r.sourceHeadSha]),
      ),
    )
  )
    throw new Error('weekly-report-duplicate');
  const agents = JARVIS_V1_PRODUCTION_AGENTS.map((name) => {
    const usage = input.usageRows.filter((r) => r.agent === name);
    const coverage = input.dailyCoverage.filter((r) => r.agent === name);
    for (const entry of coverage) {
      const rows = usage.filter((r) => r.dayIst === entry.dayIst);
      const memberships = sum(rows.map((r) => r.turns));
      const maxGroup = Math.max(0, ...rows.map((r) => r.turns));
      // Exact unique covered turns are supplied separately. Group membership
      // counts must bracket that value, but cannot determine it.
      if (maxGroup > entry.usageCoveredTurns || memberships < entry.usageCoveredTurns)
        throw new Error('weekly-report-turn-coverage-inconsistent');
    }
    const missingDays = window.days.filter((d) => !coverage.some((r) => r.dayIst === d));
    const totalKnown = sum(coverage.map((r) => r.observedTurns));
    const covered = sum(coverage.map((r) => r.usageCoveredTurns));
    const completeDays = missingDays.length === 0;
    const usageComplete = completeDays && covered === totalKnown;
    const invocations = sum(usage.map((r) => r.invocations));
    const tokenReported = sum(usage.map((r) => r.tokenReportedInvocations));
    const cacheReported = sum(usage.map((r) => r.cacheReportedInvocations));
    const inputTokens = sum(usage.map((r) => r.inputTokens));
    const cachedTokens = sum(usage.map((r) => r.cachedInputTokens));
    const costReported = sum(usage.map((r) => r.costReportedInvocations));
    const upperEstimate = sum(usage.map((r) => r.upperEstimateInvocations));
    const knownCost = sum(usage.map((r) => r.estimatedNanoUsd));
    const fallbackKnown = sum(coverage.map((r) => r.fallbackKnownTurns));
    const fallback = sum(coverage.map((r) => r.fallbackTurns));
    const teamKnown = sum(coverage.map((r) => r.needsTeamKnownTurns));
    const team = sum(coverage.map((r) => r.needsTeamTurns));
    const luna = sum(usage.filter((r) => r.tier === 'LUNA').map((r) => r.invocations));
    const sol = sum(usage.filter((r) => r.tier === 'SOL').map((r) => r.invocations));
    const costStatus =
      costReported === 0
        ? 'MISSING'
        : !usageComplete || costReported !== invocations
          ? 'PARTIAL'
          : upperEstimate > 0
            ? 'UPPER_ESTIMATE'
            : 'COMPLETE_ESTIMATE';
    return {
      agent: name,
      turns: completeDays ? totalKnown : null,
      observedTurnsOnReportedDays: coverage.length === 0 ? null : totalKnown,
      coverageDays: coverage.length,
      missingCoverageDays: missingDays,
      usageCoveredTurnsOnReportedDays: coverage.length === 0 ? null : covered,
      missingUsageTurnsOnReportedDays: coverage.length === 0 ? null : totalKnown - covered,
      usageCoverageOnReportedDays: ratio(covered, totalKnown),
      usageComplete,
      recordedInvocations: invocations,
      modelInvocationShare: { LUNA: ratio(luna, invocations), SOL: ratio(sol, invocations) },
      modelInvocations: { LUNA: luna, SOL: sol },
      failedInvocations: sum(usage.map((r) => r.failedInvocations)),
      recordedInputTokens: inputTokens,
      recordedCachedTokens: cachedTokens,
      recordedOutputTokens: sum(usage.map((r) => r.outputTokens)),
      tokenReportedInvocations: tokenReported,
      missingTokenUsageInvocations: invocations - tokenReported,
      cacheReportedInvocations: cacheReported,
      missingCacheUsageInvocations: invocations - cacheReported,
      cachedInputTokenShare:
        usageComplete && cacheReported === invocations ? ratio(cachedTokens, inputTokens) : null,
      estimatedCost: {
        status: costStatus,
        knownNanoUsd: costReported > 0 ? knownCost : null,
        knownUsd: costReported > 0 ? knownCost / 1_000_000_000 : null,
        pricedInvocations: costReported,
        unpricedInvocations: invocations - costReported,
        upperEstimateInvocations: upperEstimate,
      },
      fallback: {
        knownTurns: fallbackKnown,
        count: fallback,
        rate: completeDays && fallbackKnown === totalKnown ? ratio(fallback, fallbackKnown) : null,
        knownTurnRate: ratio(fallback, fallbackKnown),
        missingOnReportedDays: coverage.length === 0 ? null : totalKnown - fallbackKnown,
      },
      needsTeam: {
        knownTurns: teamKnown,
        count: team,
        rate: completeDays && teamKnown === totalKnown ? ratio(team, teamKnown) : null,
        knownTurnRate: ratio(team, teamKnown),
        missingOnReportedDays: coverage.length === 0 ? null : totalKnown - teamKnown,
      },
      evaluationRuns: input.evaluations
        .filter((r) => r.agent === name)
        .map((r) => ({ ...r, passRate: ratio(r.passed, r.passed + r.failed) })),
    };
  });
  return Object.freeze({ protocol: 'qfj.weekly-quality-report.v1' as const, window, agents });
}
