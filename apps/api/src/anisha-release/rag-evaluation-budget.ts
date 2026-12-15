/** Operator-only budget. Reservations are never returned after a failed or
 * timed-out request because it may still have been billed. Rates are pinned
 * conservative uncached ceilings, not a claim about the provider invoice. */
export const ANISHA_EVAL_INPUT_TOKENS = 16_384;
export const ANISHA_EVAL_OUTPUT_TOKENS = 1_024;
export const ANISHA_EVAL_EMBED_TOKENS = 8_192;
export const ANISHA_EVAL_RATES = Object.freeze({
  LUNA: { input: 0.1, output: 0.5 },
  SOL: { input: 2, output: 10 },
  EMBEDDING: { input: 0.02, output: 0 },
});
type Call = keyof typeof ANISHA_EVAL_RATES;
function reservation(kind: Call): number {
  const rate = ANISHA_EVAL_RATES[kind];
  // USD per million tokens equals micro-USD per token. Round up, never down.
  return Math.ceil(
    rate.input * (kind === 'EMBEDDING' ? ANISHA_EVAL_EMBED_TOKENS : ANISHA_EVAL_INPUT_TOKENS) +
      rate.output * (kind === 'EMBEDDING' ? 0 : ANISHA_EVAL_OUTPUT_TOKENS),
  );
}
export function createAnishaEvaluationBudget(caseCount: number, capMicroUsd: number) {
  if (
    !Number.isSafeInteger(caseCount) ||
    caseCount < 1 ||
    caseCount > 100 ||
    !Number.isSafeInteger(capMicroUsd) ||
    capMicroUsd < 1
  )
    throw new Error('anisha-evaluation-budget-refused');
  const maximumMicroUsd =
    caseCount * (reservation('LUNA') + reservation('SOL') + 2 * reservation('EMBEDDING'));
  if (maximumMicroUsd > capMicroUsd) throw new Error('anisha-evaluation-cap-too-low');
  const attempts = { LUNA: 0, SOL: 0, EMBEDDING: 0 };
  let reservedMicroUsd = 0;
  return Object.freeze({
    maximumMicroUsd,
    reserve(kind: Call) {
      const limit = caseCount * (kind === 'EMBEDDING' ? 2 : 1);
      const next = reservedMicroUsd + reservation(kind);
      if (attempts[kind] >= limit || next > maximumMicroUsd || next > capMicroUsd)
        throw new Error('anisha-evaluation-budget-exhausted');
      attempts[kind]++;
      reservedMicroUsd = next;
    },
    snapshot() {
      return { attempts: { ...attempts }, reservedMicroUsd, maximumMicroUsd, capMicroUsd };
    },
  });
}
