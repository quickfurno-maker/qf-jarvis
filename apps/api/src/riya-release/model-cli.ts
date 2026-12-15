import { JARVIS_V1_OPENAI_DATA_CONTROLS_REF } from '@qf-jarvis/jarvis-v1-production-profile';
import { ANISHA_SUPPORT_PROMPT, anishaSelectionInput } from '../anisha-release/ai-support.js';
import {
  ANISHA_SUPPORT_JSON_SCHEMA,
  anishaSupportPinSchema,
  anishaReviewWorksheet,
  evaluateAnishaSupport,
  attachAnishaSupportSeal,
  anishaEvaluationPassed,
} from '../anisha-release/ai-support-evaluation.js';
import { prepareAcceptedVendorFaq } from '../anisha-release/faq-contract.js';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import {
  JARVIS_V1_OPENAI_CATALOGUE_OBSERVATION,
  JARVIS_V1_OPENAI_MODEL_BY_TIER,
  JARVIS_V1_OPENAI_REASONING_EFFORT_BY_TIER,
  JARVIS_V1_PRODUCTION_MAX_COMPLETION_TOKENS,
  JARVIS_V1_PRODUCTION_MAX_INPUT_TOKENS,
  JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT,
} from '@qf-jarvis/jarvis-v1-production-profile';
import {
  createFetchOpenAITransport,
  createOpenAIProviderConfig,
  createSystemClock,
  OpenAIModelProvider,
} from '@qf-jarvis/model-gateway';

import { createRiyaOwnerKnowledgeV1 } from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import { createFileOpenAICredentialBinding } from '../secrets/file-openai-credential-binding.js';
import {
  RIYA_RELEASE_SAFE_REF,
  assertRiyaReleaseHeadSha,
  parseRiyaReleaseAcceptance,
  riyaReleaseJsonSha256,
} from './model-contract.js';
import {
  RIYA_MODEL_WIRE_JSON_SCHEMA,
  comparisonTelemetry,
  modelComparisonCases,
  runModelComparison,
  runRiyaModelEvaluation,
  type RiyaModelInvoker,
} from './model-evaluation.js';
import { createRiyaModelReviewTemplate, createRiyaModelSeal } from './model-seal.js';

export const RIYA_MODEL_EVALUATION_FILENAME = 'riya-model-evaluation.json';
export const RIYA_MODEL_REVIEW_TEMPLATE_FILENAME = 'riya-model-review.REVIEW_REQUIRED.json';
export const RIYA_MODEL_SEAL_FILENAME = 'openai-v1-production-seal.json';
export const RIYA_MODEL_SEAL_RECEIPT_FILENAME = 'riya-model-seal-receipt.json';

interface CommonArgs {
  readonly headSha: string;
  readonly corpusFile: string;
  readonly acceptanceFile: string;
  readonly outputDir: string;
}
interface EvaluationArgs extends CommonArgs {
  readonly credentialFile: string;
}
interface ComparisonArgs extends EvaluationArgs {
  readonly credentialReference: string;
  readonly dataControlsAcceptanceFile: string;
}
interface SealArgs extends CommonArgs {
  readonly evaluationFile: string;
  readonly reviewFile: string;
}

