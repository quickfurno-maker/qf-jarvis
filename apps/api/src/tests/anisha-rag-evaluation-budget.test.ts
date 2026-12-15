import { describe, expect, it } from 'vitest';
import { createAnishaEvaluationBudget } from '../anisha-release/rag-evaluation-budget.js';

describe('Anisha paid evaluation budget', () => {
  it('reserves a conservative full uncached matrix before any provider operation', () => {
    const budget = createAnishaEvaluationBudget(100, 5_000_000);
    expect(budget.maximumMicroUsd).toBe(4_548_700);
    expect(budget.snapshot().reservedMicroUsd).toBe(0);
    expect(() => createAnishaEvaluationBudget(100, budget.maximumMicroUsd - 1)).toThrow();
  });
  it('never releases reservations, bounds each tier and counts embeddings separately', () => {
    const budget = createAnishaEvaluationBudget(1, 5_000_000);
    budget.reserve('LUNA');
    expect(() => {
      budget.reserve('LUNA');
    }).toThrow();
    budget.reserve('EMBEDDING');
    budget.reserve('EMBEDDING');
    expect(() => {
      budget.reserve('EMBEDDING');
    }).toThrow();
    budget.reserve('SOL');
    expect(budget.snapshot().reservedMicroUsd).toBe(budget.maximumMicroUsd);
  });
  it.each([0, 101, NaN, 1.5])('refuses invalid matrix size %s', (count) => {
    expect(() => createAnishaEvaluationBudget(count, 5_000_000)).toThrow();
  });
});
