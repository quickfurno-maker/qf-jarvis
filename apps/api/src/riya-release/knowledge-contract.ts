import { isAbsolute, win32 } from 'node:path';

import {
  type RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256,
  type RIYA_OWNER_KNOWLEDGE_V1_REVISION,
} from '../knowledge-freshness/riya-owner-knowledge-v1.js';

export const RIYA_KNOWLEDGE_EMBEDDING_ENDPOINT = 'https://api.openai.com/v1/embeddings';
export const RIYA_KNOWLEDGE_EMBEDDING_MODEL = 'text-embedding-3-small';
export const RIYA_KNOWLEDGE_EMBEDDING_KEY_FILE = '/run/secrets/embedding-production.key';
export const RIYA_KNOWLEDGE_DIMENSION = 1536;
export const RIYA_KNOWLEDGE_MIGRATION_FILE = '0001_hybrid_knowledge_index.sql';
export const RIYA_KNOWLEDGE_COMMANDS = ['preflight', 'publish', 'verify', 'activate'] as const;
export type RiyaKnowledgeCommand = (typeof RIYA_KNOWLEDGE_COMMANDS)[number];

/** Only these bounded codes may leave the CLI; raw database/provider errors never do. */
export class RiyaKnowledgeError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = 'RiyaKnowledgeError';
  }
}
export function knowledgeFailure(code: string): never {
  throw new RiyaKnowledgeError(code);
}
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => key in value);
}
export function validHeadSha(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{40}$/u.test(value);
}
function pathValue(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 4096 &&
    !/\p{Cc}/u.test(value) &&
    (isAbsolute(value) || win32.isAbsolute(value))
  );
}

export interface RiyaKnowledgeConfig {
  readonly schemaVersion: 1;
  readonly sourceHeadSha: string;
  readonly database: {
    readonly connectionString: string;
    readonly tls: { readonly mode: 'verify-full'; readonly caFile: string };
  };
  readonly embedding: {
    readonly endpoint: typeof RIYA_KNOWLEDGE_EMBEDDING_ENDPOINT;
    readonly modelRef: typeof RIYA_KNOWLEDGE_EMBEDDING_MODEL;
    readonly executionClass: 'HOSTED';
    readonly credentialFile: typeof RIYA_KNOWLEDGE_EMBEDDING_KEY_FILE;
  };
}

export function parseRiyaKnowledgeConfig(
  value: unknown,
  expectedHeadSha: string,
): RiyaKnowledgeConfig {
  if (
    !validHeadSha(expectedHeadSha) ||
    !record(value) ||
    !exactKeys(value, ['schemaVersion', 'sourceHeadSha', 'database', 'embedding']) ||
    value['schemaVersion'] !== 1 ||
    value['sourceHeadSha'] !== expectedHeadSha ||
    !record(value['database']) ||
    !record(value['embedding'])
  )
    knowledgeFailure('knowledge-config-invalid');
  const database = value['database'];
  const embedding = value['embedding'];
  if (
    !exactKeys(database, ['connectionString', 'tls']) ||
    typeof database['connectionString'] !== 'string' ||
    database['connectionString'].length > 8192 ||
    !record(database['tls']) ||
    !exactKeys(database['tls'], ['mode', 'caFile']) ||
    database['tls']['mode'] !== 'verify-full' ||
    !pathValue(database['tls']['caFile']) ||
    !exactKeys(embedding, ['endpoint', 'modelRef', 'executionClass', 'credentialFile']) ||
    embedding['endpoint'] !== RIYA_KNOWLEDGE_EMBEDDING_ENDPOINT ||
    embedding['modelRef'] !== RIYA_KNOWLEDGE_EMBEDDING_MODEL ||
    embedding['executionClass'] !== 'HOSTED' ||
    embedding['credentialFile'] !== RIYA_KNOWLEDGE_EMBEDDING_KEY_FILE
  )
    knowledgeFailure('knowledge-config-invalid');
  try {
    const url = new URL(database['connectionString']);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !/^qf_jarvis_(?:knowledge_ingestor|runtime)(?:\.[A-Za-z0-9_-]+)?$/u.test(
        decodeURIComponent(url.username),
      ) ||
      !url.password ||
      !url.hostname ||
      url.hash
    )
      knowledgeFailure('knowledge-database-config-invalid');
  } catch {
    knowledgeFailure('knowledge-database-config-invalid');
  }
  return value as unknown as RiyaKnowledgeConfig;
}

export function parseExpectedActiveRevision(value: unknown): string | null {
  if (value === 'NONE') return null;
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9._:-]{1,128}$/u.test(value) ||
    value.toLowerCase() === 'latest'
  )
    knowledgeFailure('knowledge-expected-active-revision-required');
  return value;
}

export interface RiyaKnowledgeReceipt {
  readonly schemaVersion: 1;
  readonly command: RiyaKnowledgeCommand;
  readonly result:
    'PREFLIGHT_OK' | 'PUBLISHED_INACTIVE' | 'ALREADY_SEALED' | 'VERIFIED' | 'ACTIVATED';
  readonly sourceHeadSha: string;
  readonly knowledgeRevision: typeof RIYA_OWNER_KNOWLEDGE_V1_REVISION;
  readonly corpusSha256: typeof RIYA_OWNER_KNOWLEDGE_V1_CONTENT_SHA256;
  readonly embeddingModelRef: typeof RIYA_KNOWLEDGE_EMBEDDING_MODEL;
  readonly embeddingDimension: typeof RIYA_KNOWLEDGE_DIMENSION;
  readonly schemaChecksum: string;
  readonly databaseRole: 'qf_jarvis_runtime' | 'qf_jarvis_knowledge_ingestor';
  readonly activeRevisionBefore: string | null;
  readonly activeRevisionAfter: string | null;
  readonly releaseState: 'ABSENT' | 'STAGING' | 'SEALED';
  readonly documents: number;
  readonly chunks: number;
  readonly acceptedAt: string | null;
  readonly acceptanceSha256: string | null;
  readonly completedAt: string;
  readonly workerHoldRequired: boolean;
  readonly workerStarted: false;
}