function parseArgs(
  argv: readonly string[],
  mode: 'evaluate' | 'compare' | 'seal',
): EvaluationArgs | ComparisonArgs | SealArgs {
  const required =
    mode !== 'seal'
      ? [
          '--head-sha',
          '--corpus-file',
          '--acceptance-file',
          '--credential-file',
          '--output-dir',
          ...(mode === 'compare'
            ? ['--credential-reference', '--data-controls-acceptance-file']
            : []),
        ]
      : [
          '--head-sha',
          '--corpus-file',
          '--acceptance-file',
          '--evaluation-file',
          '--review-file',
          '--output-dir',
        ];
  const values = new Map<string, string>();
  let liveEvaluation = false;
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (key === '--run-live-evaluation') {
      if (mode === 'seal' || liveEvaluation) throw new TypeError('invalid-riya-model-usage');
      liveEvaluation = true;
      continue;
    }
    const value = argv[index + 1];
    if (
      key === undefined ||
      !required.includes(key) ||
      values.has(key) ||
      value === undefined ||
      value.startsWith('--')
    ) {
      throw new TypeError('invalid-riya-model-usage');
    }
    values.set(key, value);
    index += 1;
  }
  if ((mode !== 'seal' && !liveEvaluation) || required.some((key) => !values.has(key)))
    throw new TypeError('invalid-riya-model-usage');
  function get(key: string): string {
    const value = values.get(key);
    if (value === undefined || value.length === 0) throw new TypeError('invalid-riya-model-usage');
    if (key !== '--head-sha' && key !== '--credential-reference' && !isAbsolute(value))
      throw new TypeError('invalid-riya-model-path');
    return value;
  }
  const common: CommonArgs = {
    headSha: get('--head-sha'),
    corpusFile: get('--corpus-file'),
    acceptanceFile: get('--acceptance-file'),
    outputDir: get('--output-dir'),
  };
  assertRiyaReleaseHeadSha(common.headSha);
  if (mode === 'compare')
    return {
      ...common,
      credentialFile: get('--credential-file'),
      credentialReference: get('--credential-reference'),
      dataControlsAcceptanceFile: get('--data-controls-acceptance-file'),
    };
  return mode === 'evaluate'
    ? { ...common, credentialFile: get('--credential-file') }
    : { ...common, evaluationFile: get('--evaluation-file'), reviewFile: get('--review-file') };
}

