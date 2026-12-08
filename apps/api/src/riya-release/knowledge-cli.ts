import { createHash } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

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
import { runRiyaKnowledgeCommand } from './knowledge-runner.js';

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
