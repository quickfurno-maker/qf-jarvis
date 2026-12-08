import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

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
import { assertRiyaReleaseHeadSha, parseRiyaReleaseAcceptance } from './model-contract.js';
import {
  RIYA_MODEL_WIRE_JSON_SCHEMA,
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
interface SealArgs extends CommonArgs {
  readonly evaluationFile: string;
  readonly reviewFile: string;
}

function parseArgs(argv: readonly string[], mode: 'evaluate' | 'seal'): EvaluationArgs | SealArgs {
  const required =
    mode === 'evaluate'
      ? ['--head-sha', '--corpus-file', '--acceptance-file', '--credential-file', '--output-dir']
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
      if (mode !== 'evaluate' || liveEvaluation) throw new TypeError('invalid-riya-model-usage');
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
  if ((mode === 'evaluate' && !liveEvaluation) || required.some((key) => !values.has(key)))
    throw new TypeError('invalid-riya-model-usage');
  function get(key: string): string {
    const value = values.get(key);
    if (value === undefined || value.length === 0) throw new TypeError('invalid-riya-model-usage');
    if (key !== '--head-sha' && !isAbsolute(value)) throw new TypeError('invalid-riya-model-path');
    return value;
  }
  const common: CommonArgs = {
    headSha: get('--head-sha'),
    corpusFile: get('--corpus-file'),
    acceptanceFile: get('--acceptance-file'),
    outputDir: get('--output-dir'),
  };
  assertRiyaReleaseHeadSha(common.headSha);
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