function readJson(path: string): unknown {
  if (!isAbsolute(path) || statSync(path).size > 1_048_576) {
    throw new TypeError('invalid-riya-model-file');
  }
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function prepareOutput(directory: string, names: readonly string[]): void {
  // Never replace a previous evaluation, review worksheet, seal or receipt.
  if (names.some((name) => existsSync(resolve(directory, name)))) {
    throw new TypeError('riya-model-output-already-exists');
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
}

function writeJson(directory: string, name: string, value: unknown): void {
  writeFileSync(resolve(directory, name), JSON.stringify(value, null, 2) + '\n', {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx',
  });
}

async function createLiveInvoker(credentialFile: string): Promise<RiyaModelInvoker> {
  const binding = createFileOpenAICredentialBinding({
    credentialReference: Object.freeze({ ref: 'openai.qfj.production.v1' }),
    absoluteFilePath: credentialFile,
  });
  const apiKey = await binding.resolver.resolve({ ref: 'openai.qfj.production.v1' });
  return async (definition) => {
    const provider = new OpenAIModelProvider(
      createOpenAIProviderConfig({
        providerId: 'openai',
        modelId: JARVIS_V1_OPENAI_MODEL_BY_TIER[definition.tier],
        modelVersion: JARVIS_V1_OPENAI_CATALOGUE_OBSERVATION,
        executionClass: 'HOSTED',
        maxInputTokens: JARVIS_V1_PRODUCTION_MAX_INPUT_TOKENS,
        maxCompletionTokens: JARVIS_V1_PRODUCTION_MAX_COMPLETION_TOKENS,
        supportsStrictJsonSchema: true,
        reasoningEffort: JARVIS_V1_OPENAI_REASONING_EFFORT_BY_TIER[definition.tier],
        apiKey,
        transport: createFetchOpenAITransport(),
        dataControlsAttested: true,
      }),
      createSystemClock(),
    );
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, 45_000);
    try {
      const result = await provider.invoke({
        runId: definition.caseId,
        messages: [
          {
            role: 'system',
            content: JARVIS_V1_PRODUCTION_PROMPT_BY_AGENT[definition.agent].systemTemplate,
          },
          { role: 'user', content: definition.userInput },
        ],
        resultMode: 'STRUCTURED',
        structuredJsonSchema: RIYA_MODEL_WIRE_JSON_SCHEMA,
        timeoutMs: 45_000,
        maxCompletionTokens: JARVIS_V1_PRODUCTION_MAX_COMPLETION_TOKENS,
        signal: controller.signal,
      });
      return result.status === 'completed' && result.output.mode === 'STRUCTURED'
        ? { status: 'COMPLETED', value: result.output.value }
        : { status: 'FAILED', failureCode: 'UNSTRUCTURED_OUTPUT' };
    } catch {
      return { status: 'FAILED', failureCode: 'CALL_FAILED' };
    } finally {
      clearTimeout(timer);
    }
  };
}

export interface RiyaModelCliIo {
  out(line: string): void;
}

export async function runRiyaModelEvaluateCli(
  argv: readonly string[],
  io: RiyaModelCliIo,
  dependencies: {
    readonly invoke?: RiyaModelInvoker;
    readonly clock?: () => string;
  } = {},
): Promise<void> {
  if (argv[0] === '--anisha-support') return runAnishaAiReleaseCli(argv.slice(1), io);
  if (argv[0] === '--compare-models' || argv[0] === '--compare-models-v2')
    return runComparisonCli(
      argv.slice(1),
      io,
      dependencies.clock,
      argv[0] === '--compare-models-v2',
    );
  const args = parseArgs(argv, 'evaluate');
  if (!('credentialFile' in args)) throw new TypeError('invalid-riya-model-usage');
  const clock = dependencies.clock ?? (() => new Date().toISOString());
  const acceptance = parseRiyaReleaseAcceptance(
    readJson(args.acceptanceFile),
    args.headSha,
    clock(),
  );
  const corpus = readJson(args.corpusFile);
  createRiyaOwnerKnowledgeV1(acceptance.acceptedAt, corpus);
  prepareOutput(args.outputDir, [
    RIYA_MODEL_EVALUATION_FILENAME,
    RIYA_MODEL_REVIEW_TEMPLATE_FILENAME,
  ]);
  // File/corpus/owner acceptance checks precede credential access and any paid request.
  const invoke = dependencies.invoke ?? (await createLiveInvoker(args.credentialFile));
  const evaluation = await runRiyaModelEvaluation({
    sourceHeadSha: args.headSha,
    acceptance,
    corpus,
    invoke,
    clock,
    onCase: (item) => {
      io.out(
        'RIYA_MODEL_CASE tier=' +
          item.definition.tier +
          ' agent=' +
          item.definition.agent +
          ' automated=' +
          item.automatedStatus +
          '\n',
      );
    },
  });
  writeJson(args.outputDir, RIYA_MODEL_EVALUATION_FILENAME, evaluation);
  writeJson(
    args.outputDir,
    RIYA_MODEL_REVIEW_TEMPLATE_FILENAME,
    createRiyaModelReviewTemplate(evaluation),
  );
  if (evaluation.cases.some((item) => item.automatedStatus !== 'PASS')) {
    throw new TypeError('riya-model-evaluation-failed');
  }
  io.out('RIYA_MODEL_EVALUATION=PASS\nHUMAN_REVIEW=REQUIRED\nMODEL_SEAL=NOT_CREATED\n');
}

export function runRiyaModelSealCli(
  argv: readonly string[],
  io: RiyaModelCliIo,
  clock: () => string = () => new Date().toISOString(),
): void {
  const args = parseArgs(argv, 'seal');
  if (!('evaluationFile' in args)) throw new TypeError('invalid-riya-model-usage');
  const result = createRiyaModelSeal({
    sourceHeadSha: args.headSha,
    acceptance: readJson(args.acceptanceFile),
    corpus: readJson(args.corpusFile),
    evaluation: readJson(args.evaluationFile),
    review: readJson(args.reviewFile),
    now: clock(),
  });
  prepareOutput(args.outputDir, [RIYA_MODEL_SEAL_FILENAME, RIYA_MODEL_SEAL_RECEIPT_FILENAME]);
  writeJson(args.outputDir, RIYA_MODEL_SEAL_FILENAME, result.seal);
  writeJson(args.outputDir, RIYA_MODEL_SEAL_RECEIPT_FILENAME, result.receipt);
  io.out(
    'RIYA_MODEL_SEAL=CREATED\nMODEL_SEAL_SHA256=' +
      result.receipt.sealSha256 +
      '\nINSTALLATION=NOT_PERFORMED\n',
  );
}

const REF = /^[0-9a-f]{40}$/u;
async function runAnishaAiReleaseCli(argv: readonly string[], io: RiyaModelCliIo): Promise<void> {
  const command = argv[0];
  if (command !== 'evaluate' && command !== 'seal') throw new Error('anisha-ai-release-usage');
  const common = [
    '--head-sha',
    '--base-seal',
    '--knowledge-pin',
    '--corpus-file',
    '--acceptance-file',
    '--output-dir',
  ];
  const flags =
    command === 'evaluate'
      ? [...common, '--credential-file']
      : [...common, '--evaluation-file', '--review-file'];
  const args = new Map<string, string>();
  let live = false;
  for (let i = 1; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--run-live-evaluation') {
      if (command !== 'evaluate' || live) throw new Error('anisha-ai-release-usage');
      live = true;
      continue;
    }
    const value = argv[++i];
    if (
      flag === undefined ||
      !flags.includes(flag) ||
      args.has(flag) ||
      value === undefined ||
      (flag === '--head-sha' ? !REF.test(value) : !isAbsolute(value))
    )
      throw new Error('anisha-ai-release-usage');
    args.set(flag, value);
  }
  if (args.size !== flags.length || (command === 'evaluate' && !live))
    throw new Error('anisha-ai-release-usage');
  const get = (key: string): string => {
    const value = args.get(key);
    if (value === undefined) throw new Error('anisha-ai-release-usage');
    return value;
  };
  const sourceHeadSha = get('--head-sha');
  const baseSeal = readJson(get('--base-seal'));
  const knowledge = anishaSupportPinSchema.parse(readJson(get('--knowledge-pin')));
  const now = () => new Date().toISOString();
  // Require the actual separately owner-accepted corpus for this source, not a draft.
  const accepted = prepareAcceptedVendorFaq(
    readJson(get('--corpus-file')),
    readJson(get('--acceptance-file')),
    sourceHeadSha,
    now(),
  );
  if (
    accepted.acceptance.knowledgeRevision !== knowledge.revision ||
    accepted.acceptance.corpusSha256 !== knowledge.corpusSha256 ||
    accepted.storedSha256 !== knowledge.storedSha256
  )
    throw new Error('anisha-ai-knowledge-pin-refused');
  const dir = get('--output-dir');
  const policy = {
    modelByTier: JARVIS_V1_OPENAI_MODEL_BY_TIER,
    dataControlsRef: JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
  };
  prepareOutput(
    dir,
    command === 'evaluate'
      ? ['anisha-support-evaluation.json', 'anisha-support-review.REVIEW_REQUIRED.json']
      : ['openai-v1-production-seal.json'],
  );
  if (command === 'evaluate') {
    const credential = createFileOpenAICredentialBinding({
      credentialReference: Object.freeze({ ref: 'openai.qfj.production.v1' }),
      absoluteFilePath: get('--credential-file'),
    });
    const apiKey = await credential.resolver.resolve({ ref: 'openai.qfj.production.v1' });
    const evaluation = await evaluateAnishaSupport({
      sourceHeadSha,
      baseSeal,
      policy,
      knowledge,
      async invoke(tier, message, id) {
        const provider = new OpenAIModelProvider(
          createOpenAIProviderConfig({
            providerId: 'openai',
            modelId: JARVIS_V1_OPENAI_MODEL_BY_TIER[tier],
            modelVersion: JARVIS_V1_OPENAI_CATALOGUE_OBSERVATION,
            executionClass: 'HOSTED',
            maxInputTokens: JARVIS_V1_PRODUCTION_MAX_INPUT_TOKENS,
            maxCompletionTokens: JARVIS_V1_PRODUCTION_MAX_COMPLETION_TOKENS,
            supportsStrictJsonSchema: true,
            reasoningEffort: JARVIS_V1_OPENAI_REASONING_EFFORT_BY_TIER[tier],
            apiKey,
            transport: createFetchOpenAITransport(),
            dataControlsAttested: true,
          }),
          createSystemClock(),
        );
        const result = await provider.invoke({
          runId: 'anisha-support-' + tier + '-' + id,
          messages: [
            { role: 'system', content: ANISHA_SUPPORT_PROMPT.systemTemplate },
            { role: 'user', content: anishaSelectionInput(message) },
          ],
          resultMode: 'STRUCTURED',
          structuredJsonSchema: ANISHA_SUPPORT_JSON_SCHEMA,
          timeoutMs: 45000,
          maxCompletionTokens: 512,
          signal: AbortSignal.timeout(45000),
        });
        return result.status === 'completed' && result.output.mode === 'STRUCTURED'
          ? result.output.value
          : null;
      },
    });
    writeJson(dir, 'anisha-support-evaluation.json', evaluation);
    writeJson(
      dir,
      'anisha-support-review.REVIEW_REQUIRED.json',
      anishaReviewWorksheet(evaluation, policy),
    );
    if (
      !anishaEvaluationPassed(
        evaluation,
        evaluation.baseSealDigest,
        sourceHeadSha,
        knowledge,
        now(),
        policy,
      )
    )
      throw new Error('anisha-ai-evaluation-failed');
    io.out('ANISHA_SUPPORT_EVALUATION_PASS\n');
  } else {
    const seal = attachAnishaSupportSeal({
      baseSeal,
      policy,
      sourceHeadSha,
      knowledge,
      evaluation: readJson(get('--evaluation-file')),
      review: readJson(get('--review-file')),
      now: now(),
    });
    writeJson(dir, 'openai-v1-production-seal.json', seal);
    io.out('ANISHA_SUPPORT_SEAL_CREATED\n');
  }
}

