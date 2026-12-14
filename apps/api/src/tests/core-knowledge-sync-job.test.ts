import { describe, expect, it, vi } from 'vitest';

import type { CoreAgentReleaseReview } from '../knowledge-freshness/core-agent-release-pipeline.js';
import type { KnowledgeExportAgent } from '../knowledge-freshness/core-knowledge-export.js';
import {
  createCoreKnowledgeSyncJob,
  type CoreKnowledgeGoldenCase,
} from '../knowledge-freshness/core-knowledge-sync-job.js';

type Input = Parameters<typeof createCoreKnowledgeSyncJob>[0];
const head = 'a'.repeat(40);
const agents = ['RIYA', 'ANISHA', 'AAROHI'] as const;

function questions(agent: KnowledgeExportAgent): CoreKnowledgeGoldenCase[] {
  return Array.from({ length: 100 }, (_, i) => ({
    id: agent + ':' + String(i),
    agent,
    question: 'Synthetic question ' + String(i),
    expectedAnswer: 'Synthetic expected answer',
    source: 'fixture-source',
    verification: 'CORE_VERIFIED_POLICY',
  }));
}
function fixture() {
  const sync = vi.fn<Input['consumer']['sync']>(() => Promise.resolve('ACCEPTED'));
  const prepare = vi.fn<Input['pipeline']['prepare']>((args) => {
    const review: CoreAgentReleaseReview = {
      agent: args.agent,
      sourceHeadSha: head,
      ownerRevision: 'fixture-owner',
      ownerCorpusDigest: 'b'.repeat(64),
      exportRevision: 1,
      exportContentDigest: 'c'.repeat(64),
      releaseRevision: 'fixture-release-' + args.agent,
      candidateDigest: 'd'.repeat(64),
      policyRecords: [],
      defaultEnabled: false,
    };
    return Promise.resolve(review);
  });
  const build = vi.fn<Input['pipeline']['build']>(() => Promise.resolve({ outcome: 'HOLD' }));
  const sealed = vi.fn<Input['sealed']['hasExactInactiveSeal']>(() => Promise.resolve(false));
  const approvals = vi.fn<Input['approvals']['readVerified']>(() => Promise.resolve(null));
  const golden = vi.fn<Input['golden']['runIsolated']>((args) =>
    Promise.resolve({
      cases: args.cases.map((c) => ({ id: c.id, passed: true })),
      verifiedEvaluation: 'synthetic-fixture-not-production-evidence',
    }),
  );
  const lease: Input['lease'] = { runExclusive: (work) => work() };
  const input: Input = {
    enabled: true,
    sourceHeadSha: head,
    consumer: { sync },
    pipeline: { prepare, build },
    ownerCandidates: { RIYA: {}, ANISHA: {}, AAROHI: {} },
    goldenCases: {
      RIYA: questions('RIYA'),
      ANISHA: questions('ANISHA'),
      AAROHI: questions('AAROHI'),
    },
    lease,
    sealed: { hasExactInactiveSeal: sealed },
    approvals: { readVerified: approvals },
    golden: { runIsolated: golden },
  };
  return { input, sync, prepare, build, sealed, approvals, golden };
}

describe('Core knowledge ingestion cycle', () => {
  it('is disabled by default and does not acquire or read anything', async () => {
    const f = fixture();
    expect(await createCoreKnowledgeSyncJob({ ...f.input, enabled: false }).run()).toEqual({
      outcome: 'OFF',
    });
    expect(f.sync).not.toHaveBeenCalled();
    expect(f.prepare).not.toHaveBeenCalled();
  });
  it('halts on a refused signed export or a busy lease', async () => {
    const f = fixture();
    f.sync.mockResolvedValueOnce('HOLD');
    expect(await createCoreKnowledgeSyncJob(f.input).run()).toEqual({ outcome: 'HOLD' });
    expect(f.prepare).not.toHaveBeenCalled();
    expect(
      await createCoreKnowledgeSyncJob({
        ...f.input,
        lease: { runExclusive: () => Promise.resolve(null) },
      }).run(),
    ).toEqual({ outcome: 'LOCKED' });
  });
  it('requires authentic approval port results; retries pending on UNCHANGED', async () => {
    const f = fixture();
    const job = createCoreKnowledgeSyncJob(f.input);
    expect(await job.run()).toEqual({
      outcome: 'CHECKED',
      agents: agents.map((agent) => ({ agent, outcome: 'REVIEW_REQUIRED' })),
    });
    expect(f.golden).not.toHaveBeenCalled();
    f.sync.mockResolvedValueOnce('UNCHANGED');
    f.approvals.mockResolvedValue({
      verifiedOwnerAcceptance: 'fixture',
      verifiedCombinedAcceptance: 'fixture',
    });
    await job.run();
    expect(f.golden).toHaveBeenCalledTimes(3);
    expect(f.build).toHaveBeenCalledTimes(3);
  });
  it('never builds on missing, duplicate or failed golden cases', async () => {
    const f = fixture();
    f.approvals.mockResolvedValue({
      verifiedOwnerAcceptance: 'fixture',
      verifiedCombinedAcceptance: 'fixture',
    });
    f.golden.mockImplementation((args) =>
      Promise.resolve({
        cases: args.cases.slice(0, 99).map((c) => ({ id: c.id, passed: true })),
        verifiedEvaluation: 'fixture',
      }),
    );
    expect(await createCoreKnowledgeSyncJob(f.input).run()).toEqual({
      outcome: 'CHECKED',
      agents: agents.map((agent) => ({ agent, outcome: 'EVALUATION_FAILED' })),
    });
    expect(f.build).not.toHaveBeenCalled();
  });
  it('skips exact already sealed candidates', async () => {
    const f = fixture();
    f.sealed.mockResolvedValue(true);
    expect(await createCoreKnowledgeSyncJob(f.input).run()).toEqual({
      outcome: 'CHECKED',
      agents: agents.map((agent) => ({ agent, outcome: 'ALREADY_SEALED' })),
    });
    expect(f.golden).not.toHaveBeenCalled();
    expect(f.build).not.toHaveBeenCalled();
  });

  it('isolates a refused policy review from other agents', async () => {
    const f = fixture();
    f.prepare.mockRejectedValueOnce(new Error('core-release-owner-policy-conflict'));
    expect(await createCoreKnowledgeSyncJob(f.input).run()).toEqual({
      outcome: 'CHECKED',
      agents: [
        { agent: 'RIYA', outcome: 'HOLD' },
        { agent: 'ANISHA', outcome: 'REVIEW_REQUIRED' },
        { agent: 'AAROHI', outcome: 'REVIEW_REQUIRED' },
      ],
    });
    expect(f.prepare).toHaveBeenCalledTimes(3);
    expect(f.build).not.toHaveBeenCalled();
  });
});
