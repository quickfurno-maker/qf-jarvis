import {
  runAnishaKnowledgeCommand,
  runOwnerRagCommand,
  type OwnerRagRequest,
  type AnishaKnowledgeCommand,
} from '../anisha-release/knowledge-runner.js';
import { createHash } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { ownerRagAgentSchema } from '../knowledge-freshness/owner-rag-input.js';
import type { RagQualityAgent } from '../knowledge-freshness/owner-rag-quality.js';

import {
  closeDatabasePool,
  createDatabaseConfig,
  createDatabasePool,
  type DatabasePool,
} from '@qf-jarvis/event-backbone';
import { createOpenAICompatibleEmbeddingPort } from '@qf-jarvis/openai-compatible-embedding-adapter';

import {
  knowledgeFailure,
  parseRiyaKnowledgeConfig,
  RIYA_KNOWLEDGE_COMMANDS,
  RIYA_KNOWLEDGE_MIGRATION_FILE,
  RiyaKnowledgeError,
  validHeadSha,
  type RiyaKnowledgeCommand,
  type RiyaKnowledgeReceipt,
} from './knowledge-contract.js';
import {
  runRiyaKnowledgeCommand,
  runRagQualityCommand,
  type RagQualityRequest,
} from './knowledge-runner.js';

export interface RiyaKnowledgeArguments {
  readonly command: RiyaKnowledgeCommand;
  readonly configFile: string;
  readonly sourceHeadSha: string;
  readonly outputDir: string;
  readonly corpusFile?: string;
  readonly acceptanceFile?: string;
  readonly holdFile?: string;
  readonly modelSealFile?: string;
  readonly expectedActiveRevision?: string;
}
export function parseRiyaKnowledgeArguments(argv: readonly string[]): RiyaKnowledgeArguments {
  const command = argv[0];
  if (
    !RIYA_KNOWLEDGE_COMMANDS.includes(command as RiyaKnowledgeCommand) ||
    argv.length > 21 ||
    argv.length % 2 !== 1
  ) {
    knowledgeFailure('knowledge-cli-arguments-invalid');
  }
  const allowed = new Set([
    '--config',
    '--head-sha',
    '--output-dir',
    '--corpus-file',
    '--acceptance-file',
    '--hold-file',
    '--model-seal-file',
    '--expected-active-revision',
  ]);
  const args = new Map<string, string>();
  for (let index = 1; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (
      flag === undefined ||
      !allowed.has(flag) ||
      args.has(flag) ||
      value === undefined ||
      value.startsWith('--') ||
      !value ||
      value.length > 4096 ||
      /\p{Cc}/u.test(value)
    ) {
      knowledgeFailure('knowledge-cli-arguments-invalid');
    }
    args.set(flag, value);
  }
  const configFile = args.get('--config');
  const sourceHeadSha = args.get('--head-sha');
  const outputDir = args.get('--output-dir');
  const corpusFile = args.get('--corpus-file');
  const acceptanceFile = args.get('--acceptance-file');
  const holdFile = args.get('--hold-file');
  const modelSealFile = args.get('--model-seal-file');
  const expectedActiveRevision = args.get('--expected-active-revision');
  const writes = command === 'publish' || command === 'activate';
  if (
    configFile === undefined ||
    !validHeadSha(sourceHeadSha) ||
    outputDir === undefined ||
    (command !== 'preflight' && corpusFile === undefined) ||
    (writes && (acceptanceFile === undefined || holdFile === undefined)) ||
    (!writes && holdFile !== undefined) ||
    (command === 'activate' &&
      (modelSealFile === undefined || expectedActiveRevision === undefined)) ||
    (command !== 'activate' &&
      (modelSealFile !== undefined || expectedActiveRevision !== undefined)) ||
    (command === 'preflight' && acceptanceFile !== undefined)
  )
    knowledgeFailure('knowledge-cli-arguments-invalid');
  return {
    command: command as RiyaKnowledgeCommand,
    configFile,
    sourceHeadSha,
    outputDir,
    ...(corpusFile === undefined ? {} : { corpusFile }),
    ...(acceptanceFile === undefined ? {} : { acceptanceFile }),
    ...(holdFile === undefined ? {} : { holdFile }),
    ...(modelSealFile === undefined ? {} : { modelSealFile }),
    ...(expectedActiveRevision === undefined ? {} : { expectedActiveRevision }),
  };
}