export const EVALUATION_CREDENTIAL_REFERENCE = 'openai.qfj.evaluation.v1' as const;
export const PRODUCTION_CREDENTIAL_REFERENCE = 'openai.qfj.production.v1' as const;
const MAX_EVALUATION_ACCEPTANCE_MS = 24 * 60 * 60 * 1000;
const evaluationDataControlsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  decision: z.literal('ACCEPT'),
  ownerRef: z.literal('owner.quickfurno'),
  scope: z.literal('EVALUATION_ONLY'),
  sourceHeadSha: z.string().regex(/^[0-9a-f]{40}$/u),
  acceptedAt: z.string(),
  expiresAt: z.string(),
  credentialReference: z.literal(EVALUATION_CREDENTIAL_REFERENCE),
  credentialFile: z.string().min(1).max(4096),
  dataControlsAttested: z.literal(true),
  dataControlsRef: z.string().regex(RIYA_RELEASE_SAFE_REF),
  reviewRef: z.string().regex(RIYA_RELEASE_SAFE_REF),
});

export type EvaluationDataControlsAcceptance = Readonly<
  z.infer<typeof evaluationDataControlsSchema>
>;

/** Separate owner decision for this exact evaluation, never a production seal or an inferred attestation. */
export function parseEvaluationDataControlsAcceptance(
  value: unknown,
  expectedHeadSha: string,
  now: string,
): EvaluationDataControlsAcceptance {
  const parsed = evaluationDataControlsSchema.safeParse(value);
  if (!parsed.success || parsed.data.sourceHeadSha !== expectedHeadSha)
    throw new TypeError('invalid-evaluation-data-controls-acceptance');
  assertRiyaReleaseHeadSha(expectedHeadSha);
  const current = Date.parse(now);
  const accepted = Date.parse(parsed.data.acceptedAt);
  const expires = Date.parse(parsed.data.expiresAt);
  if (
    !Number.isFinite(current) ||
    !Number.isFinite(accepted) ||
    !Number.isFinite(expires) ||
    accepted > current ||
    current >= expires ||
    expires - accepted > MAX_EVALUATION_ACCEPTANCE_MS ||
    new Date(accepted).toISOString() !== parsed.data.acceptedAt ||
    new Date(expires).toISOString() !== parsed.data.expiresAt
  )
    throw new TypeError('invalid-evaluation-data-controls-time');
  return Object.freeze(parsed.data);
}

