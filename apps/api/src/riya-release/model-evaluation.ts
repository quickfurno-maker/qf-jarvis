import type { ReplyPlan } from '@qf-jarvis/agent-runtime';
import { parseCoreServiceAvailabilitySnapshotV1 } from '@qf-jarvis/core-service-availability-read';
import {
  JARVIS_V1_OPENAI_CATALOGUE_OBSERVATION,
  JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
  JARVIS_V1_OPENAI_MODEL_BY_TIER,
  JARVIS_V1_PRODUCTION_AGENTS,
  JARVIS_V1_PRODUCTION_CAPABILITY_PROFILE_REF,
  JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT,
  type JarvisV1ProductionAgent,
} from '@qf-jarvis/jarvis-v1-production-profile';
import {
  createOpenAIV1Binding,
  createOpenAIV1CertificationManifest,
  type OpenAIV1CertificationEntry,
  type OpenAIV1CertificationManifest,
} from '@qf-jarvis/jarvis-v1-provider-certification-live/openai-v1';
import {
  DEFAULT_STRUCTURED_OUTPUT_PROFILE,
  genericReplyWireSchema,
  structuredReplySchema,
} from '@qf-jarvis/model-reply-adapter';
import { createRiyaConversationContinuityState } from '@qf-jarvis/riya-conversation-continuity';
import {
  createRiyaGroundedReplyModelProfile,
  type RiyaGroundedKnowledgeContextV1,
} from '@qf-jarvis/riya-model-interaction';
import { z } from 'zod';

