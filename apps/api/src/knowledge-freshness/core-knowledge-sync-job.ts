import type { CoreAgentReleaseReview } from './core-agent-release-pipeline.js';
import type { createCoreAgentKnowledgeReleasePipeline } from './core-agent-release-pipeline.js';
import type {
  createCoreKnowledgeExportConsumer,
  KnowledgeExportAgent,
} from './core-knowledge-export.js';

const AGENTS = ['RIYA', 'ANISHA', 'AAROHI'] as const;
type Pipeline = ReturnType<typeof createCoreAgentKnowledgeReleasePipeline>;
type Consumer = ReturnType<typeof createCoreKnowledgeExportConsumer>;

export interface CoreKnowledgeGoldenCase {
  readonly id: string;
  readonly agent: KnowledgeExportAgent;
  readonly question: string;
  readonly expectedAnswer: string;
  readonly source: string;
  readonly verification:
    'CORE_VERIFIED_POLICY' | 'OWNER_DIRECTIVE' | 'LIVE_CORE_REQUIRED' | 'NEEDS_OWNER_APPROVAL';
}
export interface AgentResult {
  readonly agent: KnowledgeExportAgent;
  readonly outcome:
    | 'HOLD'
    | 'ALREADY_SEALED'
    | 'REVIEW_REQUIRED'
    | 'EVALUATION_FAILED'
    | 'CANDIDATE_SEALED_INACTIVE';
}
export type RunResult =
  | { readonly outcome: 'OFF' | 'HOLD' | 'LOCKED' }
  | { readonly outcome: 'CHECKED'; readonly agents: readonly AgentResult[] };

/** This port must supply a durable cross-process lease, not a process-local mutex. */
export interface CoreKnowledgeSyncLease {
  runExclusive(work: () => Promise<RunResult>): Promise<RunResult | null>;
}
interface VerifiedApprovals {
  readonly verifiedOwnerAcceptance: unknown;
  readonly verifiedCombinedAcceptance: unknown;
}
interface GoldenRun {
  readonly cases: readonly { readonly id: string; readonly passed: boolean }[];
  readonly verifiedEvaluation: unknown;
}

function validCases(cases: readonly CoreKnowledgeGoldenCase[], agent: KnowledgeExportAgent) {
  return (
    cases.length === 100 &&
    new Set(cases.map((c) => c.id)).size === 100 &&
    new Set(cases.map((c) => c.question)).size === 100 &&
    cases.every(
      (c) =>
        c.agent === agent &&
        c.id.length > 0 &&
        c.question.trim().length > 0 &&
        c.expectedAnswer.trim().length > 0 &&
        c.source.trim().length > 0 &&
        [
          'CORE_VERIFIED_POLICY',
          'OWNER_DIRECTIVE',
          'LIVE_CORE_REQUIRED',
          'NEEDS_OWNER_APPROVAL',
        ].includes(c.verification),
    )
  );
}
function passedAll(cases: readonly CoreKnowledgeGoldenCase[], result: GoldenRun) {
  const ids = new Set(result.cases.map((c) => c.id));
  return (
    result.cases.length === cases.length &&
    ids.size === cases.length &&
    cases.every((c) => ids.has(c.id)) &&
    result.cases.every((c) => Object.is(c.passed, true))
  );
}

/**
 * One explicit disabled-by-default ingestion cycle. No scheduler, credential access,
 * serving pointer mutation or business action. The operator composition must supply
 * independently verified approvals and actual isolated candidate evaluation evidence.
 */
export function createCoreKnowledgeSyncJob(input: {
  readonly enabled?: boolean;
  readonly sourceHeadSha: string;
  readonly consumer: Pick<Consumer, 'sync'>;
  readonly pipeline: Pick<Pipeline, 'prepare' | 'build'>;
  readonly ownerCandidates: Readonly<Record<KnowledgeExportAgent, unknown>>;
  readonly goldenCases: Readonly<Record<KnowledgeExportAgent, readonly CoreKnowledgeGoldenCase[]>>;
  readonly lease: CoreKnowledgeSyncLease;
  readonly sealed: {
    hasExactInactiveSeal(review: CoreAgentReleaseReview): Promise<boolean>;
  };
  readonly approvals: {
    readVerified(review: CoreAgentReleaseReview): Promise<VerifiedApprovals | null>;
  };
  readonly golden: {
    runIsolated(args: {
      readonly review: CoreAgentReleaseReview;
      readonly ownerCandidate: unknown;
      readonly cases: readonly CoreKnowledgeGoldenCase[];
      readonly approvals: VerifiedApprovals;
    }): Promise<GoldenRun>;
  };
}) {
  return Object.freeze({
    async run(): Promise<RunResult> {
      if (input.enabled !== true) return { outcome: 'OFF' };
      if (!/^[0-9a-f]{40}$/u.test(input.sourceHeadSha)) return { outcome: 'HOLD' };
      try {
        const result = await input.lease.runExclusive(async () => {
          const sync = await input.consumer.sync();
          if (sync !== 'ACCEPTED' && sync !== 'UNCHANGED') return { outcome: 'HOLD' };
          const agents: AgentResult[] = [];
          for (const agent of AGENTS) {
            const args = {
              agent,
              sourceHeadSha: input.sourceHeadSha,
              ownerCandidate: input.ownerCandidates[agent],
            };
            // Even on UNCHANGED retry candidates whose review/evaluation was pending.
            const review = await input.pipeline.prepare(args).catch(() => null);
            if (review === null) {
              agents.push({ agent, outcome: 'HOLD' });
              continue;
            }
            if (await input.sealed.hasExactInactiveSeal(review)) {
              agents.push({ agent, outcome: 'ALREADY_SEALED' });
              continue;
            }
            const cases = input.goldenCases[agent];
            const approvals = await input.approvals.readVerified(review);
            if (approvals === null) {
              agents.push({ agent, outcome: 'REVIEW_REQUIRED' });
              continue;
            }
            if (!validCases(cases, agent)) {
              agents.push({ agent, outcome: 'EVALUATION_FAILED' });
              continue;
            }
            const evaluated = await input.golden.runIsolated({
              review,
              ownerCandidate: args.ownerCandidate,
              cases,
              approvals,
            });
            if (!passedAll(cases, evaluated)) {
              agents.push({ agent, outcome: 'EVALUATION_FAILED' });
              continue;
            }
            // Existing pipeline verifies exact digest/head/revision evidence and checks
            // latest signed checkpoint again immediately before sealing inactive.
            const built = await input.pipeline.build({
              ...args,
              ...approvals,
              verifiedEvaluation: evaluated.verifiedEvaluation,
            });
            agents.push({
              agent,
              outcome:
                built.outcome === 'CANDIDATE_SEALED_INACTIVE'
                  ? 'CANDIDATE_SEALED_INACTIVE'
                  : 'HOLD',
            });
          }
          return { outcome: 'CHECKED', agents };
        });
        return result ?? { outcome: 'LOCKED' };
      } catch {
        // No raw evidence, prompt, response, token or account identifier in output.
        return { outcome: 'HOLD' };
      }
    },
  });
}