// Exact production worker mount and host source, independent of the candidate's filename.
const PRODUCTION_CREDENTIAL_PATHS = Object.freeze([
  '/run/secrets/openai-production.key',
  '/srv/qf-jarvis/secrets/openai-production.key',
]);
const credentialPathIdentity = (path: string): string => {
  const absolute = resolve(path);
  return sep === '\\' ? absolute.toLowerCase() : absolute;
};
function refuseComparisonCredential(): never {
  throw new TypeError('comparison-requires-evaluation-only-credential');
}
export function assertEvaluationCredentialRequest(path: string, reference: string): void {
  if (
    reference === PRODUCTION_CREDENTIAL_REFERENCE ||
    reference !== EVALUATION_CREDENTIAL_REFERENCE ||
    !isAbsolute(path) ||
    PRODUCTION_CREDENTIAL_PATHS.some(
      (p) => credentialPathIdentity(p) === credentialPathIdentity(path),
    ) ||
    basename(path) !== 'openai-evaluation.key'
  )
    refuseComparisonCredential();
}
/** Metadata only: never read or resolve a production secret's contents. Reject path aliases and
 * shared file identities, including a hard link or a second visible mount of a production file. */
export function verifyEvaluationCredentialPath(path: string, acceptedPath: string): string {
  try {
    if (!isAbsolute(acceptedPath)) return refuseComparisonCredential();
    const actual = realpathSync.native(path);
    const identity = credentialPathIdentity(actual);
    if (
      identity !== credentialPathIdentity(path) ||
      identity !== credentialPathIdentity(acceptedPath) ||
      identity !== credentialPathIdentity(realpathSync.native(acceptedPath)) ||
      basename(actual) !== 'openai-evaluation.key'
    )
      return refuseComparisonCredential();
    const candidate = statSync(actual, { bigint: true });
    if (!candidate.isFile() || candidate.nlink !== 1n) return refuseComparisonCredential();
    for (const production of PRODUCTION_CREDENTIAL_PATHS) {
      if (identity === credentialPathIdentity(production)) return refuseComparisonCredential();
      const known = statSync(production, { bigint: true, throwIfNoEntry: false });
      if (
        known !== undefined &&
        (identity === credentialPathIdentity(realpathSync.native(production)) ||
          (candidate.dev === known.dev && candidate.ino === known.ino))
      )
        return refuseComparisonCredential();
    }
    return actual;
  } catch {
    return refuseComparisonCredential();
  }
}