function boundedRegularText(path: string | URL, limit: number): string {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit)
    knowledgeFailure('knowledge-input-file-invalid');
  return readFileSync(path, 'utf8');
}
function jsonFile(path: string, limit: number): unknown {
  return JSON.parse(boundedRegularText(path, limit)) as unknown;
}
export function assertRiyaWorkerHoldFile(path: string | undefined): void {
  if (path === undefined) knowledgeFailure('knowledge-worker-hold-required');
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink()) knowledgeFailure('knowledge-worker-hold-required');
  } catch {
    knowledgeFailure('knowledge-worker-hold-required');
  }
}
export function readRiyaKnowledgeSchemaChecksum(): string {
  const asset = new URL(
    './migrations/' + RIYA_KNOWLEDGE_MIGRATION_FILE,
    import.meta.resolve('@qf-jarvis/postgres-knowledge-index'),
  );
  return createHash('sha256').update(boundedRegularText(asset, 256_000), 'utf8').digest('hex');
}
export function safeRiyaKnowledgeErrorCode(error: unknown): string {
  return error instanceof RiyaKnowledgeError && /^knowledge-[a-z-]{1,100}$/u.test(error.code)
    ? error.code
    : 'knowledge-command-failed';
}

/** The only boundary that reads a DB connection file or embedding credential. */
export async function runRiyaKnowledgeCli(argv: readonly string[]): Promise<RiyaKnowledgeReceipt> {
  const args = parseRiyaKnowledgeArguments(argv);
  const config = parseRiyaKnowledgeConfig(jsonFile(args.configFile, 32_000), args.sourceHeadSha);
  const artifact = args.corpusFile === undefined ? undefined : jsonFile(args.corpusFile, 64_000);
  const acceptance =
    args.acceptanceFile === undefined ? undefined : jsonFile(args.acceptanceFile, 16_000);
  const modelSeal =
    args.modelSealFile === undefined ? undefined : jsonFile(args.modelSealFile, 512_000);
  const checksum = readRiyaKnowledgeSchemaChecksum();
  const writes = args.command === 'publish' || args.command === 'activate';
  if (writes) {
    if (
      !/^qf_jarvis_knowledge_ingestor(?:\.|$)/u.test(
        decodeURIComponent(new URL(config.database.connectionString).username),
      )
    ) {
      knowledgeFailure('knowledge-database-role-refused');
    }
    assertRiyaWorkerHoldFile(args.holdFile);
  }
  // Reserve evidence before database/provider effects. An existing receipt is never overwritten.
  const outputDir = resolve(args.outputDir);
  mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  if (!lstatSync(outputDir).isDirectory() || lstatSync(outputDir).isSymbolicLink())
    knowledgeFailure('knowledge-output-directory-invalid');
  const descriptor = openSync(
    join(outputDir, 'riya-knowledge-' + args.command + '.json'),
    'wx',
    0o600,
  );
  let pool: DatabasePool | undefined;
  try {
    pool = createDatabasePool(
      createDatabaseConfig({
        connectionString: config.database.connectionString,
        maxConnections: 1,
        applicationName: 'qf-riya-knowledge-publisher',
        connectionTimeoutMillis: 10_000,
        statementTimeoutMillis: 30_000,
        tls: {
          mode: 'verify-full',
          caCertificatePem: boundedRegularText(config.database.tls.caFile, 256_000),
        },
      }),
    );
    const connectionState = { failed: false };
    pool.on('error', () => {
      connectionState.failed = true;
    });
    const receipt = await runRiyaKnowledgeCommand(
      {
        command: args.command,
        sourceHeadSha: args.sourceHeadSha,
        schemaChecksum: checksum,
        ...(artifact === undefined ? {} : { artifact }),
        ...(acceptance === undefined ? {} : { acceptance }),
        ...(modelSeal === undefined ? {} : { modelSeal }),
        ...(args.expectedActiveRevision === undefined
          ? {}
          : { expectedActiveRevision: args.expectedActiveRevision }),
      },
      {
        pool,
        assertWorkerHold: () => {
          assertRiyaWorkerHoldFile(args.holdFile);
        },
        createEmbedding: () => {
          const bearerToken = boundedRegularText(config.embedding.credentialFile, 8_192).trim();
          if (!bearerToken || /[\r\n]/u.test(bearerToken))
            knowledgeFailure('knowledge-embedding-credential-invalid');
          return createOpenAICompatibleEmbeddingPort({
            endpoint: config.embedding.endpoint,
            modelRef: config.embedding.modelRef,
            executionClass: 'HOSTED',
            bearerToken,
            timeoutMs: 30_000,
            maxBatchItems: 11,
            maxInputChars: 64_000,
          });
        },
      },
    );
    if (connectionState.failed) knowledgeFailure('knowledge-database-connection-failed');
    writeFileSync(descriptor, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
    return receipt;
  } catch (error) {
    writeFileSync(
      descriptor,
      JSON.stringify(
        {
          schemaVersion: 1,
          command: args.command,
          result: 'FAILED',
          code: safeRiyaKnowledgeErrorCode(error),
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    throw new RiyaKnowledgeError(safeRiyaKnowledgeErrorCode(error));
  } finally {
    closeSync(descriptor);
    if (pool !== undefined) await closeDatabasePool(pool);
  }
}

/** Anisha uses the same mounted credential boundary, but a separate corpus and activation pointer. */
export async function runAnishaKnowledgeCli(argv: readonly string[]): Promise<unknown> {
  if (argv[0] === 'rag-evaluate' || argv[0] === 'rag-promote') return runRagQualityCli(argv);
  if (argv[0]?.startsWith('rag-')) return runOwnerRagCli(argv);
  const allowedCommands = ['preflight', 'publish', 'verify', 'evaluate', 'seal', 'activate'];
  const command = argv[0];
  if (
    command === undefined ||
    !allowedCommands.includes(command) ||
    argv.length % 2 !== 1 ||
    argv.length > 25
  )
    throw new Error('vendor-knowledge-cli-invalid');
  const flags = new Map<string, string>();
  const allowed = new Set([
    '--config',
    '--head-sha',
    '--output-dir',
    '--corpus-file',
    '--acceptance-file',
    '--hold-file',
    '--evaluation-file',
    '--review-file',
    '--seal-file',
    '--expected-prior',
  ]);
  for (let i = 1; i < argv.length; i += 2) {
    const k = argv[i],
      v = argv[i + 1];
    if (
      k === undefined ||
      v === undefined ||
      !allowed.has(k) ||
      flags.has(k) ||
      v.length < 1 ||
      v.length > 4096 ||
      v.startsWith('--') ||
      /\p{Cc}/u.test(v)
    )
      throw new Error('vendor-knowledge-cli-invalid');
    flags.set(k, v);
  }
  const required = (key: string): string => {
    const value = flags.get(key);
    if (value === undefined) throw new Error('vendor-knowledge-cli-invalid');
    return value;
  };
  const head = required('--head-sha');
  const config = parseRiyaKnowledgeConfig(jsonFile(required('--config'), 32_000), head);
  const writes = command === 'publish' || command === 'activate';
  const corpus = command === 'preflight' ? undefined : jsonFile(required('--corpus-file'), 128_000);
  const acceptance =
    command === 'preflight' ? undefined : jsonFile(required('--acceptance-file'), 16_000);
  const evaluation = ['seal', 'activate'].includes(command)
    ? jsonFile(required('--evaluation-file'), 128_000)
    : undefined;
  const review = ['seal', 'activate'].includes(command)
    ? jsonFile(required('--review-file'), 16_000)
    : undefined;
  const seal = command === 'activate' ? jsonFile(required('--seal-file'), 32_000) : undefined;
  const prior = command === 'activate' ? required('--expected-prior') : undefined;
  const hold = () => {
    assertRiyaWorkerHoldFile(required('--hold-file'));
  };
  if (writes) {
    if (
      !/^qf_jarvis_knowledge_ingestor(?:\.|$)/u.test(
        decodeURIComponent(new URL(config.database.connectionString).username),
      )
    )
      throw new Error('vendor-knowledge-role-refused');
    hold();
  }
  const dir = resolve(required('--output-dir'));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink())
    throw new Error('vendor-knowledge-output-invalid');
  const fd = openSync(join(dir, 'anisha-knowledge-' + command + '.json'), 'wx', 0o600);
  let pool: DatabasePool | undefined;
  try {
    pool = createDatabasePool(
      createDatabaseConfig({
        connectionString: config.database.connectionString,
        maxConnections: 1,
        applicationName: 'qf-anisha-knowledge-operator',
        connectionTimeoutMillis: 10000,
        statementTimeoutMillis: 30000,
        tls: {
          mode: 'verify-full',
          caCertificatePem: boundedRegularText(config.database.tls.caFile, 256000),
        },
      }),
    );
    const receipt = await runAnishaKnowledgeCommand(
      {
        command: command as AnishaKnowledgeCommand,
        sourceHeadSha: head,
        ...(corpus === undefined ? {} : { artifact: corpus }),
        ...(acceptance === undefined ? {} : { acceptance }),
        ...(evaluation === undefined ? {} : { evidence: evaluation }),
        ...(review === undefined ? {} : { review }),
        ...(seal === undefined ? {} : { seal }),
        ...(prior === undefined ? {} : { expectedPrior: prior === 'NONE' ? null : prior }),
      },
      {
        pool,
        assertHold: hold,
        createEmbedding: () => {
          const token = boundedRegularText(config.embedding.credentialFile, 8192).trim();
          if (!token || /[\r\n]/u.test(token))
            throw new Error('vendor-knowledge-credential-invalid');
          return createOpenAICompatibleEmbeddingPort({
            endpoint: config.embedding.endpoint,
            modelRef: config.embedding.modelRef,
            executionClass: 'HOSTED',
            bearerToken: token,
            timeoutMs: 30000,
            maxBatchItems: 20,
            maxInputChars: 128000,
          });
        },
      },
    );
    writeFileSync(fd, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
    return receipt;
  } catch {
    writeFileSync(
      fd,
      JSON.stringify({
        protocol: 'qfj.anisha.knowledge-receipt.v1',
        command,
        result: 'FAILED',
        code: 'vendor-knowledge-command-refused',
      }) + '\n',
      'utf8',
    );
    throw new Error('vendor-knowledge-command-refused');
  } finally {
    closeSync(fd);
    if (pool !== undefined) await closeDatabasePool(pool);
  }
}

/** Same mounted credential and held-worker operator boundary. Never runs from serving. */
async function runOwnerRagCli(argv: readonly string[]): Promise<unknown> {
  const command = argv[0];
  if (
    (command !== 'rag-dry-run' && command !== 'rag-stage' && command !== 'rag-rollback') ||
    argv.length % 2 !== 1 ||
    argv.length > 19
  )
    throw new Error('owner-rag-cli-invalid');
  const allowed = new Set([
    '--rag-enabled',
    '--agent',
    '--config',
    '--head-sha',
    '--output-dir',
    '--corpus-file',
    '--acceptance-file',
    '--hold-file',
  ]);
  const flags = new Map<string, string>();
  for (let i = 1; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (
      key === undefined ||
      value === undefined ||
      !allowed.has(key) ||
      flags.has(key) ||
      !value ||
      value.length > 4096 ||
      value.startsWith('--') ||
      /\p{Cc}/u.test(value)
    )
      throw new Error('owner-rag-cli-invalid');
    flags.set(key, value);
  }
  const required = (key: string) => {
    const value = flags.get(key);
    if (value === undefined) throw new Error('owner-rag-cli-invalid');
    return value;
  };
  const file = (key: string) => {
    const value = required(key);
    if (!isAbsolute(value)) throw new Error('owner-rag-cli-invalid');
    return value;
  };
  if (flags.get('--rag-enabled') !== 'true') throw new Error('owner-rag-off');
  const agent = ownerRagAgentSchema.parse(required('--agent'));
  const sourceHeadSha = required('--head-sha');
  const writes = command !== 'rag-dry-run';
  if (
    writes !== flags.has('--hold-file') ||
    (command !== 'rag-rollback') !== flags.has('--corpus-file')
  )
    throw new Error('owner-rag-cli-invalid');
  const config = parseRiyaKnowledgeConfig(jsonFile(file('--config'), 32_000), sourceHeadSha);
  const request: OwnerRagRequest = {
    enabled: true,
    command,
    agent,
    sourceHeadSha,
    acceptance: jsonFile(file('--acceptance-file'), 128_000),
    ...(command === 'rag-rollback' ? {} : { artifact: jsonFile(file('--corpus-file'), 512_000) }),
  };
  const hold = () => {
    assertRiyaWorkerHoldFile(file('--hold-file'));
  };
  if (writes) {
    if (
      !/^qf_jarvis_knowledge_ingestor(?:\.|$)/u.test(
        decodeURIComponent(new URL(config.database.connectionString).username),
      )
    )
      throw new Error('owner-rag-role-refused');
    hold();
  }
  const dir = file('--output-dir');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink())
    throw new Error('owner-rag-output-refused');
  const fd = openSync(join(dir, command + '-' + agent.toLowerCase() + '.json'), 'wx', 0o600);
  let pool: DatabasePool | undefined;
  try {
    pool = createDatabasePool(
      createDatabaseConfig({
        connectionString: config.database.connectionString,
        maxConnections: 1,
        applicationName: 'qf-owner-rag-operator',
        connectionTimeoutMillis: 10000,
        statementTimeoutMillis: 30000,
        tls: {
          mode: 'verify-full',
          caCertificatePem: boundedRegularText(config.database.tls.caFile, 256000),
        },
      }),
    );
    const result = await runOwnerRagCommand(request, {
      pool,
      assertHold: hold,
      createEmbedding: () => {
        hold();
        const token = boundedRegularText(config.embedding.credentialFile, 8192).trim();
        if (!token || /[\r\n]/u.test(token)) throw new Error('owner-rag-credential-invalid');
        return createOpenAICompatibleEmbeddingPort({
          endpoint: config.embedding.endpoint,
          modelRef: config.embedding.modelRef,
          executionClass: 'HOSTED',
          bearerToken: token,
          timeoutMs: 30000,
          maxBatchItems: 20,
          maxInputChars: 128000,
        });
      },
    });
    writeFileSync(fd, JSON.stringify(result, null, 2) + '\n', 'utf8');
    return result;
  } catch {
    writeFileSync(fd, JSON.stringify({ outcome: 'REFUSED', command, agent }) + '\n', 'utf8');
    throw new Error('owner-rag-command-refused');
  } finally {
    closeSync(fd);
    if (pool !== undefined) await closeDatabasePool(pool);
  }
}

async function runRagQualityCli(argv: readonly string[]): Promise<unknown> {
  const command = argv[0];
  if (
    (command !== 'rag-evaluate' && command !== 'rag-promote') ||
    argv.length % 2 !== 1 ||
    argv.length > 25
  )
    throw new Error('owner-rag-quality-cli-refused');
  const allowed = new Set([
    '--rag-enabled',
    '--agent',
    '--config',
    '--head-sha',
    '--output-dir',
    '--revision',
    '--golden-file',
    '--acceptance-file',
    '--hold-file',
    '--corpus-file',
    '--promotion-file',
  ]);
  const flags = new Map<string, string>();
  for (let i = 1; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (
      key === undefined ||
      value === undefined ||
      !allowed.has(key) ||
      flags.has(key) ||
      !value ||
      value.length > 4096 ||
      value.startsWith('--') ||
      /\p{Cc}/u.test(value)
    )
      throw new Error('owner-rag-quality-cli-refused');
    flags.set(key, value);
  }
  const required = (key: string) => {
    const value = flags.get(key);
    if (value === undefined) throw new Error('owner-rag-quality-cli-refused');
    return value;
  };
  const file = (key: string) => {
    const value = required(key);
    if (!isAbsolute(value)) throw new Error('owner-rag-quality-cli-refused');
    return value;
  };
  if (flags.get('--rag-enabled') !== 'true') throw new Error('owner-rag-off');
  const selected = required('--agent');
  const agent: RagQualityAgent =
    selected === 'RIYA' ? selected : ownerRagAgentSchema.parse(selected);
  if (
    (agent === 'RIYA') !== flags.has('--corpus-file') ||
    (command === 'rag-promote') !== flags.has('--promotion-file') ||
    (agent === 'RIYA' && command === 'rag-promote')
  )
    throw new Error('owner-rag-quality-cli-refused');
  const head = required('--head-sha');
  const config = parseRiyaKnowledgeConfig(jsonFile(file('--config'), 32_000), head);
  const hold = () => {
    assertRiyaWorkerHoldFile(file('--hold-file'));
  };
  hold();
  if (
    command === 'rag-promote' &&
    !/^qf_jarvis_knowledge_ingestor(?:\.|$)/u.test(
      decodeURIComponent(new URL(config.database.connectionString).username),
    )
  )
    throw new Error('owner-rag-role-refused');
  const request: RagQualityRequest = {
    enabled: true,
    command,
    agent,
    sourceHeadSha: head,
    revision: required('--revision'),
    schemaChecksum: readRiyaKnowledgeSchemaChecksum(),
    golden: jsonFile(file('--golden-file'), 512_000),
    acceptance: jsonFile(file('--acceptance-file'), 128_000),
    ...(agent === 'RIYA' ? { riyaArtifact: jsonFile(file('--corpus-file'), 128_000) } : {}),
    ...(command === 'rag-promote' ? { promotion: jsonFile(file('--promotion-file'), 32_000) } : {}),
  };
  const dir = file('--output-dir');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink())
    throw new Error('owner-rag-output-refused');
  const fd = openSync(join(dir, command + '-' + agent.toLowerCase() + '.json'), 'wx', 0o600);
  let pool: DatabasePool | undefined;
  let result: Awaited<ReturnType<typeof runRagQualityCommand>>;
  try {
    pool = createDatabasePool(
      createDatabaseConfig({
        connectionString: config.database.connectionString,
        maxConnections: 1,
        applicationName: 'qf-owner-rag-quality',
        connectionTimeoutMillis: 10000,
        statementTimeoutMillis: 30000,
        tls: {
          mode: 'verify-full',
          caCertificatePem: boundedRegularText(config.database.tls.caFile, 256000),
        },
      }),
    );
    result = await runRagQualityCommand(request, {
      pool,
      assertWorkerHold: hold,
      createEmbedding: () => {
        hold();
        const token = boundedRegularText(config.embedding.credentialFile, 8192).trim();
        if (!token || /[\r\n]/u.test(token)) throw new Error('owner-rag-credential-invalid');
        return createOpenAICompatibleEmbeddingPort({
          endpoint: config.embedding.endpoint,
          modelRef: config.embedding.modelRef,
          executionClass: 'HOSTED',
          bearerToken: token,
          timeoutMs: 30000,
          maxBatchItems: 20,
          maxInputChars: 128000,
        });
      },
    });
    writeFileSync(fd, JSON.stringify(result, null, 2) + '\n', 'utf8');
  } catch {
    writeFileSync(fd, JSON.stringify({ outcome: 'REFUSED', command, agent }) + '\n', 'utf8');
    throw new Error('owner-rag-quality-command-refused');
  } finally {
    closeSync(fd);
    if (pool !== undefined) await closeDatabasePool(pool);
  }
  if (result.outcome === 'QUALITY_REFUSED') throw new Error('owner-rag-quality-below-threshold');
  return result;
}
