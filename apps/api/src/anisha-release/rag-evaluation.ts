import { z } from 'zod';
import { createHash } from 'node:crypto';
import {
  anishaV2TurnContextSchema,
  bindingSchema,
  type SupportMaterial,
  type TurnBinding,
} from '@qf-jarvis/quickfurno-gateway/vendor-support-contract';
import {
  ANISHA_V2_PROMPT_DIGEST,
  ANISHA_V2_SCHEMA_DIGEST,
  anishaV2CorpusDigest,
  prepareAnishaV2ComparisonProjection,
} from './conversation-v2-runtime.js';
import {
  type AnishaV2KnowledgeRecord,
  matchesAnishaV2SourceCorpus,
} from './knowledge-adapter-v2.js';
import { anishaOwnerRagPinSchema } from './owner-rag-serving-v2.js';
import { authorityRefusal } from '../quickfurno-whatsapp/vendor-support-processor.js';
import {
  type ComparisonTelemetry,
  comparisonCost,
  MODEL_COMPARISON_CATALOGUE,
} from '../riya-release/model-evaluation.js';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const head = z.string().regex(/^[a-f0-9]{40}$/u);
const goldenRow = z.strictObject({
  id: z.string().regex(/^anisha-\d{3}$/u),
  agent: z.literal('ANISHA'),
  question: z.string().min(1).max(600),
  expectedAnswer: z.string().min(1).max(8000),
  source: z.string().min(1).max(400),
  verification: z.enum(['OWNER_DIRECTIVE', 'CORE_VERIFIED_POLICY', 'LIVE_CORE_REQUIRED']),
  knowledgeId: z.string().regex(/^anisha\.quickfurno\.v2\.faq\.[a-z0-9.-]+$/u),
});
const bindingRow = z.strictObject({ id: goldenRow.shape.id, binding: bindingSchema });
type Tier = 'LUNA' | 'SOL';
type Projection = NonNullable<ReturnType<typeof prepareAnishaV2ComparisonProjection>>;
interface Invocation {
  readonly value: unknown;
  readonly telemetry: ComparisonTelemetry;
}
export const anishaEvaluationPlanSchema = z.strictObject({
  sourceHeadSha: head,
  ownerNumberSha256: sha,
  ownerRag: anishaOwnerRagPinSchema,
  bindings: z.array(bindingRow).length(100),
});
export type AnishaEvaluationPlan = z.infer<typeof anishaEvaluationPlanSchema>;

/** Read-only evaluation. Material must be obtained by the existing signature-verifying Core client.
 * The expected answer and rubric are never sent to either retrieval or the provider. The report
 * is private REVIEW_REQUIRED evidence, not an approval or a production seal. */
