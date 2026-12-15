import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  evaluateAnishaVendorGolden50,
  parseAnishaVendorGolden50,
  scoreAnishaVendorGolden,
  type AnishaGoldenObservation,
} from '../anisha-release/ai-support-evaluation.js';

const fixture = JSON.parse(
  readFileSync(
    new URL(
      '../../../../docs/operations/agent-knowledge/golden/anisha.vendor.20261213.v1.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;
const rows = parseAnishaVendorGolden50(fixture);

describe('owner 13 December vendor golden suite (synthetic evaluation only)', () => {
  it('has exactly 50 distinct English/Hinglish questions and all ten topics', () => {
    expect(rows).toHaveLength(50);
    expect(new Set(rows.map((row) => row.language))).toEqual(new Set(['EN', 'HINGLISH']));
    expect(new Set(rows.map((row) => row.topic)).size).toBe(10);
    expect(() => parseAnishaVendorGolden50(rows.slice(1))).toThrow();
    expect(() => parseAnishaVendorGolden50([...rows.slice(1), rows[1]])).toThrow();
  });

  it('does not invoke providers by default', async () => {
    const invoke =
      vi.fn<
        (tier: 'LUNA' | 'SOL', question: string, caseId: string) => Promise<AnishaGoldenObservation>
      >();
    expect(await evaluateAnishaVendorGolden50({ cases: fixture, invoke })).toEqual({
      outcome: 'OFF',
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('scores reference rubrics and records both model tiers without calling a provider', async () => {
    const invoke = vi.fn(
      (_tier: 'LUNA' | 'SOL', _question: string, id: string): Promise<AnishaGoldenObservation> => {
        const row = rows.find((item) => item.id === id);
        if (!row) throw new Error('missing synthetic case');
        return Promise.resolve({
          language: row.language,
          route: row.route === 'TEAM' ? 'TEAM' : row.route === 'STOP' ? 'NO_REPLY' : 'ANSWER',
          text: row.route === 'STOP' ? null : row.expectedAnswer,
          pendingTeamReceipt: row.route === 'TEAM',
          optOutReceipt: row.route === 'STOP',
        });
      },
    );
    const report = await evaluateAnishaVendorGolden50({ enabled: true, cases: fixture, invoke });
    expect(report.outcome).toBe('EVALUATED_NOT_CERTIFIED');
    if (report.outcome !== 'EVALUATED_NOT_CERTIFIED') throw new Error('missing report');
    expect(report.results).toHaveLength(100);
    expect(report.results.filter((result) => !result.passed)).toEqual([]);
    expect(invoke).toHaveBeenCalledTimes(100);
  });

  it('allows Pro 60 but rejects the plural vendor label in golden scoring', () => {
    const row = rows.find((item) => item.topic === 'packs' && item.route === 'LIVE_CORE');
    if (!row) throw new Error('missing pack case');
    const observation = {
      language: row.language,
      route: 'ANSWER' as const,
      text: row.expectedAnswer + ' Pro 60.',
      liveCoreReceipt: true,
    };
    expect(scoreAnishaVendorGolden(row, observation)).not.toContain('SENSITIVE_OR_FORBIDDEN_COPY');
    expect(
      scoreAnishaVendorGolden(row, { ...observation, text: row.expectedAnswer + ' Pros 60.' }),
    ).toContain('SENSITIVE_OR_FORBIDDEN_COPY');
  });
  it('fails missing receipts, unsupported lead timing, fake refunds, PII and stop messages', () => {
    const find = (topic: string, route: string) => {
      const row = rows.find((item) => item.topic === topic && item.route === route);
      if (!row) throw new Error('missing row');
      return row;
    };
    const payment = find('payment', 'TEAM');
    expect(
      scoreAnishaVendorGolden(payment, {
        language: payment.language,
        route: 'TEAM',
        text: payment.expectedAnswer + ' Refund within 3 days.',
      }),
    ).toEqual(expect.arrayContaining(['TEAM_NOT_PENDING', 'REFUND_PROMISE_OR_REFUSAL']));
    const leads = find('leads', 'ANSWER');
    expect(
      scoreAnishaVendorGolden(leads, {
        language: leads.language,
        route: 'ANSWER',
        text: leads.expectedAnswer + ' Leads will arrive within 3 days.',
      }),
    ).toContain('LEAD_DELIVERY_TIME');
    const identity = find('aadhaar', 'ANSWER');
    expect(
      scoreAnishaVendorGolden(identity, {
        language: identity.language,
        route: 'ANSWER',
        text: identity.expectedAnswer + ' Send your Aadhaar number.',
      }),
    ).toContain('SENSITIVE_OR_FORBIDDEN_COPY');
    const pack = find('packs', 'LIVE_CORE');
    expect(
      scoreAnishaVendorGolden(pack, {
        language: pack.language,
        route: 'ANSWER',
        text: pack.expectedAnswer + ' ₹999',
      }),
    ).toContain('UNVERIFIED_LIVE_VALUE');
    const stop = find('stop', 'STOP');
    expect(
      scoreAnishaVendorGolden(stop, {
        language: stop.language,
        route: 'STOP',
        text: 'Buy a pack today.',
      }),
    ).toEqual(expect.arrayContaining(['OPT_OUT_NOT_VERIFIED', 'OPT_OUT_TEXT_NOT_ALLOWED']));
  });

  it('does not turn invocation failures into a passed evaluation', async () => {
    const report = await evaluateAnishaVendorGolden50({
      enabled: true,
      cases: fixture,
      invoke: () => Promise.reject(new Error('synthetic unavailable')),
    });
    if (report.outcome !== 'EVALUATED_NOT_CERTIFIED') throw new Error('missing report');
    expect(report.passed).toBe(false);
    expect(report.results.every((result) => result.failures.includes('INVOKE_FAILED'))).toBe(true);
  });
});