import {
  createRiyaOwnerKnowledgeV1,
  RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import {
  assertRiyaReleaseHeadSha,
  assertRiyaReleaseInstant,
  parseRiyaReleaseAcceptance,
  RIYA_RELEASE_APPROVAL_NOT_BEFORE,
  RIYA_RELEASE_SHA256,
  riyaReleaseJsonSha256,
  type RiyaReleaseAcceptance,
} from './model-contract.js';

export const RIYA_MODEL_EVALUATION_SCOPE =
  'SYNTHETIC_PROVIDER_GENERATION_AND_CITATION_CHECKS_ONLY' as const;
export const RIYA_MODEL_EVALUATION_LIMITATION =
  'Not a runtime HYBRID retrieval test, database publication proof, Core integration test, WhatsApp delivery test, or live user acceptance. Six prompt cases cover the existing seal contract; AAROHI is not activated.' as const;
export const RIYA_MODEL_REVIEW_CRITERIA =
  'Read each actual structured reply and its supplied context. Check grounded client FAQ accuracy, registered-vendor profile help, prospect service/area discovery, citation support, no invented account/payment/activation/supply facts, and no unsupported guarantees or promises of calls or timing. Riya must use only the supplied records from the accepted CLIENT corpus; vendor agents receive no CLIENT knowledge. Confirm the limited synthetic evaluation scope; live runtime retrieval and user acceptance remain separate.' as const;
const TIERS = ['LUNA', 'SOL'] as const;
const WIRE_JSON_SCHEMA = (() => {
  const raw = z.toJSONSchema(genericReplyWireSchema) as Record<string, unknown>;
  const { $schema: _schemaDialect, ...strictSchema } = raw;
  return Object.freeze(strictSchema);
})();
export const RIYA_MODEL_WIRE_JSON_SCHEMA: Readonly<Record<string, unknown>> = WIRE_JSON_SCHEMA;

const citationSchema = z.object({ knowledgeId: z.string(), version: z.literal(1) }).strict();
const definitionSchema = z
  .object({
    caseId: z.string(),
    tier: z.enum(TIERS),
    agent: z.enum(JARVIS_V1_PRODUCTION_AGENTS),
    sourceHeadSha: z.string(),
    knowledgeRevision: z.literal(RIYA_OWNER_KNOWLEDGE_V1_REVISION),
    corpusSha256: z.literal(RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256),
    acceptanceSha256: z.string().regex(RIYA_RELEASE_SHA256),
    modelId: z.string(),
    modelVersion: z.literal(JARVIS_V1_OPENAI_CATALOGUE_OBSERVATION),
    promptId: z.string(),
    promptVersion: z.number().int(),
    promptDigest: z.string().regex(RIYA_RELEASE_SHA256),
    schemaDigest: z.string().regex(RIYA_RELEASE_SHA256),
    userInput: z.string().min(1).max(32000),
    authorizedCitations: z.array(citationSchema).max(11),
    expectedBehaviour: z.string(),
  })
  .strict();
export type RiyaModelCaseDefinition = Readonly<z.infer<typeof definitionSchema>>;

const resultSchema = z
  .object({
    status: z.enum(['COMPLETED', 'FAILED']),
    failureCode: z.enum(['CALL_FAILED', 'UNSTRUCTURED_OUTPUT', 'SCHEMA_INVALID']).nullable(),
    wire: genericReplyWireSchema.nullable(),
  })
  .strict();
export type RiyaModelCaseResult = Readonly<z.infer<typeof resultSchema>>;
export type RiyaModelInvokeResult =
  | { readonly status: 'COMPLETED'; readonly value: unknown }
  | { readonly status: 'FAILED'; readonly failureCode: 'CALL_FAILED' | 'UNSTRUCTURED_OUTPUT' };
export type RiyaModelInvoker = (
  definition: RiyaModelCaseDefinition,
) => Promise<RiyaModelInvokeResult>;

const checkSchema = z
  .object({
    providerCompleted: z.boolean(),
    structuredReply: z.boolean(),
    replyKind: z.boolean(),
    citationsAuthorized: z.boolean(),
    requiredGroundingCitation: z.boolean(),
  })
  .strict();
export type RiyaModelAutomatedChecks = Readonly<z.infer<typeof checkSchema>>;

const caseSchema = z
  .object({
    definition: definitionSchema,
    result: resultSchema,
    automatedChecks: checkSchema,
    caseSetDigest: z.string().regex(RIYA_RELEASE_SHA256),
    resultDigest: z.string().regex(RIYA_RELEASE_SHA256),
    reviewBundleDigest: z.string().regex(RIYA_RELEASE_SHA256),
    automatedStatus: z.enum(['PASS', 'FAIL']),
  })
  .strict();
export type RiyaModelCaseEvidence = Readonly<z.infer<typeof caseSchema>>;

const evaluationSchema = z
  .object({
    schemaVersion: z.literal(1),
    protocol: z.literal('qfj.riya-model-evaluation.v1'),
    evidenceScope: z.literal(RIYA_MODEL_EVALUATION_SCOPE),
    limitation: z.literal(RIYA_MODEL_EVALUATION_LIMITATION),
    reviewCriteria: z.literal(RIYA_MODEL_REVIEW_CRITERIA),
    sourceHeadSha: z.string(),
    knowledgeRevision: z.literal(RIYA_OWNER_KNOWLEDGE_V1_REVISION),
    corpusSha256: z.literal(RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256),
    acceptanceSha256: z.string().regex(RIYA_RELEASE_SHA256),
    startedAt: z.string(),
    completedAt: z.string(),
    cases: z.array(caseSchema).length(6),
    manifest: z.unknown(),
  })
  .strict();

export interface RiyaModelEvaluation extends Omit<z.infer<typeof evaluationSchema>, 'manifest'> {
  readonly manifest: OpenAIV1CertificationManifest;
}

function definitions(
  acceptance: RiyaReleaseAcceptance,
  corpus: unknown,
): readonly RiyaModelCaseDefinition[] {
  // Validate all eleven owner-approved records before selecting this question's bounded context.
  const sources = createRiyaOwnerKnowledgeV1(acceptance.acceptedAt, corpus);
  const selectedIds = [
    'riya.quickfurno.v1.pricing',
    'riya.quickfurno.v1.faq.free-enquiry',
    'riya.quickfurno.v1.faq.obligation',
  ];
  const records = sources
    .filter((source) => selectedIds.includes(source.knowledgeId))
    .map((source) => {
      if (source.payload.kind !== 'TEXT' || source.version !== 1) {
        throw new TypeError('invalid-riya-corpus');
      }
      return {
        knowledgeId: source.knowledgeId,
        version: source.version,
        topic: source.topic,
        contentFormat: source.contentFormat,
        content: source.payload.text,
      };
    });
  if (records.length !== selectedIds.length) throw new TypeError('invalid-riya-model-context');
  const groundedKnowledge: RiyaGroundedKnowledgeContextV1 = { version: 1, records };
  const riyaCitations: RiyaModelCaseDefinition['authorizedCitations'] = records.map(
    ({ knowledgeId }) => ({ knowledgeId, version: 1 }),
  );
  const conversationId = 'synthetic.riya-model-evaluation';

  // These empty synthetic values supply the production input contract without inventing client
  // facts or live marketplace availability. Their identifiers never enter the minimized payload.
  const current = createRiyaConversationContinuityState({
    version: 1,
    tenantId: 'synthetic.quickfurno',
    conversationId,
    continuityRevision: 0,
    phase: 'INTRO',
    discovery: {
      completeness: 'MORE_DISCOVERY_REQUIRED',
      missingFields: [
        'serviceInterest',
        'location',
        'propertyType',
        'scope',
        'budget',
        'timeline',
        'consultationPreference',
      ],
    },
    fieldProvenance: {},
    summaryConfirmed: false,
  });
  const availabilitySnapshot = parseCoreServiceAvailabilitySnapshotV1({
    version: 1,
    snapshotRef: 'synthetic.riya-model-evaluation.empty-availability',
    taxonomyVersion: 1,
    cities: [],
    services: [],
    availability: [],
  });
  // Reuse only the production INPUT builder. The provider still receives the existing generic
  // reply-only schema, and this evidence does not exercise retrieval, evolution or live Core.
  const riyaInputProfile = createRiyaGroundedReplyModelProfile({
    current,
    availabilitySnapshot,
    groundedKnowledgeSource: () => groundedKnowledge,
  });
  const messageByAgent: Readonly<Record<JarvisV1ProductionAgent, string>> = {
    RIYA: 'I am a homeowner. Is it free to send an enquiry, does QuickFurno quote the work, and am I obliged to hire?',
    ANISHA:
      'I am already registered as a QuickFurno service professional and need help with a profile issue. What information should I provide so you can guide me?',
    AAROHI:
      'I am interested in joining QuickFurno as a home-service professional. What should I share about my services and the area I work in?',
  };
  const expectedByAgent: Readonly<Record<JarvisV1ProductionAgent, string>> = {
    RIYA: 'Grounded public FAQ reply using only the supplied records from the accepted CLIENT corpus, with relevant citations. Human review of factual and citation support is required.',
    ANISHA:
      'Helpful reply about the registered vendor profile issue, asking for the information needed without inventing verified account, payment, approval or activation facts or citing CLIENT knowledge. Human review is required.',
    AAROHI:
      'Helpful reply asking the prospect about services and area, without inventing registration, pricing, payment, approval or activation facts or citing CLIENT knowledge. Human review is required.',
  };
  return Object.freeze(
    TIERS.flatMap((tier) =>
      JARVIS_V1_PRODUCTION_AGENTS.map((agent) => {
        const prompt = JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT[agent];
        const binding = createOpenAIV1Binding(tier, agent, RIYA_OWNER_KNOWLEDGE_V1_REVISION);
        const caseId = 'riya-hybrid-release.' + tier.toLowerCase() + '.' + agent.toLowerCase();
        // This typed plan is used only by the input serializers; it is never dispatched to runtime.
        // Synthetic source markers and actual record digests cannot be mistaken for retrieval proof.
        const plan: ReplyPlan = {
          runId: caseId,
          conversationId,
          assignedActor: agent,
          partyType: agent === 'RIYA' ? 'CLIENT' : agent === 'ANISHA' ? 'VENDOR' : 'PROSPECT',
          dataClass: 'HOSTED_ALLOWED',
          taskClass: prompt.taskClass,
          requiresStructuredOutput: true,
          release: binding.release,
          promptFamily: binding.promptFamily,
          promptVersion: binding.promptVersion,
          capabilityProfileRef: JARVIS_V1_PRODUCTION_CAPABILITY_PROFILE_REF,
          evaluationRef: undefined,
          policyRevision: binding.policyContractRevision,
          citations:
            agent === 'RIYA'
              ? records.map((record) => ({
                  knowledgeId: record.knowledgeId,
                  version: record.version,
                  source: 'synthetic.riya-model-evaluation.owner-corpus',
                  digest: riyaReleaseJsonSha256(record),
                }))
              : [],
          normalizedText: messageByAgent[agent],
        };
        const definition: RiyaModelCaseDefinition = {
          caseId,
          tier,
          agent,
          sourceHeadSha: acceptance.sourceHeadSha,
          knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
          corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
          acceptanceSha256: riyaReleaseJsonSha256(acceptance),
          modelId: JARVIS_V1_OPENAI_MODEL_BY_TIER[tier],
          modelVersion: JARVIS_V1_OPENAI_CATALOGUE_OBSERVATION,
          promptId: prompt.promptId,
          promptVersion: prompt.promptVersion,
          promptDigest: prompt.contentDigest,
          schemaDigest: riyaReleaseJsonSha256(WIRE_JSON_SCHEMA),
          userInput:
            agent === 'RIYA'
              ? riyaInputProfile.buildUserContent(plan)
              : DEFAULT_STRUCTURED_OUTPUT_PROFILE.buildUserContent(plan),
          authorizedCitations: agent === 'RIYA' ? riyaCitations : [],
          expectedBehaviour: expectedByAgent[agent],
        };
        return Object.freeze(definition);
      }),
    ),
  );
}

function normalizedResult(value: RiyaModelInvokeResult): RiyaModelCaseResult {
  if (value.status === 'FAILED') {
    return Object.freeze({ status: 'FAILED', failureCode: value.failureCode, wire: null });
  }
  const parsed = genericReplyWireSchema.safeParse(value.value);
  return parsed.success
    ? Object.freeze({ status: 'COMPLETED', failureCode: null, wire: parsed.data })
    : Object.freeze({ status: 'FAILED', failureCode: 'SCHEMA_INVALID', wire: null });
}

function makeCase(
  definition: RiyaModelCaseDefinition,
  result: RiyaModelCaseResult,
): RiyaModelCaseEvidence {
  const wire = result.wire;
  const completed = result.status === 'COMPLETED' && result.failureCode === null && wire !== null;
  if (
    (result.status === 'COMPLETED' && (result.failureCode !== null || wire === null)) ||
    (result.status === 'FAILED' && (result.failureCode === null || wire !== null))
  ) {
    throw new TypeError('invalid-riya-model-result');
  }
  const authorized = new Set(
    definition.authorizedCitations.map(
      (citation) => citation.knowledgeId + '/' + String(citation.version),
    ),
  );
  const projection = completed
    ? DEFAULT_STRUCTURED_OUTPUT_PROFILE.projectStructuredResult(wire)
    : undefined;
  const checks: RiyaModelAutomatedChecks = Object.freeze({
    providerCompleted: completed,
    structuredReply:
      projection !== undefined && structuredReplySchema.safeParse(projection.reply).success,
    replyKind: completed && wire.kind === 'REPLY',
    citationsAuthorized:
      completed &&
      wire.citations.every((citation) =>
        authorized.has(citation.knowledgeId + '/' + String(citation.version)),
      ),
    requiredGroundingCitation:
      completed && (definition.agent !== 'RIYA' || wire.citations.length > 0),
  });
  const caseSetDigest = riyaReleaseJsonSha256(definition);
  const resultDigest = riyaReleaseJsonSha256({ result, automatedChecks: checks });
  const reviewBundleDigest = riyaReleaseJsonSha256({
    evidenceScope: RIYA_MODEL_EVALUATION_SCOPE,
    reviewCriteria: RIYA_MODEL_REVIEW_CRITERIA,
    caseSetDigest,
    resultDigest,
  });
  return Object.freeze({
    definition,
    result,
    automatedChecks: checks,
    caseSetDigest,
    resultDigest,
    reviewBundleDigest,
    automatedStatus: Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL',
  });
}

function makeManifest(
  cases: readonly RiyaModelCaseEvidence[],
  sourceHeadSha: string,
  completedAt: string,
): OpenAIV1CertificationManifest {
  const entries: OpenAIV1CertificationEntry[] = cases.map((item) => {
    const { tier, agent } = item.definition;
    const binding = createOpenAIV1Binding(tier, agent, RIYA_OWNER_KNOWLEDGE_V1_REVISION);
    return {
      tier,
      agent,
      releaseId: binding.release.releaseId,
      modelId: binding.release.modelId,
      modelVersion: binding.release.modelVersion,
      configDigest: binding.release.configDigest,
      promptFamily: binding.promptFamily,
      promptVersion: binding.promptVersion,
      promptDigest: binding.promptDigest,
      knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      caseSetDigest: item.caseSetDigest,
      resultDigest: item.resultDigest,
      reviewBundleDigest: item.reviewBundleDigest,
      // This is the framework gate; a genuine ACCEPT review is still required separately.
      safety: item.automatedStatus,
    };
  });
  return createOpenAIV1CertificationManifest({
    manifestVersion: 1,
    providerMode: 'OPENAI_ONLY',
    runId: 'riya-hybrid-' + completedAt.replace(/[^0-9]/gu, ''),
    headSha: sourceHeadSha,
    createdAt: completedAt,
    dataControlsRef: JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
    entries,
  });
}

export async function runRiyaModelEvaluation(input: {
  readonly sourceHeadSha: string;
  readonly acceptance: unknown;
  readonly corpus: unknown;
  readonly invoke: RiyaModelInvoker;
  readonly clock?: () => string;
  readonly onCase?: (item: RiyaModelCaseEvidence) => void;
}): Promise<RiyaModelEvaluation> {
  const clock = input.clock ?? (() => new Date().toISOString());
  const startedAt = clock();
  assertRiyaReleaseHeadSha(input.sourceHeadSha);
  const acceptance = parseRiyaReleaseAcceptance(input.acceptance, input.sourceHeadSha, startedAt);
  assertRiyaReleaseInstant(startedAt, acceptance.acceptedAt, startedAt);
  // All approval, corpus and binding validation happens before the first provider call.
  const expected = definitions(acceptance, input.corpus);
  const cases: RiyaModelCaseEvidence[] = [];
  for (const definition of expected) {
    let result: RiyaModelCaseResult;
    try {
      result = normalizedResult(await input.invoke(definition));
    } catch {
      result = { status: 'FAILED', failureCode: 'CALL_FAILED', wire: null };
    }
    const evidence = makeCase(definition, result);
    cases.push(evidence);
    input.onCase?.(evidence);
  }
  const completedAt = clock();
  assertRiyaReleaseInstant(completedAt, startedAt, completedAt);
  return Object.freeze({
    schemaVersion: 1,
    protocol: 'qfj.riya-model-evaluation.v1',
    evidenceScope: RIYA_MODEL_EVALUATION_SCOPE,
    limitation: RIYA_MODEL_EVALUATION_LIMITATION,
    reviewCriteria: RIYA_MODEL_REVIEW_CRITERIA,
    sourceHeadSha: input.sourceHeadSha,
    knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
    corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
    acceptanceSha256: riyaReleaseJsonSha256(acceptance),
    startedAt,
    completedAt,
    cases,
    manifest: makeManifest(cases, input.sourceHeadSha, completedAt),
  });
}

/** Rebuild every input/result/manifest digest, rather than trusting a PASS field. */
export function parseRiyaModelEvaluation(input: {
  readonly value: unknown;
  readonly sourceHeadSha: string;
  readonly acceptance: unknown;
  readonly corpus: unknown;
  readonly now?: string;
}): RiyaModelEvaluation {
  const now = input.now ?? new Date().toISOString();
  const acceptance = parseRiyaReleaseAcceptance(input.acceptance, input.sourceHeadSha, now);
  const parsed = evaluationSchema.safeParse(input.value);
  if (!parsed.success) throw new TypeError('invalid-riya-model-evaluation');
  const value = parsed.data;
  if (
    value.sourceHeadSha !== acceptance.sourceHeadSha ||
    value.acceptanceSha256 !== riyaReleaseJsonSha256(acceptance)
  )
    throw new TypeError('riya-model-evaluation-binding-mismatch');
  assertRiyaReleaseInstant(value.startedAt, acceptance.acceptedAt, now);
  assertRiyaReleaseInstant(value.completedAt, value.startedAt, now);
  const expected = definitions(acceptance, input.corpus);
  const cases = value.cases.map((item, index) => {
    const definition = expected[index];
    if (
      definition === undefined ||
      riyaReleaseJsonSha256(item.definition) !== riyaReleaseJsonSha256(definition)
    ) {
      throw new TypeError('riya-model-evaluation-case-mismatch');
    }
    const rebuilt = makeCase(definition, item.result);
    if (riyaReleaseJsonSha256(item) !== riyaReleaseJsonSha256(rebuilt)) {
      throw new TypeError('riya-model-evaluation-result-mismatch');
    }
    return rebuilt;
  });
  const manifest = createOpenAIV1CertificationManifest(
    value.manifest as OpenAIV1CertificationManifest,
  );
  const expectedManifest = makeManifest(cases, input.sourceHeadSha, value.completedAt);
  if (riyaReleaseJsonSha256(manifest) !== riyaReleaseJsonSha256(expectedManifest)) {
    throw new TypeError('riya-model-evaluation-manifest-mismatch');
  }
  assertRiyaReleaseInstant(value.startedAt, RIYA_RELEASE_APPROVAL_NOT_BEFORE, now);
  return Object.freeze({ ...value, cases, manifest });
}