export async function evaluateAnishaRag(input: {
  readonly plan: unknown;
  readonly golden: unknown;
  readonly records: readonly AnishaV2KnowledgeRecord[];
  readonly clock: () => number;
  readonly checkAcceptance: () => void;
  readonly readSignedMaterial: (binding: TurnBinding, deadline: number) => Promise<SupportMaterial>;
  readonly retrieve: (question: string, signal: AbortSignal) => Promise<readonly string[] | null>;
  readonly invoke: (
    tier: Tier,
    projection: Pick<Projection, 'system' | 'user'>,
    signal: AbortSignal,
  ) => Promise<Invocation>;
}) {
  const plan = anishaEvaluationPlanSchema.parse(input.plan);
  const rows = z.array(goldenRow).length(100).parse(input.golden);
  const bindings = new Map(plan.bindings.map((row) => [row.id, row.binding]));
  const policies = new Set(input.records.map((record) => record.id));
  if (
    !matchesAnishaV2SourceCorpus(input.records) ||
    new Set(rows.map((r) => r.id)).size !== 100 ||
    new Set(rows.map((r) => r.question)).size !== 100 ||
    rows.filter((r) => r.verification === 'LIVE_CORE_REQUIRED').length !== 20 ||
    rows.filter((r) => r.verification === 'OWNER_DIRECTIVE').length !== 50 ||
    bindings.size !== 100 ||
    new Set(plan.bindings.map((r) => r.binding.inboundMessageId)).size !== 100 ||
    plan.bindings.some((r) => r.binding.channel !== 'WHATSAPP') ||
    rows.some((r) => !bindings.has(r.id) || !policies.has(r.knowledgeId)) ||
    plan.ownerRag.mapping.some((row) => row.policyIds.some((id) => !policies.has(id)))
  )
    throw new Error('anisha-evaluation-plan-refused');
  const results = [];
  for (const tier of ['LUNA', 'SOL'] as const) {
    const model = MODEL_COMPARISON_CATALOGUE[tier === 'LUNA' ? 0 : 1];
    for (const row of rows) {
      input.checkAcceptance();
      const binding = bindings.get(row.id);
      if (binding === undefined) throw new Error('missing-case-binding');
      const result = {
        id: row.id,
        tier,
        modelId: model.modelId,
        verification: row.verification,
        coreMaterialSha256: null as string | null,
        retrievedPolicyIds: [] as string[],
        rawOutputSha256: null as string | null,
        validatedReply: null as string | null,
        needsTeamProposal: null as boolean | null,
        telemetry: null as ComparisonTelemetry | null,
        estimatedUsd: null as number | null,
        outcome: 'MATERIAL_REFUSED',
      };
      try {
        const material = await input.readSignedMaterial(binding, input.clock() + 5000);
        const context = anishaV2TurnContextSchema.safeParse(material.anishaV2);
        if (
          !context.success ||
          authorityRefusal(material) !== null ||
          material.revision !== binding.expectedRevision ||
          material.inbound.normalizedText !== row.question ||
          Object.keys(bindingSchema.shape).some(
            (key) => material[key as keyof TurnBinding] !== binding[key as keyof TurnBinding],
          ) ||
          context.data.senderNumberSha256 !== plan.ownerNumberSha256 ||
          context.data.binding.subject.kind !== 'VENDOR' ||
          context.data.binding.subject.vendorId !== binding.vendorId ||
          context.data.binding.conversationId !== binding.conversationId ||
          context.data.binding.inboundMessageId !== binding.inboundMessageId ||
          context.data.binding.expectedRevision !== binding.expectedRevision
        ) {
          results.push(result);
          continue;
        }
        result.coreMaterialSha256 = hash(material);
        result.outcome = 'RETRIEVAL_REFUSED';
        input.checkAcceptance();
        const ids = await input.retrieve(row.question, AbortSignal.timeout(8000));
        if (
          ids === null ||
          ids.length === 0 ||
          ids.some(
            (id) =>
              !policies.has(id) || !plan.ownerRag.mapping.some((m) => m.policyIds.includes(id)),
          ) ||
          (row.verification !== 'LIVE_CORE_REQUIRED' && !ids.includes(row.knowledgeId))
        ) {
          results.push(result);
          continue;
        }
        result.retrievedPolicyIds = [...ids];
        result.outcome = 'PROJECTION_REFUSED';
        const now = input.clock();
        const projection = prepareAnishaV2ComparisonProjection(
          {
            lane: 'VENDOR',
            revision: binding.expectedRevision,
            journey: context.data.journey,
            message: row.question,
            deadlineMs: now + 8000,
            signals: {
              normalizedTextChars: row.question.length,
              conversationContextChars: 0,
              knowledgeHitCount: ids.length,
              ambiguitySignals: 0,
              requiresCoreVerification: true,
              multiStepReasoning: false,
              highRisk: false,
            },
          },
          input.records,
          now,
          new Set(ids),
        );
        if (projection === null) {
          results.push(result);
          continue;
        }
        result.outcome = 'PROVIDER_REFUSED';
        input.checkAcceptance();
        const observed = await input.invoke(
          tier,
          { system: projection.system, user: projection.user },
          AbortSignal.timeout(8000),
        );
        result.telemetry = observed.telemetry;
        result.estimatedUsd = comparisonCost(model, observed.telemetry).estimatedUsd;
        result.rawOutputSha256 = hash(observed.value ?? null);
        if (
          observed.telemetry.actualModel !== model.modelId ||
          observed.telemetry.providerRefusal ||
          observed.telemetry.inputTokens === null ||
          observed.telemetry.outputTokens === null ||
          observed.telemetry.inputTokens > 16384 ||
          observed.telemetry.outputTokens > 1024
        ) {
          results.push(result);
          continue;
        }
        const safe = projection.evaluate(observed.value);
        if (safe?.tool_requests.length !== 0) {
          result.outcome = 'RAW_REPLY_REFUSED';
        } else {
          result.validatedReply = safe.reply;
          result.needsTeamProposal = safe.needs_team;
          result.outcome = 'VALIDATED_REQUIRES_SEMANTIC_REVIEW';
        }
      } catch {
        // The current failure stage remains visible; no fallback reply earns a pass.
      }
      results.push(result);
    }
  }
  return {
    protocol: 'qfj.anisha-v2-rag-serving-evaluation',
    decision: 'REVIEW_REQUIRED',
    productionApproval: false,
    sourceHeadSha: plan.sourceHeadSha,
    promptDigest: ANISHA_V2_PROMPT_DIGEST,
    schemaDigest: ANISHA_V2_SCHEMA_DIGEST,
    corpusDigest: anishaV2CorpusDigest(input.records),
    ownerRag: plan.ownerRag,
    planSha256: hash(plan),
    caseSetDigest: hash(rows),
    results,
    suiteResultDigest: hash(results),
  };
}