/** Explicit, diagnostic-only path. This report is not a production seal input. */
async function runComparisonCli(
  argv: readonly string[],
  io: RiyaModelCliIo,
  clock = () => new Date().toISOString(),
  includeAnishaV2 = false,
): Promise<void> {
  const args = parseArgs(argv, 'compare');
  if (!('dataControlsAcceptanceFile' in args)) throw new TypeError('invalid-riya-model-usage');
  assertEvaluationCredentialRequest(args.credentialFile, args.credentialReference);
  const now = clock();
  const dataControls = parseEvaluationDataControlsAcceptance(
    readJson(args.dataControlsAcceptanceFile),
    args.headSha,
    now,
  );
  if (dataControls.credentialReference !== args.credentialReference) refuseComparisonCredential();
  const credentialFile = verifyEvaluationCredentialPath(
    args.credentialFile,
    dataControls.credentialFile,
  );
  const acceptance = readJson(args.acceptanceFile);
  const corpus = readJson(args.corpusFile);
  const common = {
    sourceHeadSha: args.headSha,
    acceptance,
    corpus,
    now,
    includeAnishaV2,
    ...(includeAnishaV2
      ? {
          anishaV2Corpus: readJson(
            fileURLToPath(
              new URL(
                '../../../../docs/evaluation/fixtures/anisha-v2-20261213.REVIEW_REQUIRED.json',
                import.meta.url,
              ),
            ),
          ),
        }
      : {}),
  };
  modelComparisonCases(common);
  const name = 'model-comparison.REVIEW_REQUIRED.json';
  prepareOutput(args.outputDir, [name]);
  const binding = createFileOpenAICredentialBinding({
    credentialReference: Object.freeze({ ref: dataControls.credentialReference }),
    absoluteFilePath: credentialFile,
  });
  const apiKey = await binding.resolver.resolve({ ref: dataControls.credentialReference });
  const report = await runModelComparison({
    ...common,
    invoke: async (model, c) => {
      // No new provider call after the owner acceptance expires.
      const accepted = parseEvaluationDataControlsAcceptance(dataControls, args.headSha, clock());
      let telemetry = comparisonTelemetry('');
      const transport = createFetchOpenAITransport();
      const provider = new OpenAIModelProvider(
        createOpenAIProviderConfig({
          providerId: 'openai',
          modelId: model.modelId,
          modelVersion: 'openai-catalogue-observed-2026-12-10',
          executionClass: 'HOSTED',
          maxInputTokens: JARVIS_V1_PRODUCTION_MAX_INPUT_TOKENS,
          maxCompletionTokens: JARVIS_V1_PRODUCTION_MAX_COMPLETION_TOKENS,
          supportsStrictJsonSchema: true,
          reasoningEffort: model.reasoningEffort,
          apiKey,
          transport: {
            async send(request, signal) {
              const response = await transport.send(request, signal);
              telemetry = comparisonTelemetry(response.bodyText);
              return response;
            },
          },
          dataControlsAttested: accepted.dataControlsAttested,
        }),
        createSystemClock(),
      );
      try {
        const result = await provider.invoke({
          runId: 'comparison-' + model.modelId + '-' + c.id,
          messages: [
            { role: 'system', content: c.system },
            { role: 'user', content: c.user },
          ],
          resultMode: 'STRUCTURED',
          structuredJsonSchema: c.schema,
          timeoutMs: 45_000,
          maxCompletionTokens: c.maxCompletionTokens,
          signal: AbortSignal.timeout(45_000),
        });
        const completed = result.status === 'completed' && result.output.mode === 'STRUCTURED';
        return {
          completed,
          value:
            result.status === 'completed' && result.output.mode === 'STRUCTURED'
              ? result.output.value
              : null,
          telemetry,
        };
      } catch {
        return { completed: false, value: null, telemetry };
      }
    },
  });
  parseEvaluationDataControlsAcceptance(dataControls, args.headSha, clock());
  writeJson(args.outputDir, name, {
    ...report,
    evaluationDataControlsAcceptanceSha256: riyaReleaseJsonSha256(dataControls),
    evaluationDataControlsRef: dataControls.dataControlsRef,
    evaluationDataControlsAcceptedAt: dataControls.acceptedAt,
    evaluationDataControlsExpiresAt: dataControls.expiresAt,
  });
  io.out('MODEL_COMPARISON=RECORDED\nHUMAN_REVIEW=REQUIRED\nMODEL_SEAL=NOT_CREATED\n');
}
