import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import {
  readRiyaOwnerKnowledgeV1Artifact,
  RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';
import { bindOpenAIV1SealForProduction } from '../quickfurno-whatsapp/openai-production-seal-binding.js';
import { validateQuickFurnoWhatsAppProductionWorkerConfigInput } from '../quickfurno-whatsapp/production-worker-config.js';
import {
  assertRiyaReleaseHeadSha,
  parseRiyaReleaseAcceptance,
  riyaReleaseJsonSha256,
} from './model-contract.js';

export const RIYA_RELEASE_MODEL_SEAL_FILE = '/run/secrets/openai-v1-production-seal.json';
export const RIYA_RELEASE_EMBEDDING_KEY_FILE = '/run/secrets/embedding-production.key';

/** Public review material; contains no credentials and is not a runnable full config. */
export function createRiyaHybridWorkerPatch(sourceHeadSha: string, corpus: unknown) {
  assertRiyaReleaseHeadSha(sourceHeadSha);
  const records = readRiyaOwnerKnowledgeV1Artifact(corpus);
  const bounds = { candidatePool: 64, maxResults: 4, maxContentChars: 4096 };
  return {
    revision: sourceHeadSha,
    agentLanes: ['RIYA', 'ANISHA'] as const,
    openai: { sealFile: RIYA_RELEASE_MODEL_SEAL_FILE },
    knowledge: {
      mode: 'HYBRID' as const,
      revision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      embedding: {
        executionClass: 'HOSTED' as const,
        endpoint: 'https://api.openai.com/v1/embeddings',
        modelRef: 'text-embedding-3-small',
        credentialFile: RIYA_RELEASE_EMBEDDING_KEY_FILE,
        timeoutMs: 20_000,
        maxBatchItems: 64,
        maxInputChars: 64_000,
      },
      semanticCache: { mode: 'DISABLED' as const },
      agents: {
        RIYA: {
          ...bounds,
          topicFilters: records.map(
            (record) => 'riya.quickfurno.' + record.id.slice('riya.quickfurno.v1.'.length),
          ),
        },
        // Schema-required policies do not enable a lane or widen CLIENT permissions.
        ANISHA: { ...bounds, topicFilters: ['anisha.vendor.support'] },
        AAROHI: { ...bounds, topicFilters: ['aarohi.disabled'] },
      },
    },
  };
}

export function prepareRiyaHybridWorkerConfig(input: {
  readonly base: unknown;
  readonly sourceHeadSha: string;
  readonly corpus: unknown;
  readonly acceptance: unknown;
  readonly modelSeal: unknown;
  readonly now?: string;
}) {
  const acceptance = parseRiyaReleaseAcceptance(input.acceptance, input.sourceHeadSha, input.now);
  validateQuickFurnoWhatsAppProductionWorkerConfigInput(input.base);
  const base = input.base;
  if (
    base.environment !== 'production' ||
    base.openai === undefined ||
    base.database === undefined ||
    base.turnStore?.mode !== 'POSTGRES'
  ) {
    throw new TypeError('riya-worker-config-requires-production-openai-postgres');
  }
  const patch = createRiyaHybridWorkerPatch(input.sourceHeadSha, input.corpus);
  const binding = bindOpenAIV1SealForProduction(
    input.modelSeal,
    input.sourceHeadSha,
    RIYA_OWNER_KNOWLEDGE_V1_REVISION,
  );
  if (!binding.ok) throw new TypeError('riya-worker-config-model-seal-mismatch');
  const config = {
    ...base,
    revision: patch.revision,
    agentLanes: [...patch.agentLanes],
    openai: { ...base.openai, sealFile: patch.openai.sealFile },
    knowledge: patch.knowledge,
  };
  validateQuickFurnoWhatsAppProductionWorkerConfigInput(config);
  return {
    config,
    receipt: {
      schemaVersion: 1,
      protocol: 'qfj.riya-worker-config.v1',
      sourceHeadSha: input.sourceHeadSha,
      knowledgeRevision: RIYA_OWNER_KNOWLEDGE_V1_REVISION,
      corpusSha256: RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
      acceptanceSha256: riyaReleaseJsonSha256(acceptance),
      modelSealSha256: riyaReleaseJsonSha256(input.modelSeal),
      changedPaths: ['revision', 'agentLanes', 'openai.sealFile', 'knowledge'],
      activation: 'NOT_PERFORMED',
    },
  };
}

function readJsonFile(path: string, maxBytes: number): unknown {
  const bytes = readFileSync(path);
  if (bytes.length === 0 || bytes.length > maxBytes) throw new TypeError('riya-config-input-size');
  return JSON.parse(bytes.toString('utf8')) as unknown;
}

const CLI_FLAGS = [
  '--head-sha',
  '--base-config',
  '--corpus-file',
  '--acceptance-file',
  '--model-seal-file',
  '--output-dir',
] as const;

export function runRiyaWorkerConfigCli(args: readonly string[]): void {
  const options = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (
      flag === undefined ||
      !(CLI_FLAGS as readonly string[]).includes(flag) ||
      value === undefined ||
      value.startsWith('--') ||
      options.has(flag)
    )
      throw new TypeError('invalid-riya-worker-config-arguments');
    options.set(flag, value);
  }
  if (options.size !== CLI_FLAGS.length)
    throw new TypeError('missing-riya-worker-config-arguments');
  const required = (flag: (typeof CLI_FLAGS)[number]): string => {
    const value = options.get(flag);
    if (value === undefined) throw new TypeError('missing-riya-worker-config-arguments');
    if (flag !== '--head-sha' && !isAbsolute(value))
      throw new TypeError('riya-config-path-not-absolute');
    return value;
  };
  const basePath = required('--base-config');
  const baseBytes = readFileSync(basePath);
  if (baseBytes.length === 0 || baseBytes.length > 256 * 1024)
    throw new TypeError('riya-config-input-size');
  const prepared = prepareRiyaHybridWorkerConfig({
    sourceHeadSha: required('--head-sha'),
    base: JSON.parse(baseBytes.toString('utf8')) as unknown,
    corpus: readJsonFile(required('--corpus-file'), 256 * 1024),
    acceptance: readJsonFile(required('--acceptance-file'), 256 * 1024),
    modelSeal: readJsonFile(required('--model-seal-file'), 512 * 1024),
  });
  const bytes = JSON.stringify(prepared.config, null, 2) + '\n';
  const output = required('--output-dir');
  // A new private directory avoids replacing an existing operator candidate.
  mkdirSync(output, { mode: 0o700 });
  writeFileSync(join(output, 'qf-jarvis-whatsapp-worker.json'), bytes, { mode: 0o600, flag: 'wx' });
  writeFileSync(
    join(output, 'riya-worker-config-receipt.json'),
    JSON.stringify(
      {
        ...prepared.receipt,
        baseConfigFileSha256: createHash('sha256').update(baseBytes).digest('hex'),
        candidateConfigFileSha256: createHash('sha256').update(bytes).digest('hex'),
      },
      null,
      2,
    ) + '\n',
    { mode: 0o600, flag: 'wx' },
  );
}
